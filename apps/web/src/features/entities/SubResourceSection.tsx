import { EditorDialog } from '../../shared/ui/workbench/EditorDialog';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Form, Notification, Popconfirm, Select, Skeleton, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconEdit, IconPlus } from '@douyinfe/semi-icons';
import { t } from '../../shared/i18n';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import { displayLookupValue, formatDate, isPersistedEntityId, type SelectOption, type SubResourceConfig, type SubResourceRecord } from './model';
import { createEntityQuery } from './entityQuery';
import { deleteSubResource, listSubResources, loadSubResourceLookupOptions, saveSubResource } from './subResourceEffects';
import { locationLifecycleLabel } from './locationFields';
import { LocationDanger } from './LocationDanger';

const { Title, Text, Paragraph } = Typography;
import type { SemiFormApi as FormApi } from '../../shared/ui/forms/formTypes';

type SubResourceSnapshot = { data?: SubResourceRecord[]; isPending: boolean; error: Error | null; refetch: () => Promise<unknown>; onChange: () => Promise<unknown> };

export function SubResourceSections({ projectId, parentId, configs, snapshots, onChanged }: { projectId: string; parentId: string; configs: SubResourceConfig[]; snapshots?: ReadonlyMap<string, SubResourceSnapshot>; onChanged?: () => void }) {
  if (!isPersistedEntityId(parentId) || configs.length === 0) return null;
  return <div style={{ display: 'grid', gap: 'var(--spirit-section-gap)' }}>{configs.map((config) => <SubResourceSection key={JSON.stringify([projectId, parentId, config.kind])} projectId={projectId} parentId={parentId} config={config} snapshot={snapshots?.get(config.kind)} onChanged={onChanged} />)}</div>;
}

function SubResourceSection({ projectId, parentId, config, snapshot, onChanged }: { projectId: string; parentId: string; config: SubResourceConfig; snapshot?: SubResourceSnapshot; onChanged?: () => void }) {
  const [localItems, setItems] = useState<SubResourceRecord[]>([]);
  const [localLoading, setLoading] = useState(true);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingItem, setEditingItem] = useState<SubResourceRecord>();
  const [formApi, setFormApi] = useState<FormApi>();
  const [lookupOptions, setLookupOptions] = useState<Record<string, SelectOption[]>>({});
  const unsavedGuard = useUnsavedChangesGuard();
  const [localError, setLoadError] = useState<string>();
  const [lookupError, setLookupError] = useState<string>();
  const [lookupLoading, setLookupLoading] = useState(false);
  const itemQuery = useRef(createEntityQuery()).current;
  const lookupQuery = useRef(createEntityQuery()).current;
  const externalRefetch = snapshot?.refetch;
  const items = snapshot ? snapshot.data ?? [] : localItems;
  const loading = snapshot ? snapshot.isPending : localLoading;
  const loadError = snapshot ? snapshot.error?.message : localError;

  const refresh = useCallback(async () => {
    if (externalRefetch) {
      await externalRefetch();
      return;
    }
    if (!isPersistedEntityId(parentId)) {
      setItems([]);
      setLoading(false);
      return;
    }
    await itemQuery.run(() => listSubResources(projectId, parentId, config), {
      loading: setLoading, error: setLoadError, data: setItems,
    });
  }, [config, externalRefetch, parentId, projectId, itemQuery]);

  useEffect(() => {
    if (externalRefetch) return;
    refresh();
    return () => itemQuery.invalidate();
  }, [externalRefetch, refresh, itemQuery]);

  const refreshLookups = useCallback(async () => {
    await lookupQuery.run(() => loadSubResourceLookupOptions(projectId), {
      loading: setLookupLoading, error: setLookupError, data: setLookupOptions,
    });
  }, [projectId, lookupQuery]);

  useEffect(() => {
    refreshLookups();
    return () => lookupQuery.invalidate();
  }, [refreshLookups, lookupQuery]);

  function openCreate() {
    setEditingItem({ id: `local-${Date.now()}`, title: config.title, fields: { ...(config.defaults ?? {}) } });
    setSheetVisible(true);
  }

  function openEdit(item: SubResourceRecord) {
    setEditingItem(item);
    setSheetVisible(true);
  }

  function closeSheet() {
    unsavedGuard.guard(config.kind, () => {
      setSheetVisible(false);
      setEditingItem(undefined);
    });
  }

  function closeSheetAfterSave() {
    unsavedGuard.resetDirty(config.kind);
    setSheetVisible(false);
    setEditingItem(undefined);
  }

  async function handleSave() {
    if (!formApi) return;
    let values: Record<string, unknown>;
    try {
      values = await formApi.validate() as Record<string, unknown>;
    } catch {
      return;
    }
    setSaving(true);
    try {
      const saved = await saveSubResource(projectId, parentId, config, editingItem, values);
      if (!snapshot) setItems((current) => current.some((item) => item.id === saved.id) ? current.map((item) => item.id === saved.id ? saved : item) : [saved, ...current]);
      Notification.success({ title: t('messages.saveSuccess') });
      closeSheetAfterSave();
      onChanged?.();
      if (snapshot) void snapshot.onChange();
      else void refresh();
    } catch (error) {
      Notification.error({ title: t('messages.updateFailed'), content: String((error as Error).message ?? error) });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: SubResourceRecord) {
    try {
      await deleteSubResource(projectId, parentId, config, item.id);
      if (!snapshot) setItems((current) => current.filter((currentItem) => currentItem.id !== item.id));
      Notification.success({ title: t('messages.deleteSuccess') });
      onChanged?.();
      if (snapshot) void snapshot.onChange();
    } catch (error) {
      Notification.error({ title: t('messages.deleteFailed'), content: String((error as Error).message ?? error) });
    }
  }

  return <section className="spirit-subresource-section" style={{ width: '100%', padding: 'var(--spirit-space-1) 0 var(--spirit-space-4)', borderBottom: '1px solid var(--semi-color-border)' }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--spirit-space-3)', marginBottom: 'var(--spirit-space-3)' }}>
      <Title heading={5} style={{ margin: '0' }}>{config.title}</Title>
      <Button size="small" theme="light" type="primary" icon={<IconPlus aria-hidden="true" />} onClick={openCreate}>{config.addLabel}</Button>
    </div>
    {loadError ? <div role="alert"><Text type="danger">{config.title}加载失败：{loadError}</Text><Button onClick={() => refresh()}>重试</Button></div> : null}
    {lookupError ? <div role="alert"><Text type="danger">关联对象加载失败：{lookupError}</Text><Button loading={lookupLoading} onClick={() => refreshLookups()}>重试对象加载</Button></div> : null}
    {loading && items.length === 0 ? <Skeleton placeholder={<Skeleton.Paragraph rows={3} />} loading /> : items.length === 0 ? (loadError ? null : <Text type="tertiary">{config.kind === 'locationStates' ? '记录章节或阶段中的控制者、危险度和环境变化。' : `暂无${config.title}`}</Text>) : config.kind === 'characterStates' || config.kind === 'locationStates' ? <EntityStateTimeline items={items} config={config} lookupOptions={lookupOptions} onEdit={openEdit} onDelete={handleDelete} /> : <div style={{ display: 'grid', gap: 'var(--spirit-space-3)' }}>
      {items.map((item) => <div key={item.id} className="spirit-subresource-record" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 'var(--spirit-space-3)', alignItems: 'start', padding: 'var(--spirit-space-3)', border: '1px solid var(--semi-color-border)', borderRadius: 'var(--spirit-radius-paper)', background: 'var(--semi-color-bg-0)' }}>
        <div style={{ minWidth: 0 }}>
          <Space wrap style={{ gap: 'var(--spirit-space-2)', rowGap: 'var(--spirit-space-2)' }}>
            <Text strong>{displayLookupValue(config.titleField, item.title, lookupOptions)}</Text>
            {item.meta ? <Tag size="small">{item.meta}</Tag> : null}
            {item.updatedAt ? <Tag size="small">{formatDate(item.updatedAt)}</Tag> : null}
          </Space>
          {item.summary ? <Paragraph ellipsis={{ rows: 2, showTooltip: true }} style={{ margin: 'var(--spirit-space-2) 0 0', whiteSpace: 'pre-wrap' }}>{item.summary}</Paragraph> : null}
        </div>
        <Space>
          <Button icon={<IconEdit />} theme="borderless" aria-label={`编辑${config.title} ${displayLookupValue(config.titleField, item.title, lookupOptions)}`} onClick={() => openEdit(item)} />
          <Popconfirm title={t('modules.deleteTitle')} content={t('modules.deleteContent')} onConfirm={() => handleDelete(item)}><Button icon={<IconDelete />} type="danger" theme="borderless" aria-label={`删除${config.title} ${displayLookupValue(config.titleField, item.title, lookupOptions)}`} /></Popconfirm>
        </Space>
      </div>)}
    </div>}
    <EditorDialog title={editingItem?.id.startsWith('local-') ? config.addLabel : `编辑${config.title}`} visible={sheetVisible} onCancel={closeSheet} size="standard" footer={<div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--spirit-space-2)' }}><Button onClick={closeSheet}>{t('actions.cancel')}</Button><Button theme="solid" type="primary" loading={saving} onClick={handleSave}>{t('actions.save')}</Button></div>}>
      {editingItem ? <Form key={editingItem.id} initValues={editingItem.fields} getFormApi={setFormApi} labelPosition="top" onValueChange={() => unsavedGuard.markDirty(config.kind)}><SubResourceForm config={config} lookupOptions={lookupOptions} /></Form> : null}
    </EditorDialog>
  </section>;
}

function EntityStateTimeline({ items, config, lookupOptions, onEdit, onDelete }: { items: SubResourceRecord[]; config: SubResourceConfig; lookupOptions: Record<string, SelectOption[]>; onEdit: (item: SubResourceRecord) => void; onDelete: (item: SubResourceRecord) => void }) {
  const isLocation = config.kind === 'locationStates';
  const sorted = isLocation ? [...items].reverse() : [...items].sort((a, b) => Number(b.fields.orderIndex ?? 0) - Number(a.fields.orderIndex ?? 0));
  return <div className="spirit-character-state-timeline paper-list paper-list--sections">
    {sorted.map((item, index) => <article key={item.id} className="spirit-character-state-node paper-list paper-list--records" data-current={index === 0}>
      <span className="spirit-character-state-node__line" aria-hidden="true" />
      <div className="spirit-character-state-node__card paper-card paper-card--flat paper-card--inset">
        <div className="spirit-character-state-node__head paper-header paper-list--sections">
          <Space wrap style={{ gap: 'var(--spirit-space-2)', rowGap: 'var(--spirit-space-2)' }}>
            <Text strong>{displayLookupValue(config.titleField, item.title, lookupOptions)}</Text>
            {index === 0 ? <Tag size="small" color={isLocation ? 'amber' : 'green'}>当前</Tag> : null}
            {item.fields.chapterId ? <Tag size="small">{displayLookupValue('chapterId', item.fields.chapterId, lookupOptions)}</Tag> : null}
          </Space>
          <Space>
            <Button icon={<IconEdit />} theme="borderless" aria-label={`编辑${config.title} ${displayLookupValue(config.titleField, item.title, lookupOptions)}`} onClick={() => onEdit(item)} />
            <Popconfirm title={t('modules.deleteTitle')} content={t('modules.deleteContent')} onConfirm={() => onDelete(item)}><Button icon={<IconDelete />} type="danger" theme="borderless" aria-label={`删除${config.title} ${displayLookupValue(config.titleField, item.title, lookupOptions)}`} /></Popconfirm>
          </Space>
        </div>
        {isLocation ? <LocationStateFacts fields={item.fields} /> : <><div className="spirit-character-state-node__facts paper-meta-row paper-list--sections">
          <span>{subValue('位置', item.fields.location)}</span>
          <span>{subValue('情绪', item.fields.emotionalState)}</span>
          <span>{subValue('目标', item.fields.goal)}</span>
        </div>
        {!isEmptySubValue(item.fields.knownSecrets) ? <Text className="spirit-character-state-node__secrets" type="tertiary">已知秘密：{String(item.fields.knownSecrets)}</Text> : null}</>}
      </div>
    </article>)}
  </div>;
}

function LocationStateFacts({ fields }: { fields: SubResourceRecord['fields'] }) {
  return <>
    <dl className="spirit-location-state-facts paper-meta-row">
      <div><dt>存续</dt><dd className="paper-list--fields">{locationLifecycleLabel(fields.lifecycleStatus) || '—'}</dd></div>
      <div><dt>危险</dt><dd className="paper-list--fields"><LocationDanger value={fields.dangerLevel} /></dd></div>
      <div><dt>控制情况</dt><dd className="paper-list--fields">{isEmptySubValue(fields.controlSummary) ? '—' : String(fields.controlSummary)}</dd></div>
    </dl>
    {(['eventSummary', 'environmentChanges', 'stateNote'] as const).map((key, index) => !isEmptySubValue(fields[key]) ? <Text key={key} className="spirit-character-state-node__secrets" type="tertiary">{subValue(['事件摘要', '环境变化', '状态备注'][index], fields[key])}</Text> : null)}
  </>;
}

function subValue(label: string, value: unknown) {
  return `${label}：${isEmptySubValue(value) ? '—' : String(value)}`;
}

function isEmptySubValue(value: unknown) {
  return value === undefined || value === null || value === '';
}

function SubResourceForm({ config, lookupOptions }: { config: SubResourceConfig; lookupOptions: Record<string, SelectOption[]> }) {
  return <div className="spirit-form-grid paper-form-grid">
    {config.fields.map((field) => {
      const rules = config.requiredFields?.includes(field.key) ? [{ required: true, message: `请填写${field.label}` }] : undefined;
      if (config.booleanFields?.includes(field.key)) return <Form.Switch key={field.key} field={field.key} label={field.label} />;
      if (config.numberFields?.includes(field.key)) return <Form.InputNumber key={field.key} field={field.key} label={field.label} style={{ width: '100%' }} rules={rules} />;
      if (lookupOptions[field.key]) return <Form.Select key={field.key} field={field.key} label={field.label} placeholder="请选择" showClear style={{ width: '100%' }} rules={rules}>{lookupOptions[field.key].map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>;
      if (field.long || config.longFields?.includes(field.key)) return <Form.TextArea key={field.key} field={field.key} label={field.label} autosize={{ minRows: 3, maxRows: 8 }} style={{ gridColumn: '1 / -1' }} rules={rules} />;
      return <Form.Input key={field.key} field={field.key} label={field.label} rules={rules} />;
    })}
  </div>;
}
