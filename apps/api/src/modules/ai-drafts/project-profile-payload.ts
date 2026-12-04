import { BadRequestException } from '@nestjs/common';

export type ProjectProfilePayload = Record<string, string | number | null>;

export const projectProfileAllowedFields = [
  'compressedStory',
  'title',
  'subtitle',
  'logline',
  'summary',
  'premise',
  'coreIdea',
  'mainPlot',
  'storySeed',
  'worldview',
  'eraBackground',
  'writingStyle',
  'tone',
  'pov',
  'protagonist',
  'targetLength',
  'estimatedChapters',
  'wordsPerChapter',
] as const;

const stringFields = new Set<string>(projectProfileAllowedFields.filter((field) => field !== 'estimatedChapters' && field !== 'wordsPerChapter'));
const numberFields = new Set<string>(['estimatedChapters', 'wordsPerChapter']);

export function sanitizeProjectProfilePayload(payload: Record<string, unknown>, options: { requireWritableField?: boolean } = {}): ProjectProfilePayload {
  const next: ProjectProfilePayload = {};

  for (const field of projectProfileAllowedFields) {
    if (!Object.prototype.hasOwnProperty.call(payload, field)) continue;
    const value = payload[field];
    if (value === undefined) continue;
    if (value === null) {
      if (field === 'title') continue;
      next[field] = null;
      continue;
    }
    if (stringFields.has(field)) {
      if (typeof value !== 'string') continue;
      const trimmed = value.trim();
      if (!trimmed) {
        if (field !== 'title') next[field] = null;
        continue;
      }
      next[field] = trimmed;
      continue;
    }
    if (numberFields.has(field)) {
      if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > 2147483647) continue;
      next[field] = value;
    }
  }

  if (options.requireWritableField && Object.keys(next).length === 0) {
    throw new BadRequestException(`payload must include at least one allowed project profile field: ${projectProfileAllowedFields.join(', ')}`);
  }

  if (Object.prototype.hasOwnProperty.call(next, 'title') && typeof next.title === 'string' && next.title.trim().length === 0) {
    throw new BadRequestException('payload.title cannot be empty');
  }

  return next;
}

export function buildProjectProfileProjectUpdatePayload(payload: ProjectProfilePayload): ProjectProfilePayload {
  const data: ProjectProfilePayload = { ...payload };
  const compressedStory = typeof data.compressedStory === 'string' ? data.compressedStory.trim() : '';
  const explicitMainPlot = typeof data.mainPlot === 'string' ? data.mainPlot.trim() : '';
  delete data.compressedStory;
  if (compressedStory && !explicitMainPlot) data.mainPlot = compressedStory;
  return data;
}
