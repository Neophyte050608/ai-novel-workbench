import type { GeneratedDraft } from '../ai-drafts/types';
import type { Scene, SceneHandoff, SceneInput, ScenePlan, SceneProfile, SceneSummary, SceneVersion } from './sceneTypes';
import type { Chapter, ChapterInput, ChapterProfile, ChapterProgressItem, ChapterSummary, ChapterSummaryInput } from './types';


export type EditingSummaryState = ({ mode: 'create'; chapterId: string; currentVersionId?: string | null } | { mode: 'edit'; chapterId: string; currentVersionId?: string | null; summary: ChapterSummary }) & { formKey?: string; initialValues?: Record<string, unknown>; baselineValues?: Record<string, unknown> };
export type EditingAiDraftState = { draft: GeneratedDraft; payloadText: string; textPreview: string; feedback: string };
export type DraftActionBusy = { draftId: string; action: 'apply' | 'discard' | 'regenerate' | 'edit' };
export type DetailTab = 'flow' | 'body' | 'summaries' | 'versions' | 'overview';
export type SceneDetailTab = 'plan' | 'version' | 'summary' | 'handoff';
export type SceneResourceKind = 'plan' | 'version' | 'summary' | 'handoff';
export type SceneResourceItem = ScenePlan | SceneVersion | SceneSummary | SceneHandoff;
export type EditingSceneResourceState = ({ kind: SceneResourceKind; mode: 'create' } | { kind: SceneResourceKind; mode: 'edit'; item: SceneResourceItem }) & { sceneId: string; currentVersionId?: string | null; formKey?: string; initialValues?: Record<string, unknown>; baselineValues?: Record<string, unknown>; pendingActivation?: boolean };
export type SceneProgress = {
  scenes: Scene[];
  profiles: Record<string, SceneProfile | undefined>;
  sceneCount: number;
  currentVersionCount: number;
  confirmedSummaryCount: number;
  confirmedHandoffCount: number;
  unknownSceneIds: string[];
  hardBlockers: WritingIssue[];
  softWarnings: WritingIssue[];
};
export type WritingIssue = { key: string; message: string; sceneId?: string; target: DetailTab | SceneDetailTab };

export type NextSuggestion =
  | { kind: 'createScene'; label: string }
  | { kind: 'sceneTask'; label: string; sceneId: string; sceneTab: SceneDetailTab }
  | { kind: 'assembleChapter'; label: string }
  | { kind: 'rollupSummary'; label: string }
  | { kind: 'chapterComplete'; label: string };


export function buildSceneProgress(scenes: Scene[], profiles: Record<string, SceneProfile | undefined>, hasChapterSummary: boolean, chapterSummaryStale?: boolean): SceneProgress {
  const hardBlockers: WritingIssue[] = [];
  const softWarnings: WritingIssue[] = [];
  if (scenes.length === 0) hardBlockers.push({ key: 'no-scenes', message: '本章还没有场景', target: 'flow' });
  scenes.forEach((scene) => {
    const profile = profiles[scene.id];
    if (!profile) return;
    if (!scene.currentVersionId) hardBlockers.push({ key: `${scene.id}:missing-version`, sceneId: scene.id, target: 'version', message: `#${scene.orderIndex} ${scene.title || '未命名场景'}：缺少当前正文` });
    else if (!profile?.currentVersion) hardBlockers.push({ key: `${scene.id}:invalid-version`, sceneId: scene.id, target: 'version', message: `#${scene.orderIndex} ${scene.title || '未命名场景'}：当前正文版本不可用` });
    if (!profile?.latestSummary) softWarnings.push({ key: `${scene.id}:summary`, sceneId: scene.id, target: 'summary', message: `#${scene.orderIndex} ${scene.title || '未命名场景'}：摘要未 confirmed` });
    if (!profile?.latestHandoff) softWarnings.push({ key: `${scene.id}:handoff`, sceneId: scene.id, target: 'handoff', message: `#${scene.orderIndex} ${scene.title || '未命名场景'}：缺少交接` });
    if (profile.latestSummary && profile.summaryStale === true) softWarnings.push({ key: `${scene.id}:summary-stale`, sceneId: scene.id, target: 'summary', message: `#${scene.orderIndex} ${scene.title || '未命名场景'}：摘要落后于当前正文` });
    if (profile.latestHandoff && profile.handoffStale === true) softWarnings.push({ key: `${scene.id}:handoff-stale`, sceneId: scene.id, target: 'handoff', message: `#${scene.orderIndex} ${scene.title || '未命名场景'}：交接落后于当前正文` });
  });
  if (!hasChapterSummary) softWarnings.push({ key: 'chapter-summary', target: 'summaries', message: '本章还没有已确认章节摘要' });
  else if (chapterSummaryStale === true) softWarnings.push({ key: 'chapter-summary-stale', target: 'summaries', message: '本章摘要落后于当前正文' });
  return {
    scenes,
    profiles,
    sceneCount: scenes.length,
    currentVersionCount: scenes.filter((scene) => scene.currentVersionId && profiles[scene.id]?.currentVersion).length,
    confirmedSummaryCount: scenes.filter((scene) => profiles[scene.id]?.latestSummary).length,
    confirmedHandoffCount: scenes.filter((scene) => profiles[scene.id]?.latestHandoff).length,
    unknownSceneIds: scenes.filter((scene) => !profiles[scene.id]).map((scene) => scene.id),
    hardBlockers,
    softWarnings,
  };
}

export function buildSceneProgressFromSummary(item: ChapterProgressItem): SceneProgress {
  const hardBlockers: WritingIssue[] = [];
  const softWarnings: WritingIssue[] = [];
  if (item.sceneCount === 0) hardBlockers.push({ key: 'no-scenes', message: '本章还没有场景', target: 'flow' });
  for (const scene of item.scenes) {
    const label = `#${scene.orderIndex} ${scene.title || '未命名场景'}`;
    if (!scene.currentVersionId) hardBlockers.push({ key: `${scene.id}:missing-version`, sceneId: scene.id, target: 'version', message: `${label}：缺少当前正文` });
    else if (!scene.hasValidCurrentVersion) hardBlockers.push({ key: `${scene.id}:invalid-version`, sceneId: scene.id, target: 'version', message: `${label}：当前正文版本不可用` });
    if (!scene.hasConfirmedSummary) softWarnings.push({ key: `${scene.id}:summary`, sceneId: scene.id, target: 'summary', message: `${label}：摘要未 confirmed` });
    if (!scene.hasConfirmedHandoff) softWarnings.push({ key: `${scene.id}:handoff`, sceneId: scene.id, target: 'handoff', message: `${label}：缺少交接` });
    if (scene.hasConfirmedSummary && scene.isSummaryStale === true) softWarnings.push({ key: `${scene.id}:summary-stale`, sceneId: scene.id, target: 'summary', message: `${label}：摘要落后于当前正文` });
    if (scene.hasConfirmedHandoff && scene.isHandoffStale === true) softWarnings.push({ key: `${scene.id}:handoff-stale`, sceneId: scene.id, target: 'handoff', message: `${label}：交接落后于当前正文` });
  }
  if (!item.hasConfirmedSummary) softWarnings.push({ key: 'chapter-summary', target: 'summaries', message: '本章还没有已确认章节摘要' });
  else if (item.isSummaryStale === true) softWarnings.push({ key: 'chapter-summary-stale', target: 'summaries', message: '本章摘要落后于当前正文' });
  return {
    scenes: [], profiles: {}, unknownSceneIds: [],
    sceneCount: item.sceneCount, currentVersionCount: item.currentVersionCount,
    confirmedSummaryCount: item.confirmedSummaryCount, confirmedHandoffCount: item.confirmedHandoffCount,
    hardBlockers, softWarnings,
  };
}

export function filterScenes(scenes: Scene[], profiles: Record<string, SceneProfile | undefined>, filter: 'all' | 'blocked' | 'no-body' | 'no-summary' | 'no-handoff') {
  if (filter === 'all') return scenes;
  return scenes.filter((scene) => {
    const profile = profiles[scene.id];
    if (!profile) return false;
    if (filter === 'blocked' || filter === 'no-body') return !scene.currentVersionId || !profile?.currentVersion;
    if (filter === 'no-summary') return !profile?.latestSummary;
    if (filter === 'no-handoff') return !profile?.latestHandoff;
    return true;
  });
}

export function normalizeChapterInput(values: Record<string, unknown>, isCreate: boolean): ChapterInput {
  const input: ChapterInput = { title: normalizeString(values.title) ?? undefined, plannedTitle: normalizeString(values.plannedTitle), goal: normalizeString(values.goal), orderIndex: typeof values.orderIndex === 'number' ? values.orderIndex : undefined, status: normalizeString(values.status) ?? undefined };
  if (!input.title) throw new Error('请填写章节标题');
  if (isCreate) {
    if (input.plannedTitle === null) delete input.plannedTitle;
    if (input.goal === null) delete input.goal;
  }
  if (input.orderIndex === undefined || input.orderIndex === null) delete input.orderIndex;
  return input;
}

export function normalizeSceneInput(values: Record<string, unknown>): SceneInput {
  const input: SceneInput = {
    title: normalizeString(values.title),
    goal: normalizeString(values.goal),
    orderIndex: typeof values.orderIndex === 'number' ? values.orderIndex : undefined,
    status: normalizeString(values.status) ?? undefined,
    storyTimeLabel: normalizeString(values.storyTimeLabel),
    povCharacterId: normalizeString(values.povCharacterId),
    primaryLocationId: normalizeString(values.primaryLocationId),
  };
  if (input.orderIndex === undefined || input.orderIndex === null) delete input.orderIndex;
  return input;
}

export function normalizeSummaryInput(values: Record<string, unknown>): ChapterSummaryInput {
  const summary = normalizeString(values.summary);
  if (!summary) throw new Error('请填写章节摘要');
  const input: ChapterSummaryInput = { summary, chapterVersionId: normalizeString(values.chapterVersionId), keyEvents: parseStructuredField(values.keyEventsText), characterChanges: parseStructuredField(values.characterChangesText), newFacts: parseStructuredField(values.newFactsText), createdBy: 'user' };
  stripUndefined(input);
  return input;
}

export function summaryInitialValues(editing: EditingSummaryState, currentVersionId?: string | null) {
  if (editing.initialValues) return editing.initialValues;
  if (editing.mode === 'create') return { chapterVersionId: currentVersionId ?? undefined };
  return { summary: editing.summary.summary, chapterVersionId: editing.summary.chapterVersionId ?? undefined, keyEventsText: structuredEditorText(editing.summary.keyEvents), characterChangesText: structuredEditorText(editing.summary.characterChanges), newFactsText: structuredEditorText(editing.summary.newFacts) };
}

export function resourceInitialValues(editing: EditingSceneResourceState, currentVersionId?: string | null) {
  if (editing.initialValues) return editing.initialValues;
  if (editing.mode === 'create') return editing.kind === 'version' ? { source: 'user' } : editing.kind === 'summary' || editing.kind === 'handoff' ? { sceneVersionId: currentVersionId ?? undefined } : {};
  const item = editing.item;
  if (editing.kind === 'summary') {
    const summary = item as SceneSummary;
    return { sceneVersionId: summary.sceneVersionId ?? undefined, summary: summary.summary, keyEventsText: structuredEditorText(summary.keyEvents), characterChangesText: structuredEditorText(summary.characterChanges), newFactsText: structuredEditorText(summary.newFacts) };
  }
  if (editing.kind === 'handoff') {
    const handoff = item as SceneHandoff;
    return { sceneVersionId: handoff.sceneVersionId ?? undefined, nextSceneId: handoff.nextSceneId ?? undefined, ...Object.fromEntries(['readerKnows', 'actualChanges', 'openQuestions', 'promisesOpened', 'promisesClosed', 'nextSceneMust', 'riskNotes'].map(key => [key + 'Text', structuredEditorText((handoff as unknown as Record<string, unknown>)[key])])) };
  }
  return item;
}

export function structuredEditorText(value: unknown) {
  return typeof value === 'string' ? value : jsonText(value);
}

export function nextSuggestions(chapter?: Chapter, profile?: ChapterProfile, progress?: SceneProgress): NextSuggestion[] {
  if (!chapter) return [{ kind: 'createScene', label: '新增章节' }];
  if (!progress || progress.sceneCount === 0) return [{ kind: 'createScene', label: '添加场景' }];
  if (progress.unknownSceneIds.length) return [];
  const missingPlan = progress.scenes.find((scene) => !scene.currentPlanId);
  if (missingPlan) return [{ kind: 'sceneTask', label: `补场景计划：#${missingPlan.orderIndex}`, sceneId: missingPlan.id, sceneTab: 'plan' }];
  const missingBody = progress.scenes.find((scene) => !scene.currentVersionId || !progress.profiles[scene.id]?.currentVersion);
  if (missingBody) return [{ kind: 'sceneTask', label: `写正文：#${missingBody.orderIndex}`, sceneId: missingBody.id, sceneTab: 'version' }];
  const missingSummary = progress.scenes.find((scene) => !progress.profiles[scene.id]?.latestSummary);
  if (missingSummary) return [{ kind: 'sceneTask', label: `确认摘要：#${missingSummary.orderIndex}`, sceneId: missingSummary.id, sceneTab: 'summary' }];
  const missingHandoff = progress.scenes.find((scene) => !progress.profiles[scene.id]?.latestHandoff);
  if (missingHandoff) return [{ kind: 'sceneTask', label: `补交接：#${missingHandoff.orderIndex}`, sceneId: missingHandoff.id, sceneTab: 'handoff' }];
  if (!chapter.currentVersionId) return [{ kind: 'assembleChapter', label: '装配章节正文' }];
  if (!profile?.currentSummary) return [{ kind: 'rollupSummary', label: '汇总章节摘要' }];
  return [{ kind: 'chapterComplete', label: '本章完成，进入下一章' }];
}

export function normalizeNullableFields(values: Record<string, unknown>, fields: string[]) {
  return Object.fromEntries(fields.map((field) => [field, normalizeString(values[field])])) as Record<string, string | null | undefined>;
}

export function normalizeString(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return String(value);
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function parseStructuredField(value: unknown) {
  const text = normalizeString(value);
  if (!text) return undefined;
  try { return JSON.parse(text); } catch { return text; }
}

export function stripUndefined<T extends object>(record: T) {
  Object.keys(record).forEach((key) => { if ((record as Record<string, unknown>)[key] === undefined) delete (record as Record<string, unknown>)[key]; });
}

export function jsonText(value: unknown) {
  if (value === undefined || value === null) return undefined;
  return JSON.stringify(value, null, 2);
}

export function displayValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(displayValue).filter(Boolean).join('、');
  if (typeof value === 'object') return Object.entries(value as Record<string, unknown>).filter(([, entry]) => displayValue(entry)).map(([key, entry]) => `${key}：${displayValue(entry)}`).join('\n');
  return String(value);
}

export function filterRelevantDrafts(drafts: GeneratedDraft[], chapterId?: string, sceneId?: string) {
  return drafts.filter((draft) => {
    if (draft.status !== 'pending') return false;
    if (draft.targetType === 'chapter_version' || draft.targetType === 'chapter_summary' || draft.targetType === 'chapter_scenes') {
      return Boolean(chapterId && draft.targetId === chapterId);
    }
    if (
      draft.targetType === 'scene_version' ||
      draft.targetType === 'scene_plan' ||
      draft.targetType === 'scene_summary' ||
      draft.targetType === 'scene_handoff'
    ) {
      return Boolean(sceneId && draft.targetId === sceneId);
    }
    return false;
  });
}

export function parseJsonObject(text: string) {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Payload 必须是 JSON object');
  return parsed;
}

export function safeStringify(value: unknown) {
  try {
    return JSON.stringify(value ?? {}, null, 2);
  } catch {
    return '{}';
  }
}

export function draftPayloadPreview(value: unknown) {
  if (!value || typeof value !== 'object') return '';
  const record = value as Record<string, unknown>;
  if (Array.isArray(record.scenes)) {
    const lines = record.scenes
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, index) => `${index + 1}. ${typeof item.title === 'string' && item.title.trim() ? item.title.trim() : `场景 ${index + 1}`}${typeof item.goal === 'string' && item.goal.trim() ? ` — ${item.goal.trim()}` : ''}`);
    if (lines.length) return lines.join('\n');
  }
  const content = typeof record.content === 'string' ? record.content : typeof record.summary === 'string' ? record.summary : '';
  if (content) return content;
  const handoffLines = [
    Array.isArray(record.nextSceneMust) && record.nextSceneMust.length ? `下场必接：${displayValue(record.nextSceneMust)}` : '',
    Array.isArray(record.readerKnows) && record.readerKnows.length ? `读者已知：${displayValue(record.readerKnows)}` : '',
    Array.isArray(record.openQuestions) && record.openQuestions.length ? `未解悬念：${displayValue(record.openQuestions)}` : '',
  ].filter(Boolean);
  if (handoffLines.length) return handoffLines.join('\n');
  const planSummary = [record.title, record.goal, record.outline].filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  if (planSummary.length) return planSummary.join('\n');
  return safeStringify(value);
}

export function draftTargetLabel(targetType: string) {
  if (targetType === 'chapter_version') return '章节正文';
  if (targetType === 'chapter_scenes') return '章节拆解场景';
  if (targetType === 'scene_version') return '场景正文';
  if (targetType === 'scene_plan') return '场景计划';
  if (targetType === 'scene_summary') return '场景摘要';
  if (targetType === 'scene_handoff') return '场景交接';
  if (targetType === 'chapter_summary') return '章节摘要';
  return targetType;
}
