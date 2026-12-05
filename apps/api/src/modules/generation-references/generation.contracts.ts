import type { Prisma } from '@prisma/client';

export const sceneTaskTargets = { generateScenePlan: 'scene_plan', generateScene: 'scene_version' } as const;
export type SceneTaskType = keyof typeof sceneTaskTargets;

export const storyEntityTaskTargets = ['story_character', 'story_location', 'story_relationship', 'story_cast'] as const;
export type StoryEntityTargetType = (typeof storyEntityTaskTargets)[number];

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
