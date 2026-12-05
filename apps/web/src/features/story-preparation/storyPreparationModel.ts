import type { GeneratedDraft } from '../ai-drafts/types';
import type { Character } from '../entities/types';
import { storyCharacterFields, storyLocationFields, storyFieldIssues, isCharacterRelationshipType } from '@ai-novel/shared-types';
export type { StoryField } from '@ai-novel/shared-types';
import type { StoryField } from '@ai-novel/shared-types';

export type StoryEntityKind = 'characters' | 'locations';
export type StoryPayload = Record<string, unknown>;
export type StoryRound = { id: string; drafts: GeneratedDraft[]; createdAt: string };

export const kindLabels = { characters: '人物', locations: '地点' } as const;
export const storyTargets = ['story_character', 'story_location', 'story_relationship'];
export const characterFields = storyCharacterFields;
export const locationFields = storyLocationFields;
export const relationshipFields: StoryField[] = [
  { key: 'relationType', label: '关系类型' }, { key: 'label', label: '具体关系' }, { key: 'description', label: '说明' },
  { key: 'direction', label: '方向' }, { key: 'importance', label: '重要度', numeric: true },
];

export function asRecord(value: unknown): StoryPayload {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as StoryPayload : {};
}

export function defaultCount(kind: StoryEntityKind, confirmedCount: number, quickEntry = false) {
  return quickEntry ? 1 : Math.max(1, (kind === 'characters' ? 5 : 3) - confirmedCount);
}

export function groupRounds(drafts: GeneratedDraft[], kind: StoryEntityKind): StoryRound[] {
  const groups = new Map<string, StoryRound>();
  for (const draft of drafts) {
    const draftKind = draft.targetType === 'story_location' ? 'locations' : 'characters';
    if (!storyTargets.includes(draft.targetType) || draftKind !== kind) continue;
    const id = draft.sourceTaskId ?? String(asRecord(draft.generationMetadata).roundId ?? draft.id);
    const round = groups.get(id) ?? { id, drafts: [], createdAt: draft.createdAt };
    round.drafts.push(draft);
    groups.set(id, round);
  }
  return [...groups.values()].map((round) => ({
    ...round,
    drafts: [...round.drafts].sort((a, b) => Number(a.targetType === 'story_relationship') - Number(b.targetType === 'story_relationship')),
  })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function draftFields(target: string) {
  if (target === 'story_relationship') return relationshipFields;
  return target === 'story_location' ? locationFields : characterFields;
}

export function fieldText(value: unknown) {
  if (Array.isArray(value)) return value.join('、');
  return value == null ? '' : String(value);
}

export function changeField(payload: StoryPayload, field: StoryField, value: string): StoryPayload {
  let next: unknown = value;
  if (field.numeric) next = value === '' ? 0 : Number(value);
  if (field.key === 'aliases') next = value.split(/[、,，\n]/).map((alias) => alias.trim()).filter(Boolean);
  const fieldStatus = { ...asRecord(payload.fieldStatus) };
  delete fieldStatus[field.key];
  return { ...payload, [field.key]: next, ...(payload.fieldStatus ? { fieldStatus } : {}) };
}

export function draftQualityIssues(draft: GeneratedDraft, payload: StoryPayload) {
  const strict = asRecord(draft.generationMetadata).schemaVersion === 2;
  if (draft.targetType === 'story_relationship') return isCharacterRelationshipType(payload.relationType) ? [] : ['关系类型尚未归类'];
  const fields = draftFields(draft.targetType);
  return storyFieldIssues(payload, fields, !draft.targetId).map((issue) => strict ? issue : `旧建议 · ${issue}`);
}

export function roundEndpointMap(round: StoryRound | undefined, characters: Character[]) {
  const map: Record<string, string> = {};
  for (const character of characters) map[character.id] = character.id;
  for (const draft of round?.drafts ?? []) {
    const key = asRecord(draft.payload).key;
    if (draft.targetType === 'story_character' && typeof key === 'string' && draft.appliedTargetId) map[key] = draft.appliedTargetId;
  }
  return map;
}

export function endpointName(key: string, round: StoryRound | undefined, characters: Character[], mappings: Record<string, string>) {
  const character = characters.find((item) => item.id === (mappings[key] ?? key));
  if (character) return `${character.name} · 已采用`;
  const draft = round?.drafts.find((item) => item.targetType === 'story_character' && asRecord(item.payload).key === key);
  return draft ? `${fieldText(asRecord(draft.payload).name)} · 本轮建议` : key;
}

export function canResolveRelationship(payload: StoryPayload, mappings: Record<string, string>, selectedKeys: Set<string>) {
  return [payload.sourceKey, payload.targetKey].every((key) => typeof key === 'string' && Boolean(mappings[key] || selectedKeys.has(key)));
}
