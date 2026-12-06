import { statusLabel, statusOptions } from '../../shared/i18n/status';
import { formatDate as formatSharedDate } from '../../shared/i18n/formatDate';
import type { Chapter } from '../chapters/types';
import type { Scene, SceneHandoff, SceneHandoffInput, SceneInput, ScenePlan, ScenePlanInput, SceneSummary, SceneSummaryInput, SceneVersion, SceneVersionInput } from './types';

export type SceneChildKind = 'plans' | 'versions' | 'summaries' | 'handoffs';
export type SceneChild = ScenePlan | SceneVersion | SceneSummary | SceneHandoff;
export type SceneChildInput = ScenePlanInput | SceneVersionInput | SceneSummaryInput | SceneHandoffInput;
export type SceneChildConfig<T extends SceneChild = SceneChild> = {
  kind: SceneChildKind;
  title: string;
  addLabel: string;
  fields: SceneField[];
  requiredFields?: string[];
  longFields?: string[];
  jsonFields?: string[];
  defaults?: Record<string, unknown>;
  getTitle: (item: T) => string;
  getSummary?: (item: T) => string | undefined;
  canActivate?: boolean;
};
export type SelectOption = { label: string; value: string };
export type SceneField = { key: string; label: string; long?: boolean; options?: SelectOption[]; placeholder?: string };

export type DraftChild = { id: string; fields: Record<string, unknown> };
export type EditingChildState = { item: SceneChild | DraftChild; projectId: string; sceneId: string; kind: SceneChildKind; formKey?: string; pendingActivation?: boolean; savedValues?: Record<string, unknown> };

const sceneStatusOptions = statusOptions(['planned', 'writing', 'reviewing', 'done'] as const);

const sceneSourceOptions = [{ label: '手动记录', value: 'user' }, { label: '导入内容', value: 'imported' }, { label: '智能辅助', value: 'ai' }];

export const sceneFields: SceneField[] = [
  { key: 'title', label: '场景标题' },
  { key: 'status', label: '状态', options: sceneStatusOptions },
  { key: 'orderIndex', label: '排序' },
  { key: 'goal', label: '场景目标', long: true },
  { key: 'storyTimeLabel', label: '故事时间' },
  { key: 'povCharacterId', label: 'POV 人物' },
  { key: 'primaryLocationId', label: '主要地点' },
];

export const childConfigs: Record<SceneChildKind, SceneChildConfig> = {
  plans: {
    kind: 'plans',
    title: '场景计划',
    addLabel: '新增场景计划',
    canActivate: true,
    fields: [
      { key: 'title', label: '标题' },
      { key: 'orderIndex', label: '排序' },
      { key: 'goal', label: '目标', long: true },
      { key: 'outline', label: '梗概', long: true },
      { key: 'conflict', label: '冲突', long: true },
      { key: 'choice', label: '选择', long: true },
      { key: 'consequence', label: '后果', long: true },
      { key: 'readerPromise', label: '读者期待', long: true },
      { key: 'readerPayoff', label: '读者回报', long: true },
      { key: 'nextHook', label: '下一场钩子', long: true },
      { key: 'constraints', label: '补充要求', long: true, placeholder: '可写节奏、视角、禁忌或必须保留的信息' },
    ],
    longFields: ['goal', 'outline', 'conflict', 'choice', 'consequence', 'readerPromise', 'readerPayoff', 'nextHook', 'constraints'],
    jsonFields: ['constraints'],
    getTitle: (item) => (item as ScenePlan).title || (item as ScenePlan).goal || '未命名计划',
    getSummary: (item) => (item as ScenePlan).outline || (item as ScenePlan).conflict || undefined,
  },
  versions: {
    kind: 'versions',
    title: '正文版本',
    addLabel: '新增正文版本',
    canActivate: true,
    requiredFields: ['content'],
    fields: [
      { key: 'source', label: '来源', options: sceneSourceOptions },
      { key: 'wordCount', label: '字数' },
      { key: 'basedOnVersionId', label: '基于正文版本' },
      { key: 'changeSummary', label: '变更说明', long: true },
      { key: 'content', label: '正文', long: true },
    ],
    longFields: ['changeSummary', 'content'],
    defaults: { source: 'user' },
    getTitle: (item) => `版本 ${(item as SceneVersion).wordCount ?? countText((item as SceneVersion).content)} 字`,
    getSummary: (item) => (item as SceneVersion).changeSummary || (item as SceneVersion).content,
  },
  summaries: {
    kind: 'summaries',
    title: '场景摘要',
    addLabel: '新增场景摘要',
    requiredFields: ['summary'],
    fields: [
      { key: 'sceneVersionId', label: '关联正文版本' },
      { key: 'summary', label: '摘要', long: true },
      { key: 'keyEvents', label: '关键事件', long: true },
      { key: 'characterChanges', label: '人物变化', long: true },
      { key: 'locationChanges', label: '地点变化', long: true },
      { key: 'factionChanges', label: '势力变化', long: true },
      { key: 'worldRuleChanges', label: '世界规则变化', long: true },
      { key: 'newFacts', label: '新增事实', long: true },
      { key: 'readerVisibleInfo', label: '读者已知信息', long: true },
    ],
    jsonFields: ['keyEvents', 'characterChanges', 'locationChanges', 'factionChanges', 'worldRuleChanges', 'newFacts', 'readerVisibleInfo'],
    getTitle: (item) => shortText((item as SceneSummary).summary, 24) || '摘要',
    getSummary: (item) => (item as SceneSummary).summary,
  },
  handoffs: {
    kind: 'handoffs',
    title: '场景交接',
    addLabel: '新增场景交接',
    fields: [
      { key: 'sceneVersionId', label: '关联正文版本' },
      { key: 'nextSceneId', label: '下一场景' },
      { key: 'readerKnows', label: '读者已知信息', long: true },
      { key: 'actualChanges', label: '实际变化', long: true },
      { key: 'openQuestions', label: '未解问题', long: true },
      { key: 'promisesOpened', label: '新开期待', long: true },
      { key: 'promisesClosed', label: '兑现期待', long: true },
      { key: 'nextSceneMust', label: '下一场景必须处理', long: true },
      { key: 'riskNotes', label: '风险备注', long: true },
    ],
    jsonFields: ['readerKnows', 'actualChanges', 'openQuestions', 'promisesOpened', 'promisesClosed', 'nextSceneMust', 'riskNotes'],
    getTitle: (item) => shortText(displayValue((item as SceneHandoff).nextSceneMust) || displayValue((item as SceneHandoff).readerKnows), 24) || '交接',
    getSummary: (item) => displayValue((item as SceneHandoff).readerKnows) || displayValue((item as SceneHandoff).openQuestions),
  },
};

export function normalizeSceneInput(values: Record<string, unknown>): SceneInput {
  const input = normalizeByFields(values, sceneFields) as SceneInput;
  if (input.status === null || input.status === undefined) delete input.status;
  if (input.orderIndex === null || input.orderIndex === undefined) delete input.orderIndex;
  return input;
}

export function normalizeChildInput(values: Record<string, unknown>, config: SceneChildConfig, existing?: SceneChild, changedFields: Set<string> = new Set()): SceneChildInput {
  assertRequiredFields(values, config);
  const input = normalizeByFields(values, config.fields);
  for (const key of config.jsonFields ?? []) {
    if (existing && !changedFields.has(key)) {
      delete input[key];
      continue;
    }
    input[key] = parseStructuredField(values[key]);
  }
  if (config.kind === 'versions') {
    if (input.source === null || input.source === undefined || input.source === '') {
      input.source = 'user';
    }
    if (!['user', 'imported', 'ai'].includes(String(input.source))) {
      throw new Error('来源只能选择“手动记录、导入内容、智能辅助”。');
    }
  }
  if (config.kind === 'versions' && existing && !changedFields.has('wordCount')) {
    delete input.wordCount;
  }
  if (input.orderIndex === null || input.orderIndex === undefined) delete input.orderIndex;
  return input as SceneChildInput;
}

export function assertRequiredFields(values: Record<string, unknown>, config: SceneChildConfig) {
  for (const key of config.requiredFields ?? []) {
    const value = values[key];
    if (value === undefined || value === null || (typeof value === 'string' && value.trim().length === 0)) {
      throw new Error(`请填写${fieldLabel(config, key)}`);
    }
  }
}

export function normalizeByFields(values: Record<string, unknown>, fields: SceneField[]) {
  const input: Record<string, unknown> = {};
  for (const field of fields) {
    const value = values[field.key];
    if (typeof value === 'string') {
      input[field.key] = value.trim() ? value.trim() : null;
    } else if (value === undefined || value === '') {
      input[field.key] = null;
    } else {
      input[field.key] = value;
    }
  }
  return input;
}

export function formValues(values: object, config: SceneChildConfig) {
  const source = values as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  for (const field of config.fields) {
    const value = source[field.key];
    output[field.key] = config.jsonFields?.includes(field.key)
      ? (typeof value === 'string' ? value : value == null ? undefined : JSON.stringify(value, null, 2))
      : value ?? undefined;
  }
  return output;
}

export function parseStructuredField(value: unknown) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return trimmed;
  }
}

export function fieldLabel(config: SceneChildConfig, key: string) {
  return config.fields.find((field) => field.key === key)?.label ?? key;
}

export function versionLabel(version: SceneVersion) {
  return version.changeSummary || `正文版本 · ${version.wordCount ?? countText(version.content)} 字`;
}

const readinessLabels: Record<string, string> = {
  povCharacter: 'POV 人物',
  primaryLocation: '主要地点',
  currentPlan: '当前计划',
  goal: '目标',
  outline: '梗概',
  conflict: '冲突',
  choice: '选择',
  consequence: '后果',
  readerPayoff: '读者回报',
  previousHandoff: '前场交接',
};

const readinessMessages: Record<string, string> = {
  'Scene should have a valid POV character.': '需要设置有效的 POV 人物。',
  'Scene should have a valid primary location.': '需要设置有效的主要地点。',
  'Scene should have an active plan before writing.': '开始写正文前需要设置当前计划。',
  'Scene plan should state the character or scene goal.': '场景计划需要说明人物目标或场景目标。',
  'Scene plan should outline the intended action.': '场景计划需要填写行动梗概。',
  'Scene plan should include an obstacle or conflict.': '场景计划需要包含阻碍或冲突。',
  'Scene plan should include a meaningful choice.': '场景计划需要包含有意义的选择。',
  'Scene plan should include consequences.': '场景计划需要包含后果。',
  'Scene plan should include reader payoff.': '场景计划需要包含读者回报。',
  'Scene should acknowledge the previous scene handoff when there is a previous scene.': '存在前一场景时，需要确认前场交接。',
  'Scene has no confirmed summary available for context.': '暂无可用于上下文的已确认摘要。',
  'Scene has no confirmed handoff available for context.': '暂无可用于上下文的已确认交接。',
};

export function readinessItemLabel(item: { key: string; message: string }) {
  return readinessLabels[item.key] ?? readinessWarningLabel(item.message);
}

export function readinessWarningLabel(message: string) {
  return readinessMessages[message] ?? '准备度检查未通过，请补充场景所需信息。';
}

export function nextSceneOrderIndex(scenes: Scene[]) {
  return scenes.reduce((max, scene) => Math.max(max, scene.orderIndex), -1) + 1;
}

export function chapterLabel(chapter: Chapter) {
  return `#${chapter.orderIndex} ${chapter.title}`;
}

export function sceneStatusLabel(status?: string | null) {
  return sceneStatusOptions.find((option) => option.value === status)?.label ?? statusLabel(status, '');
}

export function canonStatusLabel(status?: string | null) {
  return statusLabel(status, '');
}

const sceneStructuredFieldLabels: Record<string, string> = {
  keyEvents: '关键事件',
  characterChanges: '人物变化',
  locationChanges: '地点变化',
  factionChanges: '势力变化',
  worldRuleChanges: '世界规则变化',
  newFacts: '新增事实',
  readerVisibleInfo: '读者已知信息',
  readerKnows: '读者已知信息',
  actualChanges: '实际变化',
  openQuestions: '未解问题',
  promisesOpened: '新开期待',
  promisesClosed: '兑现期待',
  nextSceneMust: '下一场景必须处理',
  riskNotes: '风险备注',
};

export function displayValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(displayValue).filter(Boolean).join('、');
  if (isPlainRecord(value)) {
    return Object.entries(value)
      .filter(([, entryValue]) => !isEmpty(entryValue))
      .map(([key, entryValue]) => `${sceneStructuredFieldLabels[key] ?? key}：${displayValue(entryValue)}`)
      .join('\n');
  }
  return String(value);
}

export function entityLabel(entity: Record<string, unknown> | null | undefined, fallback?: string | null) {
  if (!entity) return fallback ?? undefined;
  return String(entity.name ?? entity.title ?? entity.id ?? fallback ?? '');
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isDraft(value: SceneChild | DraftChild): value is DraftChild {
  return value.id.startsWith('local-');
}

export function isEmpty(value: unknown) {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
}

export function shortText(value: string | undefined | null, length: number) {
  const text = value?.trim() ?? '';
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

export function countText(value: string) {
  return value.trim().length;
}

export function formatDate(value?: string) {
  return formatSharedDate(value, '');
}
