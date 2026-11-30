import { itemsFromResponse, isRecordValue } from '../../shared/api/itemsFromResponse';
import { t } from '../../shared/i18n';
import { statusLabel } from '../../shared/i18n/status';
import { subFieldLabels, worldItemTypeOptions } from './config';

export type ModuleKind = 'characters' | 'locations' | 'factions' | 'species' | 'rules' | 'worldItems' | 'storyItems' | 'abilities';

export type SelectOption = { label: string; value: string };
export type DetailTab = 'overview' | 'relations' | 'identities' | 'states';

type StatusFilterOption = { label: string; value: string; rawValue?: string };
export type DetailField = { key: string; label: string; long?: boolean; options?: SelectOption[] };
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
export type FilterState = { type?: string; status?: string; importance?: string; canonStatus?: string };
export type SubResourceKind = 'characterStates' | 'characterIdentities' | 'locationStates' | 'locationRules' | 'locationFactions' | 'factionStates' | 'factionMemberships' | 'factionRelations' | 'factionRules' | 'speciesTraits' | 'speciesAbilities' | 'speciesRules' | 'storyItemStates' | 'storyItemRules' | 'abilityRules';
export type SubResourceRecord = { id: string; title: string; meta?: string | null; summary?: string | null; updatedAt?: string; fields: Record<string, unknown> };
export type SubResourceConfig = { kind: SubResourceKind; title: string; addLabel: string; parentIdName: string; titleField: string; metaFields: string[]; fields: DetailField[]; requiredFields?: string[]; booleanFields?: string[]; numberFields?: string[]; longFields?: string[]; defaults?: Record<string, unknown> };

const localEntityIdPrefixes = ['local-', 'sample-', 'placeholder-', 'example-'] as const;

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
  return !filter.type && !filter.status && !filter.importance && !filter.canonStatus;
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

export function filterEntityRecords(records: readonly EntityRecord[], query: string, filter: FilterState): EntityRecord[] {
  return records.filter((recordItem) => {
    const rawStatus = String(recordItem.fields.lifeStatus ?? recordItem.fields.status ?? recordItem.status ?? '');
    const text = [recordItem.name, recordItem.summary, recordItem.type, recordItem.status, statusLabel(rawStatus, ''), ...Object.values(recordItem.fields).map((value) => compactText(value))].join(' ').toLowerCase();
    const matchQuery = !query.trim() || text.includes(query.trim().toLowerCase());
    const matchType = !filter.type || recordItem.type === filter.type;
    const matchStatus = !filter.status || rawStatus === filter.status;
    const matchImportance = !filter.importance || (filter.importance === 'high' ? (recordItem.importance ?? 0) >= 7 : (recordItem.importance ?? 0) < 7);
    return matchQuery && matchType && matchStatus && matchImportance && (!filter.canonStatus || recordItem.fields.canonStatus === filter.canonStatus);
  });
}

/** Presentation-only pagination; filtering and entity selection remain in their existing owner. */
export function entityDirectoryPage(records: readonly EntityRecord[], requestedPage: number) {
  const page = Math.max(1, Math.min(Math.floor(requestedPage) || 1, Math.max(1, Math.ceil(records.length / 10))));
  return { page, items: records.slice((page - 1) * 10, page * 10) };
}

/** Partition only the read surface; empty fields remain available in editing. */
export function partitionDetailGroups(groups: DetailGroup[], values: Record<string, unknown>) {
  const empty = (field: DetailField) => isEmptyDisplayValue(values[field.key]) || values[field.key] === t('common.notFilled');
  return {
    populated: groups.map(group => ({ ...group, fields: group.fields.filter(field => !empty(field)) })).filter(group => group.fields.length > 0),
    missing: groups.flatMap(group => group.fields).filter(empty),
  };
}
