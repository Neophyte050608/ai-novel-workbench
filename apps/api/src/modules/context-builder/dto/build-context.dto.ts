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
}
