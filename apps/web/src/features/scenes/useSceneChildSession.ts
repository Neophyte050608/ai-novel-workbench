import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Notification } from '@douyinfe/semi-ui';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import { activateScenePlan, activateSceneVersion, listSceneVersions } from './api';
import { listChildren, saveChild, deleteChild } from './sceneChildOperations';
import { isDraft, normalizeChildInput, versionLabel, type SceneChild, type SceneChildInput, type SceneChildConfig, type SelectOption, type EditingChildState } from './sceneWorkspaceModel';
import type { Scene, SceneProfile, SceneVersion } from './types';

type FormApi = { validate: () => Promise<unknown> };

export function useSceneChildSession({ projectId, sceneId, scenes, config, profile, onChanged }: { projectId: string; sceneId: string; scenes: Scene[]; config: SceneChildConfig; profile?: SceneProfile; onChanged: () => void }) {
  const [items, setItems] = useState<SceneChild[]>([]);
  const [versionOptions, setVersionOptions] = useState<SelectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingItem, setEditingItem] = useState<EditingChildState>();
  const [changedFields, setChangedFields] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<{ title: string; message: string }>();
  const [formApi, setFormApi] = useState<FormApi>();
  const unsavedGuard = useUnsavedChangesGuard();

  const activeId = config.kind === 'plans' ? profile?.scene.currentPlanId : config.kind === 'versions' ? profile?.scene.currentVersionId : undefined;
  const childLookupOptions = useMemo<Record<string, SelectOption[]>>(() => {
    const versions = config.kind === 'versions'
      ? items.filter((item): item is SceneVersion => 'content' in item).map((item) => ({ value: item.id, label: versionLabel(item) }))
      : versionOptions;
    return {
      basedOnVersionId: versions,
      sceneVersionId: versions,
      nextSceneId: scenes.filter((scene) => scene.id !== sceneId).map((scene) => ({ value: scene.id, label: scene.title || `场景 #${scene.orderIndex}` })),
    };
  }, [config.kind, items, sceneId, scenes, versionOptions]);

  const resourceSession = useMemo(() => ({ projectId, sceneId, kind: config.kind }), [projectId, sceneId, config.kind]);
  const mountedResourceSession = useRef<typeof resourceSession>();
  useEffect(() => { mountedResourceSession.current = resourceSession; return () => { mountedResourceSession.current = undefined; }; }, [resourceSession]);
  const resourceRequest = useRef(0);
  const [loadError, setLoadError] = useState<string>();
  const refresh = useCallback(async () => {
    const request = ++resourceRequest.current;
    setLoading(true);
    try {
      const next = await listChildren(projectId, sceneId, config.kind);
      if (request !== resourceRequest.current) return;
      setItems(next);
      setLoadError(undefined);
    } catch (error) {
      if (request !== resourceRequest.current) return;
      setLoadError(String((error as Error).message ?? error));
      Notification.error({ title: `${config.title} 加载失败`, content: String((error as Error).message ?? error) });
    } finally {
      if (request === resourceRequest.current) setLoading(false);
    }
  }, [config.kind, config.title, projectId, sceneId]);

  useEffect(() => {
    const requestCounter = resourceRequest;
    refresh();
    return () => { requestCounter.current++; };
  }, [refresh]);

  useEffect(() => {
    if (config.kind === 'versions') return;
    let cancelled = false;
    listSceneVersions(projectId, sceneId)
      .then((versions) => {
        if (!cancelled) setVersionOptions(versions.map((version) => ({ value: version.id, label: versionLabel(version) })));
      })
      .catch(() => {
        if (!cancelled) setVersionOptions([]);
      });
    return () => { cancelled = true; };
  }, [config.kind, projectId, sceneId]);

  async function saveItem() {
    if (!formApi || !editingItem) return;
    const session = mountedResourceSession.current;
    const submitted = editingItem;
    if (editingItem.projectId !== projectId || editingItem.sceneId !== sceneId || editingItem.kind !== config.kind) {
      Notification.warning({ title: `${config.title} 上下文已变化`, content: '请重新打开编辑窗口后再保存。' });
      setEditingItem(undefined);
      setChangedFields(new Set());
      return;
    }
    let input: SceneChildInput;
    try {
      const values = await formApi.validate() as Record<string, unknown>;
      input = normalizeChildInput(values, config, isDraft(editingItem.item) ? undefined : editingItem.item, changedFields);
    } catch (error) {
      Notification.error({ title: `${config.title} 保存失败`, content: String((error as Error).message ?? error) });
      return;
    }
    if (mountedResourceSession.current !== session) return;
    setSaving(true);
    setSaveError(undefined);
    try {
      const saved = await saveChild(projectId, editingItem.sceneId, config.kind, editingItem.item, input);
      if (mountedResourceSession.current !== session) return;
      Notification.success({ title: `${config.title} 已保存` });
      setEditingItem((current) => {
        if (current !== submitted) {
          if (current && current.item.id === submitted.item.id && isDraft(submitted.item)) {
            // Preserve the mounted form and its newer values, but subsequent
            // saves must update the record already created by this submission.
            return { ...current, item: saved, formKey: current.formKey ?? current.item.id };
          }
          return current;
        }
        unsavedGuard.resetDirty(config.kind);
        setChangedFields(new Set());
        return undefined;
      });
      await refresh();
      if (mountedResourceSession.current === session) onChanged();
    } catch (error) {
      if (mountedResourceSession.current !== session) return;
      const message = String((error as Error).message ?? error);
      const title = `${config.title} 保存失败`;
      setSaveError({ title, message });
      Notification.error({ title, content: message });
    } finally {
      if (mountedResourceSession.current === session) setSaving(false);
    }
  }

  async function deleteItem(item: SceneChild) {
    const session = mountedResourceSession.current;
    try {
      await deleteChild(projectId, config.kind, item.id);
      if (mountedResourceSession.current !== session) return;
      Notification.success({ title: `${config.title} 已删除` });
      setItems((current) => current.filter((currentItem) => currentItem.id !== item.id));
      onChanged();
    } catch (error) {
      if (mountedResourceSession.current !== session) return;
      Notification.error({ title: `${config.title} 删除失败`, content: String((error as Error).message ?? error) });
    }
  }

  async function activateItem(item: SceneChild) {
    const session = mountedResourceSession.current;
    try {
      if (config.kind === 'plans') await activateScenePlan(projectId, sceneId, item.id);
      if (config.kind === 'versions') await activateSceneVersion(projectId, sceneId, item.id);
      if (mountedResourceSession.current !== session) return;
      Notification.success({ title: `${config.title} 已设为当前` });
      onChanged();
    } catch (error) {
      if (mountedResourceSession.current !== session) return;
      Notification.error({ title: `${config.title} 设置当前失败`, content: String((error as Error).message ?? error) });
    }
  }

  function markChanged(changedValue: Record<string, unknown>) {
    setSaveError(undefined);
    unsavedGuard.markDirty(config.kind);
    setChangedFields(current => new Set([...current, ...Object.keys(changedValue)]));
    // A newer form revision must remain open and dirty after an older save.
    setEditingItem(current => current ? { ...current } : current);
  }

  return {
    list: { items, loading, loadError, activeId },
    editor: { editingItem, changedFields, saving, saveError, childLookupOptions, setFormApi, setEditingItem, setChangedFields, setSaveError, unsavedGuard },
    actions: { refresh, saveItem, deleteItem, activateItem, markChanged },
  };
}
