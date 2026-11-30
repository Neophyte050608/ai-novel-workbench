import { useCallback, useEffect, useRef, useState } from 'react';
import { commitNovelLocation, readInitialNovelLocation, readUrlLocation, type NovelLocationState, type WorkspaceSection } from '../../../shared/navigation/workspaceLocation';
import { mergeProjectLocation, workspaceDetailKeys, type ProjectLocation, type ProjectLocationPatch } from './navigation';
import { confirmUnsavedNavigation } from '../../../shared/hooks/unsavedChangesRegistry';
import { workspaceDetailChangeEvent, type WorkspaceDetailRequest } from '../../../shared/navigation/workspaceNavigationEvents';

function changesEditorScope(current: ProjectLocation, next: ProjectLocation) {
  return current.app !== next.app || current.view !== next.view || current.projectId !== next.projectId
    || current.section !== next.section || current.chapterId !== next.chapterId
    || (current.sceneId !== next.sceneId && current.section !== 'chapters')
    || current.volumeId !== next.volumeId || current.planId !== next.planId;
}
function sameLocation(a: ProjectLocation, b: ProjectLocation) {
  return JSON.stringify(a) === JSON.stringify(b);
}

type HistoryMode = 'push' | 'replace';

function projectLocationFrom(snapshot: NovelLocationState): ProjectLocation {
  return mergeProjectLocation({
    ...snapshot,
    app: snapshot.app ?? 'shelf',
    view: snapshot.view ?? (snapshot.projectId ? 'workspace' : 'shelf'),
  }, {});
}

function isWorkspace(location: ProjectLocation) {
  return location.app === 'shelf' && location.view === 'workspace';
}

function historyMode(current: ProjectLocation, next: ProjectLocation): HistoryMode {
  return isWorkspace(next) && (!isWorkspace(current) || current.projectId !== next.projectId || current.section !== next.section)
    ? 'push'
    : 'replace';
}

export function useProjectNavigation() {
  const [location, setLocation] = useState(() => projectLocationFrom(readInitialNovelLocation()));
  const [chapterHistoryKey, setChapterHistoryKey] = useState(0);
  const latest = useRef(location);

  useEffect(() => {
    function onPopState() {
      const next = projectLocationFrom(readUrlLocation());
      const current = latest.current;
      if (!sameLocation(current, next) && !confirmUnsavedNavigation()) {
        commitNovelLocation(current, 'push');
        return;
      }
      if (!sameLocation(current, next)) setChapterHistoryKey((key) => key + 1);
      latest.current = next;
      setLocation(next);
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((patch: ProjectLocationPatch, history?: HistoryMode) => {
    const current = latest.current;
    const next = mergeProjectLocation(current, patch);
    if (changesEditorScope(current, next)) {
      const unmountsWorkspace = current.app !== next.app || current.view !== next.view || current.projectId !== next.projectId || current.section !== next.section;
      if (!confirmUnsavedNavigation(unmountsWorkspace)) return false;
    }
    commitNovelLocation(next, history ?? historyMode(current, next));
    latest.current = next;
    setLocation(next);
    return true;
  }, []);

  useEffect(() => {
    const onDetail = (event: Event) => {
      const request = (event as CustomEvent<WorkspaceDetailRequest>).detail;
      const current = latest.current;
      if (!isWorkspace(current)) return;
      if (request.patch.projectId && request.patch.projectId !== current.projectId) return;
      if (request.patch.section && request.patch.section !== current.section) return;
      const patch: ProjectLocationPatch = {};
      for (const key of workspaceDetailKeys(current.section)) {
        if (key in request.patch) Object.assign(patch, { [key]: request.patch[key] });
      }
      request.handled = true;
      if (sameLocation(current, mergeProjectLocation(current, patch))) return;
      request.accepted = navigate(patch, 'replace');
    };
    window.addEventListener(workspaceDetailChangeEvent, onDetail);
    return () => window.removeEventListener(workspaceDetailChangeEvent, onDetail);
  }, [navigate]);

  const openShelf = useCallback((projectId?: string) => {
    navigate({ app: 'shelf', view: 'shelf', projectId });
  }, [navigate]);

  const openCreate = useCallback(() => {
    navigate({ app: 'shelf', view: 'manual-create' });
  }, [navigate]);

  const openWorkspace = useCallback((projectId: string, section: WorkspaceSection = 'info') => {
    navigate({ app: 'shelf', view: 'workspace', projectId, section }, 'push');
  }, [navigate]);

  const openSection = useCallback((section: WorkspaceSection, patch: ProjectLocationPatch = {}) => {
    navigate({ ...patch, app: 'shelf', view: 'workspace', section }, 'push');
  }, [navigate]);

  return { location, navigate, openShelf, openCreate, openWorkspace, openSection, chapterHistoryKey };
}
