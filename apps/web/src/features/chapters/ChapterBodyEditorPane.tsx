import { forwardRef, useImperativeHandle, useLayoutEffect } from 'react';
import { ChapterBodyPanel, ChapterOverviewPanel } from './ChapterBodyPanel';
import { useChapterBodySession } from './hooks/useChapterBodySession';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import type { BookSpiritWritingInput } from '../../shared/book-spirit/bookSpiritBus';
import type { ChapterVersion } from './types';
import type { DetailTab } from './writingModels';

type SessionOptions = Parameters<typeof useChapterBodySession>[0];
export type ChapterBodyEditorHandle = {
  hasDirtyBody: () => boolean;
  resetBody: () => void;
  activateVersion: (version: ChapterVersion) => Promise<void>;
  previewVersion: (version: ChapterVersion) => void;
};

export const ChapterBodyEditorPane = forwardRef<ChapterBodyEditorHandle, Omit<SessionOptions, 'unsavedGuard'> & {
  activeTab: DetailTab;
  hasPendingVersion: boolean;
  hasPendingSummary: boolean;
  onVersionAi: (input?: BookSpiritWritingInput) => void;
  onSummaryAi: (input?: BookSpiritWritingInput) => void;
}>(function ChapterBodyEditorPane({ activeTab, hasPendingVersion, hasPendingSummary, onVersionAi, onSummaryAi, ...options }, ref) {
  const unsavedGuard = useUnsavedChangesGuard();
  const session = useChapterBodySession({ ...options, unsavedGuard });
  const { replaceBody, setSavingVersion, setAssembling } = session;
  const { resetDirty } = unsavedGuard;
  useLayoutEffect(() => {
    replaceBody();
    resetDirty('chapter-body');
    setSavingVersion(false);
    setAssembling(false);
  }, [options.projectId, options.selectedChapter?.id, replaceBody, resetDirty, setSavingVersion, setAssembling]);
  useImperativeHandle(ref, () => ({
    hasDirtyBody: () => Boolean(session.latestBody.current?.dirty),
    resetBody: () => { replaceBody(); resetDirty('chapter-body'); },
    activateVersion: session.handleActivateVersion,
    previewVersion: session.handlePreviewVersion,
  }));
  const assemble = {
    includeSceneTitles: session.includeSceneTitles, setIncludeSceneTitles: session.setIncludeSceneTitles,
    assembleActivate: session.assembleActivate, setAssembleActivate: session.setAssembleActivate,
    assembling: session.assembling, onAssemble: session.handleAssembleFromScenes,
  };
  if (!options.selectedChapter) return null;
  return <div hidden={activeTab !== 'body' && activeTab !== 'overview'}>
    {activeTab === 'overview' ? <ChapterOverviewPanel chapter={options.selectedChapter} profile={options.profile}
      progress={options.currentProgress} {...assemble} /> : <ChapterBodyPanel
      projectId={options.projectId} chapterId={options.selectedChapter.id}
      content={session.draftContent} setContent={content => session.editBody({ content })}
      changeSummary={session.draftSummary} setChangeSummary={summary => session.editBody({ summary })}
      saveAndActivate={session.saveAndActivate} setSaveAndActivate={session.setSaveAndActivate}
      saving={session.savingVersion} onSave={() => session.handleSaveVersion(session.saveAndActivate)}
      currentVersion={options.profile?.currentVersion} hardBlockerCount={options.currentProgress?.hardBlockers.length ?? 0}
      hasPendingChapterVersionDraft={hasPendingVersion} hasPendingChapterSummaryDraft={hasPendingSummary}
      onOpenChapterVersionAi={onVersionAi} onOpenChapterSummaryAi={onSummaryAi} {...assemble} />}
  </div>;
});
