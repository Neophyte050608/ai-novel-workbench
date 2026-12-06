import { useLayoutEffect, useRef, useState } from 'react';
import { Form, Notification } from '@douyinfe/semi-ui';
import { createChapterSummary, updateChapterSummary, confirmChapterSummary, archiveChapterSummary, restoreChapterSummary, deleteChapterSummary, rollupChapterSummaryFromScenes } from '../api';
import type { Chapter, ChapterSummary } from '../types';
import { normalizeSummaryInput, summaryInitialValues } from '../writingModels';
import { structuredResourceFields, summaryStructuredFields } from '../sceneResourceInputModel';
import type { EditingSummaryState, DetailTab } from '../writingModels';
import type { useUnsavedChangesGuard } from '../../../shared/hooks/useUnsavedChangesGuard';
type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];
function summaryActionLabel(action: string) { return action === 'confirm' ? '章节摘要已确认' : action === 'archive' ? '章节摘要已归档' : action === 'restore' ? '章节摘要已恢复为草稿' : '章节摘要已删除'; }
export function useChapterSummarySession({ projectId, selectedChapter, chapterScope, unsavedGuard, clearInlineError, keepInlineError, refreshProfile, setActiveTab }: {
 projectId: string; selectedChapter?: Chapter; chapterScope: React.MutableRefObject<{id?: string}>;
 unsavedGuard: ReturnType<typeof useUnsavedChangesGuard>; clearInlineError: () => void; keepInlineError: (title: string, error: unknown) => void;
 refreshProfile: (id: string) => Promise<void>; setActiveTab: (tab: DetailTab) => void;
}) {
  const [editingSummary, setEditingSummary] = useState<EditingSummaryState>();
  const [summarySaving, setSummarySaving] = useState(false);
  const [summaryFormApi, setSummaryFormApi] = useState<FormApi>();
  const [rollingUpSummary, setRollingUpSummary] = useState(false);
  const latestEditor = useRef(editingSummary);
  latestEditor.current = editingSummary;
  const saveLock = useRef<object>();
  const resetSummaryDirty = unsavedGuard.resetDirty;
  useLayoutEffect(() => {
    resetSummaryDirty('summary');
    setEditingSummary(undefined);
    latestEditor.current = undefined;
    saveLock.current = undefined;
    setSummarySaving(false);
    setRollingUpSummary(false);
    return () => { latestEditor.current = undefined; saveLock.current = undefined; };
  }, [projectId, selectedChapter?.id, resetSummaryDirty]);

  async function saveSummary() {
    if (!selectedChapter || !editingSummary || !summaryFormApi || saveLock.current) return;
    const submitted = editingSummary;
    const scope = chapterScope.current;
    const lock = {};
    saveLock.current = lock;
    const snapshot = structuredClone(summaryFormApi.getValues());
    const sameSession = () => chapterScope.current === scope && latestEditor.current?.formKey === submitted.formKey;
    setSummarySaving(true);
    clearInlineError();
    try {
      await summaryFormApi.validate();
      if (!sameSession()) return;
      const input = normalizeSummaryInput(snapshot);
      const original = submitted.mode === 'edit' ? submitted.summary as unknown as Record<string, unknown> : {};
      Object.assign(input, structuredResourceFields(snapshot, original, submitted.baselineValues ?? summaryInitialValues(submitted, submitted.currentVersionId), summaryStructuredFields));
      if (submitted.mode === 'edit') delete input.createdBy;
      if (snapshot.chapterVersionId === '') input.chapterVersionId = null;
      const saved = await (editingSummary.mode === 'create' ? createChapterSummary(projectId, editingSummary.chapterId, input) : updateChapterSummary(projectId, editingSummary.summary.id, input));
      Notification.success({ title: '章节摘要已保存' });
      if (!sameSession()) return;
      const hasLaterEdits = JSON.stringify(summaryFormApi.getValues()) !== JSON.stringify(snapshot);
      setEditingSummary((current) => {
        if (!current || current.formKey !== submitted.formKey) return current;
        if (hasLaterEdits) return { ...current, mode: 'edit', summary: saved, baselineValues: snapshot };
        unsavedGuard.resetDirty('summary');
        return undefined;
      });
      await refreshProfile(selectedChapter.id);
    } catch (error) {
      if (sameSession()) keepInlineError('章节摘要保存失败', error);
    } finally {
      if (saveLock.current === lock) { saveLock.current = undefined; setSummarySaving(false); }
    }
  }

  function markSummaryDirty() {
    unsavedGuard.markDirty('summary');
    setEditingSummary(current => current ? { ...current } : current);
  }

  async function handleSummaryAction(summary: ChapterSummary, action: 'confirm' | 'archive' | 'restore' | 'delete') {
    if (!selectedChapter) return;
    try {
      if (action === 'confirm') await confirmChapterSummary(projectId, summary.id);
      if (action === 'archive') await archiveChapterSummary(projectId, summary.id);
      if (action === 'restore') await restoreChapterSummary(projectId, summary.id);
      if (action === 'delete') await deleteChapterSummary(projectId, summary.id);
      Notification.success({ title: summaryActionLabel(action) });
      await refreshProfile(selectedChapter.id);
      return true;
    } catch (error) {
      Notification.error({ title: '摘要操作失败', content: String((error as Error).message ?? error) });
      return false;
    }
  }

  async function handleRollupSummaryFromScenes() {
    if (!selectedChapter) return;
    const scope = chapterScope.current;
    setRollingUpSummary(true);
    clearInlineError();
    try {
      await rollupChapterSummaryFromScenes(projectId, selectedChapter.id);
      Notification.success({ title: '已从已确认场景摘要汇总章节摘要' });
      if (chapterScope.current !== scope) return;
      await refreshProfile(selectedChapter.id);
      if (chapterScope.current === scope) setActiveTab('summaries');
    } catch (error) {
      if (chapterScope.current === scope) keepInlineError('摘要汇总失败', error);
    } finally {
      if (chapterScope.current === scope) setRollingUpSummary(false);
    }
  }

 return { editingSummary, setEditingSummary, summarySaving, setSummaryFormApi, rollingUpSummary, saveSummary, markSummaryDirty, handleSummaryAction, handleRollupSummaryFromScenes };
}
