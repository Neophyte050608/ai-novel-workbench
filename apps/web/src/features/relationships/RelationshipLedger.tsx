import { Button } from '@douyinfe/semi-ui';
import { StatusTag } from '../../shared/ui/StatusTag';
import { characterRelationLabel } from '../entities/relationships';
import type { Character, Relationship } from '../entities/types';

export function RelationshipLedger({ relationships, characterById, onSelect }: {
  relationships: Relationship[]; characterById: Map<string, Character>; onSelect: (id: string) => void;
}) {
  return <section className="spirit-relation-ledger" aria-label="人物关系台账">
    <header><h3>人物关系台账</h3><span>{relationships.length} 条关系</span></header>
    {relationships.length ? <div className="spirit-relation-ledger-rows">{relationships.map(item => <article key={item.id}>
      <div><strong>{characterById.get(item.sourceId)?.name} {item.direction === 'bidirectional' ? '↔' : '→'} {characterById.get(item.targetId)?.name}</strong>
        <p>{characterRelationLabel(item.relationType)}{item.label ? ` · ${item.label}` : ''}</p>
        <p className="spirit-relation-ledger-description">{item.description || '未填写关系说明'}</p>
        <small>{item.startsAt || '起始未标'} {item.endsAt ? `— ${item.endsAt}` : ''} · 强度 {item.strength ?? '未填'} · 重要度 {item.importance ?? 0}</small>
      </div>
      <div className="spirit-relation-ledger-actions"><StatusTag status={item.canonStatus} /><span>{item.isCurrent ? '当前' : '历史'}</span>
        <Button size="small" onClick={() => onSelect(item.id)}>查看并编辑</Button></div>
    </article>)}</div> : <p>当前检索和筛选没有结果。</p>}
  </section>;
}
