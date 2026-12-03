import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type * as DraftApi from '../../ai-drafts/api';
import type { GeneratedDraft } from '../../ai-drafts/types';
import {
  buildProjectProfileEditablePayload,
  getNextProjectProfileDraftIdAfterDiscard,
  buildProjectProfileDraftEditorState,
  buildProjectProfileGenerationGuidance,
  buildProjectProfileSelectedPayload,
  countSelectedProjectProfileFields,
  hasProjectProfileDraftSaveableContent,
  normalizeProjectProfileGenerationScopeIds,
  type ProjectProfileDraftDecision,
  type ProjectProfileDraftFieldKey,
  type ProjectProfileGenerationScopeId,
  type ProjectProfileGenerationParams,
} from '../projectProfileDraftReview';
import { useUnsavedChangesGuard } from '../../../shared/hooks/useUnsavedChangesGuard';
import type { Project } from '../types';

export type ProjectProfileDraftApi = Pick<typeof DraftApi, 'listAiDrafts' | 'createProjectProfileDraft' | 'updateAiDraft' | 'applyAiDraft'> & Partial<Pick<typeof DraftApi, 'discardAiDraft'>>;

type DraftNotification = (kind: 'success' | 'warning' | 'error', message: { title: string; content?: string }) => void;
type DraftWorkflowOptions = {
  project: Project;
  visible: boolean;
  draftApi: ProjectProfileDraftApi;
  onProjectApplied: () => Promise<void>;
  onClose: () => void;
  notify: DraftNotification;
};

function projectGenerationParams(project: Project) {
  return {
    targetLength: project.targetLength || '中长篇',
    estimatedChapters: project.estimatedChapters || 60,
    wordsPerChapter: project.wordsPerChapter || 3000,
  };
}

function defaultScopes() {
  return normalizeProjectProfileGenerationScopeIds(undefined);
}

export function useProjectProfileDrafts({ project, visible, draftApi, onProjectApplied, onClose, notify }: DraftWorkflowOptions) {
  const projectId = project.id;
  const [aiIdea, setAiIdea] = useState('');
  const [aiGuidance, setAiGuidance] = useState('');
  const [generationParams, setGenerationParams] = useState<ProjectProfileGenerationParams>(() => projectGenerationParams(project));
  const [selectedGenerationScopeIds, setSelectedGenerationScopeIds] = useState(defaultScopes);
  const [aiFeedback, setAiFeedback] = useState('');
  const [aiDrafts, setAiDrafts] = useState<GeneratedDraft[]>([]);
  const [activeDraftId, setActiveDraftId] = useState<string>();
  const [draftEditorState, setDraftEditorState] = useState(() => buildProjectProfileDraftEditorState(project, undefined));
  const [aiBusy, setAiBusy] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [recentlyAppliedKeys, setRecentlyAppliedKeys] = useState<string[]>([]);
  const appliedKeysTimer = useRef<ReturnType<typeof setTimeout>>();
  const owner = useRef<{ projectId: string; latestList: number; busy: boolean }>();
  const previousProjectId = useRef(projectId);
  const reviewGuard = useUnsavedChangesGuard();
  const editRevision = useRef(0);
  const editorSource = useRef<{ projectId: string; draftId?: string; payload: unknown }>();
  const closeReview = () => { reviewGuard.guard('profile-draft', onClose); };
  const selectDraft = (id?: string) => reviewGuard.guard('profile-draft', () => setActiveDraftId(id));
  const clearRecentlyAppliedKeys = useCallback(() => {
    if (appliedKeysTimer.current) clearTimeout(appliedKeysTimer.current);
    appliedKeysTimer.current = undefined;
    setRecentlyAppliedKeys([]);
  }, []);

  const activeDraft = aiDrafts.find((draft) => draft.id === activeDraftId) ?? aiDrafts[0];
  const selectedFieldCount = countSelectedProjectProfileFields(draftEditorState);
  const canSaveDraftEdit = Boolean(activeDraft) && hasProjectProfileDraftSaveableContent(draftEditorState);
  const canApplyDraft = Boolean(activeDraft) && selectedFieldCount > 0;
  const canRegenerateDraft = Boolean(activeDraft) && aiFeedback.trim().length > 0;

  useLayoutEffect(() => {
    if (previousProjectId.current === projectId) return;
    previousProjectId.current = projectId;
    setAiIdea('');
    setAiGuidance('');
    setGenerationParams(projectGenerationParams(project));
    setSelectedGenerationScopeIds(defaultScopes());
    setAiFeedback('');
    setAiDrafts([]);
    setActiveDraftId(undefined);
    setDraftEditorState(buildProjectProfileDraftEditorState(project, undefined));
    setAiGenerating(false);
    clearRecentlyAppliedKeys();
  }, [clearRecentlyAppliedKeys, project, projectId]);

  // Work started in one open review cannot update a later review, even for the same project.
  useLayoutEffect(() => {
    setAiBusy(false);
    setAiGenerating(false);
    if (!visible) return;
    owner.current = { projectId, latestList: 0, busy: false };
    return () => { owner.current = undefined; setAiGenerating(false); };
  }, [projectId, visible]);

  useEffect(() => () => {
    if (appliedKeysTimer.current) clearTimeout(appliedKeysTimer.current);
  }, []);

  const { listAiDrafts } = draftApi;
  const refreshAiDrafts = useCallback(async (preferredDraftId?: string) => {
    const review = owner.current;
    if (!review || review.projectId !== projectId) return;
    const request = ++review.latestList;
    const isCurrent = () => owner.current === review && request === review.latestList;
    try {
      const drafts = await listAiDrafts(projectId, { targetType: 'project_profile', targetId: projectId, status: 'pending' });
      if (!isCurrent()) return;
      setAiDrafts(drafts);
      setActiveDraftId((current) => [preferredDraftId, current].find((id) => id && drafts.some((draft) => draft.id === id)) ?? drafts[0]?.id);
    } catch (error) {
      if (isCurrent()) throw error;
    }
  }, [listAiDrafts, projectId]);

  useEffect(() => {
    if (!visible) return;
    const review = owner.current;
    refreshAiDrafts().catch((error) => {
      if (owner.current === review) notify('error', { title: 'AI 草稿加载失败', content: errorMessage(error) });
    });
  }, [notify, refreshAiDrafts, visible]);

  useLayoutEffect(() => {
    if (activeDraft && activeDraft.projectId !== projectId) return;
    const source = editorSource.current;
    if (source?.projectId === projectId && source.draftId === activeDraft?.id && source.payload === activeDraft?.payload) return;
    editorSource.current = { projectId, draftId: activeDraft?.id, payload: activeDraft?.payload };
    if (reviewGuard.isDirty('profile-draft') && source?.projectId === projectId && source.draftId === activeDraft?.id) return;
    setDraftEditorState(buildProjectProfileDraftEditorState(project, activeDraft?.payload));
  }, [activeDraft, project, projectId, reviewGuard, reviewGuard.isDirty]);

  async function runDraftAction(errorTitle: string, action: (isCurrent: () => boolean) => Promise<void>, options: { generating?: boolean } = {}) {
    const review = owner.current;
    if (!review || review.projectId !== projectId || review.busy) return;
    const isCurrent = () => owner.current === review;
    review.busy = true;
    setAiBusy(true);
    if (options.generating) setAiGenerating(true);
    try {
      await action(isCurrent);
    } catch (error) {
      if (isCurrent()) notify('error', { title: errorTitle, content: errorMessage(error) });
    } finally {
      if (isCurrent()) {
        review.busy = false;
        setAiBusy(false);
        if (options.generating) setAiGenerating(false);
      }
    }
  }

  async function handleGenerateProjectProfile() {
    if (!aiIdea.trim() && !aiGuidance.trim() && !aiFeedback.trim()) {
      notify('warning', { title: '请先填写创意、补充要求或反馈' });
      return;
    }
    await runDraftAction('AI 生成失败', async (isCurrent) => {
      const userGuidance = buildProjectProfileGenerationGuidance({ userGuidance: aiGuidance, feedback: aiFeedback, selectedScopeIds: selectedGenerationScopeIds, params: generationParams });
      setAiGenerating(true);
      let draft: GeneratedDraft;
      try {
        draft = await draftApi.createProjectProfileDraft(projectId, { idea: aiIdea, userGuidance, selectedDraftIds: activeDraft ? [activeDraft.id] : undefined });
      } finally {
        if (isCurrent()) setAiGenerating(false);
      }
      if (!isCurrent()) return;
      setAiFeedback('');
      await refreshAiDrafts(draft.id);
      if (isCurrent()) notify('success', { title: 'AI 基础草案已生成' });
    });
  }

  async function handleSaveDraftEdit() {
    if (!activeDraft || !canSaveDraftEdit) return;
    const revision = editRevision.current;
    await runDraftAction('AI 草稿保存失败', async (isCurrent) => {
      const updated = await draftApi.updateAiDraft(projectId, activeDraft.id, { payload: buildProjectProfileEditablePayload(draftEditorState), feedback: aiFeedback.trim() || activeDraft.feedback });
      if (!isCurrent()) return;
      setAiDrafts((current) => current.map((draft) => draft.id === updated.id ? updated : draft));
      if (editRevision.current === revision) reviewGuard.resetDirty('profile-draft');
      notify('success', { title: 'AI 草稿编辑已保存' });
    });
  }

  async function handleDiscardDraft() {
    if (!activeDraft || !draftApi.discardAiDraft) return;
    await runDraftAction('丢弃 AI 草稿失败', async (isCurrent) => {
      await draftApi.discardAiDraft!(projectId, activeDraft.id);
      if (!isCurrent()) return;
      reviewGuard.resetDirty('profile-draft');
      const nextId = getNextProjectProfileDraftIdAfterDiscard(aiDrafts, activeDraft.id);
      setAiDrafts((current) => current.filter((draft) => draft.id !== activeDraft.id));
      setActiveDraftId(nextId);
      await refreshAiDrafts(nextId);
      if (isCurrent()) notify('success', { title: 'AI 草稿已丢弃' });
    });
  }

  async function handleApplyDraft() {
    if (!activeDraft) return;
    if (selectedFieldCount === 0) {
      notify('warning', { title: '请至少采用一个字段' });
      return;
    }
    const revision = editRevision.current;
    const appliedKeys = Object.keys(buildProjectProfileSelectedPayload(draftEditorState));
    await runDraftAction('应用 AI 草稿失败', async (isCurrent) => {
      await draftApi.updateAiDraft(projectId, activeDraft.id, { payload: buildProjectProfileSelectedPayload(draftEditorState) });
      if (!isCurrent()) return;
      await draftApi.applyAiDraft(projectId, activeDraft.id, { activate: true });
      if (!isCurrent()) return;
      await onProjectApplied();
      if (!isCurrent()) return;
      setRecentlyAppliedKeys(appliedKeys);
      if (appliedKeysTimer.current) clearTimeout(appliedKeysTimer.current);
      appliedKeysTimer.current = setTimeout(() => {
        setRecentlyAppliedKeys([]);
        appliedKeysTimer.current = undefined;
      }, 1500);
      // A newer local revision must remain visible and guarded, not rebuilt from a refreshed list.
      if (revision !== editRevision.current) {
        notify('success', { title: '提交的 AI 建议已应用，后续编辑仍未保存' });
        return;
      }
      reviewGuard.resetDirty('profile-draft');
      await refreshAiDrafts();
      if (!isCurrent()) return;
      notify('success', { title: 'AI 建议已应用到项目' });
      onClose();
    });
  }

  async function handleRegenerateDraft() {
    if (!activeDraft) {
      notify('warning', { title: '请先选择基础草案', content: '下一步：先生成或选择一条待处理草案，再填写反馈。' });
      return;
    }
    if (!aiFeedback.trim()) {
      notify('warning', { title: '请先填写反馈', content: '下一步：说明这版草案哪里需要调整。' });
      return;
    }
    await handleGenerateProjectProfile();
  }

  function updateDraftValue(key: ProjectProfileDraftFieldKey, value: string) {
    editRevision.current++;
    reviewGuard.markDirty('profile-draft');
    setDraftEditorState((current) => {
      const values = { ...current.values, [key]: value };
      const selectedPayload = buildProjectProfileSelectedPayload({ ...current, values, decisions: { ...current.decisions, [key]: 'use_ai' } });
      const decisions = Object.prototype.hasOwnProperty.call(selectedPayload, key)
        ? { ...current.decisions, [key]: 'use_ai' as ProjectProfileDraftDecision }
        : { ...current.decisions, [key]: 'keep_current' as ProjectProfileDraftDecision };
      return { ...current, values, decisions };
    });
  }

  function updateDraftDecision(key: ProjectProfileDraftFieldKey, decision: ProjectProfileDraftDecision) {
    editRevision.current++;
    reviewGuard.markDirty('profile-draft');
    setDraftEditorState((current) => {
      if (decision === 'use_ai') {
        const selectedPayload = buildProjectProfileSelectedPayload({ ...current, decisions: { ...current.decisions, [key]: 'use_ai' } });
        if (!Object.prototype.hasOwnProperty.call(selectedPayload, key)) return { ...current, decisions: { ...current.decisions, [key]: 'keep_current' } };
      }
      return { ...current, decisions: { ...current.decisions, [key]: decision } };
    });
  }

  function toggleGenerationScope(id: ProjectProfileGenerationScopeId) {
    setSelectedGenerationScopeIds((current) => {
      if (id === 'compressedStory') return current;
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      return normalizeProjectProfileGenerationScopeIds(next.length > 0 ? next : current);
    });
  }

  return {
    aiIdea, setAiIdea, aiGuidance, setAiGuidance, generationParams, setGenerationParams, aiFeedback, setAiFeedback,
    selectedGenerationScopeIds, toggleGenerationScope, aiDrafts, activeDraft, setActiveDraftId: selectDraft, closeReview, handleSaveDraftEdit, handleDiscardDraft,
    draftEditorState, updateDraftValue, updateDraftDecision, aiBusy, aiGenerating, recentlyAppliedKeys, selectedFieldCount,
    canApplyDraft, canRegenerateDraft, canSaveDraftEdit, handleGenerateProjectProfile, handleRegenerateDraft, handleApplyDraft,
  };
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
