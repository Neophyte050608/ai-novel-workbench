import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';

export function stableJson(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`)
      .join(',')}}`;
  }
  if (value === undefined || typeof value === 'number' && !Number.isFinite(value)) throw new BadRequestException('input must be finite JSON');
  return JSON.stringify(value);
}

export function generationRequestHash(value: unknown): string {
  function check(item: unknown) {
    if (!item || typeof item !== 'object') return;
    for (const [key, child] of Object.entries(item)) {
      if (/^(?:api[_-]?key|gateway[_-]?key|secret|secretRef|client[_-]?secret|credentials?|authorization|password|access[_-]?token|refresh[_-]?token)$/i.test(key)) throw new BadRequestException('secret credentials are not allowed in generation input');
      check(child);
    }
  }
  check(value);
  return createHash('sha256').update(`generation-input.v1\n${stableJson(value)}`).digest('hex');
}
