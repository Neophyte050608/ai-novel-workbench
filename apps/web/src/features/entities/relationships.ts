import { statusLabel } from '../../shared/i18n/status';
import { persistedItemsFromResponse, type ModuleKind, type SelectOption } from './model';
import type {
  Ability,
  Character,
  Faction,
  Location,
  Relationship,
  RelationshipEntityType,
  RelationshipInput,
  Species,
  StoryItem,
  WorldItem,
  WorldRule,
} from './types';

export type RelationshipTargetType = Exclude<RelationshipEntityType, 'chapter' | 'chapter_plan'>;
export type RelationshipTargetOption = { type: RelationshipTargetType; id: string; label: string; summary?: string };

export type RelationshipDirectionInput = 'from_current' | 'to_current' | 'bidirectional';

export const moduleEntityType: Record<ModuleKind, RelationshipTargetType> = {
  characters: 'character',
  locations: 'location',
  factions: 'faction',
  species: 'species',
  storyItems: 'story_item',
  abilities: 'ability',
  rules: 'world_rule',
  worldItems: 'world_item',
};

export const relationshipTargetTypes: Array<{ value: RelationshipTargetType; label: string }> = [
  { value: 'character', label: '人物' },
  { value: 'location', label: '地点' },
  { value: 'faction', label: '势力' },
  { value: 'species', label: '物种' },
  { value: 'story_item', label: '道具' },
  { value: 'ability', label: '能力' },
  { value: 'world_rule', label: '世界规则' },
  { value: 'world_item', label: '通用设定' },
];

type DedicatedRelationshipRoute = {
  sourceType: RelationshipTargetType;
  targetType: RelationshipTargetType;
  message: string;
};

const dedicatedRelationshipRoutes: DedicatedRelationshipRoute[] = [
  { sourceType: 'character', targetType: 'faction', message: '这类关系请在对应势力的「势力成员」中维护。通用关系仅用于没有专用面板的补充记录。' },
  { sourceType: 'location', targetType: 'world_rule', message: '请在「规则」标签页维护这类地点关系。' },
  { sourceType: 'location', targetType: 'faction', message: '请在「势力」标签页维护这类地点关系。' },
  { sourceType: 'faction', targetType: 'character', message: '这类关系请在下方「势力成员」中维护。通用关系仅用于没有专用面板的补充记录。' },
  { sourceType: 'faction', targetType: 'faction', message: '这类关系请在下方「势力关系」中维护。通用关系仅用于没有专用面板的补充记录。' },
  { sourceType: 'faction', targetType: 'world_rule', message: '这类关系请在下方「势力规则」中维护。通用关系仅用于没有专用面板的补充记录。' },
  { sourceType: 'species', targetType: 'world_rule', message: '这类关系请在下方「物种规则」中维护。通用关系仅用于没有专用面板的补充记录。' },
  { sourceType: 'story_item', targetType: 'world_rule', message: '这类关系请在下方「道具规则」中维护。通用关系仅用于没有专用面板的补充记录。' },
  { sourceType: 'ability', targetType: 'world_rule', message: '这类关系请在下方「能力规则」中维护。通用关系仅用于没有专用面板的补充记录。' },
];

const defaultRelationshipTypeOptions: SelectOption[] = [
  { value: 'related_to', label: '相关' },
  { value: 'ally', label: '同盟' },
  { value: 'rival', label: '竞争者' },
  { value: 'enemy', label: '敌对' },
  { value: 'custom', label: '自定义' },
];

const relationshipTypeOptionsByTargetType: Partial<Record<RelationshipTargetType, SelectOption[]>> = {
  character: [
    { value: 'family', label: '亲属' },
    { value: 'mentor_student', label: '师徒' },
    { value: 'lover', label: '恋人' },
    { value: 'friend', label: '朋友' },
    { value: 'enemy', label: '敌人' },
    { value: 'ally', label: '同盟' },
    { value: 'rival', label: '竞争者' },
    { value: 'savior', label: '救命恩人' },
    { value: 'secret_identity', label: '秘密身份' },
    { value: 'custom', label: '自定义' },
  ],
  location: [
    { value: 'born_in', label: '出生于' },
    { value: 'lives_in', label: '居住于' },
    { value: 'visited', label: '曾到访' },
    { value: 'guards', label: '守护' },
    { value: 'exiled_from', label: '被放逐自' },
    { value: 'missing_at', label: '失踪于' },
    { value: 'sealed_at', label: '被封印于' },
    { value: 'custom', label: '自定义' },
  ],
  faction: [
    { value: 'member', label: '成员' },
    { value: 'leader', label: '领袖' },
    { value: 'elder', label: '长老' },
    { value: 'disciple', label: '弟子' },
    { value: 'undercover', label: '卧底' },
    { value: 'traitor', label: '叛徒' },
    { value: 'wanted_by', label: '被追捕' },
    { value: 'cooperates_with', label: '合作' },
    { value: 'alliance', label: '联盟' },
    { value: 'hostility', label: '敌对' },
    { value: 'vassal', label: '附庸' },
    { value: 'custom', label: '自定义' },
  ],
  world_rule: [
    { value: 'applies', label: '适用' },
    { value: 'exempt', label: '豁免' },
    { value: 'violates', label: '违反' },
    { value: 'uses_rule', label: '利用' },
    { value: 'maintains', label: '维护' },
    { value: 'opposes', label: '对抗' },
    { value: 'primary_rule', label: '主要规则' },
    { value: 'secondary_rule', label: '次要规则' },
    { value: 'custom', label: '自定义' },
  ],
  story_item: [
    { value: 'owns', label: '拥有' },
    { value: 'uses', label: '使用' },
    { value: 'inherits', label: '继承' },
    { value: 'seeks', label: '寻找' },
    { value: 'lost', label: '遗失' },
    { value: 'seals', label: '封印' },
    { value: 'contends_for', label: '争夺' },
    { value: 'custom', label: '自定义' },
  ],
  ability: [
    { value: 'uses', label: '使用' },
    { value: 'learns', label: '学习' },
    { value: 'teaches', label: '传授' },
    { value: 'sealed_ability', label: '被封印' },
    { value: 'countered_by', label: '被克制' },
    { value: 'custom', label: '自定义' },
  ],
};

type RelationshipDisplayRow = {
  relationship: Relationship;
  otherType: RelationshipEntityType;
  otherTypeLabel: string;
  otherName: string;
  relationTypeLabel: string;
  directionLabel: string;
  description: string;
  timeRange: string;
  currentLabel: string;
  canonLabel: string;
};

export function relationshipTypeOptionsFor(targetType: RelationshipTargetType) {
  return relationshipTypeOptionsByTargetType[targetType] ?? defaultRelationshipTypeOptions;
}

const characterRelationLabels = new Map(relationshipTypeOptionsFor('character').map(({ value, label }) => [value, label]));
export function characterRelationLabel(value: string) {
  return characterRelationLabels.get(value) ?? value;
}

export function dedicatedRelationshipRouteFor(sourceType: RelationshipTargetType, targetType: RelationshipTargetType) {
  return dedicatedRelationshipRoutes.find((route) => {
    const sameOrder = route.sourceType === sourceType && route.targetType === targetType;
    const reverseOrder = route.sourceType === targetType && route.targetType === sourceType;
    return sameOrder || reverseOrder;
  });
}

function allRelationshipTypeOptions() {
  const options = new Map<string, SelectOption>();
  [...defaultRelationshipTypeOptions, ...Object.values(relationshipTypeOptionsByTargetType).flat()].forEach((option) => options.set(option.value, option));
  return [...options.values()];
}

export function relationshipDisplayModel(relationship: Relationship, entityType: RelationshipTargetType, entityId: string, entityName: string, optionByKey: Map<string, RelationshipTargetOption>): RelationshipDisplayRow {
  const sourceIsCurrent = relationship.sourceType === entityType && relationship.sourceId === entityId;
  const otherType = sourceIsCurrent ? relationship.targetType : relationship.sourceType;
  const otherId = sourceIsCurrent ? relationship.targetId : relationship.sourceId;
  const other = optionByKey.get(`${otherType}:${otherId}`);
  const directionLabel = relationship.direction === 'bidirectional'
    ? `${entityName} ↔ ${other?.label ?? '目标'}`
    : sourceIsCurrent ? `${entityName} → ${other?.label ?? '目标'}` : `${other?.label ?? '目标'} → ${entityName}`;
  const timeRange = [relationship.startsAt ? `开始：${relationship.startsAt}` : '', relationship.endsAt ? `结束：${relationship.endsAt}` : ''].filter(Boolean).join(' · ');
  return {
    relationship,
    otherType,
    otherTypeLabel: entityTypeLabel(otherType),
    otherName: other?.label ?? otherId,
    relationTypeLabel: relationshipTypeLabel(relationship.relationType),
    directionLabel,
    description: relationship.description ?? '',
    timeRange,
    currentLabel: relationship.isCurrent ? '当前有效' : '历史关系',
    canonLabel: statusLabel(relationship.canonStatus, '未标记'),
  };
}

export function groupRowsByType(rows: RelationshipDisplayRow[]): Array<readonly [string, RelationshipDisplayRow[]]> {
  const grouped = new Map<string, RelationshipDisplayRow[]>();
  rows.forEach((row) => {
    const key = row.otherTypeLabel;
    grouped.set(key, [...(grouped.get(key) ?? []), row]);
  });
  return [...grouped.entries()];
}

function relationshipTypeLabel(value?: string | null) {
  return allRelationshipTypeOptions().find((option) => option.value === value)?.label ?? value ?? '';
}

export function entityTypeLabel(type: RelationshipEntityType) {
  return relationshipTargetTypes.find((item) => item.value === type)?.label ?? type;
}

function targetOption(type: RelationshipTargetType, id: string, label: string, summary?: string | null): RelationshipTargetOption {
  return { type, id, label, summary: summary ?? undefined };
}

export type BuildRelationshipInputArgs = {
  entityType: RelationshipTargetType;
  entityId: string;
  targetType: RelationshipTargetType;
  targetId: string;
  direction: RelationshipDirectionInput;
  relationType: string;
  description: string;
  startsAt: string;
  endsAt: string;
  canonStatus: string;
  strength: number;
};

export function buildRelationshipInput({ entityType, entityId, targetType, targetId, direction, relationType, description, startsAt, endsAt, canonStatus, strength }: BuildRelationshipInputArgs): RelationshipInput {
  const incoming = direction === 'to_current';
  const sourceType = incoming ? targetType : entityType;
  const relationshipTargetType = incoming ? entityType : targetType;
  const dedicatedRoute = dedicatedRelationshipRouteFor(sourceType, relationshipTargetType);
  if (dedicatedRoute) throw new Error(dedicatedRoute.message);

  return {
    sourceType,
    sourceId: incoming ? targetId : entityId,
    targetType: relationshipTargetType,
    targetId: incoming ? entityId : targetId,
    relationType: relationType.trim(),
    direction: direction === 'bidirectional' ? 'bidirectional' : 'directed',
    description: description.trim() || undefined,
    startsAt: startsAt.trim() || undefined,
    endsAt: endsAt.trim() || undefined,
    canonStatus,
    isCurrent: true,
    strength,
  };
}

type RelationshipTargetResponses = {
  characters: unknown;
  locations: unknown;
  factions: unknown;
  species: unknown;
  storyItems: unknown;
  abilities: unknown;
  worldRules: unknown;
  worldItems: unknown;
};

export function buildRelationshipTargetOptions({ characters, locations, factions, species, storyItems, abilities, worldRules, worldItems }: RelationshipTargetResponses): RelationshipTargetOption[] {
  return [
    ...persistedItemsFromResponse<Character>(characters).map((item) => targetOption('character', item.id, item.name, item.background || item.role)),
    ...persistedItemsFromResponse<Location>(locations).map((item) => targetOption('location', item.id, item.name, item.summary || item.locationType)),
    ...persistedItemsFromResponse<Faction>(factions).map((item) => targetOption('faction', item.id, item.name, item.summary || item.factionType)),
    ...persistedItemsFromResponse<Species>(species).map((item) => targetOption('species', item.id, item.name, item.summary || item.speciesType)),
    ...persistedItemsFromResponse<StoryItem>(storyItems).map((item) => targetOption('story_item', item.id, item.name, item.summary || item.itemType)),
    ...persistedItemsFromResponse<Ability>(abilities).map((item) => targetOption('ability', item.id, item.name, item.summary || item.abilityType)),
    ...persistedItemsFromResponse<WorldRule>(worldRules).map((item) => targetOption('world_rule', item.id, item.title, item.summary || item.ruleType)),
    ...persistedItemsFromResponse<WorldItem>(worldItems).map((item) => targetOption('world_item', item.id, item.name, item.summary || item.type)),
  ];
}
