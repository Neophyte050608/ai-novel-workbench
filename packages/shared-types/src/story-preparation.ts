export const characterRoleOptions = [
  { value: 'protagonist', label: '主角' },
  { value: 'supporting', label: '核心配角' },
  { value: 'antagonist', label: '对手' },
  { value: 'minor', label: '其他角色' },
] as const;

export const characterRelationshipOptions = [
  { value: 'family', label: '亲属' },
  { value: 'guardian', label: '监护' },
  { value: 'mentor_student', label: '师徒' },
  { value: 'lover', label: '恋人' },
  { value: 'friend', label: '朋友' },
  { value: 'ally', label: '同盟' },
  { value: 'enemy', label: '敌对' },
  { value: 'rival', label: '竞争' },
  { value: 'employment', label: '雇佣' },
  { value: 'trade', label: '交易' },
  { value: 'savior', label: '救助' },
  { value: 'secret_identity', label: '身份关联' },
  { value: 'custom', label: '其他 / 未分类' },
] as const;

export type CharacterRole = typeof characterRoleOptions[number]['value'];
export type CharacterRelationshipType = typeof characterRelationshipOptions[number]['value'];
export type StoryFieldStatus = Record<string, { state: 'undetermined' | 'not_applicable'; reason: string }>;
export type StoryCastMember = {
  key: string; name: string; aliases: string[]; roleType: CharacterRole;
  evidence: string; existingCharacterId?: string; pendingDraftId?: string;
};
export type StoryField = { key: string; label: string; numeric?: boolean; list?: boolean; required?: boolean };

export function storyFieldIssues(payload: Record<string, unknown>, fields: readonly StoryField[], complete = true) {
  const statuses = payload.fieldStatus && typeof payload.fieldStatus === 'object' && !Array.isArray(payload.fieldStatus)
    ? payload.fieldStatus as Record<string, unknown> : {};
  const issues: string[] = [];
  if (payload.fieldStatus !== undefined && (!payload.fieldStatus || typeof payload.fieldStatus !== 'object' || Array.isArray(payload.fieldStatus))) {
    issues.push('字段状态必须是对象');
  }
  for (const field of fields) {
    if (!complete && !(field.key in payload)) continue;
    const value = payload[field.key];
    const valid = field.numeric ? typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10
      : field.list ? Array.isArray(value) && value.every((item) => typeof item === 'string')
      : typeof value === 'string' && Boolean(value.trim());
    if (valid) {
      if (statuses[field.key] !== undefined) issues.push(`${field.label}已有内容，需移除待定状态`);
      continue;
    }
    const status = statuses[field.key] as { state?: unknown; reason?: unknown } | undefined;
    const explained = value === null && status && ['undetermined', 'not_applicable'].includes(String(status.state))
      && typeof status.reason === 'string' && Boolean(status.reason.trim());
    if (field.required || field.list || field.numeric || !explained) issues.push(`${field.label}字段缺失或格式无效`);
  }
  if (payload.roleType !== undefined && !characterRoleOptions.some((option) => option.value === payload.roleType)) issues.push('故事定位无效');
  for (const [key, value] of Object.entries(statuses)) {
    const status = value as { state?: unknown; reason?: unknown } | null;
    if (!fields.some((field) => field.key === key && !field.required && !field.list && !field.numeric)
      || !status || !['undetermined', 'not_applicable'].includes(String(status.state))
      || typeof status.reason !== 'string' || !status.reason.trim()) issues.push(`${key}的待定状态无效`);
  }
  return issues;
}

export const storyCharacterFields: StoryField[] = [
  { key: 'name', label: '姓名', required: true },
  { key: 'aliases', label: '别名', list: true },
  { key: 'roleType', label: '故事定位', required: true },
  { key: 'kind', label: '种类' },
  { key: 'role', label: '身份与剧情作用', required: true },
  { key: 'lifeStatus', label: '开篇生命状态' },
  { key: 'personality', label: '性格', required: true },
  { key: 'motivation', label: '动机', required: true },
  { key: 'background', label: '背景', required: true },
  { key: 'appearance', label: '外貌' },
  { key: 'voiceStyle', label: '说话方式', required: true },
  { key: 'arc', label: '人物弧', required: true },
  { key: 'importance', label: '重要度', numeric: true, required: true },
];
export const storyLocationFields: StoryField[] = [
  { key: 'name', label: '名称', required: true },
  { key: 'aliases', label: '别名', list: true },
  { key: 'locationType', label: '地点类型', required: true },
  { key: 'narrativeRole', label: '剧情作用', required: true },
  { key: 'summary', label: '概述', required: true },
  { key: 'description', label: '描述', required: true },
  { key: 'environment', label: '环境', required: true },
  { key: 'atmosphere', label: '氛围', required: true },
  { key: 'terrain', label: '地形' },
  { key: 'climate', label: '气候' },
  { key: 'accessRule', label: '进入规则' },
  { key: 'dangerLevel', label: '危险等级' },
  { key: 'lifecycleStatus', label: '开篇使用状态' },
  { key: 'visibility', label: '公开程度' },
  { key: 'importance', label: '重要度', numeric: true, required: true },
];
export function missingStoryFields(payload: Record<string, unknown>, fields: readonly StoryField[]) {
  const statuses = payload.fieldStatus && typeof payload.fieldStatus === 'object' && !Array.isArray(payload.fieldStatus)
    ? payload.fieldStatus as StoryFieldStatus : {};
  return fields.filter((field) => {
    const value = payload[field.key];
    const status = statuses[field.key];
    if (!field.required && !field.list && !field.numeric && value === null
      && status?.state === 'not_applicable' && typeof status.reason === 'string' && status.reason.trim()) return false;
    return field.numeric ? typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 10
      : field.list ? !Array.isArray(value) || value.some((item) => typeof item !== 'string')
        : typeof value !== 'string' || !value.trim();
  });
}
export function isCharacterRelationshipType(value: unknown): value is CharacterRelationshipType {
  return characterRelationshipOptions.some((option) => option.value === value);
}
export function characterRelationshipCategory(value: string) {
  return isCharacterRelationshipType(value) ? value : 'custom';
}

export const storyEntityKinds = [
  'characters', 'locations', 'factions', 'species', 'world_rules', 'abilities', 'story_items',
] as const;
export type StoryEntityKind = (typeof storyEntityKinds)[number];

// Draft field requirements do not add columns to the persisted entity models.
export const storyFactionFields: StoryField[] = [
  { key: 'name', label: '名称', required: true },
  { key: 'aliases', label: '别名', list: true },
  { key: 'factionType', label: '势力类型', required: true },
  { key: 'narrativeRole', label: '剧情作用', required: true },
  { key: 'summary', label: '概述', required: true },
  { key: 'description', label: '描述', required: true },
  { key: 'ideology', label: '理念' },
  { key: 'goal', label: '目标', required: true },
  { key: 'structure', label: '结构' },
  { key: 'resources', label: '资源' },
  { key: 'importance', label: '重要度', numeric: true, required: true },
];
export const storySpeciesFields: StoryField[] = [
  { key: 'name', label: '名称', required: true },
  { key: 'aliases', label: '别名', list: true },
  { key: 'speciesType', label: '物种类型', required: true },
  { key: 'narrativeRole', label: '剧情作用', required: true },
  { key: 'summary', label: '概述', required: true },
  { key: 'description', label: '描述', required: true },
  { key: 'appearance', label: '外貌' },
  { key: 'socialStructure', label: '社会结构' },
  { key: 'rarity', label: '稀有度' },
  { key: 'importance', label: '重要度', numeric: true, required: true },
];
export const storyWorldRuleFields: StoryField[] = [
  { key: 'title', label: '标题', required: true },
  { key: 'ruleType', label: '规则类型', required: true },
  { key: 'category', label: '分类' },
  { key: 'summary', label: '概述', required: true },
  { key: 'content', label: '内容', required: true },
  { key: 'condition', label: '条件' },
  { key: 'effect', label: '效果', required: true },
  { key: 'cost', label: '代价' },
  { key: 'exception', label: '例外' },
  { key: 'violationConsequence', label: '违反后果' },
  { key: 'importance', label: '重要度', numeric: true, required: true },
];
export const storyAbilityFields: StoryField[] = [
  { key: 'name', label: '名称', required: true },
  { key: 'aliases', label: '别名', list: true },
  { key: 'abilityType', label: '能力类型', required: true },
  { key: 'narrativeRole', label: '剧情作用', required: true },
  { key: 'summary', label: '概述', required: true },
  { key: 'description', label: '描述', required: true },
  { key: 'effect', label: '效果', required: true },
  { key: 'cost', label: '代价' },
  { key: 'limitation', label: '限制' },
  { key: 'condition', label: '条件' },
  { key: 'importance', label: '重要度', numeric: true, required: true },
];
export const storyItemFields: StoryField[] = [
  { key: 'name', label: '名称', required: true },
  { key: 'aliases', label: '别名', list: true },
  { key: 'itemType', label: '道具类型', required: true },
  { key: 'narrativeRole', label: '剧情作用', required: true },
  { key: 'summary', label: '概述', required: true },
  { key: 'description', label: '描述', required: true },
  { key: 'origin', label: '来源' },
  { key: 'function', label: '功能', required: true },
  { key: 'effect', label: '效果' },
  { key: 'cost', label: '代价' },
  { key: 'limitation', label: '限制' },
  { key: 'importance', label: '重要度', numeric: true, required: true },
];

export type StoryEntitySpec = {
  kind: StoryEntityKind;
  label: '人物' | '地点' | '势力' | '物种' | '世界规则' | '能力' | '道具';
  targetType: 'story_character' | 'story_location' | 'story_faction' | 'story_species'
    | 'story_world_rule' | 'story_ability' | 'story_item';
  payloadKey: Exclude<StoryEntityKind, 'world_rules' | 'story_items'> | 'worldRules' | 'storyItems';
  purpose: `generate_${StoryEntityKind}`;
  nameField: 'name' | 'title';
  hasAliases: boolean;
  fields: StoryField[];
};

export const storyEntityRegistry: Record<StoryEntityKind, StoryEntitySpec> = {
  characters: {
    kind: 'characters', label: '人物', targetType: 'story_character',
    payloadKey: 'characters', purpose: 'generate_characters', nameField: 'name',
    hasAliases: true, fields: storyCharacterFields,
  },
  locations: {
    kind: 'locations', label: '地点', targetType: 'story_location',
    payloadKey: 'locations', purpose: 'generate_locations', nameField: 'name',
    hasAliases: true, fields: storyLocationFields,
  },
  factions: {
    kind: 'factions', label: '势力', targetType: 'story_faction',
    payloadKey: 'factions', purpose: 'generate_factions', nameField: 'name',
    hasAliases: true, fields: storyFactionFields,
  },
  species: {
    kind: 'species', label: '物种', targetType: 'story_species',
    payloadKey: 'species', purpose: 'generate_species', nameField: 'name',
    hasAliases: true, fields: storySpeciesFields,
  },
  world_rules: {
    kind: 'world_rules', label: '世界规则', targetType: 'story_world_rule',
    payloadKey: 'worldRules', purpose: 'generate_world_rules', nameField: 'title',
    hasAliases: false, fields: storyWorldRuleFields,
  },
  abilities: {
    kind: 'abilities', label: '能力', targetType: 'story_ability',
    payloadKey: 'abilities', purpose: 'generate_abilities', nameField: 'name',
    hasAliases: true, fields: storyAbilityFields,
  },
  story_items: {
    kind: 'story_items', label: '道具', targetType: 'story_item',
    payloadKey: 'storyItems', purpose: 'generate_story_items', nameField: 'name',
    hasAliases: true, fields: storyItemFields,
  },
};

export function storyEntitySpecByTargetType(targetType: string): StoryEntitySpec | undefined {
  return storyEntityKinds.map((kind) => storyEntityRegistry[kind]).find((spec) => spec.targetType === targetType);
}

// Empty or non-string names use a category-specific label for draft review.
export function storyEntityDisplayName(payload: Record<string, unknown>, kind: StoryEntityKind): string {
  const spec = storyEntityRegistry[kind];
  const value = payload[spec.nameField];
  return typeof value === 'string' && value.trim() ? value.trim() : `未命名${spec.label}`;
}
