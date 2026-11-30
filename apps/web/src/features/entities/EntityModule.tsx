import { useEffect, useState } from 'react';
import './characterDirectory.css';
import './worldDossiers.css';
import { Button, Empty, Form, Input, Notification, Pagination, Popconfirm, Select, Skeleton, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { IllustrationNoContent, IllustrationNoContentDark } from '@douyinfe/semi-illustrations';
import { IconDelete, IconEdit, IconPlus, IconSearch } from '@douyinfe/semi-icons';
import { t } from '../../shared/i18n';
import { StatusTag, statusLabel } from '../../shared/ui/StatusTag';
import { SheenCard, SpiritSealTag } from '../../shared/ui/book-spirit';
import { ModuleShell } from '../../shared/ui/workbench/ModuleShell';
import { splitSubResourceConfigs, subResourceConfigs } from './config';
import { EntityRelationsPanel } from './EntityRelationsPanel';
import { deleteEntityRecord, loadEntityProfileRecord, loadEntityRecords, saveEntityRecord } from './entityRecordEffects';
import { GroupedDetails, GroupedForm, ReadonlyRelationSummary } from './GroupedFields';
import { entityDirectoryPage, isEmptyFilter, overviewDetailGroups, relationSummaryGroups, formatDate, uniqueStatusFilterOptions, type ModuleConfig } from './model';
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

export function EntityModule({ projectId, config, onOpenRelationships }: { projectId: string; config: ModuleConfig; onOpenRelationships?: () => void }) {
  const isCharacter = config.kind === 'characters';
  const [page, setPage] = useState(1);
  const {
    list: { records, loading, loadError, visibleRecords, query, filter },
    selection: { selected, detailTab },
    editor: { editing, saving, setFormApi, markDirty },
    actions: { setQuery, setFilter, setDetailTab, selectRecord: handleSelectRecord, openCreate: handleAdd, openEdit, cancelEdit: handleCancelEdit, save: handleSave, remove: handleDelete, retry },
  } = useEntityModule({ projectId, kind: config.kind, ...entityDependencies });

  useEffect(() => { setPage(1); }, [projectId, config.kind, query, filter]);
  useEffect(() => {
    if (!isCharacter || !selected) return;
    const index = visibleRecords.findIndex(record => record.id === selected.id);
    if (index >= 0) setPage(Math.floor(index / 10) + 1);
  }, [selected?.id, isCharacter]);
  const directoryPage = entityDirectoryPage(visibleRecords, page);
  const currentPage = directoryPage.page;
  const pageRecords = isCharacter ? directoryPage.items : visibleRecords;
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
  const listEmpty = <Empty title={emptyTitle} description={emptyDescription} image={<IllustrationNoContent style={{ width: 120, height: 120 }} />} darkModeImage={<IllustrationNoContentDark style={{ width: 120, height: 120 }} />} />;
  const detailEmpty = <Empty title={t('common.detailPlaceholder')} description={t('modules.noSelectionDescription')} image={<IllustrationNoContent style={{ width: 120, height: 120 }} />} darkModeImage={<IllustrationNoContentDark style={{ width: 120, height: 120 }} />} />;
  const errorEmpty = loadError ? <div role="alert"><Text type="danger">{t('modules.loadErrorTitle', { module: config.title })}：{loadError}</Text><Button onClick={() => { void retry(); }}>重试</Button></div> : undefined;
  return <div className={isCharacter ? "spirit-character-directory" : "spirit-world-directory"} data-entity-kind={config.kind}><ModuleShell title={isCharacter ? "人物名录" : config.title} description={config.description} action={<Space wrap>{isCharacter && onOpenRelationships ? <Button onClick={onOpenRelationships}>全书关系脉络</Button> : null}<Button theme="solid" type="primary" icon={<IconPlus />} onClick={handleAdd}>{config.addLabel}</Button></Space>}>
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
      </Space>
    </SheenCard>
    <div className="spirit-entity-layout">
      <SheenCard className="spirit-entity-list">
        {loading ? <Skeleton placeholder={<Skeleton.Paragraph rows={6} />} loading /> : errorEmpty ?? (visibleRecords.length === 0 ? listEmpty : <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{pageRecords.map((recordItem) => <button key={recordItem.id} type="button" className="spirit-entity-row" aria-pressed={recordItem.id === selected?.id} onClick={() => handleSelectRecord(recordItem.id)} style={{ textAlign: 'left', padding: 12, borderRadius: 10, border: `1px solid ${recordItem.id === selected?.id ? 'var(--semi-color-primary-light-active)' : 'var(--semi-color-border)'}`, background: recordItem.id === selected?.id ? 'var(--semi-color-primary-light-default)' : 'var(--semi-color-bg-0)', cursor: 'pointer' }}><Text strong ellipsis={{ showTooltip: true }} style={{ display: 'block' }}>{recordItem.name}</Text><Text type="tertiary" size="small" ellipsis={{ showTooltip: true }} style={{ display: 'block', marginTop: 4 }}>{recordItem.summary || recordItem.type || config.metaFallback}</Text><Space spacing={4} style={{ marginTop: 8 }}>{recordItem.type ? <Tag size="small">{recordItem.type}</Tag> : null}{recordItem.status ? <StatusTag status={recordItem.status} /> : null}{isCharacter && recordItem.fields.canonStatus ? <StatusTag status={String(recordItem.fields.canonStatus)} /> : null}{isCharacter ? <Text size="small" type="tertiary">重要度 {recordItem.importance ?? 0}</Text> : null}</Space></button>)}</div>)}
        {isCharacter && !loading && !loadError && visibleRecords.length > 0 ? <div className="spirit-character-pagination"><Text size="small" type="tertiary">{visibleRecords.length} 位人物 · 每页 10 位</Text><Pagination size="small" total={visibleRecords.length} pageSize={10} currentPage={currentPage} onPageChange={setPage} /></div> : null}
      </SheenCard>
      <SheenCard className="spirit-entity-detail">
        {!selected ? detailEmpty : <>
          <div className="spirit-dossier-heading" style={{ display: 'flex', justifyContent: 'space-between', gap: 16, marginBottom: 16 }}>
            <div>
              <Title heading={4} style={{ margin: 0 }}>{selected.name}</Title>
              <Text type="tertiary">{selected.updatedAt ? formatDate(selected.updatedAt) : config.metaFallback}</Text>
            </div>
            {editing ? <Space><Button onClick={handleCancelEdit}>{t('actions.cancel')}</Button><Button theme="solid" type="primary" loading={saving} onClick={handleSave}>{t('actions.save')}</Button></Space> : <Space><Button icon={<IconEdit />} onClick={openEdit}>{t('actions.edit')}</Button><Popconfirm title={t('modules.deleteTitle')} content={t('modules.deleteContent')} onConfirm={handleDelete}><Button icon={<IconDelete />} type="danger" theme="borderless">{t('actions.delete')}</Button></Popconfirm></Space>}
          </div>
          {editing ? <Form key={selected.id} initValues={selected.fields} getFormApi={setFormApi} labelPosition="top" onValueChange={markDirty}><GroupedForm groups={overviewGroups} nameLabel={config.nameLabel} namePlaceholder={config.namePlaceholder} /></Form> : <>
            <Space spacing={8} style={{ marginBottom: 16 }}>
              <Button size="small" theme={activeTab === 'overview' ? 'solid' : 'light'} type={activeTab === 'overview' ? 'primary' : 'tertiary'} onClick={() => setDetailTab('overview')}>概览</Button>
              {isCharacter ? <><Button size="small" theme={activeTab === 'identities' ? 'solid' : 'light'} onClick={() => setDetailTab('identities')}>身份</Button><Button size="small" theme={activeTab === 'states' ? 'solid' : 'light'} onClick={() => setDetailTab('states')}>阶段状态</Button></> : null}
              <Button size="small" theme={activeTab === 'relations' ? 'solid' : 'light'} type={activeTab === 'relations' ? 'primary' : 'tertiary'} onClick={() => setDetailTab('relations')}>关系记录</Button>
            </Space>
            {activeTab === 'overview' ? <><GroupedDetails groups={overviewGroups} values={selected.fields} collapseEmpty /><SubResourceSections projectId={projectId} parentId={selected.id} configs={isCharacter ? overviewSubResources.filter(resource => resource.kind !== 'characterIdentities' && resource.kind !== 'characterStates') : overviewSubResources} /></> : activeTab === 'identities' || activeTab === 'states' ? <SubResourceSections key={`${selected.id}:${activeTab}`} projectId={projectId} parentId={selected.id} configs={overviewSubResources.filter(resource => resource.kind === (activeTab === 'identities' ? 'characterIdentities' : 'characterStates'))} /> : <><section className="spirit-relationship-map-shell"><div className="spirit-relationship-map-shell__head"><SpiritSealTag tone="gold">关系记录</SpiritSealTag><Text type="tertiary" size="small">{isCharacter ? '维护与当前档案相关的关系；全书人物连线请前往关系脉络。' : '维护这份档案关联的关系；专用成员、规则等记录保留在下方。'}</Text></div><EntityRelationsPanel key={JSON.stringify([projectId, config.kind, selected.id])} projectId={projectId} entityType={moduleEntityType[config.kind]} entityId={selected.id} entityName={selected.name} /></section><ReadonlyRelationSummary groups={selectedRelationSummaryGroups} values={selected.fields} /><SubResourceSections projectId={projectId} parentId={selected.id} configs={relationSubResources} /></>}
          </>}
        </>}
      </SheenCard>
    </div>
  </ModuleShell></div>;
}
