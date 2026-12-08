import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type * as DraftApi from '../../ai-drafts/api';
import type { GeneratedDraft } from '../../ai-drafts/types';
import {
  buildProjectProfileEditablePayload,
  getNextProjectProfileDraftIdAfterDiscard,
  buildProjectProfileDraftEditorState,
  buildProjectProfileSelectedPayload,
  countSelectedProjectProfileFields,
  hasProjectProfileDraftSaveableContent,
  type ProjectProfileDraftDecision,
  type ProjectProfileDraftFieldKey,
} from '../projectProfileDraftReview';
import { useUnsavedChangesGuard } from '../../../shared/hooks/useUnsavedChangesGuard';
import {
  notifyBookSpiritDraftsChanged,
  notifyBookSpiritHappy,
  notifyBookSpiritStreamState,
} from '../../../shared/book-spirit/bookSpiritBus';
import type { Project } from '../types';
import { profileEditableFields, readProfileReviewMetadata, type ProfileIntent } from '../profile-ai/profileAiModel';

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

function emptyFieldKeys(project: Project) {
  return profileEditableFields.filter((field) => !project[field.key as keyof Project]).map((field) => field.key);
}

export function useProjectProfileDrafts({ project, visible, draftApi, onProjectApplied, onClose, notify }: DraftWorkflowOptions) {
  const projectId = project.id;
  const [instruction, setInstruction] = useState('');
  const [intent, setIntent] = useState<ProfileIntent>('revise');
  const [fieldKeys, setFieldKeys] = useState<ProjectProfileDraftFieldKey[]>(() => emptyFieldKeys(project));
  const [aiDrafts, setAiDrafts] = useState<GeneratedDraft[]>([]);
  const [activeDraftId, setActiveDraftId] = useState<string>();
  const [draftEditorState, setDraftEditorState] = useState(() => buildProjectProfileDraftEditorState(project, undefined));
  const [aiBusy, setAiBusy] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [applying, setApplying] = useState(false);
  const applyingRef = useRef(false);
  const [recentlyAppliedKeys, setRecentlyAppliedKeys] = useState<string[]>([]);
  const appliedKeysTimer = useRef<ReturnType<typeof setTimeout>>();
  const owner = useRef<{ projectId: string; latestList: number; busy: boolean }>();
  const previousProjectId = useRef(projectId);
  const reviewGuard = useUnsavedChangesGuard();
  const editRevision = useRef(0);
  const editorSource = useRef<{ projectId: string; draftId?: string; payload: unknown }>();
  const closeReview = () => { if (!applyingRef.current) reviewGuard.guard('profile-draft', onClose); };
  const selectDraft = (id?: string) => {
    if (owner.current?.busy) return;
    reviewGuard.guard('profile-draft', () => setActiveDraftId(id));
  };
  const clearRecentlyAppliedKeys = useCallback(() => {
    if (appliedKeysTimer.current) clearTimeout(appliedKeysTimer.current);
    appliedKeysTimer.current = undefined;
    setRecentlyAppliedKeys([]);
  }, []);

  const activeDraft = aiDrafts.find((draft) => draft.id === activeDraftId) ?? aiDrafts[0];
  const selectedFieldCount = countSelectedProjectProfileFields(draftEditorState);
  const canSaveDraftEdit = Boolean(activeDraft) && hasProjectProfileDraftSaveableContent(draftEditorState);
  const canApplyDraft = Boolean(activeDraft) && selectedFieldCount > 0;
  const canGenerate = instruction.trim().length > 0 && fieldKeys.length > 0;
  const canRegenerateDraft = Boolean(activeDraft) && canGenerate;

  useLayoutEffect(() => {
    if (previousProjectId.current === projectId) return;
    previousProjectId.current = projectId;
    setInstruction('');
    setIntent('revise');
    setFieldKeys(emptyFieldKeys(project));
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
    setApplying(false);
    applyingRef.current = false;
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

  useEffect(() => {
    const streamId = `project-profile:${projectId}`;
    notifyBookSpiritStreamState(streamId, aiGenerating);
    return () => notifyBookSpiritStreamState(streamId, false);
  }, [aiGenerating, projectId]);

  useLayoutEffect(() => {
    if (activeDraft && activeDraft.projectId !== projectId) return;
    const source = editorSource.current;
    if (source?.projectId === projectId && source.draftId === activeDraft?.id && source.payload === activeDraft?.payload) return;
    editorSource.current = { projectId, draftId: activeDraft?.id, payload: activeDraft?.payload };
    if (source?.draftId !== activeDraft?.id) {
      const reviewMetadata = readProfileReviewMetadata(activeDraft);
      if (reviewMetadata.scoped) {
        setFieldKeys(reviewMetadata.fieldKeys);
        setIntent(reviewMetadata.intent);
      }
    }
    if (reviewGuard.isDirty('profile-draft') && source?.projectId === projectId && source.draftId === activeDraft?.id) return;
    const metadata = activeDraft?.generationMetadata;
    const saved = metadata && typeof metadata === 'object' && 'currentValues' in metadata ? (metadata as { currentValues: Record<string, unknown> }).currentValues : project;
    const payload = activeDraft?.payload;
    const scoped = readProfileReviewMetadata(activeDraft).scoped;
    const clearKeys = scoped && payload && typeof payload === 'object' && !Array.isArray(payload)
      ? Object.entries(payload).filter(([, value]) => value === null).map(([key]) => key as ProjectProfileDraftFieldKey) : [];
    setDraftEditorState(buildProjectProfileDraftEditorState(saved, payload, clearKeys));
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

  async function handleGenerateProjectProfile(useCandidate = false) {
    const metadata = readProfileReviewMetadata(activeDraft);
    useCandidate = useCandidate || Boolean(metadata.question);
    if (!canGenerate) {
      notify('warning', { title: '请填写修改要求并选择作用字段' });
      return;
    }
    const submittedInstruction = instruction;
    const submittedFields = useCandidate && metadata.scoped ? metadata.fieldKeys : [...fieldKeys];
    const submittedIntent = useCandidate && metadata.scoped ? metadata.intent : intent;
    const candidate = useCandidate ? buildProjectProfileEditablePayload(draftEditorState) : undefined;
    const question = useCandidate ? metadata.question : '';
    const revision = editRevision.current;
    const previousDraftId = activeDraft?.id;
    const alreadyDirty = reviewGuard.isDirty('profile-draft');
    await runDraftAction('AI 生成失败', async (isCurrent) => {
      setAiGenerating(true);
      let draft: GeneratedDraft;
      try {
        draft = await draftApi.createProjectProfileDraft(projectId, {
          intent: submittedIntent,
          instruction: question ? `原始要求：${metadata.instruction}\n待澄清问题：${question}\n作者回复：${submittedInstruction.trim()}` : submittedInstruction.trim(),
          fieldKeys: submittedFields, ...(candidate ? { candidate } : {}),
        });
      } finally {
        if (isCurrent()) setAiGenerating(false);
      }
      if (!isCurrent()) return;
      await refreshAiDrafts(!alreadyDirty && revision === editRevision.current ? draft.id : previousDraftId);
      notifyBookSpiritDraftsChanged(projectId);
      if (isCurrent()) notify('success', { title: readProfileReviewMetadata(draft).question ? '书灵需要你补充信息' : '修改建议已生成' });
    });
  }

  async function handleSaveDraftEdit() {
    if (!activeDraft || !canSaveDraftEdit) return;
    const revision = editRevision.current;
    await runDraftAction('AI 草稿保存失败', async (isCurrent) => {
      const updated = await draftApi.updateAiDraft(projectId, activeDraft.id, { payload: buildProjectProfileEditablePayload(draftEditorState) });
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
      notifyBookSpiritDraftsChanged(projectId);
      if (isCurrent()) notify('success', { title: 'AI 草稿已丢弃' });
    });
  }

  async function handleApplyDraft() {
    if (!activeDraft) return;
    if (selectedFieldCount === 0) {
      notify('warning', { title: '请至少采用一个字段' });
      return;
    }
    const appliedKeys = Object.keys(buildProjectProfileSelectedPayload(draftEditorState));
    if (owner.current?.busy || applyingRef.current) return;
    applyingRef.current = true;
    setApplying(true);
    const reviewOwner = owner.current;
    try {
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
      reviewGuard.resetDirty('profile-draft');
      await refreshAiDrafts();
      notifyBookSpiritHappy(projectId);
      if (!isCurrent()) return;
      notify('success', { title: 'AI 建议已应用到项目' });
      onClose();
    });
    } finally {
      if (owner.current === reviewOwner) { applyingRef.current = false; setApplying(false); }
    }
  }

  async function handleRegenerateDraft() {
    if (!activeDraft) {
      notify('warning', { title: '请先选择基础草案', content: '下一步：先生成或选择一条待处理草案，再填写反馈。' });
      return;
    }
    await handleGenerateProjectProfile(true);
  }

  function updateDraftValue(key: ProjectProfileDraftFieldKey, value: string) {
    if (applyingRef.current) return;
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
    if (applyingRef.current) return;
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

  function toggleField(key: ProjectProfileDraftFieldKey) {
    setFieldKeys((current) => intent === 'reimagine' && key === 'mainPlot' ? current : current.includes(key) ? current.filter((field) => field !== key) : [...current, key]);
  }

  function changeIntent(next: ProfileIntent) {
    setIntent(next);
    if (next === 'reimagine') setFieldKeys(['mainPlot']);
    else setFieldKeys(emptyFieldKeys(project));
  }

  return {
    instruction, setInstruction, intent, changeIntent, fieldKeys, setFieldKeys, toggleField, canGenerate,
    aiDrafts, activeDraft, setActiveDraftId: selectDraft, closeReview, handleSaveDraftEdit, handleDiscardDraft,
    draftEditorState, updateDraftValue, updateDraftDecision, aiBusy, aiGenerating, applying, recentlyAppliedKeys, selectedFieldCount,
    canApplyDraft, canRegenerateDraft, canSaveDraftEdit, handleGenerateProjectProfile, handleRegenerateDraft, handleApplyDraft,
  };
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
