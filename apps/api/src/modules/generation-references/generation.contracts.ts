import type { Prisma } from '@prisma/client';
import { storyEntityKinds, storyEntityRegistry } from '@ai-novel/shared-types';

export const sceneTaskTargets = { generateScenePlan: 'scene_plan', generateScene: 'scene_version' } as const;
export type SceneTaskType = keyof typeof sceneTaskTargets;

export const chapterTaskTargets = {
  generateChapterScenes: 'chapter_scenes',
  generateChapter: 'chapter_version',
  polishChapter: 'chapter_version',
  rewriteChapter: 'chapter_version',
  summarizeChapter: 'chapter_summary',
} as const;
export type ChapterTaskType = keyof typeof chapterTaskTargets;

export const planningTaskTargets = {
  generateVolumes: 'volumes',
  generateChapterPlans: 'chapter_plans',
  generateChapterPlan: 'chapter_plan',
} as const;
export type PlanningTaskType = keyof typeof planningTaskTargets;

export const sceneRecapTaskTargets = ['scene_summary', 'scene_handoff'] as const;
export type SceneRecapTargetType = (typeof sceneRecapTaskTargets)[number];

export const storyEntityTaskTargets = [...storyEntityKinds.map((kind) => storyEntityRegistry[kind].targetType), 'story_relationship', 'story_cast'] as const;
export type StoryEntityTargetType = (typeof storyEntityTaskTargets)[number];

export const standardGenerationTaskTypes = [
  'generateProjectProfile',
  'generateStoryEntities',
  'generateVolumes',
  'generateChapterPlans',
  'generateChapterPlan',
  'generateChapterScenes',
  'generateChapter',
  'polishChapter',
  'rewriteChapter',
  'summarizeChapter',
  'summarizeScene',
  'generateScenePlan',
  'generateScene',
  'extractFacts',
  'reviewWriting',
] as const;

export type CreateSceneTaskInput = {
  chapterId: string;
  sceneId: string;
  type: SceneTaskType;
  input?: Prisma.InputJsonObject;
  requestKey?: string;
  previousTaskId?: string;
  sourceDraftId?: string;
};
export type FreezeGenerationInput = {
  contextSnapshotId: string;
  promptVersionId: string;
  providerId: string;
  renderedSystem: string;
  renderedUser: string;
  variables: Prisma.InputJsonObject;
  effectiveConfig: { model: string; temperature?: number; providerType?: string; baseUrl?: string | null; maxTokens?: number; topP?: number; responseFormat?: Prisma.InputJsonValue };
};
export type GenerationOutput = { payload: Prisma.InputJsonObject; textPreview?: string };
export type CompleteGenerationAttempt = {
  requestHash: string;
  rawOutputText: string;
  outputs: GenerationOutput[];
  tokenUsage?: Prisma.InputJsonObject;
};
