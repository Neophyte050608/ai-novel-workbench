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
  previewChapterSummaryContext,
  previewChapterVersionContext,
  startChapterSummaryStream,
  startChapterVersionStream,
  updateAiDraft,
} from '../ai-drafts/api';
import { useGenerationStream } from '../ai-drafts/useGenerationStream';
import type {
  ChapterSummaryDraftPayload,
  ChapterVersionAiMode,
  ChapterVersionDraftPayload,
  GeneratedDraft,
} from '../ai-drafts/types';
import type { Chapter, ChapterVersion } from './types';
import {
  buildSceneGenerationSources,
  chapterSummaryListFieldMeta,
  chapterSummaryPreviewGroups,
  chapterSummaryStorageKey,
  chapterVersionPreviewGroups,
  chapterVersionStorageKey,
  countProseWords,
  linesToStringList,
  normalizeChapterSummaryPayload,
  normalizeChapterVersionPayload,
  serializeChapterSummaryPayload,
  serializeChapterVersionPayload,
  stringListToLines,
  type ChapterSummaryListFieldKey,
} from './sceneGenerationModel';

const { Text, Title, Paragraph } = Typography;

export type ChapterAiDialogMode = 'chapter_version' | 'chapter_summary';

export interface ChapterChapterAiDialogProps {
  writingInput?: BookSpiritWritingInput;
  visible: boolean;
  mode: ChapterAiDialogMode;
  projectId: string;
  chapter: Chapter;
  currentVersion?: ChapterVersion | null;
  confirmedSceneSummaryCount: number;
  hasDirtyBody: boolean;
  pendingVersionDraft?: GeneratedDraft;
  pendingSummaryDraft?: GeneratedDraft;
  onClose: () => void;
  onSwitchMode: (mode: ChapterAiDialogMode) => void;
  onDraftsChanged: () => Promise<void>;
  onApplied: (draft: GeneratedDraft, appliedDraft: GeneratedDraft) => Promise<void>;
}

const chapterVersionModeOptions: Array<{
  value: ChapterVersionAiMode;
  label: string;
  hint: string;
  needsCurrent: boolean;
}> = [
  {
    value: 'transition',
    label: '过渡衔接',
    hint: '顺滑多场装配后的转场缝隙，统一文风与节奏，不丢剧情事实',
    needsCurrent: true,
  },
  {
    value: 'polish',
    label: '通篇润色',
    hint: '保留现有章内结构与情节推进，整体精修语言质感与细节张力',
    needsCurrent: true,
  },
  {
    value: 'rewrite',
    label: '按意见重写',
    hint: '以当前章节正文为底稿，按你的明确意见重组节奏与表达',
    needsCurrent: true,
  },
  {
    value: 'draft',
    label: '按章纲起草',
    hint: '直接依据章纲、场景计划与前序摘要从头起草整章正文',
    needsCurrent: false,
  },
];

export function ChapterChapterAiDialog(props: ChapterChapterAiDialogProps) {
  if (!props.visible) return null;
  const scopeKey = `${props.mode}:${props.projectId}:${props.chapter.id}`;
  return <ChapterChapterAiDialogBody key={scopeKey} {...props} />;
}

function ChapterChapterAiDialogBody(props: ChapterChapterAiDialogProps) {
  if (props.mode === 'chapter_version') {
    return <ChapterVersionDialogBody {...props} />;
  }
  return <ChapterSummaryDialogBody {...props} />;
}

function ChapterVersionDialogBody({
  projectId,
  chapter,
  currentVersion,
  hasDirtyBody,
  pendingVersionDraft,
  onClose,
  onSwitchMode,
  onDraftsChanged,
  onApplied,
  writingInput,
}: ChapterChapterAiDialogProps) {
  const hasCurrentVersion = Boolean(currentVersion?.content?.trim());
  const currentVersionWords = currentVersion?.content ? countProseWords(currentVersion.content) : 0;
  const storageKey = chapterVersionStorageKey(projectId, chapter.id);

  const [writeMode, setWriteMode] = useState<ChapterVersionAiMode>(() => writingInput?.writeMode ?? (hasCurrentVersion ? 'transition' : 'draft'));
  const [comparing, setComparing] = useState(Boolean(writingInput?.originalText));
  const [targetWordCount, setTargetWordCount] = useState<number>(() => {
    if (currentVersionWords >= 500 && currentVersionWords <= 12000) return Math.round(currentVersionWords / 100) * 100;
    return 3000;
  });
  const [instruction, setInstruction] = useState(writingInput?.instruction ?? '');
  const [feedback, setFeedback] = useState('');
  const [activateOnApply, setActivateOnApply] = useState(true);
  const [freshMode, setFreshMode] = useState(Boolean(writingInput?.instruction));
  const [justApplied, setJustApplied] = useState(false);
  const [streamedDraft, setStreamedDraft] = useState<GeneratedDraft | undefined>();
  const [busyAction, setBusyAction] = useState<'save' | 'apply' | 'discard' | undefined>();
  const [sourcesPayload, setSourcesPayload] = useState<Record<string, unknown> | undefined>();
  const [edited, setEdited] = useState<ChapterVersionDraftPayload>(() =>
    pendingVersionDraft
      ? normalizeChapterVersionPayload(pendingVersionDraft.payload)
      : { content: '', changeSummary: null, basedOnVersionId: null, wordCount: 0 },
  );
  const [draftDirty, setDraftDirty] = useState(false);
  const [loadedDraftId, setLoadedDraftId] = useState<string | undefined>(pendingVersionDraft?.id);

  const effectiveWriteMode: ChapterVersionAiMode = !hasCurrentVersion && writeMode !== 'draft' ? 'draft' : writeMode;
  const activeDraft = freshMode ? undefined : (streamedDraft ?? pendingVersionDraft);

  useEffect(() => {
    if (activeDraft && activeDraft.id !== loadedDraftId) {
      setEdited(normalizeChapterVersionPayload(activeDraft.payload));
      setLoadedDraftId(activeDraft.id);
      setDraftDirty(false);
    }
  }, [activeDraft, loadedDraftId]);

  const stream = useGenerationStream({
    storageKey,
    projectId,
    onComplete: async (progress) => {
      const drafts = progress.drafts ?? [];
      const next = drafts.find((item) => item.targetType === 'chapter_version') ?? drafts[0];
      await onDraftsChanged();
      if (next) {
        setStreamedDraft(next);
        setEdited(normalizeChapterVersionPayload(next.payload));
        setLoadedDraftId(next.id);
        setDraftDirty(false);
        setFreshMode(false);
        setJustApplied(false);
      }
      stream.dismiss();
      Notification.success({ title: '书灵已完成章节正文草案，请审阅后再写入新版本' });
    },
  });

  useEffect(() => {
    let active = true;
    previewChapterVersionContext(projectId, {
      chapterId: chapter.id,
      mode: effectiveWriteMode,
      targetWordCount,
      instruction: instruction.trim() || undefined,
    })
      .then((preview) => {
        if (active) setSourcesPayload(preview.payload);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [projectId, chapter.id, effectiveWriteMode, targetWordCount, instruction]);

  const sources = useMemo(() => buildSceneGenerationSources(sourcesPayload), [sourcesPayload]);
  const liveGroups = useMemo(() => chapterVersionPreviewGroups(stream.progress?.text ?? ''), [stream.progress?.text]);
  const currentDraftWords = countProseWords(edited.content);

  async function handleStartFresh() {
    setJustApplied(false);
    setFreshMode(true);
    setStreamedDraft(undefined);
    await stream.start((requestKey) =>
      startChapterVersionStream(projectId, {
        chapterId: chapter.id,
        mode: effectiveWriteMode,
        targetWordCount,
        instruction: instruction.trim() || undefined,
        requestKey,
      }),
    );
  }

  async function handleRegenerateWithFeedback() {
    if (!activeDraft || !feedback.trim()) {
      Notification.warning({ title: '请先填写修改意见' });
      return;
    }
    const meta = activeDraft.generationMetadata as { mode?: ChapterVersionAiMode; targetWordCount?: number } | null | undefined;
    const regenMode: ChapterVersionAiMode = meta?.mode && (hasCurrentVersion || meta.mode === 'draft')
      ? meta.mode
      : effectiveWriteMode;
    setFreshMode(true);
    setStreamedDraft(undefined);
    await stream.start((requestKey) =>
      startChapterVersionStream(projectId, {
        chapterId: chapter.id,
        mode: regenMode,
        targetWordCount: meta?.targetWordCount ?? targetWordCount,
        instruction: instruction.trim() || undefined,
        feedback: feedback.trim(),
        sourceDraftId: activeDraft.id,
        requestKey,
      }),
    );
    setFeedback('');
  }

  async function persistDraftEdits(draft: GeneratedDraft) {
    const payload = serializeChapterVersionPayload(edited);
    if (!payload.content) {
      throw new Error('章节正文内容不能为空');
    }
    const updated = await updateAiDraft(projectId, draft.id, {
      payload,
      textPreview: payload.content.replace(/\s+/g, ' ').slice(0, 180),
      feedback: feedback.trim() || undefined,
    });
    setStreamedDraft(updated);
    setDraftDirty(false);
    return updated;
  }

  async function handleSaveDraftOnly() {
    if (!activeDraft) return;
    setBusyAction('save');
    try {
      await persistDraftEdits(activeDraft);
      Notification.success({ title: '草案修改已保存' });
      await onDraftsChanged();
    } catch (error) {
      Notification.error({ title: '保存草案失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  async function handleApplyDraft() {
    if (!activeDraft) return;
    setBusyAction('apply');
    try {
      const targetDraft = draftDirty ? await persistDraftEdits(activeDraft) : activeDraft;
      const applied = await applyAiDraft(projectId, targetDraft.id, { activate: activateOnApply });
      Notification.success({
        title: activateOnApply ? '章节正文已写入新版本并设为当前' : '章节正文已保存为新版本',
        content: '原有章节版本记录完整保留，可随时在版本记录中切换。',
      });
      setStreamedDraft(undefined);
      setLoadedDraftId(undefined);
      setJustApplied(true);
      await onApplied(targetDraft, applied);
    } catch (error) {
      Notification.error({ title: '采纳章节正文失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  async function handleDiscardDraft() {
    if (!activeDraft) return;
    setBusyAction('discard');
    try {
      await discardAiDraft(projectId, activeDraft.id);
      Notification.success({ title: '已丢弃这份章节正文草案' });
      setStreamedDraft(undefined);
      setLoadedDraftId(undefined);
      setFreshMode(false);
      await onDraftsChanged();
    } catch (error) {
      Notification.error({ title: '丢弃草案失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  const showStreamView = stream.active || Boolean(stream.progress) || Boolean(stream.error);
  const inReview = Boolean(activeDraft && !showStreamView && !justApplied);
  const title = `书灵 · AI 章节正文（${chapter.title || `第 ${chapter.orderIndex} 章`}）`;

  return (
    <SpiritTracingSheet
      title={title}
      visible
      projectId={projectId}
      contextLabel="章节正文 · 灵光待审"
      streaming={stream.active}
      closeDisabled={Boolean(busyAction)}
      dirty={draftDirty}
      comparing={comparing} onCompareChange={setComparing}
      compareSlot={writingInput?.originalText || currentVersion?.content ? <div><h3>原文对照 · 当前稿纸</h3><Paragraph style={{ whiteSpace: 'pre-wrap' }}>{writingInput?.originalText ?? currentVersion?.content}</Paragraph></div> : undefined}
      ribbonSlot={<div className="spirit-scene-ai-ribbon">
        <AiInstructionInput label={inReview ? '重写批注' : '写作与润色要求（可选）'} rows={1}
          value={inReview ? feedback : instruction} onChange={inReview ? setFeedback : setInstruction}
          disabled={stream.active || Boolean(busyAction)} placeholder="交代方向、语气与约束…" />
        <GenerationSources sources={sources} title="金线参考" />
        <Button className="spirit-ai-button" size="small" disabled={Boolean(busyAction) || (inReview && !feedback.trim())}
          onClick={() => { if (stream.active) void stream.stop(); else if (inReview) void handleRegenerateWithFeedback(); else void handleStartFresh(); }}>
          {stream.active ? '停止生成' : inReview ? '按批注重写' : '请书灵落笔'}
        </Button>
      </div>}
      onCancel={onClose}
      footer={
        inReview && activeDraft ? (
          <div className="spirit-scene-ai-footer">
            <Space wrap>
              <Popconfirm
                title="确认丢弃这份章节正文草案？"
                content="丢弃后不会写入章节版本，你可以随时重新生成。"
                onConfirm={handleDiscardDraft}
              >
                <Button type="danger" theme="borderless" loading={busyAction === 'discard'} disabled={Boolean(busyAction)}>
                  丢弃草案
                </Button>
              </Popconfirm>
              <Button onClick={() => setFreshMode(true)} disabled={Boolean(busyAction)}>
                重新生成
              </Button>
            </Space>
            <Space wrap>
              <Checkbox checked={activateOnApply} onChange={(event) => setActivateOnApply(Boolean(event.target.checked))}>
                采纳后设为当前章节正文
              </Checkbox>
              {draftDirty ? (
                <Button onClick={handleSaveDraftOnly} loading={busyAction === 'save'} disabled={Boolean(busyAction)}>
                  保存修改
                </Button>
              ) : null}
              <SpiritPrimaryButton
                onClick={handleApplyDraft}
                loading={busyAction === 'apply'}
                disabled={Boolean(busyAction) || !edited.content.trim()}
              >
                采纳为新章节版本
              </SpiritPrimaryButton>
            </Space>
          </div>
        ) : null
      }
    >
      <div className="spirit-scene-ai-shell">
        <div className="spirit-scene-ai-banner">
          <BookSpiritAvatar size="sm" mood={stream.active ? 'writing' : inReview ? 'draft' : 'idle'} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <Space wrap spacing={8}>
              <SpiritSealTag tone="lilac">章节正文助手</SpiritSealTag>
              <Text strong>{chapter.title || `第 ${chapter.orderIndex} 章`}</Text>
              <SpiritSealTag tone={hasCurrentVersion ? 'jade' : 'gold'}>
                {hasCurrentVersion ? `当前正文约 ${currentVersionWords} 字` : '暂无激活正文'}
              </SpiritSealTag>
            </Space>
            <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>
              生成结果先存为待审草案；采纳后新建章节正文版本，原有历史版本完整保留。
            </Text>
          </div>
        </div>

        {hasDirtyBody ? (
          <div className="spirit-scene-ai-canon-note" role="status">
            <SpiritSealTag tone="gold">本地未保存改动</SpiritSealTag>
            <Text size="small" type="secondary">
              章节正文编辑器中还有未保存的本地改动。书灵读取的是「已保存并激活的章节正文」，建议先点击「保存为新章节版本」再衔接或润色，以免遗漏刚写的内容。
            </Text>
          </div>
        ) : null}

        {justApplied ? (
          <section className="spirit-scene-ai-next-step">
            <BookSpiritAvatar size="sm" mood="draft" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <Title heading={6} style={{ margin: 0 }}>章节正文已写入新版本</Title>
              <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>
                趁着这一章刚收束完稿，可以让书灵读取当前章节正文与已确认场景摘要，直接提炼一份章节摘要草稿，供下一章承接上下文。
              </Text>
              <Space wrap style={{ marginTop: 12 }}>
                <SpiritPrimaryButton onClick={() => onSwitchMode('chapter_summary')}>
                  顺手 AI 提炼本章摘要
                </SpiritPrimaryButton>
                <Button onClick={onClose}>返回章节正文</Button>
              </Space>
            </div>
          </section>
        ) : showStreamView ? (
          <StreamingPreview
            title="章节正文生成"
            status={stream.progress?.status ?? (stream.error ? 'failed' : 'pending')}
            hasText={Boolean(stream.progress?.text)}
            taskId={stream.progress?.taskId}
            startedAt={stream.progress?.startedAt}
            connecting={stream.connecting}
            error={stream.error}
            onStop={stream.stop}
            stopping={stream.stopping}
            onReturn={() => {
              stream.dismiss();
              if (pendingVersionDraft) setFreshMode(false);
            }}
            returnLabel={pendingVersionDraft ? '返回待审正文草案' : '返回重新设定'}
            groups={liveGroups}
            sources={sources}
            sourceDescription="系统仅带入本章章纲、当前章节正文、场景上下文与前序已确认章节摘要。"
          />
        ) : inReview && activeDraft ? (
          <div className="spirit-scene-ai-review">
            <div className="spirit-scene-ai-review-head">
              <div>
                <Title heading={6} style={{ margin: 0 }}>审阅章节正文草案</Title>
                <Text type="tertiary" size="small">
                  当前草案约 {currentDraftWords} 字；可直接修改文字，满意后再采纳为新的章节正文版本。
                </Text>
              </div>
              <Space wrap>
                <SpiritSealTag tone="gold">约 {currentDraftWords} 字</SpiritSealTag>
              </Space>
            </div>


            <div className="spirit-scene-ai-field">
              <span>版本说明（写入新章节版本记录）</span>
              <Input
                value={edited.changeSummary ?? ''}
                onChange={(value) => {
                  setEdited((prev) => ({ ...prev, changeSummary: value }));
                  setDraftDirty(true);
                }}
                placeholder="例如：AI 顺滑场景过渡并统一本章冷峻文风"
              />
            </div>

            <div className="spirit-scene-ai-field">
              <span>章节正文内容</span>
              <textarea
                aria-label="章节正文草案内容"
                className="spirit-scene-ai-prose-textarea"
                value={edited.content}
                onChange={(event) => {
                  setEdited((prev) => ({ ...prev, content: event.target.value }));
                  setDraftDirty(true);
                }}
                rows={18}
              />
            </div>

            <section className="spirit-scene-ai-feedback-box">
              <AiInstructionInput
                label="不满意？按反馈重写这份章节正文"
                value={feedback}
                onChange={setFeedback}
                rows={2}
                placeholder="例如：第一场到第二场的转场再自然一点；结尾留白不要太直白，压住人物情绪。"
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                <Button onClick={handleRegenerateWithFeedback} disabled={Boolean(busyAction) || !feedback.trim()}>
                  按反馈重写本章正文
                </Button>
              </div>
            </section>
          </div>
        ) : (
          <div className="spirit-scene-ai-compose">
            <div className="spirit-scene-ai-mode-section">
              <Text strong>处理方式</Text>
              <div className="spirit-scene-ai-mode-grid is-four" role="radiogroup" aria-label="章节正文生成方式">
                {chapterVersionModeOptions.map((option) => {
                  const disabled = option.needsCurrent && !hasCurrentVersion;
                  const active = effectiveWriteMode === option.value;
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
                        {disabled ? '需先保存或装配当前章节正文后可用' : option.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="spirit-scene-ai-count-row">
              <div>
                <Text strong>目标字数</Text>
                <Text type="tertiary" size="small" style={{ display: 'block' }}>
                  过渡衔接与润色默认贴近当前章节体量（500–12000 字）
                </Text>
              </div>
              <InputNumber
                min={500}
                max={12000}
                step={200}
                value={targetWordCount}
                onChange={(value) => {
                  const numeric = Number(value);
                  if (Number.isFinite(numeric)) setTargetWordCount(Math.min(12000, Math.max(500, Math.round(numeric))));
                }}
                style={{ width: 140 }}
              />
            </div>


            <div className="spirit-scene-ai-compose-actions">
              {pendingVersionDraft ? (
                <Button theme="borderless" onClick={() => setFreshMode(false)}>返回已有待审正文草案</Button>
              ) : <span />}
              <SpiritPrimaryButton onClick={handleStartFresh}>
                {effectiveWriteMode === 'transition'
                  ? '开始 AI 衔接润色'
                  : effectiveWriteMode === 'polish'
                    ? '开始通篇润色'
                    : effectiveWriteMode === 'rewrite'
                      ? '开始按意见重写'
                      : '开始起草章节正文'}
              </SpiritPrimaryButton>
            </div>
          </div>
        )}
      </div>
    </SpiritTracingSheet>
  );
}

function ChapterSummaryDialogBody({
  projectId,
  chapter,
  currentVersion,
  confirmedSceneSummaryCount,
  hasDirtyBody,
  pendingSummaryDraft,
  onClose,
  onSwitchMode,
  onDraftsChanged,
  onApplied,
  writingInput,
}: ChapterChapterAiDialogProps) {
  const hasCurrentVersion = Boolean(currentVersion?.content?.trim());
  const canSummarize = hasCurrentVersion || confirmedSceneSummaryCount > 0;
  const storageKey = chapterSummaryStorageKey(projectId, chapter.id);

  const [instruction, setInstruction] = useState(writingInput?.instruction ?? '');
  const [comparing, setComparing] = useState(Boolean(writingInput?.originalText));
  const [feedback, setFeedback] = useState('');
  const [freshMode, setFreshMode] = useState(Boolean(writingInput?.instruction));
  const [streamedDraft, setStreamedDraft] = useState<GeneratedDraft | undefined>();
  const [busyAction, setBusyAction] = useState<'save' | 'apply' | 'discard' | undefined>();
  const [sourcesPayload, setSourcesPayload] = useState<Record<string, unknown> | undefined>();

  const [edited, setEdited] = useState<ChapterSummaryDraftPayload>(() =>
    pendingSummaryDraft
      ? normalizeChapterSummaryPayload(pendingSummaryDraft.payload)
      : { chapterVersionId: currentVersion?.id ?? null, summary: '', keyEvents: [], characterChanges: [], newFacts: [] },
  );
  const [listText, setListText] = useState<Record<ChapterSummaryListFieldKey, string>>(() =>
    toChapterSummaryListText(
      pendingSummaryDraft
        ? normalizeChapterSummaryPayload(pendingSummaryDraft.payload)
        : { chapterVersionId: currentVersion?.id ?? null, summary: '', keyEvents: [], characterChanges: [], newFacts: [] },
    ),
  );
  const [draftDirty, setDraftDirty] = useState(false);
  const [loadedDraftId, setLoadedDraftId] = useState<string | undefined>(pendingSummaryDraft?.id);

  const activeDraft = freshMode ? undefined : (streamedDraft ?? pendingSummaryDraft);

  function loadSummaryPayload(draft: GeneratedDraft) {
    const normalized = normalizeChapterSummaryPayload(draft.payload);
    setEdited(normalized);
    setListText(toChapterSummaryListText(normalized));
    setLoadedDraftId(draft.id);
    setDraftDirty(false);
  }

  useEffect(() => {
    if (activeDraft && activeDraft.id !== loadedDraftId) {
      loadSummaryPayload(activeDraft);
    }
  }, [activeDraft, loadedDraftId]);

  const stream = useGenerationStream({
    storageKey,
    projectId,
    onComplete: async (progress) => {
      const drafts = progress.drafts ?? [];
      const next = drafts.find((item) => item.targetType === 'chapter_summary') ?? drafts[0];
      await onDraftsChanged();
      if (next) {
        setStreamedDraft(next);
        loadSummaryPayload(next);
        setFreshMode(false);
      }
      stream.dismiss();
      Notification.success({ title: '书灵已完成章节摘要提炼，请审阅后再采纳' });
    },
  });

  useEffect(() => {
    if (!canSummarize) return;
    let active = true;
    previewChapterSummaryContext(projectId, {
      chapterId: chapter.id,
      instruction: instruction.trim() || undefined,
    })
      .then((preview) => {
        if (active) setSourcesPayload(preview.payload);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [projectId, chapter.id, instruction, canSummarize]);

  const sources = useMemo(() => buildSceneGenerationSources(sourcesPayload), [sourcesPayload]);
  const liveGroups = useMemo(() => chapterSummaryPreviewGroups(stream.progress?.text ?? ''), [stream.progress?.text]);

  function buildEditedPayload(): ChapterSummaryDraftPayload {
    return {
      chapterVersionId: edited.chapterVersionId ?? currentVersion?.id ?? null,
      summary: edited.summary,
      keyEvents: linesToStringList(listText.keyEvents),
      characterChanges: linesToStringList(listText.characterChanges),
      newFacts: linesToStringList(listText.newFacts),
    };
  }

  async function handleStartFresh() {
    setFreshMode(true);
    setStreamedDraft(undefined);
    await stream.start((requestKey) =>
      startChapterSummaryStream(projectId, {
        chapterId: chapter.id,
        instruction: instruction.trim() || undefined,
        requestKey,
      }),
    );
  }

  async function handleRegenerateWithFeedback() {
    if (!activeDraft || !feedback.trim()) {
      Notification.warning({ title: '请先填写修改意见' });
      return;
    }
    setFreshMode(true);
    setStreamedDraft(undefined);
    await stream.start((requestKey) =>
      startChapterSummaryStream(projectId, {
        chapterId: chapter.id,
        instruction: instruction.trim() || undefined,
        feedback: feedback.trim(),
        sourceDraftId: activeDraft.id,
        requestKey,
      }),
    );
    setFeedback('');
  }

  async function persistDraftEdits(draft: GeneratedDraft) {
    const payload = serializeChapterSummaryPayload(buildEditedPayload());
    if (!payload.summary) {
      throw new Error('章节摘要正文不能为空');
    }
    const updated = await updateAiDraft(projectId, draft.id, {
      payload,
      textPreview: payload.summary.slice(0, 180),
      feedback: feedback.trim() || undefined,
    });
    setStreamedDraft(updated);
    setDraftDirty(false);
    return updated;
  }

  async function handleSaveDraftOnly() {
    if (!activeDraft) return;
    setBusyAction('save');
    try {
      await persistDraftEdits(activeDraft);
      Notification.success({ title: '章节摘要草案已保存' });
      await onDraftsChanged();
    } catch (error) {
      Notification.error({ title: '保存草案失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  async function handleApplyDraft() {
    if (!activeDraft) return;
    setBusyAction('apply');
    try {
      const targetDraft = draftDirty ? await persistDraftEdits(activeDraft) : activeDraft;
      const applied = await applyAiDraft(projectId, targetDraft.id, {});
      Notification.success({
        title: '已采纳为章节摘要草稿',
        content: '新记录默认为草稿态（draft），请在章节摘要列表中核对后再手动确认。',
      });
      setStreamedDraft(undefined);
      setLoadedDraftId(undefined);
      await onApplied(targetDraft, applied);
      onClose();
    } catch (error) {
      Notification.error({ title: '采纳章节摘要失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  async function handleDiscardDraft() {
    if (!activeDraft) return;
    setBusyAction('discard');
    try {
      await discardAiDraft(projectId, activeDraft.id);
      Notification.success({ title: '已丢弃这份章节摘要草案' });
      setStreamedDraft(undefined);
      setLoadedDraftId(undefined);
      setFreshMode(false);
      await onDraftsChanged();
    } catch (error) {
      Notification.error({ title: '丢弃草案失败', content: String((error as Error).message ?? error) });
    } finally {
      setBusyAction(undefined);
    }
  }

  const showStreamView = stream.active || Boolean(stream.progress) || Boolean(stream.error);
  const inReview = Boolean(activeDraft && !showStreamView);
  const title = `书灵 · AI 提炼章节摘要（${chapter.title || `第 ${chapter.orderIndex} 章`}）`;

  return (
    <SpiritTracingSheet
      title={title}
      visible
      projectId={projectId}
      contextLabel="章节摘要 · 灵光待审"
      streaming={stream.active}
      closeDisabled={Boolean(busyAction)}
      dirty={draftDirty}
      comparing={comparing} onCompareChange={setComparing}
      compareSlot={writingInput?.originalText || currentVersion?.content ? <div><h3>原文对照 · 当前稿纸</h3><Paragraph style={{ whiteSpace: 'pre-wrap' }}>{writingInput?.originalText ?? currentVersion?.content}</Paragraph></div> : undefined}
      ribbonSlot={<div className="spirit-scene-ai-ribbon">
        <AiInstructionInput label={inReview ? '重拟批注' : '提炼侧重点（可选）'} rows={1}
          value={inReview ? feedback : instruction} onChange={inReview ? setFeedback : setInstruction}
          disabled={stream.active || Boolean(busyAction)} />
        <GenerationSources sources={sources} title="金线参考" />
        <Button className="spirit-ai-button" size="small"
          disabled={Boolean(busyAction) || !canSummarize || (inReview && !feedback.trim())}
          onClick={() => { if (stream.active) void stream.stop(); else if (inReview) void handleRegenerateWithFeedback(); else void handleStartFresh(); }}>
          {stream.active ? '停止生成' : inReview ? '按批注重拟' : '开始提炼章节摘要'}
        </Button>
      </div>}
      onCancel={onClose}
      footer={
        inReview && activeDraft ? (
          <div className="spirit-scene-ai-footer">
            <Space wrap>
              <Popconfirm
                title="确认丢弃这份章节摘要草案？"
                content="丢弃后不会写入章节摘要列表，你可以随时重新提炼。"
                onConfirm={handleDiscardDraft}
              >
                <Button type="danger" theme="borderless" loading={busyAction === 'discard'} disabled={Boolean(busyAction)}>
                  丢弃草案
                </Button>
              </Popconfirm>
              <Button onClick={() => setFreshMode(true)} disabled={Boolean(busyAction)}>
                重新提炼
              </Button>
            </Space>
            <Space wrap>
              {draftDirty ? (
                <Button onClick={handleSaveDraftOnly} loading={busyAction === 'save'} disabled={Boolean(busyAction)}>
                  保存修改
                </Button>
              ) : null}
              <SpiritPrimaryButton
                onClick={handleApplyDraft}
                loading={busyAction === 'apply'}
                disabled={Boolean(busyAction) || !edited.summary.trim()}
              >
                采纳为章节摘要草稿
              </SpiritPrimaryButton>
            </Space>
          </div>
        ) : null
      }
    >
      <div className="spirit-scene-ai-shell">
        <div className="spirit-scene-ai-banner">
          <BookSpiritAvatar size="sm" mood={stream.active ? 'writing' : inReview ? 'draft' : 'idle'} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <Space wrap spacing={8}>
              <SpiritSealTag tone="lilac">章节摘要提炼</SpiritSealTag>
              <Text strong>{chapter.title || `第 ${chapter.orderIndex} 章`}</Text>
              <SpiritSealTag tone={hasCurrentVersion ? 'jade' : 'gold'}>
                {hasCurrentVersion ? '已激活章节正文' : '无章节正文'}
              </SpiritSealTag>
              <SpiritSealTag tone={confirmedSceneSummaryCount > 0 ? 'jade' : 'gold'}>
                已确认场景摘要 {confirmedSceneSummaryCount} 份
              </SpiritSealTag>
            </Space>
            <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>
              只总结当前已写正文与已确认场景摘要中的既成事实；采纳后落为 draft 草稿，确认后才成为后续章节正史上下文。
            </Text>
          </div>
        </div>

        {hasDirtyBody ? (
          <div className="spirit-scene-ai-canon-note" role="status">
            <SpiritSealTag tone="gold">本地未保存改动</SpiritSealTag>
            <Text size="small" type="secondary">
              章节正文编辑器中有未保存改动；书灵仅依据已保存激活的章节正文与已确认场景摘要进行提炼。
            </Text>
          </div>
        ) : null}

        {showStreamView ? (
          <StreamingPreview
            title="章节摘要提炼"
            status={stream.progress?.status ?? (stream.error ? 'failed' : 'pending')}
            hasText={Boolean(stream.progress?.text)}
            taskId={stream.progress?.taskId}
            startedAt={stream.progress?.startedAt}
            connecting={stream.connecting}
            error={stream.error}
            onStop={stream.stop}
            stopping={stream.stopping}
            onReturn={() => {
              stream.dismiss();
              if (pendingSummaryDraft) setFreshMode(false);
            }}
            returnLabel={pendingSummaryDraft ? '返回待审摘要草案' : '返回重新设定'}
            groups={liveGroups}
            sources={sources}
            sourceDescription="系统仅带入本章当前激活正文与已确认场景摘要，结果先存为 draft 草稿。"
          />
        ) : inReview && activeDraft ? (
          <div className="spirit-scene-ai-review">
            <div className="spirit-scene-ai-canon-note">
              <SpiritSealTag tone="gold">草稿保护</SpiritSealTag>
              <Text size="small" type="secondary">
                采纳后会写入为草稿态（draft）章节摘要，不会自动设为已确认正史，也不会自动写入长期记忆册。请在章节摘要列表核对后手动确认。
              </Text>
            </div>

            <div className="spirit-scene-ai-field">
              <span>章节摘要正文</span>
              <TextArea
                autosize={{ minRows: 4, maxRows: 10 }}
                value={edited.summary}
                onChange={(value) => {
                  setEdited((prev) => ({ ...prev, summary: value }));
                  setDraftDirty(true);
                }}
                placeholder="浓缩概括本章推进与结果"
              />
            </div>

            <div className="spirit-scene-ai-grid">
              {chapterSummaryListFieldMeta.map(({ key, label, placeholder }) => (
                <div key={key} className={`spirit-scene-ai-field ${key === 'newFacts' ? 'is-full' : ''}`}>
                  <span>{label}（每行一条）</span>
                  <TextArea
                    autosize={{ minRows: 3, maxRows: 8 }}
                    value={listText[key]}
                    onChange={(value) => {
                      setListText((prev) => ({ ...prev, [key]: value }));
                      setDraftDirty(true);
                    }}
                    placeholder={placeholder}
                  />
                </div>
              ))}
            </div>

            <section className="spirit-scene-ai-feedback-box">
              <AiInstructionInput
                label="不满意？按反馈重新提炼本章摘要"
                value={feedback}
                onChange={setFeedback}
                rows={2}
                placeholder="例如：补充主角和内线关系的转折，把未在正文写明的推测删掉。"
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                <Button onClick={handleRegenerateWithFeedback} disabled={Boolean(busyAction) || !feedback.trim()}>
                  按反馈重新提炼
                </Button>
              </div>
            </section>
          </div>
        ) : !canSummarize ? (
          <section className="spirit-scene-ai-next-step">
            <BookSpiritAvatar size="sm" mood="idle" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <Title heading={6} style={{ margin: 0 }}>当前还缺少可提炼的章节素材</Title>
              <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>
                AI 提炼章节摘要至少需要「已激活的章节正文」或「至少 1 份已确认的场景摘要」。请先装配/保存章节正文，或让书灵起草本章正文。
              </Text>
              <Space wrap style={{ marginTop: 12 }}>
                <SpiritPrimaryButton onClick={() => onSwitchMode('chapter_version')}>
                  先去 AI 起草章节正文
                </SpiritPrimaryButton>
                <Button onClick={onClose}>返回章节面板</Button>
              </Space>
            </div>
          </section>
        ) : (
          <div className="spirit-scene-ai-compose">

            <div className="spirit-scene-ai-compose-actions">
              {pendingSummaryDraft ? (
                <Button theme="borderless" onClick={() => setFreshMode(false)}>返回已有待审摘要草案</Button>
              ) : <span />}
              <Text type="tertiary">在上方递笺，摘要先存为待审灵稿。</Text>
            </div>
          </div>
        )}
      </div>
    </SpiritTracingSheet>
  );
}

function toChapterSummaryListText(payload: ChapterSummaryDraftPayload): Record<ChapterSummaryListFieldKey, string> {
  return {
    keyEvents: stringListToLines(payload.keyEvents),
    characterChanges: stringListToLines(payload.characterChanges),
    newFacts: stringListToLines(payload.newFacts),
  };
}
