import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Form, Notification } from '@douyinfe/semi-ui';
import { getSceneProfile, listScenePlans, listSceneVersions, listSceneSummaries, listSceneHandoffs, activateScenePlan, activateSceneVersion, deleteScenePlan, deleteSceneVersion, deleteSceneSummary, deleteSceneHandoff, confirmSceneSummary, archiveSceneSummary, restoreSceneSummary, confirmSceneHandoff, archiveSceneHandoff, restoreSceneHandoff } from '../../scenes/api';
import type { Scene, SceneProfile, ScenePlan, SceneVersion, SceneSummary, SceneHandoff } from '../../scenes/types';
import type { SceneResourceKind, SceneResourceItem, EditingSceneResourceState } from '../writingModels';
import { saveResource } from '../sceneResourceOperations';
import type { useUnsavedChangesGuard } from '../../../shared/hooks/useUnsavedChangesGuard';
type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];
const resourceTitle: Record<SceneResourceKind, string> = { plan: '场景计划', version: '场景正文版本', summary: '场景摘要', handoff: '场景交接' };
function actionLabel(action: string) { return action === 'confirm' ? '确认' : action === 'archive' ? '归档' : '恢复为草稿'; }
export function useChapterSceneResources({ projectId, selectedChapterId, selectedSceneId, selectedScene, sceneProfiles, chapterScope, selectedSceneRef, unsavedGuard, setSaving, onProfileLoaded, refreshAfterSceneChange }: {
 projectId: string; selectedChapterId?: string; selectedSceneId?: string; selectedScene?: Scene;
 sceneProfiles?: Record<string, SceneProfile | undefined>;
 chapterScope: React.MutableRefObject<{id?: string}>; selectedSceneRef: React.MutableRefObject<string | undefined>;
 unsavedGuard: ReturnType<typeof useUnsavedChangesGuard>; setSaving: (saving: boolean) => void;
 onProfileLoaded: (sceneId: string, profile: SceneProfile) => void; refreshAfterSceneChange: (id?: string) => Promise<void>;
}) {
 const sceneDetailRequest = useRef(0);
  const [selectedSceneProfile, setSelectedSceneProfile] = useState<SceneProfile>();
  const [sceneDetailError, setSceneDetailError] = useState<string>();
  const [scenePlans, setScenePlans] = useState<ScenePlan[]>([]);
  const [sceneVersions, setSceneVersions] = useState<SceneVersion[]>([]);
  const [sceneSummaries, setSceneSummaries] = useState<SceneSummary[]>([]);
  const [sceneHandoffs, setSceneHandoffs] = useState<SceneHandoff[]>([]);
  const [editingSceneResource, setEditingSceneResource] = useState<EditingSceneResourceState>();
  const [resourceFormApi, setResourceFormApi] = useState<FormApi>();
  const [resourceSaveError, setResourceSaveError] = useState<{ title: string; message: string }>();
  const latestEditor = useRef(editingSceneResource);
  latestEditor.current = editingSceneResource;
  const saveLock = useRef<object>();
  const resetResourceDirty = unsavedGuard.resetDirty;
  useLayoutEffect(() => {
    resetResourceDirty('scene-resource');
    const requestCounter = sceneDetailRequest;
    selectedSceneRef.current = selectedSceneId;
    sceneDetailRequest.current++;
    setSceneDetailError(undefined);
    setSelectedSceneProfile(undefined);
    setScenePlans([]);
    setSceneVersions([]);
    setSceneSummaries([]);
    setSceneHandoffs([]);
    setEditingSceneResource(undefined);
    latestEditor.current = undefined;
    saveLock.current = undefined;
    setSaving(false);
    setResourceSaveError(undefined);
    return () => { requestCounter.current++; latestEditor.current = undefined; saveLock.current = undefined; };
  }, [projectId, selectedChapterId, selectedSceneId, selectedSceneRef, resetResourceDirty, setSaving]);


  useEffect(() => {
    if (selectedScene) void refreshSelectedSceneDetail(selectedScene.id, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedScene?.id]);

  async function refreshSelectedSceneDetail(sceneId: string, reuseProfile = false) {
    const scope = chapterScope.current;
    if (!scope.id || scope.id !== selectedChapterId || sceneId !== selectedSceneRef.current) return;
    const request = ++sceneDetailRequest.current;
    const isCurrent = () => chapterScope.current === scope && sceneDetailRequest.current === request && selectedSceneRef.current === sceneId;
    try {
      const [sceneProfile, plans, versions, summaries, handoffs] = await Promise.all([
        reuseProfile && sceneProfiles?.[sceneId] ? sceneProfiles[sceneId] : getSceneProfile(projectId, sceneId),
        listScenePlans(projectId, sceneId),
        listSceneVersions(projectId, sceneId),
        listSceneSummaries(projectId, sceneId),
        listSceneHandoffs(projectId, sceneId),
      ]);
      if (!isCurrent()) return;
      setSelectedSceneProfile(sceneProfile);
      setSceneDetailError(undefined);
      setScenePlans(plans);
      setSceneVersions(versions);
      setSceneSummaries(summaries);
      setSceneHandoffs(handoffs);
      onProfileLoaded(sceneId, sceneProfile);
    } catch (error) {
      if (isCurrent()) {
        setSceneDetailError(String((error as Error).message ?? error));
        Notification.error({ title: '场景详情加载失败', content: String((error as Error).message ?? error) });
      }
    }
  }

  async function saveSceneResource() {
    if (!resourceFormApi || !editingSceneResource || !selectedScene || saveLock.current) return;
    const submitted = editingSceneResource;
    const scope = chapterScope.current;
    const sceneAtStart = selectedSceneRef.current;
    const lock = {};
    saveLock.current = lock;
    const snapshot = structuredClone(resourceFormApi.getValues());
    const sameSession = () => chapterScope.current === scope && selectedSceneRef.current === sceneAtStart
      && latestEditor.current?.formKey === submitted.formKey;
    setSaving(true);
    setResourceSaveError(undefined);
    try {
      await resourceFormApi.validate();
      if (!sameSession()) return;
      const retryingActivation = submitted.mode === 'edit' && submitted.pendingActivation
        && JSON.stringify(snapshot) === JSON.stringify(submitted.baselineValues);
      const writeSession = submitted.kind === 'version' && submitted.mode === 'edit'
        ? { ...submitted, mode: 'create' as const } : submitted;
      const result = retryingActivation && submitted.mode === 'edit' ? submitted.item
        : await saveResource(projectId, submitted.sceneId, writeSession,
          submitted.kind === 'version' && submitted.mode === 'edit' ? { ...snapshot, basedOnVersionId: submitted.item.id } : snapshot,
          submitted.currentVersionId);
      const shouldActivate = submitted.kind === 'plan' && (submitted.mode === 'create' || submitted.pendingActivation)
        || submitted.kind === 'version' && snapshot.setCurrent !== false;
      // Keep the persisted identity even if subsequent activation fails.
      if (sameSession()) setEditingSceneResource(current => current ? {
        ...current, mode: 'edit', item: result, baselineValues: snapshot, pendingActivation: Boolean(shouldActivate),
      } : current);
      if (shouldActivate) {
        if (submitted.kind === 'plan') await activateScenePlan(projectId, submitted.sceneId, result.id);
        if (submitted.kind === 'version') await activateSceneVersion(projectId, submitted.sceneId, result.id);
      }
      Notification.success({ title: `${resourceTitle[submitted.kind]}已保存` });
      if (!sameSession()) return;
      const hasLaterEdits = JSON.stringify(resourceFormApi.getValues()) !== JSON.stringify(snapshot);
      setEditingSceneResource((current) => {
        if (!current || current.formKey !== submitted.formKey) return current;
        if (hasLaterEdits) return { ...current, pendingActivation: false };
        unsavedGuard.resetDirty('scene-resource');
        return undefined;
      });
      await refreshAfterSceneChange(selectedScene.id);
    } catch (error) {
      const message = String((error as Error).message ?? error);
      const title = '场景资料保存失败';
      if (sameSession()) setResourceSaveError({ title, message });
      Notification.error({ title, content: message });
    } finally {
      if (saveLock.current === lock) { saveLock.current = undefined; setSaving(false); }
    }
  }

  async function handleResourceDelete(kind: SceneResourceKind, item: SceneResourceItem) {
    try {
      if (kind === 'plan') await deleteScenePlan(projectId, item.id);
      if (kind === 'version') await deleteSceneVersion(projectId, item.id);
      if (kind === 'summary') await deleteSceneSummary(projectId, item.id);
      if (kind === 'handoff') await deleteSceneHandoff(projectId, item.id);
      Notification.success({ title: `${resourceTitle[kind]}已删除` });
      await refreshAfterSceneChange(selectedScene?.id);
    } catch (error) {
      Notification.error({ title: '删除失败', content: String((error as Error).message ?? error) });
    }
  }

  async function handleResourceLifecycle(kind: 'summary' | 'handoff', item: SceneSummary | SceneHandoff, action: 'confirm' | 'archive' | 'restore') {
    try {
      if (kind === 'summary' && action === 'confirm') await confirmSceneSummary(projectId, item.id);
      if (kind === 'summary' && action === 'archive') await archiveSceneSummary(projectId, item.id);
      if (kind === 'summary' && action === 'restore') await restoreSceneSummary(projectId, item.id);
      if (kind === 'handoff' && action === 'confirm') await confirmSceneHandoff(projectId, item.id);
      if (kind === 'handoff' && action === 'archive') await archiveSceneHandoff(projectId, item.id);
      if (kind === 'handoff' && action === 'restore') await restoreSceneHandoff(projectId, item.id);
      Notification.success({ title: `${resourceTitle[kind]}已${actionLabel(action)}` });
      await refreshAfterSceneChange(selectedScene?.id);
      return true;
    } catch (error) {
      Notification.error({ title: '状态操作失败', content: String((error as Error).message ?? error) });
      return false;
    }
  }

  async function handleActivateSceneResource(kind: 'plan' | 'version', item: ScenePlan | SceneVersion) {
    if (!selectedScene) return;
    try {
      if (kind === 'plan') await activateScenePlan(projectId, selectedScene.id, item.id);
      if (kind === 'version') await activateSceneVersion(projectId, selectedScene.id, item.id);
      Notification.success({ title: `${resourceTitle[kind]}已设为当前` });
      await refreshAfterSceneChange(selectedScene.id);
    } catch (error) {
      Notification.error({ title: '设为当前失败', content: String((error as Error).message ?? error) });
    }
  }

 return { selectedSceneProfile, sceneDetailError, scenePlans, sceneVersions, sceneSummaries, sceneHandoffs, editingSceneResource, setEditingSceneResource, setResourceFormApi, resourceSaveError, setResourceSaveError, refreshSelectedSceneDetail, saveSceneResource, handleResourceDelete, handleResourceLifecycle, handleActivateSceneResource };
}
