import { moduleConfigs } from './config';
import type { DetailGroup, EntityRecord } from './model';

const writable = new Set(['name', 'factionType', 'narrativeRole', 'summary', 'description', 'ideology', 'goal',
  'structure', 'resources', 'status', 'visibility', 'importance']);
const labels: Record<string, string> = {
  summary: '简介', description: '详细描述', ideology: '核心理念', goal: '当前目标',
  structure: '组织架构', resources: '掌握资源',
};
export function factionFormGroups(records: EntityRecord[], selected?: EntityRecord): DetailGroup[] {
  const excluded = new Set<string>();
  function exclude(id: string) {
    if (excluded.has(id)) return;
    excluded.add(id);
    records.filter(record => record.fields.parentId === id).forEach(record => exclude(record.id));
  }
  if (selected) exclude(selected.id);
  const options = [{ value: '__top_faction__', label: '顶层势力' }, ...records.filter(record =>
    !excluded.has(record.id) && !record.id.startsWith('local-')).map(record => ({ value: record.id, label: record.name }))];
  const parentId = selected?.fields.parentId;
  if (typeof parentId === 'string' && parentId && !options.some(option => option.value === parentId) && !excluded.has(parentId)) {
    options.push({ value: parentId, label: '原上级已不可用（可重选顶层或其他势力）' });
  }
  const groups: DetailGroup[] = moduleConfigs.factions.groups.map(group => ({
    ...group, fields: group.fields.filter(field => writable.has(field.key)).map(field => ({
      ...field, label: labels[field.key] ?? field.label,
      long: ['summary', 'description', 'ideology', 'goal', 'structure', 'resources'].includes(field.key),
    })),
  })).filter(group => group.fields.length);
  groups[0] = { ...groups[0], fields: [...groups[0].fields,
    { key: 'parentId', label: '上级势力', options },
    { key: 'aliases', label: '别名', tagInput: true },
  ] };
  return groups;
}
