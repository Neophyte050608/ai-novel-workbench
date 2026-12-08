import { Notification } from '@douyinfe/semi-ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../shared/query/keys';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import { confirmUnsavedNavigation } from '../../shared/hooks/unsavedChangesRegistry';
import { requestWorkspaceDetailChange } from '../../shared/navigation/workspaceNavigationEvents';
import { readInitialNovelLocation } from '../../shared/navigation/workspaceLocation';
import { archiveChapterPlan, confirmChapterPlan, createChapterFromPlan, createChapterPlan, createVolume, deleteChapterPlan, deleteVolume, listChapterPlans, listVolumes, restoreChapterPlan, updateChapterPlan, updateVolume } from './api';
import { createPlanningQueryScope } from './planningQueryScope';
import type { ChapterPlan, ChapterPlanInput, Volume, VolumeInput } from './types';
import { planFormValues } from './planningEditorModel';

type FormApi = { validate: () => Promise<unknown> };
export type EditingVolumeState = { mode: 'create' } | { mode: 'edit'; volume: Volume };
export type EditingPlanState = { mode: 'create' } | { mode: 'edit'; plan: ChapterPlan; field?: 'goal' | 'outline' | 'pov' | 'constraints' };

export const noVolumeId = '__NO_VOLUME__';

type UsePlanningWorkspaceOptions = {
  projectId: string;
  volumeFormApi?: FormApi;
  planFormApi?: FormApi;
  normalizeVolumeInput: (values: Record<string, unknown>, isCreate: boolean) => VolumeInput;
  normalizePlanInput: (values: Record<string, unknown>, isCreate: boolean, fallbackVolumeId: string | null) => ChapterPlanInput;
  onChaptersChanged?: () => void | Promise<void>;
};

export function usePlanningWorkspace({ projectId, volumeFormApi, planFormApi, normalizeVolumeInput, normalizePlanInput, onChaptersChanged }: UsePlanningWorkspaceOptions) {
  const initialLocation = useMemo(() => readInitialNovelLocation(), []);
  const initialMatchesProject = initialLocation.projectId === projectId;
  const [selectedVolumeId, setSelectedVolumeId] = useState<string>(() => initialMatchesProject ? initialLocation.volumeId ?? noVolumeId : noVolumeId);
  const [selectedPlanId, setSelectedPlanId] = useState<string | undefined>(() => initialMatchesProject ? initialLocation.planId : undefined);
  const [includeArchived, setIncludeArchived] = useState(() => initialMatchesProject ? initialLocation.includeArchived ?? false : false);
  const client = useQueryClient();
  const plansKey = useMemo(() => [...queryKeys.planning(projectId), 'plans', selectedVolumeId, includeArchived], [projectId, selectedVolumeId, includeArchived]);
  const volumesQuery = useQuery({ queryKey: queryKeys.volumes(projectId), queryFn: () => listVolumes(projectId) });
  const plansQuery = useQuery({ queryKey: plansKey, queryFn: () => listChapterPlans(projectId,
    selectedVolumeId === noVolumeId ? { unassigned: true, includeArchived } : { volumeId: selectedVolumeId, includeArchived }) });
  const volumes = useMemo(() => volumesQuery.data ?? [], [volumesQuery.data]);
  const plans = useMemo(() => plansQuery.data ?? [], [plansQuery.data]);
  const loading = volumesQuery.isPending, plansLoading = plansQuery.isPending;
  const volumeError = volumesQuery.error?.message, planError = plansQuery.error?.message;
  const setVolumes = (update: (items: Volume[]) => Volume[]) => client.setQueryData<Volume[]>(queryKeys.volumes(projectId), items => update(items ?? []));
  const setPlans = (update: (items: ChapterPlan[]) => ChapterPlan[]) => client.setQueryData<ChapterPlan[]>(plansKey, items => update(items ?? []));
  const [editingVolume, updateEditingVolume] = useState<EditingVolumeState>();
  const [editingPlan, updateEditingPlan] = useState<EditingPlanState>();
  const [saving, setSaving] = useState(false);
  const [editorError, setEditorError] = useState<string>();
  const [confirmingExit, setConfirmingExit] = useState(false);
  const unsavedGuard = useUnsavedChangesGuard();
  const editorOwner = useRef<object>();
  const editorRevision = useRef(0);
  const savingOwner = useRef<object>();
  const pendingExit = useRef<() => void>();
  const activeEditor = useRef({ editingPlan, editingVolume });
  activeEditor.current = { editingPlan, editingVolume };
  const guardRef = useRef(unsavedGuard);
  guardRef.current = unsavedGuard;
  function setEditingPlan(next: EditingPlanState | undefined) {
    editorOwner.current = {};
    updateEditingPlan(next);
    updateEditingVolume(undefined);
    setSaving(false); setEditorError(undefined); setConfirmingExit(false);
    unsavedGuard.resetDirty('plan'); unsavedGuard.resetDirty('volume');
  }
  function setEditingVolume(next: EditingVolumeState | undefined) {
    editorOwner.current = {};
    updateEditingVolume(next);
    updateEditingPlan(undefined);
    setSaving(false); setEditorError(undefined); setConfirmingExit(false);
    unsavedGuard.resetDirty('plan'); unsavedGuard.resetDirty('volume');
  }
  function openPlan(next: EditingPlanState) {
    if (!unsavedGuard.confirmAllDiscard()) return;
    setEditingPlan(next);
  }
  function openVolume(next: EditingVolumeState) {
    if (!unsavedGuard.confirmAllDiscard()) return;
    setEditingVolume(next);
  }
  function markEditorDirty(key: 'plan' | 'volume') {
    editorRevision.current++;
    unsavedGuard.markDirty(key);
  }
  function requestExit() {
    if (saving) return;
    if (unsavedGuard.isDirty('plan')) {
      pendingExit.current = () => setEditingPlan(undefined); setConfirmingExit(true);
    } else setEditingPlan(undefined);
  }
  function stayEditing() { pendingExit.current = undefined; setConfirmingExit(false); }
  function discardEditing() { const close = pendingExit.current; stayEditing(); close?.(); }
  const queryScope = useRef(createPlanningQueryScope()).current;
  const volumeScope = useRef(createPlanningQueryScope()).current;
  queryScope.update(JSON.stringify([projectId, selectedVolumeId, includeArchived]), selectedPlanId ?? '');
  volumeScope.update(projectId, JSON.stringify([selectedVolumeId, selectedPlanId, includeArchived]));

  const selectionRef = useRef({ selectedVolumeId, selectedPlanId, includeArchived });
  selectionRef.current = { selectedVolumeId, selectedPlanId, includeArchived };
  const changeDetail = useCallback((patch: { volumeId?: string; planId?: string; includeArchived?: boolean }) => {
    const current = selectionRef.current;
    const request = 'volumeId' in patch ? { ...patch, planId: patch.planId } : patch;
    const next = {
      selectedVolumeId: 'volumeId' in request ? request.volumeId ?? noVolumeId : current.selectedVolumeId,
      selectedPlanId: 'planId' in request ? request.planId : current.selectedPlanId,
      includeArchived: 'includeArchived' in request ? request.includeArchived ?? false : current.includeArchived,
    };
    const changed = next.selectedVolumeId !== current.selectedVolumeId || next.selectedPlanId !== current.selectedPlanId || next.includeArchived !== current.includeArchived;
    const planDirty = guardRef.current.isDirty('plan');
    const volumeDirty = guardRef.current.isDirty('volume');
    if (changed && (planDirty || volumeDirty) && !confirmUnsavedNavigation(false)) return false;
    if (!requestWorkspaceDetailChange({ projectId, section: 'planning', ...request })) {
      if (planDirty) guardRef.current.markDirty('plan');
      if (volumeDirty) guardRef.current.markDirty('volume');
      return false;
    }
    if (changed && activeEditor.current.editingPlan?.mode === 'edit') guardRef.current.resetDirty('plan');
    if (changed && activeEditor.current.editingPlan?.mode === 'edit') {
      editorOwner.current = undefined;
      updateEditingPlan(undefined); setSaving(false); setConfirmingExit(false);
    }
    selectionRef.current = next;
    setSelectedVolumeId(next.selectedVolumeId);
    setSelectedPlanId(next.selectedPlanId);
    setIncludeArchived(next.includeArchived);
    queryScope.update(JSON.stringify([projectId, next.selectedVolumeId, next.includeArchived]), next.selectedPlanId ?? '');
    volumeScope.update(projectId, JSON.stringify([next.selectedVolumeId, next.selectedPlanId, next.includeArchived]));
    return true;
  }, [projectId, queryScope, volumeScope]);

  const selectedVolume = useMemo(() => volumes.find((volume) => volume.id === selectedVolumeId), [selectedVolumeId, volumes]);
  const selectedPlan = useMemo(() => plans.find((plan) => plan.id === selectedPlanId), [plans, selectedPlanId]);
  const nextVolumeOrderIndex = useMemo(() => volumes.reduce((max, volume) => Math.max(max, volume.orderIndex), -1) + 1, [volumes]);
  const nextPlanOrderIndex = useMemo(() => plans.reduce((max, plan) => Math.max(max, plan.orderIndex), -1) + 1, [plans]);

  const refreshVolumes = useCallback(async () => {
    await client.invalidateQueries({ queryKey: queryKeys.volumes(projectId), exact: true });
  }, [client, projectId]);

  const refreshPlans = useCallback(async (preferredId?: string) => {
    const ticket = queryScope.capture();
    await client.invalidateQueries({ queryKey: [...queryKeys.planning(projectId), 'plans'] });
    const next = client.getQueryData<ChapterPlan[]>(plansKey);
    if (preferredId && queryScope.matches(ticket, true) && next?.some(plan => plan.id === preferredId)) changeDetail({ planId: preferredId });
  }, [client, projectId, plansKey, queryScope, changeDetail]);

  useEffect(() => {
    if (!volumesQuery.data) return;
    const current = selectionRef.current.selectedVolumeId;
    if (current !== noVolumeId && !volumes.some(volume => volume.id === current)) changeDetail({ volumeId: noVolumeId });
  }, [volumes, volumesQuery.data, changeDetail]);
  useEffect(() => {
    if (!plansQuery.data) return;
    const current = selectionRef.current.selectedPlanId;
    if (!plans.some(plan => plan.id === current)) changeDetail({ planId: plans[0]?.id });
  }, [plans, plansQuery.data, changeDetail]);
  useEffect(() => () => { editorOwner.current = undefined; queryScope.invalidate(); volumeScope.invalidate(); }, [projectId, queryScope, volumeScope]);

  async function saveVolume() {
    if (!volumeFormApi || !editingVolume) return;
    const owner = editorOwner.current;
    if (!owner || savingOwner.current === owner) return;
    savingOwner.current = owner;
    const revision = editorRevision.current;
    const volumeMutation = volumeScope.capture();
    setSaving(true); setEditorError(undefined);
    try {
      const values = await volumeFormApi.validate() as Record<string, unknown>;
      if (editorOwner.current !== owner || !volumeScope.matches(volumeMutation, true)) return;
      const input = normalizeVolumeInput(values, editingVolume.mode === 'create');
      const saved = editingVolume.mode === 'create' ? await createVolume(projectId, input) : await updateVolume(projectId, editingVolume.volume.id, input);
      if (editorOwner.current !== owner || !volumeScope.matches(volumeMutation, true)) return;
      Notification.success({ title: '分卷已保存' });
      if (editorRevision.current !== revision) {
        if (editingVolume.mode === 'create') updateEditingVolume({ mode: 'edit', volume: saved });
        setVolumes((items) => [saved, ...items.filter((item) => item.id !== saved.id)]);
        return;
      }
      unsavedGuard.resetDirty('volume');
      setEditingVolume(undefined);
      await refreshVolumes();
      if (volumeScope.matches(volumeMutation, true)) changeDetail({ volumeId: saved.id, planId: undefined });
    } catch (error) {
      if (editorOwner.current === owner) {
        setEditorError(String((error as Error).message ?? error));
        Notification.error({ title: '分卷保存失败', content: String((error as Error).message ?? error) });
      }
    } finally {
      if (editorOwner.current === owner) setSaving(false);
      if (savingOwner.current === owner) savingOwner.current = undefined;
    }
  }

  async function savePlan() {
    if (!planFormApi || !editingPlan) return;
    const owner = editorOwner.current;
    if (!owner || savingOwner.current === owner) return;
    savingOwner.current = owner;
    const revision = editorRevision.current;
    const mutation = queryScope.capture();
    setSaving(true); setEditorError(undefined);
    try {
      const values = await planFormApi.validate() as Record<string, unknown>;
      if (editorOwner.current !== owner || !queryScope.matches(mutation, true)) return;
      const normalized = normalizePlanInput(values, editingPlan.mode === 'create', selectedVolumeId === noVolumeId ? null : selectedVolumeId);
      if (editingPlan.mode === 'edit' && values.constraints === planFormValues(editingPlan.plan).constraints) {
        normalized.constraints = editingPlan.plan.constraints ?? null;
      }
      const input = editingPlan.mode === 'edit' && editingPlan.field
        ? { [editingPlan.field]: normalized[editingPlan.field] ?? null } : normalized;
      const saved = editingPlan.mode === 'create' ? await createChapterPlan(projectId, input) : await updateChapterPlan(projectId, editingPlan.plan.id, input);
      if (editorOwner.current !== owner) return;
      if (!queryScope.matches(mutation, true)) {
        if (queryScope.matches(mutation)) await refreshPlans();
        return;
      }
      Notification.success({ title: '章节计划已保存' });
      setPlans((items) => [saved, ...items.filter((item) => item.id !== saved.id)]);
      if (editorRevision.current !== revision) {
        if (editingPlan.mode === 'create') updateEditingPlan({ mode: 'edit', plan: saved });
        return;
      }
      unsavedGuard.resetDirty('plan');
      setEditingPlan(undefined);
      if ((saved.volumeId ?? noVolumeId) !== selectedVolumeId) {
        changeDetail({ volumeId: saved.volumeId ?? noVolumeId, planId: saved.id });
        return;
      }
      await refreshPlans(saved.id);
    } catch (error) {
      if (editorOwner.current === owner) {
        setEditorError(String((error as Error).message ?? error));
        Notification.error({ title: '章节计划保存失败', content: String((error as Error).message ?? error) });
      }
    } finally {
      if (editorOwner.current === owner) setSaving(false);
      if (savingOwner.current === owner) savingOwner.current = undefined;
    }
  }

  async function handleDeleteVolume(volume: Volume) {
    const ticket = volumeScope.capture();
    try {
      await deleteVolume(projectId, volume.id);
      if (!volumeScope.matches(ticket, true)) return;
      Notification.success({ title: '分卷已删除' });
      changeDetail({ volumeId: noVolumeId, planId: undefined });
      await refreshVolumes();
    } catch (error) {
      Notification.error({ title: '分卷删除失败', content: String((error as Error).message ?? error) });
    }
  }

  async function mutatePlan(plan: ChapterPlan, action: 'delete' | 'confirm' | 'archive' | 'restore' | 'createChapter') {
    const ticket = queryScope.capture();
    try {
      if (action === 'delete') await deleteChapterPlan(projectId, plan.id);
      if (action === 'confirm') await confirmChapterPlan(projectId, plan.id);
      if (action === 'archive') await archiveChapterPlan(projectId, plan.id);
      if (action === 'restore') await restoreChapterPlan(projectId, plan.id);
      if (action === 'createChapter') {
        await createChapterFromPlan(projectId, plan.id);
        void onChaptersChanged?.();
      }
      if (!queryScope.matches(ticket, true)) return;
      Notification.success({ title: action === 'createChapter' ? '正式章节已创建' : '章节计划已更新' });
      await refreshPlans(action === 'delete' ? undefined : plan.id);
    } catch (error) {
      Notification.error({ title: '章节计划操作失败', content: String((error as Error).message ?? error) });
    }
  }

  return { volumes, plans, selectedVolumeId, selectedPlanId, includeArchived, loading, plansLoading, editingVolume, setEditingVolume, editingPlan, setEditingPlan, openPlan, openVolume, markEditorDirty, editorError, confirmingExit, requestExit, stayEditing, discardEditing, saving, unsavedGuard, volumeError, planError, selectedVolume, selectedPlan, nextVolumeOrderIndex, nextPlanOrderIndex, changeDetail, refreshVolumes, refreshPlans, saveVolume, savePlan, handleDeleteVolume, mutatePlan };
}
