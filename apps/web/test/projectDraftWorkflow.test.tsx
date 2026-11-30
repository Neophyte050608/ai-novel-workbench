import './setupDom.ts';
import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';
import { buildProjectCreateInput, buildReviewedProjectCreateInput, canSubmitProjectProfileCandidate } from '../src/features/projects/create/projectCreateInput';
import { buildProjectUpdateInput, getFilledProjectDossierItems, getUnfilledProjectDossierItems } from '../src/features/projects/dossier/projectDossierModel';
import { useProjectProfileDrafts, type ProjectProfileDraftApi } from '../src/features/projects/dossier/useProjectProfileDrafts';
import { buildProjectProfileDraftEditorState, buildProjectProfileGenerationGuidance } from '../src/features/projects/projectProfileDraftReview';
import type { Project } from '../src/features/projects/types';

afterEach(cleanup);

const project: Project = {
  id: 'project-a', title: '当前小说', status: 'planning', language: 'zh-CN', genres: [], tags: [],
  _count: { chapters: 0, characters: 0, worldItems: 0, generationTasks: 0 }, createdAt: '', updatedAt: '',
};
const otherProject = { ...project, id: 'project-b', title: '另一本小说', estimatedChapters: 10 };
const draft: GeneratedDraft = {
  id: 'draft-a', projectId: project.id, targetType: 'project_profile', targetId: project.id, draftType: 'update',
  payload: { title: '建议标题', summary: '建议简介', mainPlot: ' ' }, status: 'pending', createdAt: '', updatedAt: '',
};
const generated = { ...draft, id: 'generated', payload: { title: '新草案' } };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function setup(overrides: Partial<ProjectProfileDraftApi> = {}, visible = true, onProjectApplied = mock.fn(async () => {})) {
  const draftApi: ProjectProfileDraftApi = {
    listAiDrafts: async () => [draft],
    createProjectProfileDraft: async () => generated,
    updateAiDraft: async () => draft,
    applyAiDraft: async () => draft,
    ...overrides,
  };
  const onClose = mock.fn();
  const notify = mock.fn();
  return {
    ...renderHook((props) => useProjectProfileDrafts({ ...props, draftApi, onProjectApplied, onClose, notify }), {
      initialProps: { project, visible },
    }),
    onClose,
    notify,
  };
}

test('fetches only with the review open and activates the newly generated draft', async () => {
  const listAiDrafts = mock.fn<ProjectProfileDraftApi['listAiDrafts']>(async () => listAiDrafts.mock.callCount() === 0 ? [draft] : [draft, generated]);
  const createProjectProfileDraft = mock.fn<ProjectProfileDraftApi['createProjectProfileDraft']>(async () => generated);
  const { result, rerender } = setup({ listAiDrafts, createProjectProfileDraft }, false);
  assert.equal(listAiDrafts.mock.callCount(), 0);

  rerender({ project, visible: true });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  assert.deepEqual(listAiDrafts.mock.calls[0].arguments, [project.id, { targetType: 'project_profile', targetId: project.id, status: 'pending' }]);
  assert.equal(result.current.canRegenerateDraft, false);
  act(() => {
    result.current.setAiIdea('创意');
    result.current.setAiGuidance('写得紧凑');
    result.current.setAiFeedback('修改结尾');
    result.current.setGenerationParams({ targetLength: '短篇', estimatedChapters: 8, wordsPerChapter: 2000 });
    result.current.toggleGenerationScope('styleAndLength');
  });
  assert.equal(result.current.canRegenerateDraft, true);
  const userGuidance = buildProjectProfileGenerationGuidance({
    userGuidance: '写得紧凑', feedback: '修改结尾', params: result.current.generationParams,
    selectedScopeIds: result.current.selectedGenerationScopeIds,
  });
  await act(() => result.current.handleRegenerateDraft());
  assert.deepEqual(createProjectProfileDraft.mock.calls[0].arguments, [project.id, { idea: '创意', userGuidance, selectedDraftIds: [draft.id] }]);
  assert.equal(result.current.activeDraft?.id, generated.id);
  assert.equal(result.current.draftEditorState.values.title, '新草案');
  assert.equal(result.current.aiFeedback, '');
});

test('updates only selected edited fields, applies with activation, then awaits refresh callback before closing', async () => {
  const calls: unknown[] = [];
  const projectRefresh = deferred<void>();
  const updateAiDraft: ProjectProfileDraftApi['updateAiDraft'] = async (...args) => { calls.push(['update', ...args]); return draft; };
  const applyAiDraft: ProjectProfileDraftApi['applyAiDraft'] = async (...args) => { calls.push(['apply', ...args]); return draft; };
  const onProjectApplied = mock.fn(async () => { calls.push(['project applied']); await projectRefresh.promise; });
  const { result, onClose } = setup({ updateAiDraft, applyAiDraft }, true, onProjectApplied);
  await waitFor(() => assert.equal(result.current.selectedFieldCount, 2));
  act(() => {
    result.current.updateDraftValue('title', '  编辑后标题  ');
    result.current.updateDraftDecision('summary', 'keep_current');
  });
  let applying!: Promise<void>;
  act(() => { applying = result.current.handleApplyDraft(); });
  await waitFor(() => assert.equal(onProjectApplied.mock.callCount(), 1));
  assert.deepEqual(calls, [
    ['update', project.id, draft.id, { payload: { title: '编辑后标题' } }],
    ['apply', project.id, draft.id, { activate: true }],
    ['project applied'],
  ]);
  assert.equal(result.current.aiBusy, true);
  assert.equal(onClose.mock.callCount(), 0);
  await act(async () => { projectRefresh.resolve(); await applying; });
  assert.equal(onClose.mock.callCount(), 1);
});

test('empty suggestions stay unselected and cannot enable apply even if explicitly selected', async () => {
  const updateAiDraft = mock.fn(async () => draft);
  const { result } = setup({ listAiDrafts: async () => [{ ...draft, payload: { mainPlot: ' ' } }], updateAiDraft });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  assert.equal(result.current.draftEditorState.decisions.mainPlot, 'keep_current');
  act(() => result.current.updateDraftDecision('mainPlot', 'use_ai'));
  assert.equal(result.current.canApplyDraft, false);
  await act(() => result.current.handleApplyDraft());
  assert.equal(updateAiDraft.mock.callCount(), 0);
});

test('a failed apply preserves edited review values and does not close', async () => {
  const applyAiDraft = async () => { throw new Error('apply failed'); };
  const onProjectApplied = mock.fn(async () => {});
  const { result, onClose, notify } = setup({ applyAiDraft }, true, onProjectApplied);
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  act(() => result.current.updateDraftValue('title', '未丢失的编辑'));
  await act(() => result.current.handleApplyDraft());
  assert.equal(result.current.draftEditorState.values.title, '未丢失的编辑');
  assert.equal(result.current.canApplyDraft, true);
  assert.equal(result.current.aiBusy, false);
  assert.equal(onClose.mock.callCount(), 0);
  assert.equal(onProjectApplied.mock.callCount(), 0);
  assert.deepEqual(notify.mock.calls[0].arguments, ['error', { title: '应用 AI 草稿失败', content: 'apply failed' }]);
});

test('ignores an old list across close/reopen and resets the review on a project switch', async () => {
  const oldList = deferred<GeneratedDraft[]>();
  const previousProjectDrafts = deferred<GeneratedDraft[]>();
  const listAiDrafts = mock.fn<ProjectProfileDraftApi['listAiDrafts']>((id) => {
    if (id === otherProject.id) return Promise.resolve([]);
    return listAiDrafts.mock.callCount() === 0 ? oldList.promise : previousProjectDrafts.promise;
  });
  const { result, rerender, notify } = setup({ listAiDrafts });
  rerender({ project, visible: false });
  assert.equal(listAiDrafts.mock.callCount(), 1);
  rerender({ project, visible: true });
  await act(async () => { oldList.resolve([draft]); });
  assert.equal(result.current.activeDraft, undefined);
  rerender({ project: otherProject, visible: true });
  await act(async () => { previousProjectDrafts.reject(new Error('stale listing')); });
  assert.equal(result.current.activeDraft, undefined);
  assert.equal(result.current.draftEditorState.currentValues.title, otherProject.title);
  assert.equal(result.current.generationParams.estimatedChapters, 10);
  assert.equal(notify.mock.callCount(), 0);
});

test('does not continue a pending apply after switching projects', async () => {
  const update = deferred<GeneratedDraft>();
  const applyAiDraft = mock.fn(async () => draft);
  const onProjectApplied = mock.fn(async () => {});
  const { result, rerender, onClose } = setup({
    listAiDrafts: async (id) => id === project.id ? [draft] : [],
    updateAiDraft: () => update.promise,
    applyAiDraft,
  }, true, onProjectApplied);
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  let applying!: Promise<void>;
  act(() => { applying = result.current.handleApplyDraft(); });
  rerender({ project: otherProject, visible: true });
  await act(async () => { update.resolve(draft); await applying; });
  assert.equal(result.current.aiBusy, false);
  assert.equal(result.current.activeDraft, undefined);
  assert.equal(applyAiDraft.mock.callCount(), 0);
  assert.equal(onProjectApplied.mock.callCount(), 0);
  assert.equal(onClose.mock.callCount(), 0);
});

test('ignores a generation that finishes after the review closes without fetching again', async () => {
  const generation = deferred<GeneratedDraft>();
  const listAiDrafts = mock.fn(async () => [draft]);
  const { result, rerender, notify } = setup({ listAiDrafts, createProjectProfileDraft: () => generation.promise });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  act(() => result.current.setAiIdea('新创意'));
  let generating!: Promise<void>;
  act(() => { generating = result.current.handleGenerateProjectProfile(); });
  assert.equal(result.current.aiBusy, true);
  rerender({ project, visible: false });
  await act(async () => { generation.resolve(generated); await generating; });
  assert.equal(result.current.aiBusy, false);
  assert.equal(listAiDrafts.mock.callCount(), 1);
  assert.equal(notify.mock.callCount(), 0);
});

test('manual creation trims form fields and uses the first selected genre', () => {
  assert.deepEqual(buildProjectCreateInput({ title: ' 标题 ', summary: ' 简介 ', writingStyle: ' 风格 ', genreIds: ['one', 'two'], tagIds: ['tag'], status: 'active' }), {
    title: '标题', summary: '简介', writingStyle: '风格', genreIds: ['one', 'two'], primaryGenreId: 'one', tagIds: ['tag'], status: 'planning',
  });
  assert.equal(buildProjectCreateInput({ title: '标题', summary: ' ', idea: ' 创意 ' }).summary, '创意');
});

test('AI creation requires a candidate with a nonblank title before explicit confirmation', () => {
  const blank = buildProjectProfileDraftEditorState({}, { title: ' ', mainPlot: '剧情' });
  assert.equal(canSubmitProjectProfileCandidate(draft, blank), false);
  const ready = buildProjectProfileDraftEditorState({}, { title: ' 新小说 ' });
  assert.equal(canSubmitProjectProfileCandidate(undefined, ready), false);
  assert.equal(canSubmitProjectProfileCandidate(draft, ready), true);
});

test('dossier projection retains populated fields and update only clears nullable dossier fields', () => {
  const dossier = { ...project, estimatedChapters: 0, summary: null };
  assert.ok(getFilledProjectDossierItems(dossier).some((item) => item.key === 'estimatedChapters' && item.value === 0));
  assert.ok(getUnfilledProjectDossierItems(dossier).some((item) => item.key === 'summary'));
  const input = buildProjectUpdateInput({ title: '', summary: '', estimatedChapters: 0, language: null, writingStyle: ' 未改动空格 ', genreIds: ['not-a-dossier-field'] });
  assert.equal(input.summary, null);
  assert.equal(input.estimatedChapters, 0);
  assert.equal(input.writingStyle, ' 未改动空格 ');
  assert.ok(!('title' in input) && !('language' in input) && !('genreIds' in input));
});

test('reviewed creation preserves adopted profile fields and removes unknown candidate fields', () => {
  const input = buildReviewedProjectCreateInput({ title: ' 新书 ', mainPlot: ' 主线 ', premise: ' 前提 ', worldview: '世界', estimatedChapters: 60, wordsPerChapter: 3000, genreIds: ['g'], tagIds: ['t'], compressedStory: 'raw', id: 'candidate' } as never);
  assert.deepEqual(input, { title: '新书', status: 'planning', genreIds: ['g'], primaryGenreId: 'g', tagIds: ['t'], mainPlot: '主线', premise: '前提', worldview: '世界', estimatedChapters: 60, wordsPerChapter: 3000 });
});

test('saving review edits updates only draft payload and never applies formal project data', async () => {
  const updateAiDraft = mock.fn(async (_projectId: string, _id: string, input: { payload: unknown }) => ({ ...draft, payload: input.payload }));
  const applyAiDraft = mock.fn(async () => draft);
  const { result, onClose } = setup({ updateAiDraft, applyAiDraft });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  act(() => result.current.updateDraftValue('title', '暂存标题'));
  await act(async () => result.current.handleSaveDraftEdit());
  assert.equal(updateAiDraft.mock.callCount(), 1);
  assert.equal((updateAiDraft.mock.calls[0].arguments[2].payload as Record<string, unknown>).title, '暂存标题');
  assert.equal(applyAiDraft.mock.callCount(), 0);
  act(() => result.current.closeReview());
  assert.equal(onClose.mock.callCount(), 1);
});

test('discarding a review removes only the draft and selects the next pending candidate', async () => {
  const next = { ...draft, id: 'next', payload: { title: '下一版' } };
  let discarded = false;
  const discardAiDraft = mock.fn(async () => { discarded = true; return draft; });
  const applyAiDraft = mock.fn(async () => draft);
  const { result } = setup({ listAiDrafts: async () => discarded ? [next] : [draft, next], discardAiDraft, applyAiDraft });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  await act(async () => result.current.handleDiscardDraft());
  assert.equal(discardAiDraft.mock.callCount(), 1);
  assert.equal(applyAiDraft.mock.callCount(), 0);
  assert.equal(result.current.activeDraft?.id, 'next');
  assert.equal(result.current.draftEditorState.values.title, '下一版');
});

test('edits made during apply stay visible and dirty rather than being rebuilt from the next draft', async () => {
  const applying = deferred<GeneratedDraft>();
  let listCalls = 0;
  const { result, onClose } = setup({ listAiDrafts: async () => { listCalls++; return [draft]; }, applyAiDraft: () => applying.promise });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  act(() => result.current.updateDraftValue('title', '提交标题'));
  let action!: Promise<void>;
  act(() => { action = result.current.handleApplyDraft(); });
  act(() => result.current.updateDraftValue('title', '后续编辑'));
  await act(async () => { applying.resolve(draft); await action; });
  assert.equal(result.current.draftEditorState.values.title, '后续编辑');
  assert.equal(listCalls, 1);
  assert.equal(onClose.mock.callCount(), 0);
  const confirm = mock.method(window, 'confirm', () => false);
  act(() => result.current.closeReview());
  assert.equal(confirm.mock.callCount(), 1);
  assert.equal(onClose.mock.callCount(), 0);
  confirm.mock.restore();
});
