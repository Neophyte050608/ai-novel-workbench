import { characterRelationshipOptions } from '@ai-novel/shared-types';
import type { Relationship, RelationshipInput } from '../entities/types';

export function relationshipInitialValues(item?: Relationship) {
  return item ? {
    relationType: item.relationType, label: item.label ?? '', description: item.description ?? '',
    direction: item.direction ?? 'directed', startsAt: item.startsAt ?? '', endsAt: item.endsAt ?? '',
    strength: item.strength ?? 5, importance: item.importance ?? 0, isCurrent: item.isCurrent,
    sourceId: item.sourceId, targetId: item.targetId,
  } : { relationType: 'ally', direction: 'bidirectional', strength: 5, importance: 5, isCurrent: true };
}

export function relationshipEditorInput(values: Record<string, unknown>, create: boolean): Partial<RelationshipInput> {
  const type = String(values.relationType ?? '').trim();
  if (!characterRelationshipOptions.some(option => option.value === type)) throw new Error('请选择标准人物关系类型');
  if (values.direction !== 'directed' && values.direction !== 'bidirectional') throw new Error('请选择关系方向');
  const number = (key: string) => {
    const value = Number(values[key]);
    if (!Number.isInteger(value) || value < 0) throw new Error('强度与重要度须为非负整数');
    return value;
  };
  const text = (key: string) => String(values[key] ?? '').trim();
  const input: Partial<RelationshipInput> = {
    relationType: type, label: text('label'), description: text('description'), direction: values.direction,
    startsAt: text('startsAt'), endsAt: text('endsAt'), strength: number('strength'), importance: number('importance'),
    isCurrent: Boolean(values.isCurrent),
  };
  if (create) {
    if (!text('sourceId') || !text('targetId') || text('sourceId') === text('targetId')) throw new Error('请选择两个不同的人物');
    Object.assign(input, { sourceType: 'character', targetType: 'character', sourceId: text('sourceId'), targetId: text('targetId'), canonStatus: 'draft' });
  }
  return input;
}

export function relationshipStages(items: Relationship[], selected: Relationship) {
  return items.filter(item => [item.sourceId, item.targetId].sort().join(':') === [selected.sourceId, selected.targetId].sort().join(':'))
    .sort((a, b) => Number(a.isCurrent) - Number(b.isCurrent) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
