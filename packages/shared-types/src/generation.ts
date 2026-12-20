import type { AiToolActivityEvent, AiToolMode } from './ai-tools';
import type { GeneratedDraft } from './drafts';

/** Active streaming registry; the database retains 16 historical enum values. */
export const GENERATION_TASK_TYPES = [
  'generateProjectProfile', 'generateStoryEntities', 'generateVolumes',
  'generateChapterPlans', 'generateChapterPlan', 'generateChapterScenes',
  'generateScenePlan', 'generateScene', 'summarizeScene',
  'generateChapter', 'polishChapter', 'rewriteChapter',
  'summarizeChapter', 'extractFacts', 'reviewWriting',
] as const;
export type GenerationTaskType = (typeof GENERATION_TASK_TYPES)[number];
export type SceneRecapScope = 'both' | 'summary' | 'handoff';
export type SceneVersionAiMode = 'draft' | 'polish' | 'rewrite';
export type ChapterVersionGenerationMode = 'transition' | 'polish' | 'rewrite' | 'draft';
export type ChapterVersionAiMode = ChapterVersionGenerationMode;
export type GenerationProgressStatus = 'pending' | 'running' | 'saving' | 'succeeded' | 'failed' | 'canceled';
/** Internal bus snapshots can supply GeneratedDraft<Date> or unknown JSON. */
export interface GenerationProgress<TDraft = GeneratedDraft> {
  taskId: string; sequence: number; status: GenerationProgressStatus; text: string; startedAt: string;
  error?: string; drafts?: TDraft[]; input?: Record<string, unknown>;
  toolActivity?: AiToolActivityEvent; toolCallCount?: number;
}
/** Historical event envelope; T02 streams named progress snapshot events. */
export type GenerationSseEvent =
  | { type: 'started'; taskId: string }
  | { type: 'context_ready'; contextSnapshotId: string }
  | { type: 'tool_activity'; activity: AiToolActivityEvent; toolCallCount?: number }
  | { type: 'delta'; content: string }
  | { type: 'message'; message: string }
  | { type: 'done'; resultId: string }
  | { type: 'error'; code: string; message: string };
export interface GenerationInput {
  instruction?: string; feedback?: string; selectedDraftIds?: string[];
  providerId?: string; model?: string; temperature?: number; toolMode?: AiToolMode;
}
export interface SourceGenerationInput extends GenerationInput {
  sourceDraftId?: string; previousChapterCount?: number;
}
export interface GenerationContextPreview {
  projectId: string; purpose: string; targetType?: string | null; targetId?: string | null;
  payload: Record<string, unknown>; sourceRefs: Array<{ type: string; id: string }>; tokenEstimate: number;
}
export interface GenerationTokenUsageTotals {
  promptTokens: number; completionTokens: number; totalTokens: number;
}
export interface GenerationAnalyticsSummary {
  totalTasks: number; completedTasks: number; failedTasks: number; cancelledTasks: number;
  runningTasks: number; pendingTasks: number; totalAttempts: number; retryAttempts: number;
  successRate: number | null; avgDurationMs: number | null; tokenUsage: GenerationTokenUsageTotals;
}
export interface GenerationAnalyticsByTaskTypeItem {
  type: GenerationTaskType; taskCount: number; completedCount: number; failedCount: number;
  cancelledCount: number; attemptCount: number; avgDurationMs: number | null; tokenUsage: GenerationTokenUsageTotals;
}
export interface GenerationAnalyticsByModelItem {
  providerId: string | null; providerName: string | null; providerType: string | null; model: string;
  taskCount: number; attemptCount: number; tokenUsage: GenerationTokenUsageTotals;
}
export interface GenerationAnalyticsByDayItem {
  date: string; taskCount: number; completedCount: number; failedCount: number; tokenUsage: GenerationTokenUsageTotals;
}
export interface GenerationAnalyticsByChapterItem {
  chapterId: string; chapterTitle: string; orderIndex: number; taskCount: number; tokenUsage: GenerationTokenUsageTotals;
}
export interface ProjectGenerationAnalyticsResponse {
  projectId: string;
  range: { days: number | null; from: string | null; to: string };
  summary: GenerationAnalyticsSummary;
  byTaskType: GenerationAnalyticsByTaskTypeItem[];
  byModel: GenerationAnalyticsByModelItem[];
  byDay: GenerationAnalyticsByDayItem[];
  topChapters: GenerationAnalyticsByChapterItem[];
}
