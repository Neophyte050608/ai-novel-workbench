import type { CanonStatus, OptionalText, RecordDates, SourceRecord, SubResourceBase } from './common';
/** Nonblank version identity takes precedence over safe legacy timestamp fallback. */
export function isDerivedRecordStale(
  record: { versionId?: string | null; updatedAt?: string | Date | null } | null | undefined,
  currentVersion: { id: string; createdAt?: string | Date | null } | null | undefined,
): boolean {
  if (!record || !currentVersion) return false;
  if (typeof record.versionId === 'string' && record.versionId.trim().length > 0) return record.versionId !== currentVersion.id;
  const timestamp = (value: string | Date | null | undefined) =>
    value instanceof Date ? value.getTime() : typeof value === 'string' ? Date.parse(value) : NaN;
  const updatedAt = timestamp(record.updatedAt), createdAt = timestamp(currentVersion.createdAt);
  return Number.isFinite(updatedAt) && Number.isFinite(createdAt) && createdAt > updatedAt;
}

export interface VolumeLite {
  id: string;
  title: string;
  orderIndex: number;
}
export type Volume<TDate = string> = SubResourceBase<TDate> & OptionalText<'summary' | 'goal' | 'status'> & { title: string; orderIndex: number };
export type Chapter<TDate = string> = SubResourceBase<TDate> & OptionalText<
  'volumeId' | 'plannedTitle' | 'goal' | 'summary' | 'currentVersionId'
> & { title: string; orderIndex: number; status: string };
export interface ChapterProgressSceneItem {
  id: string;
  orderIndex: number;
  title: string | null;
  currentVersionId: string | null;
  hasValidCurrentVersion: boolean;
  hasConfirmedSummary: boolean;
  hasConfirmedHandoff: boolean;
  isSummaryStale?: boolean; isHandoffStale?: boolean;
}
export interface ChapterProgressItem {
  chapterId: string;
  hasConfirmedSummary: boolean;
  isSummaryStale?: boolean;
  sceneCount: number;
  currentVersionCount: number;
  confirmedSummaryCount: number;
  confirmedHandoffCount: number;
  scenes: ChapterProgressSceneItem[];
}
export interface ChapterVersion<TDate = string> extends RecordDates<TDate> {
  id: string;
  chapterId: string;
  generationTaskId?: string | null;
  source: 'user' | 'ai' | 'imported' | string;
  content: string;
  changeSummary?: string | null;
}
export interface ChapterSummary<TDate = string> extends SubResourceBase<TDate>, SourceRecord {
  chapterId: string;
  chapterVersionId?: string | null;
  summary: string;
  keyEvents?: unknown;
  characterChanges?: unknown;
  newFacts?: unknown;
  canonStatus: CanonStatus;
  createdBy?: string | null;
}
export interface ChapterProfile<TDate = string> {
  chapter: Chapter<TDate>;
  currentVersion?: ChapterVersion<TDate> | null;
  versions: ChapterVersion<TDate>[];
  scenes: Array<{ id: string; title?: string | null; orderIndex: number; currentVersionId?: string | null }>;
  summaries: ChapterSummary<TDate>[];
  latestSummary?: ChapterSummary<TDate> | null;
  currentSummary?: ChapterSummary<TDate> | null;
  latestConfirmedSummary?: ChapterSummary<TDate> | null; summaryStale?: boolean;
  stats: { currentWordCount: number; versionCount: number; sceneCount: number; summaryCount: number };
  readiness: { hasCurrentVersion: boolean; canAssembleFromScenes: boolean };
}
export type ChapterPlan<TDate = string> = SubResourceBase<TDate> & SourceRecord & OptionalText<
  'volumeId' | 'chapterId' | 'title' | 'goal' | 'outline' | 'pov'
> & { constraints?: unknown; orderIndex: number; status: string; canonStatus: CanonStatus };
export type ChapterInput = Partial<Pick<Chapter, 'title' | 'plannedTitle' | 'goal' | 'orderIndex' | 'status' | 'volumeId'>> & { title?: string };
export interface ChapterVersionInput {
  source?: 'user' | 'ai' | 'imported' | string;
  content?: string;
  changeSummary?: string | null;
}
export type ChapterSummaryInput = Partial<Omit<ChapterSummary, 'id' | 'projectId' | 'chapterId' | 'canonStatus' | 'createdAt' | 'updatedAt' | 'deletedAt'>>;
export interface AssembleChapterInput {
  includeSceneTitles?: boolean;
  activate?: boolean;
  changeSummary?: string;
}
export type VolumeInput = Partial<Pick<Volume, 'title' | 'summary' | 'goal' | 'status' | 'orderIndex'>> & { title?: string };
export type ChapterPlanInput = Partial<Pick<ChapterPlan, 'volumeId' | 'title' | 'goal' | 'outline' | 'pov' | 'constraints' | 'orderIndex' | 'status' | 'sourceType' | 'sourceId'>> & { chapterId?: string | null };

type SceneRecord<TDate> = SubResourceBase<TDate> & SourceRecord & { chapterId: string };
export type Scene<TDate = string> = SceneRecord<TDate> & OptionalText<
  'title' | 'goal' | 'storyTimeLabel' | 'povCharacterId' | 'primaryLocationId' | 'currentPlanId' | 'currentVersionId' | 'canonStatus'
> & { orderIndex: number; status: string };
export type SceneInput = Partial<Pick<Scene, 'title' | 'goal' | 'orderIndex' | 'status' | 'storyTimeLabel' | 'povCharacterId' | 'primaryLocationId' | 'sourceType' | 'sourceId'>>;
export type ScenePlan<TDate = string> = SceneRecord<TDate> & OptionalText<
  'chapterPlanId' | 'title' | 'goal' | 'outline' | 'conflict' | 'choice' | 'consequence' |
  'readerPromise' | 'readerPayoff' | 'nextHook' | 'canonStatus'
> & { sceneId: string; constraints?: unknown; orderIndex: number };
export type SceneVersion<TDate = string> = SceneRecord<TDate> & OptionalText<
  'source' | 'changeSummary' | 'basedOnVersionId'
> & { sceneId: string; content: string; wordCount?: number | null };
export interface SceneSummary<TDate = string> extends SceneRecord<TDate> {
  sceneId: string;
  sceneVersionId?: string | null;
  summary: string;
  keyEvents?: unknown;
  characterChanges?: unknown;
  locationChanges?: unknown;
  factionChanges?: unknown;
  worldRuleChanges?: unknown;
  newFacts?: unknown;
  readerVisibleInfo?: unknown;
  canonStatus?: string | null;
  createdBy?: string | null;
}
export interface SceneHandoff<TDate = string> extends SceneRecord<TDate> {
  sceneId: string;
  sceneVersionId?: string | null;
  nextSceneId?: string | null;
  readerKnows?: unknown;
  actualChanges?: unknown;
  openQuestions?: unknown;
  promisesOpened?: unknown;
  promisesClosed?: unknown;
  nextSceneMust?: unknown;
  riskNotes?: unknown;
  canonStatus?: string | null;
  createdBy?: string | null;
}
type SceneChildInput<T> = Partial<Omit<T, 'id' | 'projectId' | 'chapterId' | 'sceneId' | 'canonStatus' | 'createdAt' | 'updatedAt' | 'deletedAt'>>;
export type ScenePlanInput = SceneChildInput<ScenePlan>;
export type SceneVersionInput = SceneChildInput<SceneVersion> & { content?: string };
export type SceneSummaryInput = SceneChildInput<SceneSummary> & { summary?: string };
export type SceneHandoffInput = SceneChildInput<SceneHandoff>;
export interface SceneReadinessItem {
  key: string;
  ready: boolean;
  message: string;
}
export interface SceneReadiness {
  ready: boolean;
  score: number;
  total: number;
  items: SceneReadinessItem[];
  warnings: string[];
}
export interface SceneProfile<TDate = string> {
  scene: Scene<TDate>;
  currentPlan?: ScenePlan<TDate> | null;
  currentVersion?: SceneVersion<TDate> | null;
  latestSummary?: SceneSummary<TDate> | null;
  latestHandoff?: SceneHandoff<TDate> | null;
  summaryStale?: boolean; handoffStale?: boolean;
  povCharacter?: Record<string, unknown> | null;
  primaryLocation?: Record<string, unknown> | null;
  readiness?: SceneReadiness;
}
