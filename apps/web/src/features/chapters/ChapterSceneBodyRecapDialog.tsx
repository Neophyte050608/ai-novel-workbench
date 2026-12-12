import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import './chapterWorkspace.css';
import './chapterSceneBodyRecapReview.css';
import { Button, Checkbox, Input, InputNumber, Notification, Popconfirm, Space, TextArea, Typography } from '@douyinfe/semi-ui';
import { AiWorkflowSheet } from '../../shared/ui/workbench/AiWorkflowSheet';
import type { BookSpiritWritingInput } from '../../shared/book-spirit/bookSpiritBus';
import { StreamingPreview } from '../../shared/ui/workbench/StreamingPreview';
import { GenerationSources } from '../../shared/ui/workbench/GenerationSources';
import { AiInstructionInput } from '../../shared/ui/workbench/AiInstructionInput';
import { BookSpiritAvatar, SpiritPrimaryButton, SpiritSealTag } from '../../shared/ui/book-spirit';
import { previewSceneRecapContext, previewSceneVersionContext, startSceneRecapStream, startSceneVersionStream } from '../ai-drafts/api';
import { useAiDraftWorkflow } from '../ai-drafts/useAiDraftWorkflow';
import type { GeneratedDraft, SceneRecapScope, SceneVersionAiMode } from '../ai-drafts/types';
import type { Scene, SceneVersion } from './sceneTypes';
import type { Chapter } from './types';
import {
  buildSceneGenerationSources, countProseWords, hasMeaningfulHandoff, linesToStringList,
  normalizeSceneHandoffPayload, normalizeSceneSummaryPayload, normalizeSceneVersionPayload,
  sceneHandoffListFieldMeta, sceneRecapPreviewGroups, sceneRecapStorageKey, sceneSummaryListFieldMeta,
  sceneVersionPreviewGroups, sceneVersionStorageKey, serializeSceneHandoffPayload,
  serializeSceneSummaryPayload, serializeSceneVersionPayload, stringListToLines,
} from './sceneGenerationModel';

const { Text, Title, Paragraph } = Typography;
export type SceneBodyRecapDialogRequest = { mode: 'scene_version' } | { mode: 'scene_recap'; scope: SceneRecapScope };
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
type RecapKind = 'summary' | 'handoff';

export function ChapterSceneBodyRecapDialog(props: ChapterSceneBodyRecapDialogProps) {
  if (!props.visible) return null;
  return <ChapterSceneBodyRecapDialogBody key={`${props.request.mode}:${props.projectId}:${props.chapter.id}:${props.scene.id}`} {...props} />;
}

function ChapterSceneBodyRecapDialogBody({
  request, projectId, chapter, scene, hasCurrentPlan, currentVersion, pendingVersionDraft,
  pendingSummaryDraft, pendingHandoffDraft, onClose, onSwitchRequest, onDraftsChanged, onApplied, writingInput,
}: ChapterSceneBodyRecapDialogProps) {
  const isVersion = request.mode === 'scene_version';
  const hasCurrentVersion = Boolean(currentVersion?.content?.trim());
  const storageKey = (isVersion ? sceneVersionStorageKey : sceneRecapStorageKey)(projectId, scene.id);
  const [writeMode, setWriteMode] = useState<SceneVersionAiMode>(writingInput?.writeMode ?? (hasCurrentVersion ? 'polish' : 'draft'));
  const effectiveWriteMode = hasCurrentVersion ? writeMode : 'draft';
  const [scope, setScope] = useState<SceneRecapScope>(request.mode === 'scene_recap' ? request.scope : 'both');
  const [targetWordCount, setTargetWordCount] = useState<number>();
  const [instruction, setInstruction] = useState(writingInput?.instruction ?? '');
  const [comparing, setComparing] = useState(Boolean(writingInput?.originalText));
  const [freshMode, setFreshMode] = useState(Boolean(writingInput?.instruction));
  const [versionDraft, setVersionDraft] = useState(pendingVersionDraft);
  const [versionForm, setVersionForm] = useState(() => normalizeSceneVersionPayload(pendingVersionDraft?.payload));
  const [activateVersion, setActivateVersion] = useState(true);
  const [versionDirty, setVersionDirty] = useState(false);
  const [justApplied, setJustApplied] = useState<number>();
  const [recapDrafts, setRecapDrafts] = useState({ summary: pendingSummaryDraft, handoff: pendingHandoffDraft });
  const [summaryForm, setSummaryForm] = useState(() => normalizeSceneSummaryPayload(pendingSummaryDraft?.payload));
  const [handoffForm, setHandoffForm] = useState(() => normalizeSceneHandoffPayload(pendingHandoffDraft?.payload));
  const [summaryText, setSummaryText] = useState(() => Object.fromEntries(sceneSummaryListFieldMeta.map(({ key }) => [key, stringListToLines(summaryForm[key])])));
  const [handoffText, setHandoffText] = useState(() => Object.fromEntries(sceneHandoffListFieldMeta.map(({ key }) => [key, stringListToLines(handoffForm[key])])));
  const [recapDirty, setRecapDirty] = useState({ summary: false, handoff: false });
  const [recapView, setRecapView] = useState<RecapKind | 'overview'>(request.mode === 'scene_recap' && request.scope === 'handoff' ? 'handoff' : 'summary');
  const workflow = useAiDraftWorkflow({
    visible: true, projectId, scopeKey: storageKey, storageKey, previewEnabled: isVersion || hasCurrentVersion,
    editorKey: isVersion ? versionDraft?.id : `${recapDrafts.summary?.id}:${recapDrafts.handoff?.id}`,
    previewKey: JSON.stringify([effectiveWriteMode, targetWordCount, scope, currentVersion?.id]),
    loadPreview: () => isVersion ? previewSceneVersionContext(projectId, {
      chapterId: chapter.id, sceneId: scene.id, mode: effectiveWriteMode, targetWordCount,
    }) : previewSceneRecapContext(projectId, { chapterId: chapter.id, sceneId: scene.id, scope }),
    startStream: (params: { feedback?: string; sourceDraftId?: string; sourceDraftIds?: string[]; scope?: SceneRecapScope }, requestKey) => {
      const input = { chapterId: chapter.id, sceneId: scene.id, instruction: instruction.trim() || undefined, ...params, requestKey };
      return isVersion ? startSceneVersionStream(projectId, { ...input, mode: effectiveWriteMode, targetWordCount })
        : startSceneRecapStream(projectId, { ...input, scope: params.scope ?? scope });
    },
    acceptDraft: (draft) => draft.targetId === scene.id && (isVersion ? draft.targetType === 'scene_version' : ['scene_summary', 'scene_handoff'].includes(draft.targetType)),
    onGenerated: (drafts) => { drafts.forEach(loadDraft); setFreshMode(false); setJustApplied(undefined); },
    generatedTitle: isVersion ? '书灵已完成正文起草，请审阅后再写入本场正文' : '书灵已完成摘要与交接提炼，请审阅后再采纳为草稿',
    onDraftsChanged, onApplied,
  });
  const { stream, feedback, setFeedback, busyAction } = workflow;
  function loadDraft(draft: GeneratedDraft) {
    if (draft.targetType === 'scene_version') {
      setVersionDraft(draft); setVersionForm(normalizeSceneVersionPayload(draft.payload)); setVersionDirty(false);
      const mode = (draft.generationMetadata as { mode?: SceneVersionAiMode } | null)?.mode;
      if (!writingInput?.instruction && mode && ['draft', 'polish', 'rewrite'].includes(mode) && (mode === 'draft' || hasCurrentVersion)) setWriteMode(mode);
    } else {
      const kind = draft.targetType === 'scene_summary' ? 'summary' : 'handoff';
      setRecapDrafts((current) => ({ ...current, [kind]: draft }));
      setRecapDirty((current) => ({ ...current, [kind]: false }));
      if (kind === 'summary') {
        const form = normalizeSceneSummaryPayload(draft.payload);
        setSummaryForm(form); setSummaryText(Object.fromEntries(sceneSummaryListFieldMeta.map(({ key }) => [key, stringListToLines(form[key])])));
      } else {
        const form = normalizeSceneHandoffPayload(draft.payload);
        setHandoffForm(form); setHandoffText(Object.fromEntries(sceneHandoffListFieldMeta.map(({ key }) => [key, stringListToLines(form[key])])));
      }
    }
    setFeedback(draft.feedback ?? '');
  }
  useEffect(() => {
    const pairs = isVersion ? [[pendingVersionDraft, versionDraft, versionDirty] as const] : [
      [pendingSummaryDraft, recapDrafts.summary, recapDirty.summary] as const,
      [pendingHandoffDraft, recapDrafts.handoff, recapDirty.handoff] as const,
    ];
    pairs.forEach(([pending, active, dirty], index) => {
      if (pending && !dirty && (!active || (pending.id === active.id && pending.updatedAt !== active.updatedAt))) loadDraft(pending);
      if (!pending && !dirty) {
        if (isVersion) setVersionDraft(undefined);
        else setRecapDrafts((current) => ({ ...current, [index === 0 ? 'summary' : 'handoff']: undefined }));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingVersionDraft?.id, pendingVersionDraft?.updatedAt, pendingSummaryDraft?.id, pendingSummaryDraft?.updatedAt, pendingHandoffDraft?.id, pendingHandoffDraft?.updatedAt]);
  const sources = buildSceneGenerationSources(workflow.preview?.payload);
  const hasAnyPending = Boolean(recapDrafts.summary || recapDrafts.handoff);
  const hasBothRecaps = Boolean(recapDrafts.summary && recapDrafts.handoff);
  const activeRecapView = hasBothRecaps ? recapView : recapDrafts.summary ? 'summary' : 'handoff';
  const dirty = isVersion ? versionDirty : recapDirty.summary || recapDirty.handoff;
  const showStreamView = stream.active || Boolean(stream.progress) || Boolean(stream.error);
  const showReviewView = !showStreamView && !freshMode && justApplied === undefined && (isVersion ? Boolean(versionDraft) : hasAnyPending);
  const wordCount = countProseWords(versionForm.content);
  function buildSummary() {
    return { ...summaryForm, ...Object.fromEntries(sceneSummaryListFieldMeta.map(({ key }) => [key, linesToStringList(summaryText[key])])) };
  }
  function buildHandoff() {
    return { ...handoffForm, ...Object.fromEntries(sceneHandoffListFieldMeta.map(({ key }) => [key, linesToStringList(handoffText[key])])) };
  }
  async function saveEdits(kind?: RecapKind) {
    const draft = kind ? recapDrafts[kind] : versionDraft;
    if (!draft || !(kind ? recapDirty[kind] : versionDirty)) return draft;
    if (!kind && wordCount < 20) throw new Error('场景正文内容过短，请至少保留 20 字后再保存或应用');
    if (kind === 'summary' && !summaryForm.summary.trim()) throw new Error('场景摘要内容不能为空');
    if (kind === 'handoff' && !hasMeaningfulHandoff(buildHandoff())) throw new Error('场景交接至少需要填写一项具体内容');
    const payload = kind === 'summary' ? serializeSceneSummaryPayload(buildSummary()) : kind === 'handoff'
      ? serializeSceneHandoffPayload(buildHandoff()) : serializeSceneVersionPayload(versionForm);
    const saved = await workflow.saveDraft(draft, { payload, feedback: feedback.trim() || undefined });
    if (saved) loadDraft(saved);
    return saved;
  }
  const handleStartFresh = () => workflow.runAction('generate', async () => {
    if (!isVersion && !hasCurrentVersion) { Notification.warning({ title: '请先为本场保存并激活正文，再提炼摘要与交接' }); return; }
    setFreshMode(false); setJustApplied(undefined);
    await workflow.startGenerate({});
  }, '提交生成失败');
  const handleRegenerateWithFeedback = () => workflow.runAction('regenerate', async () => {
    if (!isVersion && !hasCurrentVersion) { Notification.warning({ title: '本场缺少当前激活正文，无法重新提炼' }); return; }
    if (!feedback.trim()) { Notification.warning({ title: '请先填写修改反馈' }); return; }
    const sources = isVersion ? [await saveEdits()] : [await saveEdits('summary'), await saveEdits('handoff')];
    const drafts = sources.filter((draft): draft is GeneratedDraft => Boolean(draft));
    if (!drafts.length) return;
    await workflow.startGenerate(isVersion ? { feedback: feedback.trim(), sourceDraftId: drafts[0].id } : {
      feedback: feedback.trim(), sourceDraftIds: drafts.map((draft) => draft.id),
      scope: drafts.length === 2 ? 'both' : drafts[0].targetType === 'scene_summary' ? 'summary' : 'handoff',
    }, drafts);
  }, isVersion ? '提交反馈重写失败' : '提交反馈重新提炼失败');
  const handleApplyVersion = () => workflow.runAction('apply', async () => {
    if (wordCount < 20) { Notification.warning({ title: '正文内容过短，请完善后再写入场景正文' }); return; }
    const draft = await saveEdits();
    if (!draft || !await workflow.applyDraft(draft, { activate: activateVersion })) return;
    setVersionDraft(undefined); setVersionDirty(false);
    Notification.success({ title: activateVersion ? '场景正文已写入并设为当前正文' : '场景正文已保存为新版本' });
    if (activateVersion) setJustApplied(wordCount);
    else onClose();
  }, '写入场景正文失败');
  function clearRecap(kind: RecapKind) {
    setRecapDrafts((current) => ({ ...current, [kind]: undefined }));
    setRecapDirty((current) => ({ ...current, [kind]: false }));
  }
  const handleApplyRecap = (kinds: RecapKind[]) => workflow.runAction(kinds.length === 2 ? 'apply-both' : `apply-${kinds[0]}`, async () => {
    const prepared: Array<{ kind: RecapKind; draft: GeneratedDraft }> = [];
    for (const kind of kinds) {
      if (kind === 'summary' && !summaryForm.summary.trim()) throw new Error('场景摘要内容不能为空');
      if (kind === 'handoff' && !hasMeaningfulHandoff(buildHandoff())) throw new Error('场景交接至少需要填写一项内容');
      const draft = await saveEdits(kind);
      if (!draft) return;
      prepared.push({ kind, draft });
    }
    for (const { kind, draft } of prepared) {
      if (!await workflow.applyDraft(draft)) return;
      clearRecap(kind);
    }
    Notification.success({ title: kinds.length === 2 ? '场景摘要与交接已全部采纳为草稿（draft），请按需手动确认正史'
      : kinds[0] === 'summary' ? '场景摘要已采纳为草稿（draft）' : '场景交接已采纳为草稿（draft）' });
    if (kinds.length === 2 || !recapDrafts[kinds[0] === 'summary' ? 'handoff' : 'summary']) onClose();
  }, kinds.length === 2 ? '批量采纳草案失败' : '采纳草案失败');
  const handleDiscard = (kind?: RecapKind) => workflow.runAction(kind ? `discard-${kind}` : 'discard', async () => {
    const draft = kind ? recapDrafts[kind] : versionDraft;
    if (!draft || !await workflow.discardDraft(draft)) return;
    if (kind) clearRecap(kind);
    else { setVersionDraft(undefined); setVersionDirty(false); }
  }, '丢弃草案失败', kind === 'summary' ? '摘要草案已丢弃' : kind === 'handoff' ? '交接草案已丢弃' : '正文草案已丢弃');
  const saveAction = (kind?: RecapKind) => workflow.runAction(kind ? `save-${kind}` : 'save', async () => { await saveEdits(kind); },
    '保存草案失败', kind === 'summary' ? '摘要草案修改已保存' : kind === 'handoff' ? '交接草案修改已保存' : '正文草案修改已保存');
  const title = `${isVersion ? '书灵执笔' : '书灵提炼'} · #${scene.orderIndex} ${scene.title || '未命名场景'}`;
  return <AiWorkflowSheet title={title} visible projectId={projectId} contextLabel={isVersion ? '场景正文 · 灵光待审' : '摘要与交接 · 灵光待审'}
    streaming={stream.active} closeDisabled={Boolean(busyAction)} dirty={dirty} comparing={comparing} onCompareChange={setComparing} onCancel={onClose}
    previewLoading={workflow.previewLoading} previewError={workflow.previewError} onRetryPreview={workflow.reloadPreview}
    compareSlot={writingInput?.originalText || currentVersion ? <div><h3>原文对照 · 当前稿纸</h3><Paragraph style={{ whiteSpace: 'pre-wrap' }}>{writingInput?.originalText ?? currentVersion?.content}</Paragraph></div> : undefined}
    ribbonSlot={<div className="spirit-scene-ai-ribbon paper-toolbar--ribbon"><AiInstructionInput label={showReviewView ? isVersion ? '重写批注' : '重拟批注' : isVersion ? '文风、节奏或细节要求（可选）' : '提炼侧重点（可选）'}
      rows={1} value={showReviewView ? feedback : instruction} onChange={showReviewView ? setFeedback : setInstruction} disabled={stream.active || Boolean(busyAction)} placeholder={isVersion ? '交代本场文气与细节…' : undefined} />
      <GenerationSources sources={sources} title="金线参考" />
      <Button className="spirit-ai-button" size="small" disabled={Boolean(busyAction) || (!isVersion && !hasCurrentVersion) || (showReviewView && !feedback.trim())}
        onClick={() => { if (stream.active) void stream.stop(); else if (showReviewView) void handleRegenerateWithFeedback(); else void handleStartFresh(); }}>
        {stream.active ? '停止生成' : showReviewView ? isVersion ? '按批注重写' : '按批注重拟' : isVersion
          ? effectiveWriteMode === 'draft' ? '开始起草场景正文' : effectiveWriteMode === 'polish' ? '开始润色当前正文' : '开始重写场景正文'
          : scope === 'both' ? '开始提炼摘要与交接' : scope === 'summary' ? '开始提炼场景摘要' : '开始提炼场景交接'}
      </Button>
    </div>}
    reviewActions={showReviewView && isVersion ? {
      className: 'spirit-scene-ai-footer paper-toolbar--review paper-toolbar--center paper-meta-row', discardTitle: '确认丢弃这份正文草案？',
      discardContent: '丢弃后不会写入正文版本，也不会物理删除草稿记录。',
      onDiscard: () => handleDiscard(), onSave: () => saveAction(), busyAction, dirty,
      apply: <SpiritPrimaryButton onClick={handleApplyVersion} loading={busyAction === 'apply'}
        disabled={Boolean(busyAction) || wordCount < 20}>{activateVersion ? '写入并设为当前正文' : '写入为新版本'}</SpiritPrimaryButton>,
    } : undefined}
    footerActions={showReviewView && !isVersion ? (requestClose) => <div className="spirit-scene-ai-footer paper-toolbar--review paper-toolbar--center paper-meta-row paper-list--sections paper-header">
      <Text type="tertiary" size="small">所有采纳记录均以「草稿」写入，需人工确认才会进入正史。</Text>
      <Space wrap><Button onClick={requestClose} disabled={Boolean(busyAction)}>稍后处理</Button>
          <SpiritPrimaryButton onClick={() => handleApplyRecap(recapDrafts.summary && recapDrafts.handoff ? ['summary', 'handoff'] : [recapDrafts.summary ? 'summary' : 'handoff'])}
            loading={busyAction?.startsWith('apply')} disabled={Boolean(busyAction)}>
            {recapDrafts.summary && recapDrafts.handoff ? '全部采纳为草稿（摘要 + 交接）' : recapDrafts.summary ? '采纳摘要为草稿' : '采纳交接为草稿'}
          </SpiritPrimaryButton>
      </Space>
    </div> : undefined}>
    <div className="spirit-scene-ai-shell paper-form-grid--ai-body paper-list paper-list--sections">
      <div className="spirit-scene-ai-banner paper-card--ai-banner paper-list--sections paper-toolbar--center"><BookSpiritAvatar size="sm" mood={stream.active ? 'writing' : showReviewView ? 'draft' : 'idle'} /><div>
        <Space wrap spacing={6}><SpiritSealTag tone="lilac">{isVersion ? '场景正文起草·润色' : '完稿提炼摘要与交接'}</SpiritSealTag>
          {showReviewView && <SpiritSealTag tone="gold">{isVersion ? '待审阅正文草案' : '待审阅提炼草案'}</SpiritSealTag>}{dirty && <SpiritSealTag tone="cinnabar">有未保存修改</SpiritSealTag>}
        </Space><Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>{isVersion ? hasCurrentPlan
          ? '书灵会依据当前场景计划、前场摘要与交接约束来执笔；生成内容先进入待审草案，确认后才写入正式正文版本。'
          : '本场尚未确认当前场景计划；书灵仍可按场景目标与前文上下文起草，建议补全计划后再精修。'
          : '书灵仅依据本场当前激活正文与前后场景计划提炼客观摘要与下场交接；采纳后为草稿状态，绝不自动确认正史或写入长期记忆册。'}</Text></div>
        {showReviewView && (isVersion || hasCurrentVersion) && <Button size="small" theme="borderless" onClick={() => setFreshMode(true)}>{isVersion ? '重新设定要求' : '重新发起提炼'}</Button>}
      </div>
      {justApplied !== undefined ? <section className="spirit-scene-ai-next-step paper-card--next-step paper-list--sections paper-toolbar--center"><BookSpiritAvatar size="sm" mood="idle" /><div><Title heading={6}>正文已写入并设为当前（约 {justApplied} 字）</Title>
        <Text type="tertiary" size="small">趁着本场正文刚刚定稿，可以让书灵基于这份最新正文提炼「场景摘要」与「下一场交接」草稿（默认写入为 draft，等你审阅后再手动确认正史）。</Text>
        <Space wrap><SpiritPrimaryButton onClick={() => onSwitchRequest({ mode: 'scene_recap', scope: 'both' })}>继续：提炼摘要与交接草案</SpiritPrimaryButton><Button onClick={onClose}>先回到写作流</Button></Space>
      </div></section> : showStreamView ? <StreamingPreview title={isVersion ? '场景正文起草' : '提炼场景摘要与交接'}
        status={stream.progress?.status ?? (stream.error ? 'failed' : 'pending')} hasText={Boolean(stream.progress?.text)} taskId={stream.progress?.taskId}
        startedAt={stream.progress?.startedAt} connecting={stream.connecting} error={stream.error} onStop={stream.stop} stopping={stream.stopping} onReturn={stream.dismiss}
        returnLabel={isVersion ? versionDraft ? '返回待审正文草案' : '返回重新设定' : hasAnyPending ? '返回待审草案' : '返回重新设定'}
        groups={(isVersion ? sceneVersionPreviewGroups : sceneRecapPreviewGroups)(stream.progress?.text ?? '')} sources={sources}
        sourceDescription={isVersion ? '系统仅自动带入已确认的正史摘要、交接、当前计划与人物/地点档案。' : '提炼仅依据本场已激活正文、本场计划与下一场衔接目标，不杜撰正文未写出的剧情。'} />
        : showReviewView ? <div className="spirit-scene-ai-review spirit-scene-body-recap-review paper-list paper-list--sections">
          {isVersion ? <>
            <div className="spirit-scene-ai-review-head paper-toolbar--center paper-meta-row paper-list--sections paper-header"><Space wrap><Title heading={6}>审阅场景正文草案</Title><SpiritSealTag tone="jade">约 {wordCount} 字</SpiritSealTag></Space>
              <Checkbox checked={activateVersion} onChange={(event) => setActivateVersion(Boolean(event.target.checked))}>应用后设为当前正文</Checkbox></div>
            <label className="spirit-scene-ai-field paper-form-row--ai-field paper-list paper-list--fields"><span>版本说明</span>
              <Input value={versionForm.changeSummary ?? ''} placeholder="例如：按场景计划起草初稿 / 强化码头压迫感"
                onChange={(value) => { setVersionForm({ ...versionForm, changeSummary: value }); setVersionDirty(true); }} />
            </label>
            <label className="spirit-scene-ai-field paper-form-row--ai-field paper-list paper-list--fields"><span>场景正文（可直接修改后再写入）</span>
              <SceneRecapReviewTextArea prose minRows={14} label="场景正文（可直接修改后再写入）" value={versionForm.content}
                onChange={(content) => { setVersionForm({ ...versionForm, content }); setVersionDirty(true); }}
                placeholder="在此审阅或细修场景正文..." />
            </label>
          </> : <>
            <div className="spirit-scene-ai-canon-note paper-list--records paper-card--inset paper-toolbar--center" role="note"><SpiritSealTag tone="gold">正史边界保护</SpiritSealTag><Text size="small">采纳后会写入「草稿（draft）」状态的摘要/交接记录，不会自动确认正史，也不会写入长期记忆册。审阅无误后，请回到场景面板手动点击「确认」。</Text></div>
            {hasBothRecaps && <nav className="spirit-scene-recap-index" aria-label="摘要与交接索引">
              {(['summary', 'handoff', 'overview'] as const).map((view) => <Button key={view} size="small"
                aria-pressed={activeRecapView === view} disabled={Boolean(busyAction)} onClick={() => setRecapView(view)}>
                {view === 'summary' ? '场景摘要' : view === 'handoff' ? '下一场交接' : '双栏总览'}
              </Button>)}
            </nav>}
            {activeRecapView === 'overview' ? <section className="spirit-scene-recap-overview" aria-label="摘要与交接双栏总览">
              {(['summary', 'handoff'] as const).map((kind) => <article key={kind}>
                <div className="spirit-scene-recap-overview__head"><Title heading={6}>{kind === 'summary' ? '场景摘要草案' : '场景交接草案'}</Title>
                  {recapDirty[kind] && <SpiritSealTag tone="cinnabar">未保存</SpiritSealTag>}
                  <Button size="small" onClick={() => setRecapView(kind)} disabled={Boolean(busyAction)}>
                    {kind === 'summary' ? '细修场景摘要' : '细修下一场交接'}</Button>
                </div>
                {kind === 'summary' && <div className="spirit-scene-recap-overview__field"><Text strong>核心摘要</Text><p>{summaryForm.summary || '待补充'}</p></div>}
                {(kind === 'summary' ? sceneSummaryListFieldMeta : sceneHandoffListFieldMeta).map(({ key, label }) => {
                  const value = (kind === 'summary' ? summaryText : handoffText)[key];
                  return value.trim() ? <div key={key} className="spirit-scene-recap-overview__field"><Text strong>{label}</Text><p>{value}</p></div> : null;
                })}
              </article>)}
            </section> : (['summary', 'handoff'] as const).map((kind) => recapDrafts[kind] && activeRecapView === kind && <article key={kind} className="spirit-scene-ai-card is-selected paper-card paper-card--surface paper-card--flat paper-list paper-list--records paper-card--inset">
              <div className="spirit-scene-ai-card__head paper-header paper-list--records paper-toolbar--center"><Space wrap><Title heading={6}>{kind === 'summary' ? '场景摘要草案' : '场景交接草案'}</Title><SpiritSealTag tone="gold">采纳后为草稿</SpiritSealTag>{recapDirty[kind] && <SpiritSealTag tone="cinnabar">未保存</SpiritSealTag>}</Space>
                <Space wrap><Button size="small" onClick={() => saveAction(kind)} loading={busyAction === `save-${kind}`} disabled={Boolean(busyAction) || !recapDirty[kind]}>保存修改</Button>
                  <Button size="small" theme="light" type="primary" onClick={() => handleApplyRecap([kind])} loading={busyAction === `apply-${kind}`} disabled={Boolean(busyAction)}>{kind === 'summary' ? '仅采纳摘要' : '仅采纳交接'}</Button>
                  <Popconfirm title={kind === 'summary' ? '确认丢弃这份摘要草案？' : '确认丢弃这份交接草案？'} content={kind === 'summary' ? '丢弃后不会写入摘要记录。' : '丢弃后不会写入交接记录。'} onConfirm={() => handleDiscard(kind)}>
                    <Button size="small" type="danger" theme="borderless" loading={busyAction === `discard-${kind}`} disabled={Boolean(busyAction)}>丢弃</Button>
                  </Popconfirm></Space>
              </div><div className="spirit-scene-ai-grid paper-form-grid--ai-fields paper-list">
                {kind === 'summary' && <label className="spirit-scene-ai-field is-full paper-form-row--ai-field paper-list paper-list--fields"><span>核心摘要 *</span>
                  <SceneRecapReviewTextArea minRows={3} label="核心摘要 *" value={summaryForm.summary}
                    onChange={(value) => { setSummaryForm({ ...summaryForm, summary: value }); setRecapDirty({ ...recapDirty, summary: true }); }} />
                </label>}
                {(kind === 'summary' ? sceneSummaryListFieldMeta : sceneHandoffListFieldMeta).map(({ key, label, placeholder }) => <label key={key} className={`spirit-scene-ai-field ${key === 'nextSceneMust' ? 'is-full' : ''} paper-form-row--ai-field paper-list paper-list--fields`}><span>{label}（每行一条）</span>
                  <SceneRecapReviewTextArea minRows={2} label={`${label}（每行一条）`} placeholder={placeholder} value={(kind === 'summary' ? summaryText : handoffText)[key]}
                    onChange={(value) => { if (kind === 'summary') setSummaryText({ ...summaryText, [key]: value }); else setHandoffText({ ...handoffText, [key]: value }); setRecapDirty({ ...recapDirty, [kind]: true }); }} />
                </label>)}
              </div>
            </article>)}
          </>}
        </div> : !isVersion && !hasCurrentVersion ? <section className="spirit-scene-ai-next-step paper-card--next-step paper-list--sections paper-toolbar--center"><BookSpiritAvatar size="sm" mood="idle" /><div><Title heading={6}>本场还没有已激活的正文</Title>
          <Text type="tertiary" size="small">提炼场景摘要与交接需要以「当前激活正文」为依据。请先写完并设为当前正文，或直接让书灵按场景计划起草正文。</Text>
          <Space wrap><SpiritPrimaryButton onClick={() => onSwitchRequest({ mode: 'scene_version' })}>先去 AI 起草场景正文</SpiritPrimaryButton><Button onClick={onClose}>返回场景面板</Button></Space>
        </div></section> : <div className="spirit-scene-ai-compose paper-list paper-list--sections"><div className="spirit-scene-ai-mode-section paper-list paper-list--compact"><Text strong>{isVersion ? '执笔方式' : '提炼范围'}</Text>
          <div className="spirit-scene-ai-mode-grid paper-list--ai-modes paper-list" role="radiogroup" aria-label={isVersion ? '正文生成模式' : '提炼范围'}>
            {isVersion ? versionModeOptions.map((option) => <button key={option.value} type="button" role="radio" aria-checked={effectiveWriteMode === option.value} disabled={option.needsCurrent && !hasCurrentVersion} onClick={() => setWriteMode(option.value)} className={`spirit-scene-ai-mode-card ${effectiveWriteMode === option.value ? 'is-active' : ''} paper-list-item--ai-mode paper-card paper-card--surface paper-card--flat paper-list paper-list-item paper-list--fields`}>
              <span className="spirit-scene-ai-mode-card__title">{option.label}</span><span className="spirit-scene-ai-mode-card__hint paper-list-item__hint paper-meta-row--label">{option.needsCurrent && !hasCurrentVersion ? '需要先有一份激活的当前正文' : option.hint}</span></button>)
              : recapScopeOptions.map((option) => <button key={option.value} type="button" role="radio" aria-checked={scope === option.value} onClick={() => setScope(option.value)} className={`spirit-scene-ai-mode-card ${scope === option.value ? 'is-active' : ''} paper-list-item--ai-mode paper-card paper-card--surface paper-card--flat paper-list paper-list-item paper-list--fields`}>
                <span className="spirit-scene-ai-mode-card__title">{option.label}</span><span className="spirit-scene-ai-mode-card__hint paper-list-item__hint paper-meta-row--label">{option.hint}</span></button>)}
          </div></div>
          {isVersion && <div className="spirit-scene-ai-count-row paper-form-row--count paper-toolbar--center paper-meta-row paper-list--sections paper-header"><label htmlFor="scene-version-word-count">
            <Text strong>目标字数（可选）</Text>
            <Text type="tertiary" size="small" style={{ display: 'block' }}>留空则按本项目单章均字与场景数自动估算；支持 300–6000 字。</Text></label>
            <InputNumber id="scene-version-word-count" min={300} max={6000} step={200} placeholder="自动估算" value={targetWordCount}
              onChange={(value) => setTargetWordCount(typeof value === 'number' ? value : undefined)} style={{ width: 132 }} />
          </div>}
          <div className="spirit-scene-ai-compose-actions paper-toolbar--center paper-meta-row paper-list--sections paper-header">
            {(isVersion ? versionDraft : hasAnyPending) ? <Button theme="borderless" onClick={() => setFreshMode(false)}>
              {isVersion ? '返回已有待审正文草案' : '返回已有待审提炼草案'}</Button> : <span />}
            <Text type="tertiary">{isVersion ? '在上方递笺，结果先存为待审灵稿。' : '在上方递笺，摘要与交接先存为待审灵稿。'}</Text>
          </div>
        </div>}
    </div>
  </AiWorkflowSheet>;
}

function SceneRecapReviewTextArea({ value, onChange, minRows, label, placeholder, prose = false }: {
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
      // Read the mounted editor itself: Semi's first autosize can run before
      // the sheet has a width. Keep values, selections and dirty state intact.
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
  return prose ? <textarea ref={ref} aria-label={label} rows={minRows}
    className="spirit-scene-ai-prose-textarea paper-form-row--prose paper-card paper-card--flat paper-section-title"
    value={value} onChange={(event) => onChange(event.currentTarget.value)} placeholder={placeholder} />
    : <TextArea ref={ref} aria-label={label} rows={minRows} autosize={{ minRows }} value={value} onChange={onChange} placeholder={placeholder} />;
}
