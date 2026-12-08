import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { mapConcurrent } from '../../../shared/async/mapConcurrent';
import { listScenes } from '../sceneApi';
import type { Scene } from '../sceneTypes';
import type { Chapter } from '../types';

export type ProjectSceneIndexState = {
  scenes: Scene[];
  loading: boolean;
  loaded: boolean;
  error?: string;
  refresh: () => void;
};

export function useProjectSceneIndex({ projectId, chapters, chaptersLoading, enabled, revision }: {
  projectId: string;
  chapters: Chapter[];
  chaptersLoading: boolean;
  enabled: boolean;
  revision: number;
}): ProjectSceneIndexState {
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string>();
  const requestSeq = useRef(0);
  const loadedSignature = useRef<string>();
  const lifetime = useMemo(() => ({ projectId }), [projectId]);
  const mountedProject = useRef<typeof lifetime>();
  const chaptersKey = useMemo(() => chapters.map((chapter) => chapter.id).join(','), [chapters]);
  const currentSignature = `${projectId}|${chaptersKey}|${revision}`;

  useLayoutEffect(() => {
    mountedProject.current = lifetime;
    requestSeq.current += 1;
    loadedSignature.current = undefined;
    setScenes([]);
    setLoading(false);
    setLoaded(false);
    setError(undefined);
    return () => {
      mountedProject.current = undefined;
      requestSeq.current += 1;
    };
  }, [lifetime]);

  const load = useCallback(async (force = false) => {
    if (chaptersLoading) return;
    if (!force && loadedSignature.current === currentSignature) return;
    const scope = mountedProject.current;
    const requestId = ++requestSeq.current;
    const cancelled = () => mountedProject.current !== scope || requestSeq.current !== requestId;
    if (chapters.length === 0) {
      setScenes([]);
      setLoaded(true);
      setError(undefined);
      setLoading(false);
      loadedSignature.current = currentSignature;
      return;
    }
    setLoading(true);
    try {
      const batches = await mapConcurrent(chapters, 4, (chapter) => listScenes(projectId, chapter.id), cancelled);
      if (!batches || cancelled()) return;
      setScenes(batches.flat());
      setLoaded(true);
      setError(undefined);
      loadedSignature.current = currentSignature;
    } catch (err) {
      if (cancelled()) return;
      setError(String((err as Error).message ?? err));
    } finally {
      if (!cancelled()) setLoading(false);
    }
  }, [chapters, chaptersLoading, currentSignature, projectId]);

  useEffect(() => {
    if (!enabled) return;
    void load(false);
  }, [enabled, load]);

  const refresh = useCallback(() => {
    loadedSignature.current = undefined;
    void load(true);
  }, [load]);

  return useMemo(() => ({ scenes, loading, loaded, error, refresh }), [scenes, loading, loaded, error, refresh]);
}
