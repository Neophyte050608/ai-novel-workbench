import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../../shared/query/keys';
import { Notification } from '@douyinfe/semi-ui';
import { getSceneProfile, listScenePlans, listSceneVersions, listSceneSummaries, listSceneHandoffs, activateScenePlan, activateSceneVersion, deleteScenePlan, deleteSceneVersion, deleteSceneSummary, deleteSceneHandoff, confirmSceneSummary, archiveSceneSummary, restoreSceneSummary, confirmSceneHandoff, archiveSceneHandoff, restoreSceneHandoff } from '../sceneApi';
import type { Scene, SceneProfile, ScenePlan, SceneVersion, SceneSummary, SceneHandoff } from '../sceneTypes';
import { resourceInitialValues, type SceneResourceKind, type SceneResourceItem, type EditingSceneResourceState } from '../writingModels';
import { saveResource } from '../sceneResourceOperations';
import type { useUnsavedChangesGuard } from '../../../shared/hooks/useUnsavedChangesGuard';
import type { SemiFormApi as FormApi } from '../../../shared/ui/forms/formTypes';
import { useChapterCallback } from './useChapterWorkspaceReads';
const resourceTitle: Record<SceneResourceKind, string> = { plan: '场景计划', version: '场景正文版本', summary: '场景摘要', handoff: '场景交接' };
function actionLabel(action: string) { return action === 'confirm' ? '确认' : action === 'archive' ? '归档' : '恢复为草稿'; }
export function useChapterSceneResources({ projectId, selectedChapterId, selectedSceneId, selectedScene, sceneProfiles, chapterScope, selectedSceneRef, unsavedGuard, setSaving, onProfileLoaded, refreshAfterSceneChange, activeTab = 'plan', enabled = true }: {
 projectId: string; selectedChapterId?: string; selectedSceneId?: string; selectedScene?: Scene;
 sceneProfiles?: Record<string, SceneProfile | undefined>;
 chapterScope: React.MutableRefObject<{id?: string}>; selectedSceneRef: React.MutableRefObject<string | undefined>;
 unsavedGuard: ReturnType<typeof useUnsavedChangesGuard>; setSaving: (saving: boolean) => void;
 onProfileLoaded: (sceneId: string, profile: SceneProfile) => void; refreshAfterSceneChange: (id?: string) => Promise<void>;
 activeTab?: SceneResourceKind; enabled?: boolean;
}) {
  const client = useQueryClient();
  const [editingSceneResource, setEditingSceneResource] = useState<EditingSceneResourceState>();
  const id = selectedSceneId ?? '';
  const visible = enabled && Boolean(selectedScene);
  const profileQuery = useQuery({ queryKey: queryKeys.sceneProfile(projectId, id),
    queryFn: () => getSceneProfile(projectId, id), enabled: visible,
    initialData: () => sceneProfiles?.[id] });
  const plansQuery = useQuery({ queryKey: queryKeys.sceneResources(projectId, id, 'plan'),
    queryFn: () => listScenePlans(projectId, id), enabled: visible && activeTab === 'plan' });
  const versionsQuery = useQuery({ queryKey: queryKeys.sceneResources(projectId, id, 'version'),
    queryFn: () => listSceneVersions(projectId, id), enabled: visible && (activeTab === 'version' || Boolean(editingSceneResource)) });
  const summariesQuery = useQuery({ queryKey: queryKeys.sceneResources(projectId, id, 'summary'),
    queryFn: () => listSceneSummaries(projectId, id), enabled: visible && activeTab === 'summary' });
  const handoffsQuery = useQuery({ queryKey: queryKeys.sceneResources(projectId, id, 'handoff'),
    queryFn: () => listSceneHandoffs(projectId, id), enabled: visible && activeTab === 'handoff' });
  const selectedSceneProfile = profileQuery.data;
  const scenePlans = useMemo(() => plansQuery.data ?? [], [plansQuery.data]);
  const sceneVersions = useMemo(() => versionsQuery.data ?? [], [versionsQuery.data]);
  const sceneSummaries = useMemo(() => summariesQuery.data ?? [], [summariesQuery.data]);
  const sceneHandoffs = useMemo(() => handoffsQuery.data ?? [], [handoffsQuery.data]);
  const sceneDetailError = (profileQuery.error ?? ({ plan: plansQuery, version: versionsQuery, summary: summariesQuery, handoff: handoffsQuery }[activeTab]).error)?.message;
  const [resourceFormApi, setResourceFormApi] = useState<FormApi>();
  const [resourceSaveError, setResourceSaveError] = useState<{ title: string; message: string }>();
  const [stampedResourceId, setStampedResourceId] = useState<string>();
  const editorSequence = useRef(0);
  const createResource = useChapterCallback((kind: SceneResourceKind) => {
    setResourceSaveError(undefined);
    if (selectedScene) setEditingSceneResource({ kind, mode: 'create', sceneId: selectedScene.id,
      currentVersionId: selectedSceneProfile?.scene.currentVersionId, formKey: `resource-${++editorSequence.current}` });
  });
  const editResource = useChapterCallback((kind: SceneResourceKind, item: SceneResourceItem) => {
    if (!selectedScene) return;
    setResourceSaveError(undefined);
    const editing = { kind, mode: 'edit' as const, item, sceneId: selectedScene.id, currentVersionId: selectedSceneProfile?.scene.currentVersionId };
    setEditingSceneResource(kind === 'version' ? { ...editing, mode: 'create',
      initialValues: { ...resourceInitialValues(editing), source: 'user', basedOnVersionId: item.id, changeSummary: '', wordCount: undefined, setCurrent: true },
      formKey: `resource-${++editorSequence.current}` } : { ...editing, formKey: `resource-${++editorSequence.current}` });
  });
  const markResourceDirty = useChapterCallback(() => {
    setResourceSaveError(undefined); unsavedGuard.markDirty('scene-resource');
    setEditingSceneResource(current => current ? { ...current } : current);
  });
  const latestEditor = useRef(editingSceneResource);
  latestEditor.current = editingSceneResource;
  const saveLock = useRef<object>();
  const resetResourceDirty = unsavedGuard.resetDirty;
  useLayoutEffect(() => {
    resetResourceDirty('scene-resource');
    selectedSceneRef.current = selectedSceneId;
    setEditingSceneResource(undefined);
    latestEditor.current = undefined;
    saveLock.current = undefined;
    setSaving(false);
    setResourceSaveError(undefined);
    return () => { latestEditor.current = undefined; saveLock.current = undefined; };
  }, [projectId, selectedChapterId, selectedSceneId, selectedSceneRef, resetResourceDirty, setSaving]);

  const refreshSelectedSceneDetail = useChapterCallback(async (sceneId: string) => {
    await client.invalidateQueries({ queryKey: ['projects', projectId, 'scenes', sceneId] });
    const next = client.getQueryData<SceneProfile>(queryKeys.sceneProfile(projectId, sceneId));
    if (next && sceneId === selectedSceneRef.current) onProfileLoaded(sceneId, next);
  });

  const saveSceneResource = useChapterCallback(async () => {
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
  });

  const handleResourceDelete = useChapterCallback(async (kind: SceneResourceKind, item: SceneResourceItem) => {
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
  });

  const handleResourceLifecycle = useChapterCallback(async (kind: 'summary' | 'handoff', item: SceneSummary | SceneHandoff, action: 'confirm' | 'archive' | 'restore') => {
    try {
      if (kind === 'summary' && action === 'confirm') await confirmSceneSummary(projectId, item.id);
      if (kind === 'summary' && action === 'archive') await archiveSceneSummary(projectId, item.id);
      if (kind === 'summary' && action === 'restore') await restoreSceneSummary(projectId, item.id);
      if (kind === 'handoff' && action === 'confirm') await confirmSceneHandoff(projectId, item.id);
      if (kind === 'handoff' && action === 'archive') await archiveSceneHandoff(projectId, item.id);
      if (kind === 'handoff' && action === 'restore') await restoreSceneHandoff(projectId, item.id);
      Notification.success({ title: `${resourceTitle[kind]}已${actionLabel(action)}` });
      await refreshAfterSceneChange(selectedScene?.id);
      if (action === 'confirm') setStampedResourceId(item.id);
      return true;
    } catch (error) {
      Notification.error({ title: '状态操作失败', content: String((error as Error).message ?? error) });
      return false;
    }
  });

  const handleActivateSceneResource = useChapterCallback(async (kind: 'plan' | 'version', item: ScenePlan | SceneVersion) => {
    if (!selectedScene) return;
    try {
      if (kind === 'plan') await activateScenePlan(projectId, selectedScene.id, item.id);
      if (kind === 'version') await activateSceneVersion(projectId, selectedScene.id, item.id);
      Notification.success({ title: `${resourceTitle[kind]}已设为当前` });
      await refreshAfterSceneChange(selectedScene.id);
    } catch (error) {
      Notification.error({ title: '设为当前失败', content: String((error as Error).message ?? error) });
    }
  });

 return { selectedSceneProfile, sceneDetailError, scenePlans, sceneVersions, sceneSummaries, sceneHandoffs, editingSceneResource, setEditingSceneResource, setResourceFormApi, resourceSaveError, setResourceSaveError, refreshSelectedSceneDetail, saveSceneResource, handleResourceDelete, handleResourceLifecycle, handleActivateSceneResource, createResource, editResource, markResourceDirty, stampedResourceId };
}
