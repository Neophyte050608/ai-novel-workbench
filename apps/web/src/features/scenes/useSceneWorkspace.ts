import { Notification } from '@douyinfe/semi-ui';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { requestWorkspaceDetailChange } from '../../shared/navigation/workspaceNavigationEvents';
import { readInitialNovelLocation } from '../../shared/navigation/workspaceLocation';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import { listChapters } from '../chapters/api';
import type { Chapter } from '../chapters/types';
import { listCharacters, listLocations } from '../entities/api';
import type { Character, Location } from '../entities/types';
import { createScene, deleteScene, getSceneProfile, listScenes, updateScene } from './api';
import type { Scene, SceneInput, SceneProfile } from './types';
import { itemsFromResponse } from '../../shared/api/itemsFromResponse';
import { mapConcurrent } from '../../shared/async/mapConcurrent';

type FormApi = { validate: () => Promise<unknown>; getValues?: () => Record<string, unknown> };
type SelectOption = { label: string; value: string };
export type EditingSceneState = ({ mode: 'create'; chapterId: string } | { mode: 'edit'; chapterId: string; scene: Scene }) & { formKey?: string };
export const allSceneChapters = '__all_scene_chapters__';

type UseSceneWorkspaceOptions = {
  projectId: string;
  formApi?: FormApi;
  normalizeSceneInput: (values: Record<string, unknown>) => SceneInput;
};

export function useSceneWorkspace({ projectId, formApi, normalizeSceneInput }: UseSceneWorkspaceOptions) {
  const initialLocation = useMemo(() => readInitialNovelLocation(), []);
  const initialMatchesProject = initialLocation.projectId === projectId;
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chaptersLoading, setChaptersLoading] = useState(false);
  const [chaptersLoaded, setChaptersLoaded] = useState(false);
  const [chaptersError, setChaptersError] = useState<string>();
  const [appliedChapterId, setAppliedChapterId] = useState(() => initialMatchesProject ? initialLocation.chapterId ?? '' : '');
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [selectedId, setSelectedId] = useState<string | undefined>(() => initialMatchesProject ? initialLocation.sceneId : undefined);
  const [profile, setProfile] = useState<SceneProfile>();
  const [loading, setLoading] = useState(false);
  const [profileError, setProfileError] = useState<string>();
  const [profileLoading, setProfileLoading] = useState(false);
  const [editingScene, setEditingScene] = useState<EditingSceneState>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<{ title: string; message: string }>();
  const [listError, setListError] = useState<string>();
  const latestEditor = useRef(editingScene);
  latestEditor.current = editingScene;
  const saveLock = useRef<object>();
  const editorSequence = useRef(0);
  const projectScope = useRef<object>({});
  const chaptersRequestSeq = useRef(0);
  const scenesRequestSeq = useRef(0);
  const profileRequestSeq = useRef(0);
  const appliedChapterIdRef = useRef(initialMatchesProject ? initialLocation.chapterId ?? '' : '');
  const selectedIdRef = useRef<string | undefined>(initialMatchesProject ? initialLocation.sceneId : undefined);
  const profileRef = useRef<SceneProfile>();
  const unsavedGuard = useUnsavedChangesGuard();
  const resetDirty = unsavedGuard.resetDirty;
  useLayoutEffect(() => {
    projectScope.current = {};
    setEditingScene(undefined);
    latestEditor.current = undefined;
    saveLock.current = undefined;
    setSaving(false);
    setSaveError(undefined);
    setListError(undefined);
    setProfileError(undefined);
    setProfileLoading(false);
    resetDirty('scene');
    return () => { projectScope.current = {}; latestEditor.current = undefined; saveLock.current = undefined; };
  }, [projectId, resetDirty]);

  useEffect(() => () => { chaptersRequestSeq.current++; scenesRequestSeq.current++; profileRequestSeq.current++; selectedIdRef.current = undefined; }, [projectId]);

  const setSelectedSceneId = useCallback((id?: string) => {
    if (selectedIdRef.current !== id) {
      if (!requestWorkspaceDetailChange({ sceneId: id })) return;
      setEditingScene(undefined);
      resetDirty('scene');
      latestEditor.current = undefined;
      saveLock.current = undefined;
      setSaving(false);
      setSaveError(undefined);
      profileRequestSeq.current += 1;
      profileRef.current = undefined;
      setProfile(undefined);
      setProfileError(undefined);
      setProfileLoading(false);
    }
    selectedIdRef.current = id;
    setSelectedId(id);
  }, [resetDirty]);

  const setCurrentProfile = useCallback((nextProfile?: SceneProfile) => {
    profileRef.current = nextProfile;
    setProfile(nextProfile);
  }, []);

  const refreshChapters = useCallback(async () => {
    const request = ++chaptersRequestSeq.current;
    setChaptersLoading(true);
    try {
      const next = await listChapters(projectId);
      if (request !== chaptersRequestSeq.current) return;
      setChapters(next);
      setChaptersLoaded(true);
      setChaptersError(undefined);
      const currentChapterId = appliedChapterIdRef.current.trim();
      if (!currentChapterId && next[0]) {
        if (!requestWorkspaceDetailChange({ chapterId: next[0].id })) return;
        appliedChapterIdRef.current = next[0].id;
        setAppliedChapterId(next[0].id);
      } else if (currentChapterId && currentChapterId !== allSceneChapters && !next.some((chapter) => chapter.id === currentChapterId)) {
        scenesRequestSeq.current += 1;
        profileRequestSeq.current += 1;
        appliedChapterIdRef.current = '';
        setAppliedChapterId('');
        setScenes([]);
        setSelectedSceneId(undefined);
        setCurrentProfile(undefined);
      }
    } catch (error) {
      if (request !== chaptersRequestSeq.current) return;
      setChaptersLoaded(true);
      setChaptersError(String((error as Error).message ?? error));
      Notification.error({ title: '章节加载失败', content: String((error as Error).message ?? error) });
    } finally {
      if (request === chaptersRequestSeq.current) setChaptersLoading(false);
    }
  }, [projectId, setCurrentProfile, setSelectedSceneId]);

  useEffect(() => { refreshChapters(); }, [refreshChapters]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listCharacters(projectId), listLocations(projectId)])
      .then(([characterData, locationData]) => {
        if (cancelled) return;
        setCharacters(itemsFromResponse<Character>(characterData));
        setLocations(itemsFromResponse<Location>(locationData));
      })
      .catch(() => {
        if (cancelled) return;
        setCharacters([]);
        setLocations([]);
      });
    return () => { cancelled = true; };
  }, [projectId]);

  const selectedScene = useMemo(() => scenes.find((scene) => scene.id === selectedId), [scenes, selectedId]);
  const selectedChapter = useMemo(() => chapters.find((chapter) => chapter.id === appliedChapterId), [chapters, appliedChapterId]);
  const sceneLookupOptions = useMemo<Record<string, SelectOption[]>>(() => ({
    povCharacterId: characters.map((character) => ({ value: character.id, label: character.name })),
    primaryLocationId: locations.map((location) => ({ value: location.id, label: location.name })),
  }), [characters, locations]);

  const refreshScenes = useCallback(async (preferredId?: string) => {
    const chapterForRequest = appliedChapterIdRef.current.trim();
    if (!chapterForRequest) return;
    if (chapterForRequest === allSceneChapters && (!chaptersLoaded || chaptersError)) return;
    const selectionAtStart = selectedIdRef.current;
    const requestId = ++scenesRequestSeq.current;
    setLoading(true);
    try {
      const next = chapterForRequest === allSceneChapters
        ? (await mapConcurrent(chapters, 4, chapter => listScenes(projectId, chapter.id),
          () => requestId !== scenesRequestSeq.current))?.flat()
        : await listScenes(projectId, chapterForRequest);
      if (!next) return;
      if (requestId !== scenesRequestSeq.current || chapterForRequest !== appliedChapterIdRef.current.trim()) return;
      setScenes(next);
      setListError(undefined);
      if (chapterForRequest !== allSceneChapters && selectedIdRef.current && profileRef.current?.scene.id === selectedIdRef.current && profileRef.current.scene.chapterId !== chapterForRequest) {
        profileRequestSeq.current += 1;
        setCurrentProfile(undefined);
        setProfileLoading(false);
      }
      const currentSelectedId = selectedIdRef.current;
      setSelectedSceneId((currentSelectedId === selectionAtStart ? preferredId : undefined) ?? (currentSelectedId && next.some((scene) => scene.id === currentSelectedId) ? currentSelectedId : next[0]?.id));
    } catch (error) {
      if (requestId !== scenesRequestSeq.current || chapterForRequest !== appliedChapterIdRef.current.trim()) return;
      setListError(String((error as Error).message ?? error));
      Notification.error({ title: '场景加载失败', content: String((error as Error).message ?? error) });
    } finally {
      if (requestId === scenesRequestSeq.current && chapterForRequest === appliedChapterIdRef.current.trim()) setLoading(false);
    }
  }, [projectId, chapters, chaptersLoaded, chaptersError, setCurrentProfile, setSelectedSceneId]);

  useEffect(() => { refreshScenes(); }, [appliedChapterId, refreshScenes]);

  const refreshProfile = useCallback(async () => {
    const sceneIdForRequest = selectedIdRef.current;
    if (!sceneIdForRequest) {
      profileRequestSeq.current += 1;
      setCurrentProfile(undefined);
      return;
    }
    const requestId = ++profileRequestSeq.current;
    setProfileLoading(true);
    try {
      const nextProfile = await getSceneProfile(projectId, sceneIdForRequest);
      if (requestId !== profileRequestSeq.current || sceneIdForRequest !== selectedIdRef.current
        || (appliedChapterIdRef.current !== allSceneChapters && nextProfile.scene.chapterId !== appliedChapterIdRef.current.trim())) return;
      setCurrentProfile(nextProfile);
      setProfileError(undefined);
    } catch (error) {
      if (requestId !== profileRequestSeq.current || sceneIdForRequest !== selectedIdRef.current) return;
      setProfileError(String((error as Error).message ?? error));
      Notification.error({ title: '场景详情加载失败', content: String((error as Error).message ?? error) });
    } finally {
      if (requestId === profileRequestSeq.current && sceneIdForRequest === selectedIdRef.current) setProfileLoading(false);
    }
  }, [projectId, setCurrentProfile]);

  useEffect(() => { refreshProfile(); }, [selectedId, refreshProfile]);

  function selectChapter(nextChapterId: string) {
    const id = nextChapterId.trim();
    if (!id || id === appliedChapterIdRef.current) return;
    if (!requestWorkspaceDetailChange({ chapterId: id, sceneId: undefined })) return;
    const isSameChapter = id === appliedChapterIdRef.current.trim();
    scenesRequestSeq.current += 1;
    profileRequestSeq.current += 1;
    appliedChapterIdRef.current = id;
    setAppliedChapterId(id);
    setScenes([]);
    selectedIdRef.current = undefined;
    setSelectedId(undefined);
    setEditingScene(undefined);
    latestEditor.current = undefined;
    saveLock.current = undefined;
    setSaving(false);
    resetDirty('scene');
    setCurrentProfile(undefined);
    if (isSameChapter) void refreshScenes();
  }

  function openCreateScene() {
    const currentChapterId = appliedChapterIdRef.current.trim();
    if (!currentChapterId) {
      Notification.warning({ title: '请先选择章节' });
      return;
    }
    if (currentChapterId === allSceneChapters) return;
    if (!unsavedGuard.confirmDiscard('scene')) return;
    resetDirty('scene');
    setSaveError(undefined);
    setEditingScene({ mode: 'create', chapterId: currentChapterId, formKey: `scene-${++editorSequence.current}` });
  }

  function openEditScene(scene: Scene) {
    if (!unsavedGuard.confirmDiscard('scene')) return;
    resetDirty('scene');
    setSaveError(undefined);
    setEditingScene({ mode: 'edit', chapterId: scene.chapterId, scene, formKey: `scene-${++editorSequence.current}` });
  }

  async function saveScene() {
    if (!formApi || !editingScene || saveLock.current) return;
    if (appliedChapterIdRef.current !== allSceneChapters && editingScene.chapterId !== appliedChapterIdRef.current.trim()) {
      Notification.warning({ title: '章节已切换', content: '请重新打开编辑窗口后再保存。' });
      setEditingScene(undefined);
      return;
    }
    if (editingScene.mode === 'edit' && editingScene.scene.id !== selectedIdRef.current) {
      Notification.warning({ title: '场景已切换', content: '请重新打开编辑窗口后再保存。' });
      setEditingScene(undefined);
      return;
    }
    const submitted = editingScene;
    const chapterAtStart = appliedChapterIdRef.current;
    const sceneAtStart = selectedIdRef.current;
    const scope = projectScope.current;
    const sameSession = () => projectScope.current === scope && chapterAtStart === appliedChapterIdRef.current
      && sceneAtStart === selectedIdRef.current && latestEditor.current?.formKey === submitted.formKey;
    const lock = {};
    saveLock.current = lock;
    const snapshot = formApi.getValues ? structuredClone(formApi.getValues()) : undefined;
    setSaving(true);
    setSaveError(undefined);
    try {
      const validated = await formApi.validate() as Record<string, unknown>;
      if (!sameSession()) return;
      const values = snapshot ?? validated;
      const input = normalizeSceneInput(values);
      const saved = editingScene.mode === 'create'
        ? await createScene(projectId, editingScene.chapterId, input)
        : await updateScene(projectId, editingScene.scene.id, input);
      Notification.success({ title: '场景已保存' });
      if (!sameSession()) return;
      const hasLaterEdits = formApi.getValues ? JSON.stringify(formApi.getValues()) !== JSON.stringify(values) : latestEditor.current !== submitted;
      setEditingScene((current) => {
        if (!current || current.formKey !== submitted.formKey) return current;
        if (hasLaterEdits) return { ...current, mode: 'edit', scene: saved };
        unsavedGuard.resetDirty('scene');
        return undefined;
      });
      await refreshScenes(submitted.mode === 'create' && hasLaterEdits ? sceneAtStart : saved.id);
      if (projectScope.current === scope && chapterAtStart === appliedChapterIdRef.current) await refreshProfile();
    } catch (error) {
      Notification.error({ title: '场景保存失败', content: String((error as Error).message ?? error) });
      if (sameSession()) setSaveError({ title: '场景保存失败', message: String((error as Error).message ?? error) });
    } finally {
      if (saveLock.current === lock) { saveLock.current = undefined; setSaving(false); }
    }
  }

  async function handleDeleteScene(scene: Scene) {
    try {
      await deleteScene(projectId, scene.id);
      Notification.success({ title: '场景已删除' });
      await refreshScenes();
    } catch (error) {
      Notification.error({ title: '场景删除失败', content: String((error as Error).message ?? error) });
    }
  }

  function markSceneDirty() {
    unsavedGuard.markDirty('scene');
    setSaveError(undefined);
    setEditingScene(current => current ? { ...current } : current);
  }
  return { chapters, chaptersLoading, chaptersLoaded, chaptersError, refreshChapters, appliedChapterId, scenes, selectedId, selectedScene, selectedChapter, profile, loading, listError, profileError, profileLoading, editingScene, setEditingScene, saving, saveError, markSceneDirty, unsavedGuard, sceneLookupOptions, selectedIdRef, selectChapter, setSelectedSceneId, openCreateScene, openEditScene, saveScene, handleDeleteScene, refreshProfile, refreshScenes };
}
