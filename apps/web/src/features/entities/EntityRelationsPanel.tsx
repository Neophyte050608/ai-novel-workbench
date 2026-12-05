import { EditorDialog } from '../../shared/ui/workbench/EditorDialog';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Card, Empty, Input, Notification, Popconfirm, Select, Skeleton, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { IllustrationNoContent, IllustrationNoContentDark } from '@douyinfe/semi-illustrations';
import { IconDelete, IconPlus, IconSearch } from '@douyinfe/semi-icons';
import { t } from '../../shared/i18n';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import { StatusTag } from '../../shared/ui/StatusTag';
import { createRelationship, deleteRelationship } from './api';
import { createEntityQuery } from './entityQuery';
import { loadAllRelationships } from './relationshipQuery';
import { isPersistedEntityId } from './model';
import { dedicatedRelationshipRouteFor, entityTypeLabel, groupRowsByType, relationshipDisplayModel, relationshipTargetTypes, relationshipTypeOptionsFor, type RelationshipDirectionInput, type RelationshipTargetOption, type RelationshipTargetType } from './relationships';
import { loadRelationshipTargetOptions } from './relationshipEffects';
import { submitGenericRelationship } from './submitGenericRelationship';
import type { Relationship } from './types';

const { Title, Text, Paragraph } = Typography;

export function EntityRelationsPanel({ projectId, entityType, entityId, entityName }: { projectId: string; entityType: RelationshipTargetType; entityId: string; entityName: string }) {
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [targetOptions, setTargetOptions] = useState<RelationshipTargetOption[]>([]);
  const [targetType, setTargetType] = useState<RelationshipTargetType>('character');
  const [targetId, setTargetId] = useState<string>();
  const [relationType, setRelationType] = useState('family');
  const [relationLabel, setRelationLabel] = useState('');
  const [direction, setDirection] = useState<RelationshipDirectionInput>('from_current');
  const [description, setDescription] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [canonStatus, setCanonStatus] = useState('draft');
  const [strength, setStrength] = useState<number>(50);
  const [typeFilter, setTypeFilter] = useState<RelationshipTargetType | 'all'>('all');
  const [canonFilter, setCanonFilter] = useState<string>('all');
  const [searchText, setSearchText] = useState('');
  const [groupByType, setGroupByType] = useState(false);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const unsavedGuard = useUnsavedChangesGuard();
  const [relationshipError, setRelationshipError] = useState<string>();
  const [targetError, setTargetError] = useState<string>();
  const [targetsLoading, setTargetsLoading] = useState(false);
  const relationshipQuery = useRef(createEntityQuery()).current;
  const targetQuery = useRef(createEntityQuery()).current;
  const currentTargetType = useRef(targetType);
  currentTargetType.current = targetType;


  const refreshRelationships = useCallback(async () => {
    if (!isPersistedEntityId(entityId)) {
      setRelationships([]);
      setLoading(false);
      return;
    }
    await relationshipQuery.run((cancelled) => loadAllRelationships(projectId, { entityType, entityId }, cancelled), {
      loading: setLoading, error: setRelationshipError,
      data: (next) => setRelationships(next.filter((relationship) => isPersistedEntityId(relationship.sourceId) && isPersistedEntityId(relationship.targetId)
        && ((relationship.sourceType === entityType && relationship.sourceId === entityId) || (relationship.targetType === entityType && relationship.targetId === entityId)))),
    });
  }, [entityId, entityType, projectId, relationshipQuery]);

  const refreshTargets = useCallback(async () => {
    if (!isPersistedEntityId(entityId)) return;
    await targetQuery.run(() => loadRelationshipTargetOptions(projectId), {
      loading: setTargetsLoading, error: setTargetError,
      data: (options) => {
        setTargetOptions(options);
        // A retry must not overwrite an in-progress relationship draft.
        setTargetId((current) => current ?? options.find((option) => option.type === currentTargetType.current && !(option.type === entityType && option.id === entityId))?.id);
      },
    });
  }, [entityId, entityType, projectId, targetQuery]);

  useEffect(() => {
    setTargetOptions([]);
    setTargetId(undefined);
    refreshTargets();
    return () => targetQuery.invalidate();
  }, [refreshTargets, targetQuery]);

  useEffect(() => {
    setRelationships([]);
    refreshRelationships();
    return () => relationshipQuery.invalidate();
  }, [refreshRelationships, relationshipQuery]);

  const optionByKey = new Map(targetOptions.map((option) => [`${option.type}:${option.id}`, option]));
  const targetRelationTypes = relationshipTypeOptionsFor(targetType);
  const selectableTargets = targetOptions.filter((option) => option.type === targetType && !(option.type === entityType && option.id === entityId));
  const relationshipRows = relationships.map((relationship) => relationshipDisplayModel(relationship, entityType, entityId, entityName, optionByKey));
  const filteredRows = relationshipRows.filter((row) => {
    const matchType = typeFilter === 'all' || row.otherType === typeFilter;
    const matchCanon = canonFilter === 'all' || row.relationship.canonStatus === canonFilter;
    const haystack = [row.otherName, row.otherTypeLabel, row.relationTypeLabel, row.directionLabel, row.description, row.timeRange, row.canonLabel].join(' ').toLowerCase();
    const matchSearch = !searchText.trim() || haystack.includes(searchText.trim().toLowerCase());
    return matchType && matchCanon && matchSearch;
  });
  const groupedRows = groupByType ? groupRowsByType(filteredRows) : [['全部关系', filteredRows] as const];
  const selectedDedicatedRoute = dedicatedRelationshipRouteFor(entityType, targetType);
  const dedicatedRouteMessage = selectedDedicatedRoute?.message ?? '';
  const saveRelationshipDisabled = !targetId || !relationType.trim() || Boolean(selectedDedicatedRoute);
  const currentCount = relationships.filter((relationship) => relationship.isCurrent).length;
  const draftCount = relationships.filter((relationship) => relationship.canonStatus === 'draft').length;
  const confirmedCount = relationships.filter((relationship) => relationship.canonStatus === 'confirmed').length;
  const archivedCount = relationships.filter((relationship) => relationship.canonStatus === 'archived').length;

  function handleTargetTypeChange(nextType: RelationshipTargetType) {
    setTargetType(nextType);
    const nextOptions = relationshipTypeOptionsFor(nextType);
    setRelationType(nextOptions[0]?.value ?? 'related_to');
    const first = targetOptions.find((option) => option.type === nextType && !(option.type === entityType && option.id === entityId));
    setTargetId(first?.id);
  }

  function resetCreateForm() {
    setDescription('');
    setRelationLabel('');
    setStartsAt('');
    setEndsAt('');
    setCanonStatus('draft');
    setDirection('from_current');
    setStrength(50);
  }

  function openCreateSheet() {
    resetCreateForm();
    unsavedGuard.resetDirty('relationship');
    setSheetVisible(true);
  }

  function closeCreateSheet() {
    unsavedGuard.guard('relationship', () => setSheetVisible(false));
  }

  function markRelationshipDirty() {
    unsavedGuard.markDirty('relationship');
  }

  async function handleCreateRelationship() {
    if (!isPersistedEntityId(entityId) || !isPersistedEntityId(targetId) || !relationType.trim()) {
      Notification.error({ title: t('messages.createFailed'), content: '请选择目标对象和关系类型' });
      return;
    }
    if (selectedDedicatedRoute) {
      Notification.warning({ title: '请使用专用面板', content: dedicatedRouteMessage });
      return;
    }
    setSaving(true);
    try {
      await submitGenericRelationship(projectId, { entityType, entityId, targetType, targetId, relationType, label: relationLabel, direction, description, startsAt, endsAt, canonStatus, strength }, createRelationship);
      resetCreateForm();
      unsavedGuard.resetDirty('relationship');
      setSheetVisible(false);
      await refreshRelationships();
      Notification.success({ title: t('messages.saveSuccess') });
    } catch (error) {
      Notification.error({ title: t('messages.createFailed'), content: String((error as Error).message ?? error) });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteRelationship(relationshipId: string) {
    try {
      await deleteRelationship(projectId, relationshipId);
      setRelationships((current) => current.filter((relationship) => relationship.id !== relationshipId));
      Notification.success({ title: t('messages.deleteSuccess') });
    } catch (error) {
      Notification.error({ title: t('messages.deleteFailed'), content: String((error as Error).message ?? error) });
    }
  }

  return <section style={{ width: '100%', padding: '2px 0 14px' }}>
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
      <div>
        <Title heading={5} style={{ margin: 0 }}>关系</Title>
        <Text type="tertiary" size="small">{entityName} 的通用关系列表；成员、规则、势力等专用关系在下方对应面板管理。</Text>
      </div>
      <Button size="small" theme="solid" type="primary" icon={<IconPlus />} onClick={openCreateSheet}>新增关系</Button>
    </div>

    <Card style={{ borderRadius: 'var(--spirit-radius-paper)', marginBottom: 12 }} bodyStyle={{ padding: 12 }}>
      <Space wrap spacing={8} style={{ rowGap: 8 }}>
        <Text strong>共 {relationships.length} 条关联</Text>
        <Tag color="green" size="small">当前有效 {currentCount}</Tag>
        <StatusTag status="draft" label={`草稿 ${draftCount}`} />
        <StatusTag status="confirmed" label={`已确认 ${confirmedCount}`} />
        <StatusTag status="archived" label={`已归档 ${archivedCount}`} />
        {relationshipTargetTypes.map((type) => {
          const count = relationshipRows.filter((row) => row.otherType === type.value).length;
          return count > 0 ? <Tag key={type.value} size="small">{type.label} {count}</Tag> : null;
        })}
      </Space>
    </Card>

    <Card style={{ borderRadius: 'var(--spirit-radius-paper)', marginBottom: 12 }} bodyStyle={{ padding: 12 }}>
      <Space wrap spacing={8} style={{ width: '100%', rowGap: 8 }}>
        <Select value={typeFilter} onChange={(value) => setTypeFilter(value as RelationshipTargetType | 'all')} style={{ width: 150 }}>
          <Select.Option value="all">全部类型</Select.Option>
          {relationshipTargetTypes.map((type) => <Select.Option key={type.value} value={type.value}>{type.label}</Select.Option>)}
        </Select>
        <Select value={canonFilter} onChange={(value) => setCanonFilter(value as string)} style={{ width: 150 }}>
          <Select.Option value="all">全部正史状态</Select.Option>
          <Select.Option value="draft">草稿</Select.Option>
          <Select.Option value="confirmed">已确认</Select.Option>
          <Select.Option value="archived">已归档</Select.Option>
        </Select>
        <Input prefix={<IconSearch />} value={searchText} onChange={setSearchText} placeholder="搜索对象、关系或说明" style={{ width: 220 }} />
        <Button size="small" theme={groupByType ? 'solid' : 'light'} type={groupByType ? 'primary' : 'tertiary'} onClick={() => setGroupByType((value) => !value)}>按类型分组</Button>
      </Space>
    </Card>

    {relationshipError ? <div role="alert"><Text type="danger">关系加载失败：{relationshipError}</Text><Button onClick={() => refreshRelationships()}>重试</Button></div> : null}
    {targetError ? <div role="alert"><Text type="danger">关系对象加载失败：{targetError}</Text><Button loading={targetsLoading} onClick={() => refreshTargets()}>重试对象加载</Button></div> : null}
    {loading && relationships.length === 0 ? <Skeleton placeholder={<Skeleton.Paragraph rows={4} />} loading /> : filteredRows.length === 0 ? <Empty title="暂无通用关系" description="可通过新增关系记录当前实体与其他对象的通用关系。" image={<IllustrationNoContent style={{ width: 120, height: 120 }} />} darkModeImage={<IllustrationNoContentDark style={{ width: 120, height: 120 }} />} /> : <div style={{ display: 'grid', gap: 12 }}>
      {groupedRows.map(([groupTitle, rows]) => rows.length > 0 ? <div key={groupTitle} style={{ display: 'grid', gap: 10 }}>
        {groupByType ? <Text strong>{groupTitle}</Text> : null}
        {rows.map((row) => <div key={row.relationship.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 12, alignItems: 'start', padding: 12, border: '1px solid var(--semi-color-border)', borderRadius: 'var(--spirit-radius-paper)', background: 'var(--semi-color-bg-0)' }}>
          <div style={{ minWidth: 0 }}>
            <Space wrap spacing={6} style={{ rowGap: 6 }}>
              <Tag color="blue" size="small">{row.relationTypeLabel}</Tag>
              <Tag size="small">通用关系</Tag>
              <Tag size="small">{row.directionLabel}</Tag>
              <Tag size="small">{row.otherTypeLabel}：{row.otherName}</Tag>
              <Tag size="small">{row.currentLabel}</Tag>
              {row.relationship.strength !== null && row.relationship.strength !== undefined ? <Tag size="small">强度 {row.relationship.strength}</Tag> : null}
              <StatusTag status={row.relationship.canonStatus} />
            </Space>
            {row.timeRange ? <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 6 }}>{row.timeRange}</Text> : null}
            {row.description ? <Paragraph ellipsis={{ rows: 2, showTooltip: true }} style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{row.description}</Paragraph> : null}
          </div>
          <Popconfirm title={t('modules.deleteTitle')} content={t('modules.deleteContent')} onConfirm={() => handleDeleteRelationship(row.relationship.id)}>
            <Button icon={<IconDelete />} type="danger" theme="borderless" aria-label={`删除关系 ${row.otherName}`} />
          </Popconfirm>
        </div>)}
      </div> : null)}
    </div>}

    <EditorDialog title="新增通用关系" visible={sheetVisible} onCancel={closeCreateSheet} size="standard" footer={<div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><Button onClick={closeCreateSheet}>{t('actions.cancel')}</Button><Button theme="solid" type="primary" loading={saving} disabled={saveRelationshipDisabled} title={saveRelationshipDisabled ? (selectedDedicatedRoute ? dedicatedRouteMessage : '请先选择目标对象和关系类型') : undefined} onClick={handleCreateRelationship}>{t('actions.save')}</Button></div>}>
      <Space vertical align="start" spacing={14} style={{ width: '100%' }}>
        <Text type="tertiary">当前实体：{entityName} · {entityTypeLabel(entityType)}</Text>
        <Select value={targetType} onChange={(value) => { markRelationshipDirty(); handleTargetTypeChange(value as RelationshipTargetType); }} style={{ width: '100%' }}>
          {relationshipTargetTypes.map((type) => <Select.Option key={type.value} value={type.value}>{type.label}</Select.Option>)}
        </Select>
        <Select value={targetId} placeholder="选择目标对象" onChange={(value) => { markRelationshipDirty(); setTargetId(value as string); }} filter style={{ width: '100%' }}>
          {selectableTargets.map((option) => <Select.Option key={`${option.type}:${option.id}`} value={option.id}>{option.label}{option.summary ? ` · ${option.summary}` : ''}</Select.Option>)}
        </Select>
        <Select value={direction} onChange={(value) => { markRelationshipDirty(); setDirection(value as RelationshipDirectionInput); }} style={{ width: '100%' }}>
          <Select.Option value="from_current">{entityName} → 目标</Select.Option>
          <Select.Option value="to_current">目标 → {entityName}</Select.Option>
          <Select.Option value="bidirectional">双向</Select.Option>
        </Select>
        {selectedDedicatedRoute ? <Card style={{ width: '100%', borderRadius: 'var(--spirit-radius-paper)', borderColor: 'var(--semi-color-warning-light-default)', background: 'var(--semi-color-warning-light-default)' }} bodyStyle={{ padding: 12 }}>
          <Text strong style={{ display: 'block', marginBottom: 4 }}>请改用专用关系面板</Text>
          <Text size="small">{dedicatedRouteMessage}</Text>
        </Card> : null}
        <Select value={relationType} onChange={(value) => { markRelationshipDirty(); setRelationType(value as string); }} placeholder="关系类型" style={{ width: '100%' }}>
          {targetRelationTypes.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}
        </Select>
        <div style={{ width: '100%' }}>
          <Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 6 }}>强度：{strength}</Text>
          <Input value={String(strength)} onChange={(value) => { markRelationshipDirty(); setStrength(Math.max(0, Math.min(100, Number(value) || 0))); }} placeholder="0-100" />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, width: '100%' }}>
          <Input value={startsAt} onChange={(value) => { markRelationshipDirty(); setStartsAt(value); }} placeholder="开始阶段 / 章节（可选）" />
          <Input value={endsAt} onChange={(value) => { markRelationshipDirty(); setEndsAt(value); }} placeholder="结束阶段 / 章节（可选）" />
        </div>
        <Input aria-label="具体关系称呼" value={relationLabel} onChange={(value) => { markRelationshipDirty(); setRelationLabel(value); }} placeholder="具体关系称呼，例如雇主与运货人" style={{ width: '100%' }} />
        <Input value={description} onChange={(value) => { markRelationshipDirty(); setDescription(value); }} placeholder="说明：这段关系为什么重要？" style={{ width: '100%' }} />
        <Select value={canonStatus} onChange={(value) => { markRelationshipDirty(); setCanonStatus(value as string); }} style={{ width: '100%' }}>
          <Select.Option value="draft">草稿</Select.Option>
          <Select.Option value="confirmed">已确认</Select.Option>
          <Select.Option value="archived">已归档</Select.Option>
        </Select>
      </Space>
    </EditorDialog>
  </section>;
}
