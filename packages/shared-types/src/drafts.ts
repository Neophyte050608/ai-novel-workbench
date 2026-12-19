import type { OptionalText, RecordDates } from './common';
import type { ChapterVersionAiMode, GenerationInput, SceneRecapScope, SceneVersionAiMode, SourceGenerationInput } from './generation';
import type { WritingReviewItemStatus } from './writing-review';

export type GeneratedDraftStatus = 'pending' | 'applied' | 'discarded' | 'superseded' | string;
export type DraftStatus = GeneratedDraftStatus;
export interface GeneratedDraft<TDate = string> extends RecordDates<TDate> {
  id: string;
  projectId: string | null;
  targetType: string;
  targetId?: string | null;
  draftType: string;
  payload: unknown;
  textPreview?: string | null;
  status: GeneratedDraftStatus;
  sourceTaskId?: string | null;
  sourceAttemptId?: string | null;
  outputIndex?: number | null;
  feedback?: string | null;
  previousDraftId?: string | null;
  appliedTargetType?: string | null;
  appliedTargetId?: string | null;
  appliedAt?: TDate | null;
  discardedAt?: TDate | null;
  supersededAt?: TDate | null;
  deletedAt?: TDate | null;
  generationMetadata?: unknown;
  isStale?: boolean;
}
export interface AiDraftListQuery { targetType?: string; targetId?: string; status?: GeneratedDraftStatus }
export type CreateAiDraftInput = Pick<GeneratedDraft, 'targetType' | 'targetId' | 'draftType' | 'payload' | 'textPreview' | 'sourceTaskId' | 'feedback' | 'previousDraftId'>;
export interface UpdateAiDraftInput {
  payload?: unknown;
  textPreview?: string | null;
  feedback?: string | null;
  review?: { selected: boolean; endpointMap: Record<string, string> };
}
export interface ApplyAiDraftInput {
  activate?: boolean;
  endpointMap?: Record<string, string>;
  existingCharacterId?: string;
  selectedIndexes?: number[];
}
export interface RegenerateAiDraftInput { feedback?: string }
export interface GeneratedProjectProfileCandidate {
  id?: string;
  sourceTaskId?: string | null;
  sourceAttemptId?: string | null;
  targetType: 'project_profile';
  draftType: 'create';
  payload: unknown;
  textPreview: string;
}
export type CreateProjectProfileDraftInput = Pick<GenerationInput, 'selectedDraftIds' | 'providerId' | 'model' | 'temperature'> & { idea?: string; userGuidance?: string; includeDrafts?: boolean };
export type ReviseProjectProfileInput = Pick<GenerationInput, 'providerId' | 'model' | 'temperature'> & {
  intent?: 'revise' | 'reimagine';
  instruction: string;
  fieldKeys: string[];
  candidate?: Record<string, unknown>;
};
export interface GenerateStoryEntitiesInput extends GenerationInput {
  kind: import('./story-preparation').StoryEntityKind;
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
export interface GenerateChapterScenesInput extends SourceGenerationInput { chapterId: string; count?: number }
export interface GenerateScenePlanInput extends SourceGenerationInput { chapterId?: string; sceneId: string }
export interface GenerateSceneVersionInput extends GenerateScenePlanInput { mode?: SceneVersionAiMode; targetWordCount?: number }
export interface GenerateSceneRecapInput extends GenerationInput {
  chapterId?: string;
  sceneId: string;
  scope?: SceneRecapScope;
  sourceDraftId?: string;
  sourceDraftIds?: string[];
}
export interface GenerateChapterVersionInput extends SourceGenerationInput { chapterId: string; mode?: ChapterVersionAiMode; targetWordCount?: number }
export interface GenerateChapterSummaryInput extends SourceGenerationInput { chapterId: string }
export interface GenerateVolumesInput extends SourceGenerationInput { count?: number }
export interface GenerateChapterPlansInput extends GenerateVolumesInput { volumeId?: string | null }
export interface GenerateChapterPlanInput extends SourceGenerationInput { planId: string }
export interface GenerateWritingReviewInput extends GenerationInput {
  chapterId: string;
  sceneId?: string;
  excludedMemoryIds?: string[];
  targetWordCount?: number;
}
export interface UpdateWritingReviewItemStatusInput { status: WritingReviewItemStatus }

export type VolumeDraftItem = OptionalText<'goal' | 'summary'> & { title: string };
export interface VolumesDraftPayload { volumes: VolumeDraftItem[] }
export type ChapterPlanDraftPayload = OptionalText<'title' | 'goal' | 'outline' | 'pov'> & { constraints?: string[] };
export type ChapterPlanDraftItem = ChapterPlanDraftPayload & { title: string };
export interface ChapterPlansDraftPayload { volumeId?: string | null; plans: ChapterPlanDraftItem[] }
export type ScenePlanDraftPayload = OptionalText<
  'title' | 'goal' | 'outline' | 'conflict' | 'choice' | 'consequence' | 'readerPromise' | 'readerPayoff' | 'nextHook'
>;
export type ChapterSceneDraftItem = ScenePlanDraftPayload & OptionalText<
  'storyTimeLabel' | 'povCharacterId' | 'povCharacterName' | 'primaryLocationId' | 'primaryLocationName'
> & { title: string };
export interface ChapterScenesDraftPayload { scenes: ChapterSceneDraftItem[] }
export interface SceneVersionDraftPayload {
  content: string;
  changeSummary?: string | null;
  basedOnVersionId?: string | null;
  wordCount?: number | null;
}
export type ChapterVersionDraftPayload = SceneVersionDraftPayload;
export interface ChapterSummaryDraftPayload {
  chapterVersionId?: string | null;
  summary: string;
  keyEvents: string[];
  characterChanges: string[];
  newFacts: string[];
}
export interface SceneSummaryDraftPayload extends Omit<ChapterSummaryDraftPayload, 'chapterVersionId'> {
  sceneVersionId?: string | null;
  locationChanges?: string[];
  factionChanges?: string[];
  worldRuleChanges?: string[];
  readerVisibleInfo: string[];
}
export interface SceneHandoffDraftPayload {
  sceneVersionId?: string | null;
  nextSceneId?: string | null;
  readerKnows: string[];
  actualChanges: string[];
  openQuestions: string[];
  promisesOpened: string[];
  promisesClosed: string[];
  nextSceneMust: string[];
  riskNotes: string[];
}
