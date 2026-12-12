import { useEffect, useState } from 'react';
import './chapterWorkspace.css';
import './chapterSceneAiReview.css';
import { Button, Checkbox, Input, InputNumber, Notification, Select, TextArea, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconPlus } from '@douyinfe/semi-icons';
import { AiWorkflowSheet } from '../../shared/ui/workbench/AiWorkflowSheet';
import { GenerationSources } from '../../shared/ui/workbench/GenerationSources';
import { AiInstructionInput } from '../../shared/ui/workbench/AiInstructionInput';
import { SpiritPrimaryButton, SpiritSealTag } from '../../shared/ui/book-spirit';
import { previewChapterScenesContext, previewScenePlanContext, startChapterScenesStream, startScenePlanStream } from '../ai-drafts/api';
import { useAiDraftWorkflow } from '../ai-drafts/useAiDraftWorkflow';
import type { ChapterSceneDraftItem, GeneratedDraft } from '../ai-drafts/types';
import type { Chapter } from './types';
import type { Scene, ScenePlan } from './sceneTypes';
import {
  buildSceneGenerationSources, chapterScenesPreviewGroups, chapterScenesStorageKey, createEmptyChapterSceneItem,
  normalizeChapterScenesPayload, normalizeScenePlanPayload, scenePlanFieldMeta, scenePlanPreviewGroups,
  scenePlanStorageKey, serializeChapterScenesPayload, serializeScenePlanPayload,
} from './sceneGenerationModel';

const { Text, Title } = Typography;
export type SceneAiMode = 'chapter_scenes' | 'scene_plan';
type OptionItem = { value: string; label: string };
export interface ChapterSceneAiDialogProps {
  visible: boolean;
  mode: SceneAiMode;
  projectId: string;
  chapter: Chapter;
  scene?: Scene;
  existingSceneCount: number;
  hasCurrentPlan?: boolean;
  currentPlan?: ScenePlan | null;
  pendingDraft?: GeneratedDraft;
  characterOptions: OptionItem[];
  locationOptions: OptionItem[];
  onClose: () => void;
  onDraftsChanged: () => Promise<void>;
  onApplied: (draft: GeneratedDraft, appliedDraft: GeneratedDraft) => Promise<void>;
}

export function ChapterSceneAiDialog(props: ChapterSceneAiDialogProps) {
  if (!props.visible || (props.mode === 'scene_plan' && !props.scene)) return null;
  return <ChapterSceneAiDialogBody key={`${props.mode}:${props.projectId}:${props.chapter.id}:${props.scene?.id}`} {...props} />;
}

function ChapterSceneAiDialogBody({
  mode, projectId, chapter, scene, existingSceneCount, hasCurrentPlan, currentPlan, pendingDraft,
  characterOptions, locationOptions, onClose, onDraftsChanged, onApplied,
}: ChapterSceneAiDialogProps) {
  const isBreakdown = mode === 'chapter_scenes';
  const storageKey = isBreakdown ? chapterScenesStorageKey(projectId, chapter.id) : scenePlanStorageKey(projectId, scene!.id);
  const [count, setCount] = useState(3);
  const [instruction, setInstruction] = useState('');
  const [freshMode, setFreshMode] = useState(false);
  const [activeDraft, setActiveDraft] = useState(pendingDraft);
  const [sceneItems, setSceneItems] = useState(() => normalizeChapterScenesPayload(pendingDraft?.payload));
  const [selectedIndexes, setSelectedIndexes] = useState(() => sceneItems.map((_, index) => index));
  const [activeIndex, setActiveIndex] = useState(0);
  const [viewMode, setViewMode] = useState<'focused' | 'overview'>('focused');
  const [planForm, setPlanForm] = useState(() => normalizeScenePlanPayload(pendingDraft?.payload));
  const [activatePlan, setActivatePlan] = useState(true);
  const [dirty, setDirty] = useState(false);
  const workflow = useAiDraftWorkflow({
    visible: true, projectId, scopeKey: storageKey, storageKey, previewKey: String(count), editorKey: activeDraft?.id,
    loadPreview: () => isBreakdown ? previewChapterScenesContext(projectId, { chapterId: chapter.id, count })
      : previewScenePlanContext(projectId, { chapterId: chapter.id, sceneId: scene!.id }),
    startStream: (params: { feedback?: string; sourceDraftId?: string; count?: number }, requestKey) => {
      const input = { chapterId: chapter.id, instruction: instruction.trim() || undefined, ...params, requestKey };
      return isBreakdown ? startChapterScenesStream(projectId, { ...input, count: params.count ?? count })
        : startScenePlanStream(projectId, { ...input, sceneId: scene!.id });
    },
    acceptDraft: (draft) => draft.targetType === mode && draft.targetId === (isBreakdown ? chapter.id : scene!.id),
    onGenerated: (drafts) => { if (drafts[0]) loadDraft(drafts[0]); setFreshMode(false); },
    generatedTitle: isBreakdown ? '书灵已完成场景拆解，请审阅后再写入本章' : '书灵已生成场景计划草案，请审阅后再应用',
    onDraftsChanged, onApplied,
  });
  const { stream, feedback, setFeedback, busyAction } = workflow;
  function loadDraft(draft: GeneratedDraft) {
    setActiveDraft(draft);
    setFeedback(draft.feedback ?? '');
    setDirty(false);
    const items = normalizeChapterScenesPayload(draft.payload);
    setSceneItems(items);
    setSelectedIndexes(items.map((_, index) => index));
    setActiveIndex(0);
    setViewMode('focused');
    setPlanForm(normalizeScenePlanPayload(draft.payload));
  }
  useEffect(() => {
    if (!pendingDraft) setActiveDraft(undefined);
    else if (!activeDraft || (activeDraft.id === pendingDraft.id && activeDraft.updatedAt !== pendingDraft.updatedAt && !dirty)) loadDraft(pendingDraft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingDraft?.id, pendingDraft?.updatedAt]);
  const sources = buildSceneGenerationSources(workflow.preview?.payload);
  const showStreamView = stream.active || Boolean(stream.progress) || Boolean(stream.error);
  const showReviewView = !showStreamView && !freshMode && Boolean(activeDraft);
  async function saveEdits() {
    if (!activeDraft || !dirty) return activeDraft;
    if (isBreakdown && sceneItems.some((item) => !item.title.trim())) throw new Error('请为每个场景填写标题后再保存或应用');
    if (!isBreakdown && !planForm.goal?.trim() && !planForm.outline?.trim()) throw new Error('场景计划至少需要填写「场景目标」或「展开大纲」');
    const saved = await workflow.saveDraft(activeDraft, {
      payload: isBreakdown ? serializeChapterScenesPayload(sceneItems) : serializeScenePlanPayload(planForm),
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
      feedback: feedback.trim(), sourceDraftId: latest.id, count: Math.min(6, Math.max(1, sceneItems.length || count)),
    }, [latest]);
  }, '提交反馈重生成失败');
  const handleApply = () => workflow.runAction('apply', async () => {
    if (isBreakdown && !selectedIndexes.length) { Notification.warning({ title: '请至少勾选一个要写入本章的场景' }); return; }
    const latest = await saveEdits();
    if (!latest || !await workflow.applyDraft(latest, isBreakdown ? { selectedIndexes } : { activate: activatePlan })) return;
    Notification.success({ title: isBreakdown ? `已追加 ${selectedIndexes.length} 个场景及初始计划到本章` : activatePlan ? '场景计划已应用并设为当前' : '场景计划已应用' });
    onClose();
  }, '应用草案失败');
  const handleDiscard = () => workflow.runAction('discard', async () => {
    if (activeDraft && await workflow.discardDraft(activeDraft)) { setActiveDraft(undefined); setDirty(false); }
  }, '丢弃草案失败', '草案已丢弃');
  function updateSceneItem(index: number, patch: Partial<ChapterSceneDraftItem>) {
    setSceneItems((items) => items.map((item, idx) => idx === index ? { ...item, ...patch } : item));
    setDirty(true);
  }
  const safeActiveIndex = Math.min(activeIndex, Math.max(0, sceneItems.length - 1));
  function toggleScene(index: number, checked: boolean) {
    setSelectedIndexes((indexes) => checked ? [...indexes, index].sort((a, b) => a - b) : indexes.filter((idx) => idx !== index));
  }
  function removeScene(index: number) {
    setSceneItems((items) => items.filter((_, idx) => idx !== index));
    setSelectedIndexes((indexes) => indexes.filter((idx) => idx !== index).map((idx) => idx > index ? idx - 1 : idx));
    setActiveIndex(Math.min(index, Math.max(0, sceneItems.length - 2)));
    setDirty(true);
  }
  const dialogTitle = isBreakdown ? `书灵拆场 · 第 ${chapter.orderIndex} 章 ${chapter.title}` : `书灵策划 · #${scene!.orderIndex} ${scene!.title || '未命名场景'}`;
  return <AiWorkflowSheet title={dialogTitle} visible projectId={projectId} contextLabel="场景策划 · 灵光待审"
    streaming={stream.active} closeDisabled={Boolean(busyAction)} dirty={dirty} onCancel={onClose}
    previewLoading={workflow.previewLoading} previewError={workflow.previewError} onRetryPreview={workflow.reloadPreview}
    bannerClassName="spirit-scene-ai-banner paper-card--ai-banner paper-list--sections paper-toolbar--center"
    banner={{ mood: stream.active ? 'writing' : showReviewView ? 'draft' : 'idle',
      badges: <><SpiritSealTag tone="lilac">{isBreakdown ? '章节拆解场景' : '单场写作计划'}</SpiritSealTag>
        {showReviewView && <SpiritSealTag tone="gold">待审阅草案</SpiritSealTag>}{dirty && <SpiritSealTag tone="cinnabar">有未保存修改</SpiritSealTag>}</>,
      description: isBreakdown ? existingSceneCount > 0
        ? `本章已有 ${existingSceneCount} 个场景；书灵将顺着已有情节向后增量拆解，应用时安全追加，不会覆盖或删除已有场景。`
        : '书灵将结合小说设定、分卷/章节目标、前序章摘与已建档人物地点，拆解出带初始计划的场景序列。'
        : hasCurrentPlan ? '本场已有当前计划；书灵会承接前场摘要与交接记录，帮你深化冲突、抉择与收尾钩子。'
        : '书灵会承接前序章节摘要、同章前场摘要与交接约束，为本场起草可直接执笔的写作计划。',
      action: showReviewView && <Button size="small" theme="borderless" onClick={() => setFreshMode(true)}>重新设定要求</Button>,
    }}
    streamPreview={showStreamView ? {
      title: isBreakdown ? '章节拆解场景' : '单场写作计划', status: stream.progress?.status ?? (stream.error ? 'failed' : 'pending'),
      hasText: Boolean(stream.progress?.text), taskId: stream.progress?.taskId, startedAt: stream.progress?.startedAt,
      connecting: stream.connecting, error: stream.error, onStop: stream.stop, stopping: stream.stopping, onReturn: stream.dismiss,
      returnLabel: activeDraft ? '返回待审草案' : '返回重新设定', sources,
      groups: isBreakdown ? chapterScenesPreviewGroups(stream.progress?.text ?? '') : scenePlanPreviewGroups(stream.progress?.text ?? ''),
      sourceDescription: '系统仅自动带入已确认的正史摘要、交接、人物/地点档案与本章目标。',
    } : undefined}
    compareSlot={!isBreakdown && currentPlan ? <div><h3>当前场景计划</h3>
      {scenePlanFieldMeta.map(({ key, label }) => <section key={key}>
        <h4>{label}</h4><p>{String(currentPlan[key as keyof ScenePlan] ?? '')}</p>
      </section>)}</div> : undefined}
    ribbonSlot={<div className="spirit-scene-ai-ribbon paper-toolbar--ribbon">
      <AiInstructionInput label={showReviewView ? '重拟批注' : '递笺要求'} rows={1} value={showReviewView ? feedback : instruction}
        onChange={showReviewView ? setFeedback : setInstruction} disabled={stream.active || Boolean(busyAction)} placeholder="交代本场目标与节奏…" />
      <GenerationSources sources={sources} title="金线参考" />
      <Button className="spirit-ai-button" size="small" disabled={Boolean(busyAction) || (showReviewView && !feedback.trim())}
        onClick={() => { if (stream.active) void stream.stop(); else if (showReviewView) void handleRegenerateWithFeedback(); else void handleStartFresh(); }}>
        {stream.active ? '停止生成' : showReviewView ? '按批注重拟' : isBreakdown ? '开始拆解本章场景' : '开始生成场景计划'}
      </Button>
    </div>}
    contentClassName="spirit-scene-ai-shell paper-form-grid--ai-body paper-list paper-list--sections"
    reviewActions={showReviewView ? {
      className: 'spirit-scene-ai-footer paper-toolbar--review paper-toolbar--center', discardTitle: '确认丢弃这份草案？',
      discardContent: '丢弃后不会写入正文，也不会物理删除记录。', onDiscard: handleDiscard, busyAction, dirty,
      onSave: () => workflow.runAction('save', async () => { await saveEdits(); }, '保存草案失败', '草案修改已保存'),
      apply: <SpiritPrimaryButton onClick={handleApply} loading={busyAction === 'apply'}
        disabled={Boolean(busyAction) || (isBreakdown && !selectedIndexes.length)}>
        {isBreakdown ? `应用所选 ${selectedIndexes.length} 场到本章` : '应用到本场计划'}
      </SpiritPrimaryButton>,
    } : undefined}>
      {showStreamView ? null : showReviewView ? <div className="spirit-scene-ai-review spirit-scene-ai-indexed-review paper-list paper-list--sections">
          {isBreakdown ? <>
            <div className="spirit-scene-ai-review-head paper-toolbar--center paper-meta-row paper-list--sections paper-header"><div><Title heading={6}>拆解候选（已选 {selectedIndexes.length}/{sceneItems.length} 场）</Title>
              <Text type="tertiary" size="small">勾选需要追加到本章的场景，通读总览或逐场修改标题、POV、地点与计划节拍。</Text></div>
              <div className="spirit-scene-ai-view-toggle" role="group" aria-label="场景审阅视图切换">
                <Button size="small" theme="borderless" aria-pressed={viewMode === 'overview'}
                  onClick={() => setViewMode('overview')}>总览阅读</Button>
                <Button size="small" theme="borderless" aria-pressed={viewMode === 'focused'}
                  onClick={() => setViewMode('focused')}>逐条细修</Button>
              </div>
              <Button size="small" icon={<IconPlus />} aria-label="补加一场" onClick={() => {
                setSceneItems([...sceneItems, createEmptyChapterSceneItem(sceneItems.length)]);
                setSelectedIndexes([...selectedIndexes, sceneItems.length]);
                setActiveIndex(sceneItems.length); setViewMode('focused'); setDirty(true);
              }}>补加一场</Button>
            </div>
            <nav className="spirit-scene-ai-strip" aria-label="候选场景索引">
              {sceneItems.map((item, index) => <div key={index}
                className={`spirit-scene-ai-index${index === safeActiveIndex && viewMode === 'focused' ? ' is-active' : ''}${selectedIndexes.includes(index) ? ' is-selected' : ' is-skipped'}`}>
                <Checkbox checked={selectedIndexes.includes(index)} onChange={(event) => toggleScene(index, Boolean(event.target.checked))}>
                  第 {existingSceneCount + index + 1} 场
                </Checkbox>
                <button type="button" className="spirit-scene-ai-index__title"
                  aria-current={index === safeActiveIndex && viewMode === 'focused' ? 'true' : undefined}
                  onClick={() => { setActiveIndex(index); setViewMode('focused'); }}>
                  {item.title.trim() || '未命名场景'}
                </button>
              </div>)}
            </nav>
            {!sceneItems.length ? <Text type="tertiary">暂无候选场景，可补加一场。</Text>
              : viewMode === 'focused' ? <div className="spirit-scene-ai-cards paper-list paper-list--sections">{[sceneItems[safeActiveIndex]].map((item) => {
                const index = safeActiveIndex;
                return <article key={index} aria-label="当前候选场景" className={`spirit-scene-ai-card ${selectedIndexes.includes(index) ? 'is-selected' : 'is-skipped'} paper-card paper-card--surface paper-card--flat paper-list paper-list--records`}>
              <div className="spirit-scene-ai-card__head paper-header paper-list--records paper-toolbar--center">
                <div><Text strong>第 {existingSceneCount + index + 1} 场候选</Text>
                  <Text type="tertiary" size="small"> · {selectedIndexes.includes(index) ? '将追加到本章' : '未勾选 · 暂不写入'}</Text></div>
                <div className="spirit-scene-ai-card__navigation">
                  <Button size="small" theme="borderless" disabled={index === 0} onClick={() => setActiveIndex(index - 1)}>上一场</Button>
                  <Button size="small" theme="borderless" disabled={index === sceneItems.length - 1} onClick={() => setActiveIndex(index + 1)}>下一场</Button>
                  {sceneItems.length > 1 && <Button size="small" type="danger" theme="borderless" icon={<IconDelete />}
                    aria-label="移除当前场景" onClick={() => removeScene(index)}>移除</Button>}
                </div>
              </div>
              <div className="spirit-scene-ai-grid paper-form-grid--ai-fields paper-list">
                <label className="spirit-scene-ai-field paper-form-row--ai-field paper-list paper-list--fields"><span>场景标题</span><Input value={item.title} onChange={(value) => updateSceneItem(index, { title: value })} placeholder="例如：雨夜潜入旧码头的货栈" /></label>
                <label className="spirit-scene-ai-field paper-form-row--ai-field paper-list paper-list--fields"><span>故事时间</span><Input value={item.storyTimeLabel ?? ''} onChange={(value) => updateSceneItem(index, { storyTimeLabel: value })} placeholder="可选，如：当晚子时" /></label>
                {(['povCharacter', 'primaryLocation'] as const).map((field) => {
                  const options = field === 'povCharacter' ? characterOptions : locationOptions;
                  const name = item[`${field}Name`];
                  return <label key={field} className="spirit-scene-ai-field paper-form-row--ai-field paper-list paper-list--fields"><span>{field === 'povCharacter' ? 'POV 人物' : '主要地点'}</span>
                    <Select value={item[`${field}Id`] ?? undefined} showClear style={{ width: '100%' }}
                      placeholder={name ? `建议：${name}（未关联档案）` : field === 'povCharacter' ? '选择已建档人物' : '选择已建档地点'}
                      onChange={(value) => { const id = typeof value === 'string' ? value : null; updateSceneItem(index, { [`${field}Id`]: id, [`${field}Name`]: options.find((opt) => opt.value === id)?.label ?? null }); }}>
                      {options.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}
                    </Select></label>;
                })}
              </div>
              {scenePlanFieldMeta.filter(({ key }) => ['goal', 'outline', 'conflict', 'choice', 'consequence', 'nextHook'].includes(key)).map(({ key, label }) => <label key={key} className="spirit-scene-ai-field paper-form-row--ai-field paper-list paper-list--fields">
                <span>{key === 'outline' ? '情节大纲' : key === 'choice' ? '人物抉择' : label}</span>
                <TextArea autosize={{ minRows: key === 'outline' ? 4 : 2 }}
                  value={item[key] ?? ''} onChange={(value) => updateSceneItem(index, { [key]: value })} />
              </label>)}
            </article>;
              })}</div> : <section className="spirit-scene-ai-overview" aria-label="候选场景总览">
                {sceneItems.map((item, index) => <article key={index}
                  className={`spirit-scene-ai-card ${selectedIndexes.includes(index) ? 'is-selected' : 'is-skipped'} paper-card paper-card--surface paper-card--flat`}>
                  <header className="spirit-scene-ai-overview__head">
                    <Text type="tertiary" size="small">第 {existingSceneCount + index + 1} 场 · {selectedIndexes.includes(index) ? '将追加到本章' : '暂不写入'}</Text>
                    <h4>{item.title.trim() || '未命名场景'}</h4>
                    <Button size="small" theme="borderless" onClick={() => { setActiveIndex(index); setViewMode('focused'); }}>细修此场</Button>
                  </header>
                  <p className="spirit-scene-ai-overview__meta">POV · {characterOptions.find((option) => option.value === item.povCharacterId)?.label || item.povCharacterName || '未指定'}
                    {' · 地点 · '}{locationOptions.find((option) => option.value === item.primaryLocationId)?.label || item.primaryLocationName || '未指定'}</p>
                  <p><strong>场景目标：</strong>{item.goal?.trim() || '暂无场景目标'}</p>
                  <p><strong>情节大纲：</strong>{item.outline?.trim() || '暂无情节大纲'}</p>
                </article>)}
              </section>}
          </> : <div className="spirit-scene-ai-plan-form paper-list paper-list--sections">
            <div className="spirit-scene-ai-review-head paper-toolbar--center paper-meta-row paper-list--sections paper-header"><Title heading={6}>审阅场景计划草案</Title><Checkbox checked={activatePlan} onChange={(event) => setActivatePlan(Boolean(event.target.checked))}>应用后设为当前计划</Checkbox></div>
            <div className="spirit-scene-ai-grid paper-form-grid--ai-fields paper-list">{scenePlanFieldMeta.map(({ key, label, multiline }) => <label key={key} className={`spirit-scene-ai-field ${key === 'outline' || key === 'goal' ? 'is-full' : ''} paper-form-row--ai-field paper-list paper-list--fields`}>
              <span>{label}</span>{multiline ? <TextArea autosize={{ minRows: key === 'outline' ? 4 : 2 }}
                value={planForm[key] ?? ''} onChange={(value) => { setPlanForm({ ...planForm, [key]: value }); setDirty(true); }} />
                : <Input value={planForm[key] ?? ''} onChange={(value) => { setPlanForm({ ...planForm, [key]: value }); setDirty(true); }} />}
            </label>)}</div>
          </div>}
        </div> : <div className="spirit-scene-ai-compose paper-list paper-list--sections">
          {isBreakdown && <div className="spirit-scene-ai-count-row paper-form-row--count paper-toolbar--center paper-meta-row paper-list--sections paper-header"><label htmlFor="chapter-scene-count">
            <Text strong>期望拆解场数</Text>
            <Text type="tertiary" size="small" style={{ display: 'block' }}>建议单章 2–4 场，每场带明确冲突与承接钩子（1–6 场）。</Text>
          </label>
            <InputNumber id="chapter-scene-count" min={1} max={6} value={count} onChange={(value) => setCount(typeof value === 'number' ? value : 3)} style={{ width: 110 }} /></div>}
          <div className="spirit-scene-ai-compose-actions paper-toolbar--center paper-meta-row paper-list--sections paper-header">{activeDraft ? <Button theme="borderless" onClick={() => setFreshMode(false)}>返回已有待审草案</Button> : <span />}<Text type="tertiary">在上方递笺，结果先存为待审灵稿。</Text></div>
        </div>}
  </AiWorkflowSheet>;
}
