import { useMemo, useState } from 'react';
import './characterDirectory.css';
import './worldDossiers.css';
import './entityPaper.css';
import { Button, Form, Input, Notification, Popconfirm, Select, Skeleton, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconEdit, IconPlus, IconSearch } from '@douyinfe/semi-icons';
import { t } from '../../shared/i18n';
import { statusLabel } from '../../shared/ui/StatusTag';
import { BookSpiritInlineEmpty, SheenCard, SpiritSealTag, EmptyFieldsFold, ImportanceTicks, ReadingField } from '../../shared/ui/book-spirit';
import { ModuleShell } from '../../shared/ui/workbench/ModuleShell';
import { splitSubResourceConfigs, subResourceConfigs } from './config';
import { EntityRelationsPanel } from './EntityRelationsPanel';
import { deleteEntityRecord, loadEntityProfileRecord, loadEntityRecords, saveEntityRecord } from './entityRecordEffects';
import { GroupedDetails, GroupedForm, ReadonlyRelationSummary } from './GroupedFields';
import { buildEntityTree, compactText, entityCanonStatus, getAncestorPath, isEmptyDisplayValue, isEmptyFilter, overviewDetailGroups, relationSummaryGroups, formatDate, uniqueStatusFilterOptions, type DetailField, type EntityRecord, type ModuleConfig, type RosterSort } from './model';
import { CharacterRoster, GenericEntityRoster } from './CharacterRoster';
import { EntityCanonMark } from './EntityCanonMark';
import { EntityTree } from './EntityTree';
import { moduleEntityType } from './relationships';
import { SubResourceSections } from './SubResourceSection';
import { useEntityModule, type EntityModuleDependencies } from './useEntityModule';

const { Title, Text } = Typography;
const entityDependencies = {
  loadRecords: loadEntityRecords,
  loadProfile: loadEntityProfileRecord,
  saveRecord: saveEntityRecord,
  deleteRecord: deleteEntityRecord,
  notify: ({ type, title, content }) => Notification[type]({ title, content }),
} satisfies EntityModuleDependencies;

export function EntityModule({ projectId, config, onOpenRelationships, onRecordsChanged }: { projectId: string; config: ModuleConfig; onOpenRelationships?: () => void; onRecordsChanged?: () => void | Promise<void> }) {
  const isCharacter = config.kind === 'characters';
  const usesEntityTree = config.kind === 'locations' || config.kind === 'factions';
  const [rosterSort, setRosterSort] = useState<RosterSort>('importance');
  const {
    list: { records, loading, loadError, visibleRecords, query, filter },
    selection: { selected, detailTab },
    editor: { editing, saving, setFormApi, markDirty },
    actions: { setQuery, setFilter, setDetailTab, selectRecord: handleSelectRecord, openCreate: handleAdd, openEdit, cancelEdit: handleCancelEdit, save: handleSave, remove: handleDelete, retry },
  } = useEntityModule({ projectId, kind: config.kind, ...entityDependencies, onRecordsChanged });

  const activeTab = !isCharacter && (detailTab === 'identities' || detailTab === 'states') ? 'overview' : detailTab;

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
  const selectedRelationSummaryGroups = selected ? relationSummaryGroups(config.groups, selected.fields) : [];
  const { overview: overviewSubResources, relations: relationSubResources } = splitSubResourceConfigs(subResourceConfigs[config.kind] ?? []);
  const listEmpty = <EntityEmptyState title={emptyTitle} description={emptyDescription} hasActiveSearch={hasActiveSearch} onClear={clearFilter} onCreate={handleAdd} addLabel={config.addLabel} />;
  const detailEmpty = <EntityEmptyState title={t('common.detailPlaceholder')} description={t('modules.noSelectionDescription')} />;
  const errorEmpty = loadError ? <div role="alert"><Text type="danger">{t('modules.loadErrorTitle', { module: config.title })}：{loadError}</Text><Button onClick={() => { void retry(); }}>重试</Button></div> : undefined;
  const moduleNote = isCharacter ? <><b>名录策略</b>按重要度分层：核心 / 要角 / 配角 / 路人；每行只放名字、定位、重要度刻度、生命与正史标记。搜索会同时匹配名字、定位和设定，筛选结果不再和左侧总数混淆。</> : <><b>档案策略</b>左侧保留可跳转的清单或树，右侧只展开当前档案纸页；归档与草稿状态留在行内标记，不另起后台表格。</>;
  return <div className={isCharacter ? "spirit-character-directory" : "spirit-world-directory"} data-entity-kind={config.kind}><ModuleShell kicker="世界脉络" title={isCharacter ? "人物名录" : config.title} description={config.description} action={<Space wrap>{isCharacter && onOpenRelationships ? <Button onClick={onOpenRelationships}>全书关系脉络</Button> : null}<Button theme="solid" type="primary" icon={<IconPlus />} onClick={handleAdd}>{config.addLabel}</Button></Space>} note={moduleNote}>
    <SheenCard className="spirit-entity-filter">
      <Space wrap spacing={8} style={{ width: '100%', rowGap: 8 }}>
        <Input prefix={<IconSearch />} placeholder={t('modules.searchPlaceholder')} value={query} onChange={setQuery} style={{ width: 260 }} />
        <Select placeholder={t('modules.typeFilter')} value={filter.type} onChange={(value) => setFilter((current) => ({ ...current, type: value as string }))} showClear style={{ width: 160 }}>{typeOptions.map((option) => <Select.Option key={option} value={option}>{option}</Select.Option>)}</Select>
        <Select placeholder={isCharacter ? "生命状态" : t('modules.statusFilter')} value={filter.status} onChange={(value) => setFilter((current) => ({ ...current, status: value as string }))} showClear style={{ width: 140 }}>{statusOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Select>
        <Select placeholder={t('modules.importanceFilter')} value={filter.importance} onChange={(value) => setFilter((current) => ({ ...current, importance: value as string }))} showClear style={{ width: 140 }}><Select.Option value="high">7+</Select.Option><Select.Option value="normal">0-6</Select.Option></Select>
        {isCharacter ? <Select aria-label="正史状态" placeholder="正史状态" value={filter.canonStatus} onChange={value => setFilter(current => ({ ...current, canonStatus: value as string }))} showClear style={{ width: 140 }}>{uniqueStatusFilterOptions(records.map(record => record.fields.canonStatus)).map(option => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Select> : null}
        {filter.canonStatus ? <Tag closable onClose={() => setFilter(current => ({ ...current, canonStatus: undefined }))}>正史: {statusLabel(filter.canonStatus, filter.canonStatus)}</Tag> : null}
        {filter.type ? <Tag closable onClose={() => setFilter((current) => ({ ...current, type: undefined }))}>{t('modules.typeFilter')}: {filter.type}</Tag> : null}
        {filter.status ? <Tag closable onClose={() => setFilter((current) => ({ ...current, status: undefined }))}>{t('modules.statusFilter')}: {statusLabel(filter.status, filter.status)}</Tag> : null}
        {filter.importance ? <Tag closable onClose={() => setFilter((current) => ({ ...current, importance: undefined }))}>{t('modules.importanceFilter')}: {filter.importance}</Tag> : null}
        {(!isEmptyFilter(filter) || query) ? <Button theme="borderless" onClick={clearFilter}>{t('actions.clear')}</Button> : null}
        <span className="spirit-character-sort"><Select aria-label={t('characterRoster.sortLabel')} placeholder={t('characterRoster.sortLabel')} value={rosterSort} onChange={(value) => setRosterSort(value as RosterSort)} style={{ width: 140 }}><Select.Option value="importance">{t('characterRoster.sortImportance')}</Select.Option><Select.Option value="name">{t('characterRoster.sortName')}</Select.Option><Select.Option value="updated">{t('characterRoster.sortUpdated')}</Select.Option></Select></span>
      </Space>
    </SheenCard>
    <div className="spirit-entity-layout">
      <SheenCard className="spirit-entity-list">
        {loading ? <Skeleton placeholder={<Skeleton.Paragraph rows={6} />} loading /> : errorEmpty ?? (visibleRecords.length === 0 ? listEmpty : isCharacter ? <CharacterRoster records={visibleRecords} selectedId={selected?.id} query={query} hasActiveFilter={hasActiveSearch} totalCount={records.length} sort={rosterSort} onSelect={handleSelectRecord} onClear={clearFilter} /> : usesEntityTree ? <EntityTree records={records} visibleRecords={visibleRecords} selectedId={selected?.id} query={query} hasActiveFilter={hasActiveSearch} config={config} onSelect={handleSelectRecord} /> : <GenericEntityRoster records={visibleRecords} selectedId={selected?.id} query={query} sort={rosterSort} onSelect={handleSelectRecord} />)}
      </SheenCard>
      <SheenCard className="spirit-entity-detail">
        {!selected ? detailEmpty : <>
          {usesEntityTree ? <EntityBreadcrumb records={records} selected={selected} onSelect={handleSelectRecord} /> : null}
          <div className="spirit-character-detail-head">
            <div className="spirit-character-detail-head__main"><span className="spirit-character-detail-head__seal" aria-hidden="true">{isCharacter ? firstGrapheme(selected.name) : entityGlyph(config.kind)}</span><div><Title heading={4} style={{ margin: 0 }}>{selected.name}</Title><Text type="tertiary">{isCharacter ? characterDetailMeta(selected, config.metaFallback) : entityDetailMeta(selected, config.metaFallback)}</Text>{entityCanonStatus(selected) ? <div className="spirit-character-detail-head__canon"><EntityCanonMark status={entityCanonStatus(selected)!} withLabel /></div> : null}</div></div>
            {editing ? <Space><Button onClick={handleCancelEdit}>{t('actions.cancel')}</Button><Button theme="solid" type="primary" loading={saving} onClick={handleSave}>{t('actions.save')}</Button></Space> : <Space><Button icon={<IconEdit />} onClick={openEdit}>{t('actions.edit')}</Button><Popconfirm title={t('modules.deleteTitle')} content={t('modules.deleteContent')} onConfirm={handleDelete}><Button icon={<IconDelete />} type="danger" theme="borderless">{t('actions.delete')}</Button></Popconfirm></Space>}
          </div>
          <div className={`spirit-entity-band spirit-entity-band--${config.kind}`} aria-hidden="true" />
          {editing ? <Form key={selected.id} initValues={selected.fields} getFormApi={setFormApi} labelPosition="top" onValueChange={markDirty}><GroupedForm groups={overviewGroups} nameLabel={config.nameLabel} namePlaceholder={config.namePlaceholder} /></Form> : <>
            <div className="spirit-character-tabs">
              <Button size="small" className={activeTab === 'overview' ? 'is-active' : undefined} theme="borderless" onClick={() => setDetailTab('overview')}>概览</Button>
              {isCharacter ? <><Button size="small" className={activeTab === 'identities' ? 'is-active' : undefined} theme="light" onClick={() => setDetailTab('identities')}>身份</Button><Button size="small" className={activeTab === 'states' ? 'is-active' : undefined} theme="light" onClick={() => setDetailTab('states')}>阶段状态</Button></> : null}
              <Button size="small" className={activeTab === 'relations' ? 'is-active' : undefined} theme="borderless" onClick={() => setDetailTab('relations')}>关系记录</Button>
            </div>
            {activeTab === 'overview' ? <>{isCharacter ? <CharacterOverview selected={selected} /> : <EntityOverview config={config} selected={selected} records={records} groups={overviewGroups} onSelect={handleSelectRecord} />}<SubResourceSections projectId={projectId} parentId={selected.id} configs={isCharacter ? overviewSubResources.filter(resource => resource.kind !== 'characterIdentities' && resource.kind !== 'characterStates') : overviewSubResources} /></> : activeTab === 'identities' || activeTab === 'states' ? <SubResourceSections key={`${selected.id}:${activeTab}`} projectId={projectId} parentId={selected.id} configs={overviewSubResources.filter(resource => resource.kind === (activeTab === 'identities' ? 'characterIdentities' : 'characterStates'))} /> : <><section className="spirit-relationship-map-shell"><div className="spirit-relationship-map-shell__head"><SpiritSealTag tone="gold">关系记录</SpiritSealTag><Text type="tertiary" size="small">{isCharacter ? '维护与当前档案相关的关系；全书人物连线请前往关系脉络。' : '维护这份档案关联的关系；专用成员、规则等记录保留在下方。'}</Text></div><EntityRelationsPanel key={JSON.stringify([projectId, config.kind, selected.id])} projectId={projectId} entityType={moduleEntityType[config.kind]} entityId={selected.id} entityName={selected.name} /></section><ReadonlyRelationSummary groups={selectedRelationSummaryGroups} values={selected.fields} /><SubResourceSections projectId={projectId} parentId={selected.id} configs={relationSubResources} /></>}
          </>}
        </>}
      </SheenCard>
    </div>
  </ModuleShell></div>;
}

function EntityEmptyState({ title, description, hasActiveSearch = false, onClear, onCreate, addLabel }: { title: string; description: string; hasActiveSearch?: boolean; onClear?: () => void; onCreate?: () => void; addLabel?: string }) {
  const action = hasActiveSearch && onClear ? <Button size="small" onClick={onClear}>清除筛选</Button> : onCreate && addLabel ? <Button size="small" theme="solid" type="primary" icon={<IconPlus />} onClick={onCreate}>{addLabel}</Button> : undefined;
  return <BookSpiritInlineEmpty title={title} description={description} action={action} />;
}

function EntityBreadcrumb({ records, selected, onSelect }: { records: EntityRecord[]; selected: EntityRecord; onSelect: (id: string) => void }) {
  const path = getAncestorPath(records, selected.id);
  if (path.length <= 1) return null;
  return <nav className="spirit-entity-breadcrumb" aria-label="层级路径">{path.map((record, index) => {
    const isCurrent = record.id === selected.id;
    return <span key={record.id} className="spirit-entity-breadcrumb__segment">{index > 0 ? <span aria-hidden="true">/</span> : null}<button type="button" className={['spirit-entity-breadcrumb__item', isCurrent ? 'is-current' : ''].filter(Boolean).join(' ')} disabled={isCurrent} onClick={() => onSelect(record.id)}>{record.name}</button></span>;
  })}</nav>;
}

function EntityOverview({ config, selected, records, groups, onSelect }: { config: ModuleConfig; selected: EntityRecord; records: EntityRecord[]; groups: ReturnType<typeof overviewDetailGroups>; onSelect: (id: string) => void }) {
  const isHierarchical = config.kind === 'locations' || config.kind === 'factions';
  const children = useMemo(() => records.filter((record) => record.fields.parentId === selected.id), [records, selected.id]);
  const descendantCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const visit = (node: ReturnType<typeof buildEntityTree>[number]) => {
      counts.set(node.record.id, node.descendantCount);
      node.children.forEach(visit);
    };
    buildEntityTree(records).forEach(visit);
    return counts;
  }, [records]);
  return <>
    <GroupedDetails groups={groups} values={selected.fields} collapseEmpty />
    {config.kind === 'locations' && !isEmptyDisplayValue(selected.fields.dangerLevel) ? <section className="spirit-entity-children"><Title heading={5}>危险等级</Title><DangerLevel value={selected.fields.dangerLevel} /></section> : null}
    {isHierarchical && children.length > 0 ? <section className="spirit-entity-children"><Title heading={5}>{config.kind === 'locations' ? '下辖地点' : '下属势力'}</Title><div className="spirit-entity-children__grid">{children.map((child) => <button key={child.id} type="button" className="spirit-entity-child-card" onClick={() => onSelect(child.id)}><span className="spirit-entity-child-card__head"><span>{child.name}</span><span>{descendantCounts.get(child.id) ?? 0}</span></span><span className="spirit-entity-child-card__meta"><span>{child.type || '—'}</span><span>下辖 {descendantCounts.get(child.id) ?? 0}</span>{config.kind === 'locations' ? <span>危险：<DangerLevel value={child.fields.dangerLevel} compact /></span> : null}</span></button>)}</div></section> : null}
  </>;
}

function DangerLevel({ value, compact = false }: { value: unknown; compact?: boolean }) {
  const normalized = typeof value === 'string' ? value.trim() : value;
  const levels = new Map<unknown, number>([['safe', 0], ['安全', 0], ['low', 1], ['低', 1], ['medium', 2], ['中', 2], ['high', 3], ['高', 3], ['deadly', 4], ['fatal', 4], ['致命', 4], [0, 0], [1, 1], [2, 2], [3, 3], [4, 4], ['0', 0], ['1', 1], ['2', 2], ['3', 3], ['4', 4]]);
  const level = levels.get(normalized);
  if (level === undefined) return <Text>{isEmptyDisplayValue(value) ? '—' : String(value)}</Text>;
  const labels = ['安全', '低', '中', '高', '致命'];
  return <span className="spirit-danger-diamonds" aria-label={`危险等级：${labels[level]}`}>{[1, 2, 3, 4].map((tick) => <span key={tick} className={['spirit-danger-diamonds__diamond', tick <= level ? 'is-filled' : ''].filter(Boolean).join(' ')} />)}{compact ? null : <span className="spirit-danger-diamonds__label">{labels[level]}</span>}</span>;
}

export function CharacterOverview({ selected }: { selected: EntityRecord }) {
  const settingFields: DetailField[] = [
    { key: 'personality', label: t('modules.fields.personality') },
    { key: 'motivation', label: t('modules.fields.motivation') },
    { key: 'background', label: t('modules.fields.background') },
    { key: 'appearance', label: t('modules.fields.appearance') },
    { key: 'voiceStyle', label: t('modules.fields.voiceStyle') },
    { key: 'arc', label: t('modules.fields.arc') },
  ];
  const missingFields = settingFields.filter((field) => isEmptyDisplayValue(selected.fields[field.key]));
  const populatedFields = settingFields.filter((field) => !isEmptyDisplayValue(selected.fields[field.key]));
  const currentState = selected.fields.currentState;
  const currentStateEntries = useMemo(() => objectEntries(currentState), [currentState]);
  const currentLocation = currentStateEntries.find(([key]) => key === 'location')?.[1];
  const attrItems = [
    { label: t('modules.fields.kind'), value: selected.type },
    { label: t('modules.fields.role'), value: selected.fields.role },
    { label: t('modules.fields.importance'), value: <span className="spirit-character-importance"><ImportanceTicks value={selected.importance} /><Text size="small">{selected.importance ?? 0}</Text></span> },
    { label: t('modules.fields.lifeStatus'), value: selected.fields.lifeStatus ? statusLabel(String(selected.fields.lifeStatus), String(selected.fields.lifeStatus)) : undefined },
    { label: '正史', value: entityCanonStatus(selected) ? <EntityCanonMark status={entityCanonStatus(selected)!} withLabel /> : undefined },
    { label: t('modules.fields.location'), value: isEmptyDisplayValue(currentLocation) ? undefined : compactText(currentLocation) },
  ];
  return <div className="spirit-character-overview">
    <div className="spirit-character-attrs">{attrItems.map((item) => <div key={item.label} className="spirit-character-attr"><Text type="tertiary" size="small">{item.label}</Text><div>{renderMaybeEmpty(item.value)}</div></div>)}</div>
    <section className="spirit-character-setting"><Title heading={5}>人物设定</Title><div className="spirit-character-reading-fields">{populatedFields.map((field) => <ReadingField key={field.key} label={field.label} value={selected.fields[field.key] == null ? null : String(selected.fields[field.key])} />)}</div><EmptyFieldsFold labels={missingFields.map((field) => field.label)} /></section>
    {currentStateEntries.length > 0 ? <section className="spirit-character-current-state"><Title heading={5}>当前状态</Title><div className="spirit-character-state-grid">{currentStateEntries.map(([key, value]) => <div key={key}><Text type="tertiary" size="small">{stateKeyLabel(key)}</Text><Text style={{ whiteSpace: 'pre-wrap' }}>{compactText(value)}</Text></div>)}</div></section> : !isEmptyDisplayValue(currentState) && (typeof currentState !== 'object' || Array.isArray(currentState)) ? <section className="spirit-character-current-state"><Title heading={5}>当前状态</Title><Text style={{ whiteSpace: 'pre-wrap' }}>{compactText(currentState)}</Text></section> : null}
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
