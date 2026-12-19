import type { GeneratedDraft } from './drafts';

/** Active streaming registry; the database retains 16 historical enum values. */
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
  'extractFacts',
  'reviewWriting',
] as const;
export type GenerationTaskType = (typeof GENERATION_TASK_TYPES)[number];
export type SceneRecapScope = 'both' | 'summary' | 'handoff';
export type SceneVersionAiMode = 'draft' | 'polish' | 'rewrite';
export type ChapterVersionGenerationMode = 'transition' | 'polish' | 'rewrite' | 'draft';
export type ChapterVersionAiMode = ChapterVersionGenerationMode;
export type GenerationProgressStatus = 'pending' | 'running' | 'saving' | 'succeeded' | 'failed' | 'canceled';
/** Internal bus snapshots can supply GeneratedDraft<Date> or unknown JSON. */
export interface GenerationProgress<TDraft = GeneratedDraft> {
  taskId: string;
  sequence: number;
  status: GenerationProgressStatus;
  text: string;
  startedAt: string;
  error?: string;
  drafts?: TDraft[];
  input?: Record<string, unknown>;
}
/** Historical event envelope; T02 streams named progress snapshot events. */
export type GenerationSseEvent =
  | { type: 'started'; taskId: string }
  | { type: 'context_ready'; contextSnapshotId: string }
  | { type: 'delta'; content: string }
  | { type: 'message'; message: string }
  | { type: 'done'; resultId: string }
  | { type: 'error'; code: string; message: string };

export interface GenerationInput {
  instruction?: string;
  feedback?: string;
  selectedDraftIds?: string[];
  providerId?: string;
  model?: string;
  temperature?: number;
}
export interface SourceGenerationInput extends GenerationInput {
  sourceDraftId?: string;
  previousChapterCount?: number;
}
export interface GenerationContextPreview {
  projectId: string;
  purpose: string;
  targetType?: string | null;
  targetId?: string | null;
  payload: Record<string, unknown>;
  sourceRefs: Array<{ type: string; id: string }>;
  tokenEstimate: number;
}
