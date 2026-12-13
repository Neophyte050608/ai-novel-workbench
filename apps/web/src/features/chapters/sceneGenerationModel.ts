import { readPartialJson } from '../../shared/api/partialJson';
import type { GenerationSource } from '../../shared/ui/workbench/generationDisplay';
import type { PreviewField } from '../../shared/ui/workbench/StreamingPreview';
import type {
  ChapterSceneDraftItem, ChapterSummaryDraftPayload, ChapterVersionDraftPayload, GeneratedDraft,
  SceneHandoffDraftPayload, ScenePlanDraftPayload, SceneSummaryDraftPayload, SceneVersionDraftPayload,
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
  { key: 'goal', label: '场景目标' }, { key: 'storyTimeLabel', label: '故事时间' },
  { key: 'povCharacterName', label: 'POV 人物' }, { key: 'primaryLocationName', label: '主要地点' },
  { key: 'outline', label: '大纲' }, ...scenePlanFieldMeta.slice(3).map(({ key, label }) => ({ key, label })),
] as const;
export const chapterScenesStorageKey = (projectId: string, chapterId: string) => `ai-novel:stream:chapter-scenes:${projectId}:${chapterId}`;
export const scenePlanStorageKey = (projectId: string, sceneId: string) => `ai-novel:stream:scene-plan:${projectId}:${sceneId}`;
export const sceneVersionStorageKey = (projectId: string, sceneId: string) => `ai-novel:stream:scene-version:${projectId}:${sceneId}`;
export const sceneRecapStorageKey = (projectId: string, sceneId: string) => `ai-novel:stream:scene-recap:${projectId}:${sceneId}`;
export const chapterVersionStorageKey = (projectId: string, chapterId: string) => `ai-novel:stream:chapter-version:${projectId}:${chapterId}`;
export const chapterSummaryStorageKey = (projectId: string, chapterId: string) => `ai-novel:stream:chapter-summary:${projectId}:${chapterId}`;
export function isStructuredSceneDraft(draft: GeneratedDraft) {
  return ['chapter_scenes', 'chapter_version', 'chapter_summary', 'scene_plan', 'scene_version', 'scene_summary', 'scene_handoff'].includes(draft.targetType);
}
const textValue = (value: unknown) => typeof value === 'string' ? value : '';
const trimNullable = (value: unknown) => textValue(value).trim() || null;
const recordValue = (raw: unknown): Record<string, unknown> => raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
export function linesToStringList(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.replace(/^[-*•·\d.、)\s]+/, '').trim()).filter(Boolean);
}
export const stringListToLines = (items: string[] | undefined) => (items ?? []).join('\n');
export const countProseWords = (content: string) => content.replace(/\s+/g, '').length;
export function normalizeStringListField(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.map((item) => textValue(item).trim()).filter(Boolean) : typeof raw === 'string' ? linesToStringList(raw) : [];
}
function mapFields<K extends string, V>(keys: readonly K[], raw: Partial<Record<K, unknown>>, convert: (value: unknown) => V): Record<K, V> {
  return Object.fromEntries(keys.map((key) => [key, convert(raw[key])])) as Record<K, V>;
}
const planKeys = scenePlanFieldMeta.map(({ key }) => key);
const sceneKeys = ['goal', 'storyTimeLabel', 'povCharacterId', 'povCharacterName', 'primaryLocationId', 'primaryLocationName', ...planKeys.filter((key) => key !== 'title' && key !== 'goal')] as const;
const summaryKeys = sceneSummaryListFieldMeta.map(({ key }) => key);
const handoffKeys = sceneHandoffListFieldMeta.map(({ key }) => key);
const chapterKeys = chapterSummaryListFieldMeta.map(({ key }) => key);
export function normalizeChapterScenesPayload(payload: unknown): ChapterSceneDraftItem[] {
  const scenes = recordValue(payload).scenes;
  return Array.isArray(scenes) ? scenes.filter((item) => item && typeof item === 'object' && !Array.isArray(item)).map((raw, index) => ({
    title: textValue(raw.title).trim() || `场景 ${index + 1}`, ...mapFields(sceneKeys, raw, trimNullable),
  })) : [];
}
export function normalizeScenePlanPayload(payload: unknown): ScenePlanDraftPayload {
  return payload && typeof payload === 'object' && !Array.isArray(payload) ? mapFields(planKeys, recordValue(payload), trimNullable) : {};
}
export const serializeChapterScenesPayload = (items: ChapterSceneDraftItem[]) => ({
  scenes: items.map((item) => ({ title: item.title.trim(), ...mapFields(sceneKeys, item, trimNullable) })),
});
export const serializeScenePlanPayload = (plan: ScenePlanDraftPayload) => mapFields(planKeys, plan, trimNullable);
export function normalizeSceneVersionPayload(payload: unknown): SceneVersionDraftPayload {
  const raw = recordValue(payload), content = textValue(raw.content);
  return { content, changeSummary: trimNullable(raw.changeSummary), basedOnVersionId: trimNullable(raw.basedOnVersionId),
    wordCount: typeof raw.wordCount === 'number' ? raw.wordCount : countProseWords(content) };
}
export function serializeSceneVersionPayload(version: SceneVersionDraftPayload) {
  const content = version.content.trim();
  return { ...normalizeSceneVersionPayload(version), content, wordCount: countProseWords(content) };
}
export function normalizeSceneSummaryPayload(payload: unknown): SceneSummaryDraftPayload {
  const raw = recordValue(payload);
  return { sceneVersionId: trimNullable(raw.sceneVersionId), summary: textValue(raw.summary).trim(), ...mapFields(summaryKeys, raw, normalizeStringListField) };
}
export function serializeSceneSummaryPayload(summary: SceneSummaryDraftPayload) {
  return normalizeSceneSummaryPayload(summary);
}
export function normalizeSceneHandoffPayload(payload: unknown): SceneHandoffDraftPayload {
  const raw = recordValue(payload);
  return { sceneVersionId: trimNullable(raw.sceneVersionId), nextSceneId: trimNullable(raw.nextSceneId), ...mapFields(handoffKeys, raw, normalizeStringListField) };
}
export const serializeSceneHandoffPayload = (handoff: SceneHandoffDraftPayload) => normalizeSceneHandoffPayload(handoff);
export const hasMeaningfulHandoff = (handoff: SceneHandoffDraftPayload) => handoffKeys.some((key) => handoff[key].some((item) => item.trim().length > 0));
export const normalizeChapterVersionPayload: (payload: unknown) => ChapterVersionDraftPayload = normalizeSceneVersionPayload;
export const serializeChapterVersionPayload = (version: ChapterVersionDraftPayload) => serializeSceneVersionPayload(version);
export function normalizeChapterSummaryPayload(payload: unknown): ChapterSummaryDraftPayload {
  const raw = recordValue(payload);
  return { chapterVersionId: trimNullable(raw.chapterVersionId), summary: textValue(raw.summary).trim(), ...mapFields(chapterKeys, raw, normalizeStringListField) };
}
export const serializeChapterSummaryPayload = (summary: ChapterSummaryDraftPayload) => normalizeChapterSummaryPayload(summary);
type PreviewGroup = { title?: string; fields: PreviewField[] };
const previewRecord = (text: string) => recordValue(readPartialJson(text));
function previewFields(raw: Record<string, unknown>, meta: readonly { key: string; label: string }[], list = false) {
  return meta.map(({ key, label }) => ({ label, value: list ? normalizeStringListField(raw[key]).map((item) => `· ${item}`).join('\n') : textValue(raw[key]).trim() })).filter((field) => field.value);
}
export function chapterScenesPreviewGroups(text: string): PreviewGroup[] {
  const scenes = previewRecord(text).scenes;
  return Array.isArray(scenes) ? scenes.filter((item) => item && typeof item === 'object' && !Array.isArray(item)).map((item, index) => ({
    title: `第 ${index + 1} 场 · ${textValue(item.title).trim() || `场景 ${index + 1}`}`, fields: previewFields(item, chapterScenePreviewFields),
  })) : [];
}
export function scenePlanPreviewGroups(text: string): PreviewGroup[] {
  const raw = previewRecord(text), fields = previewFields(raw, scenePlanFieldMeta);
  return fields.length ? [{ title: textValue(raw.title).trim() || '场景计划草案', fields }] : [];
}
const changeSummaryMarker = '<<<CHANGE_SUMMARY>>>';
function prosePreviewText(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^(`{3,})[^`\r\n]*\r?\n([\s\S]*?)\r?\n(`{3,})$/);
  if (fenced) return fenced[3].length >= fenced[1].length ? fenced[2].trim() : trimmed;

  // An unfinished outer wrapper must not delay the prose preview until its closing fence.
  const opening = trimmed.match(/^(`{3,})[^`\r\n]*\r?\n/);
  if (!opening) return /^`{1,2}$|^`{3,}[^`\r\n]*\r?$/.test(trimmed) ? '' : trimmed;
  const body = trimmed.slice(opening[0].length);
  // A complete inner/ordinary block followed by prose is not an outer wrapper.
  if (/(?:^|\r?\n)`{3,}(?:\r?\n|$)/.test(body)) return trimmed;
  return body.replace(/\r?\n`{1,2}$/, '').trim();
}
function hidePartialSummaryMarker(text: string): string {
  for (let length = changeSummaryMarker.length - 1; length > 0; length--) {
    if (text.endsWith(changeSummaryMarker.slice(0, length))) return text.slice(0, -length).trim();
  }
  return text;
}
function versionPreview(text: string, chapter: boolean): PreviewGroup[] {
  const prose = prosePreviewText(text), markerIndex = prose.indexOf(changeSummaryMarker);
  const content = markerIndex < 0 ? hidePartialSummaryMarker(prose) : prose.slice(0, markerIndex).trim();
  const changeSummary = markerIndex < 0 ? '' : prose.slice(markerIndex + changeSummaryMarker.length).trim();
  const fields = previewFields({ content, changeSummary }, [{ key: 'changeSummary', label: '版本说明' }, {
    key: 'content', label: `${chapter ? '章节正文' : '正文'}草稿（已生成约 ${countProseWords(content)} 字）`,
  }]);
  return fields.length ? [{ title: chapter ? '章节正文草案' : '场景正文草案', fields }] : [];
}
export const sceneVersionPreviewGroups = (text: string) => versionPreview(text, false);
export const chapterVersionPreviewGroups = (text: string) => versionPreview(text, true);
function summaryPreview(raw: Record<string, unknown>, chapter: boolean): PreviewGroup[] {
  const fields = [...previewFields(raw, [{ key: 'summary', label: chapter ? '章节摘要' : '场景摘要' }]),
    ...previewFields(raw, chapter ? chapterSummaryListFieldMeta : sceneSummaryListFieldMeta, true)];
  return fields.length ? [{ title: chapter ? '章节摘要草案（draft）' : '场景摘要草案（draft）', fields }] : [];
}
export function sceneRecapPreviewGroups(text: string): PreviewGroup[] {
  const raw = previewRecord(text), fields = previewFields(recordValue(raw.handoff), sceneHandoffListFieldMeta, true);
  return [...summaryPreview(recordValue(raw.summary), false), ...(fields.length ? [{ title: '场景交接草案（draft）', fields }] : [])];
}
export const chapterSummaryPreviewGroups = (text: string) => summaryPreview(previewRecord(text), true);
export function buildSceneGenerationSources(payload: Record<string, unknown> | undefined): GenerationSource[] {
  if (!payload) return [];
  const sources: GenerationSource[] = [];
  const records = [
    ['project', '小说设定', '当前小说', 'logline'], ['volume', '所属分卷', '分卷', 'goal'],
    ['chapter', '当前章节', '章节', 'goal'], ['chapterPlan', '章节计划', '章纲', 'goal'],
    ['scene', '当前场景', '场景', 'goal'], ['scenePlan', '当前计划', '场景计划', 'goal'],
  ] as const;
  for (const [key, kind, fallback, noteKey] of records) {
    const raw = recordValue(payload[key]);
    if (raw.id) sources.push({ id: `${key}:${raw.id}`, kind, name: textValue(raw.title) || fallback,
      note: textValue(raw[noteKey]) || (key.endsWith('Plan') ? textValue(raw.outline) : '') || undefined });
  }
  const version = recordValue(payload.currentVersion);
  if (version.id) sources.push({ id: `sceneVersion:${version.id}`, kind: '当前正文',
    name: `已激活正文（约 ${typeof version.wordCount === 'number' ? version.wordCount : countProseWords(textValue(version.content))} 字）`,
    note: textValue(version.changeSummary) || undefined });
  const next = recordValue(payload.nextScene);
  if (next.id) sources.push({ id: `nextScene:${next.id}`, kind: '下一场目标', name: textValue(next.title) || `场景 #${next.orderIndex ?? ''}`, note: textValue(next.goal) || undefined });
  const lists = [
    ['existingScenes', 'existing-scenes', '已有场景', (n: number) => `本章已有 ${n} 个场景`, true],
    ['scenes', 'chapter-scenes', '本章场景', (n: number) => `包含 ${n} 个场景上下文`, true],
    ['confirmedSceneSummaries', 'confirmed-scene-summaries', '场景摘要', (n: number) => `${n} 份已确认场景摘要`, false],
    ['previousChapterSummaries', 'prev-chapters', '前序章摘', (n: number) => `${n} 份已确认前章摘要`, false],
    ['previousSceneSummaries', 'prev-scene-summaries', '前场摘要', (n: number) => `${n} 份同章前序已确认摘要`, false],
    ['previousSceneHandoffs', 'prev-scene-handoffs', '前场交接', (n: number) => `${n} 份同章前序已确认交接`, false],
  ] as const;
  for (const [key, id, kind, name, titles] of lists) {
    const items = payload[key];
    if (Array.isArray(items) && items.length) sources.push({ id, kind, name: name(items.length),
      ...(items.some((item) => {
        const raw = recordValue(item);
        return raw.stale === true || recordValue(raw.confirmedSummary).stale === true || recordValue(raw.confirmedHandoff).stale === true;
      }) ? { stale: true } : {}),
      ...(titles ? { note: items.map((item) => textValue(item.title) || `#${item.orderIndex}`).join(' / ') } : {}) });
  }
  const handoff = recordValue(payload.previousHandoff);
  if (handoff.id) sources.push({ id: `handoff:${handoff.id}`, kind: '上一场交接', name: '已确认场景交接',
    ...(handoff.stale === true ? { stale: true } : {}) });
  const chapterSummary = recordValue(payload.currentChapterSummary);
  if (chapterSummary.id) sources.push({ id: `chapter-summary:${chapterSummary.id}`, kind: '当前章摘', name: '已确认章节摘要',
    ...(chapterSummary.stale === true ? { stale: true } : {}) });
  const related = recordValue(payload.related);
  for (const [key, prefix, kind] of [['povCharacter', 'pov', 'POV 人物'], ['primaryLocation', 'loc', '主要地点']] as const) {
    const raw = recordValue(related[key] ?? payload[key]);
    if (raw.id) sources.push({ id: `${prefix}:${raw.id}`, kind, name: textValue(raw.name) });
  }
  for (const [key, id, kind, unit] of [['characterDirectory', 'char-dir', '人物档案', '位人物'], ['locationDirectory', 'loc-dir', '地点档案', '处地点']] as const) {
    const items = payload[key];
    if (Array.isArray(items) && items.length) sources.push({ id, kind, name: `已建档 ${items.length} ${unit}` });
  }
  return sources;
}
export function createEmptyChapterSceneItem(index: number): ChapterSceneDraftItem {
  return { title: `新增场景 ${index + 1}`, ...mapFields(sceneKeys, {}, () => ''), povCharacterId: null,
    povCharacterName: null, primaryLocationId: null, primaryLocationName: null };
}
