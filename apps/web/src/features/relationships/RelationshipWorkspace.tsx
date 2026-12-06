import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, Input, Popconfirm, RadioGroup, Select, Slider, Spin, Tag, Typography } from '@douyinfe/semi-ui';
import { StatusTag } from '../../shared/ui/StatusTag';
import { ModuleShell } from '../../shared/ui/workbench/ModuleShell';
import { characterRelationLabel as relationLabel } from '../entities/relationships';
import type { Character, Relationship } from '../entities/types';
import { buildEgoGraph, selectVisibleFocusRelationships, type EgoOptions } from './graphModel';
import { useRelationshipWorkspace } from './useRelationshipWorkspace';
import { RelationshipEditorForm } from './RelationshipEditorForm';
import { RelationshipLedger } from './RelationshipLedger';
import { relationshipStages } from './relationshipEditorModel';
import { InlinePaperEditor } from '../../shared/ui/workbench/InlinePaperEditor';
import { EditorDialog } from '../../shared/ui/workbench/EditorDialog';
import { RelationshipEvidenceButton } from './RelationshipEvidenceButton';
import './relationships.css';
import { characterRelationshipCategory } from '@ai-novel/shared-types';

const { Text } = Typography;
type Selection = { kind: 'character' | 'relationship'; id: string } | null;
const CharacterRelationCanvas = lazy(() => import('./CharacterRelationCanvas').then((module) => ({ default: module.CharacterRelationCanvas })));

function compareName(a: Character | undefined, b: Character | undefined) {
  return (a?.name ?? a?.id ?? '').localeCompare(b?.name ?? b?.id ?? '', 'zh-Hans-CN');
}

function defaultFocus(characters: Character[]) {
  return [...characters].sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0) || compareName(a, b))[0]?.id;
}

function otherCharacterId(relationship: Relationship, characterId: string) {
  return relationship.sourceId === characterId ? relationship.targetId : relationship.targetId === characterId ? relationship.sourceId : '';
}

export function RelationshipWorkspace({ projectId, onOpenCharacter, onOpenPreparation, onOpenFactions, onOpenChapter }: {
  projectId: string; onOpenCharacter: (characterId: string) => void; onOpenPreparation?: () => void;
  onOpenFactions?: () => void; onOpenChapter?: (chapterId: string, sceneId?: string) => void;
}) {
  const workspace = useRelationshipWorkspace(projectId);
  const { data, loading, error, editor, guard } = workspace;
  const [selection, setSelection] = useState<Selection>(null);
  const latestSelection = useRef(selection);
  latestSelection.current = selection;
  const [focusCharacterId, setFocusCharacterId] = useState<string>('');
  const [depth, setDepth] = useState<1 | 2>(1);
  const [confirmedOnly, setConfirmedOnly] = useState(false);
  const [minImportance, setMinImportance] = useState(0);
  const [selectedRelationTypes, setSelectedRelationTypes] = useState<string[]>([]);
  const [view, setView] = useState<'graph' | 'ledger'>('graph');
  const [query, setQuery] = useState('');
  const [currentFilter, setCurrentFilter] = useState('all');
  useEffect(() => { setSelection(null); setFocusCharacterId(''); }, [projectId]);

  const characterById = useMemo(() => new Map(data.characters.map((character) => [character.id, character])), [data.characters]);
  const relationOptions = useMemo(() => [...new Set(data.relationships.map((relationship) => characterRelationshipCategory(relationship.relationType)))]
    .sort((a, b) => relationLabel(a).localeCompare(relationLabel(b), 'zh-Hans-CN'))
    .map((value) => ({ value, label: relationLabel(value) })), [data.relationships]);

  useEffect(() => {
    setSelectedRelationTypes((current) => {
      const values = relationOptions.map((option) => option.value);
      const valueSet = new Set<string>(values);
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
    return new Set(data.relationships.filter((relationship) => selectedRelationTypes.includes(characterRelationshipCategory(relationship.relationType)))
      .map((relationship) => relationship.relationType));
  }, [data.relationships, relationOptions.length, selectedRelationTypes]);
  const egoOptions = useMemo<EgoOptions>(() => ({
    focusId: focusCharacterId,
    depth,
    minImportance,
    relationTypes: relationTypeSet,
    confirmedOnly,
  }), [confirmedOnly, depth, focusCharacterId, minImportance, relationTypeSet]);
  const visibleRelationships = useMemo(() => data.relationships.filter(item => {
    const text = [item.label, item.description, relationLabel(item.relationType),
      characterById.get(item.sourceId)?.name, characterById.get(item.targetId)?.name].join(' ');
    return (!query.trim() || text.includes(query.trim())) && (currentFilter === 'all' || item.isCurrent === (currentFilter === 'current'))
      && (!confirmedOnly || item.canonStatus === 'confirmed') && item.importance >= minImportance
      && (!relationTypeSet || relationTypeSet.has(item.relationType));
  }), [data.relationships, characterById, query, currentFilter, confirmedOnly, minImportance, relationTypeSet]);
  const egoGraph = useMemo(() => buildEgoGraph(data.characters, visibleRelationships, egoOptions), [data.characters, visibleRelationships, egoOptions]);
  const focusedCharacter = characterById.get(focusCharacterId);
  const selectedCharacter = selection?.kind === 'character' ? characterById.get(selection.id) : undefined;
  const selectedRelationship = selection?.kind === 'relationship' ? data.relationships.find((relationship) => relationship.id === selection.id) : undefined;
  const focusRelationships = useMemo(() => selectVisibleFocusRelationships(data.relationships, egoGraph, focusCharacterId), [data.relationships, egoGraph, focusCharacterId]);
  const groupedFocusRelationships = useMemo(() => {
    const groups = new Map<string, Relationship[]>();
    for (const relationship of focusRelationships) {
      const category = characterRelationshipCategory(relationship.relationType);
      const group = groups.get(category) ?? [];
      group.push(relationship);
      groups.set(category, group);
    }
    return [...groups.entries()].sort((a, b) => relationLabel(a[0]).localeCompare(relationLabel(b[0]), 'zh-Hans-CN'))
      .map(([type, items]) => [type, items.sort((a, b) => compareName(characterById.get(otherCharacterId(a, focusCharacterId)), characterById.get(otherCharacterId(b, focusCharacterId))))] as const);
  }, [characterById, focusCharacterId, focusRelationships]);
  function select(next: Selection) {
    if (next?.kind === 'character') { selectCharacter(next.id); return; }
    if (next?.kind === selection?.kind && next?.id === selection?.id) return;
    if (!guard.confirmDiscard('relationship')) return;
    workspace.closeEditor();
    setSelection(next);
  }
  function selectCharacter(id: string) {
    if (!guard.confirmDiscard('relationship')) return;
    workspace.closeEditor(); setSelection({ kind: 'character', id }); setFocusCharacterId(id);
  }
  const directRelationCount = focusRelationships.length;

  return <ModuleShell kicker="世界脉络" title="关系脉络" description="以一个人物为圆心，先看一度牵连，再展开二度暗线。">
    <div className="spirit-relation-toolbar">
      <div className="spirit-relation-view-tools">
        <RadioGroup aria-label="关系视图" type="button" value={view} onChange={event => setView(event.target.value)}
          options={[{ value: 'graph', label: '人物图谱' }, { value: 'ledger', label: '关系台账' }]} />
        <Button disabled={workspace.actionBusy || workspace.saving || loading} onClick={() => workspace.openEditor()}>新增人物关系</Button>
        {onOpenFactions ? <Button onClick={onOpenFactions}>查看势力关系</Button> : null}
        {onOpenPreparation ? <Button onClick={onOpenPreparation}>去推演台审阅建议</Button> : null}
      </div>
      <label>聚焦人物<Select filter value={focusCharacterId} onChange={(value) => selectCharacter(String(value))} optionList={data.characters.map((character) => ({ value: character.id, label: character.name }))} /></label>
      <label>层级<RadioGroup type="button" value={depth} onChange={(event) => setDepth(event.target.value as 1 | 2)} options={[{ value: 1, label: '一度' }, { value: 2, label: '二度' }]} /></label>
      <label className="spirit-relation-checkbox"><Checkbox checked={confirmedOnly} onChange={(event) => setConfirmedOnly(Boolean(event.target.checked))}>只看已确认</Checkbox></label>
      <label>重要度门槛 <strong>{minImportance}</strong><Slider min={0} max={8} step={1} value={minImportance} onChange={(value) => setMinImportance(Number(value))} /></label>
      {relationOptions.length ? <div className="spirit-relation-type-filter"><span>关系类型</span><Checkbox.Group value={selectedRelationTypes} onChange={(value) => setSelectedRelationTypes(value as string[])} options={relationOptions} /></div> : null}
      <Input aria-label="检索关系" placeholder="人物、关系标签或说明" value={query} onChange={setQuery} showClear />
      <Select aria-label="当前与历史关系" value={currentFilter} onChange={value => setCurrentFilter(String(value))}
        optionList={[{ value: 'all', label: '当前与历史' }, { value: 'current', label: '当前有效' }, { value: 'history', label: '历史关系' }]} />
    </div>
    {loading ? <div className="spirit-relation-loading"><Spin /><p>书灵正在整理全书人物与关系……</p></div> : error ? <div role="alert" className="spirit-relation-empty"><h3>关系资料未能完整加载</h3><p>{error}</p><Button onClick={workspace.reload}>重试</Button></div> : !data.characters.length ? <div className="spirit-relation-empty"><h3>这一卷还没有人物</h3><p>先在人物档案中留下一个名字，再记录人与人之间的联系。</p></div> : <>
      <div className="spirit-relation-layout">
        <section className="spirit-relation-board" aria-label={view === 'graph' ? '聚焦人物关系图' : '全书人物关系台账'}>
          {view === 'ledger' ? <RelationshipLedger relationships={visibleRelationships} characterById={characterById}
            onSelect={id => select({ kind: 'relationship', id })} /> : <>
          <div className="spirit-relation-board-head"><span>{data.characters.length} 位人物 · 当前显示 {egoGraph.nodes.length} 位 / {egoGraph.edgeIds.length} 条关系</span><small>拖动画布平移 · 滚轮缩放 · 点击姓名切换焦点</small></div>
          <Suspense fallback={<div className="spirit-relation-loading" role="status"><Spin /><p>正在打开关系图……</p></div>}>
            <CharacterRelationCanvas characters={data.characters} relationships={data.relationships} selected={selection} onSelect={select} onFocusChange={() => undefined} onOpenCharacter={onOpenCharacter} graph={egoGraph} focusId={focusCharacterId} />
          </Suspense>
          <div className="spirit-relation-legend"><span>实线：已确认</span><span>虚线：草稿</span><span>线越粗关系越强</span></div>
          {egoGraph.hiddenRing2 > 0 ? <p className="spirit-relation-note">另有 {egoGraph.hiddenRing2} 位二度人物未显示，可提高重要度门槛或切换焦点。</p> : null}
          {!egoGraph.edgeIds.length ? <p className="spirit-relation-note">当前聚焦与筛选条件下没有可显示关系。可降低重要度门槛或切换焦点。</p> : null}
          </>}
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
              return <button key={relationship.id} type="button" className={relationship.canonStatus === 'confirmed' ? '' : 'is-draft'} onClick={() => otherId && selectCharacter(otherId)}>{other?.name ?? otherId}<small>{relationship.label || relationLabel(relationship.relationType)} · {relationship.isCurrent ? '当前' : '历史'} · {relationship.importance}</small></button>;
            })}</div></section>) : <Text type="tertiary">这个焦点人物还没有直接关系。</Text>}</div>
          </> : null}
          {selectedCharacter && selectedCharacter.id !== focusCharacterId ? <div className="spirit-relation-selection-card"><h3>已选人物</h3><p>{selectedCharacter.name}</p><Button onClick={() => selectCharacter(selectedCharacter.id)}>设为焦点</Button></div> : null}
          {selectedRelationship ? <section className="spirit-relation-selection-card" aria-label="关系详情">
            <h3>{selectedRelationship.label || relationLabel(selectedRelationship.relationType)}</h3>
            <p>{characterById.get(selectedRelationship.sourceId)?.name} {selectedRelationship.direction === 'bidirectional' ? '↔' : '→'} {characterById.get(selectedRelationship.targetId)?.name}</p>
            <div><StatusTag status={selectedRelationship.canonStatus} /> <span>{selectedRelationship.isCurrent ? '当前关系' : '历史关系'}</span></div>
            <p>强度 {selectedRelationship.strength ?? '未填'} · 重要度 {selectedRelationship.importance}</p>
            <p>{selectedRelationship.startsAt || '起始未标'}{selectedRelationship.endsAt ? ` — ${selectedRelationship.endsAt}` : ''}</p>
            {selectedRelationship.description ? <p>{selectedRelationship.description}</p> : null}
            <div className="spirit-relation-stage-list"><h3>关系阶段记录</h3>
              {relationshipStages(data.relationships, selectedRelationship).map(item => <button type="button" key={item.id}
                aria-pressed={item.id === selectedRelationship.id} onClick={() => select({ kind: 'relationship', id: item.id })}>
                {item.isCurrent ? '当前' : '历史'} · {item.label || relationLabel(item.relationType)} · {item.startsAt || '起始未标'}
              </button>)}
              <Button size="small" disabled={workspace.saving || workspace.actionBusy} onClick={() => workspace.openEditor(selectedRelationship, true)}>新增阶段记录</Button>
            </div>
            {editor?.mode === 'edit' ? <InlinePaperEditor key={editor.key} title="原地编辑关系" dirty={guard.isDirty('relationship')}
              saving={workspace.saving || workspace.actionBusy} error={workspace.saveError} onSave={workspace.save} onClose={workspace.closeEditor}>
              <RelationshipEditorForm initial={editor.initial} create={false} characters={data.characters}
                disabled={workspace.actionBusy} setFormApi={workspace.setFormApi} onDirty={workspace.markDirty} />
            </InlinePaperEditor> : <Button disabled={workspace.actionBusy} onClick={() => workspace.openEditor(selectedRelationship)}>原地编辑</Button>}
            {workspace.saveError && !editor ? <p role="alert">{workspace.saveError.message}</p> : null}
            <div className="spirit-relation-detail-actions">
              <Button size="small" disabled={workspace.saving || workspace.actionBusy || selectedRelationship.canonStatus === 'confirmed'}
                onClick={() => void workspace.lifecycle(selectedRelationship, 'confirm')}>确认为正史</Button>
              <Button size="small" disabled={workspace.saving || workspace.actionBusy || selectedRelationship.canonStatus === 'archived'}
                onClick={() => void workspace.lifecycle(selectedRelationship, 'archive')}>归档</Button>
              <Popconfirm title="删除这条关系？" onConfirm={async () => {
                if (await workspace.lifecycle(selectedRelationship, 'delete')
                  && latestSelection.current?.kind === 'relationship' && latestSelection.current.id === selectedRelationship.id) select(null);
              }}><Button size="small" type="danger" disabled={workspace.saving || workspace.actionBusy}>删除关系</Button></Popconfirm>
            </div>
            {selectedRelationship.evidenceType && selectedRelationship.evidenceId ? <div>
              <p>来源证据 · {selectedRelationship.evidenceType}</p>
              {onOpenChapter && ['chapter', 'scene'].includes(selectedRelationship.evidenceType)
                ? <RelationshipEvidenceButton key={`${selectedRelationship.id}:${selectedRelationship.evidenceType}:${selectedRelationship.evidenceId}`}
                  projectId={projectId} type={selectedRelationship.evidenceType} id={selectedRelationship.evidenceId} onOpen={onOpenChapter} />
                : <Text size="small">证据编号：{selectedRelationship.evidenceId}</Text>}
            </div> : null}
          </section> : null}
          {selection ? <Button theme="borderless" onClick={() => select(null)}>关闭详情</Button> : null}
        </aside>
      </div>
      <details className="spirit-relation-accessible"><summary>全部人物与关系（键盘操作 / 图谱备用）</summary><div className="spirit-relation-fallback-grid"><section><h3>全部人物</h3><div className="spirit-relation-search-results">{data.characters.map((character) => <Button key={character.id} size="small" onClick={() => selectCharacter(character.id)}>{character.name}</Button>)}</div></section><section><h3>全部关系</h3><div className="spirit-relation-related">{data.relationships.map((relationship) => <button key={relationship.id} onClick={() => select({ kind: 'relationship', id: relationship.id })}>{characterById.get(relationship.sourceId)?.name} {relationship.direction === 'bidirectional' ? '↔' : '→'} {characterById.get(relationship.targetId)?.name} · {relationLabel(relationship.relationType)} <Tag size="small">{relationship.canonStatus}</Tag></button>)}</div></section></div></details>
    </>}
    {editor?.mode === 'create' ? <EditorDialog title={editor.item ? '新增关系阶段' : '新增人物关系'} visible size="standard"
      onCancel={() => guard.guard('relationship', workspace.closeEditor)} footer={<div className="spirit-relation-detail-actions">
        <Button disabled={workspace.saving} onClick={() => guard.guard('relationship', workspace.closeEditor)}>取消</Button>
        <Button theme="solid" type="primary" loading={workspace.saving} disabled={workspace.saving} onClick={workspace.save}>保存关系</Button>
      </div>}>
      {editor.item ? <p>新阶段先保存为历史草稿。旧阶段的结束时间与当前有效状态需分别维护。</p> : null}
      {workspace.saveError ? <p role="alert">{workspace.saveError.message}</p> : null}
      <RelationshipEditorForm key={editor.key} initial={editor.initial} create characters={data.characters} disabled={workspace.saving}
        setFormApi={workspace.setFormApi} onDirty={workspace.markDirty} />
    </EditorDialog> : null}
  </ModuleShell>;
}
