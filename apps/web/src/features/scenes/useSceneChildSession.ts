import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Notification } from '@douyinfe/semi-ui';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import { activateScenePlan, activateSceneVersion, listSceneVersions } from './api';
import { listChildren, saveChild, deleteChild, lifecycleChild } from './sceneChildOperations';
import { formValues, isDraft, normalizeChildInput, versionLabel, type SceneChild, type SceneChildConfig, type SelectOption, type EditingChildState } from './sceneWorkspaceModel';
import type { Scene, SceneProfile, SceneVersion } from './types';

type FormApi = { validate: () => Promise<unknown>; getValues?: () => Record<string, unknown> };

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
  const latestEditor = useRef(editingItem);
  latestEditor.current = editingItem;
  const saveLock = useRef<object>();
  const [actionBusy, setActionBusy] = useState<string>();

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
  const resetDirty = unsavedGuard.resetDirty;
  useLayoutEffect(() => {
    mountedResourceSession.current = resourceSession;
    latestEditor.current = undefined;
    setEditingItem(undefined);
    setItems([]);
    setVersionOptions([]);
    setChangedFields(new Set());
    setSaving(false);
    setSaveError(undefined);
    saveLock.current = undefined;
    resetDirty(config.kind);
    return () => { mountedResourceSession.current = undefined; latestEditor.current = undefined; saveLock.current = undefined; };
  }, [resourceSession, config.kind, resetDirty]);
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
    if (!formApi || !editingItem || saveLock.current) return;
    const session = mountedResourceSession.current;
    const submitted = editingItem;
    const sameSession = () => mountedResourceSession.current === session && latestEditor.current
      && (latestEditor.current.formKey ?? latestEditor.current.item.id) === (submitted.formKey ?? submitted.item.id);
    if (editingItem.projectId !== projectId || editingItem.sceneId !== sceneId || editingItem.kind !== config.kind) {
      Notification.warning({ title: `${config.title} 上下文已变化`, content: '请重新打开编辑窗口后再保存。' });
      setEditingItem(undefined);
      setChangedFields(new Set());
      return;
    }
    const lock = {};
    saveLock.current = lock;
    const snapshot = formApi.getValues ? structuredClone(formApi.getValues()) : undefined;
    setSaving(true);
    setSaveError(undefined);
    try {
      const validated = await formApi.validate() as Record<string, unknown>;
      if (!sameSession()) return;
      const values = snapshot ?? validated;
      const baseline = submitted.savedValues ?? formValues(isDraft(submitted.item) ? submitted.item.fields : submitted.item, config);
      const effectiveChanges = new Set([...changedFields].filter(key => values[key] !== baseline[key]));
      const input = normalizeChildInput(values, config, isDraft(submitted.item) ? undefined : submitted.item, effectiveChanges);
      const shouldActivate = config.kind === 'versions' ? values.setCurrent === true
        : config.kind === 'plans' && (isDraft(submitted.item) || submitted.pendingActivation);
      const retrying = submitted.pendingActivation && JSON.stringify(values) === JSON.stringify(submitted.savedValues);
      const saved = retrying && !isDraft(submitted.item) ? submitted.item
        : await saveChild(projectId, submitted.sceneId, config.kind, submitted.item, input);
      if (sameSession()) setEditingItem(current => current ? {
        ...current, item: saved, formKey: current.formKey ?? submitted.item.id,
        pendingActivation: Boolean(shouldActivate), savedValues: values,
      } : current);
      if (shouldActivate && sameSession()) {
        if (config.kind === 'plans') await activateScenePlan(projectId, submitted.sceneId, saved.id);
        if (config.kind === 'versions') await activateSceneVersion(projectId, submitted.sceneId, saved.id);
      }
      if (!sameSession()) return;
      Notification.success({ title: `${config.title} 已保存` });
      const hasLaterEdits = formApi.getValues
        ? JSON.stringify(formApi.getValues()) !== JSON.stringify(values) : latestEditor.current !== submitted;
      setEditingItem((current) => {
        if (!current || (current.formKey ?? current.item.id) !== (submitted.formKey ?? submitted.item.id)) return current;
        if (hasLaterEdits) return { ...current, item: saved, pendingActivation: false };
        unsavedGuard.resetDirty(config.kind);
        setChangedFields(new Set());
        return undefined;
      });
      await refresh();
      if (mountedResourceSession.current === session) onChanged();
    } catch (error) {
      if (!sameSession()) return;
      const message = String((error as Error).message ?? error);
      const title = `${config.title} 保存失败`;
      setSaveError({ title, message });
      Notification.error({ title, content: message });
    } finally {
      if (saveLock.current === lock) { saveLock.current = undefined; setSaving(false); }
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

  async function handleLifecycle(item: SceneChild, action: 'confirm' | 'archive' | 'restore') {
    if ((config.kind !== 'summaries' && config.kind !== 'handoffs') || actionBusy) return;
    const session = mountedResourceSession.current;
    setActionBusy(item.id);
    try {
      await lifecycleChild(projectId, config.kind, item.id, action);
      if (mountedResourceSession.current !== session) return;
      await refresh();
      onChanged();
    } catch (error) {
      if (mountedResourceSession.current === session) Notification.error({ title: '状态操作失败', content: String((error as Error).message ?? error) });
    } finally {
      if (mountedResourceSession.current === session) setActionBusy(undefined);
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
    actions: { refresh, saveItem, deleteItem, activateItem, markChanged, handleLifecycle, actionBusy },
  };
}
