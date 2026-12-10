import type { ReactNode } from 'react';
import { StoryFieldStatusDetails } from './StoryFieldStatusDetails';
import { Button, Input, Tabs } from '@douyinfe/semi-ui';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../shared/query/keys';
import { EmptyFieldsFold, ImportanceTicks, ReadingField } from '../../shared/ui/book-spirit';
import { subResourceConfigs } from './config';
import { EntityCanonMark } from './EntityCanonMark';
import { LocationDanger } from './LocationDanger';
import { locationGlyph, locationLifecycleLabel, locationTypeLabel, locationVisibilityLabel } from './locationFields';
import { compactText, entityCanonStatus, isEmptyDisplayValue, isPersistedEntityId, type DetailTab, type EntityRecord, type EntityTreeNode, type FilterState } from './model';
import { SubResourceSections } from './SubResourceSection';
import { listSubResources } from './subResourceEffects';
import { LocationFieldEditor } from './LocationFieldEditor';
import { StoryEntityCompletionPanel } from './StoryEntityCompletionPanel';
import type { useEntityModule } from './useEntityModule';
import type { DetailGroup } from './model';

const filters = [
  ['highDanger', '危险 · 高', true],
  ['nonPublic', '隐秘 / 传说', true],
  ['canonStatus', '草稿', 'draft'],
] as const;

export function LocationFilters({ query, filter, onQuery, onFilter }: {
  query: string;
  filter: FilterState;
  onQuery: (query: string) => void;
  onFilter: (update: (current: FilterState) => FilterState) => void;
}) {
  return <>
    <Input className="spirit-location-search" aria-label="搜索地点或别名" placeholder="搜索地点或别名" value={query} onChange={onQuery} showClear />
    <div className="spirit-location-filters paper-meta-row paper-list--fields" role="group" aria-label="筛选地点">
      {filters.map(([key, label, value]) => {
        const active = filter[key] === value;
        return <Button key={key} size="small" aria-pressed={active} onClick={() => onFilter((current) => ({
          ...current, [key]: current[key] === value ? undefined : value,
        }))}>{label}</Button>;
      })}
    </div>
  </>;
}

const resourceLabels = { locationStates: '地点状态', locationRules: '规则', locationFactions: '势力' } as const;
const resources = (subResourceConfigs.locations ?? []).flatMap((config) => (
  config.kind === 'locationStates' || config.kind === 'locationRules' || config.kind === 'locationFactions'
    ? [{ config, tab: config.kind === 'locationStates' ? 'states' : config.kind, label: resourceLabels[config.kind] }]
    : []
));

export function LocationDossier({ projectId, location, node, activeTab, onTab, onSelect, relations, editor, formGroups, onEdit, onApplied, completionTrigger }: {
  projectId: string;
  location: EntityRecord;
  node?: EntityTreeNode;
  activeTab: DetailTab;
  onTab: (tab: DetailTab) => void;
  onSelect: (id: string) => void;
  relations: ReactNode;
  editor?: ReturnType<typeof useEntityModule>['editor'];
  formGroups?: DetailGroup[];
  onEdit?: (key: string) => void;
  onApplied?: () => Promise<void>;
  completionTrigger?: number;
}) {
  const queryClient = useQueryClient();
  const resourceQueries = useQueries({
    queries: resources.map(({ config }) => ({
      queryKey: queryKeys.locationResources(projectId, location.id, config.kind),
      queryFn: () => listSubResources(projectId, location.id, config),
      enabled: isPersistedEntityId(location.id),
    })),
  });
  return <Tabs className="spirit-location-tabs" activeKey={activeTab} onChange={(key) => onTab(key as DetailTab)} keepDOM={false} tabPaneMotion={false}>
    <Tabs.TabPane itemKey="overview" tab="概览">
      <LocationOverview key={location.id} location={location} node={node} onSelect={onSelect} editor={editor} formGroups={formGroups} onEdit={onEdit} />
      {onApplied && isPersistedEntityId(location.id) && <StoryEntityCompletionPanel projectId={projectId} entity={location} kind="locations" disabled={Boolean(editor?.editing)} onApplied={onApplied} completionTrigger={completionTrigger} />}
    </Tabs.TabPane>
    {resources.map(({ config, tab, label }, index) => {
      const snapshot = {
        ...resourceQueries[index],
        onChange: () => queryClient.invalidateQueries({
          queryKey: queryKeys.locationResources(projectId, location.id, config.kind),
          exact: true,
        }),
      };
      const count = snapshot.data?.length;
      return <Tabs.TabPane key={config.kind} itemKey={tab} tab={`${label}${count === undefined ? '' : ` ${count}`}`}>
        <SubResourceSections projectId={projectId} parentId={location.id} configs={[config]} snapshots={new Map([[config.kind, snapshot]])} />
      </Tabs.TabPane>;
    })}
    <Tabs.TabPane itemKey="relations" tab="关系记录">{relations}</Tabs.TabPane>
  </Tabs>;
}

const environmentFields = [
  ['description', '描述'], ['environment', '环境'], ['atmosphere', '氛围'], ['terrain', '地形'], ['climate', '气候'],
] as const;

function hasText(value: unknown) {
  return typeof value === 'string' && Boolean(value.trim()) && value.trim() !== '未填写';
}

function LocationOverview({ location, node, onSelect, editor, formGroups = [], onEdit }: {
  location: EntityRecord; node?: EntityTreeNode; onSelect: (id: string) => void;
  editor?: ReturnType<typeof useEntityModule>['editor']; formGroups?: DetailGroup[]; onEdit?: (key: string) => void;
}) {
  const { fields } = location;
  const canon = entityCanonStatus(location);
  const filled = environmentFields.filter(([key]) => hasText(fields[key]) || editor?.fieldKey === key);
  const missing = environmentFields.filter(([key]) => !hasText(fields[key]) && editor?.fieldKey !== key);
  const attributes = [
    ['危险等级', <LocationDanger value={fields.dangerLevel} />],
    ['存续状态', locationLifecycleLabel(fields.lifecycleStatus) || '—'],
    ['可见性', locationVisibilityLabel(fields.visibility) || '—'],
    ['重要度', location.importance == null ? '—' : <><ImportanceTicks value={location.importance} /><span>{location.importance}</span></>],
    ['正史', canon ? <EntityCanonMark status={canon} withLabel /> : '—'],
    ['进入规则', isEmptyDisplayValue(fields.accessRule) ? '—' : String(fields.accessRule)],
  ] as const;

  return <div className="spirit-location-overview">
    <StoryFieldStatusDetails value={fields.fieldStatus} />
    {editor?.fieldKey === 'summary' ? <LocationFieldEditor editor={editor} groups={formGroups} /> : <div className="spirit-location-summary-field">
      {onEdit && <Button size="small" theme="borderless" disabled={editor?.saving} aria-label={`${hasText(fields.summary) ? '修改' : '补写'}地点概述`} onClick={() => onEdit('summary')}>{hasText(fields.summary) ? '改概述' : '补写概述'}</Button>}
      {hasText(fields.summary) ? <p className="spirit-location-summary">{String(fields.summary)}</p> : null}
    </div>}
    <dl className="spirit-location-attributes paper-list paper-card paper-card--flat">
      {attributes.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="paper-list--fields">{value}</dd></div>)}
    </dl>
    <section>
      <h5 className="spirit-location-heading paper-meta-row paper-list--compact">环境与风物 <small>已填 {filled.length}/{environmentFields.length}</small></h5>
      {filled.map(([key, label]) => <div key={key} className="spirit-location-inline-field">
        {editor?.fieldKey === key ? <LocationFieldEditor editor={editor} groups={formGroups} /> : <>
          {onEdit && <Button size="small" theme="borderless" disabled={editor?.saving} aria-label={`修改${label}`} onClick={() => onEdit(key)}>改</Button>}
          <div onDoubleClick={(event) => { if (onEdit && !editor?.saving && !(event.target as HTMLElement).closest('button')) onEdit(key); }}>
            <ReadingField label={label} value={compactText(fields[key])} />
          </div>
        </>}
      </div>)}
      <EmptyFieldsFold labels={missing.map(([, label]) => label)}>{missing.map(([key, label]) => <ReadingField key={key} label={label} value={null}
        emptyActions={onEdit && <Button size="small" theme="borderless" aria-label={`补写${label}`} onClick={() => onEdit(key)}>补写</Button>} />)}</EmptyFieldsFold>
    </section>
    {node && node.children.length > 0 ? <section>
      <h5 className="spirit-location-heading paper-meta-row paper-list--compact">下辖地点 <small>{node.children.length} 处直属 · 共 {node.descendantCount} 处</small></h5>
      <div className="spirit-location-children paper-list paper-list--compact">
        {node.children.map(({ record, descendantCount }) => <button key={record.id} type="button" className="spirit-location-child paper-card paper-card--flat paper-card--inset paper-list paper-list-item" onClick={() => onSelect(record.id)}>
          <span className="spirit-entity-tree-row__type paper-section-title paper-list" aria-hidden="true">{locationGlyph(record.type)}</span>
          <strong>{record.name}</strong>
          <span className="spirit-location-child__meta">{[
            locationTypeLabel(record.type), descendantCount > 0 ? `下辖 ${descendantCount} 处` : '',
          ].filter(Boolean).join(' · ') || '—'}</span>
          <LocationDanger value={record.fields.dangerLevel} />
        </button>)}
      </div>
    </section> : null}
  </div>;
}
