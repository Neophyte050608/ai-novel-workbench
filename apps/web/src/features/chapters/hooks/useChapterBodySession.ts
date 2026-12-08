import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Notification } from '@douyinfe/semi-ui';
import { activateChapterVersion, createChapterVersion, assembleChapterFromScenes } from '../api';
import type { Chapter, ChapterProfile, ChapterVersion, AssembleChapterInput } from '../types';
import type { SceneProgress, DetailTab } from '../writingModels';
import type { useUnsavedChangesGuard } from '../../../shared/hooks/useUnsavedChangesGuard';
export const chapterBodyKey = 'chapter-body';
type ChapterBuffer = { content: string; summary: string; dirty?: boolean };
export function useChapterBodySession({ projectId, selectedChapter, profile, profileLoading, chapterScope, currentProgress, unsavedGuard, refreshChapters, refreshProfile, setActiveTab, clearInlineError, keepInlineError }: {
 projectId: string; selectedChapter?: Chapter; profile?: ChapterProfile; profileLoading: boolean;
 chapterScope: React.MutableRefObject<{id?: string}>; currentProgress?: SceneProgress;
 unsavedGuard: ReturnType<typeof useUnsavedChangesGuard>;
 refreshChapters: () => Promise<void>; refreshProfile: (id: string) => Promise<void>;
 setActiveTab: (tab: DetailTab) => void; clearInlineError: () => void; keepInlineError: (title: string, error: unknown) => void;
}) {
 const { confirmDiscard, resetDirty } = unsavedGuard;
 const latestBody = useRef<ChapterBuffer>();
  const [bodyBuffer, setBodyBuffer] = useState<ChapterBuffer>();
  const [saveAndActivate, setSaveAndActivate] = useState(true);
  const [savingVersion, setSavingVersion] = useState(false);
  const [includeSceneTitles, setIncludeSceneTitles] = useState(false);
  const [assembleActivate, setAssembleActivate] = useState(true);
  const [assembling, setAssembling] = useState(false);
  const saveLock = useRef<object>();
  const pendingActivation = useRef<{ chapterId: string; content: string; summary: string; version: ChapterVersion }>();
  useLayoutEffect(() => {
    saveLock.current = undefined;
    pendingActivation.current = undefined;
  }, [projectId, selectedChapter?.id]);
  const replaceBody = useCallback((buffer?: ChapterBuffer) => {
    latestBody.current = buffer;
    setBodyBuffer(buffer);
  }, []);

  const draftContent = bodyBuffer?.content ?? profile?.currentVersion?.content ?? '';
  const draftSummary = bodyBuffer?.summary ?? '';

  function editBody(patch: Partial<Pick<ChapterBuffer, 'content' | 'summary'>>) {
    replaceBody({ content: draftContent, summary: draftSummary, ...patch, dirty: true });
    unsavedGuard.markDirty(chapterBodyKey);
  }

  async function handleSaveVersion(activate: boolean) {
    if (!selectedChapter || (profileLoading && !profile) || saveLock.current) return;
    if (!draftContent.trim()) {
      Notification.warning({ title: '正文不能为空' });
      return;
    }
    const scope = chapterScope.current;
    const submitted = latestBody.current;
    const lock = {};
    saveLock.current = lock;
    setSavingVersion(true);
    clearInlineError();
    try {
      const pending = pendingActivation.current;
      const version = pending?.content === draftContent && pending.summary === draftSummary && pending.chapterId === selectedChapter.id
        ? pending.version : await createChapterVersion(projectId, selectedChapter.id, { content: draftContent, changeSummary: draftSummary.trim() || undefined, source: 'user' });
      if (activate && chapterScope.current === scope) pendingActivation.current = { chapterId: selectedChapter.id, content: draftContent, summary: draftSummary, version };
      if (activate) await activateChapterVersion(projectId, selectedChapter.id, version.id);
      if (chapterScope.current === scope) pendingActivation.current = undefined;
      Notification.success({ title: activate ? '章节正文版本已保存并设为当前' : '章节正文版本已保存' });
      if (chapterScope.current !== scope) return;
      await Promise.all([refreshChapters(), refreshProfile(selectedChapter.id)]);
      if (chapterScope.current === scope && latestBody.current === submitted) {
        replaceBody();
        resetDirty(chapterBodyKey);
      }
    } catch (error) {
      if (chapterScope.current === scope) keepInlineError('章节正文保存失败', error);
      else Notification.error({ title: '章节正文保存失败', content: String((error as Error).message ?? error) });
    } finally {
      if (saveLock.current === lock) saveLock.current = undefined;
      if (chapterScope.current === scope) setSavingVersion(false);
    }
  }

  async function handleActivateVersion(version: ChapterVersion) {
    if (!selectedChapter || !confirmDiscard(chapterBodyKey)) return;
    const scope = chapterScope.current;
    const startingBuffer = latestBody.current;
    try {
      await activateChapterVersion(projectId, selectedChapter.id, version.id);
      Notification.success({ title: '当前章节正文已更新' });
      if (chapterScope.current !== scope) return;
      if (latestBody.current === startingBuffer) {
        replaceBody({ content: version.content, summary: '' });
        resetDirty(chapterBodyKey);
      }
      await Promise.all([refreshChapters(), refreshProfile(selectedChapter.id)]);
    } catch (error) {
      Notification.error({ title: '版本激活失败', content: String((error as Error).message ?? error) });
    }
  }

  function handlePreviewVersion(version: ChapterVersion) {
    unsavedGuard.guard(chapterBodyKey, () => {
      replaceBody({ content: version.content, summary: version.changeSummary ?? '' });
      setActiveTab('body');
    });
  }

  async function handleAssembleFromScenes() {
    if (!selectedChapter) return;
    const blockers = currentProgress?.hardBlockers ?? [];
    if (blockers.length > 0) {
      Notification.warning({ title: '仍有硬阻塞，暂不能装配', content: blockers.map((item) => item.message).join('；') });
      return;
    }
    if (!confirmDiscard(chapterBodyKey)) return;
    const scope = chapterScope.current;
    const startingBuffer = latestBody.current;
    setAssembling(true);
    clearInlineError();
    try {
      const input: AssembleChapterInput = { includeSceneTitles, activate: assembleActivate };
      const version = await assembleChapterFromScenes(projectId, selectedChapter.id, input);
      Notification.success({ title: assembleActivate ? '已从场景装配并设为当前章节正文' : '已从场景装配为新版本' });
      if (chapterScope.current !== scope) return;
      if (latestBody.current === startingBuffer) {
        replaceBody({ content: version.content, summary: '' });
        resetDirty(chapterBodyKey);
        setActiveTab('body');
      }
      await Promise.all([refreshChapters(), refreshProfile(selectedChapter.id)]);
    } catch (error) {
      if (chapterScope.current === scope) keepInlineError('从场景装配失败', error);
      else Notification.error({ title: '从场景装配失败', content: String((error as Error).message ?? error) });
    } finally {
      if (chapterScope.current === scope) setAssembling(false);
    }
  }

  const hasDirtyBody = Boolean(bodyBuffer?.dirty);

  return { draftContent, draftSummary, hasDirtyBody, editBody, latestBody, replaceBody, saveAndActivate, setSaveAndActivate, savingVersion, setSavingVersion, includeSceneTitles, setIncludeSceneTitles, assembleActivate, setAssembleActivate, assembling, setAssembling, handleSaveVersion, handleActivateVersion, handlePreviewVersion, handleAssembleFromScenes };
}
