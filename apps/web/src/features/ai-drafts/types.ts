export type GeneratedDraftStatus = 'pending' | 'applied' | 'discarded' | 'superseded' | string;
export type { GenerationProgress } from './streaming';

export interface GeneratedDraft {
  id: string;
  projectId: string;
  targetType: string;
  targetId?: string | null;
  draftType: string;
  payload: unknown;
  textPreview?: string | null;
  status: GeneratedDraftStatus;
  sourceTaskId?: string | null;
  feedback?: string | null;
  previousDraftId?: string | null;
  appliedTargetType?: string | null;
  appliedTargetId?: string | null;
  appliedAt?: string | null;
  discardedAt?: string | null;
  supersededAt?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  generationMetadata?: unknown;
}

export interface AiDraftListQuery {
  targetType?: string;
  targetId?: string;
  status?: GeneratedDraftStatus;
}

export interface CreateAiDraftInput {
  targetType: string;
  targetId?: string | null;
  draftType: string;
  payload: unknown;
  textPreview?: string | null;
  sourceTaskId?: string | null;
  feedback?: string | null;
  previousDraftId?: string | null;
}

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

export interface RegenerateAiDraftInput {
  feedback?: string;
}

export interface GeneratedProjectProfileCandidate {
  id?: string;
  sourceTaskId?: string | null;
  sourceAttemptId?: string | null;
  targetType: 'project_profile';
  draftType: 'create';
  payload: unknown;
  textPreview: string;
}

export interface CreateProjectProfileDraftInput {
  idea?: string;
  userGuidance?: string;
  selectedDraftIds?: string[];
  includeDrafts?: boolean;
  providerId?: string;
  model?: string;
  temperature?: number;
}

export interface ReviseProjectProfileInput {
  intent?: 'revise' | 'reimagine';
  instruction: string;
  fieldKeys: string[];
  candidate?: Record<string, unknown>;
  providerId?: string;
  model?: string;
  temperature?: number;
}

export interface GenerateStoryEntitiesInput {
  kind: 'characters' | 'locations';
  mode?: 'cast' | 'prepare' | 'add' | 'complete' | 'classify' | 'extract';
  castDraftId?: string;
  selectedCastKeys?: string[];
  newCount?: number;
  targetIds?: string[];
  chapterId?: string;
  sceneId?: string;
  sourceType?: 'planning' | 'manuscript';
  count?: number;
  instruction?: string;
  selectedDraftIds?: string[];
  providerId?: string;
  model?: string;
  temperature?: number;
  feedback?: string;
  sourceDraftIds?: string[];
  selectedCharacterIds?: string[];
  selectedLocationIds?: string[];
}

export interface GenerateChapterScenesInput {
  chapterId: string;
  count?: number;
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  selectedDraftIds?: string[];
  previousChapterCount?: number;
  providerId?: string;
  model?: string;
  temperature?: number;
}

export interface GenerateScenePlanInput {
  chapterId?: string;
  sceneId: string;
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  selectedDraftIds?: string[];
  previousChapterCount?: number;
  providerId?: string;
  model?: string;
  temperature?: number;
}

export type SceneVersionAiMode = 'draft' | 'polish' | 'rewrite';
export type SceneRecapScope = 'both' | 'summary' | 'handoff';
export type ChapterVersionAiMode = 'transition' | 'polish' | 'rewrite' | 'draft';

export interface GenerateSceneVersionInput {
  chapterId?: string;
  sceneId: string;
  mode?: SceneVersionAiMode;
  targetWordCount?: number;
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  selectedDraftIds?: string[];
  previousChapterCount?: number;
  providerId?: string;
  model?: string;
  temperature?: number;
}

export interface GenerateSceneRecapInput {
  chapterId?: string;
  sceneId: string;
  scope?: SceneRecapScope;
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  sourceDraftIds?: string[];
  selectedDraftIds?: string[];
  providerId?: string;
  model?: string;
  temperature?: number;
}

export interface GenerateChapterVersionInput {
  chapterId: string;
  mode?: ChapterVersionAiMode;
  targetWordCount?: number;
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  selectedDraftIds?: string[];
  previousChapterCount?: number;
  providerId?: string;
  model?: string;
  temperature?: number;
}

export interface GenerateChapterSummaryInput {
  chapterId: string;
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  selectedDraftIds?: string[];
  previousChapterCount?: number;
  providerId?: string;
  model?: string;
  temperature?: number;
}

export interface GenerateVolumesInput {
  count?: number;
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  selectedDraftIds?: string[];
  previousChapterCount?: number;
  providerId?: string;
  model?: string;
  temperature?: number;
}

export interface GenerateChapterPlansInput {
  volumeId?: string | null;
  count?: number;
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  selectedDraftIds?: string[];
  previousChapterCount?: number;
  providerId?: string;
  model?: string;
  temperature?: number;
}

export interface GenerateChapterPlanInput {
  planId: string;
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  selectedDraftIds?: string[];
  previousChapterCount?: number;
  providerId?: string;
  model?: string;
  temperature?: number;
}

export interface VolumeDraftItem {
  title: string;
  goal?: string | null;
  summary?: string | null;
}

export interface VolumesDraftPayload {
  volumes: VolumeDraftItem[];
}

export interface ChapterPlanDraftItem {
  title: string;
  goal?: string | null;
  outline?: string | null;
  pov?: string | null;
  constraints?: string[];
}

export interface ChapterPlansDraftPayload {
  volumeId?: string | null;
  plans: ChapterPlanDraftItem[];
}

export interface ChapterPlanDraftPayload {
  title?: string | null;
  goal?: string | null;
  outline?: string | null;
  pov?: string | null;
  constraints?: string[];
}

export interface ChapterSceneDraftItem {
  title: string;
  goal?: string | null;
  storyTimeLabel?: string | null;
  povCharacterId?: string | null;
  povCharacterName?: string | null;
  primaryLocationId?: string | null;
  primaryLocationName?: string | null;
  outline?: string | null;
  conflict?: string | null;
  choice?: string | null;
  consequence?: string | null;
  readerPromise?: string | null;
  readerPayoff?: string | null;
  nextHook?: string | null;
}

export interface ChapterScenesDraftPayload {
  scenes: ChapterSceneDraftItem[];
}

export interface ScenePlanDraftPayload {
  title?: string | null;
  goal?: string | null;
  outline?: string | null;
  conflict?: string | null;
  choice?: string | null;
  consequence?: string | null;
  readerPromise?: string | null;
  readerPayoff?: string | null;
  nextHook?: string | null;
}

export interface SceneVersionDraftPayload {
  content: string;
  changeSummary?: string | null;
  basedOnVersionId?: string | null;
  wordCount?: number | null;
}

export interface SceneSummaryDraftPayload {
  sceneVersionId?: string | null;
  summary: string;
  keyEvents: string[];
  characterChanges: string[];
  newFacts: string[];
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

export interface ChapterVersionDraftPayload {
  content: string;
  changeSummary?: string | null;
  basedOnVersionId?: string | null;
  wordCount?: number | null;
}

export interface ChapterSummaryDraftPayload {
  chapterVersionId?: string | null;
  summary: string;
  keyEvents: string[];
  characterChanges: string[];
  newFacts: string[];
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
