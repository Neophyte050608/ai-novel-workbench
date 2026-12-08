import { useEffect, useMemo, useState } from 'react';
import './planningTracingSheet.css';
import { Button, Checkbox, Input, InputNumber, Notification, Popconfirm, Space, TextArea, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconPlus } from '@douyinfe/semi-icons';
import { SpiritTracingSheet } from '../../shared/ui/workbench/SpiritTracingSheet';
import { StreamingPreview } from '../../shared/ui/workbench/StreamingPreview';
import { GenerationSources } from '../../shared/ui/workbench/GenerationSources';
import { AiInstructionInput } from '../../shared/ui/workbench/AiInstructionInput';
import { BookSpiritAvatar, SpiritPrimaryButton, SpiritSealTag } from '../../shared/ui/book-spirit';
import {
  applyAiDraft,
  discardAiDraft,
  previewChapterPlanContext,
  previewChapterPlansContext,
  previewVolumesContext,
  startChapterPlanStream,
  startChapterPlansStream,
  startVolumesStream,
  updateAiDraft,
} from '../ai-drafts/api';
import { useGenerationStream } from '../ai-drafts/useGenerationStream';
import type {
  ChapterPlanDraftItem,
  ChapterPlanDraftPayload,
  GeneratedDraft,
  VolumeDraftItem,
} from '../ai-drafts/types';
import type { ChapterPlan, Volume } from './types';
import {
  buildPlanningGenerationSources,
  chapterPlanPreviewGroups,
  chapterPlansPreviewGroups,
  chapterPlansStorageKey,
  chapterPlanStorageKey,
  constraintsToLines,
  createEmptyChapterPlanDraftItem,
  createEmptyVolumeDraftItem,
  linesToConstraints,
  normalizeChapterPlanPayload,
  normalizeChapterPlansPayload,
  normalizeVolumesPayload,
  serializeChapterPlanPayload,
  serializeChapterPlansPayload,
  serializeVolumesPayload,
  volumesPreviewGroups,
  volumesStorageKey,
  type PlanningAiMode,
} from './planningGenerationModel';

const { Text, Title } = Typography;

export interface PlanningAiDialogProps {
  visible: boolean;
  mode: PlanningAiMode;
  projectId: string;
  volume?: Volume;
  plan?: ChapterPlan;
  existingVolumeCount: number;
  existingPlanCount: number;
  pendingDraft?: GeneratedDraft;
  onClose: () => void;
  onDraftsChanged: () => Promise<void>;
  onApplied: (mode: PlanningAiMode, appliedDraft: GeneratedDraft) => Promise<void>;
}

export function PlanningAiDialog(props: PlanningAiDialogProps) {
  const { visible, mode, projectId, volume, plan } = props;
  if (!visible) return null;
  if (mode === 'chapter_plan' && !plan) return null;
  const scopeKey = mode === 'volumes'
    ? `volumes:${projectId}`
    : mode === 'chapter_plans'
      ? `chapter_plans:${projectId}:${volume?.id ?? 'unassigned'}`
      : `chapter_plan:${projectId}:${plan?.id ?? 'none'}`;
  return <PlanningAiDialogBody key={scopeKey} {...props} />;
}

function PlanningAiDialogBody({
  mode,
  projectId,
  volume,
  plan,
  existingVolumeCount,
  existingPlanCount,
  pendingDraft,
  onClose,
  onDraftsChanged,
  onApplied,
}: PlanningAiDialogProps) {
  const isVolumes = mode === 'volumes';
  const isChapterPlans = mode === 'chapter_plans';
  const isSinglePlan = mode === 'chapter_plan';
  const storageKey = isVolumes
    ? volumesStorageKey(projectId)
    : isChapterPlans
      ? chapterPlansStorageKey(projectId, volume?.id)
      : chapterPlanStorageKey(projectId, plan!.id);

  const [count, setCount] = useState(isVolumes ? 3 : 5);
  const [instruction, setInstruction] = useState('');
  const [feedback, setFeedback] = useState('');
  const [freshMode, setFreshMode] = useState(false);
  const [contextPayload, setContextPayload] = useState<Record<string, unknown>>();
  const [activeDraft, setActiveDraft] = useState<GeneratedDraft | undefined>(pendingDraft);
  const [volumeItems, setVolumeItems] = useState<VolumeDraftItem[]>(() =>
    pendingDraft && isVolumes ? normalizeVolumesPayload(pendingDraft.payload) : [],
  );
  const [planItems, setPlanItems] = useState<ChapterPlanDraftItem[]>(() =>
    pendingDraft && isChapterPlans ? normalizeChapterPlansPayload(pendingDraft.payload) : [],
  );
  const [singlePlanForm, setSinglePlanForm] = useState<ChapterPlanDraftPayload>(() =>
    pendingDraft && isSinglePlan ? normalizeChapterPlanPayload(pendingDraft.payload) : {},
  );
  const [selectedIndexes, setSelectedIndexes] = useState<number[]>(() => {
    if (!pendingDraft) return [];
    if (isVolumes) return normalizeVolumesPayload(pendingDraft.payload).map((_, index) => index);
    if (isChapterPlans) return normalizeChapterPlansPayload(pendingDraft.payload).map((_, index) => index);
    return [];
  });
  const [dirty, setDirty] = useState(false);
  const [busyAction, setBusyAction] = useState<'save' | 'apply' | 'discard'>();

  const stream = useGenerationStream({
    storageKey,
    projectId,
    onComplete: async (progress) => {
      const nextDraft = progress.drafts?.[0];
      await onDraftsChanged();
      if (nextDraft) {
        loadDraftIntoEditor(nextDraft);
        setFreshMode(false);
      }
      stream.dismiss();
      Notification.success({
        title: isVolumes
          ? '书灵已完成分卷规划，请审阅后再写入'
          : isChapterPlans
            ? '书灵已完成章节计划拆解，请审阅后再写入'
            : '书灵已生成章纲补写草案，请审阅后再应用',
      });
    },
  });

  function loadDraftIntoEditor(draft: GeneratedDraft) {
    setActiveDraft(draft);
    setFeedback(draft.feedback ?? '');
    setDirty(false);
    if (isVolumes) {
      const items = normalizeVolumesPayload(draft.payload);
      setVolumeItems(items);
      setSelectedIndexes(items.map((_, index) => index));
    } else if (isChapterPlans) {
      const items = normalizeChapterPlansPayload(draft.payload);
      setPlanItems(items);
      setSelectedIndexes(items.map((_, index) => index));
    } else {
      setSinglePlanForm(normalizeChapterPlanPayload(draft.payload));
    }
  }

  useEffect(() => {
    if (!pendingDraft) {
      setActiveDraft(undefined);
      return;
    }
    if (!activeDraft || (activeDraft.id === pendingDraft.id && activeDraft.updatedAt !== pendingDraft.updatedAt && !dirty)) {
      loadDraftIntoEditor(pendingDraft);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingDraft?.id, pendingDraft?.updatedAt]);

  useEffect(() => {
    let canceled = false;
    const req = isVolumes
      ? previewVolumesContext(projectId, { count })
      : isChapterPlans
        ? previewChapterPlansContext(projectId, { volumeId: volume?.id ?? null, count })
        : previewChapterPlanContext(projectId, { planId: plan!.id });
    req.then((preview) => {
      if (!canceled) setContextPayload(preview.payload);
    }).catch(() => undefined);
    return () => { canceled = true; };
  }, [count, isChapterPlans, isVolumes, plan, projectId, volume?.id]);

  const sources = useMemo(() => buildPlanningGenerationSources(contextPayload), [contextPayload]);
  const previewGroups = useMemo(() => {
    const text = stream.progress?.text ?? '';
    if (isVolumes) return volumesPreviewGroups(text);
    if (isChapterPlans) return chapterPlansPreviewGroups(text);
    return chapterPlanPreviewGroups(text);
  }, [isChapterPlans, isVolumes, stream.progress?.text]);

  const showStreamView = stream.active || Boolean(stream.progress) || Boolean(stream.error);
  const showReviewView = !showStreamView && !freshMode && Boolean(activeDraft);

  async function handleStartFresh() {
    setFreshMode(false);
    await stream.start((requestKey) => {
      if (isVolumes) {
        return startVolumesStream(projectId, {
          count,
          instruction: instruction.trim() || undefined,
          requestKey,
        });
      }
      if (isChapterPlans) {
        return startChapterPlansStream(projectId, {
          volumeId: volume?.id ?? null,
          count,
          instruction: instruction.trim() || undefined,
          requestKey,
        });
      }
      return startChapterPlanStream(projectId, {
        planId: plan!.id,
        instruction: instruction.trim() || undefined,
        requestKey,
      });
    });
  }

  async function saveDraftChangesIfNeeded(): Promise<GeneratedDraft | undefined> {
    if (!activeDraft) return undefined;
    if (!dirty) return activeDraft;

    let payload: Record<string, unknown>;
    if (isVolumes) {
      if (volumeItems.length === 0 || volumeItems.some((item) => !item.title.trim())) {
        throw new Error('请为每一卷填写分卷名称后再保存或写入');
      }
      payload = serializeVolumesPayload(volumeItems);
    } else if (isChapterPlans) {
      if (planItems.length === 0 || planItems.some((item) => !item.title.trim())) {
        throw new Error('请为每条章节计划填写标题后再保存或写入');
      }
      payload = serializeChapterPlansPayload(volume?.id ?? null, planItems);
    } else {
      if (!singlePlanForm.title?.trim() && !singlePlanForm.goal?.trim() && !singlePlanForm.outline?.trim()) {
        throw new Error('补写草案至少需要填写标题、章节目标或章节大纲');
      }
      payload = serializeChapterPlanPayload(singlePlanForm);
    }

    const updated = await updateAiDraft(projectId, activeDraft.id, {
      payload,
      feedback: feedback.trim() || undefined,
    });
    setActiveDraft(updated);
    setDirty(false);
    await onDraftsChanged();
    return updated;
  }

  async function handleSaveEdits() {
    setBusyAction('save');
    try {
      await saveDraftChangesIfNeeded();
      Notification.success({ title: '草案修改已保存' });
    } catch (error) {
      Notification.error({ title: '保存草案失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  async function handleRegenerateWithFeedback() {
    if (!activeDraft) return;
    if (!feedback.trim()) {
      Notification.warning({ title: '请先填写修改反馈' });
      return;
    }
    try {
      const latest = await saveDraftChangesIfNeeded();
      if (!latest) return;
      await stream.start((requestKey) => {
        if (isVolumes) {
          return startVolumesStream(projectId, {
            count: Math.min(6, Math.max(1, volumeItems.length || count)),
            instruction: instruction.trim() || undefined,
            feedback: feedback.trim(),
            sourceDraftId: latest.id,
            requestKey,
          });
        }
        if (isChapterPlans) {
          return startChapterPlansStream(projectId, {
            volumeId: volume?.id ?? null,
            count: Math.min(12, Math.max(1, planItems.length || count)),
            instruction: instruction.trim() || undefined,
            feedback: feedback.trim(),
            sourceDraftId: latest.id,
            requestKey,
          });
        }
        return startChapterPlanStream(projectId, {
          planId: plan!.id,
          instruction: instruction.trim() || undefined,
          feedback: feedback.trim(),
          sourceDraftId: latest.id,
          requestKey,
        });
      });
    } catch (error) {
      Notification.error({ title: '按反馈重新生成失败', content: String((error as Error).message ?? error) });
    }
  }

  async function handleApply() {
    if (!activeDraft) return;
    if ((isVolumes || isChapterPlans) && selectedIndexes.length === 0) {
      Notification.warning({ title: isVolumes ? '请至少勾选一个要写入的分卷' : '请至少勾选一条要写入的章节计划' });
      return;
    }
    setBusyAction('apply');
    try {
      const latest = await saveDraftChangesIfNeeded();
      if (!latest) return;
      const applied = await applyAiDraft(
        projectId,
        latest.id,
        isSinglePlan ? {} : { selectedIndexes },
      );
      Notification.success({
        title: isVolumes
          ? `已追加 ${selectedIndexes.length} 个分卷`
          : isChapterPlans
            ? `已追加 ${selectedIndexes.length} 条章节计划（草稿态）`
            : '已将补写内容应用到当前章节计划',
      });
      await onApplied(mode, applied);
      onClose();
    } catch (error) {
      Notification.error({ title: '应用草案失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  async function handleDiscard() {
    if (!activeDraft) return;
    setBusyAction('discard');
    try {
      await discardAiDraft(projectId, activeDraft.id);
      setActiveDraft(undefined);
      setDirty(false);
      await onDraftsChanged();
      Notification.success({ title: '已放弃该待审草案' });
      onClose();
    } catch (error) {
      Notification.error({ title: '放弃草案失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  function toggleIndex(index: number, checked: boolean) {
    setSelectedIndexes((prev) => checked ? [...new Set([...prev, index])].sort((a, b) => a - b) : prev.filter((item) => item !== index));
  }

  function updateVolumeField(index: number, key: keyof VolumeDraftItem, value: string) {
    setVolumeItems((prev) => prev.map((item, idx) => idx === index ? { ...item, [key]: value } : item));
    setDirty(true);
  }

  function removeVolumeItem(index: number) {
    setVolumeItems((prev) => prev.filter((_, idx) => idx !== index));
    setSelectedIndexes((prev) => prev.filter((i) => i !== index).map((i) => (i > index ? i - 1 : i)));
    setDirty(true);
  }

  function addVolumeItem() {
    setVolumeItems((prev) => {
      const nextIndex = prev.length;
      setSelectedIndexes((selected) => [...selected, nextIndex]);
      return [...prev, createEmptyVolumeDraftItem()];
    });
    setDirty(true);
  }

  function updatePlanField(index: number, key: keyof ChapterPlanDraftItem, value: string | string[]) {
    setPlanItems((prev) => prev.map((item, idx) => idx === index ? { ...item, [key]: value } : item));
    setDirty(true);
  }

  function removePlanItem(index: number) {
    setPlanItems((prev) => prev.filter((_, idx) => idx !== index));
    setSelectedIndexes((prev) => prev.filter((i) => i !== index).map((i) => (i > index ? i - 1 : i)));
    setDirty(true);
  }

  function addPlanItem() {
    setPlanItems((prev) => {
      const nextIndex = prev.length;
      setSelectedIndexes((selected) => [...selected, nextIndex]);
      return [...prev, createEmptyChapterPlanDraftItem()];
    });
    setDirty(true);
  }

  const dialogTitle = isVolumes
    ? '书灵排卷 · 规划分卷结构'
    : isChapterPlans
      ? `书灵拆章 · ${volume ? volume.title : '未分卷计划'}`
      : `书灵补写 · ${plan?.title || `章节计划 #${plan?.orderIndex ?? 0}`}`;

  const batchItemsCount = isVolumes ? volumeItems.length : planItems.length;
  const allSelected = batchItemsCount > 0 && selectedIndexes.length === batchItemsCount;

  const footer = showReviewView ? (
    <div className="spirit-planning-ai-footer">
      <Space>
        <Popconfirm title="确认放弃这份待审草案？" content="放弃后不会修改现有分卷或章节计划。" onConfirm={handleDiscard}>
          <Button type="danger" theme="borderless" loading={busyAction === 'discard'} disabled={Boolean(busyAction) && busyAction !== 'discard'}>
            放弃草案
          </Button>
        </Popconfirm>
        <Button theme="borderless" disabled={Boolean(busyAction)} onClick={() => setFreshMode(true)}>
          重新生成
        </Button>
      </Space>
      <Space>
        {dirty ? (
          <Button loading={busyAction === 'save'} disabled={Boolean(busyAction) && busyAction !== 'save'} onClick={handleSaveEdits}>
            保存修改
          </Button>
        ) : null}
        <SpiritPrimaryButton
          loading={busyAction === 'apply'}
          disabled={Boolean(busyAction) && busyAction !== 'apply' || (!isSinglePlan && selectedIndexes.length === 0)}
          onClick={handleApply}
        >
          {isVolumes
            ? `追加写入选中分卷（${selectedIndexes.length}）`
            : isChapterPlans
              ? `追加写入选中计划（${selectedIndexes.length}）`
              : '应用补写到当前计划'}
        </SpiritPrimaryButton>
      </Space>
    </div>
  ) : null;

  return (
    <SpiritTracingSheet
      visible
      title={dialogTitle}
      projectId={projectId}
      contextLabel="卷章规划 · 灵光待审"
      streaming={stream.active}
      closeDisabled={Boolean(busyAction)}
      dirty={dirty}
      compareSlot={isSinglePlan && plan ? <div><h3>{plan.title}</h3><p>{plan.goal}</p><p>{plan.outline}</p><p>{Array.isArray(plan.constraints) ? plan.constraints.filter((item): item is string => typeof item === 'string').join('\n') : ''}</p></div> : undefined}
      ribbonSlot={<div className="spirit-planning-ai-ribbon">
        <AiInstructionInput label={showReviewView ? '重拟批注' : '递笺要求'} rows={1}
          value={showReviewView ? feedback : instruction} onChange={showReviewView ? setFeedback : setInstruction}
          disabled={stream.active || Boolean(busyAction)} placeholder="交代方向、节奏与重点…" />
        <GenerationSources sources={sources} title="金线参考" />
        <Button className="spirit-ai-button" size="small" disabled={Boolean(busyAction) || (showReviewView && !feedback.trim())}
          onClick={() => { if (stream.active) void stream.stop(); else if (showReviewView) void handleRegenerateWithFeedback(); else void handleStartFresh(); }}>
          {stream.active ? '停止生成' : showReviewView ? '按批注重拟' : isVolumes ? '开始排卷' : isChapterPlans ? '开始拆章' : '开始补写章纲'}
        </Button>
      </div>}
      onCancel={onClose}
      footer={footer}
    >
      <div className="spirit-planning-ai-body">
        <div className="spirit-planning-ai-banner">
          <BookSpiritAvatar size="sm" mood={stream.active ? 'writing' : activeDraft ? 'draft' : 'idle'} />
          <div className="spirit-planning-ai-banner__copy">
            <Text strong>
              {isVolumes
                ? '按项目立意、世界观与已确认设定续排分卷草案'
                : isChapterPlans
                  ? `为「${volume ? volume.title : '未分卷计划'}」拆解可落地的章节计划序列`
                  : '结合同卷上下文与已确认设定，补写并细化当前章节计划'}
            </Text>
            <Text type="tertiary" size="small">
              {isVolumes
                ? `当前已有 ${existingVolumeCount} 个分卷；应用时仅追加勾选的新分卷，不会覆盖既有分卷。`
                : isChapterPlans
                  ? `当前范围已有 ${existingPlanCount} 条章节计划；应用后创建为待确认草稿，不会自动落印化章。`
                  : '应用时仅更新标题、目标、大纲、POV 与约束字段，保留分卷归属、正式章节关联与正史状态。'}
            </Text>
          </div>
          {activeDraft ? <SpiritSealTag tone="lilac">待审草案</SpiritSealTag> : null}
        </div>

        {showStreamView ? (
          <StreamingPreview
            title={isVolumes ? '书灵正在谋篇排卷…' : isChapterPlans ? '书灵正在逐章拆解…' : '书灵正在补写章纲…'}
            status={stream.progress?.status ?? (stream.error ? 'failed' : 'pending')}
            hasText={Boolean(stream.progress?.text)}
            taskId={stream.progress?.taskId}
            startedAt={stream.progress?.startedAt}
            connecting={stream.connecting}
            groups={previewGroups}
            sources={sources}
            error={stream.error || stream.progress?.error || undefined}
            onStop={stream.active ? () => { void stream.stop(); } : undefined}
            stopping={stream.stopping}
            onReturn={!stream.active ? () => stream.dismiss() : undefined}
            returnLabel={activeDraft ? '返回待审草案' : '返回重新配置'}
          />
        ) : showReviewView ? (
          <div className="spirit-planning-ai-review">
            {isVolumes ? (
              <>
                <div className="spirit-planning-ai-review__head">
                  <Space>
                    <Checkbox
                      checked={allSelected}
                      indeterminate={selectedIndexes.length > 0 && !allSelected}
                      onChange={(event) => setSelectedIndexes(event.target.checked ? volumeItems.map((_, index) => index) : [])}
                    >
                      全选（已选 {selectedIndexes.length} / {volumeItems.length} 卷）
                    </Checkbox>
                  </Space>
                  <Button size="small" icon={<IconPlus />} theme="light" onClick={addVolumeItem}>手动加一卷</Button>
                </div>
                <div className="spirit-planning-ai-cards">
                  {volumeItems.map((item, index) => {
                    const checked = selectedIndexes.includes(index);
                    return (
                      <article key={index} className={`spirit-planning-ai-card ${checked ? 'is-selected' : ''}`}>
                        <div className="spirit-planning-ai-card__head">
                          <Checkbox checked={checked} onChange={(event) => toggleIndex(index, Boolean(event.target.checked))}>
                            第 {index + 1} 卷
                          </Checkbox>
                          <Button
                            size="small"
                            theme="borderless"
                            type="danger"
                            icon={<IconDelete />}
                            aria-label={`移除第 ${index + 1} 卷`}
                            disabled={volumeItems.length <= 1}
                            onClick={() => removeVolumeItem(index)}
                          />
                        </div>
                        <div className="spirit-planning-ai-fields">
                          <label className="spirit-planning-ai-field">
                            <span>分卷名称</span>
                            <Input value={item.title} onChange={(value) => updateVolumeField(index, 'title', value)} placeholder="例如：第一卷 雾港暗潮" />
                          </label>
                          <label className="spirit-planning-ai-field">
                            <span>分卷目标</span>
                            <TextArea autosize={{ minRows: 2, maxRows: 5 }} value={item.goal ?? ''} onChange={(value) => updateVolumeField(index, 'goal', value)} />
                          </label>
                          <label className="spirit-planning-ai-field">
                            <span>卷纲梗概</span>
                            <TextArea autosize={{ minRows: 3, maxRows: 7 }} value={item.summary ?? ''} onChange={(value) => updateVolumeField(index, 'summary', value)} />
                          </label>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </>
            ) : isChapterPlans ? (
              <>
                <div className="spirit-planning-ai-review__head">
                  <Space>
                    <Checkbox
                      checked={allSelected}
                      indeterminate={selectedIndexes.length > 0 && !allSelected}
                      onChange={(event) => setSelectedIndexes(event.target.checked ? planItems.map((_, index) => index) : [])}
                    >
                      全选（已选 {selectedIndexes.length} / {planItems.length} 章）
                    </Checkbox>
                  </Space>
                  <Button size="small" icon={<IconPlus />} theme="light" onClick={addPlanItem}>手动加一章</Button>
                </div>
                <div className="spirit-planning-ai-cards">
                  {planItems.map((item, index) => {
                    const checked = selectedIndexes.includes(index);
                    return (
                      <article key={index} className={`spirit-planning-ai-card ${checked ? 'is-selected' : ''}`}>
                        <div className="spirit-planning-ai-card__head">
                          <Checkbox checked={checked} onChange={(event) => toggleIndex(index, Boolean(event.target.checked))}>
                            第 {index + 1} 章计划
                          </Checkbox>
                          <Button
                            size="small"
                            theme="borderless"
                            type="danger"
                            icon={<IconDelete />}
                            aria-label={`移除第 ${index + 1} 章计划`}
                            disabled={planItems.length <= 1}
                            onClick={() => removePlanItem(index)}
                          />
                        </div>
                        <div className="spirit-planning-ai-fields spirit-planning-ai-fields--grid">
                          <label className="spirit-planning-ai-field">
                            <span>计划标题</span>
                            <Input value={item.title} onChange={(value) => updatePlanField(index, 'title', value)} placeholder="章节计划标题" />
                          </label>
                          <label className="spirit-planning-ai-field">
                            <span>POV / 视角</span>
                            <Input value={item.pov ?? ''} onChange={(value) => updatePlanField(index, 'pov', value)} placeholder="例如：林砚（可选）" />
                          </label>
                          <label className="spirit-planning-ai-field is-full">
                            <span>章节目标</span>
                            <TextArea autosize={{ minRows: 2, maxRows: 4 }} value={item.goal ?? ''} onChange={(value) => updatePlanField(index, 'goal', value)} />
                          </label>
                          <label className="spirit-planning-ai-field is-full">
                            <span>章节大纲</span>
                            <TextArea autosize={{ minRows: 3, maxRows: 7 }} value={item.outline ?? ''} onChange={(value) => updatePlanField(index, 'outline', value)} />
                          </label>
                          <label className="spirit-planning-ai-field is-full">
                            <span>约束 / 伏笔提醒（每行一条）</span>
                            <TextArea
                              autosize={{ minRows: 2, maxRows: 5 }}
                              value={constraintsToLines(item.constraints)}
                              onChange={(value) => updatePlanField(index, 'constraints', linesToConstraints(value))}
                            />
                          </label>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="spirit-planning-ai-single">
                <Title heading={6} style={{ margin: '0 0 10px' }}>审阅章节计划补写草案</Title>
                <div className="spirit-planning-ai-fields spirit-planning-ai-fields--grid">
                  <label className="spirit-planning-ai-field">
                    <span>计划标题</span>
                    <Input
                      value={singlePlanForm.title ?? ''}
                      onChange={(value) => { setSinglePlanForm((prev) => ({ ...prev, title: value })); setDirty(true); }}
                    />
                  </label>
                  <label className="spirit-planning-ai-field">
                    <span>POV / 视角</span>
                    <Input
                      value={singlePlanForm.pov ?? ''}
                      onChange={(value) => { setSinglePlanForm((prev) => ({ ...prev, pov: value })); setDirty(true); }}
                    />
                  </label>
                  <label className="spirit-planning-ai-field is-full">
                    <span>章节目标</span>
                    <TextArea
                      autosize={{ minRows: 2, maxRows: 5 }}
                      value={singlePlanForm.goal ?? ''}
                      onChange={(value) => { setSinglePlanForm((prev) => ({ ...prev, goal: value })); setDirty(true); }}
                    />
                  </label>
                  <label className="spirit-planning-ai-field is-full">
                    <span>章节大纲</span>
                    <TextArea
                      autosize={{ minRows: 4, maxRows: 9 }}
                      value={singlePlanForm.outline ?? ''}
                      onChange={(value) => { setSinglePlanForm((prev) => ({ ...prev, outline: value })); setDirty(true); }}
                    />
                  </label>
                  <label className="spirit-planning-ai-field is-full">
                    <span>约束 / 伏笔提醒（每行一条）</span>
                    <TextArea
                      autosize={{ minRows: 2, maxRows: 6 }}
                      value={constraintsToLines(singlePlanForm.constraints)}
                      onChange={(value) => { setSinglePlanForm((prev) => ({ ...prev, constraints: linesToConstraints(value) })); setDirty(true); }}
                    />
                  </label>
                </div>
              </div>
            )}

            <section className="spirit-planning-ai-feedback">
              <AiInstructionInput
                label="不满意？写下修改意见让书灵按反馈重写（自动保留你已编辑的内容）"
                value={feedback}
                onChange={setFeedback}
                rows={3}
                placeholder={isVolumes
                  ? '例如：把第二卷和第三卷的矛盾拉得更开，增加主角阵营内部分裂线'
                  : isChapterPlans
                    ? '例如：前两章节奏再紧凑些，把码头夜探提前到第二章'
                    : '例如：补清主角在压力下的抉择理由，增加一条关于旧账本的伏笔约束'}
                disabled={Boolean(busyAction)}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                <Button onClick={handleRegenerateWithFeedback} disabled={Boolean(busyAction) || !feedback.trim()}>
                  按反馈重新生成
                </Button>
              </div>
            </section>
          </div>
        ) : (
          <div className="spirit-planning-ai-compose">
            {isVolumes || isChapterPlans ? (
              <div className="spirit-planning-ai-count-row">
                <label htmlFor="planning-ai-count">
                  <Text strong>{isVolumes ? '期望规划卷数' : '期望拆解章数'}</Text>
                  <Text type="tertiary" size="small" style={{ display: 'block' }}>
                    {isVolumes ? '建议 2–4 卷起势，单次支持 1–6 卷。' : '建议按阶段每次拆解 3–8 章，单次支持 1–12 章。'}
                  </Text>
                </label>
                <InputNumber
                  id="planning-ai-count"
                  min={1}
                  max={isVolumes ? 6 : 12}
                  value={count}
                  onChange={(value) => setCount(typeof value === 'number' ? value : (isVolumes ? 3 : 5))}
                  style={{ width: 110 }}
                />
              </div>
            ) : null}

            <div className="spirit-planning-ai-compose__actions">
              {activeDraft ? (
                <Button theme="borderless" onClick={() => setFreshMode(false)}>返回已有待审草案</Button>
              ) : <span />}
              <Text type="tertiary">在上方递笺，结果先存为待审灵稿。</Text>
            </div>
          </div>
        )}
      </div>
    </SpiritTracingSheet>
  );
}
