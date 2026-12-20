import type { Prisma } from '@prisma/client';
import type { DraftOutputRecordInput } from '../ai-drafts/ai-drafts.service';
import { storyEntityKinds, storyEntityRegistry, type AiToolMode, type GenerationTaskType, type StoryEntityKind } from '@ai-novel/shared-types';

export { GENERATION_TASK_TYPES } from '@ai-novel/shared-types';
export type { GenerationTaskType, GenerationSseEvent, StoryEntityKind } from '@ai-novel/shared-types';

/** Only fields shared by planning, scene writing and story preparation. */
export class BaseGenerationInputDto {
  instruction?: string;
  feedback?: string;
  selectedDraftIds?: string[];
  providerId?: string;
  model?: string;
  temperature?: number;
  requestKey?: string;
  toolMode?: AiToolMode;
}

/** Shared only by planning and non-recap writing inputs; validation stays task-specific. */
export class SourceGenerationInputDto extends BaseGenerationInputDto {
  sourceDraftId?: string;
  previousChapterCount?: number;
}

export class GenerateStoryEntitiesDto extends BaseGenerationInputDto {
  kind!: StoryEntityKind;
  mode?: 'cast' | 'prepare' | 'add' | 'complete' | 'classify' | 'extract';
  castDraftId?: string;
  selectedCastKeys?: string[];
  newCount?: number;
  targetIds?: string[];
  chapterId?: string;
  sceneId?: string;
  sourceType?: 'planning' | 'manuscript';
  count?: number;
  sourceDraftIds?: string[];
  selectedCharacterIds?: string[];
  selectedLocationIds?: string[];
}

export type GenerationDraftOutput = {
  payload: Prisma.InputJsonObject;
  textPreview: string;
  metadata?: Prisma.InputJsonObject;
};

export type GenerationOutputScope = {
  projectId: string | null;
  taskId: string;
  volumeId?: string;
  planId?: string;
  chapterId?: string;
  sceneId?: string;
  sourceDraftId?: string;
  sourceDrafts?: { id: string; targetType?: string }[];
};

type DraftOutputRule = {
  array?: boolean;
  targetType: string | ((output: GenerationDraftOutput) => string);
  targetId: (scope: GenerationOutputScope, output: GenerationDraftOutput) => string | null;
  draftType: string | ((scope: GenerationOutputScope) => string);
  round?: boolean;
  previous?: boolean;
};

const projectTarget = (scope: GenerationOutputScope) => scope.projectId;
const chapterTarget = (scope: GenerationOutputScope) => scope.chapterId!;
const sceneTarget = (scope: GenerationOutputScope) => scope.sceneId!;

export const GENERATION_OUTPUT_RULES: Record<GenerationTaskType, DraftOutputRule> = {
  generateProjectProfile: { targetType: 'project_profile', targetId: projectTarget, draftType: (scope) => scope.projectId === null ? 'create' : 'update' },
  generateStoryEntities: {
    array: true, round: true, draftType: 'story_entities',
    targetType: (output) => output.metadata?.kind === 'cast' ? 'story_cast'
      : storyEntityKinds.includes(output.metadata?.kind as StoryEntityKind)
        ? storyEntityRegistry[output.metadata!.kind as StoryEntityKind].targetType : 'story_relationship',
    targetId: (_scope, output) => typeof output.metadata?.targetId === 'string' ? output.metadata.targetId : null,
  },
  generateVolumes: { targetType: 'volumes', targetId: projectTarget, draftType: 'generateVolumes', previous: true },
  generateChapterPlans: { targetType: 'chapter_plans', targetId: (scope) => scope.volumeId ?? scope.projectId, draftType: 'generateChapterPlans', previous: true },
  generateChapterPlan: { targetType: 'chapter_plan', targetId: (scope) => scope.planId!, draftType: 'generateChapterPlan', previous: true },
  generateChapterScenes: { targetType: 'chapter_scenes', targetId: chapterTarget, draftType: 'generateChapterScenes', previous: true },
  generateScenePlan: { targetType: 'scene_plan', targetId: sceneTarget, draftType: 'generateScenePlan', previous: true },
  generateScene: { targetType: 'scene_version', targetId: sceneTarget, draftType: 'generateScene', previous: true },
  summarizeScene: {
    array: true, round: true, previous: true, draftType: 'summarizeScene',
    targetType: (output) => output.metadata?.kind === 'scene_handoff' ? 'scene_handoff' : 'scene_summary',
    targetId: sceneTarget,
  },
  generateChapter: { targetType: 'chapter_version', targetId: chapterTarget, draftType: 'generateChapter', previous: true },
  polishChapter: { targetType: 'chapter_version', targetId: chapterTarget, draftType: 'polishChapter', previous: true },
  rewriteChapter: { targetType: 'chapter_version', targetId: chapterTarget, draftType: 'rewriteChapter', previous: true },
  summarizeChapter: { targetType: 'chapter_summary', targetId: chapterTarget, draftType: 'summarizeChapter', previous: true },
  extractFacts: { targetType: 'memory_proposal', targetId: chapterTarget, draftType: 'extractFacts', previous: true },
  reviewWriting: { targetType: 'writing_review', targetId: (scope) => scope.sceneId ?? scope.chapterId!, draftType: 'reviewWriting', previous: true },
};

export function generationDraftRecords(type: GenerationTaskType, scope: GenerationOutputScope, output: GenerationDraftOutput | GenerationDraftOutput[]) {
  const rule = GENERATION_OUTPUT_RULES[type];
  const outputs = rule.array ? output as GenerationDraftOutput[] : [output as GenerationDraftOutput];
  const hasTypedSources = Boolean(scope.sourceDrafts?.some((source) => typeof source.targetType === 'string'));
  return outputs.map((entry): DraftOutputRecordInput => {
    const targetType = typeof rule.targetType === 'function' ? rule.targetType(entry) : rule.targetType;
    const previousDraftId = hasTypedSources
      ? (scope.sourceDrafts?.find((source) => source.targetType === targetType)?.id ?? null)
      : (scope.sourceDraftId ?? null);
    return {
      targetType,
      targetId: rule.targetId(scope, entry),
      draftType: typeof rule.draftType === 'function' ? rule.draftType(scope) : rule.draftType,
      payload: entry.payload,
      textPreview: entry.textPreview,
      ...(rule.previous ? { previousDraftId } : {}),
      metadata: rule.round ? { ...entry.metadata, roundId: scope.taskId } : entry.metadata,
    };
  });
}
