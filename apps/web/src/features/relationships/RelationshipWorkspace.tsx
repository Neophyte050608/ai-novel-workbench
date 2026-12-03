import { useEffect, useMemo, useState } from 'react';
import { Button, Checkbox, RadioGroup, Select, Slider, Spin, Tag, Typography } from '@douyinfe/semi-ui';
import { StatusTag } from '../../shared/ui/StatusTag';
import { ModuleShell } from '../../shared/ui/workbench/ModuleShell';
import { relationshipTypeOptionsFor } from '../entities/relationships';
import type { Character, Relationship } from '../entities/types';
import { CharacterRelationCanvas } from './CharacterRelationCanvas';
import { buildEgoGraph, selectVisibleFocusRelationships, type EgoOptions } from './graphModel';
import { loadCharacterRelationshipData } from './relationshipData';
import './relationships.css';

const { Text } = Typography;
type Selection = { kind: 'character' | 'relationship'; id: string } | null;
const relationLabels = new Map(relationshipTypeOptionsFor('character').map((option) => [option.value, option.label]));
function relationLabel(value: string) { return relationLabels.get(value) ?? value; }

function compareName(a: Character | undefined, b: Character | undefined) {
  return (a?.name ?? a?.id ?? '').localeCompare(b?.name ?? b?.id ?? '', 'zh-Hans-CN');
}

function defaultFocus(characters: Character[]) {
  return [...characters].sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0) || compareName(a, b))[0]?.id;
}

function otherCharacterId(relationship: Relationship, characterId: string) {
  return relationship.sourceId === characterId ? relationship.targetId : relationship.targetId === characterId ? relationship.sourceId : '';
}

export function RelationshipWorkspace({ projectId, onOpenCharacter }: { projectId: string; onOpenCharacter: (characterId: string) => void }) {
  const [data, setData] = useState<{ characters: Character[]; relationships: Relationship[] }>({ characters: [], relationships: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [selection, setSelection] = useState<Selection>(null);
  const [focusCharacterId, setFocusCharacterId] = useState<string>('');
  const [depth, setDepth] = useState<1 | 2>(2);
  const [confirmedOnly, setConfirmedOnly] = useState(false);
  const [minImportance, setMinImportance] = useState(0);
  const [selectedRelationTypes, setSelectedRelationTypes] = useState<string[]>([]);
  const [themeKey, setThemeKey] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(''); setData({ characters: [], relationships: [] }); setSelection(null); setFocusCharacterId('');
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

  const characterById = useMemo(() => new Map(data.characters.map((character) => [character.id, character])), [data.characters]);
  const relationOptions = useMemo(() => [...new Set(data.relationships.map((relationship) => relationship.relationType))]
    .sort((a, b) => relationLabel(a).localeCompare(relationLabel(b), 'zh-Hans-CN'))
    .map((value) => ({ value, label: relationLabel(value) })), [data.relationships]);

  useEffect(() => {
    setSelectedRelationTypes((current) => {
      const values = relationOptions.map((option) => option.value);
      const valueSet = new Set(values);
      const kept = current.filter((value) => valueSet.has(value));
      return kept.length ? kept : values;
    });
  }, [relationOptions]);

  useEffect(() => {
    if (!data.characters.length) return;
    if (!focusCharacterId || !characterById.has(focusCharacterId)) setFocusCharacterId(defaultFocus(data.characters) ?? '');
  }, [characterById, data.characters, focusCharacterId]);

  const relationTypeSet = useMemo(() => {
    if (!relationOptions.length || selectedRelationTypes.length === relationOptions.length) return null;
    return new Set(selectedRelationTypes);
  }, [relationOptions.length, selectedRelationTypes]);
  const egoOptions = useMemo<EgoOptions>(() => ({
    focusId: focusCharacterId,
    depth,
    minImportance,
    relationTypes: relationTypeSet,
    confirmedOnly,
  }), [confirmedOnly, depth, focusCharacterId, minImportance, relationTypeSet]);
  const egoGraph = useMemo(() => buildEgoGraph(data.characters, data.relationships, egoOptions), [data.characters, data.relationships, egoOptions]);
  const focusedCharacter = characterById.get(focusCharacterId);
  const selectedCharacter = selection?.kind === 'character' ? characterById.get(selection.id) : undefined;
  const selectedRelationship = selection?.kind === 'relationship' ? data.relationships.find((relationship) => relationship.id === selection.id) : undefined;
  const focusRelationships = useMemo(() => selectVisibleFocusRelationships(data.relationships, egoGraph, focusCharacterId), [data.relationships, egoGraph, focusCharacterId]);
  const groupedFocusRelationships = useMemo(() => {
    const groups = new Map<string, Relationship[]>();
    for (const relationship of focusRelationships) {
      const group = groups.get(relationship.relationType) ?? [];
      group.push(relationship);
      groups.set(relationship.relationType, group);
    }
    return [...groups.entries()].sort((a, b) => relationLabel(a[0]).localeCompare(relationLabel(b[0]), 'zh-Hans-CN'))
      .map(([type, items]) => [type, items.sort((a, b) => compareName(characterById.get(otherCharacterId(a, focusCharacterId)), characterById.get(otherCharacterId(b, focusCharacterId))))] as const);
  }, [characterById, focusCharacterId, focusRelationships]);
  const selectCharacter = (id: string) => { setSelection({ kind: 'character', id }); setFocusCharacterId(id); };
  const directRelationCount = focusRelationships.length;

  return <ModuleShell kicker="世界脉络" title="关系脉络" description="以一个人物为圆心，先看一度牵连，再展开二度暗线。">
    <div className="spirit-relation-toolbar">
      <label>聚焦人物<Select filter value={focusCharacterId} onChange={(value) => selectCharacter(String(value))} optionList={data.characters.map((character) => ({ value: character.id, label: character.name }))} /></label>
      <label>层级<RadioGroup type="button" value={depth} onChange={(event) => setDepth(event.target.value as 1 | 2)} options={[{ value: 1, label: '一度' }, { value: 2, label: '二度' }]} /></label>
      <label className="spirit-relation-checkbox"><Checkbox checked={confirmedOnly} onChange={(event) => setConfirmedOnly(Boolean(event.target.checked))}>只看已确认</Checkbox></label>
      <label>重要度门槛 <strong>{minImportance}</strong><Slider min={0} max={8} step={1} value={minImportance} onChange={(value) => setMinImportance(Number(value))} /></label>
      {relationOptions.length ? <div className="spirit-relation-type-filter"><span>关系类型</span><Checkbox.Group value={selectedRelationTypes} onChange={(value) => setSelectedRelationTypes(value as string[])} options={relationOptions} /></div> : null}
    </div>
    {loading ? <div className="spirit-relation-loading"><Spin /><p>书灵正在整理全书人物与关系……</p></div> : error ? <div role="alert" className="spirit-relation-empty"><h3>关系资料未能完整加载</h3><p>{error}</p><Button onClick={() => setRevision((value) => value + 1)}>重试</Button></div> : !data.characters.length ? <div className="spirit-relation-empty"><h3>这一卷还没有人物</h3><p>先在人物档案中留下一个名字，再记录人与人之间的联系。</p></div> : <>
      <div className="spirit-relation-layout">
        <section className="spirit-relation-board" aria-label="聚焦人物关系图">
          <div className="spirit-relation-board-head"><span>{data.characters.length} 位人物 · 当前显示 {egoGraph.nodes.length} 位 / {egoGraph.edgeIds.length} 条关系</span><small>拖动画布平移 · 滚轮缩放 · 点击姓名切换焦点</small></div>
          <CharacterRelationCanvas characters={data.characters} relationships={data.relationships} selected={selection} onSelect={setSelection} onFocusChange={setFocusCharacterId} egoOptions={egoOptions} themeKey={themeKey} />
          <div className="spirit-relation-legend"><span>实线：已确认</span><span>虚线：草稿</span><span>线越粗关系越强</span></div>
          {egoGraph.hiddenRing2 > 0 ? <p className="spirit-relation-note">另有 {egoGraph.hiddenRing2} 位二度人物未显示，可提高重要度门槛或切换焦点。</p> : null}
          {!egoGraph.edgeIds.length ? <p className="spirit-relation-note">当前聚焦与筛选条件下没有可显示关系。可降低重要度门槛或切换焦点。</p> : null}
        </section>
        <aside className="spirit-relation-detail spirit-relation-focus-panel" aria-live="polite">
          {focusedCharacter ? <>
            <div className="spirit-relation-focus-card">
              <span className="spirit-relation-avatar" aria-hidden="true">{focusedCharacter.name.slice(0, 1)}</span>
              <div><h2>{focusedCharacter.name}</h2><p>{[focusedCharacter.kind, focusedCharacter.role, focusedCharacter.lifeStatus].filter(Boolean).join(' · ') || '未记录定位'}</p><small>{directRelationCount} 条直接关系</small></div>
            </div>
            <Button theme="solid" type="primary" onClick={() => onOpenCharacter(focusedCharacter.id)}>打开完整人物档案</Button>
            <div className="spirit-relation-focus-groups">{groupedFocusRelationships.length ? groupedFocusRelationships.map(([type, items]) => <section key={type}><h3>{relationLabel(type)}</h3><div>{items.map((relationship) => {
              const otherId = otherCharacterId(relationship, focusCharacterId);
              const other = characterById.get(otherId);
              return <button key={relationship.id} type="button" className={relationship.canonStatus === 'confirmed' ? '' : 'is-draft'} onClick={() => otherId && selectCharacter(otherId)}>{other?.name ?? otherId}<small>{relationship.isCurrent ? '当前' : '历史'} · {relationship.importance}</small></button>;
            })}</div></section>) : <Text type="tertiary">这个焦点人物还没有直接关系。</Text>}</div>
          </> : null}
          {selectedCharacter && selectedCharacter.id !== focusCharacterId ? <div className="spirit-relation-selection-card"><h3>已选人物</h3><p>{selectedCharacter.name}</p><Button onClick={() => selectCharacter(selectedCharacter.id)}>设为焦点</Button></div> : null}
          {selectedRelationship ? <div className="spirit-relation-selection-card"><h3>{relationLabel(selectedRelationship.relationType)}</h3><p>{characterById.get(selectedRelationship.sourceId)?.name} {selectedRelationship.direction === 'bidirectional' ? '↔' : '→'} {characterById.get(selectedRelationship.targetId)?.name}</p><div><StatusTag status={selectedRelationship.canonStatus} /> <span>{selectedRelationship.isCurrent ? '当前关系' : '历史关系'}</span></div>{selectedRelationship.description ? <p>{selectedRelationship.description}</p> : null}</div> : null}
          {selection ? <Button theme="borderless" onClick={() => setSelection(null)}>关闭详情</Button> : null}
        </aside>
      </div>
      <details className="spirit-relation-accessible"><summary>全部人物与关系（键盘操作 / 图谱备用）</summary><div className="spirit-relation-fallback-grid"><section><h3>全部人物</h3><div className="spirit-relation-search-results">{data.characters.map((character) => <Button key={character.id} size="small" onClick={() => selectCharacter(character.id)}>{character.name}</Button>)}</div></section><section><h3>全部关系</h3><div className="spirit-relation-related">{data.relationships.map((relationship) => <button key={relationship.id} onClick={() => setSelection({ kind: 'relationship', id: relationship.id })}>{characterById.get(relationship.sourceId)?.name} {relationship.direction === 'bidirectional' ? '↔' : '→'} {characterById.get(relationship.targetId)?.name} · {relationLabel(relationship.relationType)} <Tag size="small">{relationship.canonStatus}</Tag></button>)}</div></section></div></details>
    </>}
  </ModuleShell>;
}
