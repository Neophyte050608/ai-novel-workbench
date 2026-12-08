import './chapterWorkspace.css';
import '../../shared/ui/workbench/workbenchShell.css';
import { ChapterHeader, ChapterNavigator, type ChapterNavigatorMode } from './ChapterNavigator';
import { ChapterBodyEditorPane, type ChapterBodyEditorHandle } from './ChapterBodyEditorPane';
import { WritingFlowPanel } from './ChapterFlowPanel';
import { ChapterSummaryPanel } from './ChapterSummaryPanel';
import { ChapterVersionPanel } from './ChapterVersionPanel';
import { AiDraftEntry, ContextPanel } from './ChapterContextPanel';
import type { SceneAiMode } from './ChapterSceneAiDialog';
import type { SceneBodyRecapDialogRequest } from './ChapterSceneBodyRecapDialog';
import type { ChapterAiDialogMode } from './ChapterChapterAiDialog';
import { SceneResourceForm } from './SceneResourceForm';
import { InlinePaperEditor as ChapterInlineEditor } from '../../shared/ui/workbench/InlinePaperEditor';
import { ChapterSummaryForm } from './ChapterSummaryForm';
import { EmptyState, ChapterMetadataDialog, ChapterDraftDialogs, ChapterWorkspaceHero } from './ChapterWorkspaceParts';
import { versionLabel } from './chapterDisplay';
import { useChapterWorkspaceReads, useChapterSelection, useChapterMetadataSession } from './hooks/useChapterWorkspaceReads';
import { useChapterSceneResources } from './hooks/useChapterSceneResources';
import { useChapterSummarySession } from './hooks/useChapterSummarySession';
import { useProjectSceneIndex } from './hooks/useProjectSceneIndex';
import { resolveDraftDialogTarget } from './writingDraftRouting';
import { useWritingDraftReview, useWritingContext, useWritingDraftSync } from './hooks/useWritingDraftReview';
import { filterScenes, safeStringify, resourceInitialValues } from './writingModels';
import type { DetailTab, SceneDetailTab, SceneResourceKind, NextSuggestion } from './writingModels';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Notification, Skeleton, Typography } from '@douyinfe/semi-ui';
import { IconPlus } from '@douyinfe/semi-icons';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import { readInitialNovelLocation } from '../../shared/navigation/workspaceLocation';
import { replayPageTurn } from '../../shared/ui/book-spirit';
import {
  type BookSpiritWritingInput,
} from '../../shared/book-spirit/bookSpiritBus';

import type { GeneratedDraft } from '../ai-drafts/types';
import type { Scene } from './sceneTypes';
import type { Chapter } from './types';

const { Text, Paragraph } = Typography;
type EditingChapterState = { mode: 'create' } | { mode: 'edit'; chapter: Chapter };
type EditingSceneState = { mode: 'create'; chapterId: string } | { mode: 'edit'; chapterId: string; scene: Scene };

const resourceTitle: Record<SceneResourceKind, string> = { plan: '场景计划', version: '场景正文版本', summary: '场景摘要', handoff: '场景交接' };


export function ChapterWorkspace({ projectId, onChaptersChanged }: { projectId: string; onChaptersChanged?: () => void | Promise<void> }) {
  const initialLocation = useMemo(() => readInitialNovelLocation(), []);
  const initialMatchesProject = initialLocation.projectId === projectId;
  const [selectedChapterId, setSelectedChapterId] = useState<string | undefined>(() => initialMatchesProject ? initialLocation.chapterId : undefined);
  const selectionScope = useMemo(() => ({ projectId, id: selectedChapterId }), [projectId, selectedChapterId]);
  const chapterScope = useRef<typeof selectionScope>({ projectId, id: undefined });
  const [activeTab, setActiveTabLocal] = useState<DetailTab>(() => initialMatchesProject ? initialLocation.chapterTab ?? 'flow' : 'flow');
  const [sceneTab, setSceneTabLocal] = useState<SceneDetailTab>(() => initialMatchesProject ? initialLocation.sceneTab ?? 'plan' : 'plan');
  function closeInlineResource() {
    unsavedGuard.resetDirty('scene-resource');
    setEditingSceneResource(undefined);
  }
  function closeInlineSummary() {
    unsavedGuard.resetDirty('summary');
    setEditingSummary(undefined);
  }
  const [selectedSceneId, setSelectedSceneId] = useState<string | undefined>(() => initialMatchesProject ? initialLocation.sceneId : undefined);
  const [navigatorMode, setNavigatorMode] = useState<ChapterNavigatorMode>('chapters');
  const [sceneIndexRevision, setSceneIndexRevision] = useState(0);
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
  const { setActiveTab, setSceneTab, selectScene, selectChapter, selectChapterScene, focusIssue } = useChapterSelection({
    activeTab, sceneTab, selectedChapterId, selectedSceneId, unsavedGuard,
    setActiveTabLocal, setSceneTabLocal, setSelectedChapterId, setSelectedSceneId, setSceneFilter,
    closeInlineResource, closeInlineSummary,
  });
  const bodyEditor = useRef<ChapterBodyEditorHandle>(null);
  const hasDirtyBody = bodyEditor.current?.hasDirtyBody() ?? false;
  const { modal, setModal, aiDrafts, aiDraftsLoading, setDraftSheetOpen, setEditingAiDraft, draftActionBusy, applyDraftActivate, setApplyDraftActivate, refreshAiDrafts, handleApplyAiDraft, handleDiscardAiDraft, saveAiDraftEdit, handleRegenerateAiDraft } = useWritingDraftReview(projectId, unsavedGuard, refreshAfterDraftApply);
  const sceneAiMode = modal?.kind === 'sceneAi' ? modal.mode : undefined;
  const chapterAiMode = modal?.kind === 'chapterAi' ? modal.mode : undefined;
  const sceneBodyRecapDialog = modal?.kind === 'recap' ? modal.request : undefined;
  const setEditingChapter: React.Dispatch<React.SetStateAction<EditingChapterState | undefined>> = update => setModal(current => {
    const next = typeof update === 'function' ? update(current?.kind === 'chapter' ? current.state : undefined) : update;
    return next ? { kind: 'chapter', state: next } : current?.kind === 'chapter' ? undefined : current;
  });
  const setEditingScene: React.Dispatch<React.SetStateAction<EditingSceneState | undefined>> = update => setModal(current => {
    const next = typeof update === 'function' ? update(current?.kind === 'scene' ? current.state : undefined) : update;
    return next ? { kind: 'scene', state: next } : current?.kind === 'scene' ? undefined : current;
  });
  const setSceneAiMode = (mode?: SceneAiMode) => setModal(current => mode ? { kind: 'sceneAi', mode } : current?.kind === 'sceneAi' ? undefined : current);
  const setChapterAiMode = (mode?: ChapterAiDialogMode) => setModal(current => mode ? { kind: 'chapterAi', mode } : current?.kind === 'chapterAi' ? undefined : current);
  const setSceneBodyRecapDialog = (request?: SceneBodyRecapDialogRequest) => setModal(current => request ? { kind: 'recap', request } : current?.kind === 'recap' ? undefined : current);

  const {
    list: { chapters, volumes, loading, selectedChapter, chapterProgress },
    detail: { profile, profileLoading, progressLoading, chapterScenes, sceneProfiles, sceneLoadErrors, readError },
    catalogs: { characters, locations },
    actions: { refreshChapters, refreshProfile, refreshSelectedChapterScenes, refreshAllChapterProgress, resetSelection, setSceneProfiles },
  } = useChapterWorkspaceReads({ projectId, selectedChapterId, chapterScope, selectedSceneRef, setSelectedChapterId, setSelectedSceneId, hasDirtyBody: () => Boolean(bodyEditor.current?.hasDirtyBody()) });
  const sceneIndex = useProjectSceneIndex({ projectId, chapters, chaptersLoading: loading, enabled: navigatorMode === 'scenes', revision: sceneIndexRevision });
  const currentVersion = profile?.currentVersion;
  const currentProgress = selectedChapterId ? chapterProgress[selectedChapterId] : undefined;
  const { saving, setSaving, setFormApi, saveMetadata, removeChapter: handleDeleteChapter, removeScene: handleDeleteScene } = useChapterMetadataSession({
    projectId, chapterScope, selectedSceneRef, modal, setModal, selectedChapter, setSelectedChapterId, unsavedGuard,
    hasDirtyBody: () => Boolean(bodyEditor.current?.hasDirtyBody()), refreshChapters, refreshAfterSceneChange, onChaptersChanged,
  });

  const { editingSummary, setEditingSummary, summarySaving, setSummaryFormApi, rollingUpSummary, saveSummary, markSummaryDirty, handleSummaryAction, handleRollupSummaryFromScenes } = useChapterSummarySession({ projectId, selectedChapter, chapterScope, unsavedGuard, clearInlineError, keepInlineError, refreshProfile, setActiveTab });
  const selectedScene = useMemo(() => chapterScenes.find((scene) => scene.id === selectedSceneId), [chapterScenes, selectedSceneId]);
  const { selectedSceneProfile, sceneDetailError, scenePlans, sceneVersions, sceneSummaries, sceneHandoffs, editingSceneResource, setEditingSceneResource, setResourceFormApi, resourceSaveError, setResourceSaveError, refreshSelectedSceneDetail, saveSceneResource, handleResourceDelete, handleResourceLifecycle, handleActivateSceneResource } = useChapterSceneResources({ projectId, selectedChapterId, selectedSceneId, selectedScene, sceneProfiles, chapterScope, selectedSceneRef, unsavedGuard, setSaving, onProfileLoaded: (id, profile) => setSceneProfiles((current) => ({ ...current, [id]: profile })), refreshAfterSceneChange, activeTab: sceneTab, enabled: activeTab === 'flow' });
  const draftSync = useWritingDraftSync({
    projectId, chapter: selectedChapter, sceneId: selectedSceneId, bodyEditor, setIndexRevision: setSceneIndexRevision,
    refreshChapters, refreshProfile, refreshScenes: refreshSelectedChapterScenes, refreshProgress: refreshAllChapterProgress,
    refreshAiDrafts, refreshScene: refreshSelectedSceneDetail, setSceneTab, setActiveTab,
  });
  useLayoutEffect(() => {
    chapterScope.current = selectionScope;
    setInlineError(undefined);
    resetSelection();
    setModal(undefined);
    setWritingInput(undefined);
    setSaving(false);
    return () => { chapterScope.current = { projectId: selectionScope.projectId, id: undefined }; };
  }, [selectionScope, resetSelection, setModal, setSaving]);


  const nextOrderIndex = useMemo(() => chapters.reduce((max, chapter) => Math.max(max, chapter.orderIndex), -1) + 1, [chapters]);
  const nextSceneOrderIndex = useMemo(() => chapterScenes.reduce((max, scene) => Math.max(max, scene.orderIndex), -1) + 1, [chapterScenes]);
  const sceneOptions = useMemo(() => chapterScenes.map((scene) => ({ value: scene.id, label: scene.title || `场景 #${scene.orderIndex}` })), [chapterScenes]);
  const characterOptions = useMemo(() => characters.map((character) => ({ value: character.id, label: character.name })), [characters]);
  const locationOptions = useMemo(() => locations.map((location) => ({ value: location.id, label: location.name })), [locations]);
  const [writingInput, setWritingInput] = useState<BookSpiritWritingInput>();
  const { pending, relevant: relevantAiDrafts } = useWritingContext({
    projectId, chapter: selectedChapter, scene: selectedScene, sceneProfile: selectedSceneProfile, currentVersion,
    sceneCount: chapterScenes.length, planCount: scenePlans.length, versionCount: sceneVersions.length,
    summaryCount: sceneSummaries.length, handoffCount: sceneHandoffs.length, aiDrafts, setModal, setWritingInput,
    selectChapter, selectScene, selectChapterScene, setActiveTab, setSceneTab,
  });
  const pendingChapterScenesDraft = pending.chapter_scenes, pendingChapterVersionDraft = pending.chapter_version;
  const pendingChapterSummaryDraft = pending.chapter_summary, pendingScenePlanDraft = pending.scene_plan;
  const pendingSceneVersionDraft = pending.scene_version, pendingSceneSummaryDraft = pending.scene_summary;
  const pendingSceneHandoffDraft = pending.scene_handoff;

  useEffect(() => {
    if (!mainPanelRef.current || !selectedChapterId || turnedChapter.current === selectedChapterId) return;
    turnedChapter.current = selectedChapterId;
    return replayPageTurn(mainPanelRef.current);
  }, [selectedChapterId, profileLoading]);


  async function refreshAfterSceneChange(preferredSceneId?: string) {
    if (!selectedChapter) return;
    setSceneIndexRevision((value) => value + 1);
    await Promise.all([refreshProfile(selectedChapter.id), refreshSelectedChapterScenes(selectedChapter.id, preferredSceneId), refreshAllChapterProgress(), refreshAiDrafts()]);
    if (preferredSceneId) await refreshSelectedSceneDetail(preferredSceneId);
  }


  const visibleScenes = useMemo(() => filterScenes(chapterScenes, sceneProfiles, sceneFilter), [chapterScenes, sceneProfiles, sceneFilter]);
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
    await draftSync.refreshAfterDraftApply(draft, appliedDraft);
  }

  function openDraftEditorOrStructuredAi(draft: GeneratedDraft) {
    setWritingInput(undefined);
    const target = resolveDraftDialogTarget(draft, { selectedSceneId });
    if (target) {
      if (target.sceneId && !selectScene(target.sceneId)) return;
      if (!setActiveTab(target.activeTab) || (target.sceneTab && !setSceneTab(target.sceneTab))) return;
      setDraftSheetOpen(false);
      setSceneAiMode(target.sceneAiMode);
      setChapterAiMode(target.chapterAiMode);
      setSceneBodyRecapDialog(target.sceneBodyRecapRequest);
      return;
    }
    setEditingAiDraft({ draft, payloadText: safeStringify(draft.payload), textPreview: draft.textPreview ?? '', feedback: draft.feedback ?? '' });
  }

  function handleDraftRegenerateAction(draft: GeneratedDraft) {
    if (resolveDraftDialogTarget(draft)) {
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


  const syncDraftsChanged = draftSync.syncDraftsChanged;

  return <div className="chapter-workspace spirit-chapter-workspace">
    <ChapterWorkspaceHero disabled={!selectedChapter || profileLoading}
      actionLabel={activeTab === 'flow' && selectedScene ? '起草本场' : activeTab === 'flow' && chapterScenes.length === 0 ? '拆解场景' : '起草正文'}
      onAi={() => {
        setWritingInput(undefined);
        if (activeTab === 'flow' && selectedScene) setSceneBodyRecapDialog({ mode: 'scene_version' });
        else if (activeTab === 'flow' && chapterScenes.length === 0) setSceneAiMode('chapter_scenes');
        else setChapterAiMode('chapter_version');
      }} onCreate={() => setEditingChapter({ mode: 'create' })} />

    {inlineError ? <div role="alert" style={{ marginBottom: 16, padding: 12, border: '1px solid var(--semi-color-danger)', borderRadius: 'var(--spirit-radius-paper)', background: 'var(--semi-color-danger-light-default)' }}>
      <Text strong type="danger">{inlineError.title}</Text>
      <Paragraph style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{inlineError.message}</Paragraph>
    </div> : null}

    {readError && <div role="alert"><Text type="danger">章节读取失败：{readError}</Text><Button onClick={() => Promise.all([refreshChapters(), selectedChapterId && refreshProfile(selectedChapterId)])}>重试章节读取</Button></div>}
    {Object.keys(sceneLoadErrors).length > 0 ? <div role="alert"><Text type="danger">场景进度加载失败，未能确认的资料保持未知，不代表缺少正文。</Text><Button onClick={() => selectedChapterId && refreshSelectedChapterScenes(selectedChapterId)}>重试场景进度</Button></div> : null}
    {sceneDetailError ? <div role="alert"><Text type="danger">场景详情加载失败：{sceneDetailError}</Text><Button onClick={() => selectedSceneId && refreshSelectedSceneDetail(selectedSceneId)}>重试场景详情</Button></div> : null}

    <div className="spirit-chapter-layout">
      <aside className="spirit-chapter-nav-card chapter-workspace__chapters">
        <ChapterNavigator chapters={chapters} volumes={volumes} progress={chapterProgress} selectedChapterId={selectedChapterId} selectedSceneId={selectedSceneId} loading={loading} onSelectChapter={selectChapter} onCreateChapter={() => setEditingChapter({ mode: 'create' })} navigatorMode={navigatorMode} onNavigatorModeChange={setNavigatorMode} sceneIndex={sceneIndex} onSelectChapterScene={selectChapterScene} />
      </aside>

      <main className="spirit-chapter-main-card chapter-workspace__main">
        {!selectedChapter ? <EmptyState title="未选择章节" description="从左侧章节导航选择章节，或新增章节。" action={<Button theme="solid" type="primary" icon={<IconPlus />} onClick={() => setEditingChapter({ mode: 'create' })}>新增章节</Button>} /> : profileLoading && !profile ? <Skeleton placeholder={<Skeleton.Paragraph rows={10} />} loading /> : <div ref={mainPanelRef} className="spirit-page-turn">
          <ChapterHeader chapter={selectedChapter} hasVersion={Boolean(currentVersion)} progress={currentProgress}
            onEdit={() => setEditingChapter({ mode: 'edit', chapter: selectedChapter })}
            onDelete={() => handleDeleteChapter(selectedChapter)} tab={activeTab} onTabChange={setActiveTab} />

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
          <ChapterBodyEditorPane ref={bodyEditor} projectId={projectId} selectedChapter={selectedChapter} profile={profile}
            profileLoading={profileLoading} chapterScope={chapterScope} currentProgress={currentProgress} activeTab={activeTab}
            refreshChapters={refreshChapters} refreshProfile={refreshProfile} setActiveTab={setActiveTab}
            clearInlineError={clearInlineError} keepInlineError={keepInlineError}
            hasPendingVersion={Boolean(pendingChapterVersionDraft)} hasPendingSummary={Boolean(pendingChapterSummaryDraft)}
            onVersionAi={input => { setWritingInput(input); setChapterAiMode('chapter_version'); }}
            onSummaryAi={input => { setWritingInput(input); setChapterAiMode('chapter_summary'); }} />
          {activeTab === 'summaries' ? editingSummary ? <ChapterInlineEditor key={editingSummary.formKey}
            title={editingSummary.mode === 'create' ? '新增章节摘要' : '编辑章节摘要'}
            dirty={unsavedGuard.isDirty('summary')} saving={summarySaving} error={inlineError}
            onSave={saveSummary} onClose={closeInlineSummary}>
            <ChapterSummaryForm editing={editingSummary} setFormApi={setSummaryFormApi} onDirty={markSummaryDirty} />
          </ChapterInlineEditor> : <ChapterSummaryPanel summaries={profile?.summaries ?? []} currentSummary={profile?.currentSummary} currentVersionId={profile?.chapter.currentVersionId ?? selectedChapter.currentVersionId} rollingUp={rollingUpSummary} stampedSummaryId={stampedSummaryId} hasPendingSummaryDraft={Boolean(pendingChapterSummaryDraft)} onOpenSummaryAi={() => { setWritingInput(undefined); setChapterAiMode('chapter_summary'); }} onCreate={() => { clearInlineError(); setEditingSummary({ mode: 'create', chapterId: selectedChapter.id, currentVersionId: selectedChapter.currentVersionId, formKey: `summary-${++editorSequence.current}` }); }} onEdit={(summary) => { clearInlineError(); setEditingSummary({ mode: 'edit', summary, chapterId: selectedChapter.id, formKey: `summary-${++editorSequence.current}` }); }} onAction={async (summary, action) => {
            const ok = await handleSummaryAction(summary, action);
            if (ok && action === 'confirm') setStampedSummaryId(summary.id);
          }} onRollup={handleRollupSummaryFromScenes} /> : null}
          {activeTab === 'versions' ? <ChapterVersionPanel versions={profile?.versions ?? []} currentVersionId={profile?.chapter.currentVersionId ?? selectedChapter.currentVersionId} onPreview={version => bodyEditor.current?.previewVersion(version)} onActivate={version => bodyEditor.current?.activateVersion(version)} /> : null}
          </div>
        </div>}
      </main>

      <aside className="spirit-chapter-aside">
        <AiDraftEntry drafts={relevantAiDrafts} loading={aiDraftsLoading} onOpen={() => setDraftSheetOpen(true)} />
        <ContextPanel chapter={selectedChapter} profile={profile} progress={currentProgress} onIssueClick={focusIssue} onSuggestionClick={handleSuggestionAction} />
      </aside>
    </div>

    <ChapterMetadataDialog modal={modal?.kind === 'chapter' || modal?.kind === 'scene' ? modal : undefined}
      saving={saving} onClose={() => closeSheet(modal?.kind ?? 'chapter', () => setModal(undefined))}
      onSave={saveMetadata} setFormApi={setFormApi}
      orderIndex={modal?.kind === 'scene' ? nextSceneOrderIndex : nextOrderIndex}
      characters={characterOptions} locations={locationOptions} onDirty={() => unsavedGuard.markDirty(modal?.kind)} />
    <ChapterDraftDialogs modal={modal} onClose={() => { setWritingInput(undefined); setModal(undefined); }}
      sceneAi={selectedChapter && sceneAiMode ? {
        visible: true, mode: sceneAiMode, projectId, chapter: selectedChapter, scene: selectedScene,
        existingSceneCount: chapterScenes.length, hasCurrentPlan: Boolean(selectedSceneProfile?.currentPlan),
        currentPlan: selectedSceneProfile?.currentPlan, pendingDraft: sceneAiMode === 'chapter_scenes' ? pendingChapterScenesDraft : pendingScenePlanDraft,
        characterOptions, locationOptions, onClose: () => setSceneAiMode(undefined),
        onDraftsChanged: syncDraftsChanged, onApplied: refreshAfterDraftApply,
      } : undefined}
      recap={selectedChapter && selectedScene && sceneBodyRecapDialog ? {
        visible: true, writingInput, request: sceneBodyRecapDialog, projectId, chapter: selectedChapter, scene: selectedScene,
        hasCurrentPlan: Boolean(selectedSceneProfile?.currentPlan), currentVersion: selectedSceneProfile?.currentVersion,
        pendingVersionDraft: pendingSceneVersionDraft, pendingSummaryDraft: pendingSceneSummaryDraft, pendingHandoffDraft: pendingSceneHandoffDraft,
        onClose: () => { setWritingInput(undefined); setSceneBodyRecapDialog(undefined); },
        onSwitchRequest: next => { setWritingInput(undefined); setSceneBodyRecapDialog(next); },
        onDraftsChanged: syncDraftsChanged, onApplied: refreshAfterDraftApply,
      } : undefined}
      chapterAi={selectedChapter && chapterAiMode ? {
        visible: true, writingInput, mode: chapterAiMode, projectId, chapter: selectedChapter, currentVersion,
        confirmedSceneSummaryCount: currentProgress?.confirmedSummaryCount ?? 0, hasDirtyBody,
        pendingVersionDraft: pendingChapterVersionDraft, pendingSummaryDraft: pendingChapterSummaryDraft,
        onClose: () => { setWritingInput(undefined); setChapterAiMode(undefined); },
        onSwitchMode: next => { setWritingInput(undefined); setChapterAiMode(next); },
        onDraftsChanged: syncDraftsChanged, onApplied: refreshAfterDraftApply,
      } : undefined}
      drafts={{ drafts: relevantAiDrafts, loading: aiDraftsLoading, busy: draftActionBusy, activate: applyDraftActivate,
        setActivate: setApplyDraftActivate, onApply: handleApplyAiDraft, onEdit: openDraftEditorOrStructuredAi,
        onDiscard: handleDiscardAiDraft, onRegenerate: handleDraftRegenerateAction }}
      editor={{ set: setEditingAiDraft, save: saveAiDraftEdit, guard: unsavedGuard }} />

  </div>;
}
