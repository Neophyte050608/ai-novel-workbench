import { useEffect, useMemo, useState } from 'react';
import './entityPaper.css';
import { Button, Form, Input, Notification, Popconfirm, Select, Skeleton, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconEdit, IconPlus, IconSearch } from '@douyinfe/semi-icons';
import { missingStoryFields, storyEntityRegistry, type StoryEntityKind } from '@ai-novel/shared-types';
import { confirmUnsavedNavigation } from '../../shared/hooks/unsavedChangesRegistry';
import { publishBookSpiritContext, subscribeBookSpiritCommand } from '../../shared/book-spirit/bookSpiritBus';
import { spiritDropAttributes } from '../../shared/book-spirit/bookSpiritDrop';
import { t } from '../../shared/i18n';
import { statusLabel } from '../../shared/i18n/status';
import { BookSpiritInlineEmpty, SheenCard, SpiritSealTag, EmptyFieldsFold, ImportanceTicks, ReadingField } from '../../shared/ui/book-spirit';
import { ModuleShell } from '../../shared/ui/workbench/ModuleShell';
import { splitSubResourceConfigs, subResourceConfigs } from './config';
import { EntityRelationsPanel } from './EntityRelationsPanel';
import { deleteEntityRecord, loadEntityProfileRecord, loadEntityRecords, saveEntityRecord, saveEntityFields } from './entityRecordEffects';
import { GroupedDetails, GroupedForm, ReadonlyRelationSummary } from './GroupedFields';
import { buildEntityTree, compactText, entityCanonStatus, getAncestorPath, isEmptyDisplayValue, isEmptyFilter, overviewDetailGroups, relationSummaryGroups, formatDate, uniqueStatusFilterOptions, type DetailField, type EntityRecord, type ModuleConfig, type RosterSort } from './model';
import { CharacterRoster, GenericEntityRoster } from './CharacterRoster';
import { EntityCanonMark } from './EntityCanonMark';
import { EntityTree } from './EntityTree';
import { LocationDossier, LocationFilters } from './LocationDossier';
import { locationDetailMeta, locationGlyph, rootLocationOption } from './locationFields';
import { moduleEntityType } from './relationships';
import { SubResourceSections } from './SubResourceSection';
import { useEntityModule, type EntityModuleDependencies } from './useEntityModule';
import { StoryFieldStatusDetails } from './StoryFieldStatusDetails';
import { characterRoleOptions } from '@ai-novel/shared-types';
import { EditorDialog } from '../../shared/ui/workbench/EditorDialog';
import { CharacterFieldEditor } from './CharacterFieldEditor';
import { CharacterCompletionPanel } from './CharacterCompletionPanel';
import { LocationFieldEditor } from './LocationFieldEditor';
import { FactionFieldEditor } from './FactionFieldEditor';
import { factionFormGroups } from './factionFields';
import { FactionDossier } from './FactionDossier';
import { StoryEntityCompletionPanel } from './StoryEntityCompletionPanel';

const { Title, Text } = Typography;
const entityDependencies = {
  loadRecords: loadEntityRecords,
  loadProfile: loadEntityProfileRecord,
  saveRecord: saveEntityRecord,
  saveField: saveEntityFields,
  deleteRecord: deleteEntityRecord,
  notify: ({ type, title, content }) => Notification[type]({ title, content }),
} satisfies EntityModuleDependencies;

export function EntityModule({ projectId, config, onOpenRelationships, onRecordsChanged, onAiCompose, onOpenPreparation }: { projectId: string; config: ModuleConfig; onOpenRelationships?: () => void; onRecordsChanged?: () => void | Promise<void>; onAiCompose?: () => void; onOpenPreparation?: (kind: StoryEntityKind) => void }) {
  const isCharacter = config.kind === 'characters';
  const isLocation = config.kind === 'locations';
  const isFaction = config.kind === 'factions';
  const completionKind = ({ characters: 'characters', locations: 'locations', factions: 'factions', species: 'species',
    rules: 'world_rules', abilities: 'abilities', storyItems: 'story_items', worldItems: undefined } as const)[config.kind];
  const newCompletionKind = completionKind && !isCharacter && !isLocation ? completionKind : undefined;
  const usesEntityTree = isLocation || config.kind === 'factions';
  const [rosterSort, setRosterSort] = useState<RosterSort>('importance');
  const [rosterView, setRosterView] = useState<'list' | 'grid'>('list');
  const [completionTrigger, setCompletionTrigger] = useState(0);
  const [pendingCompleteTargetId, setPendingCompleteTargetId] = useState<string>();
  const state = useEntityModule({ projectId, kind: config.kind, ...entityDependencies, onRecordsChanged });
  const {
    list: { records, loading, loadError, visibleRecords, query, filter },
    selection: { selected, detailTab },
    editor: { editing, saving, setFormApi, markDirty },
    actions: { setQuery, setFilter, setDetailTab, selectRecord: handleSelectRecord, openCreate: handleAdd, openEdit, cancelEdit: handleCancelEdit, save: handleSave, remove: handleDelete, retry },
  } = state;

  const canAiComplete = useMemo(() => {
    if (!selected || (!isCharacter && !isLocation)) return false;
    if (selected.fields.canonStatus === 'archived') return false;
    const missing = missingStoryFields(selected.fields, storyEntityRegistry[isCharacter ? 'characters' : 'locations'].fields);
    return missing.length > 0;
  }, [isCharacter, isLocation, selected]);

  const entitySection = isCharacter
    ? 'characters'
    : isLocation
      ? 'locations'
      : isFaction
        ? 'factions'
        : config.kind === 'species' || config.kind === 'rules' || config.kind === 'worldItems'
          ? config.kind
          : 'assets';
  const aiCompletionKind = isCharacter ? 'characters' : isLocation ? 'locations' : undefined;

  useEffect(() => {
    publishBookSpiritContext(projectId, {
      section: entitySection,
      entityId: selected?.id,
      entityName: selected?.name,
      canAiComplete,
    });
  }, [canAiComplete, entitySection, projectId, selected]);

  useEffect(() => {
    if (!aiCompletionKind) return;
    return subscribeBookSpiritCommand(projectId, aiCompletionKind, (command) => {
      if (command.action !== 'entity-complete' || command.section !== aiCompletionKind) return;
      setDetailTab('overview');
      if (command.targetId && command.targetId !== selected?.id) {
        setPendingCompleteTargetId(command.targetId);
        if (records.some((record) => record.id === command.targetId)) {
          handleSelectRecord(command.targetId);
        }
        return;
      }
      setCompletionTrigger((value) => value + 1);
    });
  }, [aiCompletionKind, handleSelectRecord, projectId, records, selected?.id, setDetailTab]);

  useEffect(() => {
    if (!pendingCompleteTargetId) return;
    if (selected?.id === pendingCompleteTargetId) {
      setPendingCompleteTargetId(undefined);
      setCompletionTrigger((value) => value + 1);
      return;
    }
    if (records.some((record) => record.id === pendingCompleteTargetId)) {
      handleSelectRecord(pendingCompleteTargetId);
    }
  }, [handleSelectRecord, pendingCompleteTargetId, records, selected?.id]);
  const characterCreating = isCharacter && editing && state.editor.creating;
  const characterInline = isCharacter && editing && !characterCreating;
  const locationCreating = isLocation && editing && state.editor.creating;
  const locationInline = isLocation && editing && !locationCreating;
  const factionCreating = isFaction && editing && state.editor.creating;
  const factionInline = isFaction && editing && !factionCreating;
  const paperInline = characterInline || locationInline || factionInline;

  const activeTab = !isCharacter && (detailTab === 'identities' || (!isLocation && detailTab === 'states')) ? 'overview' : detailTab;
  const hierarchy = useMemo(() => usesEntityTree ? buildEntityTree(records) : [], [records, usesEntityTree]);
  const selectedPath = useMemo(() => usesEntityTree && selected ? getAncestorPath(records, selected.id) : [], [records, selected, usesEntityTree]);
  const selectedNode = selectedPath.reduce<ReturnType<typeof buildEntityTree>[number] | undefined>((parent, record) => (
    (parent?.children ?? hierarchy).find((node) => node.record.id === record.id)
  ), undefined);

  function clearFilter() {
    setFilter({});
    setQuery('');
  }

  const typeOptions = [...new Set(records.map((recordItem) => recordItem.type).filter(Boolean))] as string[];
  const statusOptions = uniqueStatusFilterOptions(records.map((recordItem) => recordItem.fields.lifeStatus ?? recordItem.fields.status ?? recordItem.status));
  const hasActiveSearch = Boolean(query.trim()) || !isEmptyFilter(filter);
  const emptyTitle = hasActiveSearch ? t('modules.emptyAfterFilter') : t('modules.emptyModuleTitle');
  const emptyDescription = hasActiveSearch ? t('modules.emptyFilterDescription') : t('modules.emptyModuleDescription');
  const overviewGroups = overviewDetailGroups(config.groups);
  const formGroups = isFaction ? factionFormGroups(records, selected)
    : isLocation && editing ? locationFormGroups(overviewGroups, hierarchy, selected) : overviewGroups;
  const selectedRelationSummaryGroups = selected ? relationSummaryGroups(config.groups, selected.fields) : [];
  const { overview: overviewSubResources, relations: relationSubResources } = splitSubResourceConfigs(subResourceConfigs[config.kind] ?? []);
  async function completionApplied() {
    await retry();
    state.actions.profileChanged();
    await onRecordsChanged?.();
  }
  const listEmpty = <EntityEmptyState title={emptyTitle} description={emptyDescription} hasActiveSearch={hasActiveSearch} onClear={clearFilter} onCreate={handleAdd} addLabel={config.addLabel} />;
  const detailEmpty = <EntityEmptyState title={t('common.detailPlaceholder')} description={t('modules.noSelectionDescription')} />;
  const errorEmpty = loadError ? <div role="alert"><Text type="danger">{t('modules.loadErrorTitle', { module: config.title })}：{loadError}</Text><Button onClick={() => { void retry(); }}>重试</Button></div> : undefined;
  const moduleNote = isLocation ? <>可通过档案顶部的路径或下辖地点跳转；搜索结果会保留地点的上级。</> : isCharacter ? <>人物按重要度分为核心、要角、配角和路人。可搜索名字、定位或设定，点击人物查看完整档案。</> : isFaction ? <>基础设定可原地修改，组织树和路径保留可见。阶段状态独立维护，成员、关系与规则在对应记录中编辑。</> : <>从左侧选择条目查看档案；可搜索、筛选，或新增记录。</>;
  const relations = selected ? <>
    <section className="spirit-relationship-map-shell paper-list paper-list--sections">
      {!isLocation ? <div className="spirit-relationship-map-shell__head paper-toolbar--center paper-meta-row paper-list--records"><SpiritSealTag tone="gold">关系记录</SpiritSealTag><Text type="tertiary" size="small">{isCharacter ? '维护与当前档案相关的关系；全书人物连线请前往关系脉络。' : '维护这份档案关联的关系；专用成员、规则等记录保留在下方。'}</Text></div> : null}
      <EntityRelationsPanel key={JSON.stringify([projectId, config.kind, selected.id])} projectId={projectId} entityType={moduleEntityType[config.kind]} entityId={selected.id} entityName={selected.name} />
    </section>
    {!isLocation ? <><ReadonlyRelationSummary groups={selectedRelationSummaryGroups} values={selected.fields} /><SubResourceSections projectId={projectId} parentId={selected.id} configs={relationSubResources} onChanged={isFaction ? state.actions.profileChanged : undefined} /></> : null}
  </> : null;
  return <div className={isCharacter ? "spirit-character-directory spirit-entity-directory" : "spirit-world-directory spirit-entity-directory"} data-entity-kind={config.kind}><ModuleShell kicker="世界脉络" title={isCharacter ? "人物名录" : isFaction ? "势力关系" : config.title} description={config.description} action={<Space wrap>{isCharacter && onOpenRelationships ? <Button onClick={onOpenRelationships}>全书关系脉络</Button> : null}{(isCharacter || isLocation) && (canAiComplete || onAiCompose) && <Button className="spirit-ai-button" disabled={Boolean(editing)} onClick={canAiComplete ? () => { setDetailTab('overview'); setCompletionTrigger((value) => value + 1); } : onAiCompose}>请书灵{canAiComplete ? '补全当前' : '构思'}{isCharacter ? '人物' : '地点'}</Button>}{newCompletionKind && onOpenPreparation && <Button size="small" theme="borderless" onClick={() => { if (confirmUnsavedNavigation()) onOpenPreparation(newCompletionKind); }}>去书灵推演台 →</Button>}<Button theme="solid" type="primary" icon={isLocation ? undefined : <IconPlus />} onClick={handleAdd}>{config.addLabel}</Button></Space>} note={moduleNote}>
    {!isLocation ? <SheenCard className="spirit-entity-filter paper-card paper-card--flat">
      <Space wrap spacing={8} style={{ width: '100%', rowGap: 8 }}>
        <Input aria-label={`搜索${config.title}`} prefix={<IconSearch />} placeholder={t('modules.searchPlaceholder')} value={query} onChange={setQuery} style={{ width: 260 }} />
        <Select aria-label={t('modules.typeFilter')} placeholder={t('modules.typeFilter')} value={filter.type} onChange={(value) => setFilter((current) => ({ ...current, type: value as string }))} showClear style={{ width: 160 }}>{typeOptions.map((option) => <Select.Option key={option} value={option}>{option}</Select.Option>)}</Select>
        <Select aria-label={isCharacter ? "生命状态" : t('modules.statusFilter')} placeholder={isCharacter ? "生命状态" : t('modules.statusFilter')} value={filter.status} onChange={(value) => setFilter((current) => ({ ...current, status: value as string }))} showClear style={{ width: 140 }}>{statusOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Select>
        <Select aria-label={t('modules.importanceFilter')} placeholder={t('modules.importanceFilter')} value={filter.importance} onChange={(value) => setFilter((current) => ({ ...current, importance: value as string }))} showClear style={{ width: 140 }}><Select.Option value="high">7+</Select.Option><Select.Option value="normal">0-6</Select.Option></Select>
        {isCharacter ? <Select aria-label="正史状态" placeholder="正史状态" value={filter.canonStatus} onChange={value => setFilter(current => ({ ...current, canonStatus: value as string }))} showClear style={{ width: 140 }}>{uniqueStatusFilterOptions(records.map(record => record.fields.canonStatus)).map(option => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Select> : null}
        {filter.canonStatus ? <Tag closable onClose={() => setFilter(current => ({ ...current, canonStatus: undefined }))}>正史: {statusLabel(filter.canonStatus, filter.canonStatus)}</Tag> : null}
        {filter.type ? <Tag closable onClose={() => setFilter((current) => ({ ...current, type: undefined }))}>{t('modules.typeFilter')}: {filter.type}</Tag> : null}
        {filter.status ? <Tag closable onClose={() => setFilter((current) => ({ ...current, status: undefined }))}>{t('modules.statusFilter')}: {statusLabel(filter.status, filter.status)}</Tag> : null}
        {filter.importance ? <Tag closable onClose={() => setFilter((current) => ({ ...current, importance: undefined }))}>{t('modules.importanceFilter')}: {filter.importance}</Tag> : null}
        {(!isEmptyFilter(filter) || query) ? <Button theme="borderless" onClick={clearFilter}>{t('actions.clear')}</Button> : null}
        <span className="spirit-character-sort"><Select aria-label={t('characterRoster.sortLabel')} placeholder={t('characterRoster.sortLabel')} value={rosterSort} onChange={(value) => setRosterSort(value as RosterSort)} style={{ width: 140 }}><Select.Option value="importance">{t('characterRoster.sortImportance')}</Select.Option><Select.Option value="name">{t('characterRoster.sortName')}</Select.Option><Select.Option value="updated">{t('characterRoster.sortUpdated')}</Select.Option></Select></span>
        {isCharacter && <Space><Button size="small" aria-pressed={rosterView === 'list'} onClick={() => setRosterView('list')}>名录</Button><Button size="small" aria-pressed={rosterView === 'grid'} onClick={() => setRosterView('grid')}>名帖</Button></Space>}
      </Space>
    </SheenCard> : null}
    <div className="spirit-entity-layout paper-split">
      <SheenCard className="spirit-entity-list paper-card paper-list--column paper-list--fields paper-list--compact">
        {isLocation ? <LocationFilters query={query} filter={filter} onQuery={setQuery} onFilter={setFilter} /> : null}
        {errorEmpty ?? (usesEntityTree && (!loading || records.length > 0)
          ? <EntityTree records={records} fullTree={hierarchy} selectedPath={selectedPath} visibleRecords={visibleRecords} selectedId={selected?.id} query={query} hasActiveFilter={hasActiveSearch} config={config} onSelect={handleSelectRecord} empty={listEmpty} />
          : loading ? <Skeleton placeholder={<Skeleton.Paragraph rows={6} />} loading /> : visibleRecords.length === 0 ? listEmpty : isCharacter ? <CharacterRoster records={visibleRecords} selectedId={selected?.id} query={query} hasActiveFilter={hasActiveSearch} totalCount={records.length} sort={rosterSort} view={rosterView} onSelect={handleSelectRecord} onClear={clearFilter} /> : <GenericEntityRoster records={visibleRecords} selectedId={selected?.id} query={query} sort={rosterSort} onSelect={handleSelectRecord} />)}
      </SheenCard>
      <div style={{ minWidth: 0 }} {...selected && aiCompletionKind && canAiComplete && !editing && activeTab === 'overview'
        ? spiritDropAttributes(projectId, 'entity', `请书灵补全「${selected.name}」`,
          { section: aiCompletionKind, action: 'entity-complete', targetId: selected.id }) : {}}>
      <SheenCard className="spirit-entity-detail paper-card paper-list paper-list--sections">
        {!selected ? detailEmpty : <>
          {usesEntityTree ? <EntityBreadcrumb path={selectedPath} selected={selected} showRoot={isLocation} onSelect={handleSelectRecord} /> : null}
          <div className="spirit-character-detail-head paper-header paper-toolbar--center paper-meta-row paper-list--sections">
            <div className="spirit-character-detail-head__main paper-toolbar--center paper-list--fields paper-list--sections"><span className="spirit-character-detail-head__seal paper-list paper-section-title paper-card--inset" aria-hidden="true">{isLocation ? locationGlyph(selected.type) : isCharacter ? firstGrapheme(selected.name) : entityGlyph(config.kind)}</span><div><Title heading={4} style={{ margin: 0 }}>{selected.name}</Title><Text type="tertiary">{isLocation ? locationDetailMeta(selected.type, selected.fields.narrativeRole, selected.fields.aliases, config.metaFallback) : isCharacter ? characterDetailMeta(selected, config.metaFallback) : entityDetailMeta(selected, config.metaFallback)}</Text>{!isLocation && entityCanonStatus(selected) ? <div className="spirit-character-detail-head__canon"><EntityCanonMark status={entityCanonStatus(selected)!} withLabel /></div> : null}</div></div>
            {editing ? isCharacter || isLocation || isFaction ? null : <Space><Button onClick={handleCancelEdit}>{t('actions.cancel')}</Button><Button theme="solid" type="primary" loading={saving} onClick={handleSave}>{t('actions.save')}</Button></Space> : <Space>
              {isLocation && entityCanonStatus(selected) ? <EntityCanonMark status={entityCanonStatus(selected)!} withLabel /> : null}
              <Button icon={isLocation ? undefined : <IconEdit />} size={isLocation ? 'small' : undefined} onClick={openEdit}>{isCharacter || isLocation || isFaction ? '整页执笔态' : t('actions.edit')}</Button>
              <Popconfirm title={t('modules.deleteTitle')} content={t('modules.deleteContent')} onConfirm={handleDelete}><Button icon={<IconDelete />} size={isLocation ? 'small' : undefined} type="danger" theme="borderless" aria-label={isLocation ? '删除地点' : undefined}>{isLocation ? null : t('actions.delete')}</Button></Popconfirm>
            </Space>}
          </div>
          <div className={`spirit-entity-band spirit-entity-band--${config.kind}`} aria-hidden="true" />
          {paperInline && <>
            <div className="spirit-character-edit-bar paper-toolbar--center paper-list--records paper-meta-row"><div className="paper-list paper-list--fields"><strong>{selected.name} · {state.editor.fieldKey ? '单项执笔' : '整页执笔态'}</strong><span>{isLocation ? '地点树和路径保持可见' : isFaction ? '组织树和路径保持可见' : '人物名录保持可见'}，修改后离开将提醒</span></div><Button size="small" disabled={saving} onClick={state.actions.requestCancel}>退出执笔</Button><Button size="small" theme="solid" disabled={saving} loading={saving} onClick={handleSave}>{state.editor.fieldKey ? '保存此项' : '保存全部改动'}</Button></div>
            {state.editor.confirming && <section className="spirit-character-exit-guard paper-toolbar--center paper-list--records paper-meta-row" aria-label={`未保存${isLocation ? '地点' : '人物'}修改`}><strong>有未保存改动</strong><Button size="small" onClick={state.actions.stayEditing}>继续执笔</Button><Button size="small" type="danger" onClick={state.actions.discardEditing}>放弃并退出</Button></section>}
            {state.editor.error && <p role="alert">{state.editor.error}</p>}
          </>}
          {characterInline && !state.editor.fieldKey ? <CharacterFieldEditor editor={state.editor} /> : locationInline && !state.editor.fieldKey ? <LocationFieldEditor editor={state.editor} groups={formGroups} /> : factionInline && !state.editor.fieldKey ? <FactionFieldEditor editor={state.editor} groups={formGroups} /> : editing && !isCharacter && !isLocation && !isFaction ? <Form key={selected.id} initValues={selected.fields} getFormApi={setFormApi} labelPosition="top" onValueChange={markDirty}><GroupedForm groups={formGroups} nameLabel={config.nameLabel} namePlaceholder={config.namePlaceholder} /></Form> : isLocation ? <LocationDossier projectId={projectId} location={selected} node={selectedNode} activeTab={activeTab} onTab={setDetailTab} onSelect={handleSelectRecord} relations={relations} editor={locationInline ? state.editor : undefined} formGroups={formGroups} onEdit={state.actions.openField} onApplied={retry} completionTrigger={completionTrigger} /> : <>
            <div className="spirit-character-tabs paper-meta-row paper-toolbar--center paper-list--fields">
              <Button size="small" className={activeTab === 'overview' ? 'is-active' : undefined} theme="borderless" onClick={() => setDetailTab('overview')}>概览</Button>
              {isCharacter ? <><Button size="small" className={activeTab === 'identities' ? 'is-active' : undefined} theme="light" onClick={() => setDetailTab('identities')}>身份</Button><Button size="small" className={activeTab === 'states' ? 'is-active' : undefined} theme="light" onClick={() => setDetailTab('states')}>阶段状态</Button></> : null}
              <Button size="small" className={activeTab === 'relations' ? 'is-active' : undefined} theme="borderless" onClick={() => setDetailTab('relations')}>关系记录</Button>
            </div>
            {activeTab === 'overview' ? <>{isCharacter ? <><CharacterOverview selected={selected} editor={characterInline ? state.editor : undefined} onEdit={state.actions.openField} />{!characterCreating && <CharacterCompletionPanel projectId={projectId} character={selected} disabled={editing} onApplied={retry} completionTrigger={completionTrigger} />}</> : isFaction ? null : <EntityOverview selected={selected} node={selectedNode} groups={overviewGroups} onSelect={handleSelectRecord} />}{!isFaction && <SubResourceSections projectId={projectId} parentId={selected.id} configs={isCharacter ? overviewSubResources.filter(resource => resource.kind !== 'characterIdentities' && resource.kind !== 'characterStates') : overviewSubResources} />}</> : activeTab === 'identities' || activeTab === 'states' ? <SubResourceSections key={`${selected.id}:${activeTab}`} projectId={projectId} parentId={selected.id} configs={overviewSubResources.filter(resource => resource.kind === (activeTab === 'identities' ? 'characterIdentities' : 'characterStates'))} /> : relations}
          </>}
          {newCompletionKind && activeTab === 'overview' && (isFaction
            ? <FactionDossier projectId={projectId} selected={selected} groups={formGroups} editor={state.editor} onEdit={state.actions.openField} onApplied={completionApplied} completionTrigger={completionTrigger} hideDetails={Boolean(factionCreating || (factionInline && !state.editor.fieldKey))} />
            : <StoryEntityCompletionPanel projectId={projectId} entity={selected} kind={newCompletionKind} disabled={editing} onApplied={completionApplied} />)}
          {isFaction && activeTab === 'overview' && !factionCreating && !(factionInline && !state.editor.fieldKey) && <><EntityOverview selected={selected} node={selectedNode} groups={[]} onSelect={handleSelectRecord} /><SubResourceSections projectId={projectId} parentId={selected.id} configs={overviewSubResources} onChanged={state.actions.profileChanged} /></>}
        </>}
      </SheenCard>
      </div>
    </div>
    {characterCreating && <EditorDialog title="新增人物" visible onCancel={handleCancelEdit} size="wide" footer={<Space><Button onClick={handleCancelEdit}>取消</Button><Button theme="solid" loading={saving} disabled={saving} onClick={handleSave}>创建人物</Button></Space>}>
      {characterCreating && <><CharacterFieldEditor editor={state.editor} />{state.editor.error && <p role="alert">{state.editor.error}</p>}</>}
    </EditorDialog>}
    {locationCreating && <EditorDialog title="新增地点" visible onCancel={handleCancelEdit} size="wide" footer={<Space><Button onClick={handleCancelEdit}>取消</Button><Button theme="solid" loading={saving} disabled={saving} onClick={handleSave}>创建地点</Button></Space>}>
      <LocationFieldEditor editor={state.editor} groups={formGroups} />
      {state.editor.error && <p role="alert">{state.editor.error}</p>}
    </EditorDialog>}
    {factionCreating && <EditorDialog title="新增势力" visible onCancel={handleCancelEdit} size="wide" footer={<Space><Button disabled={saving} onClick={handleCancelEdit}>取消</Button><Button theme="solid" loading={saving} disabled={saving} onClick={handleSave}>创建势力</Button></Space>}>
      <FactionFieldEditor editor={state.editor} groups={formGroups} />
      {state.editor.error && <p role="alert">{state.editor.error}</p>}
    </EditorDialog>}
  </ModuleShell></div>;
}

function EntityEmptyState({ title, description, hasActiveSearch = false, onClear, onCreate, addLabel }: { title: string; description: string; hasActiveSearch?: boolean; onClear?: () => void; onCreate?: () => void; addLabel?: string }) {
  const action = hasActiveSearch && onClear ? <Button size="small" onClick={onClear}>清除筛选</Button> : onCreate && addLabel ? <Button size="small" theme="solid" type="primary" icon={<IconPlus />} onClick={onCreate}>{addLabel}</Button> : undefined;
  return <BookSpiritInlineEmpty title={title} description={description} action={action} />;
}

function locationFormGroups(groups: ReturnType<typeof overviewDetailGroups>, hierarchy: ReturnType<typeof buildEntityTree>, selected?: EntityRecord) {
  const options = [{ value: rootLocationOption, label: '顶层地点' }];
  function addOptions(nodes: typeof hierarchy, ancestors: string[] = []) {
    for (const { record, children } of nodes) {
      if (record.id === selected?.id) continue;
      const path = [...ancestors, record.name];
      options.push({ value: record.id, label: path.join(' / ') });
      addOptions(children, path);
    }
  }

  addOptions(hierarchy);
  const parentId = selected?.fields.parentId;
  if (typeof parentId === 'string' && parentId && !options.some(({ value }) => value === parentId)) {
    options.push({ value: parentId, label: '上级已不可用' });
  }
  const writable = new Set(['name', 'locationType', 'parentId', 'aliases', 'narrativeRole', 'summary', 'importance', 'description', 'environment', 'atmosphere', 'terrain', 'climate', 'accessRule', 'dangerLevel', 'lifecycleStatus', 'visibility']);
  return groups.map((group) => ({
    ...group,
    fields: group.fields.filter((field) => writable.has(field.key)).map((field) => field.key === 'parentId' ? { ...field, options } : field),
  })).filter((group) => group.fields.length);
}

function EntityBreadcrumb({ path, selected, showRoot, onSelect }: { path: EntityRecord[]; selected: EntityRecord; showRoot: boolean; onSelect: (id: string) => void }) {
  if (!path.length || (!showRoot && path.length === 1)) return null;
  return <nav className="spirit-entity-breadcrumb paper-toolbar--center paper-meta-row paper-meta-row--label paper-list--rows paper-section-title" aria-label="层级路径">{path.map((record, index) => {
    const isCurrent = record.id === selected.id;
    return <span key={record.id} className="spirit-entity-breadcrumb__segment paper-list--fields paper-list--rows">{index > 0 ? <span aria-hidden="true">/</span> : null}{isCurrent ? <span className="spirit-entity-breadcrumb__item is-current paper-list-item" aria-current="page">{record.name}</span> : <button type="button" className="spirit-entity-breadcrumb__item paper-list-item" onClick={() => onSelect(record.id)}>{record.name}</button>}</span>;
  })}</nav>;
}

function EntityOverview({ selected, node, groups, onSelect }: { selected: EntityRecord; node?: ReturnType<typeof buildEntityTree>[number]; groups: ReturnType<typeof overviewDetailGroups>; onSelect: (id: string) => void }) {
  return <>
    <GroupedDetails groups={groups} values={selected.fields} collapseEmpty />
    <StoryFieldStatusDetails value={selected.fields.fieldStatus} />
    {node && node.children.length > 0 ? <section className="spirit-entity-children paper-list paper-list--sections"><Title heading={5}>下属势力</Title><div className="spirit-entity-children__grid paper-list paper-list--records">{node.children.map(({ record: child, descendantCount }) => <button key={child.id} type="button" className="spirit-entity-child-card paper-card paper-card--flat paper-list paper-list-item paper-list--rows" onClick={() => onSelect(child.id)}><span className="spirit-entity-child-card__head paper-header paper-section-title paper-list--compact"><span>{child.name}</span><span>{descendantCount}</span></span><span className="spirit-entity-child-card__meta paper-list paper-meta-row--label paper-list--fields"><span>{child.type || '—'}</span><span>下辖 {descendantCount}</span></span></button>)}</div></section> : null}
  </>;
}

export function CharacterOverview({ selected, editor, onEdit }: { selected: EntityRecord; editor?: ReturnType<typeof useEntityModule>['editor']; onEdit?: (key: string) => void }) {
  const settingFields: DetailField[] = [
    { key: 'personality', label: t('modules.fields.personality') },
    { key: 'motivation', label: t('modules.fields.motivation') },
    { key: 'background', label: t('modules.fields.background') },
    { key: 'appearance', label: t('modules.fields.appearance') },
    { key: 'voiceStyle', label: t('modules.fields.voiceStyle') },
    { key: 'arc', label: t('modules.fields.arc') },
  ];
  const missingFields = settingFields.filter((field) => isEmptyDisplayValue(selected.fields[field.key]) && editor?.fieldKey !== field.key);
  const populatedFields = settingFields.filter((field) => !isEmptyDisplayValue(selected.fields[field.key]) || editor?.fieldKey === field.key);
  const currentState = selected.fields.currentState;
  const currentStateEntries = useMemo(() => objectEntries(currentState), [currentState]);
  const currentLocation = currentStateEntries.find(([key]) => key === 'location')?.[1];
  const attrItems = [
    { label: '故事定位', value: characterRoleOptions.find((option) => option.value === selected.fields.roleType)?.label },
    { label: '别名', value: Array.isArray(selected.fields.aliases) ? selected.fields.aliases.join('、') : selected.fields.aliases },
    { label: t('modules.fields.kind'), value: selected.type },
    { label: t('modules.fields.role'), value: selected.fields.role },
    { label: t('modules.fields.importance'), value: <span className="spirit-character-importance paper-toolbar--center paper-list--compact"><ImportanceTicks value={selected.importance} /><Text size="small">{selected.importance ?? 0}</Text></span> },
    { label: t('modules.fields.lifeStatus'), value: selected.fields.lifeStatus ? statusLabel(String(selected.fields.lifeStatus), String(selected.fields.lifeStatus)) : undefined },
    { label: '正史', value: entityCanonStatus(selected) ? <EntityCanonMark status={entityCanonStatus(selected)!} withLabel /> : undefined },
    { label: t('modules.fields.location'), value: isEmptyDisplayValue(currentLocation) ? undefined : compactText(currentLocation) },
  ];
  return <div className="spirit-character-overview paper-list paper-list--sections">
    <StoryFieldStatusDetails value={selected.fields.fieldStatus} />
    <div className="spirit-character-attrs paper-list paper-list--fields paper-card paper-card--flat paper-card--inset">{attrItems.map((item) => <div key={item.label} className="spirit-character-attr paper-card--inset"><Text type="tertiary" size="small">{item.label}</Text><div>{renderMaybeEmpty(item.value)}</div></div>)}</div>
    <section className="spirit-character-setting"><Title heading={5}>人物设定</Title><div className="spirit-character-reading-fields paper-list">{populatedFields.map((field) => <div key={field.key} className="spirit-character-inline-field">
      {editor?.fieldKey === field.key ? <CharacterFieldEditor key={field.key} editor={editor} /> : <>
        {onEdit && <Button theme="borderless" size="small" disabled={editor?.saving} aria-label={`修改${field.label}`} onClick={() => onEdit(field.key)}>改</Button>}
        <div onDoubleClick={(event) => { if (onEdit && !editor?.saving && !(event.target as HTMLElement).closest('button')) onEdit(field.key); }}><ReadingField label={field.label} value={selected.fields[field.key] == null ? null : String(selected.fields[field.key])} /></div>
      </>}
    </div>)}</div><EmptyFieldsFold labels={missingFields.map((field) => field.label)}>{missingFields.map((field) => <div key={field.key} className="spirit-character-inline-field">
      {editor?.fieldKey !== field.key && <ReadingField label={field.label} value={null} emptyActions={onEdit && <Button theme="borderless" size="small" aria-label={`补写${field.label}`} onClick={() => onEdit(field.key)}>补写</Button>} />}
    </div>)}</EmptyFieldsFold></section>
    {currentStateEntries.length > 0 ? <section className="spirit-character-current-state"><Title heading={5}>当前状态</Title><div className="spirit-character-state-grid paper-list paper-list--records">{currentStateEntries.map(([key, value]) => <div key={key} className="paper-card paper-card--flat paper-list paper-list--fields"><Text type="tertiary" size="small">{stateKeyLabel(key)}</Text><Text style={{ whiteSpace: 'pre-wrap' }}>{compactText(value)}</Text></div>)}</div></section> : !isEmptyDisplayValue(currentState) && (typeof currentState !== 'object' || Array.isArray(currentState)) ? <section className="spirit-character-current-state"><Title heading={5}>当前状态</Title><Text style={{ whiteSpace: 'pre-wrap' }}>{compactText(currentState)}</Text></section> : null}
  </div>;
}

function objectEntries(value: unknown): Array<[string, unknown]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>).filter(([, entry]) => !isEmptyDisplayValue(entry));
}

function renderMaybeEmpty(value: unknown) {
  if (isEmptyDisplayValue(value)) return <Text type="tertiary">—</Text>;
  return typeof value === 'string' || typeof value === 'number' ? <Text>{value}</Text> : value as JSX.Element;
}

function stateKeyLabel(key: string) {
  const labels: Record<string, string> = { location: '位置', emotionalState: '情绪', goal: '目标' };
  return labels[key] ?? key;
}

function characterDetailMeta(selected: EntityRecord, fallback: string) {
  const parts = [selected.fields.role, selected.type, selected.updatedAt ? `更新于 ${formatDate(selected.updatedAt)}` : ''].map((value) => typeof value === 'string' ? value : '').filter(Boolean);
  return parts.join(' · ') || fallback;
}

function entityDetailMeta(selected: EntityRecord, fallback: string) {
  const parts = [selected.type, selected.updatedAt ? `更新于 ${formatDate(selected.updatedAt)}` : ''].filter(Boolean);
  return parts.join(' · ') || fallback;
}

function entityGlyph(kind: ModuleConfig['kind']) {
  const glyphs: Record<ModuleConfig['kind'], string> = {
    characters: '人',
    locations: '地',
    factions: '势',
    species: '物',
    rules: '界',
    worldItems: '设',
    storyItems: '器',
    abilities: '能',
  };
  return glyphs[kind];
}

function firstGrapheme(value: string) {
  return Array.from(value.trim())[0] ?? '人';
}
