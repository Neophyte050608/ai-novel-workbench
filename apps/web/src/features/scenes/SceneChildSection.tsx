import { useRef } from 'react';
import { Button, Popconfirm, Skeleton, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconEdit, IconPlus } from '@douyinfe/semi-icons';
import { InlinePaperEditor } from '../../shared/ui/workbench/InlinePaperEditor';
import { StatusTag } from '../../shared/ui/StatusTag';
import { SceneChildForm } from './SceneChildForm';
import { useSceneChildSession } from './useSceneChildSession';
import { canonStatusLabel, displayValue, formatDate, isDraft, type SceneChild, type SceneChildConfig } from './sceneWorkspaceModel';
import type { Scene, SceneProfile } from './types';

const { Title, Text } = Typography;

export function SceneChildSection({ projectId, sceneId, scenes, config, profile, onChanged }: { projectId: string; sceneId: string; scenes: Scene[]; config: SceneChildConfig; profile?: SceneProfile; onChanged: () => void }) {
  const {
    list: { items, loading, loadError, activeId },
    editor: { editingItem, saving, saveError, childLookupOptions, setFormApi, setEditingItem, setChangedFields, setSaveError, unsavedGuard },
    actions: { refresh, saveItem, deleteItem, activateItem, markChanged, handleLifecycle, actionBusy },
  } = useSceneChildSession({ projectId, sceneId, scenes, config, profile, onChanged });
  const sequence = useRef(0);
  function openEditor(item?: SceneChild) {
    if (!unsavedGuard.confirmDiscard(config.kind)) return;
    unsavedGuard.resetDirty(config.kind);
    setSaveError(undefined);
    setChangedFields(new Set());
    setEditingItem({ item: item ?? { id: `local-${++sequence.current}`, fields: { ...(config.defaults ?? {}) } },
      projectId, sceneId, kind: config.kind, formKey: `${config.kind}-${++sequence.current}` });
  }
  function closeEditor() {
    unsavedGuard.resetDirty(config.kind); setEditingItem(undefined); setChangedFields(new Set());
  }
  const editor = editingItem ? <InlinePaperEditor key={editingItem.formKey ?? editingItem.item.id}
    title={isDraft(editingItem.item) ? config.addLabel : `编辑 ${config.title}`}
    dirty={unsavedGuard.isDirty(config.kind)} saving={saving} error={saveError} onSave={saveItem} onClose={closeEditor}>
    <SceneChildForm editing={editingItem} config={config} lookupOptions={childLookupOptions} setFormApi={setFormApi} onDirty={markChanged} />
  </InlinePaperEditor> : null;
  return <section style={{ width: '100%', padding: 'var(--spirit-space-1) 0 var(--spirit-space-4)', borderBottom: '1px solid var(--semi-color-border)' }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--spirit-space-3)', marginBottom: 'var(--spirit-space-3)' }}>
      <Title heading={5} style={{ margin: '0' }}>{config.title}</Title>
      <Button size="small" theme="light" type="primary" icon={<IconPlus />} onClick={() => openEditor()} disabled={Boolean(editingItem)}>{config.addLabel}</Button>
    </div>
    {loadError ? <div role="alert"><Text type="danger">{loadError}</Text><Button onClick={refresh}>重试{config.title}</Button></div> : null}
    {editor}
    <div hidden={Boolean(editingItem)}>
    {loading ? <Skeleton placeholder={<Skeleton.Paragraph rows={3} />} loading /> : items.length === 0 ? <Text type="tertiary">暂无 {config.title}</Text> : <div style={{ display: 'grid', gap: 'var(--spirit-space-3)' }}>
      {items.map((item) => <div key={item.id} className="spirit-scene-library-resource" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 'var(--spirit-space-3)', alignItems: 'start', padding: 'var(--spirit-space-3)', border: '1px solid var(--semi-color-border)', borderRadius: 'var(--spirit-radius-paper)', background: 'var(--semi-color-bg-0)' }}>
        <div style={{ minWidth: 0 }}>
          <Space wrap style={{ gap: 'var(--spirit-space-2)', rowGap: 'var(--spirit-space-2)' }}>
            <Text strong>{config.getTitle(item)}</Text>
            {activeId === item.id ? <Tag color="green">当前</Tag> : null}
            {'canonStatus' in item && item.canonStatus ? <StatusTag status={item.canonStatus} label={canonStatusLabel(item.canonStatus)} /> : null}
            <Tag size="small">{formatDate(item.updatedAt)}</Tag>
          </Space>
          <SceneChildReading item={item} config={config} />
        </div>
        <Space>
          {config.canActivate ? <Button size="small" theme={activeId === item.id ? 'solid' : 'light'} type="primary" onClick={() => activateItem(item)} disabled={activeId === item.id}>设为当前</Button> : null}
          {'canonStatus' in item && (config.kind === 'summaries' || config.kind === 'handoffs') ? <>
            <Button size="small" disabled={item.canonStatus === 'confirmed' || Boolean(actionBusy)} onClick={() => handleLifecycle(item, 'confirm')}>确认为正史</Button>
            <Button size="small" disabled={Boolean(actionBusy)} onClick={() => handleLifecycle(item, item.canonStatus === 'archived' ? 'restore' : 'archive')}>{item.canonStatus === 'archived' ? '恢复草稿' : '归档'}</Button>
          </> : null}
          <Button icon={<IconEdit />} theme="borderless" aria-label={`编辑${config.title} ${config.getTitle(item)}`} onClick={() => openEditor(item)} />
          <Popconfirm title={`确认删除${config.title}？`} content="删除后会从当前场景移除。" onConfirm={() => deleteItem(item)}><Button icon={<IconDelete />} type="danger" theme="borderless" aria-label={`删除${config.title} ${config.getTitle(item)}`} /></Popconfirm>
        </Space>
      </div>)}
    </div>}
    </div>
  </section>;
}

function SceneChildReading({ item, config }: { item: SceneChild; config: SceneChildConfig }) {
  if (config.kind === 'versions' && 'content' in item) return <div className="spirit-scene-studio-body">{item.content}</div>;
  const fields = config.fields.filter(field => field.long);
  return <dl className="spirit-scene-studio-fields">{fields.map(field => <div key={field.key}>
    <dt>{field.label}</dt><dd>{displayValue((item as unknown as Record<string, unknown>)[field.key]) || '未填写'}</dd>
  </div>)}</dl>;
}
