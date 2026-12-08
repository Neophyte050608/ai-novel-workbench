import { EditorDialog } from '../../shared/ui/workbench/EditorDialog';
import './planningPaper.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatDate as formatSharedDate } from '../../shared/i18n/formatDate';
import { Button, Form, Popconfirm, Skeleton, Space, Switch, Tag, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconEdit, IconPlus } from '@douyinfe/semi-icons';
import { StatusTag } from '../../shared/ui/StatusTag';
import { statusLabel } from '../../shared/i18n/status';
import { noVolumeId, usePlanningWorkspace } from './usePlanningWorkspace';
import type { ChapterPlan, ChapterPlanInput, Volume, VolumeInput } from './types';
import { PlanEditorForm } from './PlanEditorForm';
import { planFormValues } from './planningEditorModel';
import { ReadingField } from '../../shared/ui/book-spirit';
import {
  notifyBookSpiritDraftsChanged,
  notifyBookSpiritHappy,
  publishBookSpiritContext,
  subscribeBookSpiritCommand,
} from '../../shared/book-spirit/bookSpiritBus';
import { listAiDrafts } from '../ai-drafts/api';
import type { GeneratedDraft } from '../ai-drafts/types';
import { PlanningAiDialog } from './PlanningAiDialog';
import { findPendingPlanningDraft, type PlanningAiMode } from './planningGenerationModel';

const { Title, Text, Paragraph } = Typography;
type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];
export function PlanningWorkspace({ projectId, onChaptersChanged, onOpenPreparation, onOpenChapter }: {
  projectId: string; onChaptersChanged?: () => void | Promise<void>;
  onOpenPreparation?: () => void; onOpenChapter?: (chapterId: string) => void;
}) {
  const [volumeFormApi, setVolumeFormApi] = useState<FormApi>();
  const [planFormApi, setPlanFormApi] = useState<FormApi>();
  const state = usePlanningWorkspace({ projectId, volumeFormApi, planFormApi, normalizeVolumeInput, normalizePlanInput, onChaptersChanged });
  const { volumes, plans, selectedVolumeId, includeArchived, loading, plansLoading, editingVolume, setEditingVolume, editingPlan, setEditingPlan, saving, unsavedGuard, volumeError, planError, selectedVolume, selectedPlan, nextVolumeOrderIndex, nextPlanOrderIndex, changeDetail, refreshVolumes, refreshPlans, saveVolume, savePlan, handleDeleteVolume, mutatePlan } = state;
  const [planInitialValues, setPlanInitialValues] = useState<Record<string, unknown>>({});
  const [pendingDrafts, setPendingDrafts] = useState<GeneratedDraft[]>([]);
  const [aiMode, setAiMode] = useState<PlanningAiMode>();

  const refreshPendingDrafts = useCallback(async () => {
    try {
      const drafts = await listAiDrafts(projectId, { status: 'pending' });
      setPendingDrafts(Array.isArray(drafts) ? drafts : []);
    } catch {
      setPendingDrafts([]);
    }
  }, [projectId]);

  useEffect(() => {
    void refreshPendingDrafts();
  }, [refreshPendingDrafts]);

  useEffect(() => {
    publishBookSpiritContext(projectId, {
      section: 'planning',
      volumeId: selectedVolume?.id,
      volumeTitle: selectedVolume?.title,
      planId: selectedPlan?.id,
      planTitle: selectedPlan?.title || (selectedPlan ? `计划 #${selectedPlan.orderIndex}` : undefined),
      planArchived: selectedPlan?.canonStatus === 'archived',
    });
  }, [projectId, selectedPlan, selectedVolume]);

  useEffect(() => subscribeBookSpiritCommand(projectId, 'planning', (command) => {
    if (command.section !== 'planning' || command.action !== 'planning-ai') return;
    if (command.volumeId || command.planId) {
      changeDetail({
        ...(command.volumeId ? { volumeId: command.volumeId } : {}),
        ...(command.planId ? { planId: command.planId } : {}),
      });
    }
    if (!unsavedGuard.confirmAllDiscard()) return;
    setAiMode(command.mode);
  }), [changeDetail, projectId, unsavedGuard]);

  const pendingVolumesDraft = useMemo(
    () => findPendingPlanningDraft(pendingDrafts, 'volumes', projectId),
    [pendingDrafts, projectId],
  );
  const pendingChapterPlansDraft = useMemo(
    () => findPendingPlanningDraft(pendingDrafts, 'chapter_plans', projectId, selectedVolume?.id),
    [pendingDrafts, projectId, selectedVolume?.id],
  );
  const pendingSinglePlanDraft = useMemo(
    () => (selectedPlan ? findPendingPlanningDraft(pendingDrafts, 'chapter_plan', projectId, selectedPlan.id) : undefined),
    [pendingDrafts, projectId, selectedPlan],
  );

  function openAiDialog(mode: PlanningAiMode) {
    if (!unsavedGuard.confirmAllDiscard()) return;
    setAiMode(mode);
  }

  async function handleAiApplied(mode: PlanningAiMode, appliedDraft: GeneratedDraft) {
    await refreshPendingDrafts();
    notifyBookSpiritHappy(projectId);
    if (mode === 'volumes') {
      await refreshVolumes();
      if (appliedDraft.appliedTargetId) {
        changeDetail({ volumeId: appliedDraft.appliedTargetId, planId: undefined });
      }
      return;
    }
    if (mode === 'chapter_plans') {
      await refreshPlans(appliedDraft.appliedTargetId ?? undefined);
      return;
    }
    await refreshPlans(selectedPlan?.id);
  }

  function openPlan(next: NonNullable<typeof editingPlan>) {
    if (!unsavedGuard.confirmAllDiscard()) return;
    setPlanInitialValues(next.mode === 'create' ? { volumeId: selectedVolumeId === noVolumeId ? undefined : selectedVolumeId, status: 'planned', orderIndex: nextPlanOrderIndex }
      : planFormValues(next.plan));
    setEditingPlan(next);
  }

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
        {onOpenPreparation && <Button onClick={onOpenPreparation}>去书灵推演台</Button>}
        <Button theme="solid" type="primary" icon={<IconPlus />} onClick={() => openPlan({ mode: 'create' })}>新增章节计划</Button>
      </Space>
    </section>
    <div className="spirit-module-note">先选择分卷，再整理章节计划。计划准备好后，可将它创建为正式章节。</div>

    <div className="planning-workspace__grid spirit-planning-layout">
      <aside className="planning-workspace__card spirit-planning-paper spirit-planning-volume-paper">
        <div className="spirit-planning-paper__head spirit-planning-paper__head--stacked">
          <Title heading={5} style={{ margin: '0' }}>分卷 / 故事单元</Title>
          <Space wrap className="spirit-planning-paper__head-actions">
            <Button
              size="small"
              className={`spirit-planning-ai-trigger ${pendingVolumesDraft ? 'is-pending' : ''}`}
              onClick={() => openAiDialog('volumes')}
            >
              {pendingVolumesDraft ? '继续审阅（待审）' : '书灵排卷'}
            </Button>
            <Button size="small" icon={<IconPlus />} theme="light" type="primary" onClick={() => state.openVolume({ mode: 'create' })}>新增</Button>
          </Space>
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
              <Button size="small" icon={<IconEdit />} theme="borderless" aria-label={`编辑分卷 ${volume.title}`} onClick={() => state.openVolume({ mode: 'edit', volume })} />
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
          <Space wrap className="spirit-planning-paper__head-actions">
            <Button
              size="small"
              className={`spirit-planning-ai-trigger ${pendingChapterPlansDraft ? 'is-pending' : ''}`}
              onClick={() => openAiDialog('chapter_plans')}
            >
              {pendingChapterPlansDraft ? '继续审阅（待审）' : '书灵拆章'}
            </Button>
            <Button size="small" icon={<IconPlus />} theme="light" type="primary" onClick={() => openPlan({ mode: 'create' })}>新增</Button>
          </Space>
        </div>
        {selectedVolume && <div className="spirit-planning-volume-reference">
          {selectedVolume.goal && <ReadingField label="分卷目标" value={selectedVolume.goal} />}
          {selectedVolume.summary && <ReadingField label="卷纲简介" value={selectedVolume.summary} />}
        </div>}
        {planError ? <div role="alert"><Text type="danger">章节计划加载失败：{planError}</Text><Button onClick={() => refreshPlans()}>重试</Button></div> : null}
        {plansLoading && plans.length === 0 ? <Skeleton placeholder={<Skeleton.Paragraph rows={7} />} loading /> : plans.length === 0 ? <EmptyState
          title="暂无章节计划"
          description="点击新增章节计划，或让书灵按当前分卷拆解一批章节计划。"
          action={<Button size="small" className={`spirit-planning-ai-trigger ${pendingChapterPlansDraft ? 'is-pending' : ''}`} onClick={() => openAiDialog('chapter_plans')}>{pendingChapterPlansDraft ? '继续审阅（待审）' : '书灵拆章'}</Button>}
        /> : <div className="spirit-plan-axis" style={{ display: 'grid', gap: 'var(--spirit-space-3)' }}>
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
        {editingPlan?.mode === 'edit' ? <>
          <div className="spirit-planning-edit-bar">
            <div><strong>{editingPlan.plan.title || '章节计划'} · {editingPlan.field ? '单项执笔' : '整页执笔态'}</strong><span>分卷与计划列表保持可见，修改后离开将提醒</span></div>
            <Button size="small" disabled={saving} onClick={state.requestExit}>退出执笔</Button>
            <Button size="small" theme="solid" loading={saving} disabled={saving} onClick={savePlan}>{editingPlan.field ? '保存此项' : '保存全部改动'}</Button>
          </div>
          {state.confirmingExit && <section className="spirit-planning-exit-guard" aria-label="未保存计划修改"><strong>有未保存改动</strong><Button size="small" onClick={state.stayEditing}>继续执笔</Button><Button size="small" type="danger" onClick={state.discardEditing}>放弃并退出</Button></section>}
          {state.editorError && <p role="alert">{state.editorError}</p>}
          {editingPlan.field ? <PlanDetail plan={selectedPlan ?? editingPlan.plan} volume={volumes.find((volume) => volume.id === editingPlan.plan.volumeId)}
            onEdit={() => openPlan({ mode: 'edit', plan: editingPlan.plan })}
            onEditField={(field) => openPlan({ mode: 'edit', plan: editingPlan.plan, field })}
            onAction={() => undefined} disabled
            editingField={editingPlan.field}
            fieldEditor={<PlanEditorForm key={`${editingPlan.plan.id}:${editingPlan.field}`} initialValues={planInitialValues} field={editingPlan.field} volumes={volumes} setFormApi={setPlanFormApi} onDirty={() => state.markEditorDirty('plan')} />}
          /> : <PlanEditorForm key={editingPlan.plan.id} initialValues={planInitialValues} volumes={volumes} setFormApi={setPlanFormApi} onDirty={() => state.markEditorDirty('plan')} />}
        </> : !selectedPlan ? <EmptyState title="未选择章节计划" description="从中间列表选择一条计划，或新增计划。" /> : <PlanDetail plan={selectedPlan} volume={volumes.find((volume) => volume.id === selectedPlan.volumeId)}
          onEdit={() => openPlan({ mode: 'edit', plan: selectedPlan })}
          onEditField={(field) => openPlan({ mode: 'edit', plan: selectedPlan, field })}
          onOpenChapter={onOpenChapter}
          onAiRefine={() => openAiDialog('chapter_plan')}
          hasPendingAiDraft={Boolean(pendingSinglePlanDraft)}
          onAction={(action) => mutatePlan(selectedPlan, action)} />}
      </main>
    </div>

    {editingVolume && <EditorDialog title={editingVolume.mode === 'create' ? '新增分卷/故事单元' : '编辑分卷/故事单元'} visible onCancel={() => unsavedGuard.guard('volume', () => setEditingVolume(undefined))} size="standard" footer={<SheetFooter onCancel={() => unsavedGuard.guard('volume', () => setEditingVolume(undefined))} onSave={saveVolume} saving={saving} />}>
      <Form disabled={saving} key={editingVolume.mode === 'create' ? 'new-volume' : editingVolume.volume.id} initValues={editingVolume.mode === 'create' ? { orderIndex: nextVolumeOrderIndex, status: 'planned' } : editingVolume.volume} getFormApi={setVolumeFormApi} labelPosition="top" onValueChange={() => state.markEditorDirty('volume')}>
        <Form.Input field="title" label="分卷/故事单元名" rules={[{ required: true, message: '请填写名称' }]} />
        <Form.TextArea field="goal" label="目标" autosize={{ minRows: 3, maxRows: 6 }} />
        <Form.TextArea field="summary" label="简介" autosize={{ minRows: 3, maxRows: 6 }} />
        <div className="spirit-form-grid">
          <Form.InputNumber field="orderIndex" label="排序" style={{ width: '100%' }} />
          <Form.Input field="status" label="状态" />
        </div>
      </Form>
      {state.editorError && <p role="alert">{state.editorError}</p>}
    </EditorDialog>}

    {editingPlan?.mode === 'create' && <EditorDialog title="新增章节计划" visible onCancel={() => unsavedGuard.guard('plan', () => setEditingPlan(undefined))} size="wide" footer={<SheetFooter onCancel={() => unsavedGuard.guard('plan', () => setEditingPlan(undefined))} onSave={savePlan} saving={saving} />}>
      <PlanEditorForm initialValues={planInitialValues} volumes={volumes} setFormApi={setPlanFormApi} disabled={saving} onDirty={() => state.markEditorDirty('plan')} />
      {state.editorError && <p role="alert">{state.editorError}</p>}
    </EditorDialog>}

    {aiMode && <PlanningAiDialog
      visible
      mode={aiMode}
      projectId={projectId}
      volume={selectedVolume}
      plan={selectedPlan}
      existingVolumeCount={volumes.length}
      existingPlanCount={plans.length}
      pendingDraft={aiMode === 'volumes' ? pendingVolumesDraft : aiMode === 'chapter_plans' ? pendingChapterPlansDraft : pendingSinglePlanDraft}
      onClose={() => setAiMode(undefined)}
      onDraftsChanged={async () => {
        await refreshPendingDrafts();
        notifyBookSpiritDraftsChanged(projectId);
      }}
      onApplied={handleAiApplied}
    />}
  </div>;
}

function PlanDetail({ plan, volume, onEdit, onEditField, onOpenChapter, onAiRefine, hasPendingAiDraft, onAction, editingField, fieldEditor, disabled }: {
  plan: ChapterPlan; volume?: Volume; onEdit: () => void;
  onEditField: (field: 'goal' | 'outline' | 'pov' | 'constraints') => void;
  onOpenChapter?: (chapterId: string) => void;
  onAiRefine?: () => void;
  hasPendingAiDraft?: boolean;
  onAction: (action: 'delete' | 'confirm' | 'archive' | 'restore' | 'createChapter') => void;
  editingField?: 'goal' | 'outline' | 'pov' | 'constraints';
  fieldEditor?: React.ReactNode;
  disabled?: boolean;
}) {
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
        {onAiRefine && (
          <Button
            className={`spirit-planning-ai-trigger ${hasPendingAiDraft ? 'is-pending' : ''}`}
            disabled={disabled || plan.status === 'archived'}
            onClick={onAiRefine}
          >
            {hasPendingAiDraft ? '继续审阅补写（待审）' : '书灵补写'}
          </Button>
        )}
        <Button icon={<IconEdit />} disabled={disabled} onClick={onEdit}>整页执笔态</Button>
        <Button theme="light" type="primary" onClick={() => onAction('confirm')} disabled={disabled || plan.canonStatus === 'confirmed'}>确认</Button>
        {plan.status === 'archived' || plan.canonStatus === 'archived' ? <Button disabled={disabled} onClick={() => onAction('restore')}>恢复</Button> : <Button disabled={disabled} onClick={() => onAction('archive')}>归档</Button>}
        <Button theme="solid" type="primary" onClick={() => onAction('createChapter')} disabled={disabled || Boolean(plan.chapterId) || plan.status === 'archived'}>落印化章</Button>
        {plan.chapterId && onOpenChapter && <Button disabled={disabled} onClick={() => onOpenChapter(plan.chapterId!)}>进入对应章节</Button>}
        <Popconfirm disabled={disabled} title="确认删除这个章节计划？" content="会软删除并归档该计划。" onConfirm={() => onAction('delete')}><Button disabled={disabled} icon={<IconDelete />} type="danger" theme="borderless">删除</Button></Popconfirm>
      </Space>
    </div>
    <div style={{ display: 'grid', gap: 'var(--spirit-space-4)' }}>
      {editingField === 'goal' ? <section>{fieldEditor}</section> : <InfoBlock label="章节目标" value={plan.goal} onEdit={!disabled ? () => onEditField('goal') : undefined} />}
      {editingField === 'outline' ? <section>{fieldEditor}</section> : <InfoBlock label="章节大纲" value={plan.outline} onEdit={!disabled ? () => onEditField('outline') : undefined} />}
      {editingField === 'pov' ? <section>{fieldEditor}</section> : <InfoBlock label="POV / 视角" value={plan.pov} onEdit={!disabled ? () => onEditField('pov') : undefined} />}
      {editingField === 'constraints' ? <section>{fieldEditor}</section> : <InfoBlock label="约束/备注" value={displayValue(plan.constraints)} onEdit={!disabled ? () => onEditField('constraints') : undefined} />}
      <InfoBlock label="来源" value={[plan.sourceType, plan.sourceId].filter(Boolean).join(' · ')} />
      <Text type="tertiary" size="small">更新：{formatDate(plan.updatedAt)}</Text>
    </div>
  </div>;
}

function InfoBlock({ label, value, onEdit }: { label: string; value: unknown; onEdit?: () => void }) {
  return <section className="spirit-plan-info">
    {onEdit && <Button className="spirit-plan-field-edit" size="small" theme="borderless" aria-label={`${value ? '修改' : '补写'}${label}`} onClick={onEdit}>{value ? '改' : '补写'}</Button>}
    <div onDoubleClick={(event) => { if (!(event.target as HTMLElement).closest('button')) onEdit?.(); }}><ReadingField label={label} value={displayValue(value) || null} /></div>
  </section>;
}

function EmptyState({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return <div className="spirit-planning-empty"><Text strong>{title}</Text><Text type="tertiary">{description}</Text>{action}</div>;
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
