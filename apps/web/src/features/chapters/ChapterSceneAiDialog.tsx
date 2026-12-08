import { useEffect, useMemo, useState } from 'react';
import './chapterTracingSheet.css';
import { Button, Checkbox, Input, InputNumber, Notification, Popconfirm, Select, Space, TextArea, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconPlus } from '@douyinfe/semi-icons';
import { SpiritTracingSheet } from '../../shared/ui/workbench/SpiritTracingSheet';
import { StreamingPreview } from '../../shared/ui/workbench/StreamingPreview';
import { GenerationSources } from '../../shared/ui/workbench/GenerationSources';
import { AiInstructionInput } from '../../shared/ui/workbench/AiInstructionInput';
import { BookSpiritAvatar, SpiritPrimaryButton, SpiritSealTag } from '../../shared/ui/book-spirit';
import {
  applyAiDraft,
  discardAiDraft,
  previewChapterScenesContext,
  previewScenePlanContext,
  startChapterScenesStream,
  startScenePlanStream,
  updateAiDraft,
} from '../ai-drafts/api';
import { useGenerationStream } from '../ai-drafts/useGenerationStream';
import type { ChapterSceneDraftItem, GeneratedDraft, ScenePlanDraftPayload } from '../ai-drafts/types';
import type { Chapter } from './types';
import type { Scene, ScenePlan } from '../scenes/types';
import {
  buildSceneGenerationSources,
  chapterScenesPreviewGroups,
  chapterScenesStorageKey,
  createEmptyChapterSceneItem,
  normalizeChapterScenesPayload,
  normalizeScenePlanPayload,
  scenePlanFieldMeta,
  scenePlanPreviewGroups,
  scenePlanStorageKey,
  serializeChapterScenesPayload,
  serializeScenePlanPayload,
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
  const { visible, mode, projectId, chapter, scene } = props;
  const scopeKey = mode === 'chapter_scenes' ? `chapter_scenes:${projectId}:${chapter.id}` : `scene_plan:${projectId}:${scene?.id ?? 'none'}`;
  if (!visible) return null;
  if (mode === 'scene_plan' && !scene) return null;
  return <ChapterSceneAiDialogBody key={scopeKey} {...props} />;
}

function ChapterSceneAiDialogBody({
  mode,
  projectId,
  chapter,
  scene,
  existingSceneCount,
  hasCurrentPlan,
  currentPlan,
  pendingDraft,
  characterOptions,
  locationOptions,
  onClose,
  onDraftsChanged,
  onApplied,
}: ChapterSceneAiDialogProps) {
  const isBreakdown = mode === 'chapter_scenes';
  const storageKey = isBreakdown
    ? chapterScenesStorageKey(projectId, chapter.id)
    : scenePlanStorageKey(projectId, scene!.id);

  const [count, setCount] = useState(3);
  const [instruction, setInstruction] = useState('');
  const [feedback, setFeedback] = useState('');
  const [freshMode, setFreshMode] = useState(false);
  const [contextPayload, setContextPayload] = useState<Record<string, unknown>>();
  const [activeDraft, setActiveDraft] = useState<GeneratedDraft | undefined>(pendingDraft);
  const [sceneItems, setSceneItems] = useState<ChapterSceneDraftItem[]>(() =>
    pendingDraft && isBreakdown ? normalizeChapterScenesPayload(pendingDraft.payload) : [],
  );
  const [selectedIndexes, setSelectedIndexes] = useState<number[]>(() =>
    pendingDraft && isBreakdown ? normalizeChapterScenesPayload(pendingDraft.payload).map((_, index) => index) : [],
  );
  const [planForm, setPlanForm] = useState<ScenePlanDraftPayload>(() =>
    pendingDraft && !isBreakdown ? normalizeScenePlanPayload(pendingDraft.payload) : {},
  );
  const [activatePlan, setActivatePlan] = useState(true);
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
      Notification.success({ title: isBreakdown ? '书灵已完成场景拆解，请审阅后再写入本章' : '书灵已生成场景计划草案，请审阅后再应用' });
    },
  });

  function loadDraftIntoEditor(draft: GeneratedDraft) {
    setActiveDraft(draft);
    setFeedback(draft.feedback ?? '');
    setDirty(false);
    if (isBreakdown) {
      const items = normalizeChapterScenesPayload(draft.payload);
      setSceneItems(items);
      setSelectedIndexes(items.map((_, index) => index));
    } else {
      setPlanForm(normalizeScenePlanPayload(draft.payload));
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
    const req = isBreakdown
      ? previewChapterScenesContext(projectId, { chapterId: chapter.id, count })
      : previewScenePlanContext(projectId, { chapterId: chapter.id, sceneId: scene!.id });
    req.then((preview) => {
      if (!canceled) setContextPayload(preview.payload);
    }).catch(() => undefined);
    return () => { canceled = true; };
  }, [chapter.id, count, isBreakdown, projectId, scene]);

  const sources = useMemo(() => buildSceneGenerationSources(contextPayload), [contextPayload]);
  const previewGroups = useMemo(() => {
    const text = stream.progress?.text ?? '';
    return isBreakdown ? chapterScenesPreviewGroups(text) : scenePlanPreviewGroups(text);
  }, [isBreakdown, stream.progress?.text]);

  const showStreamView = stream.active || Boolean(stream.progress) || Boolean(stream.error);
  const showReviewView = !showStreamView && !freshMode && Boolean(activeDraft);

  async function handleStartFresh() {
    setFreshMode(false);
    await stream.start((requestKey) =>
      isBreakdown
        ? startChapterScenesStream(projectId, { chapterId: chapter.id, count, instruction: instruction.trim() || undefined, requestKey })
        : startScenePlanStream(projectId, { chapterId: chapter.id, sceneId: scene!.id, instruction: instruction.trim() || undefined, requestKey }),
    );
  }

  async function saveDraftChangesIfNeeded(): Promise<GeneratedDraft | undefined> {
    if (!activeDraft) return undefined;
    if (!dirty) return activeDraft;
    const payload = isBreakdown
      ? serializeChapterScenesPayload(sceneItems)
      : serializeScenePlanPayload(planForm);
    if (isBreakdown && sceneItems.some((item) => !item.title.trim())) {
      throw new Error('请为每个场景填写标题后再保存或应用');
    }
    if (!isBreakdown && !planForm.goal?.trim() && !planForm.outline?.trim()) {
      throw new Error('场景计划至少需要填写「场景目标」或「展开大纲」');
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
      await stream.start((requestKey) =>
        isBreakdown
          ? startChapterScenesStream(projectId, {
              chapterId: chapter.id,
              count: Math.min(6, Math.max(1, sceneItems.length || count)),
              instruction: instruction.trim() || undefined,
              feedback: feedback.trim(),
              sourceDraftId: latest.id,
              requestKey,
            })
          : startScenePlanStream(projectId, {
              chapterId: chapter.id,
              sceneId: scene!.id,
              instruction: instruction.trim() || undefined,
              feedback: feedback.trim(),
              sourceDraftId: latest.id,
              requestKey,
            }),
      );
    } catch (error) {
      Notification.error({ title: '提交反馈重生成失败', content: String((error as Error).message ?? error) });
    }
  }

  async function handleApply() {
    if (!activeDraft) return;
    if (isBreakdown && selectedIndexes.length === 0) {
      Notification.warning({ title: '请至少勾选一个要写入本章的场景' });
      return;
    }
    setBusyAction('apply');
    try {
      const latest = await saveDraftChangesIfNeeded();
      if (!latest) return;
      const applied = await applyAiDraft(
        projectId,
        latest.id,
        isBreakdown ? { selectedIndexes } : { activate: activatePlan },
      );
      Notification.success({
        title: isBreakdown
          ? `已追加 ${selectedIndexes.length} 个场景及初始计划到本章`
          : activatePlan ? '场景计划已应用并设为当前' : '场景计划已应用',
      });
      await onApplied(latest, applied);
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
      Notification.success({ title: '草案已丢弃' });
      setActiveDraft(undefined);
      setDirty(false);
      await onDraftsChanged();
    } catch (error) {
      Notification.error({ title: '丢弃草案失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  function updateSceneItem(index: number, patch: Partial<ChapterSceneDraftItem>) {
    setSceneItems((items) => items.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
    setDirty(true);
  }

  function toggleSceneSelected(index: number, checked: boolean) {
    setSelectedIndexes((current) => {
      const next = new Set(current);
      if (checked) next.add(index);
      else next.delete(index);
      return [...next].sort((a, b) => a - b);
    });
  }

  function addSceneCard() {
    setSceneItems((items) => {
      const next = [...items, createEmptyChapterSceneItem(items.length)];
      setSelectedIndexes((selected) => [...selected, items.length]);
      return next;
    });
    setDirty(true);
  }

  function removeSceneCard(index: number) {
    setSceneItems((items) => items.filter((_, idx) => idx !== index));
    setSelectedIndexes((selected) => selected.filter((idx) => idx !== index).map((idx) => (idx > index ? idx - 1 : idx)));
    setDirty(true);
  }

  const dialogTitle = isBreakdown
    ? `书灵拆场 · 第 ${chapter.orderIndex} 章 ${chapter.title}`
    : `书灵策划 · #${scene!.orderIndex} ${scene!.title || '未命名场景'}`;

  return (
    <SpiritTracingSheet
      title={dialogTitle}
      visible
      projectId={projectId}
      contextLabel="场景策划 · 灵光待审"
      streaming={stream.active}
      closeDisabled={Boolean(busyAction)}
      dirty={dirty}
      compareSlot={!isBreakdown && currentPlan ? <div><h3>当前场景计划</h3>{scenePlanFieldMeta.map(({ key, label }) => <section key={key}><h4>{label}</h4><p>{String(currentPlan[key as keyof ScenePlan] ?? '')}</p></section>)}</div> : undefined}
      ribbonSlot={<div className="spirit-scene-ai-ribbon">
        <AiInstructionInput label={showReviewView ? '重拟批注' : '递笺要求'} rows={1}
          value={showReviewView ? feedback : instruction} onChange={showReviewView ? setFeedback : setInstruction}
          disabled={stream.active || Boolean(busyAction)} placeholder="交代本场目标与节奏…" />
        <GenerationSources sources={sources} title="金线参考" />
        <Button className="spirit-ai-button" size="small" disabled={Boolean(busyAction) || (showReviewView && !feedback.trim())}
          onClick={() => { if (stream.active) void stream.stop(); else if (showReviewView) void handleRegenerateWithFeedback(); else void handleStartFresh(); }}>
          {stream.active ? '停止生成' : showReviewView ? '按批注重拟' : isBreakdown ? '开始拆解本章场景' : '开始生成场景计划'}
        </Button>
      </div>}
      onCancel={onClose}
      footer={showReviewView ? (requestClose) => (
        <div className="spirit-scene-ai-footer">
          <Popconfirm title="确认丢弃这份草案？" content="丢弃后不会写入正文，也不会物理删除记录。" onConfirm={handleDiscard}>
            <Button type="danger" theme="borderless" loading={busyAction === 'discard'} disabled={Boolean(busyAction)}>丢弃草案</Button>
          </Popconfirm>
          <Space wrap>
            <Button onClick={requestClose} disabled={Boolean(busyAction)}>稍后处理</Button>
            <Button onClick={handleSaveEdits} loading={busyAction === 'save'} disabled={Boolean(busyAction) || !dirty}>保存草案修改</Button>
            <SpiritPrimaryButton
              onClick={handleApply}
              loading={busyAction === 'apply'}
              disabled={Boolean(busyAction) || (isBreakdown && selectedIndexes.length === 0)}
            >
              {isBreakdown ? `应用所选 ${selectedIndexes.length} 场到本章` : '应用到本场计划'}
            </SpiritPrimaryButton>
          </Space>
        </div>
      ) : undefined}
    >
      <div className="spirit-scene-ai-shell">
        <div className="spirit-scene-ai-banner">
          <BookSpiritAvatar size="sm" mood={stream.active ? 'writing' : showReviewView ? 'draft' : 'idle'} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <Space wrap spacing={6}>
              <SpiritSealTag tone="lilac">{isBreakdown ? '章节拆解场景' : '单场写作计划'}</SpiritSealTag>
              {showReviewView ? <SpiritSealTag tone="gold">待审阅草案</SpiritSealTag> : null}
              {dirty ? <SpiritSealTag tone="cinnabar">有未保存修改</SpiritSealTag> : null}
            </Space>
            <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>
              {isBreakdown
                ? existingSceneCount > 0
                  ? `本章已有 ${existingSceneCount} 个场景；书灵将顺着已有情节向后增量拆解，应用时安全追加，不会覆盖或删除已有场景。`
                  : '书灵将结合小说设定、分卷/章节目标、前序章摘与已建档人物地点，拆解出带初始计划的场景序列。'
                : hasCurrentPlan
                  ? '本场已有当前计划；书灵会承接前场摘要与交接记录，帮你深化冲突、抉择与收尾钩子。'
                  : '书灵会承接前序章节摘要、同章前场摘要与交接约束，为本场起草可直接执笔的写作计划。'}
            </Text>
          </div>
          {showReviewView ? (
            <Button size="small" theme="borderless" onClick={() => setFreshMode(true)}>重新设定要求</Button>
          ) : null}
        </div>

        {showStreamView ? (
          <StreamingPreview
            title={isBreakdown ? '章节拆解场景' : '单场写作计划'}
            status={stream.progress?.status ?? (stream.error ? 'failed' : 'pending')}
            hasText={Boolean(stream.progress?.text)}
            taskId={stream.progress?.taskId}
            startedAt={stream.progress?.startedAt}
            connecting={stream.connecting}
            error={stream.error}
            onStop={stream.stop}
            stopping={stream.stopping}
            onReturn={stream.dismiss}
            returnLabel={activeDraft ? '返回待审草案' : '返回重新设定'}
            groups={previewGroups}
            sources={sources}
            sourceDescription="系统仅自动带入已确认的正史摘要、交接、人物/地点档案与本章目标。"
          />
        ) : showReviewView && activeDraft ? (
          <div className="spirit-scene-ai-review">
            {isBreakdown ? (
              <>
                <div className="spirit-scene-ai-review-head">
                  <div>
                    <Title heading={6} style={{ margin: 0 }}>拆解候选（已选 {selectedIndexes.length}/{sceneItems.length} 场）</Title>
                    <Text type="tertiary" size="small">勾选需要追加到本章的场景，并可直接修改标题、POV、地点与计划节拍。</Text>
                  </div>
                  <Button size="small" icon={<IconPlus />} onClick={addSceneCard}>补加一场</Button>
                </div>
                <div className="spirit-scene-ai-cards">
                  {sceneItems.map((item, index) => {
                    const checked = selectedIndexes.includes(index);
                    return (
                      <article key={index} className={`spirit-scene-ai-card ${checked ? 'is-selected' : 'is-skipped'}`}>
                        <div className="spirit-scene-ai-card__head">
                          <Checkbox checked={checked} onChange={(event) => toggleSceneSelected(index, Boolean(event.target.checked))}>
                            <Text strong>第 {existingSceneCount + index + 1} 场候选</Text>
                          </Checkbox>
                          {sceneItems.length > 1 ? (
                            <Button size="small" type="danger" theme="borderless" icon={<IconDelete />} onClick={() => removeSceneCard(index)}>移除</Button>
                          ) : null}
                        </div>
                        <div className="spirit-scene-ai-grid">
                          <label className="spirit-scene-ai-field">
                            <span>场景标题</span>
                            <Input value={item.title} onChange={(value) => updateSceneItem(index, { title: value })} placeholder="例如：雨夜潜入旧码头的货栈" />
                          </label>
                          <label className="spirit-scene-ai-field">
                            <span>故事时间</span>
                            <Input value={item.storyTimeLabel ?? ''} onChange={(value) => updateSceneItem(index, { storyTimeLabel: value })} placeholder="可选，如：当晚子时" />
                          </label>
                          <label className="spirit-scene-ai-field">
                            <span>POV 人物</span>
                            <Select
                              value={item.povCharacterId ?? undefined}
                              showClear
                              placeholder={item.povCharacterName ? `建议：${item.povCharacterName}（未关联档案）` : '选择已建档人物'}
                              style={{ width: '100%' }}
                              onChange={(value) => {
                                const id = typeof value === 'string' ? value : null;
                                const match = characterOptions.find((opt) => opt.value === id);
                                updateSceneItem(index, { povCharacterId: id, povCharacterName: match?.label ?? null });
                              }}
                            >
                              {characterOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}
                            </Select>
                          </label>
                          <label className="spirit-scene-ai-field">
                            <span>主要地点</span>
                            <Select
                              value={item.primaryLocationId ?? undefined}
                              showClear
                              placeholder={item.primaryLocationName ? `建议：${item.primaryLocationName}（未关联档案）` : '选择已建档地点'}
                              style={{ width: '100%' }}
                              onChange={(value) => {
                                const id = typeof value === 'string' ? value : null;
                                const match = locationOptions.find((opt) => opt.value === id);
                                updateSceneItem(index, { primaryLocationId: id, primaryLocationName: match?.label ?? null });
                              }}
                            >
                              {locationOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}
                            </Select>
                          </label>
                        </div>
                        <label className="spirit-scene-ai-field">
                          <span>场景目标</span>
                          <TextArea autosize={{ minRows: 2, maxRows: 5 }} value={item.goal ?? ''} onChange={(value) => updateSceneItem(index, { goal: value })} />
                        </label>
                        <label className="spirit-scene-ai-field">
                          <span>情节大纲</span>
                          <TextArea autosize={{ minRows: 2, maxRows: 6 }} value={item.outline ?? ''} onChange={(value) => updateSceneItem(index, { outline: value })} />
                        </label>
                        <div className="spirit-scene-ai-grid">
                          <label className="spirit-scene-ai-field">
                            <span>核心冲突</span>
                            <TextArea autosize={{ minRows: 2, maxRows: 4 }} value={item.conflict ?? ''} onChange={(value) => updateSceneItem(index, { conflict: value })} />
                          </label>
                          <label className="spirit-scene-ai-field">
                            <span>人物抉择</span>
                            <TextArea autosize={{ minRows: 2, maxRows: 4 }} value={item.choice ?? ''} onChange={(value) => updateSceneItem(index, { choice: value })} />
                          </label>
                          <label className="spirit-scene-ai-field">
                            <span>后果变化</span>
                            <TextArea autosize={{ minRows: 2, maxRows: 4 }} value={item.consequence ?? ''} onChange={(value) => updateSceneItem(index, { consequence: value })} />
                          </label>
                          <label className="spirit-scene-ai-field">
                            <span>下一场钩子</span>
                            <TextArea autosize={{ minRows: 2, maxRows: 4 }} value={item.nextHook ?? ''} onChange={(value) => updateSceneItem(index, { nextHook: value })} />
                          </label>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="spirit-scene-ai-plan-form">
                <div className="spirit-scene-ai-review-head">
                  <Title heading={6} style={{ margin: 0 }}>审阅场景计划草案</Title>
                  <Checkbox checked={activatePlan} onChange={(event) => setActivatePlan(Boolean(event.target.checked))}>应用后设为当前计划</Checkbox>
                </div>
                <div className="spirit-scene-ai-grid">
                  {scenePlanFieldMeta.map(({ key, label, multiline }) => (
                    <label key={key} className={`spirit-scene-ai-field ${key === 'outline' || key === 'goal' ? 'is-full' : ''}`}>
                      <span>{label}</span>
                      {multiline ? (
                        <TextArea
                          autosize={{ minRows: key === 'outline' ? 4 : 2, maxRows: 8 }}
                          value={planForm[key] ?? ''}
                          onChange={(value) => { setPlanForm((prev) => ({ ...prev, [key]: value })); setDirty(true); }}
                        />
                      ) : (
                        <Input
                          value={planForm[key] ?? ''}
                          onChange={(value) => { setPlanForm((prev) => ({ ...prev, [key]: value })); setDirty(true); }}
                        />
                      )}
                    </label>
                  ))}
                </div>
              </div>
            )}

            <section className="spirit-scene-ai-feedback-box">
              <AiInstructionInput
                label="不满意？写下修改意见让书灵按反馈重写（自动保留你已编辑的内容）"
                value={feedback}
                onChange={setFeedback}
                rows={3}
                placeholder={isBreakdown ? '例如：把第二场和第三场合并，加强码头暗哨发现主角时的压迫感' : '例如：把冲突改得更克制，让主角主动设局而不是被动应对'}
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
          <div className="spirit-scene-ai-compose">
            {isBreakdown ? (
              <div className="spirit-scene-ai-count-row">
                <label htmlFor="chapter-scene-count">
                  <Text strong>期望拆解场数</Text>
                  <Text type="tertiary" size="small" style={{ display: 'block' }}>建议单章 2–4 场，每场带明确冲突与承接钩子（1–6 场）。</Text>
                </label>
                <InputNumber id="chapter-scene-count" min={1} max={6} value={count} onChange={(value) => setCount(typeof value === 'number' ? value : 3)} style={{ width: 110 }} />
              </div>
            ) : null}

            <div className="spirit-scene-ai-compose-actions">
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
