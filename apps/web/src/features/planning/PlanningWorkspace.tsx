import { EditorDialog } from '../../shared/ui/workbench/EditorDialog';
import './planningPaper.css';
import { useState } from 'react';
import { formatDate as formatSharedDate } from '../../shared/i18n/formatDate';
import { Button, Form, Popconfirm, Select, Skeleton, Space, Switch, Tag, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconEdit, IconPlus } from '@douyinfe/semi-icons';
import { StatusTag } from '../../shared/ui/StatusTag';
import { statusLabel, statusOptions } from '../../shared/i18n/status';
import { noVolumeId, usePlanningWorkspace } from './usePlanningWorkspace';
import type { ChapterPlan, ChapterPlanInput, Volume, VolumeInput } from './types';

const { Title, Text, Paragraph } = Typography;
type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];
const planStatusOptions = statusOptions(['planned', 'confirmed', 'archived'] as const);
export function PlanningWorkspace({ projectId, onChaptersChanged }: { projectId: string; onChaptersChanged?: () => void | Promise<void> }) {
  const [volumeFormApi, setVolumeFormApi] = useState<FormApi>();
  const [planFormApi, setPlanFormApi] = useState<FormApi>();
  const { volumes, plans, selectedVolumeId, includeArchived, loading, plansLoading, editingVolume, setEditingVolume, editingPlan, setEditingPlan, saving, unsavedGuard, volumeError, planError, selectedVolume, selectedPlan, nextVolumeOrderIndex, nextPlanOrderIndex, changeDetail, refreshVolumes, refreshPlans, saveVolume, savePlan, handleDeleteVolume, mutatePlan } = usePlanningWorkspace({ projectId, volumeFormApi, planFormApi, normalizeVolumeInput, normalizePlanInput, onChaptersChanged });

  return <div className="planning-workspace spirit-planning-workspace">
    <section className="spirit-module-head spirit-planning-head">
      <div className="spirit-module-head__copy">
        <span className="spirit-module-head__kicker">谋篇立卷</span>
        <Title heading={3} className="spirit-module-head__title" style={{ margin: '0' }}>卷章规划</Title>
        <Text type="tertiary" className="spirit-module-head__description">把故事铺成分卷与章节计划，整理目标、大纲和约束，再将准备好的计划创建为章节。</Text>
      </div>
      <Space className="spirit-module-head__actions spirit-planning-actions">
        <Switch aria-label="显示归档计划" checked={includeArchived} onChange={(value) => changeDetail({ includeArchived: value })} />
        <Text type="tertiary">显示归档计划</Text>
        <Button theme="solid" type="primary" icon={<IconPlus />} onClick={() => setEditingPlan({ mode: 'create' })}>新增章节计划</Button>
      </Space>
    </section>
    <div className="spirit-module-note">先选择分卷，再整理章节计划。计划准备好后，可将它创建为正式章节。</div>

    <div className="planning-workspace__grid spirit-planning-layout">
      <aside className="planning-workspace__card spirit-planning-paper spirit-planning-volume-paper">
        <div className="spirit-planning-paper__head">
          <Title heading={5} style={{ margin: '0' }}>分卷 / 故事单元</Title>
          <Button size="small" icon={<IconPlus />} theme="light" type="primary" onClick={() => setEditingVolume({ mode: 'create' })}>新增</Button>
        </div>
        {volumeError ? <div role="alert"><Text type="danger">分卷加载失败：{volumeError}</Text><Button onClick={() => refreshVolumes()}>重试</Button></div> : null}
        {loading && volumes.length === 0 ? <Skeleton placeholder={<Skeleton.Paragraph rows={6} />} loading /> : <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spirit-space-2)' }}>
          <button type="button" className="spirit-volume-row" aria-pressed={selectedVolumeId === noVolumeId} onClick={() => changeDetail({ volumeId: noVolumeId, planId: undefined })} style={volumeButtonStyle(selectedVolumeId === noVolumeId)}>
            <Text strong>未分卷计划</Text>
            <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 'var(--spirit-space-1)' }}>尚未归属到故事单元</Text>
          </button>
          {volumes.map((volume) => <div key={volume.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 'var(--spirit-space-2)', alignItems: 'start' }}>
            <button type="button" className="spirit-volume-row" aria-pressed={volume.id === selectedVolumeId} onClick={() => changeDetail({ volumeId: volume.id, planId: undefined })} style={volumeButtonStyle(volume.id === selectedVolumeId)}>
              <Text strong ellipsis={{ showTooltip: true }}>{volume.title}</Text>
              <Space style={{ gap: 'var(--spirit-space-1)', marginTop: 'var(--spirit-space-2)' }}>
                <Tag size="small">#{volume.orderIndex}</Tag>
                {volume.status ? <StatusTag status={volume.status} /> : null}
              </Space>
              <Text type="tertiary" size="small" ellipsis={{ showTooltip: true }} style={{ display: 'block', marginTop: 'var(--spirit-space-2)' }}>{volume.goal || volume.summary || '未填写目标'}</Text>
            </button>
            <Space vertical style={{ gap: 'var(--spirit-space-1)' }}>
              <Button size="small" icon={<IconEdit />} theme="borderless" aria-label={`编辑分卷 ${volume.title}`} onClick={() => setEditingVolume({ mode: 'edit', volume })} />
              <Popconfirm title="确认删除这个分卷？" content="分卷会被软删除，已有章节计划会保留其历史关联。" onConfirm={() => handleDeleteVolume(volume)}><Button size="small" icon={<IconDelete />} type="danger" theme="borderless" aria-label={`删除分卷 ${volume.title}`} /></Popconfirm>
            </Space>
          </div>)}
        </div>}
      </aside>

      <section className="planning-workspace__card spirit-planning-paper spirit-planning-plan-list-paper">
        <div className="spirit-planning-paper__head spirit-planning-paper__head--stacked">
          <div>
            <Title heading={5} style={{ margin: '0' }}>章节计划</Title>
            <Text type="tertiary" size="small">{selectedVolume ? selectedVolume.title : '未分卷'} · {plans.length} 条</Text>
          </div>
          <Button size="small" icon={<IconPlus />} theme="light" type="primary" onClick={() => setEditingPlan({ mode: 'create' })}>新增</Button>
        </div>
        {planError ? <div role="alert"><Text type="danger">章节计划加载失败：{planError}</Text><Button onClick={() => refreshPlans()}>重试</Button></div> : null}
        {plansLoading && plans.length === 0 ? <Skeleton placeholder={<Skeleton.Paragraph rows={7} />} loading /> : plans.length === 0 ? <EmptyState title="暂无章节计划" description="点击新增章节计划，先记录章节目标和大纲。" /> : <div className="spirit-plan-axis" style={{ display: 'grid', gap: 'var(--spirit-space-3)' }}>
          {plans.map((plan) => <button key={plan.id} type="button" className="spirit-plan-row" aria-pressed={plan.id === selectedPlan?.id} onClick={() => changeDetail({ planId: plan.id })} style={{ textAlign: 'left', padding: 'var(--spirit-space-3)', borderRadius: 'var(--spirit-radius-paper)', border: `1px solid ${plan.id === selectedPlan?.id ? 'var(--semi-color-primary-light-active)' : 'var(--semi-color-border)'}`, background: plan.id === selectedPlan?.id ? 'var(--semi-color-primary-light-default)' : 'var(--semi-color-bg-0)', cursor: 'pointer' }}>
            <Space wrap style={{ gap: 'var(--spirit-space-2)', rowGap: 'var(--spirit-space-2)' }}>
              <Text strong>{plan.title || `计划 #${plan.orderIndex}`}</Text>
              <Tag size="small">#{plan.orderIndex}</Tag>
              <StatusTag status={plan.status} label={statusLabel(plan.status, '')} />
              <StatusTag status={plan.canonStatus} label={statusLabel(plan.canonStatus, '')} />
              {plan.chapterId ? <Tag color="green">已建章节</Tag> : null}
            </Space>
            <Paragraph type={plan.goal || plan.outline ? undefined : 'tertiary'} ellipsis={{ rows: 2, showTooltip: true }} style={{ margin: 'var(--spirit-space-2) 0 0', whiteSpace: 'pre-wrap' }}>{plan.goal || plan.outline || '未填写计划目标'}</Paragraph>
          </button>)}
        </div>}
      </section>

      <main className="planning-workspace__card spirit-planning-paper spirit-planning-detail-paper">
        {!selectedPlan ? <EmptyState title="未选择章节计划" description="从中间列表选择一条计划，或新增计划。" /> : <PlanDetail plan={selectedPlan} volume={volumes.find((volume) => volume.id === selectedPlan.volumeId)} onEdit={() => setEditingPlan({ mode: 'edit', plan: selectedPlan })} onAction={(action) => mutatePlan(selectedPlan, action)} />}
      </main>
    </div>

    <EditorDialog title={editingVolume?.mode === 'create' ? '新增分卷/故事单元' : '编辑分卷/故事单元'} visible={Boolean(editingVolume)} onCancel={() => unsavedGuard.guard('volume', () => setEditingVolume(undefined))} size="standard" footer={<SheetFooter onCancel={() => unsavedGuard.guard('volume', () => setEditingVolume(undefined))} onSave={saveVolume} saving={saving} />}>
      {editingVolume ? <Form disabled={saving} key={editingVolume.mode === 'create' ? 'new-volume' : editingVolume.volume.id} initValues={editingVolume.mode === 'create' ? { orderIndex: nextVolumeOrderIndex, status: 'planned' } : editingVolume.volume} getFormApi={setVolumeFormApi} labelPosition="top" onValueChange={() => unsavedGuard.markDirty('volume')}>
        <Form.Input field="title" label="分卷/故事单元名" rules={[{ required: true, message: '请填写名称' }]} />
        <Form.TextArea field="goal" label="目标" autosize={{ minRows: 3, maxRows: 6 }} />
        <Form.TextArea field="summary" label="简介" autosize={{ minRows: 3, maxRows: 6 }} />
        <div className="spirit-form-grid">
          <Form.InputNumber field="orderIndex" label="排序" style={{ width: '100%' }} />
          <Form.Input field="status" label="状态" />
        </div>
      </Form> : null}
    </EditorDialog>

    <EditorDialog title={editingPlan?.mode === 'create' ? '新增章节计划' : '编辑章节计划'} visible={Boolean(editingPlan)} onCancel={() => unsavedGuard.guard('plan', () => setEditingPlan(undefined))} size="wide" footer={<SheetFooter onCancel={() => unsavedGuard.guard('plan', () => setEditingPlan(undefined))} onSave={savePlan} saving={saving} />}>
      {editingPlan ? <Form disabled={saving} key={editingPlan.mode === 'create' ? `new-plan:${selectedVolumeId}` : editingPlan.plan.id} initValues={editingPlan.mode === 'create' ? { volumeId: selectedVolumeId === noVolumeId ? undefined : selectedVolumeId, status: 'planned', orderIndex: nextPlanOrderIndex } : formPlanValues(editingPlan.plan)} getFormApi={setPlanFormApi} labelPosition="top" onValueChange={() => unsavedGuard.markDirty('plan')}>
        <div className="spirit-form-grid">
          <Form.Input field="title" label="计划标题" />
          <Form.Select field="volumeId" label="所属分卷" showClear placeholder="未分卷" style={{ width: '100%' }}>{volumes.map((volume) => <Select.Option key={volume.id} value={volume.id}>{volume.title}</Select.Option>)}</Form.Select>
        </div>
        <Form.TextArea field="goal" label="章节目标" autosize={{ minRows: 3, maxRows: 6 }} />
        <Form.TextArea field="outline" label="章节大纲" autosize={{ minRows: 4, maxRows: 10 }} />
        <div className="spirit-form-grid spirit-form-grid--three">
          <Form.Input field="pov" label="POV / 视角" />
          <Form.InputNumber field="orderIndex" label="排序" style={{ width: '100%' }} />
          <Form.Select field="status" label="状态" style={{ width: '100%' }}>{planStatusOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
        </div>
        <Form.TextArea field="constraints" label="约束/备注" extraText="可写分点、简短说明或 JSON；留空会清空。" autosize={{ minRows: 3, maxRows: 8 }} />
      </Form> : null}
    </EditorDialog>
  </div>;
}

function PlanDetail({ plan, volume, onEdit, onAction }: { plan: ChapterPlan; volume?: Volume; onEdit: () => void; onAction: (action: 'delete' | 'confirm' | 'archive' | 'restore' | 'createChapter') => void }) {
  return <div className="spirit-plan-detail">
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--spirit-space-4)', alignItems: 'start', marginBottom: 'var(--spirit-space-4)' }}>
      <div>
        <Title heading={4} style={{ margin: '0' }}>{plan.title || `章节计划 #${plan.orderIndex}`}</Title>
        <Space wrap style={{ gap: 'var(--spirit-space-2)', marginTop: 'var(--spirit-space-2)', rowGap: 'var(--spirit-space-2)' }}>
          <Tag>#{plan.orderIndex}</Tag>
          <StatusTag status={plan.status} label={statusLabel(plan.status, '')} />
          <StatusTag status={plan.canonStatus} label={statusLabel(plan.canonStatus, '')} />
          {volume ? <Tag color="blue">{volume.title}</Tag> : <Tag>未分卷</Tag>}
          {plan.chapterId ? <Tag color="green">已创建正式章节</Tag> : null}
        </Space>
      </div>
      <Space wrap>
        <Button icon={<IconEdit />} onClick={onEdit}>编辑</Button>
        <Button theme="light" type="primary" onClick={() => onAction('confirm')} disabled={plan.canonStatus === 'confirmed'}>确认</Button>
        {plan.status === 'archived' || plan.canonStatus === 'archived' ? <Button onClick={() => onAction('restore')}>恢复</Button> : <Button onClick={() => onAction('archive')}>归档</Button>}
        <Button theme="solid" type="primary" onClick={() => onAction('createChapter')} disabled={Boolean(plan.chapterId) || plan.status === 'archived'}>落印化章</Button>
        <Popconfirm title="确认删除这个章节计划？" content="会软删除并归档该计划。" onConfirm={() => onAction('delete')}><Button icon={<IconDelete />} type="danger" theme="borderless">删除</Button></Popconfirm>
      </Space>
    </div>
    <div style={{ display: 'grid', gap: 'var(--spirit-space-4)' }}>
      <InfoBlock label="章节目标" value={plan.goal} />
      <InfoBlock label="章节大纲" value={plan.outline} />
      <InfoBlock label="POV / 视角" value={plan.pov} />
      <InfoBlock label="约束/备注" value={displayValue(plan.constraints)} />
      <InfoBlock label="来源" value={[plan.sourceType, plan.sourceId].filter(Boolean).join(' · ')} />
      <Text type="tertiary" size="small">更新：{formatDate(plan.updatedAt)}</Text>
    </div>
  </div>;
}

function InfoBlock({ label, value }: { label: string; value: unknown }) {
  return <section className="spirit-plan-info" style={{ padding: 'var(--spirit-space-4)', border: '1px solid var(--semi-color-border)', borderRadius: 'var(--spirit-radius-paper)', background: 'var(--semi-color-fill-0)' }}>
    <Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 'var(--spirit-space-2)' }}>{label}</Text>
    <Paragraph type={value ? undefined : 'tertiary'} style={{ margin: '0', whiteSpace: 'pre-wrap' }}>{displayValue(value) || '未填写'}</Paragraph>
  </section>;
}

function EmptyState({ title, description }: { title: string; description: string }) {
  return <div className="spirit-planning-empty"><Text strong>{title}</Text><Text type="tertiary">{description}</Text></div>;
}

function SheetFooter({ onCancel, onSave, saving }: { onCancel: () => void; onSave: () => void; saving: boolean }) {
  return <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--spirit-space-2)' }}><Button onClick={onCancel}>取消</Button><Button theme="solid" type="primary" loading={saving} onClick={onSave}>保存</Button></div>;
}

function volumeButtonStyle(active: boolean): React.CSSProperties {
  return { width: '100%', textAlign: 'left', padding: 'var(--spirit-space-3)', borderRadius: 'var(--spirit-radius-paper)', border: `1px solid ${active ? 'var(--semi-color-primary-light-active)' : 'var(--semi-color-border)'}`, background: active ? 'var(--semi-color-primary-light-default)' : 'var(--semi-color-bg-0)', cursor: 'pointer' };
}

function normalizeVolumeInput(values: Record<string, unknown>, isCreate: boolean): VolumeInput {
  const input: VolumeInput = {
    title: normalizeString(values.title) ?? undefined,
    summary: normalizeString(values.summary),
    goal: normalizeString(values.goal),
    status: normalizeString(values.status),
    orderIndex: typeof values.orderIndex === 'number' ? values.orderIndex : undefined,
  };
  if (!input.title) throw new Error('请填写分卷/故事单元名');
  if (isCreate) {
    if (input.summary === null) delete input.summary;
    if (input.goal === null) delete input.goal;
    if (input.status === null) delete input.status;
  }
  if (input.orderIndex === undefined) delete input.orderIndex;
  return input;
}

function normalizePlanInput(values: Record<string, unknown>, isCreate: boolean, fallbackVolumeId: string | null): ChapterPlanInput {
  const volumeId = isCreate && values.volumeId === undefined ? fallbackVolumeId : normalizeString(values.volumeId) ?? null;
  const input: ChapterPlanInput = {
    volumeId,
    title: normalizeString(values.title),
    goal: normalizeString(values.goal),
    outline: normalizeString(values.outline),
    pov: normalizeString(values.pov),
    constraints: parseStructuredField(values.constraints),
    orderIndex: typeof values.orderIndex === 'number' ? values.orderIndex : undefined,
    status: normalizeString(values.status) ?? undefined,
  };
  if (isCreate) {
    for (const key of ['title', 'goal', 'outline', 'pov', 'constraints'] as const) {
      if (input[key] === null) delete input[key];
    }
    if (input.volumeId === null) delete input.volumeId;
  }
  if (input.orderIndex === undefined) delete input.orderIndex;
  return input;
}

function formPlanValues(plan: ChapterPlan) {
  return { ...plan, constraints: displayValue(plan.constraints) };
}

function normalizeString(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return String(value);
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function parseStructuredField(value: unknown) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return trimmed;
  }
}

function displayValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(displayValue).filter(Boolean).join('、');
  if (typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value);
}

function formatDate(value?: string) {
  return formatSharedDate(value, '');
}
import '../../shared/ui/workbench/workbenchShell.css';
import '../../shared/ui/workbench/formLayout.css';
