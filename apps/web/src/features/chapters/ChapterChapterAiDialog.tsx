import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import './chapterWorkspace.css';
import './chapterChapterAiReview.css';
import { Button, Checkbox, Input, InputNumber, Notification, Popconfirm, Space, TextArea, Typography } from '@douyinfe/semi-ui';
import { AiWorkflowSheet } from '../../shared/ui/workbench/AiWorkflowSheet';
import type { BookSpiritWritingInput } from '../../shared/book-spirit/bookSpiritBus';
import { StreamingPreview } from '../../shared/ui/workbench/StreamingPreview';
import { GenerationSources } from '../../shared/ui/workbench/GenerationSources';
import { AiInstructionInput } from '../../shared/ui/workbench/AiInstructionInput';
import { BookSpiritAvatar, SpiritPrimaryButton, SpiritSealTag } from '../../shared/ui/book-spirit';
import { previewChapterSummaryContext, previewChapterVersionContext, startChapterSummaryStream, startChapterVersionStream } from '../ai-drafts/api';
import { useAiDraftWorkflow } from '../ai-drafts/useAiDraftWorkflow';
import type { ChapterSummaryDraftPayload, ChapterVersionAiMode, GeneratedDraft } from '../ai-drafts/types';
import type { Chapter, ChapterVersion } from './types';
import {
  buildSceneGenerationSources, chapterSummaryListFieldMeta, chapterSummaryPreviewGroups, chapterSummaryStorageKey,
  chapterVersionPreviewGroups, chapterVersionStorageKey, countProseWords, linesToStringList,
  normalizeChapterSummaryPayload, normalizeChapterVersionPayload, serializeChapterSummaryPayload,
  serializeChapterVersionPayload, stringListToLines, type ChapterSummaryListFieldKey,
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
const chapterVersionModeOptions: Array<{ value: ChapterVersionAiMode; label: string; hint: string; needsCurrent: boolean }> = [
  { value: 'transition', label: '过渡衔接', hint: '顺滑多场装配后的转场缝隙，统一文风与节奏，不丢剧情事实', needsCurrent: true },
  { value: 'polish', label: '通篇润色', hint: '保留现有章内结构与情节推进，整体精修语言质感与细节张力', needsCurrent: true },
  { value: 'rewrite', label: '按意见重写', hint: '以当前章节正文为底稿，按你的明确意见重组节奏与表达', needsCurrent: true },
  { value: 'draft', label: '按章纲起草', hint: '直接依据章纲、场景计划与前序摘要从头起草整章正文', needsCurrent: false },
];

export function ChapterChapterAiDialog(props: ChapterChapterAiDialogProps) {
  if (!props.visible) return null;
  return <ChapterChapterAiDialogBody key={`${props.mode}:${props.projectId}:${props.chapter.id}`} {...props} />;
}

function ChapterChapterAiDialogBody({
  mode, projectId, chapter, currentVersion, confirmedSceneSummaryCount, hasDirtyBody, pendingVersionDraft,
  pendingSummaryDraft, onClose, onSwitchMode, onDraftsChanged, onApplied, writingInput,
}: ChapterChapterAiDialogProps) {
  const isVersion = mode === 'chapter_version';
  const pendingDraft = isVersion ? pendingVersionDraft : pendingSummaryDraft;
  const hasCurrentVersion = Boolean(currentVersion?.content?.trim());
  const currentVersionWords = countProseWords(currentVersion?.content ?? '');
  const canSummarize = hasCurrentVersion || confirmedSceneSummaryCount > 0;
  const storageKey = (isVersion ? chapterVersionStorageKey : chapterSummaryStorageKey)(projectId, chapter.id);
  const [writeMode, setWriteMode] = useState<ChapterVersionAiMode>(writingInput?.writeMode ?? (hasCurrentVersion ? 'transition' : 'draft'));
  const effectiveWriteMode = !hasCurrentVersion && writeMode !== 'draft' ? 'draft' : writeMode;
  const [targetWordCount, setTargetWordCount] = useState(currentVersionWords >= 500 && currentVersionWords <= 12000 ? Math.round(currentVersionWords / 100) * 100 : 3000);
  const [instruction, setInstruction] = useState(writingInput?.instruction ?? '');
  const [comparing, setComparing] = useState(Boolean(writingInput?.originalText));
  const [activateOnApply, setActivateOnApply] = useState(true);
  const [freshMode, setFreshMode] = useState(Boolean(writingInput?.instruction));
  const [justApplied, setJustApplied] = useState(false);
  const [activeDraft, setActiveDraft] = useState(pendingDraft);
  const [versionForm, setVersionForm] = useState(() => normalizeChapterVersionPayload(pendingDraft?.payload));
  const [summaryForm, setSummaryForm] = useState(() => normalizeChapterSummaryPayload(pendingDraft?.payload));
  const [listText, setListText] = useState(() => toChapterSummaryListText(summaryForm));
  const [dirty, setDirty] = useState(false);
  const workflow = useAiDraftWorkflow({
    visible: true, projectId, scopeKey: storageKey, storageKey, previewEnabled: isVersion || canSummarize,
    editorKey: activeDraft?.id,
    previewKey: JSON.stringify([effectiveWriteMode, targetWordCount, instruction, currentVersion?.id, confirmedSceneSummaryCount]),
    loadPreview: () => isVersion ? previewChapterVersionContext(projectId, {
      chapterId: chapter.id, mode: effectiveWriteMode, targetWordCount, instruction: instruction.trim() || undefined,
    }) : previewChapterSummaryContext(projectId, { chapterId: chapter.id, instruction: instruction.trim() || undefined }),
    startStream: (params: { feedback?: string; sourceDraftId?: string; mode?: ChapterVersionAiMode; targetWordCount?: number }, requestKey) => {
      const input = { chapterId: chapter.id, instruction: instruction.trim() || undefined, ...params, requestKey };
      return isVersion ? startChapterVersionStream(projectId, { ...input, mode: params.mode ?? effectiveWriteMode, targetWordCount: params.targetWordCount ?? targetWordCount })
        : startChapterSummaryStream(projectId, input);
    },
    acceptDraft: (draft) => draft.targetType === mode && draft.targetId === chapter.id,
    onGenerated: (drafts) => { if (drafts[0]) loadDraft(drafts[0]); setFreshMode(false); setJustApplied(false); },
    generatedTitle: isVersion ? '书灵已完成章节正文草案，请审阅后再写入新版本' : '书灵已完成章节摘要提炼，请审阅后再采纳',
    onDraftsChanged, onApplied,
  });
  const { stream, feedback, setFeedback, busyAction } = workflow;
  function loadDraft(draft: GeneratedDraft) {
    setActiveDraft(draft);
    setVersionForm(normalizeChapterVersionPayload(draft.payload));
    const summary = normalizeChapterSummaryPayload(draft.payload);
    setSummaryForm(summary);
    setListText(toChapterSummaryListText(summary));
    setFeedback(draft.feedback ?? '');
    setDirty(false);
  }
  useEffect(() => {
    if (!pendingDraft) setActiveDraft(undefined);
    else if (!activeDraft || (activeDraft.id === pendingDraft.id && activeDraft.updatedAt !== pendingDraft.updatedAt && !dirty)) loadDraft(pendingDraft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingDraft?.id, pendingDraft?.updatedAt]);
  const sources = buildSceneGenerationSources(workflow.preview?.payload);
  const showStreamView = stream.active || Boolean(stream.progress) || Boolean(stream.error);
  const inReview = Boolean(activeDraft && !freshMode && !showStreamView && !justApplied);
  const currentDraftWords = countProseWords(versionForm.content);
  async function saveEdits(force = false) {
    if (!activeDraft || (!dirty && !force)) return activeDraft;
    const summary = { ...summaryForm, chapterVersionId: summaryForm.chapterVersionId ?? currentVersion?.id ?? null,
      ...Object.fromEntries(chapterSummaryListFieldMeta.map(({ key }) => [key, linesToStringList(listText[key])])) };
    const payload = isVersion ? serializeChapterVersionPayload(versionForm) : serializeChapterSummaryPayload(summary);
    const text = isVersion ? versionForm.content.trim() : summaryForm.summary.trim();
    if (!text) throw new Error(isVersion ? '章节正文内容不能为空' : '章节摘要正文不能为空');
    const saved = await workflow.saveDraft(activeDraft, {
      payload, textPreview: isVersion ? text.replace(/\s+/g, ' ').slice(0, 180) : text.slice(0, 180),
      feedback: feedback.trim() || undefined,
    });
    if (saved) { setActiveDraft(saved); setDirty(false); }
    return saved;
  }
  const handleStartFresh = () => workflow.runAction('generate', async () => {
    setJustApplied(false); setFreshMode(true);
    await workflow.startGenerate({});
  }, '提交生成失败');
  const handleRegenerateWithFeedback = () => workflow.runAction('regenerate', async () => {
    if (!activeDraft || !feedback.trim()) { Notification.warning({ title: '请先填写修改意见' }); return; }
    const latest = await saveEdits();
    if (!latest) return;
    const meta = latest.generationMetadata as { mode?: ChapterVersionAiMode; targetWordCount?: number } | null | undefined;
    await workflow.startGenerate({
      feedback: feedback.trim(), sourceDraftId: latest.id,
      mode: meta?.mode && (hasCurrentVersion || meta.mode === 'draft') ? meta.mode : effectiveWriteMode,
      targetWordCount: meta?.targetWordCount ?? targetWordCount,
    }, [latest]);
  }, '提交反馈重生成失败');
  const handleApplyDraft = () => workflow.runAction('apply', async () => {
    const latest = await saveEdits();
    if (!latest || !await workflow.applyDraft(latest, isVersion ? { activate: activateOnApply } : {})) return;
    setActiveDraft(undefined); setDirty(false);
    Notification.success({ title: isVersion ? activateOnApply ? '章节正文已写入新版本并设为当前' : '章节正文已保存为新版本' : '已采纳为章节摘要草稿',
      content: isVersion ? '原有章节版本记录完整保留，可随时在版本记录中切换。' : '新记录默认为草稿态（draft），请在章节摘要列表中核对后再手动确认。' });
    if (isVersion) setJustApplied(true);
    else onClose();
  }, isVersion ? '采纳章节正文失败' : '采纳章节摘要失败');
  const handleDiscardDraft = () => workflow.runAction('discard', async () => {
    if (activeDraft && await workflow.discardDraft(activeDraft)) { setActiveDraft(undefined); setDirty(false); setFreshMode(false); }
  }, '丢弃草案失败', isVersion ? '已丢弃这份章节正文草案' : '已丢弃这份章节摘要草案');
  const title = isVersion ? `书灵 · AI 章节正文（${chapter.title || `第 ${chapter.orderIndex} 章`}）` : `书灵 · AI 提炼章节摘要（${chapter.title || `第 ${chapter.orderIndex} 章`}）`;
  return <AiWorkflowSheet title={title} visible projectId={projectId} contextLabel={isVersion ? '章节正文 · 灵光待审' : '章节摘要 · 灵光待审'}
    streaming={stream.active} closeDisabled={Boolean(busyAction)} dirty={dirty} comparing={comparing} onCompareChange={setComparing} onCancel={onClose}
    previewLoading={workflow.previewLoading} previewError={workflow.previewError} onRetryPreview={workflow.reloadPreview}
    compareSlot={writingInput?.originalText || currentVersion?.content ? <div><h3>原文对照 · 当前稿纸</h3><Paragraph style={{ whiteSpace: 'pre-wrap' }}>{writingInput?.originalText ?? currentVersion?.content}</Paragraph></div> : undefined}
    ribbonSlot={<div className="spirit-scene-ai-ribbon paper-toolbar--ribbon">
      <AiInstructionInput label={inReview ? isVersion ? '重写批注' : '重拟批注' : isVersion ? '写作与润色要求（可选）' : '提炼侧重点（可选）'} rows={1}
        value={inReview ? feedback : instruction} onChange={inReview ? setFeedback : setInstruction} disabled={stream.active || Boolean(busyAction)} placeholder={isVersion ? '交代方向、语气与约束…' : undefined} />
      <GenerationSources sources={sources} title="金线参考" />
      <Button className="spirit-ai-button" size="small" disabled={Boolean(busyAction) || (!isVersion && !canSummarize) || (inReview && !feedback.trim())}
        onClick={() => { if (stream.active) void stream.stop(); else if (inReview) void handleRegenerateWithFeedback(); else void handleStartFresh(); }}>
        {stream.active ? '停止生成' : inReview ? isVersion ? '按批注重写' : '按批注重拟' : isVersion ? '请书灵落笔' : '开始提炼章节摘要'}
      </Button>
    </div>}
    footerActions={inReview ? <div className="spirit-scene-ai-footer paper-toolbar--review paper-toolbar--center paper-meta-row paper-list--sections paper-header"><Space wrap>
      <Popconfirm title={isVersion ? '确认丢弃这份章节正文草案？' : '确认丢弃这份章节摘要草案？'}
        content={isVersion ? '丢弃后不会写入章节版本，你可以随时重新生成。' : '丢弃后不会写入章节摘要列表，你可以随时重新提炼。'} onConfirm={handleDiscardDraft}>
        <Button type="danger" theme="borderless" loading={busyAction === 'discard'} disabled={Boolean(busyAction)}>丢弃草案</Button>
      </Popconfirm><Button onClick={() => setFreshMode(true)} disabled={Boolean(busyAction)}>{isVersion ? '重新生成' : '重新提炼'}</Button></Space>
      <Space wrap>{isVersion && <Checkbox checked={activateOnApply} onChange={(event) => setActivateOnApply(Boolean(event.target.checked))}>采纳后设为当前章节正文</Checkbox>}
        {dirty && <Button onClick={() => workflow.runAction('save', async () => { await saveEdits(true); },
          '保存草案失败', isVersion ? '草案修改已保存' : '章节摘要草案已保存')}
          loading={busyAction === 'save'} disabled={Boolean(busyAction)}>保存修改</Button>}
        <SpiritPrimaryButton onClick={handleApplyDraft} loading={busyAction === 'apply'} disabled={Boolean(busyAction) || !(isVersion ? versionForm.content : summaryForm.summary).trim()}>
          {isVersion ? '采纳为新章节版本' : '采纳为章节摘要草稿'}
        </SpiritPrimaryButton></Space>
    </div> : null}>
    <div className="spirit-scene-ai-shell paper-form-grid--ai-body paper-list paper-list--sections">
      <div className="spirit-scene-ai-banner paper-card--ai-banner paper-list--sections paper-toolbar--center"><BookSpiritAvatar size="sm" mood={stream.active ? 'writing' : inReview ? 'draft' : 'idle'} />
        <div><Space wrap spacing={8}><SpiritSealTag tone="lilac">{isVersion ? '章节正文助手' : '章节摘要提炼'}</SpiritSealTag><Text strong>{chapter.title || `第 ${chapter.orderIndex} 章`}</Text>
          <SpiritSealTag tone={hasCurrentVersion ? 'jade' : 'gold'}>{isVersion ? hasCurrentVersion ? `当前正文约 ${currentVersionWords} 字` : '暂无激活正文' : hasCurrentVersion ? '已激活章节正文' : '无章节正文'}</SpiritSealTag>
          {!isVersion && <SpiritSealTag tone={confirmedSceneSummaryCount > 0 ? 'jade' : 'gold'}>已确认场景摘要 {confirmedSceneSummaryCount} 份</SpiritSealTag>}
        </Space><Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>{isVersion
          ? '生成结果先存为待审草案；采纳后新建章节正文版本，原有历史版本完整保留。'
          : '只总结当前已写正文与已确认场景摘要中的既成事实；采纳后落为 draft 草稿，确认后才成为后续章节正史上下文。'}</Text></div>
      </div>
      {hasDirtyBody && <div className="spirit-scene-ai-canon-note paper-list--records paper-card--inset paper-toolbar--center" role="status"><SpiritSealTag tone="gold">本地未保存改动</SpiritSealTag><Text size="small" type="secondary">{isVersion
        ? '章节正文编辑器中还有未保存的本地改动。书灵读取的是「已保存并激活的章节正文」，建议先点击「保存为新章节版本」再衔接或润色，以免遗漏刚写的内容。'
        : '章节正文编辑器中有未保存改动；书灵仅依据已保存激活的章节正文与已确认场景摘要进行提炼。'}</Text></div>}
      {justApplied ? <section className="spirit-scene-ai-next-step paper-card--next-step paper-list--sections paper-toolbar--center"><BookSpiritAvatar size="sm" mood="draft" /><div><Title heading={6}>章节正文已写入新版本</Title>
        <Text type="tertiary" size="small">趁着这一章刚收束完稿，可以让书灵读取当前章节正文与已确认场景摘要，直接提炼一份章节摘要草稿，供下一章承接上下文。</Text>
        <Space wrap><SpiritPrimaryButton onClick={() => onSwitchMode('chapter_summary')}>顺手 AI 提炼本章摘要</SpiritPrimaryButton><Button onClick={onClose}>返回章节正文</Button></Space>
      </div></section> : showStreamView ? <StreamingPreview title={isVersion ? '章节正文生成' : '章节摘要提炼'}
        status={stream.progress?.status ?? (stream.error ? 'failed' : 'pending')} hasText={Boolean(stream.progress?.text)} taskId={stream.progress?.taskId}
        startedAt={stream.progress?.startedAt} connecting={stream.connecting} error={stream.error} onStop={stream.stop} stopping={stream.stopping}
        onReturn={() => { stream.dismiss(); if (activeDraft) setFreshMode(false); }}
        returnLabel={activeDraft ? isVersion ? '返回待审正文草案' : '返回待审摘要草案' : '返回重新设定'}
        groups={(isVersion ? chapterVersionPreviewGroups : chapterSummaryPreviewGroups)(stream.progress?.text ?? '')} sources={sources}
        sourceDescription={isVersion ? '系统仅带入本章章纲、当前章节正文、场景上下文与前序已确认章节摘要。' : '系统仅带入本章当前激活正文与已确认场景摘要，结果先存为 draft 草稿。'} />
        : inReview ? <div className="spirit-scene-ai-review spirit-chapter-ai-review paper-list paper-list--sections">
          {isVersion ? <>
            <div className="spirit-scene-ai-review-head paper-toolbar--center paper-meta-row paper-list--sections paper-header"><div><Title heading={6}>审阅章节正文草案</Title>
              <Text type="tertiary" size="small">当前草案约 {currentDraftWords} 字；可直接修改文字，满意后再采纳为新的章节正文版本。</Text>
            </div><SpiritSealTag tone="gold">约 {currentDraftWords} 字</SpiritSealTag></div>
            <div className="spirit-scene-ai-field paper-form-row--ai-field paper-list paper-list--fields"><span>版本说明（写入新章节版本记录）</span>
              <Input value={versionForm.changeSummary ?? ''}
                onChange={(value) => { setVersionForm({ ...versionForm, changeSummary: value }); setDirty(true); }}
                placeholder="例如：AI 顺滑场景过渡并统一本章冷峻文风" />
            </div>
            <div className="spirit-scene-ai-field paper-form-row--ai-field paper-list paper-list--fields"><span>章节正文内容</span><ChapterReviewTextArea prose label="章节正文草案内容" minRows={14} value={versionForm.content}
              onChange={(value) => { setVersionForm({ ...versionForm, content: value }); setDirty(true); }} /></div>
          </> : <>
            <div className="spirit-scene-ai-canon-note paper-list--records paper-card--inset paper-toolbar--center"><SpiritSealTag tone="gold">草稿保护</SpiritSealTag><Text size="small" type="secondary">采纳后会写入为草稿态（draft）章节摘要，不会自动设为已确认正史，也不会自动写入长期记忆册。请在章节摘要列表核对后手动确认。</Text></div>
            <div className="spirit-scene-ai-field paper-form-row--ai-field paper-list paper-list--fields"><span>章节摘要正文</span>
              <ChapterReviewTextArea label="章节摘要正文" minRows={4} value={summaryForm.summary}
                onChange={(value) => { setSummaryForm({ ...summaryForm, summary: value }); setDirty(true); }} placeholder="浓缩概括本章推进与结果" />
            </div>
            <div className="spirit-scene-ai-grid paper-form-grid--ai-fields paper-list">{chapterSummaryListFieldMeta.map(({ key, label, placeholder }) => <div key={key} className={`spirit-scene-ai-field ${key === 'newFacts' ? 'is-full' : ''} paper-form-row--ai-field paper-list paper-list--fields`}><span>{label}（每行一条）</span>
              <ChapterReviewTextArea label={label} minRows={3} value={listText[key]} onChange={(value) => { setListText({ ...listText, [key]: value }); setDirty(true); }} placeholder={placeholder} />
            </div>)}</div>
          </>}
        </div> : !isVersion && !canSummarize ? <section className="spirit-scene-ai-next-step paper-card--next-step paper-list--sections paper-toolbar--center"><BookSpiritAvatar size="sm" mood="idle" /><div><Title heading={6}>当前还缺少可提炼的章节素材</Title>
          <Text type="tertiary" size="small">AI 提炼章节摘要至少需要「已激活的章节正文」或「至少 1 份已确认的场景摘要」。请先装配/保存章节正文，或让书灵起草本章正文。</Text>
          <Space wrap><SpiritPrimaryButton onClick={() => onSwitchMode('chapter_version')}>先去 AI 起草章节正文</SpiritPrimaryButton><Button onClick={onClose}>返回章节面板</Button></Space>
        </div></section> : <div className="spirit-scene-ai-compose paper-list paper-list--sections">
          {isVersion && <><div className="spirit-scene-ai-mode-section paper-list paper-list--compact"><Text strong>处理方式</Text><div className="spirit-scene-ai-mode-grid is-four paper-list--ai-modes paper-list" role="radiogroup" aria-label="章节正文生成方式">
            {chapterVersionModeOptions.map((option) => <button key={option.value} type="button" role="radio" aria-checked={effectiveWriteMode === option.value} disabled={option.needsCurrent && !hasCurrentVersion}
              onClick={() => setWriteMode(option.value)} className={`spirit-scene-ai-mode-card ${effectiveWriteMode === option.value ? 'is-active' : ''} paper-list-item--ai-mode paper-card paper-card--surface paper-card--flat paper-list paper-list-item paper-list--fields`}>
              <span className="spirit-scene-ai-mode-card__title">{option.label}</span><span className="spirit-scene-ai-mode-card__hint paper-list-item__hint paper-meta-row--label">{option.needsCurrent && !hasCurrentVersion ? '需先保存或装配当前章节正文后可用' : option.hint}</span>
            </button>)}</div></div><div className="spirit-scene-ai-count-row paper-form-row--count paper-toolbar--center paper-meta-row paper-list--sections paper-header"><div><Text strong>目标字数</Text><Text type="tertiary" size="small" style={{ display: 'block' }}>过渡衔接与润色默认贴近当前章节体量（500–12000 字）</Text></div>
            <InputNumber min={500} max={12000} step={200} value={targetWordCount} onChange={(value) => {
              const numeric = Number(value);
              if (Number.isFinite(numeric)) setTargetWordCount(Math.min(12000, Math.max(500, Math.round(numeric))));
            }} style={{ width: 140 }} />
          </div></>}
          {activeDraft && <div className="spirit-scene-ai-compose-actions paper-toolbar--center paper-meta-row paper-list--sections paper-header"><Button theme="borderless" onClick={() => setFreshMode(false)}>{isVersion ? '返回已有待审正文草案' : '返回已有待审摘要草案'}</Button></div>}
        </div>}
    </div>
  </AiWorkflowSheet>;
}

function ChapterReviewTextArea({ value, onChange, minRows, label, placeholder, prose = false }: {
  value: string; onChange: (value: string) => void; minRows: number; label: string; placeholder?: string; prose?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    let active = true;
    const measure = () => {
      if (!active || !node.clientWidth) return;
      const style = window.getComputedStyle(node);
      const number = (property: string) => parseFloat(property) || 0;
      const padding = number(style.paddingTop) + number(style.paddingBottom);
      const border = number(style.borderTopWidth) + number(style.borderBottomWidth);
      const rowHeight = number(style.lineHeight) || number(style.fontSize) * 1.5;
      // Measure the actual editor after mount, including StrictMode's replay.
      // Never change its value or selection, or synthesize an input event.
      node.style.height = 'auto';
      node.style.height = `${Math.max(node.scrollHeight, rowHeight * minRows + padding) + border}px`;
    };
    measure();
    const frame = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame(measure) : undefined;
    let width = node.clientWidth;
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => {
      if (node.clientWidth === width) return;
      width = node.clientWidth;
      measure();
    });
    observer?.observe(node);
    void document.fonts?.ready.then(measure);
    return () => { active = false; if (frame !== undefined) window.cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [value, minRows]);
  return prose ? <textarea ref={ref} aria-label={label} className="spirit-scene-ai-prose-textarea paper-form-row--prose paper-card paper-card--flat paper-section-title"
    value={value} rows={minRows} onChange={(event) => onChange(event.currentTarget.value)} />
    : <TextArea ref={ref} aria-label={label} rows={minRows} autosize={{ minRows }} value={value} onChange={onChange} placeholder={placeholder} />;
}

function toChapterSummaryListText(payload: ChapterSummaryDraftPayload): Record<ChapterSummaryListFieldKey, string> {
  return { keyEvents: stringListToLines(payload.keyEvents), characterChanges: stringListToLines(payload.characterChanges), newFacts: stringListToLines(payload.newFacts) };
}
