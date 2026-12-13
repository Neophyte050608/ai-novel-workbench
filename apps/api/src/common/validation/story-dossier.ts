import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { storyFieldIssues, type StoryField } from '@ai-novel/shared-types';

type Payload = Record<string, unknown>;
type DossierIdentity = { id: string; name: string; aliases: string[] };

export function storyAliases(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((alias) => typeof alias !== 'string')) {
    throw new BadRequestException('aliases must be a string array');
  }
  return [...new Set(value.map((alias: string) => alias.trim()).filter(Boolean))];
}

export function storyImportance(value: unknown) {
  if (value === undefined) return 0;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 10) {
    throw new BadRequestException('payload.importance must be an integer between 0 and 10');
  }
  return value;
}

export function assertAvailableStoryIdentity(payload: { name: string; aliases?: string[] }, records: DossierIdentity[], excludeId?: string) {
  const identities = new Set([payload.name, ...(payload.aliases ?? [])]);
  if (records.some((record) => record.id !== excludeId && [record.name, ...(record.aliases ?? [])].some((name) => identities.has(name)))) {
    throw new ConflictException('已有同名或别名资料，请对应已有角色或使用补全');
  }
}

export function storyDossierData(payload: Payload, fields: readonly StoryField[], schemaVersion: unknown, requiredIdentity?: Payload) {
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!name) throw new BadRequestException('payload.name is required');
  const aliases = storyAliases(payload.aliases);
  const reviewed: Payload = { ...payload, name, ...(payload.aliases !== undefined ? { aliases } : {}) };
  if (schemaVersion === 2) {
    const issues = storyFieldIssues(reviewed, fields);
    if (issues.length) throw new BadRequestException(issues.join('；'));
  }
  if (requiredIdentity && Object.entries(requiredIdentity).some(([key, value]) => JSON.stringify(reviewed[key]) !== JSON.stringify(value))) {
    throw new BadRequestException('故事已有角色身份已改变，请先修改目录后重新建档');
  }

  const text: Record<string, string> = {};
  for (const { key, list, numeric } of fields) {
    if (key === 'name' || list || numeric) continue;
    const value = payload[key];
    if (value == null) continue;
    if (typeof value !== 'string') throw new BadRequestException(`payload.${key} must be a string`);
    if (value.trim()) text[key] = value.trim();
  }
  const fieldStatus = payload.fieldStatus === undefined || payload.fieldStatus === null
    ? undefined
    : typeof payload.fieldStatus === 'object' && !Array.isArray(payload.fieldStatus)
      ? payload.fieldStatus as Prisma.InputJsonObject
      : (() => { throw new BadRequestException('payload.fieldStatus must be an object'); })();
  return { ...text, name, aliases, importance: storyImportance(payload.importance), fieldStatus };
}

export function storyCompletionData(
  entity: { updatedAt: Date; fieldStatus: unknown },
  payload: Payload,
  metadata: Payload,
  fields: readonly StoryField[],
) {
  const keys = metadata.fieldKeys;
  if (metadata.mode !== 'complete' || metadata.schemaVersion !== 2 || !Array.isArray(keys)) {
    throw new BadRequestException('补全修订范围无效');
  }
  if (!keys.length || keys.some((key) => !fields.some((field) => field.key === key))) {
    throw new BadRequestException('补全字段范围无效');
  }
  if (entity.updatedAt.toISOString() !== metadata.baselineUpdatedAt) throw new ConflictException('资料已修改，请重新生成补全建议');
  if (Object.keys(payload).some((key) => key !== 'fieldStatus' && !keys.includes(key))) throw new BadRequestException('补全不能修改范围之外的字段');
  const normalized = { ...payload };
  if (typeof normalized.name === 'string') normalized.name = normalized.name.trim();
  if (normalized.aliases !== undefined) normalized.aliases = storyAliases(normalized.aliases);
  const issues = storyFieldIssues(normalized, fields.filter((field) => keys.includes(field.key)));
  if (issues.length) throw new BadRequestException(issues.join('；'));
  const existingStatus = entity.fieldStatus && typeof entity.fieldStatus === 'object' && !Array.isArray(entity.fieldStatus)
    ? entity.fieldStatus as Payload
    : {};
  const nextStatus = normalized.fieldStatus && typeof normalized.fieldStatus === 'object' && !Array.isArray(normalized.fieldStatus)
    ? normalized.fieldStatus as Payload
    : {};
  const fieldStatus = { ...existingStatus };
  for (const key of keys) delete fieldStatus[key];
  return { ...normalized, fieldStatus: { ...fieldStatus, ...nextStatus } as Prisma.InputJsonObject };
}
