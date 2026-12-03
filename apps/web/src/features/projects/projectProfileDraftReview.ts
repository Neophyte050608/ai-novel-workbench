import type { Project } from './types';

export type ProjectProfileDraftFieldKey =
  | 'compressedStory'
  | 'title'
  | 'subtitle'
  | 'logline'
  | 'summary'
  | 'premise'
  | 'coreIdea'
  | 'mainPlot'
  | 'storySeed'
  | 'worldview'
  | 'eraBackground'
  | 'protagonist'
  | 'pov'
  | 'targetLength'
  | 'estimatedChapters'
  | 'wordsPerChapter'
  | 'writingStyle'
  | 'tone';

export type ProjectProfileDraftDecision = 'use_ai' | 'keep_current';
export type ProjectProfileDraftFieldStatus = 'apply' | 'skipped' | 'unchanged';

export type ProjectProfileDraftEditorState = {
  clearFieldKeys?: ProjectProfileDraftFieldKey[];
  values: Record<ProjectProfileDraftFieldKey, string>;
  currentValues: Record<ProjectProfileDraftFieldKey, string>;
  decisions: Record<ProjectProfileDraftFieldKey, ProjectProfileDraftDecision>;
};

export type ProjectProfileDraftField = {
  key: ProjectProfileDraftFieldKey;
  label: string;
  long?: boolean;
  numeric?: boolean;
};

export type ProjectProfileDraftFieldGroup = {
  title: string;
  fields: ProjectProfileDraftField[];
};

export const projectProfileDraftFieldGroups = [
  {
    title: '0 完整故事雏形',
    fields: [
      { key: 'compressedStory', label: '完整故事雏形 / 压缩故事', long: true },
    ],
  },
  {
    title: 'A 基础识别',
    fields: [
      { key: 'title', label: '标题' },
      { key: 'subtitle', label: '副标题' },
      { key: 'logline', label: '一句话梗概', long: true },
      { key: 'summary', label: '简介', long: true },
    ],
  },
  {
    title: 'B 故事核心',
    fields: [
      { key: 'premise', label: '故事前提', long: true },
      { key: 'coreIdea', label: '核心创意', long: true },
      { key: 'mainPlot', label: '主线剧情', long: true },
      { key: 'storySeed', label: '故事种子', long: true },
    ],
  },
  {
    title: 'C 世界与主角',
    fields: [
      { key: 'worldview', label: '世界观', long: true },
      { key: 'eraBackground', label: '时代背景', long: true },
      { key: 'protagonist', label: '主角' },
      { key: 'pov', label: '叙事视角' },
    ],
  },
  {
    title: 'D 风格与篇幅',
    fields: [
      { key: 'targetLength', label: '目标篇幅' },
      { key: 'estimatedChapters', label: '预计章节数', numeric: true },
      { key: 'wordsPerChapter', label: '单章字数', numeric: true },
      { key: 'writingStyle', label: '写作风格', long: true },
      { key: 'tone', label: '语气/基调' },
    ],
  },
] as const satisfies ProjectProfileDraftFieldGroup[];

export const projectProfileDraftFieldKeys = projectProfileDraftFieldGroups.flatMap((group) => group.fields.map((field) => field.key));

export type ProjectProfileGenerationScopeId = 'compressedStory' | 'basicIdentity' | 'storyCore' | 'worldAndProtagonist' | 'styleAndLength';

export type ProjectProfileGenerationScopeOption = {
  id: ProjectProfileGenerationScopeId;
  label: string;
  description: string;
  fieldKeys: ProjectProfileDraftFieldKey[];
};

export const projectProfileGenerationScopeOptions: ProjectProfileGenerationScopeOption[] = [
  {
    id: 'compressedStory',
    label: '完整故事雏形',
    description: '压缩故事，覆盖开端、冲突升级、中期转折、高潮、结局（默认必生成）',
    fieldKeys: ['compressedStory'],
  },
  {
    id: 'basicIdentity',
    label: '基础识别',
    description: '书名、副标题、一句话梗概、简介',
    fieldKeys: ['title', 'subtitle', 'logline', 'summary'],
  },
  {
    id: 'storyCore',
    label: '故事核心',
    description: '故事前提、核心创意、主线剧情、故事种子',
    fieldKeys: ['premise', 'coreIdea', 'mainPlot', 'storySeed'],
  },
  {
    id: 'worldAndProtagonist',
    label: '世界与主角',
    description: '世界观、时代背景、主角、叙事视角',
    fieldKeys: ['worldview', 'eraBackground', 'protagonist', 'pov'],
  },
  {
    id: 'styleAndLength',
    label: '风格与篇幅',
    description: '目标篇幅、章节数、单章字数、风格、基调',
    fieldKeys: ['targetLength', 'estimatedChapters', 'wordsPerChapter', 'writingStyle', 'tone'],
  },
];

export const allProjectProfileGenerationScopeIds = projectProfileGenerationScopeOptions.map((option) => option.id);

export function normalizeProjectProfileGenerationScopeIds(selectedScopeIds: readonly string[] | undefined): ProjectProfileGenerationScopeId[] {
  const validIds = new Set(allProjectProfileGenerationScopeIds);
  const normalized = (selectedScopeIds ?? []).filter((id): id is ProjectProfileGenerationScopeId => validIds.has(id as ProjectProfileGenerationScopeId));
  const next = normalized.length > 0 ? normalized : [...allProjectProfileGenerationScopeIds];
  return next.includes('compressedStory') ? next : ['compressedStory', ...next];
}

export type ProjectProfileGenerationParams = {
  targetLength?: string;
  estimatedChapters?: number | string;
  wordsPerChapter?: number | string;
};

export function buildProjectProfileGenerationGuidance({ userGuidance, feedback, selectedScopeIds, params }: { userGuidance?: string; feedback?: string; selectedScopeIds?: readonly string[]; params?: ProjectProfileGenerationParams }) {
  const normalizedScopeIds = normalizeProjectProfileGenerationScopeIds(selectedScopeIds);
  const labels = projectProfileGenerationScopeOptions.filter((option) => normalizedScopeIds.includes(option.id)).map((option) => option.label);
  const defaultGuidance = '请基于当前小说已有基础设定生成或补全故事雏形与基础草案。';
  const generationParams = [
    params?.targetLength?.trim() ? `目标篇幅：${params.targetLength.trim()}` : '',
    params?.estimatedChapters ? `预计章节数：${params.estimatedChapters}` : '',
    params?.wordsPerChapter ? `单章字数：${params.wordsPerChapter}` : '',
  ].filter(Boolean);
  const parts = [
    '请一次请求生成同一份小说方案：先生成完整故事雏形/压缩故事，再提炼基础草案字段，不要拆成多个生成流程。',
    `本次重点生成范围：${labels.join('、')}。`,
    generationParams.length ? `生成参数（优先遵守，并写入对应基础草案字段）：${generationParams.join('；')}。` : '',
    '完整故事雏形为默认必生成范围；审查区会先展示完整故事雏形，再展示全部基础草案字段。',
    '非重点基础字段不要强行扩写，可只保留必要占位或顺带补齐。',
    userGuidance?.trim() || defaultGuidance,
    feedback?.trim() ? `反馈：${feedback.trim()}` : '',
  ].filter(Boolean);
  return parts.join('\n');
}
const numericFields = new Set<ProjectProfileDraftFieldKey>(['estimatedChapters', 'wordsPerChapter']);

export function buildProjectProfileDraftEditorState(project: Partial<Project> | Record<string, unknown>, payload: unknown, clearFieldKeys: ProjectProfileDraftFieldKey[] = []): ProjectProfileDraftEditorState {
  const record = asRecord(payload);
  const values = {} as Record<ProjectProfileDraftFieldKey, string>;
  const currentValues = {} as Record<ProjectProfileDraftFieldKey, string>;
  const decisions = {} as Record<ProjectProfileDraftFieldKey, ProjectProfileDraftDecision>;

  for (const key of projectProfileDraftFieldKeys) {
    const aiValue = formatDraftValue(record[key]);
    const projectValue = key === 'compressedStory' ? project.mainPlot : project[key as keyof typeof project];
    const currentValue = formatDraftValue(projectValue);
    values[key] = aiValue;
    currentValues[key] = currentValue;
    decisions[key] = (canUseProjectProfileDraftValue(key, aiValue) || clearFieldKeys.includes(key)) && normalizeComparableValue(aiValue, key) !== normalizeComparableValue(currentValue, key) ? 'use_ai' : 'keep_current';
  }

  return { values, currentValues, decisions, clearFieldKeys };
}

export function buildProjectProfileEditablePayload(state: ProjectProfileDraftEditorState) {
  const payload: Record<string, string | number | null> = {};
  for (const key of projectProfileDraftFieldKeys) {
    const normalized = normalizePayloadValue(key, state.values[key]);
    if (normalized !== undefined) payload[key] = normalized;
    else if (state.clearFieldKeys?.includes(key) && !state.values[key].trim()) payload[key] = null;
  }
  return payload;
}

export function buildProjectProfileSelectedPayload(state: ProjectProfileDraftEditorState) {
  const payload: Record<string, string | number | null> = {};
  for (const key of projectProfileDraftFieldKeys) {
    if (state.decisions[key] !== 'use_ai') continue;
    if (state.currentValues && normalizeComparableValue(state.values[key], key) === normalizeComparableValue(state.currentValues[key], key)) continue;
    const normalized = normalizePayloadValue(key, state.values[key]);
    if (normalized !== undefined) payload[key] = normalized;
    else if (state.clearFieldKeys?.includes(key) && !state.values[key].trim()) payload[key] = null;
  }
  return payload;
}

export function buildProjectCreateInputFromDraftState(state: ProjectProfileDraftEditorState, selection: { genreIds?: string[]; tagIds?: string[] } = {}) {
  const payload = buildProjectProfileSelectedPayload(state);
  const compressedStory = typeof payload.compressedStory === 'string' ? payload.compressedStory.trim() : '';
  delete payload.compressedStory;
  if (compressedStory && typeof payload.mainPlot !== 'string') payload.mainPlot = compressedStory;
  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  if (!title) throw new Error('请先生成或填写小说标题');
  return { ...payload, title, ...selection };
}

export function countSelectedProjectProfileFields(state: ProjectProfileDraftEditorState) {
  return Object.keys(buildProjectProfileSelectedPayload(state)).length;
}

export function hasProjectProfileDraftSaveableContent(state: ProjectProfileDraftEditorState) {
  return projectProfileDraftFieldKeys.some((key) => state.values[key]?.trim().length > 0 || state.clearFieldKeys?.includes(key));
}

export function getNextProjectProfileDraftIdAfterDiscard<T extends { id: string }>(drafts: readonly T[], discardedId: string) {
  const remaining = drafts.filter((draft) => draft.id !== discardedId);
  if (remaining.length === 0) return undefined;
  const discardedIndex = drafts.findIndex((draft) => draft.id === discardedId);
  if (discardedIndex < 0) return remaining[0]?.id;
  return remaining[Math.min(discardedIndex, remaining.length - 1)]?.id;
}

export function readProjectProfileFieldValue(project: Partial<Project> | Record<string, unknown>, key: ProjectProfileDraftFieldKey) {
  const value = key === 'compressedStory' ? (project as Record<string, unknown>).mainPlot : project[key as keyof typeof project];
  return formatDraftValue(value);
}

export function getProjectProfileDraftFieldStatus(state: ProjectProfileDraftEditorState, key: ProjectProfileDraftFieldKey): ProjectProfileDraftFieldStatus {
  if (normalizeComparableValue(state.values[key], key) === normalizeComparableValue(state.currentValues[key], key)) return 'unchanged';
  const normalized = normalizePayloadValue(key, state.values[key]);
  return state.decisions[key] === 'use_ai' && normalized !== undefined ? 'apply' : 'skipped';
}

export function formatProjectProfileCurrentValue(project: Partial<Project> | Record<string, unknown>, key: ProjectProfileDraftFieldKey) {
  const value = key === 'compressedStory' ? (project as Record<string, unknown>).mainPlot : project[key as keyof typeof project];
  return formatDraftValue(value) || '未填写';
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function formatDraftValue(value: unknown) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function normalizeComparableValue(value: string, key: ProjectProfileDraftFieldKey) {
  const trimmed = value.trim();
  if (!numericFields.has(key)) return trimmed;
  const numeric = Number(trimmed);
  return Number.isFinite(numeric) ? String(numeric) : trimmed;
}

export function canUseProjectProfileDraftValue(key: ProjectProfileDraftFieldKey, value: string) {
  return normalizePayloadValue(key, value) !== undefined;
}

export function normalizePayloadValue(key: ProjectProfileDraftFieldKey, value: string) {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!numericFields.has(key)) return trimmed;
  const numeric = Number(trimmed);
  if (!Number.isInteger(numeric) || numeric <= 0) return undefined;
  return numeric;
}
