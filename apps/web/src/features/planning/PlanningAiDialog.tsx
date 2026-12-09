import { useEffect, useState } from 'react';
import './planningTracingSheet.css';
import './planningPaper.css';
import { Button, Checkbox, Input, InputNumber, Notification, Popconfirm, Space, TextArea, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconPlus } from '@douyinfe/semi-icons';
import { AiWorkflowSheet } from '../../shared/ui/workbench/AiWorkflowSheet';
import { StreamingPreview } from '../../shared/ui/workbench/StreamingPreview';
import { GenerationSources } from '../../shared/ui/workbench/GenerationSources';
import { AiInstructionInput } from '../../shared/ui/workbench/AiInstructionInput';
import { BookSpiritAvatar, SpiritPrimaryButton, SpiritSealTag } from '../../shared/ui/book-spirit';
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
  if (!props.visible || (props.mode === 'chapter_plan' && !props.plan)) return null;
  return <PlanningAiDialogBody key={`${props.mode}:${props.projectId}:${props.volume?.id}:${props.plan?.id}`} {...props} />;
}

function PlanningAiDialogBody({
  mode, projectId, volume, plan, existingVolumeCount, existingPlanCount, pendingDraft, onClose, onDraftsChanged, onApplied,
}: PlanningAiDialogProps) {
  const isVolumes = mode === 'volumes';
  const isChapterPlans = mode === 'chapter_plans';
  const isSinglePlan = mode === 'chapter_plan';
  const storageKey = isVolumes ? volumesStorageKey(projectId) : isChapterPlans ? chapterPlansStorageKey(projectId, volume?.id) : chapterPlanStorageKey(projectId, plan!.id);
  const [count, setCount] = useState(isVolumes ? 3 : 5);
  const [instruction, setInstruction] = useState('');
  const [freshMode, setFreshMode] = useState(false);
  const [activeDraft, setActiveDraft] = useState(pendingDraft);
  const [volumeItems, setVolumeItems] = useState(() => normalizeVolumesPayload(pendingDraft?.payload));
  const [planItems, setPlanItems] = useState(() => normalizeChapterPlansPayload(pendingDraft?.payload));
  const [singlePlanForm, setSinglePlanForm] = useState(() => normalizeChapterPlanPayload(pendingDraft?.payload));
  const [selectedIndexes, setSelectedIndexes] = useState(() => (isVolumes ? volumeItems : planItems).map((_, index) => index));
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
    if (isSinglePlan && !singlePlanForm.title?.trim() && !singlePlanForm.goal?.trim() && !singlePlanForm.outline?.trim()) throw new Error('补写草案至少需要填写标题、章节目标或章节大纲');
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
    if (!feedback.trim()) { Notification.warning({ title: '请先填写修改反馈' }); return; }
    const latest = await saveEdits();
    if (latest) await workflow.startGenerate({
      feedback: feedback.trim(), sourceDraftId: latest.id,
      count: Math.min(isVolumes ? 6 : 12, Math.max(1, (isVolumes ? volumeItems : planItems).length || count)),
    }, [latest]);
  }, '按反馈重新生成失败');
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
  function removeItem(index: number) {
    if (isVolumes) setVolumeItems(volumeItems.filter((_, idx) => idx !== index));
    else setPlanItems(planItems.filter((_, idx) => idx !== index));
    setSelectedIndexes(selectedIndexes.filter((idx) => idx !== index).map((idx) => idx > index ? idx - 1 : idx));
    setDirty(true);
  }
  const batchItemsCount = (isVolumes ? volumeItems : planItems).length;
  const allSelected = batchItemsCount > 0 && selectedIndexes.length === batchItemsCount;
  const dialogTitle = isVolumes ? '书灵排卷 · 规划分卷结构' : isChapterPlans
    ? `书灵拆章 · ${volume ? volume.title : '未分卷计划'}` : `书灵补写 · ${plan?.title || `章节计划 #${plan?.orderIndex ?? 0}`}`;
  return <AiWorkflowSheet visible title={dialogTitle} projectId={projectId} contextLabel="卷章规划 · 灵光待审"
    streaming={stream.active} closeDisabled={Boolean(busyAction)} dirty={dirty} onCancel={onClose}
    previewLoading={workflow.previewLoading} previewError={workflow.previewError} onRetryPreview={workflow.reloadPreview}
    compareSlot={isSinglePlan && plan ? <div><h3>{plan.title}</h3><p>{plan.goal}</p><p>{plan.outline}</p>
      <p>{Array.isArray(plan.constraints) ? plan.constraints.filter((item): item is string => typeof item === 'string').join('\n') : ''}</p>
    </div> : undefined}
    ribbonSlot={<div className="spirit-planning-ai-ribbon">
      <AiInstructionInput label={showReviewView ? '重拟批注' : '递笺要求'} rows={1} value={showReviewView ? feedback : instruction}
        onChange={showReviewView ? setFeedback : setInstruction} disabled={stream.active || Boolean(busyAction)} placeholder="交代方向、节奏与重点…" />
      <GenerationSources sources={sources} title="金线参考" />
      <Button className="spirit-ai-button" size="small" disabled={Boolean(busyAction) || (showReviewView && !feedback.trim())}
        onClick={() => { if (stream.active) void stream.stop(); else if (showReviewView) void handleRegenerateWithFeedback(); else void handleStartFresh(); }}>
        {stream.active ? '停止生成' : showReviewView ? '按批注重拟' : isVolumes ? '开始排卷' : isChapterPlans ? '开始拆章' : '开始补写章纲'}
      </Button>
    </div>}
    footerActions={showReviewView ? <div className="spirit-planning-ai-footer paper-header paper-meta-row">
      <Space><Popconfirm title="确认放弃这份待审草案？" content="放弃后不会修改现有分卷或章节计划。" onConfirm={handleDiscard}>
        <Button type="danger" theme="borderless" loading={busyAction === 'discard'} disabled={Boolean(busyAction)}>放弃草案</Button>
      </Popconfirm><Button theme="borderless" disabled={Boolean(busyAction)} onClick={() => setFreshMode(true)}>重新生成</Button></Space>
      <Space>{dirty && <Button loading={busyAction === 'save'} disabled={Boolean(busyAction)}
        onClick={() => workflow.runAction('save', async () => { await saveEdits(); }, '保存草案失败', '草案修改已保存')}>保存修改</Button>}
        <SpiritPrimaryButton loading={busyAction === 'apply'} disabled={Boolean(busyAction) || (!isSinglePlan && !selectedIndexes.length)} onClick={handleApply}>
          {isVolumes ? `追加写入选中分卷（${selectedIndexes.length}）` : isChapterPlans ? `追加写入选中计划（${selectedIndexes.length}）` : '应用补写到当前计划'}
        </SpiritPrimaryButton></Space>
    </div> : null}>
    <div className="spirit-planning-ai-body paper-list">
      <div className="spirit-planning-ai-banner"><BookSpiritAvatar size="sm" mood={stream.active ? 'writing' : activeDraft ? 'draft' : 'idle'} />
        <div className="spirit-planning-ai-banner__copy paper-list paper-list--fields">
          <Text strong>{isVolumes ? '按项目立意、世界观与已确认设定续排分卷草案'
            : isChapterPlans ? `为「${volume ? volume.title : '未分卷计划'}」拆解可落地的章节计划序列` : '结合同卷上下文与已确认设定，补写并细化当前章节计划'}</Text>
          <Text size="small" type="tertiary">{isVolumes ? `当前已有 ${existingVolumeCount} 个分卷；应用时仅追加勾选的新分卷，不会覆盖既有分卷。` : isChapterPlans
            ? `当前范围已有 ${existingPlanCount} 条章节计划；应用后创建为待确认草稿，不会自动落印化章。` : '应用时仅更新标题、目标、大纲、POV 与约束字段，保留分卷归属、正式章节关联与正史状态。'}</Text>
        </div>
        {activeDraft ? <SpiritSealTag tone="lilac">待审草案</SpiritSealTag> : null}
      </div>
      {showStreamView ? <StreamingPreview title={isVolumes ? '书灵正在谋篇排卷…' : isChapterPlans ? '书灵正在逐章拆解…' : '书灵正在补写章纲…'}
        status={stream.progress?.status ?? (stream.error ? 'failed' : 'pending')} hasText={Boolean(stream.progress?.text)}
        taskId={stream.progress?.taskId} startedAt={stream.progress?.startedAt} connecting={stream.connecting} error={stream.error}
        onStop={stream.active ? stream.stop : undefined} stopping={stream.stopping} onReturn={!stream.active ? stream.dismiss : undefined} returnLabel={activeDraft ? '返回待审草案' : '返回重新配置'}
        groups={(isVolumes ? volumesPreviewGroups : isChapterPlans ? chapterPlansPreviewGroups : chapterPlanPreviewGroups)(stream.progress?.text ?? '')}
        sources={sources} sourceDescription="系统仅自动带入小说设定、已确认实体、前序卷章与当前规划目标。" />
        : showReviewView ? <div className="spirit-planning-ai-review paper-list">
          {!isSinglePlan ? <>
            <div className="spirit-planning-ai-review__head paper-header paper-meta-row"><Checkbox checked={allSelected} indeterminate={selectedIndexes.length > 0 && !allSelected}
              onChange={(event) => setSelectedIndexes(event.target.checked ? Array.from({ length: batchItemsCount }, (_, index) => index) : [])}>
              全选（已选 {selectedIndexes.length} / {batchItemsCount} {isVolumes ? '卷' : '章'}）
            </Checkbox><Button size="small" icon={<IconPlus />} theme="light" onClick={() => {
              if (isVolumes) setVolumeItems([...volumeItems, createEmptyVolumeDraftItem()]);
              else setPlanItems([...planItems, createEmptyChapterPlanDraftItem()]);
              setSelectedIndexes([...selectedIndexes, batchItemsCount]); setDirty(true);
            }}>{isVolumes ? '手动加一卷' : '手动加一章'}</Button></div>
            <div className="spirit-planning-ai-cards paper-list paper-list--sections">{(isVolumes ? volumeItems : planItems).map((item, index) => <article key={index} className={`spirit-planning-ai-card ${selectedIndexes.includes(index) ? 'is-selected' : ''} paper-card paper-card--flat paper-list paper-list--sections`}>
              <div className="spirit-planning-ai-card__head paper-header"><Checkbox checked={selectedIndexes.includes(index)}
                onChange={(event) => setSelectedIndexes(event.target.checked ? [...new Set([...selectedIndexes, index])].sort((a, b) => a - b) : selectedIndexes.filter((idx) => idx !== index))}>
                第 {index + 1} {isVolumes ? '卷' : '章计划'}
              </Checkbox><Button size="small" theme="borderless" type="danger" icon={<IconDelete />} aria-label={`移除第 ${index + 1} ${isVolumes ? '卷' : '章计划'}`}
                disabled={batchItemsCount <= 1} onClick={() => removeItem(index)} /></div>
              {isVolumes ? <div className="spirit-planning-ai-fields paper-list">
                <label className="spirit-planning-ai-field paper-list paper-list--fields"><span>分卷名称</span><Input value={item.title} onChange={(value) => updateVolumeField(index, 'title', value)} placeholder="例如：第一卷 雾港暗潮" /></label>
                <label className="spirit-planning-ai-field paper-list paper-list--fields"><span>分卷目标</span><TextArea autosize={{ minRows: 2, maxRows: 5 }} value={item.goal ?? ''} onChange={(value) => updateVolumeField(index, 'goal', value)} /></label>
                <label className="spirit-planning-ai-field paper-list paper-list--fields"><span>卷纲梗概</span><TextArea autosize={{ minRows: 3, maxRows: 7 }} value={volumeItems[index].summary ?? ''} onChange={(value) => updateVolumeField(index, 'summary', value)} /></label>
              </div> : renderPlanFields(planItems[index], (key, value) => updatePlanField(index, key, value), false)}
            </article>)}</div>
          </> : <div className="spirit-planning-ai-single"><Title heading={6}>审阅章节计划补写草案</Title>
            {renderPlanFields(singlePlanForm, (key, value) => { setSinglePlanForm({ ...singlePlanForm, [key]: value }); setDirty(true); }, true)}
          </div>}
          <section className="spirit-planning-ai-feedback"><AiInstructionInput label="不满意？写下修改意见让书灵按反馈重写（自动保留你已编辑的内容）"
            value={feedback} onChange={setFeedback} rows={3} disabled={Boolean(busyAction)} placeholder={isVolumes
              ? '例如：把第二卷和第三卷的矛盾拉得更开，增加主角阵营内部分裂线' : isChapterPlans
              ? '例如：前两章节奏再紧凑些，把码头夜探提前到第二章' : '例如：补清主角在压力下的抉择理由，增加一条关于旧账本的伏笔约束'} />
            <Button onClick={handleRegenerateWithFeedback} disabled={Boolean(busyAction) || !feedback.trim()}>按反馈重新生成</Button></section>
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
  return <div className="spirit-planning-ai-fields spirit-planning-ai-fields--grid paper-list">
    <label className="spirit-planning-ai-field paper-list paper-list--fields"><span>计划标题</span><Input value={item.title ?? ''} onChange={(value) => update('title', value)} placeholder={single ? undefined : '章节计划标题'} /></label>
    <label className="spirit-planning-ai-field paper-list paper-list--fields"><span>POV / 视角</span><Input value={item.pov ?? ''} onChange={(value) => update('pov', value)} placeholder={single ? undefined : '例如：林砚（可选）'} /></label>
    <label className="spirit-planning-ai-field is-full paper-list paper-list--fields"><span>章节目标</span><TextArea autosize={{ minRows: 2, maxRows: single ? 5 : 4 }} value={item.goal ?? ''} onChange={(value) => update('goal', value)} /></label>
    <label className="spirit-planning-ai-field is-full paper-list paper-list--fields"><span>章节大纲</span>
      <TextArea autosize={{ minRows: single ? 4 : 3, maxRows: single ? 9 : 7 }} value={item.outline ?? ''} onChange={(value) => update('outline', value)} />
    </label>
    <label className="spirit-planning-ai-field is-full paper-list paper-list--fields"><span>约束 / 伏笔提醒（每行一条）</span>
      <TextArea autosize={{ minRows: 2, maxRows: single ? 6 : 5 }} value={constraintsToLines(item.constraints)} onChange={(value) => update('constraints', linesToConstraints(value))} />
    </label>
  </div>;
}
