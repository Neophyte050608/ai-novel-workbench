import { itemsFromResponse, isRecordValue } from '../../shared/api/itemsFromResponse';
import { t } from '../../shared/i18n';
import { statusLabel } from '../../shared/i18n/status';
import { subFieldLabels, worldItemTypeOptions } from './config';
import { locationAliases, locationDangerLevel, locationVisibilityLabel } from './locationFields';

export type ModuleKind = 'characters' | 'locations' | 'factions' | 'species' | 'rules' | 'worldItems' | 'storyItems' | 'abilities';

export type SelectOption = { label: string; value: string };
export type DetailTab = 'overview' | 'relations' | 'identities' | 'states' | 'locationRules' | 'locationFactions';

type StatusFilterOption = { label: string; value: string; rawValue?: string };
export type DetailField = { key: string; label: string; long?: boolean; options?: SelectOption[]; tagInput?: boolean };
export type DetailGroup = { title: string; fields: DetailField[] };
export type ModuleConfig = {
  kind: ModuleKind;
  title: string;
  description: string;
  addLabel: string;
  nameLabel: string;
  namePlaceholder: string;
  metaFallback: string;
  groups: DetailGroup[];
};
export type FilterState = { type?: string; status?: string; importance?: string; canonStatus?: string; highDanger?: boolean; nonPublic?: boolean };
export type SubResourceKind = 'characterStates' | 'characterIdentities' | 'locationStates' | 'locationRules' | 'locationFactions' | 'factionStates' | 'factionMemberships' | 'factionRelations' | 'factionRules' | 'speciesTraits' | 'speciesAbilities' | 'speciesRules' | 'storyItemStates' | 'storyItemRules' | 'abilityRules';
export type SubResourceRecord = { id: string; title: string; meta?: string | null; summary?: string | null; updatedAt?: string; fields: Record<string, unknown> };
export type SubResourceConfig = { kind: SubResourceKind; title: string; addLabel: string; parentIdName: string; titleField: string; metaFields: string[]; fields: DetailField[]; requiredFields?: string[]; booleanFields?: string[]; numberFields?: string[]; longFields?: string[]; defaults?: Record<string, unknown> };

const localEntityIdPrefixes = ['local-', 'placeholder-', 'example-'] as const;

export interface EntityRecord {
  id: string;
  name: string;
  summary?: string | null;
  type?: string | null;
  status?: string | null;
  importance?: number;
  updatedAt?: string;
  fields: Record<string, unknown>;
}

export type EntityCanonStatus = 'draft' | 'confirmed' | 'archived';

const canonStatusAliases: Record<string, EntityCanonStatus> = {
  draft: 'draft',
  '草稿': 'draft',
  confirmed: 'confirmed',
  canonical: 'confirmed',
  '已确认': 'confirmed',
  '正史': 'confirmed',
  '正典': 'confirmed',
  archived: 'archived',
  '已归档': 'archived',
  '归档': 'archived',
};

export function entityCanonStatus(recordItem: EntityRecord): EntityCanonStatus | undefined {
  const explicit = normalizeCanonStatus(recordItem.fields.canonStatus);
  if (explicit) return explicit;
  return normalizeCanonStatus(recordItem.status);
}

export function normalizeCanonStatus(value: unknown): EntityCanonStatus | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  return canonStatusAliases[String(value).trim().toLowerCase()] ?? canonStatusAliases[String(value).trim()];
}

function isRelationDetailGroup(group: DetailGroup) {
  return group.title.includes('关系');
}

function filterDetailGroups(groups: DetailGroup[], predicate: (field: DetailField, group: DetailGroup) => boolean) {
  return groups
    .map((group) => ({ ...group, fields: group.fields.filter((field) => predicate(field, group)) }))
    .filter((group) => group.fields.length > 0);
}

export function overviewDetailGroups(groups: DetailGroup[]) {
  return filterDetailGroups(groups.filter((group) => !isRelationDetailGroup(group)), (field) => !isRelationField(field.key));
}

export function relationSummaryGroups(groups: DetailGroup[], values: Record<string, unknown>) {
  return filterDetailGroups(groups, (field) => isRelationField(field.key) && relationItems(values[field.key]).length > 0);
}

function record(id: string, name: string, summary: string, type: string, status: string, importance: number, values: Record<string, string | number | null | undefined>): EntityRecord {
  return { id, name, summary, type: displayOptionLabel(worldItemTypeOptions, type), status: statusLabel(status, ''), importance, updatedAt: new Date().toISOString(), fields: { name, title: name, summary, importance, ...values } };
}

export function formatDate(value: string) {
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' }).format(new Date(value));
}

export function compactText(value: unknown) {
  if (value === null || value === undefined || value === '') return t('common.notFilled');
  if (typeof value === 'object') return readableStructuredText(value);
  return statusLabel(String(value), String(value));
}

function readableStructuredText(value: unknown): string {
  if (Array.isArray(value)) return value.map(compactText).filter(Boolean).join('、') || t('common.notFilled');
  if (isRecordValue(value)) {
    return Object.entries(value)
      .filter(([, entryValue]) => !isEmptyDisplayValue(entryValue))
      .map(([key, entryValue]) => `${subFieldLabels[key] ?? key}：${compactText(entryValue)}`)
      .join('\n') || t('common.notFilled');
  }
  return String(value);
}

export function isEmptyDisplayValue(value: unknown) {
  return value === null || value === undefined || value === '';
}

export function displayText(value: unknown) {
  return isEmptyDisplayValue(value) ? t('common.notFilled') : compactText(value);
}

export function displayOptionLabel(options: SelectOption[] | undefined, value: unknown) {
  if (value === undefined || value === null || value === '') return '';
  return options?.find((option) => option.value === value)?.label ?? String(value);
}

export function displayFieldValue(field: DetailField, value: unknown) {
  if (field.options && !isEmptyDisplayValue(value)) return displayOptionLabel(field.options, value);
  if (isStatusField(field.key)) return statusLabel(value as string | null | undefined, '');
  return displayText(value);
}

export function relationItems(value: unknown) {
  if (isEmptyDisplayValue(value)) return [];
  if (Array.isArray(value)) return value.map(compactText).filter(Boolean);
  if (isRecordValue(value)) return Object.values(value).map(compactText).filter(Boolean);
  return String(value)
    .split(/[、,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function isRelationField(fieldKey: string) {
  return fieldKey === 'relationshipMap' || fieldKey === 'relatedRules' || fieldKey === 'members' || fieldKey === 'locations' || fieldKey === 'traits' || fieldKey === 'abilities' || fieldKey.startsWith('related');
}

export function isEmptyFilter(filter: FilterState) {
  return !filter.type && !filter.status && !filter.importance && !filter.canonStatus && !filter.highDanger && !filter.nonPublic;
}

export function formValue(value: unknown) {
  return value === null || value === undefined ? undefined : value;
}

export function isPersistedEntityId(id: string | undefined): id is string {
  if (!id?.trim()) return false;
  const normalizedId = id.trim();
  return !localEntityIdPrefixes.some((prefix) => normalizedId.startsWith(prefix));
}

export function persistedItemsFromResponse<T extends { id?: string }>(response: unknown): T[] {
  return itemsFromResponse<T>(response).filter((item) => isPersistedEntityId(item.id));
}

export function mergeSavedRecord(current: EntityRecord[], saved: EntityRecord) {
  const withoutDraft = current.filter((item) => isPersistedEntityId(item.id));
  return withoutDraft.some((item) => item.id === saved.id)
    ? withoutDraft.map((item) => (item.id === saved.id ? saved : item))
    : [saved, ...withoutDraft];
}

export function draftRecord(config: ModuleConfig): EntityRecord {
  const nameKey = config.kind === 'rules' ? 'title' : 'name';
  const displayName = config.kind === 'rules' ? t('common.untitledRule') : t('common.newItem');
  const defaults = config.kind === 'worldItems' ? { type: 'custom' } : {};
  return record(`local-${Date.now()}`, displayName, '', config.title, '', 0, { [nameKey]: undefined, ...defaults });
}

export function uniqueStatusFilterOptions(values: unknown[]): StatusFilterOption[] {
  const options = new Map<string, StatusFilterOption>();
  for (const value of values) {
    if (isEmptyDisplayValue(value)) continue;
    const rawValue = String(value);
    const label = statusLabel(rawValue, rawValue);
    if (!options.has(rawValue)) options.set(rawValue, { value: rawValue, rawValue, label });
  }
  return [...options.values()].sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'));
}

export function displayLookupValue(fieldKey: string, value: unknown, lookupOptions: Record<string, SelectOption[]>) {
  const text = compactText(value);
  return lookupOptions[fieldKey]?.find((option) => option.value === value)?.label ?? text;
}

export function isStatusField(fieldKey: string) {
  return fieldKey === 'status' || fieldKey === 'lifecycleStatus' || fieldKey === 'visibility' || fieldKey === 'canonStatus' || fieldKey === 'sourceType' || fieldKey === 'rarity' || fieldKey === 'lifeStatus';
}

export function filterEntityRecords(records: readonly EntityRecord[], query: string, filter: FilterState, kind?: ModuleKind): EntityRecord[] {
  const search = query.trim().toLowerCase();
  if (kind === 'locations') {
    return records.filter((record) => {
      const visibility = locationVisibilityLabel(record.fields.visibility);
      return (!search || [record.name, ...locationAliases(record.fields.aliases)].some((name) => name.toLowerCase().includes(search)))
        && (!filter.highDanger || locationDangerLevel(record.fields.dangerLevel) >= 3)
        && (!filter.nonPublic || Boolean(visibility && visibility !== '公开'))
        && (!filter.canonStatus || entityCanonStatus(record) === filter.canonStatus);
    });
  }
  return records.filter((recordItem) => {
    const rawStatus = String(recordItem.fields.lifeStatus ?? recordItem.fields.status ?? recordItem.status ?? '');
    const text = [recordItem.name, recordItem.summary, recordItem.type, recordItem.status, statusLabel(rawStatus, ''), ...Object.values(recordItem.fields).map((value) => compactText(value))].join(' ').toLowerCase();
    const matchQuery = !search || text.includes(search);
    const matchType = !filter.type || recordItem.type === filter.type;
    const matchStatus = !filter.status || rawStatus === filter.status;
    const matchImportance = !filter.importance || (filter.importance === 'high' ? (recordItem.importance ?? 0) >= 7 : (recordItem.importance ?? 0) < 7);
    return matchQuery && matchType && matchStatus && matchImportance && (!filter.canonStatus || recordItem.fields.canonStatus === filter.canonStatus);
  });
}

export type ImportanceTier = { key: 'core' | 'major' | 'minor' | 'extra'; min: number; max: number };
export const importanceTiers: ImportanceTier[] = [
  { key: 'core', min: 8, max: 10 },
  { key: 'major', min: 5, max: 7 },
  { key: 'minor', min: 1, max: 4 },
  { key: 'extra', min: 0, max: 0 },
];
export type RosterSort = 'importance' | 'name' | 'updated';
export type EntityTreeNode = { record: EntityRecord; children: EntityTreeNode[]; descendantCount: number; depth: number };

export function buildEntityTree(records: EntityRecord[]): EntityTreeNode[] {
  const byId = new Map(records.map((recordItem) => [recordItem.id, recordItem]));
  const cyclicIds = findCyclicEntityIds(records, byId);
  const childBuckets = new Map<string, EntityRecord[]>();
  const roots: EntityRecord[] = [];

  for (const recordItem of records) {
    const parentId = entityParentId(recordItem);
    if (!parentId || !byId.has(parentId) || cyclicIds.has(recordItem.id)) {
      roots.push(recordItem);
      continue;
    }
    const siblings = childBuckets.get(parentId) ?? [];
    siblings.push(recordItem);
    childBuckets.set(parentId, siblings);
  }

  const buildNode = (recordItem: EntityRecord, depth: number): EntityTreeNode => {
    const children = (childBuckets.get(recordItem.id) ?? []).map((child) => buildNode(child, depth + 1));
    return { record: recordItem, children, descendantCount: children.reduce((sum, child) => sum + 1 + child.descendantCount, 0), depth };
  };

  return roots.map((recordItem) => buildNode(recordItem, 0));
}

export function filterTree(nodes: EntityTreeNode[], match: (record: EntityRecord) => boolean): { nodes: EntityTreeNode[]; matchedIds: Set<string> } {
  const matchedIds = new Set<string>();
  const filterNode = (node: EntityTreeNode): EntityTreeNode | undefined => {
    const selfMatches = match(node.record);
    if (selfMatches) matchedIds.add(node.record.id);
    const children = node.children.map(filterNode).filter((child): child is EntityTreeNode => Boolean(child));
    if (!selfMatches && children.length === 0) return undefined;
    return { ...node, children };
  };
  return { nodes: nodes.map(filterNode).filter((node): node is EntityTreeNode => Boolean(node)), matchedIds };
}

export function getAncestorPath(records: EntityRecord[], id: string): EntityRecord[] {
  const byId = new Map(records.map((recordItem) => [recordItem.id, recordItem]));
  const target = byId.get(id);
  if (!target) return [];
  const cyclicIds = findCyclicEntityIds(records, byId);
  const path: EntityRecord[] = [];
  const seen = new Set<string>();
  let current: EntityRecord | undefined = target;
  while (current) {
    if (seen.has(current.id)) return [target];
    path.push(current);
    if (cyclicIds.has(current.id)) break;
    seen.add(current.id);
    const parentId = entityParentId(current);
    current = parentId ? byId.get(parentId) : undefined;
  }
  return path.reverse();
}

function entityParentId(recordItem: EntityRecord) {
  return typeof recordItem.fields.parentId === 'string' && recordItem.fields.parentId.trim() ? recordItem.fields.parentId.trim() : undefined;
}

function findCyclicEntityIds(records: EntityRecord[], byId: Map<string, EntityRecord>) {
  const cyclicIds = new Set<string>();
  for (const recordItem of records) {
    const path = new Map<string, number>();
    let current: EntityRecord | undefined = recordItem;
    while (current) {
      const existingIndex = path.get(current.id);
      if (existingIndex !== undefined) {
        [...path.keys()].slice(existingIndex).forEach((cyclicId) => cyclicIds.add(cyclicId));
        break;
      }
      path.set(current.id, path.size);
      const parentId = entityParentId(current);
      if (!parentId) break;
      current = byId.get(parentId);
    }
  }
  return cyclicIds;
}

export function groupByImportanceTier(records: readonly EntityRecord[]): Array<{ tier: ImportanceTier; records: EntityRecord[] }> {
  return importanceTiers.map((tier) => ({
    tier,
    records: records.filter((recordItem) => {
      const importance = normalizedImportance(recordItem.importance);
      if (tier.key === 'core') return importance >= tier.min;
      return importance >= tier.min && importance <= tier.max;
    }),
  })).filter((group) => group.records.length > 0);
}

export function sortRoster(records: readonly EntityRecord[], sort: RosterSort): EntityRecord[] {
  const collator = new Intl.Collator('zh-CN');
  return [...records].sort((a, b) => {
    if (sort === 'importance') {
      const diff = normalizedImportance(b.importance) - normalizedImportance(a.importance);
      return diff || collator.compare(a.name, b.name);
    }
    if (sort === 'name') return collator.compare(a.name, b.name);
    const aTime = updatedTime(a.updatedAt);
    const bTime = updatedTime(b.updatedAt);
    if (aTime === null && bTime === null) return 0;
    if (aTime === null) return 1;
    if (bTime === null) return -1;
    return bTime - aTime;
  });
}

function normalizedImportance(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function updatedTime(value: string | undefined) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}


export function partitionDetailGroups(groups: DetailGroup[], values: Record<string, unknown>) {
  const empty = (field: DetailField) => isEmptyDisplayValue(values[field.key]) || values[field.key] === t('common.notFilled');
  return {
    populated: groups.map(group => ({ ...group, fields: group.fields.filter(field => !empty(field)) })).filter(group => group.fields.length > 0),
    missing: groups.flatMap(group => group.fields).filter(empty),
  };
}
