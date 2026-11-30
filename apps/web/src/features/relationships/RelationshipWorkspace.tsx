import { useEffect, useMemo, useState } from 'react';
import { Button, Input, Select, Spin, Typography } from '@douyinfe/semi-ui';
import { StatusTag } from '../../shared/ui/StatusTag';
import { ModuleShell } from '../../shared/ui/workbench/ModuleShell';
import { relationshipTypeOptionsFor } from '../entities/relationships';
import type { Character, Relationship } from '../entities/types';
import { CharacterRelationCanvas } from './CharacterRelationCanvas';
import { filterCharacterRelationships, loadCharacterRelationshipData, type RelationshipFilters } from './relationshipData';
import './relationships.css';

const { Text } = Typography;
type Selection = { kind: 'character' | 'relationship'; id: string } | null;
const emptyFilters: RelationshipFilters = { canonStatus: '', current: '', relationType: '' };
const relationLabels = new Map(relationshipTypeOptionsFor('character').map((option) => [option.value, option.label]));
function relationLabel(value: string) { return relationLabels.get(value) ?? value; }

export function RelationshipWorkspace({ projectId, onOpenCharacter }: { projectId: string; onOpenCharacter: (characterId: string) => void }) {
  const [data, setData] = useState<{ characters: Character[]; relationships: Relationship[] }>({ characters: [], relationships: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(emptyFilters);
  const [selection, setSelection] = useState<Selection>(null);
  const [focusCharacterId, setFocusCharacterId] = useState<string>();
  const [themeKey, setThemeKey] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(''); setData({ characters: [], relationships: [] }); setSelection(null); setFocusCharacterId(undefined);
    loadCharacterRelationshipData(projectId, () => cancelled).then((result) => {
      if (!cancelled && result) setData(result);
    }).catch((cause: unknown) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : '关系资料加载失败，请重试。');
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [projectId, revision]);

  useEffect(() => {
    const update = () => setThemeKey(`${document.documentElement.getAttribute('data-spirit-theme')}:${document.documentElement.getAttribute('data-theme')}:${document.body.getAttribute('theme-mode')}:${Date.now()}`);
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-spirit-theme', 'data-theme', 'class'] });
    observer.observe(document.body, { attributes: true, attributeFilter: ['theme-mode', 'data-spirit-theme', 'class'] });
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    media?.addEventListener('change', update);
    return () => { observer.disconnect(); media?.removeEventListener('change', update); };
  }, []);

  const relationships = useMemo(() => filterCharacterRelationships(data.relationships, filters), [data.relationships, filters]);
  const characterById = useMemo(() => new Map(data.characters.map((character) => [character.id, character])), [data.characters]);
  const selectedCharacter = selection?.kind === 'character' ? characterById.get(selection.id) : undefined;
  const selectedRelationship = selection?.kind === 'relationship' ? relationships.find((relationship) => relationship.id === selection.id) : undefined;
  const matchingCharacters = useMemo(() => data.characters.filter((character) => character.name.toLowerCase().includes(query.trim().toLowerCase())), [data.characters, query]);
  const relationOptions = useMemo(() => [...new Set(data.relationships.map((relationship) => relationship.relationType))].map((value) => ({ value, label: relationLabel(value) })), [data.relationships]);
  const related = selectedCharacter ? relationships.filter((relationship) => relationship.sourceId === selectedCharacter.id || relationship.targetId === selectedCharacter.id) : [];
  const selectCharacter = (id: string) => { setSelection({ kind: 'character', id }); setFocusCharacterId(id); };
  const setFilter = (key: keyof RelationshipFilters, value: unknown) => { setFilters((current) => ({ ...current, [key]: typeof value === 'string' ? value : '' })); setSelection(null); };

  return <ModuleShell title="关系脉络" description="先看全书人物怎样相连，再沿着名字与金线，翻开关系的来处。">
    <div className="spirit-relation-filters">
      <label>查找人物<Input id="relationship-character-search" value={query} onChange={setQuery} placeholder="输入姓名，定位但不隐藏其他人物" /></label>
      <label>关系正史状态<Select value={filters.canonStatus} onChange={(value) => setFilter('canonStatus', value)} optionList={[{ value: '', label: '全部' }, { value: 'confirmed', label: '已确认' }, { value: 'draft', label: '草稿' }, { value: 'archived', label: '已归档' }]} /></label>
      <label>当前 / 历史<Select value={filters.current} onChange={(value) => setFilter('current', value)} optionList={[{ value: '', label: '全部' }, { value: 'true', label: '当前关系' }, { value: 'false', label: '历史关系' }]} /></label>
      <label>关系类型<Select value={filters.relationType} onChange={(value) => setFilter('relationType', value)} optionList={[{ value: '', label: '全部关系' }, ...relationOptions]} /></label>
    </div>
    {query.trim() ? <div className="spirit-relation-search-results" aria-label="人物搜索结果">
      {matchingCharacters.length ? matchingCharacters.map((character) => <Button key={character.id} size="small" onClick={() => selectCharacter(character.id)}>{character.name}</Button>) : <Text type="tertiary">没有匹配姓名。试试缩短关键词。</Text>}
    </div> : null}
    {loading ? <div className="spirit-relation-loading"><Spin /><p>书灵正在整理全书人物与关系……</p></div> : error ? <div role="alert" className="spirit-relation-empty"><h3>关系资料未能完整加载</h3><p>{error}</p><Button onClick={() => setRevision((value) => value + 1)}>重试</Button></div> : !data.characters.length ? <div className="spirit-relation-empty"><h3>这一卷还没有人物</h3><p>先在人物档案中留下一个名字，再记录人与人之间的联系。</p></div> : <>
      <div className="spirit-relation-layout">
        <section className="spirit-relation-board" aria-label="全书人物关系图">
          <div className="spirit-relation-board-head"><span>{data.characters.length} 位人物 · {relationships.length} / {data.relationships.length} 条人物关系</span><small>拖动画布平移 · 滚轮缩放 · 点击姓名或连线查看详情</small></div>
          <CharacterRelationCanvas characters={data.characters} relationships={relationships.map((relationship) => ({ ...relationship, relationType: relationLabel(relationship.relationType) }))} selected={selection} onSelect={setSelection} focusCharacterId={focusCharacterId} themeKey={themeKey} />
          <div className="spirit-relation-legend"><span>实线：已确认</span><span>虚线：草稿</span><span>点线：已归档</span><span>箭头：关系方向</span></div>
          {!relationships.length ? <p className="spirit-relation-note">{data.relationships.length ? '当前筛选条件下没有关系，人物仍保留在画布中。' : '人物已经在案，尚未记录人物之间的关系。可在人物档案的关系记录中添加。'}</p> : null}
        </section>
        <aside className="spirit-relation-detail" aria-live="polite">
          {selectedCharacter ? <>
            <div className="spirit-relation-detail-head"><h2>{selectedCharacter.name}</h2><StatusTag status={selectedCharacter.canonStatus} /></div>
            <p className="spirit-relation-meta">{[selectedCharacter.kind, selectedCharacter.role, selectedCharacter.lifeStatus, `重要度 ${selectedCharacter.importance}`].filter(Boolean).join(' · ')}</p>
            {[['性格', selectedCharacter.personality], ['动机', selectedCharacter.motivation], ['背景', selectedCharacter.background]].filter(([, value]) => value).map(([label, value]) => <div key={label}><h3>{label}</h3><p>{value}</p></div>)}
            <Button theme="solid" type="primary" onClick={() => onOpenCharacter(selectedCharacter.id)}>打开完整人物档案</Button>
            <h3>直接联系 · {related.length} 条</h3>
            <div className="spirit-relation-related">{related.map((relationship) => <button key={relationship.id} onClick={() => setSelection({ kind: 'relationship', id: relationship.id })}>{characterById.get(relationship.sourceId === selectedCharacter.id ? relationship.targetId : relationship.sourceId)?.name} · {relationLabel(relationship.relationType)}<small>{relationship.isCurrent ? '当前' : '历史'} · <StatusTag status={relationship.canonStatus} /></small></button>)}</div>
          </> : selectedRelationship ? <>
            <h2>{relationLabel(selectedRelationship.relationType)}</h2>
            <p>{characterById.get(selectedRelationship.sourceId)?.name} {selectedRelationship.direction === 'bidirectional' ? '↔' : '→'} {characterById.get(selectedRelationship.targetId)?.name}</p>
            <div><StatusTag status={selectedRelationship.canonStatus} /> <span>{selectedRelationship.isCurrent ? '当前关系' : '历史关系'}</span></div>
            {selectedRelationship.description ? <p>{selectedRelationship.description}</p> : null}
            <dl><dt>开始阶段</dt><dd>{selectedRelationship.startsAt || '未记录'}</dd><dt>结束阶段</dt><dd>{selectedRelationship.endsAt || '未记录'}</dd><dt>依据类型</dt><dd>{selectedRelationship.evidenceType || '未记录'}</dd><dt>依据记录</dt><dd>{selectedRelationship.evidenceId || '未记录'}</dd></dl>
            <Button onClick={() => selectCharacter(selectedRelationship.sourceId)}>查看起点人物</Button><Button onClick={() => selectCharacter(selectedRelationship.targetId)}>查看终点人物</Button>
          </> : <><span className="spirit-relation-eyebrow">从全局开始</span><h2>人与人之间，故事发生了。</h2><p>点一个名字查看人物，点一条线核对方向、阶段与依据。</p><p className="spirit-relation-note">这里仅展示当前小说的真实人物关系。势力成员和其他专用关系仍在各自模块维护，不自动推断阵营。</p></>}
          {selection ? <Button theme="borderless" onClick={() => { setSelection(null); setFocusCharacterId(undefined); }}>关闭详情，恢复全局</Button> : null}
        </aside>
      </div>
      <details className="spirit-relation-accessible"><summary>人物名录与关系列表（键盘操作 / 图谱备用）</summary><div className="spirit-relation-fallback-grid"><section><h3>全部人物</h3><div className="spirit-relation-search-results">{data.characters.map((character) => <Button key={character.id} size="small" onClick={() => selectCharacter(character.id)}>{character.name}</Button>)}</div></section><section><h3>当前筛选下的关系</h3><div className="spirit-relation-related">{relationships.map((relationship) => <button key={relationship.id} onClick={() => setSelection({ kind: 'relationship', id: relationship.id })}>{characterById.get(relationship.sourceId)?.name} {relationship.direction === 'bidirectional' ? '↔' : '→'} {characterById.get(relationship.targetId)?.name} · {relationLabel(relationship.relationType)}</button>)}</div></section></div></details>
    </>}
  </ModuleShell>;
}
