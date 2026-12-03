import { Notification } from '@douyinfe/semi-ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import { requestWorkspaceDetailChange } from '../../shared/navigation/workspaceNavigationEvents';
import { readInitialNovelLocation } from '../../shared/navigation/workspaceLocation';
import { archiveChapterPlan, confirmChapterPlan, createChapterFromPlan, createChapterPlan, createVolume, deleteChapterPlan, deleteVolume, listChapterPlans, listVolumes, restoreChapterPlan, updateChapterPlan, updateVolume } from './api';
import { createPlanningQueryScope } from './planningQueryScope';
import type { ChapterPlan, ChapterPlanInput, Volume, VolumeInput } from './types';

type FormApi = { validate: () => Promise<unknown> };
export type EditingVolumeState = { mode: 'create' } | { mode: 'edit'; volume: Volume };
export type EditingPlanState = { mode: 'create' } | { mode: 'edit'; plan: ChapterPlan };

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
  const initialLocation = useMemo(() => readInitialNovelLocation(), [projectId]);
  const initialMatchesProject = initialLocation.projectId === projectId;
  const [volumes, setVolumes] = useState<Volume[]>([]);
  const [plans, setPlans] = useState<ChapterPlan[]>([]);
  const [selectedVolumeId, setSelectedVolumeId] = useState<string>(() => initialMatchesProject ? initialLocation.volumeId ?? noVolumeId : noVolumeId);
  const [selectedPlanId, setSelectedPlanId] = useState<string | undefined>(() => initialMatchesProject ? initialLocation.planId : undefined);
  const [includeArchived, setIncludeArchived] = useState(() => initialMatchesProject ? initialLocation.includeArchived ?? false : false);
  const [loading, setLoading] = useState(true);
  const [plansLoading, setPlansLoading] = useState(false);
  const [editingVolume, setEditingVolume] = useState<EditingVolumeState>();
  const [editingPlan, setEditingPlan] = useState<EditingPlanState>();
  const [saving, setSaving] = useState(false);
  const unsavedGuard = useUnsavedChangesGuard();
  const [volumeError, setVolumeError] = useState<string>();
  const [planError, setPlanError] = useState<string>();
  const queryScope = useRef(createPlanningQueryScope()).current;
  const volumeScope = useRef(createPlanningQueryScope()).current;
  queryScope.update(JSON.stringify([projectId, selectedVolumeId, includeArchived]), selectedPlanId ?? '');
  volumeScope.update(projectId, JSON.stringify([selectedVolumeId, selectedPlanId, includeArchived]));

  const selectionRef = useRef({ selectedVolumeId, selectedPlanId, includeArchived });
  selectionRef.current = { selectedVolumeId, selectedPlanId, includeArchived };
  const changeDetail = useCallback((patch: { volumeId?: string; planId?: string; includeArchived?: boolean }) => {
    const current = selectionRef.current;
    const request = 'volumeId' in patch ? { ...patch, planId: patch.planId } : patch;
    if (!requestWorkspaceDetailChange({ projectId, section: 'planning', ...request })) return false;
    const next = {
      selectedVolumeId: 'volumeId' in request ? request.volumeId ?? noVolumeId : current.selectedVolumeId,
      selectedPlanId: 'planId' in request ? request.planId : current.selectedPlanId,
      includeArchived: 'includeArchived' in request ? request.includeArchived ?? false : current.includeArchived,
    };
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
    const ticket = volumeScope.start('volumes');
    setLoading(true);
    setVolumeError(undefined);
    try {
      const next = await listVolumes(projectId);
      if (!ticket.current()) return;
      const current = selectionRef.current.selectedVolumeId;
      if (current !== noVolumeId && !next.some((volume) => volume.id === current) && !changeDetail({ volumeId: noVolumeId })) return;
      setVolumes(next);
    } catch (error) {
      if (ticket.current()) setVolumeError(String((error as Error).message ?? error));
    } finally {
      if (ticket.current()) setLoading(false);
    }
  }, [projectId, volumeScope, changeDetail]);

  const refreshPlans = useCallback(async (preferredId?: string) => {
    const ticket = queryScope.start('plans');
    setPlansLoading(true);
    setPlanError(undefined);
    try {
      const params = selectedVolumeId === noVolumeId ? { unassigned: true, includeArchived } : { volumeId: selectedVolumeId, includeArchived };
      const next = await listChapterPlans(projectId, params);
      if (!ticket.current()) return;
      const current = selectionRef.current.selectedPlanId;
      if (queryScope.matches(ticket, true)) {
        const nextId = preferredId && next.some((plan) => plan.id === preferredId) ? preferredId : current && next.some((plan) => plan.id === current) ? current : next[0]?.id;
        if (nextId !== current && !changeDetail({ planId: nextId })) return;
      }
      setPlans(next);
    } catch (error) {
      if (ticket.current()) setPlanError(String((error as Error).message ?? error));
    } finally {
      if (ticket.current()) setPlansLoading(false);
    }
  }, [includeArchived, projectId, selectedVolumeId, queryScope, changeDetail]);

  useEffect(() => { refreshVolumes(); }, [refreshVolumes]);
  useEffect(() => { setPlans([]); refreshPlans(); }, [refreshPlans]);
  useEffect(() => () => { queryScope.invalidate(); volumeScope.invalidate(); }, [queryScope, volumeScope]);

  async function saveVolume() {
    if (!volumeFormApi || !editingVolume) return;
    const volumeMutation = volumeScope.capture();
    setSaving(true);
    try {
      const values = await volumeFormApi.validate() as Record<string, unknown>;
      const input = normalizeVolumeInput(values, editingVolume.mode === 'create');
      const saved = editingVolume.mode === 'create' ? await createVolume(projectId, input) : await updateVolume(projectId, editingVolume.volume.id, input);
      if (!volumeScope.matches(volumeMutation, true)) return;
      Notification.success({ title: '分卷已保存' });
      unsavedGuard.resetDirty('volume');
      setEditingVolume(undefined);
      await refreshVolumes();
      if (volumeScope.matches(volumeMutation, true)) changeDetail({ volumeId: saved.id, planId: undefined });
    } catch (error) {
      Notification.error({ title: '分卷保存失败', content: String((error as Error).message ?? error) });
    } finally {
      setSaving(false);
    }
  }

  async function savePlan() {
    if (!planFormApi || !editingPlan) return;
    const mutation = queryScope.capture();
    setSaving(true);
    try {
      const values = await planFormApi.validate() as Record<string, unknown>;
      const input = normalizePlanInput(values, editingPlan.mode === 'create', selectedVolumeId === noVolumeId ? null : selectedVolumeId);
      const saved = editingPlan.mode === 'create' ? await createChapterPlan(projectId, input) : await updateChapterPlan(projectId, editingPlan.plan.id, input);
      if (!queryScope.matches(mutation, true)) {
        if (queryScope.matches(mutation)) await refreshPlans();
        return;
      }
      Notification.success({ title: '章节计划已保存' });
      unsavedGuard.resetDirty('plan');
      setEditingPlan(undefined);
      await refreshPlans(saved.id);
    } catch (error) {
      Notification.error({ title: '章节计划保存失败', content: String((error as Error).message ?? error) });
    } finally {
      setSaving(false);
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

  return { volumes, plans, selectedVolumeId, selectedPlanId, includeArchived, loading, plansLoading, editingVolume, setEditingVolume, editingPlan, setEditingPlan, saving, unsavedGuard, volumeError, planError, selectedVolume, selectedPlan, nextVolumeOrderIndex, nextPlanOrderIndex, changeDetail, refreshVolumes, refreshPlans, saveVolume, savePlan, handleDeleteVolume, mutatePlan };
}
