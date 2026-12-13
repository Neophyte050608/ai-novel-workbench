import type { GeneratedDraft } from '../ai-drafts/types';
import type { Character } from '../entities/types';
import { storyCharacterFields, storyLocationFields, storyFieldIssues, isCharacterRelationshipType, storyEntityKinds, storyEntityRegistry, storyEntitySpecByTargetType, storyEntityDisplayName } from '@ai-novel/shared-types';
export type { StoryField, StoryEntityKind } from '@ai-novel/shared-types';
import type { StoryField } from '@ai-novel/shared-types';
import type { StoryEntityKind } from '@ai-novel/shared-types';

export type PreparationStageTarget = 'info' | 'locations' | 'rules' | 'factions' | 'relationships' | 'planning' | 'chapters';
export type StoryPayload = Record<string, unknown>;
export type StoryRound = { id: string; drafts: GeneratedDraft[]; createdAt: string };

export const kindLabels = Object.fromEntries(storyEntityKinds.map(kind => [kind, storyEntityRegistry[kind].label])) as Record<StoryEntityKind, string>;
export const storyTargets: string[] = [...storyEntityKinds.map(kind => storyEntityRegistry[kind].targetType), 'story_relationship'];
export function draftName(draft: Pick<GeneratedDraft, 'targetType' | 'textPreview' | 'targetId'>, payload: StoryPayload) {
  const spec = storyEntitySpecByTargetType(draft.targetType);
  return draft.targetId && draft.textPreview ? draft.textPreview : spec ? storyEntityDisplayName(payload, spec.kind)
    : draft.targetType === 'story_relationship' ? fieldText(payload.label || payload.relationType) || '人物关系建议' : '未知资料建议';
}
export function draftGlyph(target: string) {
  const kind = storyEntitySpecByTargetType(target)?.kind;
  return target === 'story_relationship' ? '络' : kind ? { characters: '人', locations: '地', factions: '势', species: '族', world_rules: '规', abilities: '能', story_items: '物' }[kind] : '笺';
}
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
    const draftKind = draft.targetType === 'story_relationship' ? 'characters' : storyEntitySpecByTargetType(draft.targetType)?.kind;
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
  return storyEntitySpecByTargetType(target)?.fields ?? [];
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
  if (!storyEntitySpecByTargetType(draft.targetType)) return ['未知资料类型'];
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

export type SandtableEdge = { id: string; from: string; to: string; label: string; relationshipId: string };
type SandtableReview = { payload: StoryPayload; endpointMap?: Record<string, string> };

/** Only persisted relationships with two visible, unambiguous endpoints produce a line. */
export function computeSandtableEdges(drafts: GeneratedDraft[], reviews: Record<string, SandtableReview> = {}, sources: { id: string }[] = []): SandtableEdge[] {
  const endpoints = new Map<string, Set<string>>();
  const add = (key: unknown, id: string) => {
    if (typeof key !== 'string' || !key) return;
    const ids = endpoints.get(key) ?? new Set<string>();
    ids.add(id);
    endpoints.set(key, ids);
  };
  for (const draft of drafts) {
    if (draft.targetType !== 'story_character' || !['pending', 'applied'].includes(draft.status)) continue;
    const payload = reviews[draft.id]?.payload ?? asRecord(draft.payload);
    add(payload.key, draft.id);
    add(draft.targetId, draft.id);
    add(draft.appliedTargetId, draft.id);
    for (const value of Object.values(reviews[draft.id]?.endpointMap ?? {})) add(value, draft.id);
  }
  for (const source of sources) {
    if (!endpoints.has(source.id)) add(source.id, `character:${source.id}`);
  }
  return drafts.flatMap((draft) => {
    if (draft.targetType !== 'story_relationship' || !['pending', 'applied'].includes(draft.status)) return [];
    const review = reviews[draft.id];
    const payload = review?.payload ?? asRecord(draft.payload);
    const resolve = (key: unknown) => {
      if (typeof key !== 'string') return;
      const ids = endpoints.get(review?.endpointMap?.[key] || key);
      return ids?.size === 1 ? [...ids][0] : undefined;
    };
    const from = resolve(payload.sourceKey);
    const to = resolve(payload.targetKey);
    if (!from || !to || from === to) return [];
    return [{ id: draft.id, from, to, relationshipId: draft.id,
      label: fieldText(payload.label || payload.relationType) || '人物关系' }];
  });
}

export type SandtableBox = { left: number; top: number; width: number; height: number };
export function sandtableCurve(a: SandtableBox, b: SandtableBox) {
  const ac = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
  const bc = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  const dx = bc.x - ac.x;
  const dy = bc.y - ac.y;
  const edge = (box: SandtableBox, center: { x: number; y: number }, direction: number) => {
    const ratio = Math.min(Math.abs(dx) ? box.width / 2 / Math.abs(dx) : Infinity,
      Math.abs(dy) ? box.height / 2 / Math.abs(dy) : Infinity);
    const step = Number.isFinite(ratio) ? ratio : 0;
    return { x: center.x + dx * step * direction, y: center.y + dy * step * direction };
  };
  const start = edge(a, ac, 1);
  const end = edge(b, bc, -1);
  const control = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 - 32 };
  return { start, end,
    d: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`,
    label: { x: (start.x + 2 * control.x + end.x) / 4, y: (start.y + 2 * control.y + end.y) / 4 },
  };
}
