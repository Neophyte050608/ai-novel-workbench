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

/** Map only actual references supplied by a preview or persisted draft metadata. */
export function preparationSources(refs: unknown, names: Record<string, string> = {}): GenerationSource[] {
  if (!Array.isArray(refs)) return [];
  return refs.flatMap((value) => {
    const source = asRecord(value);
    if (typeof source.id !== 'string' || typeof source.type !== 'string') return [];
    const key = `${source.type}:${source.id}`;
    const kind = sourceKinds[source.type] ?? '参考资料';
    const name = typeof source.label === 'string' && source.label.trim()
      ? source.label : names[key] ?? kind;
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
  const sources: GenerationSource[] = [];
  const add = (record: unknown, type: string, note?: string) => {
    const item = asRecord(record);
    if (typeof item.id !== 'string') return;
    const name = item.name ?? item.title ?? item.textPreview;
    sources.push({ id: `${type}:${item.id}`, kind: sourceKinds[type] ?? '参考资料',
      name: typeof name === 'string' && name.trim() ? name : sourceKinds[type] ?? '参考资料', note });
  };
  add(data.project, 'project');
  const confirmed = asRecord(data.confirmed);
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
