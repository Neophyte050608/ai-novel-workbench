import { useEffect, useMemo, useState } from 'react';
import './chapterTracingSheet.css';
import { Button, Checkbox, Input, InputNumber, Notification, Popconfirm, Space, TextArea, Typography } from '@douyinfe/semi-ui';
import { SpiritTracingSheet } from '../../shared/ui/workbench/SpiritTracingSheet';
import type { BookSpiritWritingInput } from '../../shared/book-spirit/bookSpiritBus';
import { StreamingPreview } from '../../shared/ui/workbench/StreamingPreview';
import { GenerationSources } from '../../shared/ui/workbench/GenerationSources';
import { AiInstructionInput } from '../../shared/ui/workbench/AiInstructionInput';
import { BookSpiritAvatar, SpiritPrimaryButton, SpiritSealTag } from '../../shared/ui/book-spirit';
import {
  applyAiDraft,
  discardAiDraft,
  previewSceneRecapContext,
  previewSceneVersionContext,
  startSceneRecapStream,
  startSceneVersionStream,
  updateAiDraft,
} from '../ai-drafts/api';
import { useGenerationStream } from '../ai-drafts/useGenerationStream';
import type {
  GeneratedDraft,
  SceneHandoffDraftPayload,
  SceneRecapScope,
  SceneSummaryDraftPayload,
  SceneVersionAiMode,
  SceneVersionDraftPayload,
} from '../ai-drafts/types';
import type { Scene, SceneVersion } from '../scenes/types';
import type { Chapter } from './types';
import {
  buildSceneGenerationSources,
  countProseWords,
  hasMeaningfulHandoff,
  linesToStringList,
  normalizeSceneHandoffPayload,
  normalizeSceneSummaryPayload,
  normalizeSceneVersionPayload,
  sceneHandoffListFieldMeta,
  sceneRecapPreviewGroups,
  sceneRecapStorageKey,
  sceneSummaryListFieldMeta,
  sceneVersionPreviewGroups,
  sceneVersionStorageKey,
  serializeSceneHandoffPayload,
  serializeSceneSummaryPayload,
  serializeSceneVersionPayload,
  stringListToLines,
  type SceneHandoffListFieldKey,
  type SceneSummaryListFieldKey,
} from './sceneGenerationModel';

const { Text, Title, Paragraph } = Typography;

export type SceneBodyRecapDialogRequest =
  | { mode: 'scene_version' }
  | { mode: 'scene_recap'; scope: SceneRecapScope };

export interface ChapterSceneBodyRecapDialogProps {
  writingInput?: BookSpiritWritingInput;
  visible: boolean;
  request: SceneBodyRecapDialogRequest;
  projectId: string;
  chapter: Chapter;
  scene: Scene;
  hasCurrentPlan: boolean;
  currentVersion?: SceneVersion | null;
  pendingVersionDraft?: GeneratedDraft;
  pendingSummaryDraft?: GeneratedDraft;
  pendingHandoffDraft?: GeneratedDraft;
  onClose: () => void;
  onSwitchRequest: (next: SceneBodyRecapDialogRequest) => void;
  onDraftsChanged: () => Promise<void>;
  onApplied: (draft: GeneratedDraft, appliedDraft: GeneratedDraft) => Promise<void>;
}

export function ChapterSceneBodyRecapDialog(props: ChapterSceneBodyRecapDialogProps) {
  if (!props.visible) return null;
  const scopeKey = `${props.request.mode}:${props.projectId}:${props.scene.id}`;
  return <ChapterSceneBodyRecapDialogBody key={scopeKey} {...props} />;
}

const versionModeOptions: Array<{ value: SceneVersionAiMode; label: string; hint: string; needsCurrent: boolean }> = [
  { value: 'draft', label: '起草初稿', hint: '按当前场景计划与前文上下文从头起草本场正文', needsCurrent: false },
  { value: 'polish', label: '润色打磨', hint: '保留现有剧情推进，打磨节奏、动作细节与文风质感', needsCurrent: true },
  { value: 'rewrite', label: '按意见重写', hint: '以当前正文为参照，按你的具体要求重新组织本场写法', needsCurrent: true },
];

const recapScopeOptions: Array<{ value: SceneRecapScope; label: string; hint: string }> = [
  { value: 'both', label: '同时提炼摘要与交接', hint: '一次读取当前正文，同步产出场景摘要与下一场交接两份草稿' },
  { value: 'summary', label: '仅提炼场景摘要', hint: '提炼摘要、关键事件、人物变化、新增事实与读者可见信息' },
  { value: 'handoff', label: '仅提炼场景交接', hint: '提炼读者已知、局面变化、未解悬念、承诺变化与下场必接事项' },
];

function ChapterSceneBodyRecapDialogBody(props: ChapterSceneBodyRecapDialogProps) {
  if (props.request.mode === 'scene_version') {
    return <SceneVersionDialogBody {...props} />;
  }
  return <SceneRecapDialogBody {...props} initialScope={props.request.scope} />;
}

function SceneVersionDialogBody({
  projectId,
  chapter,
  scene,
  hasCurrentPlan,
  currentVersion,
  pendingVersionDraft,
  onClose,
  onSwitchRequest,
  onDraftsChanged,
  onApplied,
  writingInput,
}: ChapterSceneBodyRecapDialogProps) {
  const hasCurrentVersion = Boolean(currentVersion?.content?.trim());
  const storageKey = sceneVersionStorageKey(projectId, scene.id);

  const [writeMode, setWriteMode] = useState<SceneVersionAiMode>(() => writingInput?.writeMode ?? (hasCurrentVersion ? 'polish' : 'draft'));
  const [comparing, setComparing] = useState(Boolean(writingInput?.originalText));
  const [targetWordCount, setTargetWordCount] = useState<number | undefined>(undefined);
  const [instruction, setInstruction] = useState(writingInput?.instruction ?? '');
  const [feedback, setFeedback] = useState('');
  const [freshMode, setFreshMode] = useState(Boolean(writingInput?.instruction));
  const [contextPayload, setContextPayload] = useState<Record<string, unknown>>();
  const [activeDraft, setActiveDraft] = useState<GeneratedDraft | undefined>(pendingVersionDraft);
  const [versionForm, setVersionForm] = useState<SceneVersionDraftPayload>(() =>
    pendingVersionDraft ? normalizeSceneVersionPayload(pendingVersionDraft.payload) : { content: '', changeSummary: null, basedOnVersionId: null, wordCount: 0 },
  );
  const [activateVersion, setActivateVersion] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [busyAction, setBusyAction] = useState<'save' | 'apply' | 'discard'>();
  const [justApplied, setJustApplied] = useState<{ wordCount: number; activated: boolean }>();

  const stream = useGenerationStream({
    storageKey,
    projectId,
    onComplete: async (progress) => {
      const nextDraft = progress.drafts?.[0];
      await onDraftsChanged();
      if (nextDraft) {
        loadDraftIntoEditor(nextDraft);
        setFreshMode(false);
        setJustApplied(undefined);
      }
      stream.dismiss();
      Notification.success({ title: '书灵已完成正文起草，请审阅后再写入本场正文' });
    },
  });

  function loadDraftIntoEditor(draft: GeneratedDraft) {
    setActiveDraft(draft);
    setVersionForm(normalizeSceneVersionPayload(draft.payload));
    setFeedback(draft.feedback ?? '');
    setDirty(false);
    const metaMode = (draft.generationMetadata as { mode?: string } | null | undefined)?.mode;
    if (!writingInput?.instruction && (metaMode === 'draft' || metaMode === 'polish' || metaMode === 'rewrite')) {
      if (metaMode === 'draft' || hasCurrentVersion) setWriteMode(metaMode);
    }
  }

  useEffect(() => {
    if (!pendingVersionDraft) {
      setActiveDraft(undefined);
      return;
    }
    if (!activeDraft || (activeDraft.id === pendingVersionDraft.id && activeDraft.updatedAt !== pendingVersionDraft.updatedAt && !dirty)) {
      loadDraftIntoEditor(pendingVersionDraft);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingVersionDraft?.id, pendingVersionDraft?.updatedAt]);

  useEffect(() => {
    if (!hasCurrentVersion && writeMode !== 'draft') {
      setWriteMode('draft');
    }
  }, [hasCurrentVersion, writeMode]);

  useEffect(() => {
    let canceled = false;
    previewSceneVersionContext(projectId, {
      chapterId: chapter.id,
      sceneId: scene.id,
      mode: writeMode,
      targetWordCount,
    }).then((preview) => {
      if (!canceled) setContextPayload(preview.payload);
    }).catch(() => undefined);
    return () => { canceled = true; };
  }, [chapter.id, projectId, scene.id, targetWordCount, writeMode]);

  const sources = useMemo(() => buildSceneGenerationSources(contextPayload), [contextPayload]);
  const previewGroups = useMemo(() => sceneVersionPreviewGroups(stream.progress?.text ?? ''), [stream.progress?.text]);
  const wordCount = useMemo(() => countProseWords(versionForm.content), [versionForm.content]);

  const showStreamView = stream.active || Boolean(stream.progress) || Boolean(stream.error);
  const showReviewView = !showStreamView && !freshMode && !justApplied && Boolean(activeDraft);

  async function handleStartFresh() {
    setFreshMode(false);
    setJustApplied(undefined);
    await stream.start((requestKey) =>
      startSceneVersionStream(projectId, {
        chapterId: chapter.id,
        sceneId: scene.id,
        mode: writeMode,
        targetWordCount,
        instruction: instruction.trim() || undefined,
        requestKey,
      }),
    );
  }

  async function saveDraftChangesIfNeeded(): Promise<GeneratedDraft | undefined> {
    if (!activeDraft) return undefined;
    if (!dirty) return activeDraft;
    if (countProseWords(versionForm.content) < 20) {
      throw new Error('场景正文内容过短，请至少保留 20 字后再保存或应用');
    }
    const payload = serializeSceneVersionPayload(versionForm);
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
      Notification.success({ title: '正文草案修改已保存' });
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
        startSceneVersionStream(projectId, {
          chapterId: chapter.id,
          sceneId: scene.id,
          mode: hasCurrentVersion ? writeMode : 'draft',
          targetWordCount,
          instruction: instruction.trim() || undefined,
          feedback: feedback.trim(),
          sourceDraftId: latest.id,
          requestKey,
        }),
      );
    } catch (error) {
      Notification.error({ title: '提交反馈重写失败', content: String((error as Error).message ?? error) });
    }
  }

  async function handleApply() {
    if (!activeDraft) return;
    if (countProseWords(versionForm.content) < 20) {
      Notification.warning({ title: '正文内容过短，请完善后再写入场景正文' });
      return;
    }
    setBusyAction('apply');
    try {
      const latest = await saveDraftChangesIfNeeded();
      if (!latest) return;
      const applied = await applyAiDraft(projectId, latest.id, { activate: activateVersion });
      const appliedWordCount = countProseWords(versionForm.content);
      Notification.success({
        title: activateVersion ? '场景正文已写入并设为当前正文' : '场景正文已保存为新版本',
      });
      await onApplied(latest, applied);
      setActiveDraft(undefined);
      setDirty(false);
      if (activateVersion) {
        setJustApplied({ wordCount: appliedWordCount, activated: true });
      } else {
        onClose();
      }
    } catch (error) {
      Notification.error({ title: '写入场景正文失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  async function handleDiscard() {
    if (!activeDraft) return;
    setBusyAction('discard');
    try {
      await discardAiDraft(projectId, activeDraft.id);
      Notification.success({ title: '正文草案已丢弃' });
      setActiveDraft(undefined);
      setDirty(false);
      await onDraftsChanged();
    } catch (error) {
      Notification.error({ title: '丢弃草案失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  return (
    <SpiritTracingSheet
      title={`书灵执笔 · #${scene.orderIndex} ${scene.title || '未命名场景'}`}
      visible
      projectId={projectId}
      contextLabel="场景正文 · 灵光待审"
      streaming={stream.active}
      closeDisabled={Boolean(busyAction)}
      dirty={dirty}
      comparing={comparing} onCompareChange={setComparing}
      compareSlot={writingInput?.originalText || currentVersion ? <div><h3>原文对照 · 当前稿纸</h3><Paragraph style={{ whiteSpace: 'pre-wrap' }}>{writingInput?.originalText ?? currentVersion?.content}</Paragraph></div> : undefined}
      ribbonSlot={<div className="spirit-scene-ai-ribbon">
        <AiInstructionInput label={showReviewView ? '重写批注' : '文风、节奏或细节要求（可选）'} rows={1}
          value={showReviewView ? feedback : instruction} onChange={showReviewView ? setFeedback : setInstruction}
          disabled={stream.active || Boolean(busyAction)} placeholder="交代本场文气与细节…" />
        <GenerationSources sources={sources} title="金线参考" />
        <Button className="spirit-ai-button" size="small" disabled={Boolean(busyAction) || (showReviewView && !feedback.trim())}
          onClick={() => { if (stream.active) void stream.stop(); else if (showReviewView) void handleRegenerateWithFeedback(); else void handleStartFresh(); }}>
          {stream.active ? '停止生成' : showReviewView ? '按批注重写' : writeMode === 'draft' ? '开始起草场景正文' : writeMode === 'polish' ? '开始润色当前正文' : '开始重写场景正文'}
        </Button>
      </div>}
      onCancel={onClose}
      footer={showReviewView ? (requestClose) => (
        <div className="spirit-scene-ai-footer">
          <Popconfirm title="确认丢弃这份正文草案？" content="丢弃后不会写入正文版本，也不会物理删除草稿记录。" onConfirm={handleDiscard}>
            <Button type="danger" theme="borderless" loading={busyAction === 'discard'} disabled={Boolean(busyAction)}>丢弃草案</Button>
          </Popconfirm>
          <Space wrap>
            <Button onClick={requestClose} disabled={Boolean(busyAction)}>稍后处理</Button>
            <Button onClick={handleSaveEdits} loading={busyAction === 'save'} disabled={Boolean(busyAction) || !dirty}>保存草案修改</Button>
            <SpiritPrimaryButton onClick={handleApply} loading={busyAction === 'apply'} disabled={Boolean(busyAction) || wordCount < 20}>
              {activateVersion ? '写入并设为当前正文' : '写入为新版本'}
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
              <SpiritSealTag tone="lilac">场景正文起草·润色</SpiritSealTag>
              {showReviewView ? <SpiritSealTag tone="gold">待审阅正文草案</SpiritSealTag> : null}
              {dirty ? <SpiritSealTag tone="cinnabar">有未保存修改</SpiritSealTag> : null}
            </Space>
            <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>
              {hasCurrentPlan
                ? '书灵会依据当前场景计划、前场摘要与交接约束来执笔；生成内容先进入待审草案，确认后才写入正式正文版本。'
                : '本场尚未确认当前场景计划；书灵仍可按场景目标与前文上下文起草，建议补全计划后再精修。'}
            </Text>
          </div>
          {showReviewView ? (
            <Button size="small" theme="borderless" onClick={() => setFreshMode(true)}>重新设定要求</Button>
          ) : null}
        </div>

        {justApplied ? (
          <section className="spirit-scene-ai-next-step">
            <BookSpiritAvatar size="sm" mood="idle" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <Title heading={6} style={{ margin: 0 }}>正文已写入并设为当前（约 {justApplied.wordCount} 字）</Title>
              <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>
                趁着本场正文刚刚定稿，可以让书灵基于这份最新正文提炼「场景摘要」与「下一场交接」草稿（默认写入为 draft，等你审阅后再手动确认正史）。
              </Text>
              <Space wrap style={{ marginTop: 12 }}>
                <SpiritPrimaryButton onClick={() => onSwitchRequest({ mode: 'scene_recap', scope: 'both' })}>
                  继续：提炼摘要与交接草案
                </SpiritPrimaryButton>
                <Button onClick={onClose}>先回到写作流</Button>
              </Space>
            </div>
          </section>
        ) : showStreamView ? (
          <StreamingPreview
            title="场景正文起草"
            status={stream.progress?.status ?? (stream.error ? 'failed' : 'pending')}
            hasText={Boolean(stream.progress?.text)}
            taskId={stream.progress?.taskId}
            startedAt={stream.progress?.startedAt}
            connecting={stream.connecting}
            error={stream.error}
            onStop={stream.stop}
            stopping={stream.stopping}
            onReturn={stream.dismiss}
            returnLabel={activeDraft ? '返回待审正文草案' : '返回重新设定'}
            groups={previewGroups}
            sources={sources}
            sourceDescription="系统仅自动带入已确认的正史摘要、交接、当前计划与人物/地点档案。"
          />
        ) : showReviewView && activeDraft ? (
          <div className="spirit-scene-ai-review">
            <div className="spirit-scene-ai-review-head">
              <Space wrap spacing={8}>
                <Title heading={6} style={{ margin: 0 }}>审阅场景正文草案</Title>
                <SpiritSealTag tone="jade">约 {wordCount} 字</SpiritSealTag>
              </Space>
              <Space wrap spacing={10}>
                <Checkbox checked={activateVersion} onChange={(event) => setActivateVersion(Boolean(event.target.checked))}>
                  应用后设为当前正文
                </Checkbox>
              </Space>
            </div>

            <label className="spirit-scene-ai-field">
              <span>版本说明</span>
              <Input
                value={versionForm.changeSummary ?? ''}
                placeholder="例如：按场景计划起草初稿 / 强化码头压迫感"
                onChange={(value) => { setVersionForm((prev) => ({ ...prev, changeSummary: value })); setDirty(true); }}
              />
            </label>


            <label className="spirit-scene-ai-field">
              <span>场景正文（可直接修改后再写入）</span>
              <textarea
                className="spirit-scene-ai-prose-textarea"
                value={versionForm.content}
                onChange={(event) => { setVersionForm((prev) => ({ ...prev, content: event.target.value })); setDirty(true); }}
                placeholder="在此审阅或细修场景正文..."
              />
            </label>

            <section className="spirit-scene-ai-feedback-box">
              <AiInstructionInput
                label="不满意？写下修改意见让书灵按反馈重写（自动保留你已编辑的正文）"
                value={feedback}
                onChange={setFeedback}
                rows={3}
                placeholder="例如：把前半段对话压短，增加林砚观察巡逻队换防的细节，结尾停在铜钟骤响的一瞬。"
                disabled={Boolean(busyAction)}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                <Button onClick={handleRegenerateWithFeedback} disabled={Boolean(busyAction) || !feedback.trim()}>
                  按反馈重写正文
                </Button>
              </div>
            </section>
          </div>
        ) : (
          <div className="spirit-scene-ai-compose">
            <div className="spirit-scene-ai-mode-section">
              <Text strong>执笔方式</Text>
              <div className="spirit-scene-ai-mode-grid" role="radiogroup" aria-label="正文生成模式">
                {versionModeOptions.map((option) => {
                  const disabled = option.needsCurrent && !hasCurrentVersion;
                  const active = writeMode === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={disabled}
                      onClick={() => setWriteMode(option.value)}
                      className={`spirit-scene-ai-mode-card ${active ? 'is-active' : ''}`}
                    >
                      <span className="spirit-scene-ai-mode-card__title">{option.label}</span>
                      <span className="spirit-scene-ai-mode-card__hint">
                        {disabled ? '需要先有一份激活的当前正文' : option.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="spirit-scene-ai-count-row">
              <label htmlFor="scene-version-word-count">
                <Text strong>目标字数（可选）</Text>
                <Text type="tertiary" size="small" style={{ display: 'block' }}>
                  留空则按本项目单章均字与场景数自动估算；支持 300–6000 字。
                </Text>
              </label>
              <InputNumber
                id="scene-version-word-count"
                min={300}
                max={6000}
                step={200}
                placeholder="自动估算"
                value={targetWordCount}
                onChange={(value) => setTargetWordCount(typeof value === 'number' ? value : undefined)}
                style={{ width: 132 }}
              />
            </div>

            <div className="spirit-scene-ai-compose-actions">
              {activeDraft ? (
                <Button theme="borderless" onClick={() => setFreshMode(false)}>返回已有待审正文草案</Button>
              ) : <span />}
              <Text type="tertiary">在上方递笺，结果先存为待审灵稿。</Text>
            </div>
          </div>
        )}
      </div>
    </SpiritTracingSheet>
  );
}

function SceneRecapDialogBody({
  projectId,
  chapter,
  scene,
  currentVersion,
  pendingSummaryDraft,
  pendingHandoffDraft,
  initialScope,
  onClose,
  onSwitchRequest,
  onDraftsChanged,
  onApplied,
  writingInput,
}: ChapterSceneBodyRecapDialogProps & { initialScope: SceneRecapScope }) {
  const hasCurrentVersion = Boolean(currentVersion?.content?.trim());
  const storageKey = sceneRecapStorageKey(projectId, scene.id);

  const [scope, setScope] = useState<SceneRecapScope>(initialScope);
  const [instruction, setInstruction] = useState(writingInput?.instruction ?? '');
  const [comparing, setComparing] = useState(Boolean(writingInput?.originalText));
  const [feedback, setFeedback] = useState('');
  const [freshMode, setFreshMode] = useState(Boolean(writingInput?.instruction));
  const [contextPayload, setContextPayload] = useState<Record<string, unknown>>();

  const [summaryDraft, setSummaryDraft] = useState<GeneratedDraft | undefined>(pendingSummaryDraft);
  const [handoffDraft, setHandoffDraft] = useState<GeneratedDraft | undefined>(pendingHandoffDraft);
  const [summaryForm, setSummaryForm] = useState<SceneSummaryDraftPayload>(() =>
    pendingSummaryDraft ? normalizeSceneSummaryPayload(pendingSummaryDraft.payload) : normalizeSceneSummaryPayload(undefined),
  );
  const [summaryListText, setSummaryListText] = useState<Record<SceneSummaryListFieldKey, string>>(() =>
    toSummaryListText(pendingSummaryDraft ? normalizeSceneSummaryPayload(pendingSummaryDraft.payload) : normalizeSceneSummaryPayload(undefined)),
  );
  const [handoffForm, setHandoffForm] = useState<SceneHandoffDraftPayload>(() =>
    pendingHandoffDraft ? normalizeSceneHandoffPayload(pendingHandoffDraft.payload) : normalizeSceneHandoffPayload(undefined),
  );
  const [handoffListText, setHandoffListText] = useState<Record<SceneHandoffListFieldKey, string>>(() =>
    toHandoffListText(pendingHandoffDraft ? normalizeSceneHandoffPayload(pendingHandoffDraft.payload) : normalizeSceneHandoffPayload(undefined)),
  );
  const [summaryDirty, setSummaryDirty] = useState(false);
  const [handoffDirty, setHandoffDirty] = useState(false);
  const [busyAction, setBusyAction] = useState<'save-summary' | 'save-handoff' | 'apply-summary' | 'apply-handoff' | 'apply-both' | 'discard-summary' | 'discard-handoff'>();

  const stream = useGenerationStream({
    storageKey,
    projectId,
    onComplete: async (progress) => {
      const drafts = progress.drafts ?? [];
      await onDraftsChanged();
      const nextSummary = drafts.find((item) => item.targetType === 'scene_summary');
      const nextHandoff = drafts.find((item) => item.targetType === 'scene_handoff');
      if (nextSummary) loadSummaryDraft(nextSummary);
      if (nextHandoff) loadHandoffDraft(nextHandoff);
      setFreshMode(false);
      stream.dismiss();
      Notification.success({ title: '书灵已完成摘要与交接提炼，请审阅后再采纳为草稿' });
    },
  });

  function loadSummaryDraft(draft: GeneratedDraft) {
    const normalized = normalizeSceneSummaryPayload(draft.payload);
    setSummaryDraft(draft);
    setSummaryForm(normalized);
    setSummaryListText(toSummaryListText(normalized));
    setSummaryDirty(false);
    if (draft.feedback) setFeedback(draft.feedback);
  }

  function loadHandoffDraft(draft: GeneratedDraft) {
    const normalized = normalizeSceneHandoffPayload(draft.payload);
    setHandoffDraft(draft);
    setHandoffForm(normalized);
    setHandoffListText(toHandoffListText(normalized));
    setHandoffDirty(false);
    if (draft.feedback) setFeedback(draft.feedback);
  }

  function buildSummaryPayloadFromEditors(): SceneSummaryDraftPayload {
    return {
      ...summaryForm,
      keyEvents: linesToStringList(summaryListText.keyEvents),
      characterChanges: linesToStringList(summaryListText.characterChanges),
      newFacts: linesToStringList(summaryListText.newFacts),
      readerVisibleInfo: linesToStringList(summaryListText.readerVisibleInfo),
    };
  }

  function buildHandoffPayloadFromEditors(): SceneHandoffDraftPayload {
    return {
      ...handoffForm,
      readerKnows: linesToStringList(handoffListText.readerKnows),
      actualChanges: linesToStringList(handoffListText.actualChanges),
      openQuestions: linesToStringList(handoffListText.openQuestions),
      promisesOpened: linesToStringList(handoffListText.promisesOpened),
      promisesClosed: linesToStringList(handoffListText.promisesClosed),
      nextSceneMust: linesToStringList(handoffListText.nextSceneMust),
      riskNotes: linesToStringList(handoffListText.riskNotes),
    };
  }

  useEffect(() => {
    if (!pendingSummaryDraft) {
      setSummaryDraft(undefined);
    } else if (!summaryDraft || (summaryDraft.id === pendingSummaryDraft.id && summaryDraft.updatedAt !== pendingSummaryDraft.updatedAt && !summaryDirty)) {
      loadSummaryDraft(pendingSummaryDraft);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSummaryDraft?.id, pendingSummaryDraft?.updatedAt]);

  useEffect(() => {
    if (!pendingHandoffDraft) {
      setHandoffDraft(undefined);
    } else if (!handoffDraft || (handoffDraft.id === pendingHandoffDraft.id && handoffDraft.updatedAt !== pendingHandoffDraft.updatedAt && !handoffDirty)) {
      loadHandoffDraft(pendingHandoffDraft);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingHandoffDraft?.id, pendingHandoffDraft?.updatedAt]);

  useEffect(() => {
    if (!hasCurrentVersion) {
      setContextPayload(undefined);
      return;
    }
    let canceled = false;
    previewSceneRecapContext(projectId, {
      chapterId: chapter.id,
      sceneId: scene.id,
      scope,
    }).then((preview) => {
      if (!canceled) setContextPayload(preview.payload);
    }).catch(() => undefined);
    return () => { canceled = true; };
  }, [chapter.id, hasCurrentVersion, projectId, scene.id, scope]);

  const sources = useMemo(() => buildSceneGenerationSources(contextPayload), [contextPayload]);
  const previewGroups = useMemo(() => sceneRecapPreviewGroups(stream.progress?.text ?? ''), [stream.progress?.text]);

  const hasAnyPending = Boolean(summaryDraft || handoffDraft);
  const hasAnyDirty = summaryDirty || handoffDirty;
  const showStreamView = stream.active || Boolean(stream.progress) || Boolean(stream.error);
  const showReviewView = !showStreamView && !freshMode && hasAnyPending;

  async function saveSummaryIfNeeded(): Promise<GeneratedDraft | undefined> {
    if (!summaryDraft) return undefined;
    if (!summaryDirty) return summaryDraft;
    const built = buildSummaryPayloadFromEditors();
    if (!built.summary.trim()) {
      throw new Error('场景摘要内容不能为空');
    }
    const updated = await updateAiDraft(projectId, summaryDraft.id, {
      payload: serializeSceneSummaryPayload(built),
      feedback: feedback.trim() || undefined,
    });
    loadSummaryDraft(updated);
    await onDraftsChanged();
    return updated;
  }

  async function saveHandoffIfNeeded(): Promise<GeneratedDraft | undefined> {
    if (!handoffDraft) return undefined;
    if (!handoffDirty) return handoffDraft;
    const built = buildHandoffPayloadFromEditors();
    if (!hasMeaningfulHandoff(built)) {
      throw new Error('场景交接至少需要填写一项具体内容');
    }
    const updated = await updateAiDraft(projectId, handoffDraft.id, {
      payload: serializeSceneHandoffPayload(built),
      feedback: feedback.trim() || undefined,
    });
    loadHandoffDraft(updated);
    await onDraftsChanged();
    return updated;
  }

  async function handleStartFresh() {
    if (!hasCurrentVersion) {
      Notification.warning({ title: '请先为本场保存并激活正文，再提炼摘要与交接' });
      return;
    }
    setFreshMode(false);
    await stream.start((requestKey) =>
      startSceneRecapStream(projectId, {
        chapterId: chapter.id,
        sceneId: scene.id,
        scope,
        instruction: instruction.trim() || undefined,
        requestKey,
      }),
    );
  }

  async function handleRegenerateWithFeedback() {
    if (!hasCurrentVersion) {
      Notification.warning({ title: '本场缺少当前激活正文，无法重新提炼' });
      return;
    }
    if (!feedback.trim()) {
      Notification.warning({ title: '请先填写修改反馈' });
      return;
    }
    try {
      const latestSummary = await saveSummaryIfNeeded();
      const latestHandoff = await saveHandoffIfNeeded();
      const sourceDraftIds = [latestSummary?.id, latestHandoff?.id].filter((id): id is string => Boolean(id));
      const regenScope: SceneRecapScope = latestSummary && latestHandoff
        ? 'both'
        : latestSummary ? 'summary' : latestHandoff ? 'handoff' : scope;
      await stream.start((requestKey) =>
        startSceneRecapStream(projectId, {
          chapterId: chapter.id,
          sceneId: scene.id,
          scope: regenScope,
          instruction: instruction.trim() || undefined,
          feedback: feedback.trim(),
          sourceDraftIds: sourceDraftIds.length > 0 ? sourceDraftIds : undefined,
          requestKey,
        }),
      );
    } catch (error) {
      Notification.error({ title: '提交反馈重新提炼失败', content: String((error as Error).message ?? error) });
    }
  }

  async function handleSaveSingle(kind: 'summary' | 'handoff') {
    setBusyAction(kind === 'summary' ? 'save-summary' : 'save-handoff');
    try {
      if (kind === 'summary') await saveSummaryIfNeeded();
      else await saveHandoffIfNeeded();
      Notification.success({ title: kind === 'summary' ? '摘要草案修改已保存' : '交接草案修改已保存' });
    } catch (error) {
      Notification.error({ title: '保存草案失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  async function handleApplySingle(kind: 'summary' | 'handoff') {
    setBusyAction(kind === 'summary' ? 'apply-summary' : 'apply-handoff');
    try {
      const latest = kind === 'summary' ? await saveSummaryIfNeeded() : await saveHandoffIfNeeded();
      if (!latest) return;
      if (kind === 'summary' && !summaryForm.summary.trim()) {
        Notification.warning({ title: '场景摘要内容不能为空' });
        return;
      }
      if (kind === 'handoff' && !hasMeaningfulHandoff(buildHandoffPayloadFromEditors())) {
        Notification.warning({ title: '场景交接至少需要填写一项内容' });
        return;
      }
      const applied = await applyAiDraft(projectId, latest.id, {});
      Notification.success({
        title: kind === 'summary' ? '场景摘要已采纳为草稿（draft）' : '场景交接已采纳为草稿（draft）',
      });
      await onApplied(latest, applied);
      const otherRemains = kind === 'summary' ? Boolean(handoffDraft) : Boolean(summaryDraft);
      if (kind === 'summary') { setSummaryDraft(undefined); setSummaryDirty(false); }
      else { setHandoffDraft(undefined); setHandoffDirty(false); }
      if (!otherRemains) onClose();
    } catch (error) {
      Notification.error({ title: '采纳草案失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  async function handleApplyBoth() {
    if (!summaryDraft || !handoffDraft) return;
    setBusyAction('apply-both');
    try {
      const latestSummary = await saveSummaryIfNeeded();
      const latestHandoff = await saveHandoffIfNeeded();
      if (!latestSummary || !latestHandoff) return;
      const appliedSummary = await applyAiDraft(projectId, latestSummary.id, {});
      const appliedHandoff = await applyAiDraft(projectId, latestHandoff.id, {});
      Notification.success({ title: '场景摘要与交接已全部采纳为草稿（draft），请按需手动确认正史' });
      await onApplied(latestSummary, appliedSummary);
      await onApplied(latestHandoff, appliedHandoff);
      setSummaryDraft(undefined);
      setHandoffDraft(undefined);
      setSummaryDirty(false);
      setHandoffDirty(false);
      onClose();
    } catch (error) {
      Notification.error({ title: '批量采纳草案失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  async function handleDiscardSingle(kind: 'summary' | 'handoff') {
    const target = kind === 'summary' ? summaryDraft : handoffDraft;
    if (!target) return;
    setBusyAction(kind === 'summary' ? 'discard-summary' : 'discard-handoff');
    try {
      await discardAiDraft(projectId, target.id);
      Notification.success({ title: kind === 'summary' ? '摘要草案已丢弃' : '交接草案已丢弃' });
      if (kind === 'summary') { setSummaryDraft(undefined); setSummaryDirty(false); }
      else { setHandoffDraft(undefined); setHandoffDirty(false); }
      await onDraftsChanged();
    } catch (error) {
      Notification.error({ title: '丢弃草案失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  return (
    <SpiritTracingSheet
      title={`书灵提炼 · #${scene.orderIndex} ${scene.title || '未命名场景'}`}
      visible
      projectId={projectId}
      contextLabel="摘要与交接 · 灵光待审"
      streaming={stream.active}
      closeDisabled={Boolean(busyAction)}
      dirty={hasAnyDirty}
      comparing={comparing} onCompareChange={setComparing}
      compareSlot={writingInput?.originalText || currentVersion ? <div><h3>原文对照 · 当前稿纸</h3><Paragraph style={{ whiteSpace: 'pre-wrap' }}>{writingInput?.originalText ?? currentVersion?.content}</Paragraph></div> : undefined}
      ribbonSlot={<div className="spirit-scene-ai-ribbon">
        <AiInstructionInput label={showReviewView ? '重拟批注' : '提炼侧重点（可选）'} rows={1}
          value={showReviewView ? feedback : instruction} onChange={showReviewView ? setFeedback : setInstruction}
          disabled={stream.active || Boolean(busyAction)} />
        <GenerationSources sources={sources} title="金线参考" />
        <Button className="spirit-ai-button" size="small"
          disabled={Boolean(busyAction) || !hasCurrentVersion || (showReviewView && !feedback.trim())}
          onClick={() => { if (stream.active) void stream.stop(); else if (showReviewView) void handleRegenerateWithFeedback(); else void handleStartFresh(); }}>
          {stream.active ? '停止生成' : showReviewView ? '按批注重拟' : scope === 'both' ? '开始提炼摘要与交接' : scope === 'summary' ? '开始提炼场景摘要' : '开始提炼场景交接'}
        </Button>
      </div>}
      onCancel={onClose}
      footer={showReviewView ? (requestClose) => (
        <div className="spirit-scene-ai-footer">
          <Text type="tertiary" size="small">所有采纳记录均以「草稿」写入，需人工确认才会进入正史。</Text>
          <Space wrap>
            <Button onClick={requestClose} disabled={Boolean(busyAction)}>稍后处理</Button>
            {summaryDraft && handoffDraft ? (
              <SpiritPrimaryButton
                onClick={handleApplyBoth}
                loading={busyAction === 'apply-both'}
                disabled={Boolean(busyAction)}
              >
                全部采纳为草稿（摘要 + 交接）
              </SpiritPrimaryButton>
            ) : summaryDraft ? (
              <SpiritPrimaryButton
                onClick={() => handleApplySingle('summary')}
                loading={busyAction === 'apply-summary'}
                disabled={Boolean(busyAction)}
              >
                采纳摘要为草稿
              </SpiritPrimaryButton>
            ) : handoffDraft ? (
              <SpiritPrimaryButton
                onClick={() => handleApplySingle('handoff')}
                loading={busyAction === 'apply-handoff'}
                disabled={Boolean(busyAction)}
              >
                采纳交接为草稿
              </SpiritPrimaryButton>
            ) : null}
          </Space>
        </div>
      ) : undefined}
    >
      <div className="spirit-scene-ai-shell">
        <div className="spirit-scene-ai-banner">
          <BookSpiritAvatar size="sm" mood={stream.active ? 'writing' : showReviewView ? 'draft' : 'idle'} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <Space wrap spacing={6}>
              <SpiritSealTag tone="lilac">完稿提炼摘要与交接</SpiritSealTag>
              {showReviewView ? <SpiritSealTag tone="gold">待审阅提炼草案</SpiritSealTag> : null}
              {hasAnyDirty ? <SpiritSealTag tone="cinnabar">有未保存修改</SpiritSealTag> : null}
            </Space>
            <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>
              书灵仅依据本场当前激活正文与前后场景计划提炼客观摘要与下场交接；采纳后为草稿状态，绝不自动确认正史或写入长期记忆册。
            </Text>
          </div>
          {showReviewView && hasCurrentVersion ? (
            <Button size="small" theme="borderless" onClick={() => setFreshMode(true)}>重新发起提炼</Button>
          ) : null}
        </div>

        {showStreamView ? (
          <StreamingPreview
            title="提炼场景摘要与交接"
            status={stream.progress?.status ?? (stream.error ? 'failed' : 'pending')}
            hasText={Boolean(stream.progress?.text)}
            taskId={stream.progress?.taskId}
            startedAt={stream.progress?.startedAt}
            connecting={stream.connecting}
            error={stream.error}
            onStop={stream.stop}
            stopping={stream.stopping}
            onReturn={stream.dismiss}
            returnLabel={hasAnyPending ? '返回待审草案' : '返回重新设定'}
            groups={previewGroups}
            sources={sources}
            sourceDescription="提炼仅依据本场已激活正文、本场计划与下一场衔接目标，不杜撰正文未写出的剧情。"
          />
        ) : showReviewView ? (
          <div className="spirit-scene-ai-review">
            <div className="spirit-scene-ai-canon-note" role="note">
              <SpiritSealTag tone="gold">正史边界保护</SpiritSealTag>
              <Text size="small">
                采纳后会写入「草稿（draft）」状态的摘要/交接记录，不会自动确认正史，也不会写入长期记忆册。审阅无误后，请回到场景面板手动点击「确认」。
              </Text>
            </div>

            {summaryDraft ? (
              <article className="spirit-scene-ai-card is-selected">
                <div className="spirit-scene-ai-card__head">
                  <Space wrap spacing={8}>
                    <Title heading={6} style={{ margin: 0 }}>场景摘要草案</Title>
                    <SpiritSealTag tone="gold">采纳后为草稿</SpiritSealTag>
                    {summaryDirty ? <SpiritSealTag tone="cinnabar">未保存</SpiritSealTag> : null}
                  </Space>
                  <Space wrap spacing={6}>
                    <Button size="small" onClick={() => handleSaveSingle('summary')} loading={busyAction === 'save-summary'} disabled={Boolean(busyAction) || !summaryDirty}>保存修改</Button>
                    <Button size="small" theme="light" type="primary" onClick={() => handleApplySingle('summary')} loading={busyAction === 'apply-summary'} disabled={Boolean(busyAction)}>仅采纳摘要</Button>
                    <Popconfirm title="确认丢弃这份摘要草案？" content="丢弃后不会写入摘要记录。" onConfirm={() => handleDiscardSingle('summary')}>
                      <Button size="small" type="danger" theme="borderless" loading={busyAction === 'discard-summary'} disabled={Boolean(busyAction)}>丢弃</Button>
                    </Popconfirm>
                  </Space>
                </div>
                <div className="spirit-scene-ai-grid">
                  <label className="spirit-scene-ai-field is-full">
                    <span>核心摘要 *</span>
                    <TextArea
                      autosize={{ minRows: 3, maxRows: 8 }}
                      value={summaryForm.summary}
                      onChange={(value) => { setSummaryForm((prev) => ({ ...prev, summary: value })); setSummaryDirty(true); }}
                    />
                  </label>
                  {sceneSummaryListFieldMeta.map(({ key, label, placeholder }) => (
                    <label key={key} className="spirit-scene-ai-field">
                      <span>{label}（每行一条）</span>
                      <TextArea
                        autosize={{ minRows: 2, maxRows: 6 }}
                        placeholder={placeholder}
                        value={summaryListText[key]}
                        onChange={(value) => {
                          setSummaryListText((prev) => ({ ...prev, [key]: value }));
                          setSummaryDirty(true);
                        }}
                      />
                    </label>
                  ))}
                </div>
              </article>
            ) : null}

            {handoffDraft ? (
              <article className="spirit-scene-ai-card is-selected">
                <div className="spirit-scene-ai-card__head">
                  <Space wrap spacing={8}>
                    <Title heading={6} style={{ margin: 0 }}>场景交接草案</Title>
                    <SpiritSealTag tone="gold">采纳后为草稿</SpiritSealTag>
                    {handoffDirty ? <SpiritSealTag tone="cinnabar">未保存</SpiritSealTag> : null}
                  </Space>
                  <Space wrap spacing={6}>
                    <Button size="small" onClick={() => handleSaveSingle('handoff')} loading={busyAction === 'save-handoff'} disabled={Boolean(busyAction) || !handoffDirty}>保存修改</Button>
                    <Button size="small" theme="light" type="primary" onClick={() => handleApplySingle('handoff')} loading={busyAction === 'apply-handoff'} disabled={Boolean(busyAction)}>仅采纳交接</Button>
                    <Popconfirm title="确认丢弃这份交接草案？" content="丢弃后不会写入交接记录。" onConfirm={() => handleDiscardSingle('handoff')}>
                      <Button size="small" type="danger" theme="borderless" loading={busyAction === 'discard-handoff'} disabled={Boolean(busyAction)}>丢弃</Button>
                    </Popconfirm>
                  </Space>
                </div>
                <div className="spirit-scene-ai-grid">
                  {sceneHandoffListFieldMeta.map(({ key, label, placeholder }) => (
                    <label key={key} className={`spirit-scene-ai-field ${key === 'nextSceneMust' ? 'is-full' : ''}`}>
                      <span>{label}（每行一条）</span>
                      <TextArea
                        autosize={{ minRows: 2, maxRows: 6 }}
                        placeholder={placeholder}
                        value={handoffListText[key]}
                        onChange={(value) => {
                          setHandoffListText((prev) => ({ ...prev, [key]: value }));
                          setHandoffDirty(true);
                        }}
                      />
                    </label>
                  ))}
                </div>
              </article>
            ) : null}

            {hasCurrentVersion ? (
              <section className="spirit-scene-ai-feedback-box">
                <AiInstructionInput
                  label="需要调整？写下反馈让书灵重新提炼（自动保留你已编辑的条目）"
                  value={feedback}
                  onChange={setFeedback}
                  rows={3}
                  placeholder="例如：补充铁箱编号 047 的事实记录，并在下场风险提醒里注明不要提前泄露内线姓名。"
                  disabled={Boolean(busyAction)}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                  <Button onClick={handleRegenerateWithFeedback} disabled={Boolean(busyAction) || !feedback.trim()}>
                    按反馈重新提炼
                  </Button>
                </div>
              </section>
            ) : null}
          </div>
        ) : !hasCurrentVersion ? (
          <section className="spirit-scene-ai-next-step">
            <BookSpiritAvatar size="sm" mood="idle" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <Title heading={6} style={{ margin: 0 }}>本场还没有已激活的正文</Title>
              <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>
                提炼场景摘要与交接需要以「当前激活正文」为依据。请先写完并设为当前正文，或直接让书灵按场景计划起草正文。
              </Text>
              <Space wrap style={{ marginTop: 12 }}>
                <SpiritPrimaryButton onClick={() => onSwitchRequest({ mode: 'scene_version' })}>
                  先去 AI 起草场景正文
                </SpiritPrimaryButton>
                <Button onClick={onClose}>返回场景面板</Button>
              </Space>
            </div>
          </section>
        ) : (
          <div className="spirit-scene-ai-compose">
            <div className="spirit-scene-ai-mode-section">
              <Text strong>提炼范围</Text>
              <div className="spirit-scene-ai-mode-grid" role="radiogroup" aria-label="提炼范围">
                {recapScopeOptions.map((option) => {
                  const active = scope === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setScope(option.value)}
                      className={`spirit-scene-ai-mode-card ${active ? 'is-active' : ''}`}
                    >
                      <span className="spirit-scene-ai-mode-card__title">{option.label}</span>
                      <span className="spirit-scene-ai-mode-card__hint">{option.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>


            <div className="spirit-scene-ai-compose-actions">
              {hasAnyPending ? (
                <Button theme="borderless" onClick={() => setFreshMode(false)}>返回已有待审提炼草案</Button>
              ) : <span />}
              <Text type="tertiary">在上方递笺，摘要与交接先存为待审灵稿。</Text>
            </div>
          </div>
        )}
      </div>
    </SpiritTracingSheet>
  );
}

function toSummaryListText(payload: SceneSummaryDraftPayload): Record<SceneSummaryListFieldKey, string> {
  return {
    keyEvents: stringListToLines(payload.keyEvents),
    characterChanges: stringListToLines(payload.characterChanges),
    newFacts: stringListToLines(payload.newFacts),
    readerVisibleInfo: stringListToLines(payload.readerVisibleInfo),
  };
}

function toHandoffListText(payload: SceneHandoffDraftPayload): Record<SceneHandoffListFieldKey, string> {
  return {
    readerKnows: stringListToLines(payload.readerKnows),
    actualChanges: stringListToLines(payload.actualChanges),
    openQuestions: stringListToLines(payload.openQuestions),
    promisesOpened: stringListToLines(payload.promisesOpened),
    promisesClosed: stringListToLines(payload.promisesClosed),
    nextSceneMust: stringListToLines(payload.nextSceneMust),
    riskNotes: stringListToLines(payload.riskNotes),
  };
}
