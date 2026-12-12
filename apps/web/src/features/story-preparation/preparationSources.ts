import { characterRelationshipOptions, characterRoleOptions } from '@ai-novel/shared-types';
import type { GenerationSource } from '../../shared/ui/workbench/generationDisplay';
import { asRecord } from './storyPreparationModel';

const sourceKinds: Record<string, string> = {
  project: '小说卷宗', character: '人物', location: '地点', relationship: '人物关系',
  faction: '势力', world_rule: '世界规则', genre: '题材', tag: '标签',
  generated_draft: '待审建议', character_candidate: '人物草稿', location_candidate: '地点草稿',
  chapter: '章节', chapter_plan: '章节计划', chapter_version: '章节正文',
  scene: '场景', scene_plan: '场景计划', scene_version: '场景正文',
  chapter_summary: '章节摘要', scene_summary: '场景摘要', scene_handoff: '场景交接',
};

const relationshipTypeLabels: Record<string, string> = Object.fromEntries(
  characterRelationshipOptions.map((option) => [option.value, option.label]),
);
const characterRoleLabels: Record<string, string> = Object.fromEntries(
  characterRoleOptions.map((option) => [option.value, option.label]),
);

function snippet(value: unknown, max = 80): string {
  if (typeof value !== 'string') return '';
  const compact = value.replace(/\s+/g, ' ').trim();
  if (!compact) return '';
  return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact;
}

function relationTypeLabel(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  return relationshipTypeLabels[trimmed] ?? trimmed;
}

function formatRelationshipTag(relationType: unknown, label: unknown): string {
  const custom = typeof label === 'string' ? label.trim() : '';
  const typeLabel = relationTypeLabel(relationType);
  if (custom && typeLabel && custom !== typeLabel && typeLabel !== '其他 / 未分类') {
    return `${custom}（${typeLabel}）`;
  }
  return custom || typeLabel;
}

function formatRelationshipName(item: Record<string, unknown>, entityNames: Map<string, string>): string {
  const sourceName = (typeof item.sourceType === 'string' && typeof item.sourceId === 'string'
    ? entityNames.get(`${item.sourceType}:${item.sourceId}`) : undefined)
    ?? (typeof item.sourceId === 'string' ? entityNames.get(`character:${item.sourceId}`) : undefined);
  const targetName = (typeof item.targetType === 'string' && typeof item.targetId === 'string'
    ? entityNames.get(`${item.targetType}:${item.targetId}`) : undefined)
    ?? (typeof item.targetId === 'string' ? entityNames.get(`character:${item.targetId}`) : undefined);
  const tag = formatRelationshipTag(item.relationType, item.label);
  if (sourceName && targetName) return tag ? `${sourceName} ↔ ${targetName} · ${tag}` : `${sourceName} ↔ ${targetName}`;
  if (sourceName || targetName) return tag ? `${sourceName || targetName} · ${tag}` : (sourceName || targetName)!;
  return tag || sourceKinds.relationship;
}

function formatConfirmedNote(type: string, item: Record<string, unknown>): string {
  if (type === 'relationship') {
    return snippet(item.description, 100) || '已确认人物关系';
  }
  if (type === 'character') {
    const role = typeof item.roleType === 'string' ? characterRoleLabels[item.roleType] ?? '' : '';
    const detail = snippet(item.personality ?? item.background ?? item.motivation ?? item.currentState, 68);
    const parts = [role || snippet(item.role, 24), detail].filter(Boolean);
    return parts.length ? parts.join(' · ') : '本次使用的已确认资料。';
  }
  if (type === 'location') {
    const parts = [snippet(item.locationType, 24), snippet(item.summary ?? item.description ?? item.environment ?? item.atmosphere, 68)].filter(Boolean);
    return parts.length ? parts.join(' · ') : '本次使用的已确认资料。';
  }
  if (type === 'faction') {
    const parts = [snippet(item.type, 24), snippet(item.summary ?? item.ideology ?? item.goal, 68)].filter(Boolean);
    return parts.length ? parts.join(' · ') : '本次使用的已确认资料。';
  }
  if (type === 'world_rule') {
    const parts = [snippet(item.type, 24), snippet(item.summary ?? item.content ?? item.condition, 68)].filter(Boolean);
    return parts.length ? parts.join(' · ') : '本次使用的已确认资料。';
  }
  return '本次使用的已确认资料。';
}

/** Map only actual references supplied by a preview or persisted draft metadata. */
export function preparationSources(refs: unknown, names: Record<string, string> = {}): GenerationSource[] {
  if (!Array.isArray(refs)) return [];
  return refs.flatMap((value) => {
    const source = asRecord(value);
    if (typeof source.id !== 'string' || typeof source.type !== 'string') return [];
    const key = `${source.type}:${source.id}`;
    const kind = sourceKinds[source.type] ?? '参考资料';
    const rawLabel = typeof source.label === 'string' && source.label.trim() ? source.label.trim() : '';
    const translatedLabel = source.type === 'relationship' && rawLabel ? relationTypeLabel(rawLabel) : rawLabel;
    const name = translatedLabel || names[key] || kind;
    return [{ id: key, name, kind,
      ...(['generated_draft', 'character_candidate', 'location_candidate'].includes(source.type)
        ? { note: '本轮选择的草稿参考，尚未自动确认为正史。' } : {}),
    }];
  });
}

/** The running task contains the exact input snapshot, not the current editor. */
export function preparationInputSources(input: unknown): GenerationSource[] | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const data = asRecord(input);
  const confirmed = asRecord(data.confirmed);
  const existingNames = asRecord(data.existingNames);
  const entityNames = new Map<string, string>();
  const registerNames = (records: unknown, type: string) => {
    if (!Array.isArray(records)) return;
    for (const record of records) {
      const item = asRecord(record);
      if (typeof item.id === 'string' && typeof item.name === 'string' && item.name.trim()) {
        entityNames.set(`${type}:${item.id}`, item.name.trim());
      }
    }
  };
  registerNames(existingNames.characters, 'character');
  registerNames(existingNames.locations, 'location');
  registerNames(confirmed.characters, 'character');
  registerNames(confirmed.locations, 'location');
  registerNames(confirmed.factions, 'faction');
  registerNames(data.selectedCharacters, 'character');
  registerNames(data.selectedLocations, 'location');

  const sources: GenerationSource[] = [];
  const add = (record: unknown, type: string, note?: string) => {
    const item = asRecord(record);
    if (typeof item.id !== 'string') return;
    if (type === 'relationship') {
      sources.push({
        id: `${type}:${item.id}`,
        kind: sourceKinds[type] ?? '参考资料',
        name: formatRelationshipName(item, entityNames),
        note: formatConfirmedNote(type, item),
      });
      return;
    }
    const rawName = item.name ?? item.title ?? item.textPreview;
    const resolvedNote = note === '本次使用的已确认资料。'
      ? formatConfirmedNote(type, item)
      : type === 'project'
        ? (snippet(item.logline ?? item.premise ?? item.summary ?? item.mainPlot, 80) || note)
        : note;
    sources.push({ id: `${type}:${item.id}`, kind: sourceKinds[type] ?? '参考资料',
      name: typeof rawName === 'string' && rawName.trim() ? rawName : sourceKinds[type] ?? '参考资料', note: resolvedNote });
  };
  add(data.project, 'project');
  for (const [key, type] of [
    ['characters', 'character'], ['locations', 'location'], ['relationships', 'relationship'],
    ['factions', 'faction'], ['worldRules', 'world_rule'],
  ]) {
    const records = confirmed[key];
    if (Array.isArray(records)) records.forEach((item) => add(item, type, '本次使用的已确认资料。'));
  }
  for (const [key, type] of [
    ['selectedDrafts', 'generated_draft'], ['selectedCharacters', 'character_candidate'], ['selectedLocations', 'location_candidate'],
  ]) {
    const records = data[key];
    if (Array.isArray(records)) records.forEach((item) => add(item, type, '本轮选择的草稿参考，尚未自动确认为正史。'));
  }
  for (const key of ['genres', 'tags']) {
    const records = data[key];
    if (Array.isArray(records)) records.forEach((item) => add(item, key === 'genres' ? 'genre' : 'tag'));
  }
  return sources;
}
