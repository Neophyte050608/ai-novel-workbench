import { useCallback, useEffect, useRef, useState } from 'react';
import { Notification } from '@douyinfe/semi-ui';
import { applyAiDraft, discardAiDraft, updateAiDraft } from './api';
import { useGenerationStream } from './useGenerationStream';
import type { ApplyAiDraftInput, GeneratedDraft, UpdateAiDraftInput } from './types';

export interface UseAiDraftWorkflowOptions<TPreview, TStartParams> {
  visible: boolean;
  projectId: string;
  scopeKey: string;
  storageKey: string;
  previewKey?: string;
  previewEnabled?: boolean;
  editorKey?: string;
  loadPreview: () => Promise<TPreview>;
  startStream: (params: TStartParams, requestKey: string) => Promise<{ taskId: string }>;
  acceptDraft: (draft: GeneratedDraft) => boolean;
  onGenerated: (drafts: GeneratedDraft[]) => void;
  generatedTitle: string;
  onDraftsChanged: () => Promise<void>;
  onApplied: (draft: GeneratedDraft, appliedDraft: GeneratedDraft) => Promise<void>;
}

export function useAiDraftWorkflow<TPreview, TStartParams>(opts: UseAiDraftWorkflowOptions<TPreview, TStartParams>) {
  const latest = useRef(opts);
  latest.current = opts;
  const identity = `${opts.projectId}:${opts.scopeKey}:${opts.storageKey}:${opts.visible}`;
  const owner = useRef({ identity, mounted: true });
  if (owner.current.identity !== identity) owner.current = { identity, mounted: true };
  const [preview, setPreview] = useState<TPreview>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const previewRequest = useRef(0);
  const [feedback, setFeedback] = useState('');
  const [busyAction, setBusyAction] = useState<string>();
  const lock = useRef<object>();
  const completed = useRef(false);
  const taskOwners = useRef(new Map<string, typeof owner.current>());
  const current = (token: typeof owner.current) => token === owner.current && token.mounted && latest.current.visible;

  useEffect(() => {
    const token = owner.current;
    token.mounted = true;
    setFeedback('');
    setBusyAction(undefined);
    lock.current = undefined;
    return () => { token.mounted = false; };
  }, [identity]);

  const reloadPreview = useCallback(async () => {
    const token = owner.current;
    const request = ++previewRequest.current;
    setPreview(undefined);
    setPreviewError('');
    if (!latest.current.visible || latest.current.previewEnabled === false) {
      setPreviewLoading(false);
      return;
    }
    setPreviewLoading(true);
    try {
      const result = await latest.current.loadPreview();
      if (current(token) && request === previewRequest.current) setPreview(result);
    } catch (error) {
      if (current(token) && request === previewRequest.current) setPreviewError(message(error));
    } finally {
      if (current(token) && request === previewRequest.current) setPreviewLoading(false);
    }
  }, []);
  const invalidatePreview = useCallback(() => { previewRequest.current++; }, []);
  useEffect(() => {
    void reloadPreview();
    return invalidatePreview;
  }, [identity, opts.previewKey, opts.previewEnabled, reloadPreview, invalidatePreview]);
  useEffect(() => {
    try {
      const restored = localStorage.getItem(opts.storageKey);
      if (restored && !taskOwners.current.has(restored)) taskOwners.current.set(restored, owner.current);
    } catch { /* The stream hook also supports browsers without storage access. */ }
  }, [identity, opts.storageKey]);

  const stream = useGenerationStream({
    storageKey: opts.storageKey,
    projectId: opts.projectId,
    onComplete: async (progress) => {
      const token = owner.current;
      if (taskOwners.current.get(progress.taskId) !== token) return;
      const options = latest.current;
      const drafts = (progress.drafts ?? []).filter((draft) => draft.projectId === options.projectId && options.acceptDraft(draft));
      await options.onDraftsChanged();
      if (!current(token)) return;
      options.onGenerated(drafts);
      completed.current = true;
      Notification.success({ title: options.generatedTitle });
    },
  });
  useEffect(() => {
    if (completed.current && !stream.active) {
      completed.current = false;
      stream.dismiss();
    }
  }, [stream]);

  function validDraft(draft: GeneratedDraft) {
    if (draft.projectId !== latest.current.projectId || !latest.current.acceptDraft(draft) || draft.status !== 'pending') {
      throw new Error('草案来源与当前工作区不匹配，请重新选择待审草案');
    }
    if (latest.current.editorKey !== undefined && !latest.current.editorKey.split(':').includes(draft.id)) {
      throw new Error('待审草案已切换，请使用当前草案');
    }
  }
  function editorReplaced(previous: string | undefined) {
    return latest.current.editorKey?.split(':').some((id) => id !== 'undefined' && !previous?.split(':').includes(id));
  }
  async function saveDraft(draft: GeneratedDraft, patch: UpdateAiDraftInput) {
    validDraft(draft);
    const token = owner.current;
    const options = latest.current;
    const editorKey = options.editorKey;
    const updated = await updateAiDraft(options.projectId, draft.id, patch);
    if (!current(token) || editorKey !== latest.current.editorKey) return;
    await options.onDraftsChanged();
    if (!current(token) || editorKey !== latest.current.editorKey) return;
    validDraft(updated);
    if (updated.id !== draft.id) throw new Error('保存结果与待审草案不匹配');
    return updated;
  }
  async function discardDraft(draft: GeneratedDraft) {
    validDraft(draft);
    const token = owner.current;
    const options = latest.current;
    const editorKey = options.editorKey;
    const discarded = await discardAiDraft(options.projectId, draft.id);
    if (!current(token) || editorKey !== latest.current.editorKey) return;
    await options.onDraftsChanged();
    if (!current(token) || editorReplaced(editorKey)) return;
    setFeedback('');
    return discarded;
  }
  async function applyDraft(draft: GeneratedDraft, input: ApplyAiDraftInput = {}) {
    validDraft(draft);
    const token = owner.current;
    const options = latest.current;
    const editorKey = options.editorKey;
    const applied = await applyAiDraft(options.projectId, draft.id, input);
    if (!current(token) || editorKey !== latest.current.editorKey) return;
    await options.onApplied(draft, applied);
    if (!current(token) || editorReplaced(editorKey)) return;
    setFeedback('');
    return applied;
  }
  async function runAction(action: string, operation: () => Promise<void>, errorTitle: string, successTitle?: string) {
    if (lock.current || stream.active || !latest.current.visible) return;
    const token = owner.current;
    const actionToken = {};
    lock.current = actionToken;
    setBusyAction(action);
    try {
      await operation();
      if (current(token) && successTitle) Notification.success({ title: successTitle });
    } catch (error) {
      if (current(token)) Notification.error({ title: errorTitle, content: message(error) });
    } finally {
      if (lock.current === actionToken) {
        lock.current = undefined;
        if (current(token)) setBusyAction(undefined);
      }
    }
  }
  async function startGenerate(params: TStartParams, sources: GeneratedDraft[] = []) {
    sources.forEach(validDraft);
    const token = owner.current;
    const options = latest.current;
    await stream.start(async (requestKey) => {
      if (!current(token)) throw new Error('生成工作区已切换');
      sources.forEach(validDraft);
      const result = await options.startStream(params, requestKey);
      taskOwners.current.set(result.taskId, token);
      return result;
    });
  }
  return {
    preview, previewLoading, previewError, reloadPreview, stream, generating: stream.active,
    startGenerate, cancelGenerate: stream.stop, feedback, setFeedback, busyAction,
    runAction, saveDraft, discardDraft, applyDraft,
  };
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
