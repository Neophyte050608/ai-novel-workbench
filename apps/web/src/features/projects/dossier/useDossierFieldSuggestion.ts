import { useLayoutEffect, useRef, useState } from 'react';
import { useUnsavedChangesGuard } from '../../../shared/hooks/useUnsavedChangesGuard';
import type { GeneratedDraft } from '../../ai-drafts/types';
import type { Project } from '../types';
import { buildProjectProfileDraftEditorState, buildProjectProfileSelectedPayload, type ProjectProfileDraftFieldKey } from '../projectProfileDraftReview';
import { readProfileReviewMetadata } from '../profile-ai/profileAiModel';
import type { ProjectProfileDraftApi } from './useProjectProfileDrafts';

export function useDossierFieldSuggestion({ project, draftApi, onApplied }: { project: Project; draftApi: ProjectProfileDraftApi; onApplied: () => Promise<void> }) {
  const [key, setKey] = useState<ProjectProfileDraftFieldKey>();
  const [draft, setDraft] = useState<GeneratedDraft>();
  const [text, setText] = useState('');
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState<'generate' | 'apply' | 'discard'>();
  const [error, setError] = useState<string>();
  const [appliedKey, setAppliedKey] = useState<string>();
  const guard = useUnsavedChangesGuard();
  const { resetDirty } = guard;
  const owner = useRef<{ busy: boolean }>();
  const currentProject = useRef(project);
  currentProject.current = project;
  const baseline = useRef<unknown>();
  useLayoutEffect(() => {
    owner.current = { busy: false };
    setKey(undefined); setDraft(undefined); setText(''); setInstruction(''); setBusy(undefined); setError(undefined); setAppliedKey(undefined);
    resetDirty('field-suggestion');
    return () => { owner.current = undefined; };
  }, [project.id, resetDirty]);

  function selectedPayload() {
    if (!key || !draft) return {};
    const raw = draft.payload as Record<string, unknown>;
    const state = buildProjectProfileDraftEditorState(project, { [key]: text }, raw[key] === null && !text.trim() ? [key] : []);
    return buildProjectProfileSelectedPayload(state);
  }
  async function run(action: NonNullable<typeof busy>, work: (isCurrent: () => boolean) => Promise<void>) {
    const session = owner.current;
    if (!session || session.busy) return;
    session.busy = true; setBusy(action); setError(undefined);
    const isCurrent = () => owner.current === session;
    try { await work(isCurrent); }
    catch (cause) { if (isCurrent()) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { if (isCurrent()) { session.busy = false; setBusy(undefined); } }
  }
  async function generate(nextKey: ProjectProfileDraftFieldKey) {
    if (owner.current?.busy || (key && key !== nextKey)) return;
    if (!guard.confirmDiscard('field-suggestion')) return;
    const original = currentProject.current[nextKey as keyof Project];
    setKey(nextKey);
    await run('generate', async (isCurrent) => {
      const previous = readProfileReviewMetadata(draft);
      const request = instruction.trim() || `请${original ? '润色' : '补写'}这一项，使其与小说卷宗一致，保留现有故事方向，只修改所选字段。`;
      const result = await draftApi.createProjectProfileDraft(project.id, {
        intent: 'revise', fieldKeys: [nextKey],
        instruction: previous.question ? `原始要求：${previous.instruction}\n待澄清问题：${previous.question}\n作者回复：${request}` : request,
        ...(draft && !previous.question ? { candidate: selectedPayload() } : {}),
      });
      if (!isCurrent()) return;
      const payload = result.payload as Record<string, unknown>;
      const metadata = result.generationMetadata as { currentValues?: Record<string, unknown> } | undefined;
      baseline.current = metadata?.currentValues && nextKey in metadata.currentValues ? metadata.currentValues[nextKey] : original;
      setDraft(result);
      setText(payload?.[nextKey] == null ? '' : String(payload[nextKey]));
      resetDirty('field-suggestion');
    });
  }
  function edit(value: string) { if (!owner.current?.busy) { setText(value); guard.markDirty('field-suggestion'); } }
  function updateInstruction(value: string) { if (!owner.current?.busy) { setInstruction(value); guard.markDirty('field-suggestion'); } }
  function clear() { setKey(undefined); setDraft(undefined); setText(''); setInstruction(''); resetDirty('field-suggestion'); }
  function close() { if (!owner.current?.busy) guard.guard('field-suggestion', clear); }
  async function apply() {
    const payload = selectedPayload();
    if (!key || !draft || !(key in payload)) return;
    const submittedKey = key;
    await run('apply', async (isCurrent) => {
      const normalize = (value: unknown) => value === '' || value === undefined ? null : value;
      const unchanged = () => normalize(currentProject.current[submittedKey as keyof Project]) === normalize(baseline.current);
      if (!unchanged()) throw new Error('原文已变化，请核对后重新生成建议。');
      await draftApi.updateAiDraft(project.id, draft.id, { payload });
      if (!isCurrent()) return;
      if (!unchanged()) throw new Error('原文已变化，请核对后重新生成建议。');
      await draftApi.applyAiDraft(project.id, draft.id, { activate: true });
      if (!isCurrent()) return;
      // Adoption is committed: lock further apply attempts even if refreshing fails.
      setDraft(undefined); resetDirty('field-suggestion'); setAppliedKey(submittedKey);
      try { await onApplied(); }
      catch { if (isCurrent()) setError('建议已采用，但资料刷新失败，请重新打开卷宗查看。'); return; }
      if (isCurrent()) clear();
    });
  }
  async function discard() {
    if (!draft || !draftApi.discardAiDraft) { close(); return; }
    await run('discard', async (isCurrent) => { await draftApi.discardAiDraft!(project.id, draft.id); if (isCurrent()) clear(); });
  }
  const metadata = readProfileReviewMetadata(draft);
  return { key, draft, text, instruction, busy, error, appliedKey, question: metadata.question, note: metadata.note,
    canApply: Boolean(key && key in selectedPayload()), generate, edit, updateInstruction, apply, discard, close };
}
