import { t } from '../../shared/i18n';
import type { DetailField, ModuleConfig, ModuleKind, SubResourceConfig, SubResourceKind } from './model';
import { characterRoleOptions } from '@ai-novel/shared-types';

export const worldItemTypeOptions = [
  { value: 'system', label: '体系' },
  { value: 'history', label: '历史' },
  { value: 'culture', label: '文化' },
  { value: 'concept', label: '概念' },
  { value: 'social_system', label: '社会制度' },
  { value: 'custom', label: '自定义' },
];
export const allowedWorldItemTypes = new Set(worldItemTypeOptions.map((option) => option.value));

export const moduleConfigs: Record<ModuleKind, ModuleConfig> = {
  characters: {
    kind: 'characters',
    title: t('modules.characters.title'),
    description: t('modules.characters.description'),
    addLabel: t('modules.characters.add'),
    nameLabel: t('modules.characters.nameLabel'),
    namePlaceholder: t('modules.characters.namePlaceholder'),
    metaFallback: t('modules.characters.listMetaFallback'),
    groups: [
      { title: t('modules.sections.characterBasic'), fields: [
        ...fields(['name']), { key: 'aliases', label: '别名', tagInput: true },
        { key: 'roleType', label: '故事定位', options: [...characterRoleOptions] },
        ...fields(['kind', 'role', 'importance']),
      ] },
      { title: t('modules.sections.characterSetting'), fields: fields(['personality', 'motivation', 'background', 'appearance', 'voiceStyle', 'arc'], true) },
      { title: t('modules.sections.characterStatus'), fields: fields(['lifeStatus', 'currentState']) },
      { title: t('modules.sections.characterRelations'), fields: fields(['relationshipMap'], true) },
    ],
  },
  locations: {
    kind: 'locations',
    title: t('modules.locations.title'),
    description: t('modules.locations.description'),
    addLabel: t('modules.locations.add'),
    nameLabel: t('modules.locations.nameLabel'),
    namePlaceholder: t('modules.locations.namePlaceholder'),
    metaFallback: t('modules.locations.listMetaFallback'),
    groups: [
      { title: t('modules.sections.locationBasic'), fields: [
        ...fields(['name', 'locationType']), { key: 'parentId', label: '所属上级' }, { key: 'aliases', label: '别名', tagInput: true },
        ...fields(['narrativeRole', 'summary', 'importance']),
      ] },
      { title: t('modules.sections.locationEnvironment'), fields: fields(['description', 'environment', 'atmosphere', 'terrain', 'climate'], true) },
      { title: t('modules.sections.locationRules'), fields: fields(['accessRule', 'dangerLevel', 'lifecycleStatus', 'visibility', 'relatedFactions', 'relatedRules']) },
      { title: t('modules.sections.locationRelations'), fields: fields(['relatedLocations', 'relatedCharacters', 'notes'], true) },
    ],
  },
  factions: {
    kind: 'factions',
    title: t('modules.factions.title'),
    description: t('modules.factions.description'),
    addLabel: t('modules.factions.add'),
    nameLabel: t('modules.factions.nameLabel'),
    namePlaceholder: t('modules.factions.namePlaceholder'),
    metaFallback: t('modules.factions.listMetaFallback'),
    groups: [
      { title: t('modules.sections.factionBasic'), fields: fields(['name', 'factionType', 'narrativeRole', 'summary', 'status', 'importance']) },
      { title: t('modules.sections.factionSetting'), fields: fields(['description', 'ideology', 'goal', 'structure', 'resources', 'visibility'], true) },
      { title: t('modules.sections.factionMembers'), fields: fields(['members', 'locations']) },
      { title: t('modules.sections.factionRelations'), fields: fields(['relatedFactions', 'relatedRules', 'notes'], true) },
    ],
  },
  species: {
    kind: 'species',
    title: t('modules.species.title'),
    description: t('modules.species.description'),
    addLabel: t('modules.species.add'),
    nameLabel: t('modules.species.nameLabel'),
    namePlaceholder: t('modules.species.namePlaceholder'),
    metaFallback: t('modules.species.listMetaFallback'),
    groups: [
      { title: t('modules.sections.speciesBasic'), fields: fields(['name', 'speciesType', 'narrativeRole', 'summary', 'rarity', 'status', 'importance']) },
      { title: t('modules.sections.speciesAbilities'), fields: fields(['description', 'appearance', 'lifespan', 'reproduction', 'socialStructure', 'traits', 'abilities'], true) },
      { title: t('modules.sections.speciesRules'), fields: fields(['visibility', 'relatedRules', 'notes'], true) },
      { title: t('modules.sections.speciesRelations'), fields: fields(['relatedSpecies', 'relatedFactions', 'relatedLocations'], true) },
    ],
  },

  storyItems: {
    kind: 'storyItems',
    title: t('modules.storyItems.title'),
    description: t('modules.storyItems.description'),
    addLabel: t('modules.storyItems.add'),
    nameLabel: t('modules.storyItems.nameLabel'),
    namePlaceholder: t('modules.storyItems.namePlaceholder'),
    metaFallback: t('modules.storyItems.listMetaFallback'),
    groups: [
      { title: t('modules.sections.itemBasic'), fields: fields(['name', 'itemType', 'narrativeRole', 'summary', 'importance']) },
      { title: t('modules.sections.itemSetting'), fields: fields(['description', 'origin', 'appearance', 'function', 'effect'], true) },
      { title: t('modules.sections.itemUsage'), fields: fields(['cost', 'limitation', 'owner', 'location', 'lifecycleStatus', 'visibility']) },
      { title: t('modules.sections.itemRelations'), fields: fields(['relatedRules', 'notes'], true) },
    ],
  },
  abilities: {
    kind: 'abilities',
    title: t('modules.abilities.title'),
    description: t('modules.abilities.description'),
    addLabel: t('modules.abilities.add'),
    nameLabel: t('modules.abilities.nameLabel'),
    namePlaceholder: t('modules.abilities.namePlaceholder'),
    metaFallback: t('modules.abilities.listMetaFallback'),
    groups: [
      { title: t('modules.sections.abilityBasic'), fields: fields(['name', 'abilityType', 'narrativeRole', 'summary', 'importance']) },
      { title: t('modules.sections.abilityMechanism'), fields: fields(['description', 'condition', 'effect', 'cost', 'limitation'], true) },
      { title: t('modules.sections.abilityGrowth'), fields: fields(['source', 'progression', 'masteryNotes', 'countermeasure', 'visibility'], true) },
      { title: t('modules.sections.abilityRelations'), fields: fields(['relatedRules', 'notes'], true) },
    ],
  },
  worldItems: {
    kind: 'worldItems',
    title: t('modules.worldItems.title'),
    description: t('modules.worldItems.description'),
    addLabel: t('modules.worldItems.add'),
    nameLabel: t('modules.worldItems.nameLabel'),
    namePlaceholder: t('modules.worldItems.namePlaceholder'),
    metaFallback: t('modules.worldItems.listMetaFallback'),
    groups: [
      { title: t('modules.sections.worldItemBasic'), fields: [{ key: 'name', label: t('modules.fields.name') }, { key: 'type', label: t('modules.fields.type'), options: worldItemTypeOptions }, { key: 'summary', label: t('modules.fields.summary') }, { key: 'importance', label: t('modules.fields.importance') }] },
      { title: t('modules.sections.worldItemContent'), fields: fields(['content', 'visibility', 'tags'], true) },
      { title: t('modules.sections.worldItemRelations'), fields: fields(['notes'], true) },
    ],
  },
  rules: {
    kind: 'rules',
    title: t('modules.rules.title'),
    description: t('modules.rules.description'),
    addLabel: t('modules.rules.add'),
    nameLabel: t('modules.rules.nameLabel'),
    namePlaceholder: t('modules.rules.namePlaceholder'),
    metaFallback: t('modules.rules.listMetaFallback'),
    groups: [
      { title: t('modules.sections.ruleBasic'), fields: fields(['title', 'ruleType', 'category', 'priority', 'status', 'summary', 'importance']) },
      { title: t('modules.sections.ruleMechanism'), fields: fields(['condition', 'effect', 'cost', 'exception', 'violationConsequence'], true) },
      { title: t('modules.sections.ruleUsage'), fields: fields(['visibility', 'content'], true) },
      { title: t('modules.sections.ruleRelations'), fields: fields(['relatedLocations', 'relatedFactions', 'relatedSpecies', 'notes'], true) },
    ],
  },
};

export const subFieldLabels: Record<string, string> = {
  title: '身份标题', description: '描述', type: '类型', isPublic: '公开', startsAt: '开始', endsAt: '结束', importance: '重要度',
  chapterId: '关联章节', stage: '阶段', orderIndex: '排序', location: '位置', physicalState: '身体状态', emotionalState: '情绪状态', goal: '目标', knownSecrets: '已知秘密', relationshipChanges: '关系变化', statusNote: '状态备注',
  lifecycleStatus: '生命周期状态', dangerLevel: '危险等级', accessRule: '进入规则', visibility: '可见性', environmentChanges: '环境变化', controlSummary: '控制情况', eventSummary: '事件摘要', stateNote: '状态备注',
  worldRuleId: '世界规则', relationType: '关系类型', isPrimary: '主规则', enforcementLevel: '执行强度', notes: '备注',
  factionId: '势力', influenceLevel: '影响力', isCurrent: '当前有效',
  status: '状态', powerLevel: '权力等级', resourceState: '资源状态', internalState: '内部状态', publicReputation: '公众声誉', conflictSummary: '冲突摘要',
  characterId: '人物', membershipType: '成员类型', roleTitle: '角色头衔', rank: '等级', department: '部门',
  targetFactionId: '目标势力', direction: '方向', strength: '强度',
  traitType: '特征类型', name: '名称', summary: '简介', isInheritable: '可遗传', isCommon: '常见',
  aliases: '别名', abilityType: '能力类型', effect: '效果', cost: '代价', limitation: '限制', condition: '条件', inheritanceType: '遗传类型', awakeningCondition: '觉醒条件', masteryNotes: '掌握要点', isUnique: '唯一',
  owner: '持有者', powerState: '力量状态', sourceType: '来源方式', sourceId: '来源备注',
};

function subFields(keys: string[], longKeys: string[] = []): DetailField[] {
  return keys.map((key) => ({ key, label: subFieldLabels[key] ?? key, long: longKeys.includes(key) }));
}

const ruleRelationFields = subFields(['worldRuleId', 'relationType', 'isPrimary', 'enforcementLevel', 'orderIndex', 'notes'], ['notes']);
export const subResourceConfigs: Partial<Record<ModuleKind, SubResourceConfig[]>> = {
  characters: [
    { kind: 'characterStates', title: '人物状态', addLabel: '新增状态', parentIdName: 'characterId', titleField: 'stage', metaFields: ['location', 'goal'], fields: subFields(['stage', 'orderIndex', 'chapterId', 'location', 'physicalState', 'emotionalState', 'goal', 'knownSecrets', 'relationshipChanges', 'statusNote'], ['knownSecrets', 'relationshipChanges', 'statusNote']), numberFields: ['orderIndex'], longFields: ['knownSecrets', 'relationshipChanges', 'statusNote'], defaults: { orderIndex: 0 } },
    { kind: 'characterIdentities', title: '人物身份', addLabel: '新增身份', parentIdName: 'characterId', titleField: 'title', metaFields: ['type', 'importance'], fields: subFields(['title', 'type', 'isPublic', 'importance', 'startsAt', 'endsAt', 'description'], ['description']), requiredFields: ['title'], booleanFields: ['isPublic'], numberFields: ['importance'], defaults: { isPublic: false, importance: 0 } },
  ],
  locations: [
    { kind: 'locationStates', title: '地点状态', addLabel: '新增状态', parentIdName: 'locationId', titleField: 'stage', metaFields: ['lifecycleStatus', 'dangerLevel'], fields: subFields(['stage', 'orderIndex', 'chapterId', 'lifecycleStatus', 'dangerLevel', 'accessRule', 'visibility', 'environmentChanges', 'controlSummary', 'eventSummary', 'stateNote'], ['environmentChanges', 'controlSummary', 'eventSummary', 'stateNote']), numberFields: ['orderIndex'], defaults: { orderIndex: 0 } },
    { kind: 'locationRules', title: '地点规则', addLabel: '关联规则', parentIdName: 'locationId', titleField: 'worldRuleId', metaFields: ['relationType', 'enforcementLevel'], fields: ruleRelationFields, requiredFields: ['worldRuleId'], booleanFields: ['isPrimary'], numberFields: ['orderIndex'], defaults: { isPrimary: false, orderIndex: 0 } },
    { kind: 'locationFactions', title: '地点势力', addLabel: '关联势力', parentIdName: 'locationId', titleField: 'factionId', metaFields: ['relationType', 'influenceLevel'], fields: subFields(['factionId', 'relationType', 'influenceLevel', 'isCurrent', 'startsAt', 'endsAt', 'notes'], ['notes']), requiredFields: ['factionId'], booleanFields: ['isCurrent'], defaults: { isCurrent: true } },
  ],
  factions: [
    { kind: 'factionStates', title: '势力状态', addLabel: '新增状态', parentIdName: 'factionId', titleField: 'stage', metaFields: ['status', 'powerLevel'], fields: subFields(['stage', 'orderIndex', 'chapterId', 'status', 'powerLevel', 'influenceLevel', 'resourceState', 'internalState', 'publicReputation', 'goal', 'conflictSummary', 'eventSummary', 'stateNote'], ['resourceState', 'internalState', 'publicReputation', 'conflictSummary', 'eventSummary', 'stateNote']), numberFields: ['orderIndex'], defaults: { orderIndex: 0 } },
    { kind: 'factionMemberships', title: '势力成员', addLabel: '新增成员', parentIdName: 'factionId', titleField: 'characterId', metaFields: ['roleTitle', 'rank'], fields: subFields(['characterId', 'membershipType', 'roleTitle', 'rank', 'department', 'isCurrent', 'isPublic', 'startsAt', 'endsAt', 'notes'], ['notes']), requiredFields: ['characterId'], booleanFields: ['isCurrent', 'isPublic'], defaults: { isCurrent: true, isPublic: true } },
    { kind: 'factionRelations', title: '势力关系', addLabel: '新增关系', parentIdName: 'sourceFactionId', titleField: 'targetFactionId', metaFields: ['relationType', 'strength'], fields: subFields(['targetFactionId', 'relationType', 'direction', 'strength', 'isCurrent', 'startsAt', 'endsAt', 'description'], ['description']), requiredFields: ['targetFactionId'], booleanFields: ['isCurrent'], defaults: { isCurrent: true } },
    { kind: 'factionRules', title: '势力规则', addLabel: '关联规则', parentIdName: 'factionId', titleField: 'worldRuleId', metaFields: ['relationType', 'enforcementLevel'], fields: ruleRelationFields, requiredFields: ['worldRuleId'], booleanFields: ['isPrimary'], numberFields: ['orderIndex'], defaults: { isPrimary: false, orderIndex: 0 } },
  ],
  species: [
    { kind: 'speciesTraits', title: '物种特征', addLabel: '新增特征', parentIdName: 'speciesId', titleField: 'name', metaFields: ['traitType', 'importance'], fields: subFields(['name', 'traitType', 'summary', 'description', 'isInheritable', 'isCommon', 'importance'], ['summary', 'description']), requiredFields: ['name'], booleanFields: ['isInheritable', 'isCommon'], numberFields: ['importance'], defaults: { isInheritable: false, isCommon: true, importance: 0 } },
    { kind: 'speciesAbilities', title: '物种能力', addLabel: '新增能力', parentIdName: 'speciesId', titleField: 'name', metaFields: ['abilityType', 'importance'], fields: subFields(['name', 'abilityType', 'summary', 'description', 'effect', 'cost', 'limitation', 'condition', 'inheritanceType', 'awakeningCondition', 'masteryNotes', 'isCommon', 'isInheritable', 'isUnique', 'visibility', 'importance'], ['summary', 'description', 'effect', 'cost', 'limitation', 'condition', 'awakeningCondition', 'masteryNotes']), requiredFields: ['name'], booleanFields: ['isCommon', 'isInheritable', 'isUnique'], numberFields: ['importance'], defaults: { isCommon: true, isInheritable: false, isUnique: false, importance: 0 } },
    { kind: 'speciesRules', title: '物种规则', addLabel: '关联规则', parentIdName: 'speciesId', titleField: 'worldRuleId', metaFields: ['relationType', 'enforcementLevel'], fields: ruleRelationFields, requiredFields: ['worldRuleId'], booleanFields: ['isPrimary'], numberFields: ['orderIndex'], defaults: { isPrimary: false, orderIndex: 0 } },
  ],
  storyItems: [
    { kind: 'storyItemStates', title: '道具状态', addLabel: '新增状态', parentIdName: 'storyItemId', titleField: 'stage', metaFields: ['owner', 'location'], fields: subFields(['stage', 'orderIndex', 'chapterId', 'owner', 'location', 'lifecycleStatus', 'visibility', 'condition', 'powerState', 'eventSummary', 'stateNote'], ['condition', 'powerState', 'eventSummary', 'stateNote']), numberFields: ['orderIndex'], defaults: { orderIndex: 0 } },
    { kind: 'storyItemRules', title: '道具规则', addLabel: '关联规则', parentIdName: 'storyItemId', titleField: 'worldRuleId', metaFields: ['relationType', 'enforcementLevel'], fields: ruleRelationFields, requiredFields: ['worldRuleId'], booleanFields: ['isPrimary'], numberFields: ['orderIndex'], defaults: { isPrimary: false, orderIndex: 0 } },
  ],
  abilities: [
    { kind: 'abilityRules', title: '能力规则', addLabel: '关联规则', parentIdName: 'abilityId', titleField: 'worldRuleId', metaFields: ['relationType', 'enforcementLevel'], fields: ruleRelationFields, requiredFields: ['worldRuleId'], booleanFields: ['isPrimary'], numberFields: ['orderIndex'], defaults: { isPrimary: false, orderIndex: 0 } },
  ],
};

const relationSubResourceKinds = new Set<SubResourceKind>([
  'locationRules',
  'locationFactions',
  'factionMemberships',
  'factionRelations',
  'factionRules',
  'speciesRules',
  'storyItemRules',
  'abilityRules',
]);

export function splitSubResourceConfigs(configs: SubResourceConfig[]) {
  return {
    overview: configs.filter((config) => !relationSubResourceKinds.has(config.kind)),
    relations: configs.filter((config) => relationSubResourceKinds.has(config.kind)),
  };
}

function fields(keys: string[], long = false): DetailField[] {
  return keys.map((key) => ({ key, label: t(`modules.fields.${key}` as Parameters<typeof t>[0]), long }));
}
