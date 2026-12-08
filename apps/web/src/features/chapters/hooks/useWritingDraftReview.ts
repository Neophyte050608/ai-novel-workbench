import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../../shared/query/keys';
import { Notification } from '@douyinfe/semi-ui';
import { applyAiDraft, discardAiDraft, listAiDrafts, regenerateAiDraft, updateAiDraft } from '../../ai-drafts/api';
import type { GeneratedDraft } from '../../ai-drafts/types';
import { parseJsonObject, filterRelevantDrafts } from '../writingModels';
import { publishBookSpiritContext, subscribeBookSpiritCommand, type BookSpiritCommand, type BookSpiritWritingInput } from '../../../shared/book-spirit/bookSpiritBus';
import { resolveDraftDialogTarget } from '../writingDraftRouting';
import type { Chapter, ChapterVersion } from '../types';
import type { Scene, SceneProfile } from '../sceneTypes';
import type { DetailTab, SceneDetailTab } from '../writingModels';
import { notifyBookSpiritHappy, notifyBookSpiritDraftsChanged } from '../../../shared/book-spirit/bookSpiritBus';
import type { ChapterBodyEditorHandle } from '../ChapterBodyEditorPane';
import type { EditingAiDraftState, DraftActionBusy } from '../writingModels';
import type { useUnsavedChangesGuard } from '../../../shared/hooks/useUnsavedChangesGuard';
import type { ChapterModal } from '../ChapterWorkspaceParts';
import { useChapterCallback } from './useChapterWorkspaceReads';

export function useWritingDraftReview(projectId: string, unsavedGuard: ReturnType<typeof useUnsavedChangesGuard>, onApplied: (draft: GeneratedDraft) => Promise<void>) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: queryKeys.aiDrafts(projectId), queryFn: () => listAiDrafts(projectId, { status: 'pending' }) });
  const aiDrafts = useMemo(() => query.data ?? [], [query.data]), aiDraftsLoading = query.isPending;
  const [modal, setModal] = useState<ChapterModal>();
  const modalActions = useMemo(() => ({
    chapter: (state?: Extract<ChapterModal, { kind: 'chapter' }>['state']) => setModal(current => state ? { kind: 'chapter', state } : current?.kind === 'chapter' ? undefined : current),
    scene: (state?: Extract<ChapterModal, { kind: 'scene' }>['state']) => setModal(current => state ? { kind: 'scene', state } : current?.kind === 'scene' ? undefined : current),
    sceneAi: (mode?: Extract<ChapterModal, { kind: 'sceneAi' }>['mode']) => setModal(current => mode ? { kind: 'sceneAi', mode } : current?.kind === 'sceneAi' ? undefined : current),
    chapterAi: (mode?: Extract<ChapterModal, { kind: 'chapterAi' }>['mode']) => setModal(current => mode ? { kind: 'chapterAi', mode } : current?.kind === 'chapterAi' ? undefined : current),
    recap: (request?: Extract<ChapterModal, { kind: 'recap' }>['request']) => setModal(current => request ? { kind: 'recap', request } : current?.kind === 'recap' ? undefined : current),
  }), []);
  const draftSheetOpen = modal?.kind === 'drafts';
  const editingAiDraft = modal?.kind === 'draftEdit' ? modal.state : undefined;
  const setDraftSheetOpen = useCallback((open: boolean) => setModal(current => open ? { kind: 'drafts' } : current?.kind === 'drafts' ? undefined : current), []);
  const setEditingAiDraft = useCallback((update: React.SetStateAction<EditingAiDraftState | undefined>) => setModal(current => {
    const editing = current?.kind === 'draftEdit' ? current.state : undefined;
    const next = typeof update === 'function' ? update(editing) : update;
    return next ? { kind: 'draftEdit', state: next } : current?.kind === 'draftEdit' ? undefined : current;
  }), []);
  const [draftActionBusy, setDraftActionBusy] = useState<DraftActionBusy>();
  const [applyDraftActivate, setApplyDraftActivate] = useState(true);
  const refreshAiDrafts = useCallback(async () => {
    await client.invalidateQueries({ queryKey: queryKeys.aiDrafts(projectId), exact: true });
  }, [client, projectId]);

  const handleApplyAiDraft = useChapterCallback(async (draft: GeneratedDraft, activate: boolean) => {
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
  });

  const handleDiscardAiDraft = useChapterCallback(async (draft: GeneratedDraft) => {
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
  });

  const saveAiDraftEdit = useChapterCallback(async () => {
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
  });

  const handleRegenerateAiDraft = useChapterCallback(async (draft: GeneratedDraft) => {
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
  });

  return { modal, setModal, modalActions, aiDrafts, aiDraftsLoading, draftSheetOpen, setDraftSheetOpen, editingAiDraft, setEditingAiDraft, draftActionBusy, applyDraftActivate, setApplyDraftActivate, refreshAiDrafts, handleApplyAiDraft, handleDiscardAiDraft, saveAiDraftEdit, handleRegenerateAiDraft };
}

export function useWritingContext({ projectId, chapter, scene, sceneProfile, currentVersion, sceneCount,
  planCount, versionCount, summaryCount, handoffCount, aiDrafts, setModal, setWritingInput,
  selectChapter, selectScene, selectChapterScene, setActiveTab, setSceneTab }: {
  projectId: string; chapter?: Chapter; scene?: Scene; sceneProfile?: SceneProfile;
  currentVersion?: ChapterVersion | null; sceneCount: number; planCount: number; versionCount: number;
  summaryCount: number; handoffCount: number; aiDrafts: GeneratedDraft[];
  setModal: React.Dispatch<React.SetStateAction<ChapterModal | undefined>>;
  setWritingInput: (input?: BookSpiritWritingInput) => void;
  selectChapter: (id: string) => boolean; selectScene: (id: string) => boolean;
  selectChapterScene: (chapterId: string, sceneId: string) => boolean;
  setActiveTab: (tab: DetailTab) => boolean; setSceneTab: (tab: SceneDetailTab) => boolean;
}) {
  const pending = useMemo(() => Object.fromEntries(aiDrafts.filter(draft => draft.status === 'pending'
    && draft.targetId === (draft.targetType.startsWith('chapter_') ? chapter?.id : scene?.id))
    .slice().reverse().map(draft => [draft.targetType, draft])), [aiDrafts, chapter?.id, scene?.id]);
  const relevant = useMemo(() => filterRelevantDrafts(aiDrafts, chapter?.id, scene?.id), [aiDrafts, chapter?.id, scene?.id]);
  useEffect(() => {
    publishBookSpiritContext(projectId, {
      section: 'chapters', chapterId: chapter?.id, chapterTitle: chapter?.title, chapterOrderIndex: chapter?.orderIndex,
      hasChapterBody: Boolean(currentVersion), sceneCount, sceneId: scene?.id, sceneTitle: scene?.title ?? undefined,
      sceneOrderIndex: scene?.orderIndex, hasScenePlan: Boolean(sceneProfile?.currentPlan ?? planCount > 0),
      hasSceneBody: Boolean(sceneProfile?.currentVersion ?? versionCount > 0),
      hasSceneSummary: Boolean(sceneProfile?.latestSummary ?? summaryCount > 0),
      hasSceneHandoff: Boolean(sceneProfile?.latestHandoff ?? handoffCount > 0),
    });
  }, [chapter, currentVersion, handoffCount, planCount, projectId, scene, sceneCount, sceneProfile, summaryCount, versionCount]);
  const handler = useRef<(command: BookSpiritCommand) => void>();
  handler.current = command => {
    if (command.section !== 'chapters' || command.action !== 'chapter-ai') return;
    if (command.chapterId && command.chapterId !== chapter?.id) {
      if (!(command.sceneId ? selectChapterScene(command.chapterId, command.sceneId) : selectChapter(command.chapterId))) return;
    } else if (command.sceneId && command.sceneId !== scene?.id && !selectScene(command.sceneId)) return;
    const target = resolveDraftDialogTarget({
      targetType: command.mode === 'scene_recap' ? command.recapScope === 'handoff' ? 'scene_handoff' : 'scene_summary' : command.mode,
    });
    if (!target || !setActiveTab(target.activeTab) || (target.sceneTab && !setSceneTab(target.sceneTab))) return;
    setWritingInput({ instruction: command.instruction, originalText: command.originalText, writeMode: command.writeMode });
    if (target.sceneAiMode) setModal({ kind: 'sceneAi', mode: target.sceneAiMode });
    if (target.chapterAiMode) setModal({ kind: 'chapterAi', mode: target.chapterAiMode });
    if (target.sceneBodyRecapRequest) setModal({ kind: 'recap', request: command.mode === 'scene_recap'
      ? { mode: 'scene_recap', scope: command.recapScope ?? 'both' } : target.sceneBodyRecapRequest });
  };
  useEffect(() => subscribeBookSpiritCommand(projectId, 'chapters', command => handler.current?.(command)), [projectId]);
  return { pending, relevant };
}

export function useWritingDraftSync({ projectId, chapter, sceneId, bodyEditor, setIndexRevision, refreshChapters,
  refreshProfile, refreshScenes, refreshProgress, refreshAiDrafts, refreshScene, setSceneTab, setActiveTab }: {
  projectId: string; chapter?: Chapter; sceneId?: string; bodyEditor: React.RefObject<ChapterBodyEditorHandle>;
  setIndexRevision: React.Dispatch<React.SetStateAction<number>>;
  refreshChapters: () => Promise<void>; refreshProfile: (id: string) => Promise<void>;
  refreshScenes: (id: string, sceneId?: string) => Promise<void>; refreshProgress: () => Promise<void>;
  refreshAiDrafts: () => Promise<void>; refreshScene: (id: string) => Promise<void>;
  setSceneTab: (tab: SceneDetailTab) => boolean; setActiveTab: (tab: DetailTab) => boolean;
}) {
  const refreshAfterDraftApply = useChapterCallback(async (draft: GeneratedDraft, appliedDraft?: GeneratedDraft) => {
    if (!chapter) return;
    if (draft.targetType === 'chapter_scenes') setIndexRevision(value => value + 1);
    const metadata = (appliedDraft?.generationMetadata ?? draft.generationMetadata) as { appliedSceneIds?: string[] } | null | undefined;
    const preferred = draft.targetType === 'chapter_scenes' ? metadata?.appliedSceneIds?.[0] ?? sceneId : sceneId;
    await Promise.all([refreshChapters(), refreshProfile(chapter.id), refreshScenes(chapter.id, preferred), refreshProgress(), refreshAiDrafts()]);
    notifyBookSpiritHappy(projectId);
    if (preferred && ['scene_version', 'scene_plan', 'scene_summary', 'scene_handoff', 'chapter_scenes'].includes(draft.targetType)) await refreshScene(preferred);
    const target = resolveDraftDialogTarget(draft);
    if (target?.sceneTab) setSceneTab(target.sceneTab);
    if (draft.targetType === 'chapter_version') {
      if (!bodyEditor.current?.hasDirtyBody()) bodyEditor.current?.resetBody();
      setActiveTab('body');
    }
    if (draft.targetType === 'chapter_summary') setActiveTab('summaries');
  });
  const syncDraftsChanged = useChapterCallback(async () => {
    await refreshAiDrafts();
    notifyBookSpiritDraftsChanged(projectId);
  });
  return { refreshAfterDraftApply, syncDraftsChanged };
}
