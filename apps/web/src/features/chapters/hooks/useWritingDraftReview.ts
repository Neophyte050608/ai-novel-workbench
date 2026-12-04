import { useCallback, useEffect, useRef, useState } from 'react';
import { Notification } from '@douyinfe/semi-ui';
import { applyAiDraft, discardAiDraft, listAiDrafts, regenerateAiDraft, updateAiDraft } from '../../ai-drafts/api';
import type { GeneratedDraft } from '../../ai-drafts/types';
import { parseJsonObject } from '../writingModels';
import type { EditingAiDraftState, DraftActionBusy } from '../writingModels';
import type { useUnsavedChangesGuard } from '../../../shared/hooks/useUnsavedChangesGuard';

export function useWritingDraftReview(projectId: string, unsavedGuard: ReturnType<typeof useUnsavedChangesGuard>, onApplied: (draft: GeneratedDraft) => Promise<void>) {
  const requestRef = useRef(0);
  const [aiDrafts, setAiDrafts] = useState<GeneratedDraft[]>([]);
  const [aiDraftsLoading, setAiDraftsLoading] = useState(false);
  const [draftSheetOpen, setDraftSheetOpen] = useState(false);
  const [editingAiDraft, setEditingAiDraft] = useState<EditingAiDraftState>();
  const [draftActionBusy, setDraftActionBusy] = useState<DraftActionBusy>();
  const [applyDraftActivate, setApplyDraftActivate] = useState(true);
  const refreshAiDrafts = useCallback(async () => {
    const request = ++requestRef.current;
    setAiDraftsLoading(true);
    try {
      const drafts = await listAiDrafts(projectId, { status: 'pending' });
      if (request === requestRef.current) setAiDrafts(drafts);
    } catch (error) {
      if (request !== requestRef.current) return;
      Notification.error({ title: 'AI 草稿加载失败', content: String((error as Error).message ?? error) });
    } finally {
      if (request === requestRef.current) setAiDraftsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    const requestCounter = requestRef;
    void refreshAiDrafts();
    return () => { requestCounter.current++; };
  }, [refreshAiDrafts]);

  async function handleApplyAiDraft(draft: GeneratedDraft, activate: boolean) {
    setDraftActionBusy({ draftId: draft.id, action: 'apply' });
    try {
      await applyAiDraft(projectId, draft.id, { activate });
      Notification.success({ title: activate ? 'AI 草稿已应用并设为当前' : 'AI 草稿已应用' });
      await Promise.all([refreshAiDrafts(), onApplied(draft)]);
    } catch (error) {
      Notification.error({ title: 'AI 草稿应用失败', content: String((error as Error).message ?? error) });
    } finally {
      setDraftActionBusy(undefined);
    }
  }

  async function handleDiscardAiDraft(draft: GeneratedDraft) {
    setDraftActionBusy({ draftId: draft.id, action: 'discard' });
    try {
      await discardAiDraft(projectId, draft.id);
      Notification.success({ title: 'AI 草稿已丢弃' });
      await refreshAiDrafts();
    } catch (error) {
      Notification.error({ title: 'AI 草稿丢弃失败', content: String((error as Error).message ?? error) });
    } finally {
      setDraftActionBusy(undefined);
    }
  }

  async function saveAiDraftEdit() {
    if (!editingAiDraft) return;
    const submitted = editingAiDraft;
    setDraftActionBusy({ draftId: editingAiDraft.draft.id, action: 'edit' });
    try {
      await updateAiDraft(projectId, editingAiDraft.draft.id, {
        payload: parseJsonObject(editingAiDraft.payloadText),
        textPreview: editingAiDraft.textPreview,
        feedback: editingAiDraft.feedback,
      });
      Notification.success({ title: 'AI 草稿已更新' });
      setEditingAiDraft((current) => {
        if (current !== submitted) return current;
        unsavedGuard.resetDirty('ai-draft');
        return undefined;
      });
      await refreshAiDrafts();
    } catch (error) {
      Notification.error({ title: 'AI 草稿编辑失败', content: String((error as Error).message ?? error) });
    } finally {
      setDraftActionBusy(undefined);
    }
  }

  async function handleRegenerateAiDraft(draft: GeneratedDraft) {
    const feedback = window.prompt('写下修改意见。此操作仅创建附带反馈的待审草稿，不会调用 AI 重新生成正文。', draft.feedback ?? '');
    if (feedback === null) return;
    if (!feedback.trim()) {
      Notification.warning({ title: '请先填写反馈' });
      return;
    }
    setDraftActionBusy({ draftId: draft.id, action: 'regenerate' });
    try {
      await regenerateAiDraft(projectId, draft.id, { feedback });
      Notification.success({ title: '已创建附带反馈的待审草稿（未调用 AI）' });
      await refreshAiDrafts();
    } catch (error) {
      Notification.error({ title: '反馈重生成失败', content: String((error as Error).message ?? error) });
    } finally {
      setDraftActionBusy(undefined);
    }
  }

  return { aiDrafts, aiDraftsLoading, draftSheetOpen, setDraftSheetOpen, editingAiDraft, setEditingAiDraft, draftActionBusy, applyDraftActivate, setApplyDraftActivate, refreshAiDrafts, handleApplyAiDraft, handleDiscardAiDraft, saveAiDraftEdit, handleRegenerateAiDraft };
}
