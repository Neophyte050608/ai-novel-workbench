import { useEffect, useState } from 'react';
import './planningTracingSheet.css';
import './planningPaper.css';
import { Button, Checkbox, Input, InputNumber, Notification, Popconfirm, Space, TextArea, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconPlus } from '@douyinfe/semi-icons';
import { AiWorkflowSheet } from '../../shared/ui/workbench/AiWorkflowSheet';
import { StreamingPreview } from '../../shared/ui/workbench/StreamingPreview';
import { GenerationSources } from '../../shared/ui/workbench/GenerationSources';
import { AiInstructionInput } from '../../shared/ui/workbench/AiInstructionInput';
import { SpiritPrimaryButton, SpiritSealTag } from '../../shared/ui/book-spirit';
import { previewChapterPlanContext, previewChapterPlansContext, previewVolumesContext, startChapterPlanStream, startChapterPlansStream, startVolumesStream } from '../ai-drafts/api';
import { useAiDraftWorkflow } from '../ai-drafts/useAiDraftWorkflow';
import type { ChapterPlanDraftItem, ChapterPlanDraftPayload, GeneratedDraft, VolumeDraftItem } from '../ai-drafts/types';
import type { ChapterPlan, Volume } from './types';
import {
  buildPlanningGenerationSources, chapterPlanPreviewGroups, chapterPlansPreviewGroups, chapterPlansStorageKey,
  chapterPlanStorageKey, constraintsToLines, createEmptyChapterPlanDraftItem, createEmptyVolumeDraftItem,
  linesToConstraints, normalizeChapterPlanPayload, normalizeChapterPlansPayload, normalizeVolumesPayload,
  serializeChapterPlanPayload, serializeChapterPlansPayload, serializeVolumesPayload, volumesPreviewGroups,
  volumesStorageKey, type PlanningAiMode,
} from './planningGenerationModel';

const { Text } = Typography;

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
  if (!props.visible || (props.mode === 'chapter_plan' && !props.plan)) return null;
  return <PlanningAiDialogBody key={`${props.mode}:${props.projectId}:${props.volume?.id}:${props.plan?.id}`} {...props} />;
}

function PlanningAiDialogBody({
  mode, projectId, volume, plan, existingVolumeCount, existingPlanCount, pendingDraft, onClose, onDraftsChanged, onApplied,
}: PlanningAiDialogProps) {
  const isVolumes = mode === 'volumes';
  const isChapterPlans = mode === 'chapter_plans';
  const isSinglePlan = mode === 'chapter_plan';
  const unitLabel = isVolumes ? '卷' : '章';
  const storageKey = isVolumes ? volumesStorageKey(projectId) : isChapterPlans ? chapterPlansStorageKey(projectId, volume?.id) : chapterPlanStorageKey(projectId, plan!.id);
  const [count, setCount] = useState(isVolumes ? 3 : 5);
  const [instruction, setInstruction] = useState('');
  const [freshMode, setFreshMode] = useState(false);
  const [activeDraft, setActiveDraft] = useState(pendingDraft);
  const [volumeItems, setVolumeItems] = useState(() => normalizeVolumesPayload(pendingDraft?.payload));
  const [planItems, setPlanItems] = useState(() => normalizeChapterPlansPayload(pendingDraft?.payload));
  const [singlePlanForm, setSinglePlanForm] = useState(() => normalizeChapterPlanPayload(pendingDraft?.payload));
  const [selectedIndexes, setSelectedIndexes] = useState(() => (isVolumes ? volumeItems : planItems).map((_, index) => index));
  const [activeIndex, setActiveIndex] = useState(0);
  const [viewMode, setViewMode] = useState<'focused' | 'overview'>('focused');
  const [dirty, setDirty] = useState(false);

  const workflow = useAiDraftWorkflow({
    visible: true, projectId, scopeKey: storageKey, storageKey, previewKey: String(count), editorKey: activeDraft?.id,
    loadPreview: () => isVolumes ? previewVolumesContext(projectId, { count }) : isChapterPlans
      ? previewChapterPlansContext(projectId, { volumeId: volume?.id ?? null, count }) : previewChapterPlanContext(projectId, { planId: plan!.id }),
    startStream: (params: { feedback?: string; sourceDraftId?: string; count?: number }, requestKey) => {
      const input = { instruction: instruction.trim() || undefined, ...params, requestKey };
      return isVolumes ? startVolumesStream(projectId, { ...input, count: params.count ?? count }) : isChapterPlans
        ? startChapterPlansStream(projectId, { ...input, count: params.count ?? count, volumeId: volume?.id ?? null })
        : startChapterPlanStream(projectId, { ...input, planId: plan!.id });
    },
    acceptDraft: (draft) => draft.targetType === mode && draft.targetId === (isVolumes ? projectId : isChapterPlans ? volume?.id ?? projectId : plan!.id),
    onGenerated: (drafts) => { if (drafts[0]) loadDraft(drafts[0]); setFreshMode(false); },
    generatedTitle: isVolumes ? '书灵已完成分卷规划，请审阅后再写入' : isChapterPlans
      ? '书灵已完成章节计划拆解，请审阅后再写入' : '书灵已生成章纲补写草案，请审阅后再应用',
    onDraftsChanged, onApplied: async (_draft, applied) => onApplied(mode, applied),
  });
  const { stream, feedback, setFeedback, busyAction } = workflow;

  function loadDraft(draft: GeneratedDraft) {
    setActiveDraft(draft);
    setFeedback(draft.feedback ?? '');
    setDirty(false);
    setActiveIndex(0);
    const volumes = normalizeVolumesPayload(draft.payload);
    const plans = normalizeChapterPlansPayload(draft.payload);
    setVolumeItems(volumes);
    setPlanItems(plans);
    setSinglePlanForm(normalizeChapterPlanPayload(draft.payload));
    setSelectedIndexes((isVolumes ? volumes : plans).map((_, index) => index));
  }

  useEffect(() => {
    if (!pendingDraft) setActiveDraft(undefined);
    else if (!activeDraft || (activeDraft.id === pendingDraft.id && activeDraft.updatedAt !== pendingDraft.updatedAt && !dirty)) loadDraft(pendingDraft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingDraft?.id, pendingDraft?.updatedAt]);

  const sources = buildPlanningGenerationSources(workflow.preview?.payload);
  const showStreamView = stream.active || Boolean(stream.progress) || Boolean(stream.error);
  const showReviewView = !showStreamView && !freshMode && Boolean(activeDraft);

  async function saveEdits() {
    if (!activeDraft || !dirty) return activeDraft;
    const items = isVolumes ? volumeItems : planItems;
    if (!isSinglePlan && (!items.length || items.some((item) => !item.title.trim()))) {
      throw new Error(isVolumes ? '请为每一卷填写分卷名称后再保存或写入' : '请为每条章节计划填写标题后再保存或写入');
    }
    if (isSinglePlan && !singlePlanForm.title?.trim() && !singlePlanForm.goal?.trim() && !singlePlanForm.outline?.trim()) {
      throw new Error('补写草案至少需要填写标题、章节目标或章节大纲');
    }
    const saved = await workflow.saveDraft(activeDraft, {
      payload: isVolumes ? serializeVolumesPayload(volumeItems) : isChapterPlans
        ? serializeChapterPlansPayload(volume?.id ?? null, planItems) : serializeChapterPlanPayload(singlePlanForm),
      feedback: feedback.trim() || undefined,
    });
    if (saved) { setActiveDraft(saved); setDirty(false); }
    return saved;
  }

  const handleStartFresh = () => workflow.runAction('generate', async () => {
    setFreshMode(false);
    await workflow.startGenerate({});
  }, '提交生成失败');

  const handleRegenerateWithFeedback = () => workflow.runAction('regenerate', async () => {
    if (!feedback.trim()) { Notification.warning({ title: '请先填写修改意见' }); return; }
    const latest = await saveEdits();
    if (latest) await workflow.startGenerate({
      feedback: feedback.trim(), sourceDraftId: latest.id,
      count: Math.min(isVolumes ? 6 : 12, Math.max(1, (isVolumes ? volumeItems : planItems).length || count)),
    }, [latest]);
  }, '按意见重拟失败');

  const handleApply = () => workflow.runAction('apply', async () => {
    if (!isSinglePlan && !selectedIndexes.length) { Notification.warning({ title: isVolumes ? '请至少勾选一个要写入的分卷' : '请至少勾选一条要写入的章节计划' }); return; }
    const latest = await saveEdits();
    if (!latest || !await workflow.applyDraft(latest, isSinglePlan ? {} : { selectedIndexes })) return;
    Notification.success({ title: isVolumes ? `已追加 ${selectedIndexes.length} 个分卷` : isChapterPlans
      ? `已追加 ${selectedIndexes.length} 条章节计划（草稿态）` : '已将补写内容应用到当前章节计划' });
    onClose();
  }, '应用草案失败');

  const handleDiscard = () => workflow.runAction('discard', async () => {
    if (activeDraft && await workflow.discardDraft(activeDraft)) { setActiveDraft(undefined); setDirty(false); onClose(); }
  }, '放弃草案失败', '已放弃该待审草案');

  function updateVolumeField(index: number, key: keyof VolumeDraftItem, value: string) {
    setVolumeItems((items) => items.map((item, idx) => idx === index ? { ...item, [key]: value } : item));
    setDirty(true);
  }

  function updatePlanField(index: number, key: keyof ChapterPlanDraftItem, value: string | string[]) {
    setPlanItems((items) => items.map((item, idx) => idx === index ? { ...item, [key]: value } : item));
    setDirty(true);
  }

  function toggleIndex(index: number, checked: boolean) {
    setSelectedIndexes((current) => checked ? [...new Set([...current, index])].sort((a, b) => a - b) : current.filter((idx) => idx !== index));
  }

  function handleAddItem() {
    const nextIndex = batchItemsCount;
    if (isVolumes) setVolumeItems([...volumeItems, createEmptyVolumeDraftItem()]);
    else setPlanItems([...planItems, createEmptyChapterPlanDraftItem()]);
    setSelectedIndexes([...selectedIndexes, nextIndex]);
    setActiveIndex(nextIndex);
    setViewMode('focused');
    setDirty(true);
  }

  function removeItem(index: number) {
    const nextLength = batchItemsCount - 1;
    if (isVolumes) setVolumeItems(volumeItems.filter((_, idx) => idx !== index));
    else setPlanItems(planItems.filter((_, idx) => idx !== index));
    setSelectedIndexes(selectedIndexes.filter((idx) => idx !== index).map((idx) => idx > index ? idx - 1 : idx));
    setActiveIndex((current) => Math.max(0, Math.min(current >= index ? current - 1 : current, nextLength - 1)));
    setDirty(true);
  }

  const batchItems = isVolumes ? volumeItems : planItems;
  const batchItemsCount = batchItems.length;
  const safeActiveIndex = batchItemsCount > 0 ? Math.min(activeIndex, batchItemsCount - 1) : 0;
  const allSelected = batchItemsCount > 0 && selectedIndexes.length === batchItemsCount;
  const activeSelected = selectedIndexes.includes(safeActiveIndex);
  const dialogTitle = isVolumes ? '书灵排卷 · 规划分卷结构' : isChapterPlans
    ? `书灵拆章 · ${volume ? volume.title : '未分卷计划'}` : `书灵补写 · ${plan?.title || `章节计划 #${plan?.orderIndex ?? 0}`}`;
  const reviewFeedbackPlaceholder = isVolumes
    ? '写下修改意见按批注重拟（如：拉大二三卷矛盾、增加阵营内部分裂）…'
    : isChapterPlans
      ? '写下修改意见按批注重拟（如：前两章节奏再紧凑些、把码头夜探提前）…'
      : '写下修改意见按批注重拟（如：补清主角抉择理由、增加旧账本伏笔）…';

  return <AiWorkflowSheet visible title={dialogTitle} projectId={projectId} contextLabel="卷章规划 · 灵光待审"
    streaming={stream.active} closeDisabled={Boolean(busyAction)} dirty={dirty} onCancel={onClose}
    previewLoading={workflow.previewLoading} previewError={workflow.previewError} onRetryPreview={workflow.reloadPreview}
    compareSlot={isSinglePlan && plan ? <div><h3>{plan.title}</h3><p>{plan.goal}</p><p>{plan.outline}</p>
      <p>{Array.isArray(plan.constraints) ? plan.constraints.filter((item): item is string => typeof item === 'string').join('\n') : ''}</p>
    </div> : undefined}
    ribbonSlot={<div className="spirit-planning-ai-ribbon">
      <AiInstructionInput label={showReviewView ? '修改意见' : '递笺要求'} rows={1} value={showReviewView ? feedback : instruction}
        onChange={showReviewView ? setFeedback : setInstruction} disabled={stream.active || Boolean(busyAction)}
        placeholder={showReviewView ? reviewFeedbackPlaceholder : '交代方向、节奏与重点…'} />
      <GenerationSources sources={sources} title="金线参考" />
      <Button className="spirit-ai-button" size="small" disabled={Boolean(busyAction) || (showReviewView && !feedback.trim())}
        onClick={() => { if (stream.active) void stream.stop(); else if (showReviewView) void handleRegenerateWithFeedback(); else void handleStartFresh(); }}>
        {stream.active ? '停止生成' : showReviewView ? '按意见重拟' : isVolumes ? '开始排卷' : isChapterPlans ? '开始拆章' : '开始补写章纲'}
      </Button>
    </div>}
    footerActions={showReviewView ? <div className="spirit-planning-ai-footer paper-header paper-meta-row">
      <Space><Popconfirm title="确认放弃这份待审草案？" content="放弃后不会修改现有分卷或章节计划。" onConfirm={handleDiscard}>
        <Button type="danger" theme="borderless" loading={busyAction === 'discard'} disabled={Boolean(busyAction)}>放弃草案</Button>
      </Popconfirm><Button theme="borderless" disabled={Boolean(busyAction)} onClick={() => setFreshMode(true)}>重新起草</Button></Space>
      <Space>{dirty && <Button loading={busyAction === 'save'} disabled={Boolean(busyAction)}
        onClick={() => workflow.runAction('save', async () => { await saveEdits(); }, '保存草案失败', '草案修改已保存')}>保存修改</Button>}
        <SpiritPrimaryButton loading={busyAction === 'apply'} disabled={Boolean(busyAction) || (!isSinglePlan && !selectedIndexes.length)} onClick={handleApply}>
          {isVolumes ? `追加写入选中分卷（${selectedIndexes.length}）` : isChapterPlans ? `追加写入选中计划（${selectedIndexes.length}）` : '应用补写到当前计划'}
        </SpiritPrimaryButton></Space>
    </div> : null}>
    <div className="spirit-planning-ai-body paper-list">
      <div className="spirit-planning-ai-banner">
        <div className="spirit-planning-ai-banner__copy">
          <Text size="small" type="tertiary">{isVolumes
            ? `已有 ${existingVolumeCount} 个分卷 · 仅追加勾选的新分卷，不覆盖既有卷纲。`
            : isChapterPlans
              ? `当前范围已有 ${existingPlanCount} 条计划 · 应用后存为待确认草稿，不自动落印化章。`
              : '应用时仅更新标题、目标、大纲、POV 与约束，保留分卷归属与正史状态。'}</Text>
        </div>
        {activeDraft ? <SpiritSealTag tone="lilac">待审灵稿</SpiritSealTag> : null}
      </div>

      {showStreamView ? <StreamingPreview title={isVolumes ? '书灵正在谋篇排卷…' : isChapterPlans ? '书灵正在逐章拆解…' : '书灵正在补写章纲…'}
        status={stream.progress?.status ?? (stream.error ? 'failed' : 'pending')} hasText={Boolean(stream.progress?.text)}
        taskId={stream.progress?.taskId} startedAt={stream.progress?.startedAt} connecting={stream.connecting} error={stream.error}
        onStop={stream.active ? stream.stop : undefined} stopping={stream.stopping} onReturn={!stream.active ? stream.dismiss : undefined} returnLabel={activeDraft ? '返回待审草案' : '返回重新配置'}
        groups={(isVolumes ? volumesPreviewGroups : isChapterPlans ? chapterPlansPreviewGroups : chapterPlanPreviewGroups)(stream.progress?.text ?? '')}
        sources={sources} sourceDescription="系统仅自动带入小说设定、已确认实体、前序卷章与当前规划目标。" />
        : showReviewView ? <div className="spirit-planning-ai-review">
          {!isSinglePlan ? <>
            <div className="spirit-planning-ai-review__head">
              <Checkbox checked={allSelected} indeterminate={selectedIndexes.length > 0 && !allSelected}
                onChange={(event) => setSelectedIndexes(event.target.checked ? Array.from({ length: batchItemsCount }, (_, index) => index) : [])}>
                全选（已选 {selectedIndexes.length} / {batchItemsCount} {unitLabel}）
              </Checkbox>
              <div className="spirit-planning-ai-review__controls">
                <div className="spirit-planning-ai-view-toggle" role="group" aria-label="审阅视图切换">
                  <button type="button" className={viewMode === 'focused' ? 'is-active' : ''} aria-pressed={viewMode === 'focused'} onClick={() => setViewMode('focused')}>
                    逐{unitLabel}细修
                  </button>
                  <button type="button" className={viewMode === 'overview' ? 'is-active' : ''} aria-pressed={viewMode === 'overview'} onClick={() => setViewMode('overview')}>
                    总览全{unitLabel}
                  </button>
                </div>
                <Button size="small" icon={<IconPlus />} theme="light" onClick={handleAddItem}>{isVolumes ? '手动加一卷' : '手动加一章'}</Button>
              </div>
            </div>

            {viewMode === 'focused' ? <>
              <nav className="spirit-planning-ai-strip" aria-label={isVolumes ? '候选分卷索引' : '候选章节计划索引'}>
                {batchItems.map((item, index) => <div key={index}
                  className={`spirit-planning-ai-pill${index === safeActiveIndex ? ' is-active' : ''}${selectedIndexes.includes(index) ? ' is-selected' : ' is-unselected'}`}>
                  <Checkbox checked={selectedIndexes.includes(index)}
                    onChange={(event) => toggleIndex(index, Boolean(event.target.checked))}>
                    第 {index + 1} {unitLabel}
                  </Checkbox>
                  <button type="button" className="spirit-planning-ai-pill__trigger"
                    aria-current={index === safeActiveIndex ? 'true' : undefined}
                    onClick={() => setActiveIndex(index)}>
                    {item.title.trim() || (isVolumes ? '未命名分卷' : '未命名章节')}
                  </button>
                </div>)}
              </nav>

              {batchItemsCount > 0 ? <article className={`spirit-planning-ai-sheet${activeSelected ? ' is-selected' : ' is-unselected'}`}>
                <header className="spirit-planning-ai-sheet__head">
                  <div className="spirit-planning-ai-sheet__meta">
                    <span className="spirit-planning-ai-sheet__index">第 {safeActiveIndex + 1} / {batchItemsCount} {isVolumes ? '卷' : '章计划'}</span>
                    <span className={`spirit-planning-ai-sheet__badge${activeSelected ? ' is-selected' : ''}`}>{activeSelected ? '将写入正稿' : '未勾选 · 暂不写入'}</span>
                  </div>
                  <div className="spirit-planning-ai-sheet__nav">
                    <Button size="small" theme="borderless" disabled={safeActiveIndex <= 0} onClick={() => setActiveIndex(safeActiveIndex - 1)}>上一{unitLabel}</Button>
                    <Button size="small" theme="borderless" disabled={safeActiveIndex >= batchItemsCount - 1} onClick={() => setActiveIndex(safeActiveIndex + 1)}>下一{unitLabel}</Button>
                    <Button size="small" theme="borderless" type="danger" icon={<IconDelete />}
                      aria-label={`移除第 ${safeActiveIndex + 1} ${isVolumes ? '卷' : '章计划'}`}
                      disabled={batchItemsCount <= 1} onClick={() => removeItem(safeActiveIndex)} />
                  </div>
                </header>
                {isVolumes ? <div className="spirit-planning-ai-paper-fields">
                  <label className="spirit-paper-field spirit-paper-field--title">
                    <span>分卷名称</span>
                    <Input value={volumeItems[safeActiveIndex].title} onChange={(value) => updateVolumeField(safeActiveIndex, 'title', value)} placeholder="例如：第一卷 雾港暗潮" />
                  </label>
                  <label className="spirit-paper-field">
                    <span>分卷目标</span>
                    <TextArea autosize={{ minRows: 2 }} value={volumeItems[safeActiveIndex].goal ?? ''} onChange={(value) => updateVolumeField(safeActiveIndex, 'goal', value)} placeholder="这一卷的核心冲突推进与人物成长目标…" />
                  </label>
                  <label className="spirit-paper-field">
                    <span>卷纲梗概</span>
                    <TextArea autosize={{ minRows: 4 }} value={volumeItems[safeActiveIndex].summary ?? ''} onChange={(value) => updateVolumeField(safeActiveIndex, 'summary', value)} placeholder="这一卷的起承转合、关键转折与收束…" />
                  </label>
                </div> : renderPlanFields(planItems[safeActiveIndex], (key, value) => updatePlanField(safeActiveIndex, key, value), false)}
              </article> : null}
            </> : <div className="spirit-planning-ai-overview" aria-label={isVolumes ? '全卷总览' : '全章总览'}>
              {batchItems.map((item, index) => {
                const isSelected = selectedIndexes.includes(index);
                const planItem = !isVolumes ? planItems[index] : undefined;
                const volumeItem = isVolumes ? volumeItems[index] : undefined;
                return <article key={index} className={`spirit-planning-ai-overview__item${isSelected ? ' is-selected' : ' is-unselected'}`}>
                  <header className="spirit-planning-ai-overview__head">
                    <Checkbox checked={isSelected} onChange={(event) => toggleIndex(index, Boolean(event.target.checked))}>
                      第 {index + 1} {unitLabel}
                    </Checkbox>
                    <h4 className="spirit-planning-ai-overview__title">{item.title.trim() || (isVolumes ? '未命名分卷' : '未命名章节')}</h4>
                    {planItem?.pov?.trim() ? <span className="spirit-planning-ai-overview__pov">视角 · {planItem.pov}</span> : null}
                    <Button size="small" theme="borderless" onClick={() => { setActiveIndex(index); setViewMode('focused'); }}>细修此{unitLabel}</Button>
                  </header>
                  <div className="spirit-planning-ai-overview__body">
                    {volumeItem ? <>
                      {volumeItem.goal?.trim() ? <p><strong>目标：</strong>{volumeItem.goal}</p> : null}
                      {volumeItem.summary?.trim() ? <p className="spirit-planning-ai-overview__prose">{volumeItem.summary}</p> : <p className="spirit-planning-ai-overview__empty">暂无卷纲梗概</p>}
                    </> : planItem ? <>
                      {planItem.goal?.trim() ? <p><strong>目标：</strong>{planItem.goal}</p> : null}
                      {planItem.outline?.trim() ? <p className="spirit-planning-ai-overview__prose">{planItem.outline}</p> : <p className="spirit-planning-ai-overview__empty">暂无章节大纲</p>}
                      {planItem.constraints?.length ? <ul className="spirit-planning-ai-overview__constraints">{planItem.constraints.map((line, lineIdx) => <li key={lineIdx}>{line}</li>)}</ul> : null}
                    </> : null}
                  </div>
                </article>;
              })}
            </div>}
          </> : <article className="spirit-planning-ai-sheet is-selected">
            <header className="spirit-planning-ai-sheet__head">
              <div className="spirit-planning-ai-sheet__meta">
                <span className="spirit-planning-ai-sheet__index">章节计划补写草案</span>
                <span className="spirit-planning-ai-sheet__badge is-selected">审阅后覆盖当前计划内容字段</span>
              </div>
            </header>
            {renderPlanFields(singlePlanForm, (key, value) => { setSinglePlanForm({ ...singlePlanForm, [key]: value }); setDirty(true); }, true)}
          </article>}
        </div> : <div className="spirit-planning-ai-compose paper-list">
          {!isSinglePlan && <div className="spirit-planning-ai-count-row paper-toolbar--center paper-card paper-card--inset paper-card--flat"><label htmlFor="planning-ai-count"><Text strong>{isVolumes ? '期望规划卷数' : '期望拆解章数'}</Text>
            <Text type="tertiary" size="small" style={{ display: 'block' }}>{isVolumes ? '建议 2–4 卷起势，单次支持 1–6 卷。' : '建议按阶段每次拆解 3–8 章，单次支持 1–12 章。'}</Text></label>
            <InputNumber id="planning-ai-count" min={1} max={isVolumes ? 6 : 12} value={count} onChange={(value) => setCount(typeof value === 'number' ? value : isVolumes ? 3 : 5)} style={{ width: 110 }} /></div>}
          <div className="spirit-planning-ai-compose__actions paper-header">{activeDraft ? <Button theme="borderless" onClick={() => setFreshMode(false)}>返回已有待审草案</Button> : <span />}<Text type="tertiary">在上方递笺，结果先存为待审灵稿。</Text></div>
        </div>}
    </div>
  </AiWorkflowSheet>;
}

function renderPlanFields(item: ChapterPlanDraftItem | ChapterPlanDraftPayload, update: (key: keyof ChapterPlanDraftItem, value: string | string[]) => void, single: boolean) {
  return <div className="spirit-planning-ai-paper-fields spirit-planning-ai-paper-fields--plan">
    <div className="spirit-planning-ai-plan-top">
      <label className="spirit-paper-field spirit-paper-field--title">
        <span>计划标题</span>
        <Input value={item.title ?? ''} onChange={(value) => update('title', value)} placeholder={single ? undefined : '章节计划标题'} />
      </label>
      <label className="spirit-paper-field spirit-paper-field--pov">
        <span>POV / 视角</span>
        <Input value={item.pov ?? ''} onChange={(value) => update('pov', value)} placeholder={single ? undefined : '例如：林砚（可选）'} />
      </label>
    </div>
    <label className="spirit-paper-field">
      <span>章节目标</span>
      <TextArea autosize={{ minRows: 2 }} value={item.goal ?? ''} onChange={(value) => update('goal', value)} placeholder="本章推动的情节核心或信息揭露…" />
    </label>
    <label className="spirit-paper-field">
      <span>章节大纲</span>
      <TextArea autosize={{ minRows: single ? 5 : 4 }} value={item.outline ?? ''} onChange={(value) => update('outline', value)} placeholder="逐场次或起承转合的细化走向…" />
    </label>
    <label className="spirit-paper-field">
      <span>约束 / 伏笔提醒（每行一条）</span>
      <TextArea autosize={{ minRows: 2 }} value={constraintsToLines(item.constraints)} onChange={(value) => update('constraints', linesToConstraints(value))} placeholder="需要照应的伏笔、禁忌或人物状态…" />
    </label>
  </div>;
}
