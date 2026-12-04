import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { Notification } from '@douyinfe/semi-ui';
import { requestWorkspaceDetailChange } from '../../../shared/navigation/workspaceNavigationEvents';
import { itemsFromResponse } from '../../../shared/api/itemsFromResponse';
import { listCharacters, listLocations } from '../../entities/api';
import type { Character, Location } from '../../entities/types';
import { listScenes } from '../../scenes/api';
import type { Scene, SceneProfile } from '../../scenes/types';
import { getChapterProfile, listChapters, listVolumes } from '../api';
import type { Chapter, ChapterProfile, VolumeLite } from '../types';
import { loadSceneProfiles } from '../sceneResourceOperations';
import { buildSceneProgress, type SceneProgress } from '../writingModels';
import { mapConcurrent } from '../../../shared/async/mapConcurrent';

type Options = {
  projectId: string;
  selectedChapterId?: string;
  chapterScope: MutableRefObject<{ id: string | undefined }>;
  selectedSceneRef: MutableRefObject<string | undefined>;
  setSelectedChapterId: Dispatch<SetStateAction<string | undefined>>;
  setSelectedSceneId: Dispatch<SetStateAction<string | undefined>>;
  hasDirtyBody: () => boolean;
};

export function useChapterWorkspaceReads({ projectId, selectedChapterId, chapterScope, selectedSceneRef, setSelectedChapterId, setSelectedSceneId, hasDirtyBody }: Options) {
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [volumes, setVolumes] = useState<VolumeLite[]>([]);
  const [loadedProfile, setProfile] = useState<ChapterProfile>();
  const profile = loadedProfile?.chapter.id === selectedChapterId ? loadedProfile : undefined;
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [progressLoading, setProgressLoading] = useState(false);
  const [chapterProgress, setChapterProgress] = useState<Record<string, SceneProgress>>({});
  const [chapterScenes, setChapterScenes] = useState<Scene[]>([]);
  const [sceneLoadErrors, setSceneLoadErrors] = useState<Record<string, string>>({});
  const [sceneProfiles, setSceneProfiles] = useState<Record<string, SceneProfile | undefined>>({});
  const knownSceneProfiles = useRef(sceneProfiles);
  knownSceneProfiles.current = sceneProfiles;
  const [characters, setCharacters] = useState<Character[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const chapterListRequest = useRef(0);
  const profileRequest = useRef(0);
  const chapterScenesRequest = useRef(0);
  const allProgressRequest = useRef(0);
  const progressSnapshot = useRef(chapterProgress);
  progressSnapshot.current = chapterProgress;
  const dirtyBody = useRef(hasDirtyBody);
  dirtyBody.current = hasDirtyBody;
  const projectLifetime = useMemo(() => ({ projectId }), [projectId]);
  const mountedProject = useRef<typeof projectLifetime>();
  useLayoutEffect(() => { mountedProject.current = projectLifetime; return () => { mountedProject.current = undefined; }; }, [projectLifetime]);
  const refreshAllChapterProgress = useCallback(async (items: Chapter[]) => {
    const lifetime = mountedProject.current;
    const request = ++allProgressRequest.current;
    const cancelled = () => mountedProject.current !== lifetime || allProgressRequest.current !== request;
    try {
      // Read chapters in bounded batches; a stale refresh must stop scheduling work.
      const entries = await mapConcurrent(items, 2, async (chapter) => {
        const [chapterProfile, scenes] = await Promise.all([getChapterProfile(projectId, chapter.id), listScenes(projectId, chapter.id)]);
        const { profiles } = await loadSceneProfiles(projectId, scenes, progressSnapshot.current[chapter.id]?.profiles, cancelled);
        return [chapter.id, buildSceneProgress(scenes, profiles, Boolean(chapterProfile?.currentSummary))] as const;
      }, cancelled);
      if (entries && !cancelled()) {
        setChapterProgress((current) => {
          const selectedId = chapterScope.current.id;
          return { ...Object.fromEntries(entries), ...(selectedId && current[selectedId] ? { [selectedId]: current[selectedId] } : {}) };
        });
      }
    } catch {
      // 单章详情会展示具体错误；左侧进度失败时保持已有数据。
    }
  }, [chapterScope, projectId]);

  const refreshChapters = useCallback(async () => {
    const lifetime = mountedProject.current;
    const request = ++chapterListRequest.current;
    const isCurrent = () => mountedProject.current === lifetime && chapterListRequest.current === request;
    setLoading(true);
    try {
      const [nextItems, nextVolumes] = await Promise.all([listChapters(projectId), listVolumes(projectId)]);
      if (!isCurrent()) return;
      setVolumes(nextVolumes);
      // An independent refresh must not implicitly discard the active draft.
      const current = chapterScope.current.id;
      const keepDraft = dirtyBody.current();
      setChapters((previous) => {
        const active = keepDraft && previous.find((chapter) => chapter.id === current);
        return active && !nextItems.some((chapter) => chapter.id === current) ? [...nextItems, active] : nextItems;
      });
      const nextId = current && ((keepDraft && current) || nextItems.some((chapter) => chapter.id === current)) ? current : nextItems[0]?.id;
      if (nextId !== current && requestWorkspaceDetailChange({ chapterId: nextId, sceneId: undefined })) setSelectedChapterId(nextId);
      void refreshAllChapterProgress(nextItems);
    } catch (error) {
      if (!isCurrent()) return;
      Notification.error({ title: '章节加载失败', content: String((error as Error).message ?? error) });
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [projectId, chapterScope, setSelectedChapterId, refreshAllChapterProgress]);

  async function refreshProfile(chapterId: string) {
    const scope = chapterScope.current;
    if (scope.id !== chapterId) return;
    const request = ++profileRequest.current;
    const isCurrent = () => chapterScope.current === scope && profileRequest.current === request;
    setProfileLoading(true);
    try {
      const nextProfile = await getChapterProfile(projectId, chapterId);
      if (isCurrent() && nextProfile.chapter.id === chapterId) setProfile(nextProfile);
    } catch (error) {
      if (isCurrent()) Notification.error({ title: '章节详情加载失败', content: String((error as Error).message ?? error) });
    } finally {
      if (isCurrent()) setProfileLoading(false);
    }
  }

  const refreshSelectedChapterScenes = useCallback(async (chapterId: string, preferredSceneId?: string) => {
    const scope = chapterScope.current;
    if (scope.id !== chapterId) return;
    const request = ++chapterScenesRequest.current;
    const isCurrent = () => chapterScope.current === scope && chapterScenesRequest.current === request;
    const sceneAtStart = selectedSceneRef.current;
    setProgressLoading(true);
    try {
      const scenes = await listScenes(projectId, chapterId);
      const { profiles, errors } = await loadSceneProfiles(projectId, scenes, knownSceneProfiles.current, () => !isCurrent());
      if (!isCurrent()) return;
      const nextProgress = buildSceneProgress(scenes, profiles, Boolean(profile?.currentSummary));
      setChapterScenes(scenes);
      setSceneProfiles(profiles);
      setSceneLoadErrors(errors);
      setChapterProgress((current) => ({ ...current, [chapterId]: nextProgress }));
      const selection = selectedSceneRef.current;
      const preferred = selection === sceneAtStart ? preferredSceneId : undefined;
      const nextId = [preferred, selection].find((id) => scenes.some((scene) => scene.id === id)) ?? scenes[0]?.id;
      if (nextId !== selection && requestWorkspaceDetailChange({ sceneId: nextId })) setSelectedSceneId(nextId);
    } catch (error) {
      if (!isCurrent()) return;
      setSceneLoadErrors({ list: String((error as Error).message ?? error) });
      Notification.error({ title: '本章场景加载失败', content: String((error as Error).message ?? error) });
    } finally {
      if (isCurrent()) setProgressLoading(false);
    }
  }, [chapterScope, profile?.currentSummary, projectId, selectedSceneRef, setSelectedSceneId]);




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


  const selectedChapter = useMemo(() => chapters.find(chapter => chapter.id === selectedChapterId), [chapters, selectedChapterId]);
  useEffect(() => {
    if (!selectedChapterId) return;
    setChapterProgress(current => ({ ...current, [selectedChapterId]: buildSceneProgress(chapterScenes, sceneProfiles, Boolean(profile?.currentSummary)) }));
  }, [chapterScenes, profile?.currentSummary, sceneProfiles, selectedChapterId]);

  const resetSelection = useCallback(() => {
    setProfile(undefined);
    setProfileLoading(Boolean(chapterScope.current.id));
    setChapterScenes([]);
    setSceneProfiles({});
    setSceneLoadErrors({});
  }, [chapterScope]);

  return {
    list: { chapters, volumes, loading, selectedChapter, chapterProgress },
    detail: { profile, profileLoading, progressLoading, chapterScenes, sceneProfiles, sceneLoadErrors },
    catalogs: { characters, locations },
    actions: { refreshChapters, refreshProfile, refreshSelectedChapterScenes, refreshAllChapterProgress: () => refreshAllChapterProgress(chapters), resetSelection, setSceneProfiles },
  };
}
