import { Button, Form, Popconfirm, Skeleton, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconEdit, IconPlus } from '@douyinfe/semi-icons';
import { EditorDialog } from '../../shared/ui/workbench/EditorDialog';
import { StatusTag } from '../../shared/ui/StatusTag';
import { SceneFieldsForm } from './SceneFieldsForm';
import { useSceneChildSession } from './useSceneChildSession';
import { canonStatusLabel, formatDate, formValues, isDraft, type SceneChildConfig } from './sceneWorkspaceModel';
import type { Scene, SceneProfile } from './types';

const { Title, Text, Paragraph } = Typography;

export function SceneChildSection({ projectId, sceneId, scenes, config, profile, onChanged }: { projectId: string; sceneId: string; scenes: Scene[]; config: SceneChildConfig; profile?: SceneProfile; onChanged: () => void }) {
  const {
    list: { items, loading, loadError, activeId },
    editor: { editingItem, saving, saveError, childLookupOptions, setFormApi, setEditingItem, setChangedFields, setSaveError, unsavedGuard },
    actions: { refresh, saveItem, deleteItem, activateItem, markChanged },
  } = useSceneChildSession({ projectId, sceneId, scenes, config, profile, onChanged });
  return <section style={{ width: '100%', padding: 'var(--spirit-space-1) 0 var(--spirit-space-4)', borderBottom: '1px solid var(--semi-color-border)' }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--spirit-space-3)', marginBottom: 'var(--spirit-space-3)' }}>
      <Title heading={5} style={{ margin: '0' }}>{config.title}</Title>
      <Button size="small" theme="light" type="primary" icon={<IconPlus />} onClick={() => { setSaveError(undefined); setChangedFields(new Set()); setEditingItem({ item: { id: `local-${Date.now()}`, fields: { ...(config.defaults ?? {}) } }, projectId, sceneId, kind: config.kind }); }}>{config.addLabel}</Button>
    </div>
    {loadError ? <div role="alert"><Text type="danger">{loadError}</Text><Button onClick={refresh}>重试{config.title}</Button></div> : null}
    {loading ? <Skeleton placeholder={<Skeleton.Paragraph rows={3} />} loading /> : items.length === 0 ? <Text type="tertiary">暂无 {config.title}</Text> : <div style={{ display: 'grid', gap: 'var(--spirit-space-3)' }}>
      {items.map((item) => <div key={item.id} className="spirit-scene-library-resource" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 'var(--spirit-space-3)', alignItems: 'start', padding: 'var(--spirit-space-3)', border: '1px solid var(--semi-color-border)', borderRadius: 'var(--spirit-radius-paper)', background: 'var(--semi-color-bg-0)' }}>
        <div style={{ minWidth: 0 }}>
          <Space wrap style={{ gap: 'var(--spirit-space-2)', rowGap: 'var(--spirit-space-2)' }}>
            <Text strong>{config.getTitle(item)}</Text>
            {activeId === item.id ? <Tag color="green">当前</Tag> : null}
            {'canonStatus' in item && item.canonStatus ? <StatusTag status={item.canonStatus} label={canonStatusLabel(item.canonStatus)} /> : null}
            <Tag size="small">{formatDate(item.updatedAt)}</Tag>
          </Space>
          {config.getSummary?.(item) ? <Paragraph ellipsis={{ rows: 2, showTooltip: true }} style={{ margin: 'var(--spirit-space-2) 0 0', whiteSpace: 'pre-wrap' }}>{config.getSummary?.(item)}</Paragraph> : null}
        </div>
        <Space>
          {config.canActivate ? <Button size="small" theme={activeId === item.id ? 'solid' : 'light'} type="primary" onClick={() => activateItem(item)} disabled={activeId === item.id}>设为当前</Button> : null}
          <Button icon={<IconEdit />} theme="borderless" aria-label={`编辑${config.title} ${config.getTitle(item)}`} onClick={() => { setSaveError(undefined); setChangedFields(new Set()); setEditingItem({ item, projectId, sceneId, kind: config.kind }); }} />
          <Popconfirm title={`确认删除${config.title}？`} content="删除后会从当前场景移除。" onConfirm={() => deleteItem(item)}><Button icon={<IconDelete />} type="danger" theme="borderless" aria-label={`删除${config.title} ${config.getTitle(item)}`} /></Popconfirm>
        </Space>
      </div>)}
    </div>}
    <EditorDialog title={editingItem && isDraft(editingItem.item) ? config.addLabel : `编辑 ${config.title}`} visible={Boolean(editingItem)} onCancel={() => unsavedGuard.guard(config.kind, () => { setEditingItem(undefined); setChangedFields(new Set()); })} size={config.kind === 'versions' ? 'reading' : 'wide'} footer={<div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--spirit-space-2)' }}><Button onClick={() => unsavedGuard.guard(config.kind, () => { setEditingItem(undefined); setChangedFields(new Set()); })}>取消</Button><Button theme="solid" type="primary" loading={saving} onClick={saveItem}>保存</Button></div>}>
      {editingItem ? <>
        {saveError ? <div role="alert" style={{ marginBottom: 'var(--spirit-space-3)', padding: 'var(--spirit-space-3)', border: '1px solid var(--semi-color-danger)', borderRadius: 'var(--spirit-radius-paper)', background: 'var(--semi-color-danger-light-default)' }}>
          <Text strong type="danger">{saveError.title}</Text>
          <Paragraph style={{ margin: 'var(--spirit-space-2) 0 0', whiteSpace: 'pre-wrap' }}>{saveError.message}</Paragraph>
        </div> : null}
        <Form key={editingItem.formKey ?? editingItem.item.id} initValues={formValues(isDraft(editingItem.item) ? editingItem.item.fields : editingItem.item, config)} getFormApi={setFormApi} labelPosition="top" onValueChange={(_, changedValue) => markChanged(changedValue)}><SceneFieldsForm fields={config.fields} requiredFields={config.requiredFields ?? []} jsonFields={config.jsonFields ?? []} lookupOptions={childLookupOptions} /></Form>
      </> : null}
    </EditorDialog>
  </section>;
}
