import { BadRequestException } from '@nestjs/common';

/** Shared by context and its writing callers; never modifies the caller's array. */
export function normalizeExcludedMemoryIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || Array.from(value).some(id => typeof id !== 'string' || !id.trim())) {
    throw new BadRequestException('excludedMemoryIds must contain non-empty string IDs');
  }
  const ids = [...new Set(value.map(id => id.trim()))].sort();
  if (ids.length > 100) throw new BadRequestException('excludedMemoryIds must contain at most 100 unique IDs');
  return ids;
}

export const contextPurposes = [
  'generate_project_profile',
  'generate_characters',
  'generate_locations',
  'generate_factions',
  'generate_world_rules',
  'generate_species',
  'generate_abilities',
  'generate_story_items',
  'generate_volume',
  'generate_chapter_plan',
  'generate_chapter_scenes',
  'generate_scene_plan',
  'generate_scene',
  'summarize_scene',
  'generate_chapter',
  'summarize_chapter',
  'extract_memory',
  'review_writing',
] as const;

export type ContextPurpose = (typeof contextPurposes)[number];

export class BuildContextDto {
  purpose!: ContextPurpose;
  volumeId?: string;
  planId?: string;
  chapterId?: string;
  sceneId?: string;
  includeDrafts?: boolean;
  selectedDraftIds?: string[];
  previousChapterCount?: number;
  userInput?: string;
  userGuidance?: string;
  count?: number;
  selectedCharacterIds?: string[];
  selectedLocationIds?: string[];
  excludedMemoryIds?: string[];
}
