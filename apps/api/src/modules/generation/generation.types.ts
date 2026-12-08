import type { Prisma } from '@prisma/client';
import type { DraftOutputRecordInput } from '../ai-drafts/ai-drafts.service';

export const GENERATION_TASK_TYPES = [
  'generateProjectProfile',
  'generateStoryEntities',
  'generateVolumes',
  'generateChapterPlans',
  'generateChapterPlan',
  'generateChapterScenes',
  'generateScenePlan',
  'generateScene',
  'summarizeScene',
  'generateChapter',
  'polishChapter',
  'rewriteChapter',
  'summarizeChapter',
] as const;

export type GenerationTaskType = (typeof GENERATION_TASK_TYPES)[number];

/** Only fields shared by planning, scene writing and story preparation. */
export class BaseGenerationInputDto {
  instruction?: string;
  feedback?: string;
  selectedDraftIds?: string[];
  providerId?: string;
  model?: string;
  temperature?: number;
  requestKey?: string;
}

/** Shared only by planning and non-recap writing inputs; validation stays task-specific. */
export class SourceGenerationInputDto extends BaseGenerationInputDto {
  sourceDraftId?: string;
  previousChapterCount?: number;
}

export type StoryEntityKind = 'characters' | 'locations';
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
    targetType: (output) => ({ characters: 'story_character', locations: 'story_location', cast: 'story_cast' })[String(output.metadata?.kind)] ?? 'story_relationship',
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
};

export function generationDraftRecords(type: GenerationTaskType, scope: GenerationOutputScope, output: GenerationDraftOutput | GenerationDraftOutput[]) {
  const rule = GENERATION_OUTPUT_RULES[type];
  const outputs = rule.array ? output as GenerationDraftOutput[] : [output as GenerationDraftOutput];
  return outputs.map((entry): DraftOutputRecordInput => ({
    targetType: typeof rule.targetType === 'function' ? rule.targetType(entry) : rule.targetType,
    targetId: rule.targetId(scope, entry),
    draftType: typeof rule.draftType === 'function' ? rule.draftType(scope) : rule.draftType,
    payload: entry.payload,
    textPreview: entry.textPreview,
    ...(rule.previous ? { previousDraftId: scope.sourceDraftId ?? null } : {}),
    metadata: rule.round ? { ...entry.metadata, roundId: scope.taskId } : entry.metadata,
  }));
}

export type GenerationSseEvent =
  | { type: 'started'; taskId: string }
  | { type: 'context_ready'; contextSnapshotId: string }
  | { type: 'delta'; content: string }
  | { type: 'message'; message: string }
  | { type: 'done'; resultId: string }
  | { type: 'error'; code: string; message: string };
