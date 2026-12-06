import { readPartialJson } from '../../shared/api/partialJson';
import type { GenerationSource } from '../../shared/ui/workbench/generationDisplay';
import type { PreviewField } from '../../shared/ui/workbench/StreamingPreview';
import type {
  ChapterSceneDraftItem,
  ChapterSummaryDraftPayload,
  ChapterVersionDraftPayload,
  GeneratedDraft,
  SceneHandoffDraftPayload,
  ScenePlanDraftPayload,
  SceneSummaryDraftPayload,
  SceneVersionDraftPayload,
} from '../ai-drafts/types';

export const scenePlanFieldMeta = [
  { key: 'title', label: '计划标题', multiline: false },
  { key: 'goal', label: '场景目标', multiline: true },
  { key: 'outline', label: '展开大纲', multiline: true },
  { key: 'conflict', label: '核心冲突', multiline: true },
  { key: 'choice', label: '人物选择', multiline: true },
  { key: 'consequence', label: '后果变化', multiline: true },
  { key: 'readerPromise', label: '读者承诺', multiline: true },
  { key: 'readerPayoff', label: '伏笔兑现', multiline: true },
  { key: 'nextHook', label: '下一场钩子', multiline: true },
] as const;

export type ScenePlanFieldKey = (typeof scenePlanFieldMeta)[number]['key'];

export const sceneSummaryListFieldMeta = [
  { key: 'keyEvents', label: '关键事件', placeholder: '每行一条，例如：林砚潜入货栈核对铁箱编号' },
  { key: 'characterChanges', label: '人物变化', placeholder: '每行一条，例如：林砚察觉旧友有所隐瞒' },
  { key: 'newFacts', label: '本场新增事实', placeholder: '每行一条，例如：编号 047 指向三年前沉船' },
  { key: 'readerVisibleInfo', label: '读者可见信息', placeholder: '每行一条，例如：港口铜钟拉响，码头进入戒严' },
] as const;

export type SceneSummaryListFieldKey = (typeof sceneSummaryListFieldMeta)[number]['key'];

export const sceneHandoffListFieldMeta = [
  { key: 'nextSceneMust', label: '下一场必须接住', placeholder: '每行一条，例如：正面处理林砚脱身与暗哨追捕' },
  { key: 'readerKnows', label: '读者此时已知', placeholder: '每行一条，例如：货栈藏有旧案铁箱' },
  { key: 'actualChanges', label: '局面实际变化', placeholder: '每行一条，例如：港口开始封锁，原定撤离路线失效' },
  { key: 'openQuestions', label: '未解悬念', placeholder: '每行一条，例如：暗哨是否看清林砚正脸' },
  { key: 'promisesOpened', label: '新立承诺 / 伏笔', placeholder: '每行一条' },
  { key: 'promisesClosed', label: '本场已兑现承诺', placeholder: '每行一条' },
  { key: 'riskNotes', label: '下场衔接风险提醒', placeholder: '每行一条，例如：勿提前暴露内线真实身份' },
] as const;

export type SceneHandoffListFieldKey = (typeof sceneHandoffListFieldMeta)[number]['key'];

export const chapterSummaryListFieldMeta = [
  { key: 'keyEvents', label: '关键事件', placeholder: '每行一条，例如：林砚潜入货栈核对铁箱编号并撤至旧灯塔' },
  { key: 'characterChanges', label: '人物变化', placeholder: '每行一条，例如：林砚放弃对巡防队的幻想，决定单线追查' },
  { key: 'newFacts', label: '本章新增事实', placeholder: '每行一条，例如：编号 047 铁箱源自三年前沉没货轮' },
] as const;

export type ChapterSummaryListFieldKey = (typeof chapterSummaryListFieldMeta)[number]['key'];

export const chapterScenePreviewFields = [
  { key: 'goal', label: '场景目标' },
  { key: 'storyTimeLabel', label: '故事时间' },
  { key: 'povCharacterName', label: 'POV 人物' },
  { key: 'primaryLocationName', label: '主要地点' },
  { key: 'outline', label: '大纲' },
  { key: 'conflict', label: '核心冲突' },
  { key: 'choice', label: '人物选择' },
  { key: 'consequence', label: '后果变化' },
  { key: 'readerPromise', label: '读者承诺' },
  { key: 'readerPayoff', label: '伏笔兑现' },
  { key: 'nextHook', label: '下一场钩子' },
] as const;

export function chapterScenesStorageKey(projectId: string, chapterId: string) {
  return `ai-novel:stream:chapter-scenes:${projectId}:${chapterId}`;
}

export function scenePlanStorageKey(projectId: string, sceneId: string) {
  return `ai-novel:stream:scene-plan:${projectId}:${sceneId}`;
}

export function sceneVersionStorageKey(projectId: string, sceneId: string) {
  return `ai-novel:stream:scene-version:${projectId}:${sceneId}`;
}

export function sceneRecapStorageKey(projectId: string, sceneId: string) {
  return `ai-novel:stream:scene-recap:${projectId}:${sceneId}`;
}

export function chapterVersionStorageKey(projectId: string, chapterId: string) {
  return `ai-novel:stream:chapter-version:${projectId}:${chapterId}`;
}

export function chapterSummaryStorageKey(projectId: string, chapterId: string) {
  return `ai-novel:stream:chapter-summary:${projectId}:${chapterId}`;
}

export function isStructuredSceneDraft(draft: GeneratedDraft) {
  return (
    draft.targetType === 'chapter_scenes' ||
    draft.targetType === 'chapter_version' ||
    draft.targetType === 'chapter_summary' ||
    draft.targetType === 'scene_plan' ||
    draft.targetType === 'scene_version' ||
    draft.targetType === 'scene_summary' ||
    draft.targetType === 'scene_handoff'
  );
}

function textValue(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function trimNullable(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function stringListValue(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    return linesToStringList(value);
  }
  return [];
}

export function linesToStringList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•·\d.、)\s]+/, '').trim())
    .filter(Boolean);
}

export function stringListToLines(items: string[] | undefined): string {
  return (items ?? []).join('\n');
}

export function countProseWords(content: string): number {
  return content.replace(/\s+/g, '').length;
}

export function normalizeChapterScenesPayload(payload: unknown): ChapterSceneDraftItem[] {
  if (!payload || typeof payload !== 'object') return [];
  const raw = (payload as Record<string, unknown>).scenes;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .map((item, index) => ({
      title: textValue(item.title).trim() || `场景 ${index + 1}`,
      goal: trimNullable(item.goal),
      storyTimeLabel: trimNullable(item.storyTimeLabel),
      povCharacterId: trimNullable(item.povCharacterId),
      povCharacterName: trimNullable(item.povCharacterName),
      primaryLocationId: trimNullable(item.primaryLocationId),
      primaryLocationName: trimNullable(item.primaryLocationName),
      outline: trimNullable(item.outline),
      conflict: trimNullable(item.conflict),
      choice: trimNullable(item.choice),
      consequence: trimNullable(item.consequence),
      readerPromise: trimNullable(item.readerPromise),
      readerPayoff: trimNullable(item.readerPayoff),
      nextHook: trimNullable(item.nextHook),
    }));
}

export function normalizeScenePlanPayload(payload: unknown): ScenePlanDraftPayload {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {};
  const record = payload as Record<string, unknown>;
  return {
    title: trimNullable(record.title),
    goal: trimNullable(record.goal),
    outline: trimNullable(record.outline),
    conflict: trimNullable(record.conflict),
    choice: trimNullable(record.choice),
    consequence: trimNullable(record.consequence),
    readerPromise: trimNullable(record.readerPromise),
    readerPayoff: trimNullable(record.readerPayoff),
    nextHook: trimNullable(record.nextHook),
  };
}

export function serializeChapterScenesPayload(items: ChapterSceneDraftItem[]) {
  return {
    scenes: items.map((item) => ({
      title: item.title.trim(),
      goal: trimNullable(item.goal),
      storyTimeLabel: trimNullable(item.storyTimeLabel),
      povCharacterId: trimNullable(item.povCharacterId),
      povCharacterName: trimNullable(item.povCharacterName),
      primaryLocationId: trimNullable(item.primaryLocationId),
      primaryLocationName: trimNullable(item.primaryLocationName),
      outline: trimNullable(item.outline),
      conflict: trimNullable(item.conflict),
      choice: trimNullable(item.choice),
      consequence: trimNullable(item.consequence),
      readerPromise: trimNullable(item.readerPromise),
      readerPayoff: trimNullable(item.readerPayoff),
      nextHook: trimNullable(item.nextHook),
    })),
  };
}

export function serializeScenePlanPayload(plan: ScenePlanDraftPayload) {
  return {
    title: trimNullable(plan.title),
    goal: trimNullable(plan.goal),
    outline: trimNullable(plan.outline),
    conflict: trimNullable(plan.conflict),
    choice: trimNullable(plan.choice),
    consequence: trimNullable(plan.consequence),
    readerPromise: trimNullable(plan.readerPromise),
    readerPayoff: trimNullable(plan.readerPayoff),
    nextHook: trimNullable(plan.nextHook),
  };
}

export function normalizeSceneVersionPayload(payload: unknown): SceneVersionDraftPayload {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { content: '', changeSummary: null, basedOnVersionId: null, wordCount: 0 };
  }
  const record = payload as Record<string, unknown>;
  const content = textValue(record.content);
  return {
    content,
    changeSummary: trimNullable(record.changeSummary),
    basedOnVersionId: trimNullable(record.basedOnVersionId),
    wordCount: typeof record.wordCount === 'number' ? record.wordCount : countProseWords(content),
  };
}

export function serializeSceneVersionPayload(version: SceneVersionDraftPayload) {
  const content = version.content.trim();
  return {
    content,
    changeSummary: trimNullable(version.changeSummary),
    basedOnVersionId: trimNullable(version.basedOnVersionId),
    wordCount: countProseWords(content),
  };
}

export function normalizeSceneSummaryPayload(payload: unknown): SceneSummaryDraftPayload {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { sceneVersionId: null, summary: '', keyEvents: [], characterChanges: [], newFacts: [], readerVisibleInfo: [] };
  }
  const record = payload as Record<string, unknown>;
  return {
    sceneVersionId: trimNullable(record.sceneVersionId),
    summary: textValue(record.summary).trim(),
    keyEvents: stringListValue(record.keyEvents),
    characterChanges: stringListValue(record.characterChanges),
    newFacts: stringListValue(record.newFacts),
    readerVisibleInfo: stringListValue(record.readerVisibleInfo),
  };
}

export function serializeSceneSummaryPayload(summary: SceneSummaryDraftPayload) {
  return {
    sceneVersionId: trimNullable(summary.sceneVersionId),
    summary: summary.summary.trim(),
    keyEvents: summary.keyEvents.map((item) => item.trim()).filter(Boolean),
    characterChanges: summary.characterChanges.map((item) => item.trim()).filter(Boolean),
    newFacts: summary.newFacts.map((item) => item.trim()).filter(Boolean),
    readerVisibleInfo: summary.readerVisibleInfo.map((item) => item.trim()).filter(Boolean),
  };
}

export function normalizeSceneHandoffPayload(payload: unknown): SceneHandoffDraftPayload {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      sceneVersionId: null,
      nextSceneId: null,
      readerKnows: [],
      actualChanges: [],
      openQuestions: [],
      promisesOpened: [],
      promisesClosed: [],
      nextSceneMust: [],
      riskNotes: [],
    };
  }
  const record = payload as Record<string, unknown>;
  return {
    sceneVersionId: trimNullable(record.sceneVersionId),
    nextSceneId: trimNullable(record.nextSceneId),
    readerKnows: stringListValue(record.readerKnows),
    actualChanges: stringListValue(record.actualChanges),
    openQuestions: stringListValue(record.openQuestions),
    promisesOpened: stringListValue(record.promisesOpened),
    promisesClosed: stringListValue(record.promisesClosed),
    nextSceneMust: stringListValue(record.nextSceneMust),
    riskNotes: stringListValue(record.riskNotes),
  };
}

export function serializeSceneHandoffPayload(handoff: SceneHandoffDraftPayload) {
  return {
    sceneVersionId: trimNullable(handoff.sceneVersionId),
    nextSceneId: trimNullable(handoff.nextSceneId),
    readerKnows: handoff.readerKnows.map((item) => item.trim()).filter(Boolean),
    actualChanges: handoff.actualChanges.map((item) => item.trim()).filter(Boolean),
    openQuestions: handoff.openQuestions.map((item) => item.trim()).filter(Boolean),
    promisesOpened: handoff.promisesOpened.map((item) => item.trim()).filter(Boolean),
    promisesClosed: handoff.promisesClosed.map((item) => item.trim()).filter(Boolean),
    nextSceneMust: handoff.nextSceneMust.map((item) => item.trim()).filter(Boolean),
    riskNotes: handoff.riskNotes.map((item) => item.trim()).filter(Boolean),
  };
}

export function hasMeaningfulHandoff(handoff: SceneHandoffDraftPayload): boolean {
  return sceneHandoffListFieldMeta.some(({ key }) => handoff[key].some((item) => item.trim().length > 0));
}

export function normalizeChapterVersionPayload(payload: unknown): ChapterVersionDraftPayload {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { content: '', changeSummary: null, basedOnVersionId: null, wordCount: 0 };
  }
  const record = payload as Record<string, unknown>;
  const content = textValue(record.content);
  return {
    content,
    changeSummary: trimNullable(record.changeSummary),
    basedOnVersionId: trimNullable(record.basedOnVersionId),
    wordCount: typeof record.wordCount === 'number' ? record.wordCount : countProseWords(content),
  };
}

export function serializeChapterVersionPayload(version: ChapterVersionDraftPayload) {
  const content = version.content.trim();
  return {
    content,
    changeSummary: trimNullable(version.changeSummary),
    basedOnVersionId: trimNullable(version.basedOnVersionId),
    wordCount: countProseWords(content),
  };
}

export function normalizeChapterSummaryPayload(payload: unknown): ChapterSummaryDraftPayload {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { chapterVersionId: null, summary: '', keyEvents: [], characterChanges: [], newFacts: [] };
  }
  const record = payload as Record<string, unknown>;
  return {
    chapterVersionId: trimNullable(record.chapterVersionId),
    summary: textValue(record.summary).trim(),
    keyEvents: stringListValue(record.keyEvents),
    characterChanges: stringListValue(record.characterChanges),
    newFacts: stringListValue(record.newFacts),
  };
}

export function serializeChapterSummaryPayload(summary: ChapterSummaryDraftPayload) {
  return {
    chapterVersionId: trimNullable(summary.chapterVersionId),
    summary: summary.summary.trim(),
    keyEvents: summary.keyEvents.map((item) => item.trim()).filter(Boolean),
    characterChanges: summary.characterChanges.map((item) => item.trim()).filter(Boolean),
    newFacts: summary.newFacts.map((item) => item.trim()).filter(Boolean),
  };
}

export function chapterScenesPreviewGroups(text: string): { title?: string; fields: PreviewField[] }[] {
  const parsed = readPartialJson(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const scenes = (parsed as Record<string, unknown>).scenes;
  if (!Array.isArray(scenes)) return [];
  return scenes
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .map((item, index) => {
      const title = textValue(item.title).trim() || `场景 ${index + 1}`;
      const fields: PreviewField[] = chapterScenePreviewFields
        .map(({ key, label }) => ({ label, value: textValue(item[key]).trim() }))
        .filter((entry) => entry.value.length > 0);
      return { title: `第 ${index + 1} 场 · ${title}`, fields };
    })
    .filter((group) => group.fields.length > 0 || Boolean(group.title));
}

export function scenePlanPreviewGroups(text: string): { title?: string; fields: PreviewField[] }[] {
  const parsed = readPartialJson(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const record = parsed as Record<string, unknown>;
  const fields: PreviewField[] = scenePlanFieldMeta
    .map(({ key, label }) => ({ label, value: textValue(record[key]).trim() }))
    .filter((entry) => entry.value.length > 0);
  if (fields.length === 0) return [];
  return [{ title: textValue(record.title).trim() || '场景计划草案', fields }];
}

export function sceneVersionPreviewGroups(text: string): { title?: string; fields: PreviewField[] }[] {
  const parsed = readPartialJson(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const record = parsed as Record<string, unknown>;
  const changeSummary = textValue(record.changeSummary).trim();
  const content = textValue(record.content).trim();
  const fields: PreviewField[] = [];
  if (changeSummary) fields.push({ label: '版本说明', value: changeSummary });
  if (content) fields.push({ label: `正文草稿（已生成约 ${countProseWords(content)} 字）`, value: content });
  if (fields.length === 0) return [];
  return [{ title: '场景正文草案', fields }];
}

function previewListValue(value: unknown): string {
  const list = stringListValue(value);
  return list.length > 0 ? list.map((item) => `· ${item}`).join('\n') : '';
}

export function sceneRecapPreviewGroups(text: string): { title?: string; fields: PreviewField[] }[] {
  const parsed = readPartialJson(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const record = parsed as Record<string, unknown>;
  const groups: { title?: string; fields: PreviewField[] }[] = [];

  const summaryObj = record.summary && typeof record.summary === 'object' && !Array.isArray(record.summary)
    ? (record.summary as Record<string, unknown>)
    : undefined;
  if (summaryObj) {
    const fields: PreviewField[] = [];
    const summaryText = textValue(summaryObj.summary).trim();
    if (summaryText) fields.push({ label: '场景摘要', value: summaryText });
    for (const { key, label } of sceneSummaryListFieldMeta) {
      const value = previewListValue(summaryObj[key]);
      if (value) fields.push({ label, value });
    }
    if (fields.length > 0) groups.push({ title: '场景摘要草案（draft）', fields });
  }

  const handoffObj = record.handoff && typeof record.handoff === 'object' && !Array.isArray(record.handoff)
    ? (record.handoff as Record<string, unknown>)
    : undefined;
  if (handoffObj) {
    const fields: PreviewField[] = [];
    for (const { key, label } of sceneHandoffListFieldMeta) {
      const value = previewListValue(handoffObj[key]);
      if (value) fields.push({ label, value });
    }
    if (fields.length > 0) groups.push({ title: '场景交接草案（draft）', fields });
  }

  return groups;
}

export function chapterVersionPreviewGroups(text: string): { title?: string; fields: PreviewField[] }[] {
  const parsed = readPartialJson(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const record = parsed as Record<string, unknown>;
  const changeSummary = textValue(record.changeSummary).trim();
  const content = textValue(record.content).trim();
  const fields: PreviewField[] = [];
  if (changeSummary) fields.push({ label: '版本说明', value: changeSummary });
  if (content) fields.push({ label: `章节正文草稿（已生成约 ${countProseWords(content)} 字）`, value: content });
  if (fields.length === 0) return [];
  return [{ title: '章节正文草案', fields }];
}

export function chapterSummaryPreviewGroups(text: string): { title?: string; fields: PreviewField[] }[] {
  const parsed = readPartialJson(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const record = parsed as Record<string, unknown>;
  const fields: PreviewField[] = [];
  const summaryText = textValue(record.summary).trim();
  if (summaryText) fields.push({ label: '章节摘要', value: summaryText });
  for (const { key, label } of chapterSummaryListFieldMeta) {
    const value = previewListValue(record[key]);
    if (value) fields.push({ label, value });
  }
  if (fields.length === 0) return [];
  return [{ title: '章节摘要草案（draft）', fields }];
}

export function buildSceneGenerationSources(payload: Record<string, unknown> | undefined): GenerationSource[] {
  if (!payload) return [];
  const sources: GenerationSource[] = [];
  const project = payload.project as Record<string, unknown> | undefined;
  if (project?.id) {
    sources.push({ id: `project:${project.id}`, kind: '小说设定', name: textValue(project.title) || '当前小说', note: textValue(project.logline) || undefined });
  }
  const volume = payload.volume as Record<string, unknown> | undefined;
  if (volume?.id) {
    sources.push({ id: `volume:${volume.id}`, kind: '所属分卷', name: textValue(volume.title) || '分卷', note: textValue(volume.goal) || undefined });
  }
  const chapter = payload.chapter as Record<string, unknown> | undefined;
  if (chapter?.id) {
    sources.push({ id: `chapter:${chapter.id}`, kind: '当前章节', name: textValue(chapter.title) || '章节', note: textValue(chapter.goal) || undefined });
  }
  const chapterPlan = payload.chapterPlan as Record<string, unknown> | undefined;
  if (chapterPlan?.id) {
    sources.push({ id: `chapterPlan:${chapterPlan.id}`, kind: '章节计划', name: textValue(chapterPlan.title) || '章纲', note: textValue(chapterPlan.goal) || textValue(chapterPlan.outline) || undefined });
  }
  const scene = payload.scene as Record<string, unknown> | undefined;
  if (scene?.id) {
    sources.push({ id: `scene:${scene.id}`, kind: '当前场景', name: textValue(scene.title) || '场景', note: textValue(scene.goal) || undefined });
  }
  const scenePlan = payload.scenePlan as Record<string, unknown> | undefined;
  if (scenePlan?.id) {
    sources.push({ id: `scenePlan:${scenePlan.id}`, kind: '当前计划', name: textValue(scenePlan.title) || '场景计划', note: textValue(scenePlan.goal) || textValue(scenePlan.outline) || undefined });
  }
  const currentVersion = payload.currentVersion as Record<string, unknown> | undefined;
  if (currentVersion?.id) {
    const content = textValue(currentVersion.content);
    const words = typeof currentVersion.wordCount === 'number' ? currentVersion.wordCount : countProseWords(content);
    sources.push({
      id: `sceneVersion:${currentVersion.id}`,
      kind: '当前正文',
      name: `已激活正文（约 ${words} 字）`,
      note: textValue(currentVersion.changeSummary) || undefined,
    });
  }
  const nextScene = payload.nextScene as Record<string, unknown> | undefined;
  if (nextScene?.id) {
    sources.push({ id: `nextScene:${nextScene.id}`, kind: '下一场目标', name: textValue(nextScene.title) || `场景 #${nextScene.orderIndex ?? ''}`, note: textValue(nextScene.goal) || undefined });
  }
  const existingScenes = payload.existingScenes as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(existingScenes) && existingScenes.length > 0) {
    sources.push({
      id: 'existing-scenes',
      kind: '已有场景',
      name: `本章已有 ${existingScenes.length} 个场景`,
      note: existingScenes.map((item) => textValue(item.title) || `#${item.orderIndex}`).join(' / '),
    });
  }
  const chapterSceneItems = payload.scenes as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(chapterSceneItems) && chapterSceneItems.length > 0) {
    sources.push({
      id: 'chapter-scenes',
      kind: '本章场景',
      name: `包含 ${chapterSceneItems.length} 个场景上下文`,
      note: chapterSceneItems.map((item) => textValue(item.title) || `#${item.orderIndex}`).join(' / '),
    });
  }
  const confirmedSceneSummaries = payload.confirmedSceneSummaries as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(confirmedSceneSummaries) && confirmedSceneSummaries.length > 0) {
    sources.push({
      id: 'confirmed-scene-summaries',
      kind: '场景摘要',
      name: `${confirmedSceneSummaries.length} 份已确认场景摘要`,
    });
  }
  const prevChapters = payload.previousChapterSummaries as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(prevChapters) && prevChapters.length > 0) {
    sources.push({
      id: 'prev-chapters',
      kind: '前序章摘',
      name: `${prevChapters.length} 份已确认前章摘要`,
    });
  }
  const prevSceneSummaries = payload.previousSceneSummaries as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(prevSceneSummaries) && prevSceneSummaries.length > 0) {
    sources.push({
      id: 'prev-scene-summaries',
      kind: '前场摘要',
      name: `${prevSceneSummaries.length} 份同章前序已确认摘要`,
    });
  }
  const prevHandoff = payload.previousHandoff as Record<string, unknown> | undefined;
  if (prevHandoff?.id) {
    sources.push({ id: `handoff:${prevHandoff.id}`, kind: '上一场交接', name: '已确认场景交接' });
  }
  const related = payload.related as Record<string, unknown> | undefined;
  const pov = (related?.povCharacter ?? payload.povCharacter) as Record<string, unknown> | undefined;
  if (pov?.id) sources.push({ id: `pov:${pov.id}`, kind: 'POV 人物', name: textValue(pov.name) });
  const loc = (related?.primaryLocation ?? payload.primaryLocation) as Record<string, unknown> | undefined;
  if (loc?.id) sources.push({ id: `loc:${loc.id}`, kind: '主要地点', name: textValue(loc.name) });
  const charDir = payload.characterDirectory as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(charDir) && charDir.length > 0) {
    sources.push({ id: 'char-dir', kind: '人物档案', name: `已建档 ${charDir.length} 位人物` });
  }
  const locDir = payload.locationDirectory as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(locDir) && locDir.length > 0) {
    sources.push({ id: 'loc-dir', kind: '地点档案', name: `已建档 ${locDir.length} 处地点` });
  }
  return sources;
}

export function createEmptyChapterSceneItem(index: number): ChapterSceneDraftItem {
  return {
    title: `新增场景 ${index + 1}`,
    goal: '',
    storyTimeLabel: '',
    povCharacterId: null,
    povCharacterName: null,
    primaryLocationId: null,
    primaryLocationName: null,
    outline: '',
    conflict: '',
    choice: '',
    consequence: '',
    readerPromise: '',
    readerPayoff: '',
    nextHook: '',
  };
}
