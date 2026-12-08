import './chapterWorkspace.css';
import '../../shared/ui/workbench/workbenchShell.css';
import { EditorDialog } from '../../shared/ui/workbench/EditorDialog';
import { ChapterNavigator, type ChapterNavigatorMode } from './ChapterNavigator';
import { ChapterBodyPanel, ChapterOverviewPanel } from './ChapterBodyPanel';
import { WritingFlowPanel } from './ChapterFlowPanel';
import { ChapterSummaryPanel } from './ChapterSummaryPanel';
import { ChapterVersionPanel } from './ChapterVersionPanel';
import { AiDraftEntry, AiDraftPanel, ContextPanel } from './ChapterContextPanel';
import { ChapterSceneAiDialog, type SceneAiMode } from './ChapterSceneAiDialog';
import { ChapterSceneBodyRecapDialog, type SceneBodyRecapDialogRequest } from './ChapterSceneBodyRecapDialog';
import { ChapterChapterAiDialog, type ChapterAiDialogMode } from './ChapterChapterAiDialog';
import { SceneResourceForm } from './SceneResourceForm';
import { InlinePaperEditor as ChapterInlineEditor } from '../../shared/ui/workbench/InlinePaperEditor';
import { ChapterSummaryForm } from './ChapterSummaryForm';
import { EmptyState, SheetFooter } from './ChapterWorkspaceParts';
import { fieldLabelStyle, textareaStyle, versionLabel } from './chapterDisplay';
import { useChapterWorkspaceReads } from './hooks/useChapterWorkspaceReads';
import { useChapterSceneResources } from './hooks/useChapterSceneResources';
import { useChapterSummarySession } from './hooks/useChapterSummarySession';
import { useProjectSceneIndex } from './hooks/useProjectSceneIndex';
import { requestWorkspaceDetailChange } from '../../shared/navigation/workspaceNavigationEvents';
import { useChapterBodySession, chapterBodyKey } from './hooks/useChapterBodySession';
import { useWritingDraftReview } from './hooks/useWritingDraftReview';
import { filterScenes, normalizeChapterInput, normalizeSceneInput, filterRelevantDrafts, safeStringify, resourceInitialValues } from './writingModels';
import type { DetailTab, SceneDetailTab, SceneResourceKind, WritingIssue, NextSuggestion } from './writingModels';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Form, Notification, Popconfirm, Select, Skeleton, Space, Typography } from '@douyinfe/semi-ui';
import { IconPlus } from '@douyinfe/semi-icons';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import { readInitialNovelLocation } from '../../shared/navigation/workspaceLocation';
import { statusOptions } from '../../shared/i18n/status';
import { SpiritPrimaryButton, replayPageTurn } from '../../shared/ui/book-spirit';
import {
  notifyBookSpiritDraftsChanged,
  notifyBookSpiritHappy,
  publishBookSpiritContext,
  subscribeBookSpiritCommand,
  type BookSpiritWritingInput,
} from '../../shared/book-spirit/bookSpiritBus';

import type { GeneratedDraft } from '../ai-drafts/types';
import { createScene, deleteScene, updateScene } from '../scenes/api';
import type { Scene } from '../scenes/types';
import { createChapter, deleteChapter, updateChapter } from './api';
import type { Chapter } from './types';

const { Title, Text, Paragraph } = Typography;
type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];
type EditingChapterState = { mode: 'create' } | { mode: 'edit'; chapter: Chapter };
type EditingSceneState = { mode: 'create'; chapterId: string } | { mode: 'edit'; chapterId: string; scene: Scene };

const chapterStatusOptions = statusOptions(['draft', 'generating', 'reviewing', 'done', 'archived'] as const);
const sceneStatusOptions = statusOptions(['planned', 'writing', 'reviewing', 'done'] as const);
const detailTabs: DetailTab[] = ['flow', 'body', 'summaries', 'versions', 'overview'];
const sceneTabs: SceneDetailTab[] = ['plan', 'version', 'summary', 'handoff'];
const resourceTitle: Record<SceneResourceKind, string> = { plan: '场景计划', version: '场景正文版本', summary: '场景摘要', handoff: '场景交接' };


export function ChapterWorkspace({ projectId, onChaptersChanged }: { projectId: string; onChaptersChanged?: () => void | Promise<void> }) {
  const initialLocation = useMemo(() => readInitialNovelLocation(), []);
  const initialMatchesProject = initialLocation.projectId === projectId;
  const [selectedChapterId, setSelectedChapterId] = useState<string | undefined>(() => initialMatchesProject ? initialLocation.chapterId : undefined);
  const selectionScope = useMemo(() => ({ projectId, id: selectedChapterId }), [projectId, selectedChapterId]);
  const chapterScope = useRef<typeof selectionScope>({ projectId, id: undefined });
  const [activeTab, setActiveTabLocal] = useState<DetailTab>(() => initialMatchesProject ? initialLocation.chapterTab ?? 'flow' : 'flow');
  const [sceneTab, setSceneTabLocal] = useState<SceneDetailTab>(() => initialMatchesProject ? initialLocation.sceneTab ?? 'plan' : 'plan');
  function setActiveTab(tab: DetailTab) {
    if (tab === activeTab) return;
    if (activeTab === 'flow' && !unsavedGuard.confirmDiscard('scene-resource')) return;
    if (activeTab === 'summaries' && !unsavedGuard.confirmDiscard('summary')) return;
    if (!requestWorkspaceDetailChange({ chapterTab: tab })) return;
    closeInlineResource();
    closeInlineSummary();
    setActiveTabLocal(tab);
  }
  function setSceneTab(tab: SceneDetailTab) {
    if (tab === sceneTab) return;
    if (!unsavedGuard.confirmDiscard('scene-resource')) return;
    if (!requestWorkspaceDetailChange({ sceneTab: tab })) return;
    closeInlineResource();
    setSceneTabLocal(tab);
  }
  function selectScene(id: string) {
    if (id === selectedSceneId) return;
    if (!unsavedGuard.confirmDiscard('scene-resource')) return;
    if (!requestWorkspaceDetailChange({ sceneId: id })) return;
    unsavedGuard.resetDirty('scene-resource');
    setSelectedSceneId(id);
  }
  function closeInlineResource() {
    unsavedGuard.resetDirty('scene-resource');
    setEditingSceneResource(undefined);
  }
  function closeInlineSummary() {
    unsavedGuard.resetDirty('summary');
    setEditingSummary(undefined);
  }
  function selectChapter(id: string) {
    if (id === selectedChapterId) return;
    if (!requestWorkspaceDetailChange({ chapterId: id, sceneId: undefined })) return;
    closeInlineResource();
    closeInlineSummary();
    setSelectedChapterId(id);
    setSelectedSceneId(undefined);
  }
  function selectChapterScene(chapterId: string, sceneId: string) {
    if (chapterId === selectedChapterId) {
      if (activeTab === 'summaries' && !unsavedGuard.confirmDiscard('summary')) return;
      if (sceneId !== selectedSceneId && !unsavedGuard.confirmDiscard('scene-resource')) return;
      if (!requestWorkspaceDetailChange({ chapterTab: 'flow', sceneId })) return;
      if (activeTab !== 'flow') closeInlineSummary();
      if (sceneId !== selectedSceneId) closeInlineResource();
      setSceneFilter('all');
      setActiveTabLocal('flow');
      setSelectedSceneId(sceneId);
      return;
    }
    if (!requestWorkspaceDetailChange({ chapterId, sceneId, chapterTab: 'flow' })) return;
    closeInlineResource();
    closeInlineSummary();
    setSceneFilter('all');
    setActiveTabLocal('flow');
    setSelectedChapterId(chapterId);
    setSelectedSceneId(sceneId);
  }
  const [selectedSceneId, setSelectedSceneId] = useState<string | undefined>(() => initialMatchesProject ? initialLocation.sceneId : undefined);
  const [navigatorMode, setNavigatorMode] = useState<ChapterNavigatorMode>('chapters');
  const [sceneIndexRevision, setSceneIndexRevision] = useState(0);
  const [editingChapter, setEditingChapter] = useState<EditingChapterState>();
  const [editingScene, setEditingScene] = useState<EditingSceneState>();
  const [saving, setSaving] = useState(false);
  const [formApi, setFormApi] = useState<FormApi>();
  const [sceneFormApi, setSceneFormApi] = useState<FormApi>();
  // Server profiles supply the default text; editing creates a separate snapshot.
  const selectedSceneRef = useRef<string>();
  const mainPanelRef = useRef<HTMLDivElement | null>(null);
  const turnedChapter = useRef<string>();
  const editorSequence = useRef(0);
  const [stampedSummaryId, setStampedSummaryId] = useState<string>();
  const [stampedSceneResourceId, setStampedSceneResourceId] = useState<string>();
  const [sceneFilter, setSceneFilter] = useState<'all' | 'blocked' | 'no-body' | 'no-summary' | 'no-handoff'>('all');
  const [inlineError, setInlineError] = useState<{ title: string; message: string }>();
  const unsavedGuard = useUnsavedChangesGuard();
  const { confirmDiscard, resetDirty } = unsavedGuard;
  const { aiDrafts, aiDraftsLoading, draftSheetOpen, setDraftSheetOpen, editingAiDraft, setEditingAiDraft, draftActionBusy, applyDraftActivate, setApplyDraftActivate, refreshAiDrafts, handleApplyAiDraft, handleDiscardAiDraft, saveAiDraftEdit, handleRegenerateAiDraft } = useWritingDraftReview(projectId, unsavedGuard, refreshAfterDraftApply);

  const {
    list: { chapters, volumes, loading, selectedChapter, chapterProgress },
    detail: { profile, profileLoading, progressLoading, chapterScenes, sceneProfiles, sceneLoadErrors },
    catalogs: { characters, locations },
    actions: { refreshChapters, refreshProfile, refreshSelectedChapterScenes, refreshAllChapterProgress, resetSelection, setSceneProfiles },
  } = useChapterWorkspaceReads({ projectId, selectedChapterId, chapterScope, selectedSceneRef, setSelectedChapterId, setSelectedSceneId, hasDirtyBody: () => Boolean(latestBody.current?.dirty) });
  const sceneIndex = useProjectSceneIndex({ projectId, chapters, chaptersLoading: loading, enabled: navigatorMode === 'scenes', revision: sceneIndexRevision });
  const currentVersion = profile?.currentVersion;
  const currentProgress = selectedChapterId ? chapterProgress[selectedChapterId] : undefined;
  const { draftContent, draftSummary, hasDirtyBody, editBody, latestBody, replaceBody, saveAndActivate, setSaveAndActivate, savingVersion, setSavingVersion, includeSceneTitles, setIncludeSceneTitles, assembleActivate, setAssembleActivate, assembling, setAssembling, handleSaveVersion, handleActivateVersion, handlePreviewVersion, handleAssembleFromScenes } = useChapterBodySession({ projectId, selectedChapter, profile, profileLoading, chapterScope, currentProgress, unsavedGuard, refreshChapters, refreshProfile, setActiveTab, clearInlineError, keepInlineError });

  const { editingSummary, setEditingSummary, summarySaving, setSummaryFormApi, rollingUpSummary, saveSummary, markSummaryDirty, handleSummaryAction, handleRollupSummaryFromScenes } = useChapterSummarySession({ projectId, selectedChapter, chapterScope, unsavedGuard, clearInlineError, keepInlineError, refreshProfile, setActiveTab });
  const selectedScene = useMemo(() => chapterScenes.find((scene) => scene.id === selectedSceneId), [chapterScenes, selectedSceneId]);
  const { selectedSceneProfile, sceneDetailError, scenePlans, sceneVersions, sceneSummaries, sceneHandoffs, editingSceneResource, setEditingSceneResource, setResourceFormApi, resourceSaveError, setResourceSaveError, refreshSelectedSceneDetail, saveSceneResource, handleResourceDelete, handleResourceLifecycle, handleActivateSceneResource } = useChapterSceneResources({ projectId, selectedChapterId, selectedSceneId, selectedScene, sceneProfiles, chapterScope, selectedSceneRef, unsavedGuard, setSaving, onProfileLoaded: (id, profile) => setSceneProfiles((current) => ({ ...current, [id]: profile })), refreshAfterSceneChange });
  useLayoutEffect(() => {
    chapterScope.current = selectionScope;
    replaceBody();
    resetDirty(chapterBodyKey);
    setSavingVersion(false);
    setAssembling(false);
    setInlineError(undefined);
    resetSelection();
    setEditingScene(undefined);
    setEditingChapter(undefined);
    setSceneAiMode(undefined);
    setSceneBodyRecapDialog(undefined);
    setChapterAiMode(undefined);
    setWritingInput(undefined);
    setSaving(false);
    return () => { chapterScope.current = { projectId: selectionScope.projectId, id: undefined }; };
  }, [selectionScope, replaceBody, resetDirty, resetSelection, setAssembling, setSavingVersion]);


  const nextOrderIndex = useMemo(() => chapters.reduce((max, chapter) => Math.max(max, chapter.orderIndex), -1) + 1, [chapters]);
  const nextSceneOrderIndex = useMemo(() => chapterScenes.reduce((max, scene) => Math.max(max, scene.orderIndex), -1) + 1, [chapterScenes]);
  const sceneOptions = useMemo(() => chapterScenes.map((scene) => ({ value: scene.id, label: scene.title || `场景 #${scene.orderIndex}` })), [chapterScenes]);
  const characterOptions = useMemo(() => characters.map((character) => ({ value: character.id, label: character.name })), [characters]);
  const locationOptions = useMemo(() => locations.map((location) => ({ value: location.id, label: location.name })), [locations]);
  const [sceneAiMode, setSceneAiMode] = useState<SceneAiMode>();
  const [sceneBodyRecapDialog, setSceneBodyRecapDialog] = useState<SceneBodyRecapDialogRequest>();
  const [chapterAiMode, setChapterAiMode] = useState<ChapterAiDialogMode>();
  const [writingInput, setWritingInput] = useState<BookSpiritWritingInput>();
  const relevantAiDrafts = useMemo(() => filterRelevantDrafts(aiDrafts, selectedChapterId, selectedSceneId), [aiDrafts, selectedChapterId, selectedSceneId]);
  const pendingChapterScenesDraft = useMemo(
    () => aiDrafts.find((draft) => draft.status === 'pending' && draft.targetType === 'chapter_scenes' && draft.targetId === selectedChapterId),
    [aiDrafts, selectedChapterId],
  );
  const pendingChapterVersionDraft = useMemo(
    () => aiDrafts.find((draft) => draft.status === 'pending' && draft.targetType === 'chapter_version' && draft.targetId === selectedChapterId),
    [aiDrafts, selectedChapterId],
  );
  const pendingChapterSummaryDraft = useMemo(
    () => aiDrafts.find((draft) => draft.status === 'pending' && draft.targetType === 'chapter_summary' && draft.targetId === selectedChapterId),
    [aiDrafts, selectedChapterId],
  );
  const pendingScenePlanDraft = useMemo(
    () => aiDrafts.find((draft) => draft.status === 'pending' && draft.targetType === 'scene_plan' && draft.targetId === selectedSceneId),
    [aiDrafts, selectedSceneId],
  );
  const pendingSceneVersionDraft = useMemo(
    () => aiDrafts.find((draft) => draft.status === 'pending' && draft.targetType === 'scene_version' && draft.targetId === selectedSceneId),
    [aiDrafts, selectedSceneId],
  );
  const pendingSceneSummaryDraft = useMemo(
    () => aiDrafts.find((draft) => draft.status === 'pending' && draft.targetType === 'scene_summary' && draft.targetId === selectedSceneId),
    [aiDrafts, selectedSceneId],
  );
  const pendingSceneHandoffDraft = useMemo(
    () => aiDrafts.find((draft) => draft.status === 'pending' && draft.targetType === 'scene_handoff' && draft.targetId === selectedSceneId),
    [aiDrafts, selectedSceneId],
  );

  useEffect(() => {
    publishBookSpiritContext(projectId, {
      section: 'chapters',
      chapterId: selectedChapter?.id,
      chapterTitle: selectedChapter?.title,
      chapterOrderIndex: selectedChapter?.orderIndex,
      hasChapterBody: Boolean(currentVersion),
      sceneCount: chapterScenes.length,
      sceneId: selectedScene?.id,
      sceneTitle: selectedScene?.title ?? undefined,
      sceneOrderIndex: selectedScene?.orderIndex,
      hasScenePlan: Boolean(selectedSceneProfile?.currentPlan ?? scenePlans.length > 0),
      hasSceneBody: Boolean(selectedSceneProfile?.currentVersion ?? sceneVersions.length > 0),
      hasSceneSummary: sceneSummaries.length > 0,
      hasSceneHandoff: sceneHandoffs.length > 0,
    });
  }, [
    chapterScenes.length,
    currentVersion,
    projectId,
    sceneHandoffs.length,
    scenePlans.length,
    sceneSummaries.length,
    sceneVersions.length,
    selectedChapter,
    selectedScene,
    selectedSceneProfile,
  ]);

  const bookSpiritHandlerRef = useRef<(command: import('../../shared/book-spirit/bookSpiritBus').BookSpiritCommand) => void>();
  bookSpiritHandlerRef.current = (command) => {
    if (command.section !== 'chapters' || command.action !== 'chapter-ai') return;
    setWritingInput({ instruction: command.instruction, originalText: command.originalText, writeMode: command.writeMode });
    if (command.chapterId && command.chapterId !== selectedChapterId) {
      if (command.sceneId) selectChapterScene(command.chapterId, command.sceneId);
      else selectChapter(command.chapterId);
    } else if (command.sceneId && command.sceneId !== selectedSceneId) {
      selectScene(command.sceneId);
    }
    if (command.mode === 'chapter_scenes') {
      setActiveTab('flow');
      setSceneAiMode('chapter_scenes');
      return;
    }
    if (command.mode === 'scene_plan') {
      setActiveTab('flow');
      setSceneTab('plan');
      setSceneAiMode('scene_plan');
      return;
    }
    if (command.mode === 'scene_version') {
      setActiveTab('flow');
      setSceneTab('version');
      setSceneBodyRecapDialog({ mode: 'scene_version' });
      return;
    }
    if (command.mode === 'scene_recap') {
      setActiveTab('flow');
      setSceneTab(command.recapScope === 'handoff' ? 'handoff' : 'summary');
      setSceneBodyRecapDialog({ mode: 'scene_recap', scope: command.recapScope ?? 'both' });
      return;
    }
    if (command.mode === 'chapter_version') {
      setActiveTab('body');
      setChapterAiMode('chapter_version');
      return;
    }
    if (command.mode === 'chapter_summary') {
      setActiveTab('summaries');
      setChapterAiMode('chapter_summary');
    }
  };

  useEffect(() => subscribeBookSpiritCommand(projectId, 'chapters', (command) => {
    bookSpiritHandlerRef.current?.(command);
  }), [projectId]);

  useEffect(() => {
    if (!mainPanelRef.current || !selectedChapterId || turnedChapter.current === selectedChapterId) return;
    turnedChapter.current = selectedChapterId;
    return replayPageTurn(mainPanelRef.current);
  }, [selectedChapterId, profileLoading]);

  useEffect(() => {
    if (selectedChapterId) {
      refreshProfile(selectedChapterId);
      refreshSelectedChapterScenes(selectedChapterId);
    } else {
      setSelectedSceneId(undefined);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, selectedChapterId]);


  async function refreshAfterSceneChange(preferredSceneId?: string) {
    if (!selectedChapter) return;
    setSceneIndexRevision((value) => value + 1);
    await Promise.all([refreshProfile(selectedChapter.id), refreshSelectedChapterScenes(selectedChapter.id, preferredSceneId), refreshAllChapterProgress(), refreshAiDrafts()]);
    if (preferredSceneId) await refreshSelectedSceneDetail(preferredSceneId);
  }

  async function saveChapter() {
    if (!formApi || !editingChapter) return;
    const scope = chapterScope.current;
    const submitted = editingChapter;
    setSaving(true);
    try {
      const values = await formApi.validate() as Record<string, unknown>;
      const input = normalizeChapterInput(values, editingChapter.mode === 'create');
      const saved = await (editingChapter.mode === 'create' ? createChapter(projectId, input) : updateChapter(projectId, editingChapter.chapter.id, input));
      Notification.success({ title: '章节已保存' });
      if (chapterScope.current !== scope) return;
      setEditingChapter((current) => {
        if (current !== submitted) return current;
        unsavedGuard.resetDirty('chapter');
        return undefined;
      });
      if (chapterScope.current === scope && !latestBody.current?.dirty && requestWorkspaceDetailChange({ chapterId: saved.id })) setSelectedChapterId(saved.id);
      await refreshChapters();
      void onChaptersChanged?.();
    } catch (error) {
      Notification.error({ title: '章节保存失败', content: String((error as Error).message ?? error) });
    } finally {
      if (chapterScope.current === scope) setSaving(false);
    }
  }

  async function handleDeleteChapter(chapter: Chapter) {
    if (!confirmDiscard(chapterBodyKey)) return;
    const scope = chapterScope.current;
    const startingBuffer = latestBody.current;
    try {
      await deleteChapter(projectId, chapter.id);
      Notification.success({ title: '章节已删除' });
      if (chapterScope.current === scope && latestBody.current === startingBuffer) setSelectedChapterId(undefined);
      await refreshChapters();
      void onChaptersChanged?.();
    } catch (error) {
      Notification.error({ title: '章节删除失败', content: String((error as Error).message ?? error) });
    }
  }

  async function saveScene() {
    if (!sceneFormApi || !editingScene || !selectedChapter) return;
    const scope = chapterScope.current;
    const sceneAtStart = selectedSceneRef.current;
    const submitted = editingScene;
    setSaving(true);
    try {
      const values = await sceneFormApi.validate() as Record<string, unknown>;
      const input = normalizeSceneInput(values);
      const saved = editingScene.mode === 'create' ? await createScene(projectId, editingScene.chapterId, input) : await updateScene(projectId, editingScene.scene.id, input);
      Notification.success({ title: '场景已保存' });
      if (chapterScope.current !== scope) return;
      setEditingScene((current) => {
        if (current !== submitted) return current;
        unsavedGuard.resetDirty('scene');
        return undefined;
      });
      await refreshAfterSceneChange(selectedSceneRef.current === sceneAtStart ? saved.id : undefined);
    } catch (error) {
      Notification.error({ title: '场景保存失败', content: String((error as Error).message ?? error) });
    } finally {
      if (chapterScope.current === scope) setSaving(false);
    }
  }

  async function handleDeleteScene(scene: Scene) {
    try {
      await deleteScene(projectId, scene.id);
      Notification.success({ title: '场景已删除' });
      await refreshAfterSceneChange();
    } catch (error) {
      Notification.error({ title: '场景删除失败', content: String((error as Error).message ?? error) });
    }
  }

  function focusIssue(issue: WritingIssue) {
    if (issue.target === 'summaries') {
      setActiveTab('summaries');
      return;
    }
    setActiveTab('flow');
    if (issue.sceneId) selectScene(issue.sceneId);
    if (sceneTabs.includes(issue.target as SceneDetailTab)) setSceneTab(issue.target as SceneDetailTab);
  }

  const visibleScenes = filterScenes(chapterScenes, sceneProfiles, sceneFilter);
  function clearInlineError() {
    setInlineError(undefined);
  }

  function keepInlineError(title: string, error: unknown) {
    const message = String((error as Error).message ?? error);
    setInlineError({ title, message });
    Notification.error({ title, content: message });
  }

  function closeSheet(key: string, close: () => void) {
    unsavedGuard.guard(key, close);
  }

  async function refreshAfterDraftApply(draft: GeneratedDraft, appliedDraft?: GeneratedDraft) {
    if (!selectedChapter) return;
    if (draft.targetType === 'chapter_scenes') setSceneIndexRevision((value) => value + 1);
    const appliedIds = ((appliedDraft?.generationMetadata ?? draft.generationMetadata) as { appliedSceneIds?: string[] } | null | undefined)?.appliedSceneIds;
    const preferredSceneId = draft.targetType === 'chapter_scenes' ? appliedIds?.[0] ?? selectedSceneId : selectedSceneId;
    await Promise.all([
      refreshChapters(),
      refreshProfile(selectedChapter.id),
      refreshSelectedChapterScenes(selectedChapter.id, preferredSceneId),
      refreshAllChapterProgress(),
      refreshAiDrafts(),
    ]);
    notifyBookSpiritHappy(projectId);
    if (
      preferredSceneId &&
      (
        draft.targetType === 'scene_version' ||
        draft.targetType === 'scene_plan' ||
        draft.targetType === 'scene_summary' ||
        draft.targetType === 'scene_handoff' ||
        draft.targetType === 'chapter_scenes'
      )
    ) {
      await refreshSelectedSceneDetail(preferredSceneId);
    }
    if (draft.targetType === 'scene_plan') setSceneTab('plan');
    if (draft.targetType === 'scene_version') setSceneTab('version');
    if (draft.targetType === 'scene_summary') setSceneTab('summary');
    if (draft.targetType === 'scene_handoff') setSceneTab('handoff');
    if (draft.targetType === 'chapter_version') {
      if (!latestBody.current?.dirty) replaceBody();
      setActiveTab('body');
    }
    if (draft.targetType === 'chapter_summary') setActiveTab('summaries');
  }

  function openDraftEditorOrStructuredAi(draft: GeneratedDraft) {
    setWritingInput(undefined);
    if (draft.targetType === 'chapter_scenes') {
      setDraftSheetOpen(false);
      setSceneAiMode('chapter_scenes');
      return;
    }
    if (draft.targetType === 'chapter_version' || draft.targetType === 'chapter_summary') {
      setDraftSheetOpen(false);
      setActiveTab(draft.targetType === 'chapter_version' ? 'body' : 'summaries');
      setChapterAiMode(draft.targetType);
      return;
    }
    if (draft.targetType === 'scene_plan') {
      setDraftSheetOpen(false);
      if (draft.targetId && draft.targetId !== selectedSceneId) selectScene(draft.targetId);
      setSceneTab('plan');
      setSceneAiMode('scene_plan');
      return;
    }
    if (draft.targetType === 'scene_version') {
      setDraftSheetOpen(false);
      if (draft.targetId && draft.targetId !== selectedSceneId) selectScene(draft.targetId);
      setSceneTab('version');
      setSceneBodyRecapDialog({ mode: 'scene_version' });
      return;
    }
    if (draft.targetType === 'scene_summary' || draft.targetType === 'scene_handoff') {
      setDraftSheetOpen(false);
      if (draft.targetId && draft.targetId !== selectedSceneId) selectScene(draft.targetId);
      setSceneTab(draft.targetType === 'scene_summary' ? 'summary' : 'handoff');
      setSceneBodyRecapDialog({ mode: 'scene_recap', scope: draft.targetType === 'scene_summary' ? 'summary' : 'handoff' });
      return;
    }
    setEditingAiDraft({ draft, payloadText: safeStringify(draft.payload), textPreview: draft.textPreview ?? '', feedback: draft.feedback ?? '' });
  }

  function handleDraftRegenerateAction(draft: GeneratedDraft) {
    if (
      draft.targetType === 'chapter_scenes' ||
      draft.targetType === 'chapter_version' ||
      draft.targetType === 'chapter_summary' ||
      draft.targetType === 'scene_plan' ||
      draft.targetType === 'scene_version' ||
      draft.targetType === 'scene_summary' ||
      draft.targetType === 'scene_handoff'
    ) {
      openDraftEditorOrStructuredAi(draft);
      return;
    }
    void handleRegenerateAiDraft(draft);
  }

  function handleSuggestionAction(item: NextSuggestion) {
    if (item.kind === 'createScene') {
      if (selectedChapter) setEditingScene({ mode: 'create', chapterId: selectedChapter.id });
      return;
    }
    if (item.kind === 'assembleChapter') {
      setActiveTab('body');
      return;
    }
    if (item.kind === 'rollupSummary') {
      setActiveTab('summaries');
      return;
    }
    if (item.kind === 'chapterComplete') return;
    if (item.sceneId) selectScene(item.sceneId);
    setActiveTab('flow');
    setSceneTab(item.sceneTab);
  }


  async function syncDraftsChanged() {
    await refreshAiDrafts();
    notifyBookSpiritDraftsChanged(projectId);
  }

  return <div className="chapter-workspace spirit-chapter-workspace">
    <section className="spirit-module-head spirit-chapter-hero">
      <div className="spirit-module-head__copy">
        <span className="spirit-module-head__kicker">执笔创作</span>
        <Title heading={3} className="spirit-module-head__title" style={{ margin: 0 }}>章节执笔</Title>
        <Text type="tertiary" className="spirit-module-head__description">选择章节或检索全书场景，整理计划、撰写正文，再补齐摘要和交接，装配成完整章节。</Text>
      </div>
      <Space className="spirit-module-head__actions">
        <Button className="spirit-ai-button" disabled={!selectedChapter || profileLoading}
          onClick={() => {
            setWritingInput(undefined);
            if (activeTab === 'flow' && selectedScene) setSceneBodyRecapDialog({ mode: 'scene_version' });
            else if (activeTab === 'flow' && chapterScenes.length === 0) setSceneAiMode('chapter_scenes');
            else setChapterAiMode('chapter_version');
          }}>请书灵{activeTab === 'flow' && selectedScene ? '起草本场' : activeTab === 'flow' && chapterScenes.length === 0 ? '拆解场景' : '起草正文'}</Button>
        <SpiritPrimaryButton icon={<IconPlus />} onClick={() => setEditingChapter({ mode: 'create' })}>新增章节</SpiritPrimaryButton>
      </Space>
    </section>
    <div className="spirit-module-note">章节旁四个小点依次表示「场景正文 / 摘要 / 交接 / 当前正文」。悬停查看详情，书灵旁注会提示尚需补全的内容。</div>

    {inlineError ? <div role="alert" style={{ marginBottom: 16, padding: 12, border: '1px solid var(--semi-color-danger)', borderRadius: 'var(--spirit-radius-paper)', background: 'var(--semi-color-danger-light-default)' }}>
      <Text strong type="danger">{inlineError.title}</Text>
      <Paragraph style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{inlineError.message}</Paragraph>
    </div> : null}

    {Object.keys(sceneLoadErrors).length > 0 ? <div role="alert"><Text type="danger">场景进度加载失败，未能确认的资料保持未知，不代表缺少正文。</Text><Button onClick={() => selectedChapterId && refreshSelectedChapterScenes(selectedChapterId)}>重试场景进度</Button></div> : null}
    {sceneDetailError ? <div role="alert"><Text type="danger">场景详情加载失败：{sceneDetailError}</Text><Button onClick={() => selectedSceneId && refreshSelectedSceneDetail(selectedSceneId)}>重试场景详情</Button></div> : null}

    <div className="spirit-chapter-layout">
      <aside className="spirit-chapter-nav-card chapter-workspace__chapters">
        <ChapterNavigator chapters={chapters} volumes={volumes} progress={chapterProgress} selectedChapterId={selectedChapterId} selectedSceneId={selectedSceneId} loading={loading} onSelectChapter={selectChapter} onCreateChapter={() => setEditingChapter({ mode: 'create' })} navigatorMode={navigatorMode} onNavigatorModeChange={setNavigatorMode} sceneIndex={sceneIndex} onSelectChapterScene={selectChapterScene} />
      </aside>

      <main className="spirit-chapter-main-card chapter-workspace__main">
        {!selectedChapter ? <EmptyState title="未选择章节" description="从左侧章节导航选择章节，或新增章节。" action={<Button theme="solid" type="primary" icon={<IconPlus />} onClick={() => setEditingChapter({ mode: 'create' })}>新增章节</Button>} /> : profileLoading && !profile ? <Skeleton placeholder={<Skeleton.Paragraph rows={10} />} loading /> : <div ref={mainPanelRef} className="spirit-page-turn">
          <section className="spirit-chapter-head spirit-chapter-paper-head">
            <div className="spirit-chapter-head__title">
              <Title heading={4} className="spirit-serif-heading" style={{ margin: 0 }}>第 {selectedChapter.orderIndex} 章 · {selectedChapter.title.replace(/^第\s*\d+\s*章\s*/, '')}</Title>
              <div className="spirit-writing-progress" aria-label="章节写作进度">
                <ProgressNote label="状态" value={chapterStatusLabel(selectedChapter.status)} tone="open" />
                <ProgressNote label="当前正文" value={currentVersion ? '已装配' : '未装配'} tone={currentVersion ? 'ready' : 'open'} />
                <ProgressNote label="场景正文" value={`${currentProgress?.currentVersionCount ?? 0}/${currentProgress?.sceneCount ?? 0}`} tone={progressTone(currentProgress?.currentVersionCount, currentProgress?.sceneCount)} />
                <ProgressNote label="摘要" value={`${currentProgress?.confirmedSummaryCount ?? 0}/${currentProgress?.sceneCount ?? 0}`} tone={progressTone(currentProgress?.confirmedSummaryCount, currentProgress?.sceneCount)} />
                <ProgressNote label="交接" value={`${currentProgress?.confirmedHandoffCount ?? 0}/${currentProgress?.sceneCount ?? 0}`} tone={progressTone(currentProgress?.confirmedHandoffCount, currentProgress?.sceneCount)} />
              </div>
            </div>
            <Space wrap className="spirit-chapter-tools">
              <Button size="small" theme="borderless" onClick={() => setEditingChapter({ mode: 'edit', chapter: selectedChapter })}>编辑元信息</Button>
              <Popconfirm title="确认删除这个章节？" content="章节会被软删除，并从当前列表移除。" onConfirm={() => handleDeleteChapter(selectedChapter)}><Button size="small" type="danger" theme="borderless">删除</Button></Popconfirm>
            </Space>
          </section>

          <div role="tablist" aria-label="章节详情" className="spirit-chapter-tabs">
            {detailTabs.map((tab) => <button key={tab} id={`chapter-tab-${tab}`} role="tab" aria-selected={activeTab === tab} aria-controls={`chapter-panel-${tab}`} className="spirit-underline-tab" onClick={() => setActiveTab(tab)}>{tabLabel(tab)}</button>)}
          </div>

          <div id={`chapter-panel-${activeTab}`} role="tabpanel" aria-labelledby={`chapter-tab-${activeTab}`}>
          {activeTab === 'flow' ? <WritingFlowPanel
            projectId={projectId} chapterId={selectedChapter.id}
            loading={progressLoading}
            scenes={visibleScenes}
            allScenes={chapterScenes}
            profiles={sceneProfiles}
            selectedScene={selectedScene}
            selectedSceneProfile={selectedSceneProfile}
            sceneTab={sceneTab}
            setSceneTab={setSceneTab}
            sceneFilter={sceneFilter}
            setSceneFilter={setSceneFilter}
            plans={scenePlans}
            versions={sceneVersions}
            summaries={sceneSummaries}
            handoffs={sceneHandoffs}
            inlineEditor={editingSceneResource ? <ChapterInlineEditor key={editingSceneResource.formKey}
              title={`${editingSceneResource.mode === 'create' ? '新增' : '编辑'}${resourceTitle[editingSceneResource.kind]}`}
              dirty={unsavedGuard.isDirty('scene-resource')} saving={saving} error={resourceSaveError}
              onSave={saveSceneResource} onClose={closeInlineResource}>
              <SceneResourceForm editing={editingSceneResource} formApiSetter={setResourceFormApi}
                currentVersionId={editingSceneResource.currentVersionId}
                sceneVersionOptions={sceneVersions.map(version => ({ value: version.id, label: versionLabel(version) }))}
                sceneOptions={sceneOptions} onDirty={() => {
                  setResourceSaveError(undefined); unsavedGuard.markDirty('scene-resource');
                  setEditingSceneResource(current => current ? { ...current } : current);
                }} />
            </ChapterInlineEditor> : undefined}
            stampedResourceId={stampedSceneResourceId}
            hasPendingBreakdownDraft={Boolean(pendingChapterScenesDraft)}
            hasPendingScenePlanDraft={Boolean(pendingScenePlanDraft)}
            hasPendingSceneVersionDraft={Boolean(pendingSceneVersionDraft)}
            hasPendingSceneSummaryDraft={Boolean(pendingSceneSummaryDraft)}
            hasPendingSceneHandoffDraft={Boolean(pendingSceneHandoffDraft)}
            onAiBreakdownChapter={() => setSceneAiMode('chapter_scenes')}
            onAiGenerateScenePlan={() => setSceneAiMode('scene_plan')}
            onAiGenerateSceneVersion={() => { setWritingInput(undefined); setSceneBodyRecapDialog({ mode: 'scene_version' }); }}
            onAiGenerateSceneRecap={(scope) => { setWritingInput(undefined); setSceneBodyRecapDialog({ mode: 'scene_recap', scope }); }}
            onSelectScene={selectScene}
            onCreateScene={() => { if (selectedChapter) setEditingScene({ mode: 'create', chapterId: selectedChapter.id }); }}
            onEditScene={(scene) => setEditingScene({ mode: 'edit', scene, chapterId: scene.chapterId })}
            onDeleteScene={handleDeleteScene}
            onCreateResource={(kind) => { setResourceSaveError(undefined); if (selectedScene) setEditingSceneResource({ kind, mode: 'create', sceneId: selectedScene.id, currentVersionId: selectedSceneProfile?.scene.currentVersionId, formKey: `resource-${++editorSequence.current}` }); }}
            onEditResource={(kind, item) => {
              if (!selectedScene) return;
              setResourceSaveError(undefined);
              const editing = { kind, mode: 'edit' as const, item, sceneId: selectedScene.id, currentVersionId: selectedSceneProfile?.scene.currentVersionId };
              setEditingSceneResource(kind === 'version' ? { ...editing, mode: 'create',
                initialValues: { ...resourceInitialValues(editing), source: 'user', basedOnVersionId: item.id, changeSummary: '', wordCount: undefined, setCurrent: true },
                formKey: `resource-${++editorSequence.current}` } : { ...editing, formKey: `resource-${++editorSequence.current}` });
            }}
            onDeleteResource={handleResourceDelete}
            onActivateResource={handleActivateSceneResource}
            onLifecycle={async (kind, item, action) => {
              const ok = await handleResourceLifecycle(kind, item, action);
              if (ok && action === 'confirm') setStampedSceneResourceId(item.id);
            }}
          /> : null}
          {activeTab === 'body' ? <ChapterBodyPanel projectId={projectId} chapterId={selectedChapter.id} content={draftContent} setContent={(content) => editBody({ content })} changeSummary={draftSummary} setChangeSummary={(summary) => editBody({ summary })} saveAndActivate={saveAndActivate} setSaveAndActivate={setSaveAndActivate} saving={savingVersion} onSave={() => handleSaveVersion(saveAndActivate)} currentVersion={currentVersion} includeSceneTitles={includeSceneTitles} setIncludeSceneTitles={setIncludeSceneTitles} assembleActivate={assembleActivate} setAssembleActivate={setAssembleActivate} assembling={assembling} onAssemble={handleAssembleFromScenes} hardBlockerCount={currentProgress?.hardBlockers.length ?? 0} hasPendingChapterVersionDraft={Boolean(pendingChapterVersionDraft)} hasPendingChapterSummaryDraft={Boolean(pendingChapterSummaryDraft)} onOpenChapterVersionAi={(input) => { setWritingInput(input); setChapterAiMode('chapter_version'); }} onOpenChapterSummaryAi={(input) => { setWritingInput(input); setChapterAiMode('chapter_summary'); }} /> : null}
          {activeTab === 'summaries' ? editingSummary ? <ChapterInlineEditor key={editingSummary.formKey}
            title={editingSummary.mode === 'create' ? '新增章节摘要' : '编辑章节摘要'}
            dirty={unsavedGuard.isDirty('summary')} saving={summarySaving} error={inlineError}
            onSave={saveSummary} onClose={closeInlineSummary}>
            <ChapterSummaryForm editing={editingSummary} setFormApi={setSummaryFormApi} onDirty={markSummaryDirty} />
          </ChapterInlineEditor> : <ChapterSummaryPanel summaries={profile?.summaries ?? []} currentSummary={profile?.currentSummary} currentVersionId={profile?.chapter.currentVersionId ?? selectedChapter.currentVersionId} rollingUp={rollingUpSummary} stampedSummaryId={stampedSummaryId} hasPendingSummaryDraft={Boolean(pendingChapterSummaryDraft)} onOpenSummaryAi={() => { setWritingInput(undefined); setChapterAiMode('chapter_summary'); }} onCreate={() => { clearInlineError(); setEditingSummary({ mode: 'create', chapterId: selectedChapter.id, currentVersionId: selectedChapter.currentVersionId, formKey: `summary-${++editorSequence.current}` }); }} onEdit={(summary) => { clearInlineError(); setEditingSummary({ mode: 'edit', summary, chapterId: selectedChapter.id, formKey: `summary-${++editorSequence.current}` }); }} onAction={async (summary, action) => {
            const ok = await handleSummaryAction(summary, action);
            if (ok && action === 'confirm') setStampedSummaryId(summary.id);
          }} onRollup={handleRollupSummaryFromScenes} /> : null}
          {activeTab === 'versions' ? <ChapterVersionPanel versions={profile?.versions ?? []} currentVersionId={profile?.chapter.currentVersionId ?? selectedChapter.currentVersionId} onPreview={handlePreviewVersion} onActivate={handleActivateVersion} /> : null}
          {activeTab === 'overview' ? <ChapterOverviewPanel chapter={selectedChapter} profile={profile} progress={currentProgress} onAssemble={handleAssembleFromScenes} includeSceneTitles={includeSceneTitles} setIncludeSceneTitles={setIncludeSceneTitles} assembleActivate={assembleActivate} setAssembleActivate={setAssembleActivate} assembling={assembling} /> : null}
          </div>
        </div>}
      </main>

      <aside className="spirit-chapter-aside">
        <AiDraftEntry drafts={relevantAiDrafts} loading={aiDraftsLoading} onOpen={() => setDraftSheetOpen(true)} />
        <ContextPanel chapter={selectedChapter} profile={profile} progress={currentProgress} onIssueClick={focusIssue} onSuggestionClick={handleSuggestionAction} />
      </aside>
    </div>

    <EditorDialog title={editingChapter?.mode === 'create' ? '新增章节' : '编辑章节'} visible={Boolean(editingChapter)} onCancel={() => closeSheet('chapter', () => setEditingChapter(undefined))} size="standard" footer={<SheetFooter onCancel={() => closeSheet('chapter', () => setEditingChapter(undefined))} onSave={saveChapter} saving={saving} />}>
      {editingChapter ? <Form disabled={saving} key={editingChapter.mode === 'create' ? 'new-chapter' : editingChapter.chapter.id} initValues={editingChapter.mode === 'create' ? { status: 'draft', orderIndex: nextOrderIndex } : editingChapter.chapter} getFormApi={setFormApi} labelPosition="top" onValueChange={() => unsavedGuard.markDirty('chapter')}>
        <Form.Input field="title" label="章节标题" rules={[{ required: true, message: '请填写章节标题' }]} />
        <Form.Input field="plannedTitle" label="计划标题" />
        <Form.TextArea field="goal" label="章节目标" autosize={{ minRows: 3, maxRows: 8 }} />
        <div className="spirit-form-grid">
          <Form.InputNumber field="orderIndex" label="排序" style={{ width: '100%' }} />
          <Form.Select field="status" label="状态" style={{ width: '100%' }}>{chapterStatusOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
        </div>
      </Form> : null}
    </EditorDialog>

    <EditorDialog title={editingScene?.mode === 'create' ? '新增本章场景' : '编辑场景基础信息'} visible={Boolean(editingScene)} onCancel={() => closeSheet('scene', () => setEditingScene(undefined))} size="standard" footer={<SheetFooter onCancel={() => closeSheet('scene', () => setEditingScene(undefined))} onSave={saveScene} saving={saving} />}>
      {editingScene ? <Form disabled={saving} key={editingScene.mode === 'create' ? `new-scene-${selectedChapterId}` : editingScene.scene.id} initValues={editingScene.mode === 'create' ? { status: 'planned', orderIndex: nextSceneOrderIndex } : editingScene.scene} getFormApi={setSceneFormApi} labelPosition="top" onValueChange={() => unsavedGuard.markDirty('scene')}>
        <Form.Input field="title" label="场景标题" />
        <Form.TextArea field="goal" label="场景目标" autosize={{ minRows: 3, maxRows: 8 }} />
        <div className="spirit-form-grid">
          <Form.InputNumber field="orderIndex" label="排序" style={{ width: '100%' }} />
          <Form.Select field="status" label="状态" style={{ width: '100%' }}>{sceneStatusOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
        </div>
        <Form.Input field="storyTimeLabel" label="故事时间" />
        <div className="spirit-form-grid">
          <Form.Select field="povCharacterId" label="POV 人物" showClear style={{ width: '100%' }}>{characterOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
          <Form.Select field="primaryLocationId" label="主要地点" showClear style={{ width: '100%' }}>{locationOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
        </div>
      </Form> : null}
    </EditorDialog>

    <EditorDialog title="AI 草稿/建议" visible={draftSheetOpen} onCancel={() => setDraftSheetOpen(false)} size="reading">
      <AiDraftPanel drafts={relevantAiDrafts} loading={aiDraftsLoading} busy={draftActionBusy} activate={applyDraftActivate} setActivate={setApplyDraftActivate} onApply={handleApplyAiDraft} onEdit={openDraftEditorOrStructuredAi} onDiscard={handleDiscardAiDraft} onRegenerate={handleDraftRegenerateAction} />
    </EditorDialog>

    {selectedChapter && sceneAiMode ? (
      <ChapterSceneAiDialog
        visible
        mode={sceneAiMode}
        projectId={projectId}
        chapter={selectedChapter}
        scene={selectedScene}
        existingSceneCount={chapterScenes.length}
        hasCurrentPlan={Boolean(selectedSceneProfile?.currentPlan)}
        currentPlan={selectedSceneProfile?.currentPlan}
        pendingDraft={sceneAiMode === 'chapter_scenes' ? pendingChapterScenesDraft : pendingScenePlanDraft}
        characterOptions={characterOptions}
        locationOptions={locationOptions}
        onClose={() => setSceneAiMode(undefined)}
        onDraftsChanged={syncDraftsChanged}
        onApplied={refreshAfterDraftApply}
      />
    ) : null}

    {selectedChapter && selectedScene && sceneBodyRecapDialog ? (
      <ChapterSceneBodyRecapDialog
        writingInput={writingInput}
        visible
        request={sceneBodyRecapDialog}
        projectId={projectId}
        chapter={selectedChapter}
        scene={selectedScene}
        hasCurrentPlan={Boolean(selectedSceneProfile?.currentPlan)}
        currentVersion={selectedSceneProfile?.currentVersion}
        pendingVersionDraft={pendingSceneVersionDraft}
        pendingSummaryDraft={pendingSceneSummaryDraft}
        pendingHandoffDraft={pendingSceneHandoffDraft}
        onClose={() => { setWritingInput(undefined); setSceneBodyRecapDialog(undefined); }}
        onSwitchRequest={(next) => { setWritingInput(undefined); setSceneBodyRecapDialog(next); }}
        onDraftsChanged={syncDraftsChanged}
        onApplied={refreshAfterDraftApply}
      />
    ) : null}

    {selectedChapter && chapterAiMode ? (
      <ChapterChapterAiDialog
        writingInput={writingInput}
        visible
        mode={chapterAiMode}
        projectId={projectId}
        chapter={selectedChapter}
        currentVersion={currentVersion}
        confirmedSceneSummaryCount={currentProgress?.confirmedSummaryCount ?? 0}
        hasDirtyBody={hasDirtyBody}
        pendingVersionDraft={pendingChapterVersionDraft}
        pendingSummaryDraft={pendingChapterSummaryDraft}
        onClose={() => { setWritingInput(undefined); setChapterAiMode(undefined); }}
        onSwitchMode={(next) => { setWritingInput(undefined); setChapterAiMode(next); }}
        onDraftsChanged={syncDraftsChanged}
        onApplied={refreshAfterDraftApply}
      />
    ) : null}

    <EditorDialog title="编辑 AI 草稿/建议" visible={Boolean(editingAiDraft)} onCancel={() => closeSheet('ai-draft', () => setEditingAiDraft(undefined))} size="reading" footer={<SheetFooter onCancel={() => closeSheet('ai-draft', () => setEditingAiDraft(undefined))} onSave={saveAiDraftEdit} saving={Boolean(draftActionBusy && editingAiDraft?.draft.id === draftActionBusy.draftId && draftActionBusy.action === 'edit')} />}>
      {editingAiDraft ? <div style={{ display: 'grid', gap: 14 }}>
        <Text type="tertiary">只能编辑 pending 草稿的 payload、展示预览和反馈；状态、归属和应用目标由系统控制。</Text>
        <div>
          <label htmlFor="ai-draft-preview" style={fieldLabelStyle}>预览文案</label>
          <textarea id="ai-draft-preview" value={editingAiDraft.textPreview} onChange={(event) => { setEditingAiDraft({ ...editingAiDraft, textPreview: event.target.value }); unsavedGuard.markDirty('ai-draft'); }} style={textareaStyle('18vh')} />
        </div>
        <div>
          <label htmlFor="ai-draft-payload" style={fieldLabelStyle}>Payload JSON</label>
          <Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 6 }}>应用时会按 targetType 解释。chapter_version/scene_version 需要 payload.content，chapter_summary 需要 payload.summary。</Text>
          <textarea id="ai-draft-payload" value={editingAiDraft.payloadText} onChange={(event) => { setEditingAiDraft({ ...editingAiDraft, payloadText: event.target.value }); unsavedGuard.markDirty('ai-draft'); }} style={textareaStyle('42vh')} />
        </div>
        <div>
          <label htmlFor="ai-draft-feedback" style={fieldLabelStyle}>反馈（用于后续重生成）</label>
          <textarea id="ai-draft-feedback" value={editingAiDraft.feedback} onChange={(event) => { setEditingAiDraft({ ...editingAiDraft, feedback: event.target.value }); unsavedGuard.markDirty('ai-draft'); }} style={textareaStyle('16vh')} />
        </div>
      </div> : null}
    </EditorDialog>

  </div>;
}

function tabLabel(tab: DetailTab) {
  if (tab === 'flow') return '写作流';
  if (tab === 'body') return '章节正文';
  if (tab === 'summaries') return '章节摘要';
  if (tab === 'versions') return '版本记录';
  return '概览';
}

function chapterStatusLabel(status: string) {
  return ({ done: '已收束', reviewing: '审阅中', draft: '草稿中', generating: '生成中', archived: '已归档' } as Record<string, string>)[status] ?? status;
}

function progressTone(done = 0, total = 0): 'ready' | 'open' | 'missing' {
  if (total === 0) return 'open';
  if (done >= total) return 'ready';
  if (done > 0) return 'open';
  return 'missing';
}

function ProgressNote({ label, value, tone }: { label: string; value: string; tone: 'ready' | 'open' | 'missing' }) {
  return <span className={`spirit-writing-progress__item is-${tone}`}><span>{label}</span><b>{value}</b></span>;
}
