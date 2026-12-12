import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { Notification } from '@douyinfe/semi-ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { requestWorkspaceDetailChange } from '../../../shared/navigation/workspaceNavigationEvents';
import { queryKeys } from '../../../shared/query/keys';
import { mapConcurrent } from '../../../shared/async/mapConcurrent';
import { itemsFromResponse } from '../../../shared/api/itemsFromResponse';
import { listCharacters, listLocations } from '../../entities/api';
import type { Character, Location } from '../../entities/types';
import { getSceneProfile, listScenes } from '../sceneApi';
import { createScene, deleteScene, updateScene } from '../sceneApi';
import type { Scene, SceneProfile } from '../sceneTypes';
import { createChapter, deleteChapter, updateChapter, getChapterProfile, getChaptersProgress, listChapters, listVolumes } from '../api';
import type { Chapter } from '../types';
import { normalizeChapterInput, normalizeSceneInput, type DetailTab, type SceneDetailTab } from '../writingModels';
import type { ChapterModal } from '../ChapterWorkspaceParts';
import type { SemiFormApi } from '../../../shared/ui/forms/formTypes';
import type { useUnsavedChangesGuard } from '../../../shared/hooks/useUnsavedChangesGuard';
import { buildSceneProgress, buildSceneProgressFromSummary } from '../writingModels';

type Options = {
  projectId: string; selectedChapterId?: string;
  chapterScope: MutableRefObject<{ id: string | undefined }>;
  selectedSceneRef: MutableRefObject<string | undefined>;
  setSelectedChapterId: Dispatch<SetStateAction<string | undefined>>;
  setSelectedSceneId: Dispatch<SetStateAction<string | undefined>>;
  hasDirtyBody: () => boolean;
};
type SceneRead = { scenes: Scene[]; profiles: Record<string, SceneProfile | undefined>; errors: Record<string, string> };

/** Stable writing actions invoke the latest committed session, then retain its async scope. */
export function useChapterCallback<Args extends unknown[], Result>(callback: (...args: Args) => Result) {
  const latest = useRef(callback);
  useLayoutEffect(() => { latest.current = callback; });
  return useCallback((...args: Args) => latest.current(...args), []);
}

export function useChapterWorkspaceReads({ projectId, selectedChapterId, chapterScope, selectedSceneRef, setSelectedChapterId, setSelectedSceneId, hasDirtyBody }: Options) {
  const client = useQueryClient();
  const dirtyBody = useRef(hasDirtyBody);
  dirtyBody.current = hasDirtyBody;
  const chaptersQuery = useQuery({ queryKey: queryKeys.chapters(projectId), queryFn: () => listChapters(projectId) });
  const volumesQuery = useQuery({ queryKey: queryKeys.volumes(projectId), queryFn: () => listVolumes(projectId) });
  const progressQuery = useQuery({ queryKey: queryKeys.chapterProgress(projectId), queryFn: () => getChaptersProgress(projectId) });
  const profileQuery = useQuery({ queryKey: queryKeys.chapterProfile(projectId, selectedChapterId ?? ''),
    queryFn: () => getChapterProfile(projectId, selectedChapterId!), enabled: Boolean(selectedChapterId) });
  const scenesQuery = useQuery({
    queryKey: queryKeys.chapterScenes(projectId, selectedChapterId ?? ''), enabled: Boolean(selectedChapterId),
    queryFn: async () => {
      const scenes = await listScenes(projectId, selectedChapterId!);
      const profiles: Record<string, SceneProfile | undefined> = {};
      const errors: Record<string, string> = {};
      await mapConcurrent(scenes, 4, async scene => {
        try { profiles[scene.id] = await client.fetchQuery({ queryKey: queryKeys.sceneProfile(projectId, scene.id), queryFn: () => getSceneProfile(projectId, scene.id) }); }
        catch (error) { errors[scene.id] = String((error as Error).message ?? error); }
      });
      return { scenes, profiles, errors };
    },
  });
  const charactersQuery = useQuery({ queryKey: queryKeys.entities(projectId, 'characters'), queryFn: () => listCharacters(projectId) });
  const locationsQuery = useQuery({ queryKey: queryKeys.entities(projectId, 'locations'), queryFn: () => listLocations(projectId) });
  const characters = useMemo(() => itemsFromResponse<Character>(charactersQuery.data), [charactersQuery.data]);
  const locations = useMemo(() => itemsFromResponse<Location>(locationsQuery.data), [locationsQuery.data]);
  const volumes = useMemo(() => volumesQuery.data ?? [], [volumesQuery.data]);
  const retainedChapter = useRef<Chapter>();
  const chapters = useMemo(() => {
    const items = chaptersQuery.data ?? [];
    const retained = retainedChapter.current;
    return dirtyBody.current() && retained && retained.id === selectedChapterId && !items.some(item => item.id === retained.id)
      ? [...items, retained] : items;
  }, [chaptersQuery.data, selectedChapterId]);
  const selectedChapter = chapters.find(chapter => chapter.id === selectedChapterId);
  if (selectedChapter) retainedChapter.current = selectedChapter;
  const profile = profileQuery.data;
  const chapterScenes = useMemo(() => scenesQuery.data?.scenes ?? [], [scenesQuery.data]);
  const sceneProfiles = useMemo(() => scenesQuery.data?.profiles ?? {}, [scenesQuery.data]);
  const chapterProgress = useMemo(() => {
    const result = Object.fromEntries((progressQuery.data?.items ?? []).map(item => [item.chapterId, buildSceneProgressFromSummary(item)]));
    if (selectedChapterId && scenesQuery.data) result[selectedChapterId] = buildSceneProgress(chapterScenes, sceneProfiles, Boolean(profile?.currentSummary), profile?.summaryStale);
    return result;
  }, [chapterScenes, profile?.currentSummary, profile?.summaryStale, progressQuery.data, sceneProfiles, scenesQuery.data, selectedChapterId]);
  useEffect(() => {
    if (!chaptersQuery.data || dirtyBody.current()) return;
    const current = chapterScope.current.id;
    const next = chapters.some(chapter => chapter.id === current) ? current : chapters[0]?.id;
    if (next !== current && requestWorkspaceDetailChange({ chapterId: next, sceneId: undefined })) setSelectedChapterId(next);
  }, [chapters, chaptersQuery.data, chapterScope, setSelectedChapterId]);
  useEffect(() => {
    if (!scenesQuery.data || chapterScope.current.id !== selectedChapterId) return;
    const current = selectedSceneRef.current;
    const next = chapterScenes.some(scene => scene.id === current) ? current : chapterScenes[0]?.id;
    if (next !== current && requestWorkspaceDetailChange({ sceneId: next })) setSelectedSceneId(next);
  }, [chapterScenes, chapterScope, scenesQuery.data, selectedChapterId, selectedSceneRef, setSelectedSceneId]);
  const refreshAllChapterProgress = useCallback(async () => { await client.invalidateQueries({ queryKey: queryKeys.chapterProgress(projectId), exact: true }); }, [client, projectId]);
  const refreshChapters = useCallback(async () => {
    await Promise.all([client.invalidateQueries({ queryKey: queryKeys.chapters(projectId), exact: true }),
      client.invalidateQueries({ queryKey: queryKeys.volumes(projectId), exact: true }), refreshAllChapterProgress()]);
  }, [client, projectId, refreshAllChapterProgress]);
  const refreshProfile = useCallback(async (id: string) => {
    await client.invalidateQueries({ queryKey: queryKeys.chapterProfile(projectId, id), exact: true }, { throwOnError: true });
  }, [client, projectId]);
  const refreshSelectedChapterScenes = useCallback(async (id: string, preferredId?: string) => {
    const scope = chapterScope.current, sceneAtStart = selectedSceneRef.current;
    await client.invalidateQueries({ queryKey: ['projects', projectId, 'scenes'], refetchType: 'none' });
    await client.invalidateQueries({ queryKey: queryKeys.chapterScenes(projectId, id), exact: true });
    const scenes = client.getQueryData<SceneRead>(queryKeys.chapterScenes(projectId, id))?.scenes;
    if (chapterScope.current === scope && scope.id === id && selectedSceneRef.current === sceneAtStart && preferredId && scenes?.some(scene => scene.id === preferredId)
      && requestWorkspaceDetailChange({ sceneId: preferredId })) setSelectedSceneId(preferredId);
  }, [chapterScope, client, projectId, selectedSceneRef, setSelectedSceneId]);
  const setSceneProfiles = useCallback((update: SetStateAction<Record<string, SceneProfile | undefined>>) => {
    const id = chapterScope.current.id;
    if (!id) return;
    client.setQueryData<SceneRead>(queryKeys.chapterScenes(projectId, id), current => current
      ? { ...current, profiles: typeof update === 'function' ? update(current.profiles) : update } : current);
  }, [chapterScope, client, projectId]);
  const resetSelection = useCallback(() => {}, []);
  return {
    list: { chapters, volumes, loading: chaptersQuery.isPending || volumesQuery.isPending, selectedChapter, chapterProgress },
    detail: { profile, profileLoading: profileQuery.isPending, progressLoading: scenesQuery.isPending, chapterScenes, sceneProfiles,
      readError: chaptersQuery.error?.message ?? volumesQuery.error?.message ?? profileQuery.error?.message,
      sceneLoadErrors: scenesQuery.error ? { list: scenesQuery.error.message } : scenesQuery.data?.errors ?? {} },
    catalogs: { characters, locations },
    actions: { refreshChapters, refreshProfile, refreshSelectedChapterScenes, refreshAllChapterProgress, resetSelection, setSceneProfiles },
  };
}

export function useChapterMetadataSession({ projectId, chapterScope, selectedSceneRef, modal, setModal,
  selectedChapter, setSelectedChapterId, hasDirtyBody, unsavedGuard, refreshChapters, refreshAfterSceneChange, onChaptersChanged }: {
  projectId: string; chapterScope: Options['chapterScope']; selectedSceneRef: Options['selectedSceneRef'];
  modal?: ChapterModal; setModal: Dispatch<SetStateAction<ChapterModal | undefined>>;
  selectedChapter?: Chapter; setSelectedChapterId: Options['setSelectedChapterId']; hasDirtyBody: () => boolean;
  unsavedGuard: ReturnType<typeof useUnsavedChangesGuard>; refreshChapters: () => Promise<void>;
  refreshAfterSceneChange: (id?: string) => Promise<void>; onChaptersChanged?: () => void | Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [formApi, setFormApi] = useState<SemiFormApi>();
  const lock = useRef<object>();
  const latestModal = useRef(modal);
  latestModal.current = modal;
  useEffect(() => { setSaving(false); lock.current = undefined; }, [projectId, selectedChapter?.id]);
  const saveMetadata = useChapterCallback(async () => {
    if (!formApi || !modal || (modal.kind !== 'chapter' && modal.kind !== 'scene') || lock.current) return;
    const submitted = modal, scope = chapterScope.current, sceneAtStart = selectedSceneRef.current;
    const token = {}; lock.current = token; setSaving(true);
    const same = () => chapterScope.current === scope && latestModal.current === submitted;
    try {
      const values = await formApi.validate() as Record<string, unknown>;
      if (!same()) return;
      const state = submitted.state;
      const saved = submitted.kind === 'chapter'
        ? state.mode === 'create' ? await createChapter(projectId, normalizeChapterInput(values, true))
          : await updateChapter(projectId, ('chapter' in state ? state.chapter.id : ''), normalizeChapterInput(values, false))
        : state.mode === 'create' ? await createScene(projectId, 'chapterId' in state ? state.chapterId : '', normalizeSceneInput(values))
          : await updateScene(projectId, 'scene' in state ? state.scene.id : '', normalizeSceneInput(values));
      Notification.success({ title: submitted.kind === 'chapter' ? '章节已保存' : '场景已保存' });
      if (chapterScope.current !== scope) return;
      if (same()) { unsavedGuard.resetDirty(submitted.kind); setModal(undefined); }
      if (submitted.kind === 'chapter') {
        if (!hasDirtyBody() && requestWorkspaceDetailChange({ chapterId: saved.id })) setSelectedChapterId(saved.id);
        await refreshChapters(); void onChaptersChanged?.();
      } else await refreshAfterSceneChange(selectedSceneRef.current === sceneAtStart ? saved.id : undefined);
    } catch (error) {
      Notification.error({ title: modal.kind === 'chapter' ? '章节保存失败' : '场景保存失败', content: String((error as Error).message ?? error) });
    } finally { if (lock.current === token) { lock.current = undefined; setSaving(false); } }
  });
  const removeChapter = useChapterCallback(async (chapter: Chapter) => {
    if (hasDirtyBody() && !window.confirm('当前正文有未保存的修改，确定要放弃吗？')) return;
    const scope = chapterScope.current;
    try {
      await deleteChapter(projectId, chapter.id);
      Notification.success({ title: '章节已删除' });
      if (chapterScope.current === scope && !hasDirtyBody()) setSelectedChapterId(undefined);
      await refreshChapters(); void onChaptersChanged?.();
    } catch (error) { Notification.error({ title: '章节删除失败', content: String((error as Error).message ?? error) }); }
  });
  const removeScene = useChapterCallback(async (scene: Scene) => {
    try {
      await deleteScene(projectId, scene.id);
      Notification.success({ title: '场景已删除' });
      await refreshAfterSceneChange();
    } catch (error) { Notification.error({ title: '场景删除失败', content: String((error as Error).message ?? error) }); }
  });
  return { saving, setSaving, setFormApi, saveMetadata, removeChapter, removeScene };
}

export function useChapterSelection({ activeTab, sceneTab, selectedChapterId, selectedSceneId, unsavedGuard,
  setActiveTabLocal, setSceneTabLocal, setSelectedChapterId, setSelectedSceneId, setSceneFilter, closeInlineResource, closeInlineSummary }: {
  activeTab: DetailTab; sceneTab: SceneDetailTab; selectedChapterId?: string; selectedSceneId?: string;
  unsavedGuard: ReturnType<typeof useUnsavedChangesGuard>; setActiveTabLocal: (tab: DetailTab) => void;
  setSceneTabLocal: (tab: SceneDetailTab) => void; setSelectedChapterId: Options['setSelectedChapterId'];
  setSelectedSceneId: Options['setSelectedSceneId']; setSceneFilter: (filter: 'all') => void;
  closeInlineResource: () => void; closeInlineSummary: () => void;
}) {
  const setActiveTab = useChapterCallback((tab: DetailTab) => {
    if (tab === activeTab) return true;
    if (activeTab === 'flow' && !unsavedGuard.confirmDiscard('scene-resource')) return false;
    if (activeTab === 'summaries' && !unsavedGuard.confirmDiscard('summary')) return false;
    if (!requestWorkspaceDetailChange({ chapterTab: tab })) return false;
    closeInlineResource(); closeInlineSummary(); setActiveTabLocal(tab);
    return true;
  });
  const setSceneTab = useChapterCallback((tab: SceneDetailTab) => {
    if (tab === sceneTab) return true;
    if (!unsavedGuard.confirmDiscard('scene-resource') || !requestWorkspaceDetailChange({ sceneTab: tab })) return false;
    closeInlineResource(); setSceneTabLocal(tab);
    return true;
  });
  const selectScene = useChapterCallback((id: string) => {
    if (id === selectedSceneId) return true;
    if (!unsavedGuard.confirmDiscard('scene-resource') || !requestWorkspaceDetailChange({ sceneId: id })) return false;
    closeInlineResource(); setSelectedSceneId(id);
    return true;
  });
  const selectChapter = useChapterCallback((id: string) => {
    if (id === selectedChapterId) return true;
    if (!requestWorkspaceDetailChange({ chapterId: id, sceneId: undefined })) return false;
    closeInlineResource(); closeInlineSummary();
    setSelectedChapterId(id); setSelectedSceneId(undefined);
    return true;
  });
  const selectChapterScene = useChapterCallback((chapterId: string, sceneId: string) => {
    if (chapterId === selectedChapterId) {
      if (activeTab === 'summaries' && !unsavedGuard.confirmDiscard('summary')) return false;
      if (sceneId !== selectedSceneId && !unsavedGuard.confirmDiscard('scene-resource')) return false;
      if (!requestWorkspaceDetailChange({ chapterTab: 'flow', sceneId })) return false;
      if (activeTab !== 'flow') closeInlineSummary();
      if (sceneId !== selectedSceneId) closeInlineResource();
    } else {
      if (!requestWorkspaceDetailChange({ chapterId, sceneId, chapterTab: 'flow' })) return false;
      closeInlineResource(); closeInlineSummary(); setSelectedChapterId(chapterId);
    }
    setSceneFilter('all'); setActiveTabLocal('flow'); setSelectedSceneId(sceneId);
    return true;
  });
  const focusIssue = useChapterCallback((issue: import('../writingModels').WritingIssue) => {
    if (issue.target === 'summaries') { setActiveTab('summaries'); return; }
    if (!setActiveTab('flow') || (issue.sceneId && !selectScene(issue.sceneId))) return;
    if (['plan', 'version', 'summary', 'handoff'].includes(issue.target)) setSceneTab(issue.target as SceneDetailTab);
  });
  return { setActiveTab, setSceneTab, selectScene, selectChapter, selectChapterScene, focusIssue };
}
