import './setupDom.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { afterEach, mock } from 'node:test';
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';
import { buildProjectCreateInput, buildReviewedProjectCreateInput, canSubmitProjectProfileCandidate } from '../src/features/projects/create/projectCreateInput';
import { buildProjectUpdateInput, getFilledProjectDossierItems, getUnfilledProjectDossierItems } from '../src/features/projects/dossier/projectDossierModel';
import { useProjectProfileDrafts, type ProjectProfileDraftApi } from '../src/features/projects/dossier/useProjectProfileDrafts';
import { buildProjectProfileDraftEditorState, buildProjectProfileSelectedPayload, getProjectProfileDraftFieldStatus } from '../src/features/projects/projectProfileDraftReview';
import type { Project } from '../src/features/projects/types';
import { createProject } from '../src/features/projects/api';

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@douyinfe/semi-illustrations') {
      return { url: 'data:text/javascript,export const IllustrationNoContent = () => null, IllustrationNoContentDark = () => null;', shortCircuit: true };
    }
    if (specifier.endsWith('.png')) return { url: 'data:text/javascript,export default "";', shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    if (url.startsWith('file:') && (url.endsWith('.js') || url.endsWith('.cjs'))) {
      const file = new URL(url);
      const source = file.pathname.endsWith('/utils/date-fns-extra.js')
        ? readFileSync(file, 'utf8').replace(/import \{.*?\} from 'date-fns-tz';/, `import tz from 'date-fns-tz';
const { toDate, format: dateFnsFormat, utcToZonedTime: dateFnsUtcToZonedTime, zonedTimeToUtc: dateFnsZonedTimeToUtc } = tz;`)
        : readFileSync(file, 'utf8');
      const format = /(^|\n)\s*(?:import\s|export\s)/.test(source) ? 'module' : 'commonjs';
      return { format, source: file.pathname.endsWith('/form/utils.js') ? source.replace("import AsyncValidator from 'async-validator';", "import AsyncValidatorModule from 'async-validator'; const AsyncValidator = AsyncValidatorModule.default ?? AsyncValidatorModule;") : source, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

Object.assign(globalThis, { React });
class ResizeObserverMock { observe() {} unobserve() {} disconnect() {} }
Object.assign(globalThis, { ResizeObserver: ResizeObserverMock });
Object.assign(window, { ResizeObserver: ResizeObserverMock, requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(Date.now()), 0), cancelAnimationFrame: (id: number) => clearTimeout(id) });
const canvasMock = mock.method(window.HTMLCanvasElement.prototype, 'getContext', () => ({ fillRect() {}, clearRect() {}, getImageData: () => ({ data: [] }), putImageData() {}, createImageData: () => [], setTransform() {}, drawImage() {}, save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, translate() {}, scale() {}, rotate() {}, arc() {}, fill() {}, measureText: () => ({ width: 0 }), transform() {}, rect() {}, clip() {} }));
const { ProjectProfileDraftReviewColumn } = await import('../src/features/projects/ProjectProfileAiWorkspace');
const { DossierToc } = await import('../src/features/projects/dossier/DossierToc');
canvasMock.mock.restore();
hooks.deregister();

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
    result.current.setInstruction('修改结尾，写得紧凑');
    result.current.setFieldKeys(['title', 'summary']);
  });
  assert.equal(result.current.canRegenerateDraft, true);
  await act(() => result.current.handleRegenerateDraft());
  assert.deepEqual(createProjectProfileDraft.mock.calls[0].arguments, [project.id, { intent: 'revise', instruction: '修改结尾，写得紧凑', fieldKeys: ['title', 'summary'], candidate: { title: '建议标题', summary: '建议简介' } }]);
  assert.equal(result.current.activeDraft?.id, generated.id);
  assert.equal(result.current.draftEditorState.values.title, '新草案');
  assert.equal(result.current.instruction, '修改结尾，写得紧凑');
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

test('empty or invalid suggestions stay unselected and cannot report adoptable even if explicitly selected', async () => {
  const updateAiDraft = mock.fn(async () => draft);
  const { result } = setup({ listAiDrafts: async () => [{ ...draft, payload: { mainPlot: ' ', estimatedChapters: 'NaN' } }], updateAiDraft });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  assert.equal(result.current.draftEditorState.decisions.mainPlot, 'keep_current');
  act(() => {
    result.current.updateDraftValue('title', '   ');
    result.current.updateDraftDecision('summary', 'keep_current');
    result.current.updateDraftDecision('mainPlot', 'use_ai');
    result.current.updateDraftDecision('estimatedChapters', 'use_ai');
  });
  assert.equal(result.current.canApplyDraft, false);
  assert.equal(result.current.draftEditorState.decisions.title, 'keep_current');
  assert.equal(result.current.draftEditorState.decisions.estimatedChapters, 'keep_current');
  assert.equal(getProjectProfileDraftFieldStatus(result.current.draftEditorState, 'title'), 'skipped');
  assert.notEqual(getProjectProfileDraftFieldStatus(result.current.draftEditorState, 'mainPlot'), 'apply');
  assert.equal(getProjectProfileDraftFieldStatus(result.current.draftEditorState, 'estimatedChapters'), 'skipped');
  await act(() => result.current.handleApplyDraft());
  assert.equal(updateAiDraft.mock.callCount(), 0);
});

test('editing an invalid numeric suggestion to a valid value selects it for apply', async () => {
  const updateAiDraft = mock.fn(async () => draft);
  const { result } = setup({ listAiDrafts: async () => [{ ...draft, payload: { estimatedChapters: 'many' } }], updateAiDraft });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  assert.equal(result.current.draftEditorState.decisions.estimatedChapters, 'keep_current');

  act(() => result.current.updateDraftValue('estimatedChapters', '60'));

  assert.equal(result.current.draftEditorState.decisions.estimatedChapters, 'use_ai');
  assert.equal(result.current.canApplyDraft, true);
  assert.deepEqual(buildProjectProfileSelectedPayload(result.current.draftEditorState), { estimatedChapters: 60 });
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
  assert.equal(result.current.instruction, '');
  assert.equal(result.current.intent, 'revise');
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
  act(() => result.current.setInstruction('调整简介'));
  let generating!: Promise<void>;
  act(() => { generating = result.current.handleGenerateProjectProfile(); });
  assert.equal(result.current.aiBusy, true);
  rerender({ project, visible: false });
  await act(async () => { generation.resolve(generated); await generating; });
  assert.equal(result.current.aiBusy, false);
  assert.equal(listAiDrafts.mock.callCount(), 1);
  assert.equal(notify.mock.callCount(), 0);
});

test('aiGenerating is true only while generating or regenerating drafts', async () => {
  const generation = deferred<GeneratedDraft>();
  const regeneratedDraft = { ...generated, id: 'regenerated', payload: { title: '反馈新版' } };
  const regeneration = deferred<GeneratedDraft>();
  let createCalls = 0;
  const { result } = setup({
    listAiDrafts: async () => [draft],
    createProjectProfileDraft: () => (++createCalls === 1 ? generation.promise : regeneration.promise),
  });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));

  act(() => result.current.setInstruction('调整简介'));
  let generating!: Promise<void>;
  act(() => { generating = result.current.handleGenerateProjectProfile(); });
  assert.equal(result.current.aiBusy, true);
  assert.equal(result.current.aiGenerating, true);
  await act(async () => { generation.resolve(generated); await generating; });
  assert.equal(result.current.aiBusy, false);
  assert.equal(result.current.aiGenerating, false);

  act(() => result.current.setInstruction('改标题'));
  let regenerating!: Promise<void>;
  act(() => { regenerating = result.current.handleRegenerateDraft(); });
  assert.equal(result.current.aiBusy, true);
  assert.equal(result.current.aiGenerating, true);
  await act(async () => { regeneration.resolve(regeneratedDraft); await regenerating; });
  assert.equal(result.current.aiBusy, false);
  assert.equal(result.current.aiGenerating, false);
});

test('aiGenerating ends after create/regenerate request while deferred draft refresh remains aiBusy', async () => {
  const generatedList = deferred<GeneratedDraft[]>();
  const regeneratedList = deferred<GeneratedDraft[]>();
  let listCalls = 0;
  let createCalls = 0;
  const { result } = setup({
    listAiDrafts: async () => {
      listCalls++;
      if (listCalls === 1) return [draft];
      if (listCalls === 2) return generatedList.promise;
      return regeneratedList.promise;
    },
    createProjectProfileDraft: async () => (++createCalls === 1 ? generated : { ...generated, id: 'regenerated', payload: { title: '反馈新版' } }),
  });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));

  act(() => result.current.setInstruction('调整简介'));
  let generating!: Promise<void>;
  act(() => { generating = result.current.handleGenerateProjectProfile(); });
  await waitFor(() => assert.equal(listCalls, 2));
  assert.equal(result.current.aiBusy, true);
  assert.equal(result.current.aiGenerating, false);
  await act(async () => { generatedList.resolve([draft, generated]); await generating; });
  assert.equal(result.current.activeDraft?.id, generated.id);

  act(() => result.current.setInstruction('改标题'));
  let regenerating!: Promise<void>;
  act(() => { regenerating = result.current.handleRegenerateDraft(); });
  await waitFor(() => assert.equal(listCalls, 3));
  assert.equal(result.current.aiBusy, true);
  assert.equal(result.current.aiGenerating, false);
  await act(async () => { regeneratedList.resolve([draft, generated, { ...generated, id: 'regenerated', payload: { title: '反馈新版' } }]); await regenerating; });
  assert.equal(result.current.activeDraft?.id, 'regenerated');
});

test('aiGenerating stays false while saving applying or discarding drafts', async () => {
  const saving = deferred<GeneratedDraft>();
  const applying = deferred<GeneratedDraft>();
  const discarding = deferred<GeneratedDraft>();
  const { result } = setup({
    updateAiDraft: () => saving.promise,
    applyAiDraft: () => applying.promise,
    discardAiDraft: () => discarding.promise,
  });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));

  act(() => result.current.updateDraftValue('title', '保存中的标题'));
  let savingAction!: Promise<void>;
  act(() => { savingAction = result.current.handleSaveDraftEdit(); });
  assert.equal(result.current.aiBusy, true);
  assert.equal(result.current.aiGenerating, false);
  await act(async () => { saving.resolve(draft); await savingAction; });

  let applyingAction!: Promise<void>;
  act(() => { applyingAction = result.current.handleApplyDraft(); });
  assert.equal(result.current.aiBusy, true);
  assert.equal(result.current.aiGenerating, false);
  await act(async () => { applying.resolve(draft); await applyingAction; });

  let discardAction!: Promise<void>;
  act(() => { discardAction = result.current.handleDiscardDraft(); });
  assert.equal(result.current.aiBusy, true);
  assert.equal(result.current.aiGenerating, false);
  await act(async () => { discarding.resolve(draft); await discardAction; });
  assert.equal(result.current.aiGenerating, false);
});

test('aiGenerating resets when the review closes and reopens during generation', async () => {
  const generation = deferred<GeneratedDraft>();
  const { result, rerender } = setup({ createProjectProfileDraft: () => generation.promise });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  act(() => result.current.setInstruction('调整简介'));
  let generating!: Promise<void>;
  act(() => { generating = result.current.handleGenerateProjectProfile(); });
  assert.equal(result.current.aiGenerating, true);
  rerender({ project, visible: false });
  assert.equal(result.current.aiGenerating, false);
  rerender({ project, visible: true });
  assert.equal(result.current.aiGenerating, false);
  await act(async () => { generation.resolve(generated); await generating; });
  assert.equal(result.current.aiGenerating, false);
});

test('review decision radio calls onDecisionChange and unchanged fields render one-line notice', async () => {
  const onValueChange = mock.fn();
  const onDecisionChange = mock.fn();
  const currentProject = { ...project, summary: '当前简介' };
  const editorState = buildProjectProfileDraftEditorState(currentProject, { title: '建议标题', summary: '当前简介' });
  render(<ProjectProfileDraftReviewColumn project={currentProject} activeDraft={draft} editorState={editorState} onValueChange={onValueChange} onDecisionChange={onDecisionChange} />);

  fireEvent.click(screen.getAllByRole('radio', { name: '保留原文' })[0]);
  assert.deepEqual(onDecisionChange.mock.calls[0].arguments, ['title', 'keep_current']);
  assert.ok(screen.getByText('简介 · 与当前一致，无需处理'));
  assert.equal(screen.queryByText('应用此建议'), null);
  assert.equal(screen.queryByText('跳过'), null);
});

test('new book review shows a single proposal without current text or revision actions', () => {
  const editorState = buildProjectProfileDraftEditorState({}, { title: '新书', summary: '新书简介' });
  render(<ProjectProfileDraftReviewColumn project={project} mode="create" activeDraft={{ ...draft, payload: { title: '新书', summary: '新书简介' } }} editorState={editorState} onValueChange={() => {}} onDecisionChange={() => {}} />);
  assert.equal(screen.queryByText('当前'), null);
  assert.equal(screen.queryByRole('radio', { name: '保留原文' }), null);
  assert.ok(screen.getByText('新书方案'));
});

test('new book proposal without a title retains a manual title recovery editor', () => {
  const onValueChange = mock.fn();
  render(<ProjectProfileDraftReviewColumn mode="create" activeDraft={{ ...draft, payload: { summary: '简介' } }} editorState={buildProjectProfileDraftEditorState({}, { summary: '简介' })} onValueChange={onValueChange} onDecisionChange={() => {}} />);
  fireEvent.change(screen.getByRole('textbox', { name: '标题 AI 建议编辑' }), { target: { value: '手动补上书名' } });
  assert.deepEqual(onValueChange.mock.calls[0].arguments, ['title', '手动补上书名']);
});

test('suggestion switching is held during generation and dirty edits remain active', async () => {
  const pending = deferred<GeneratedDraft>();
  const next = { ...draft, id: 'next', payload: { title: '另一份' } };
  let listCalls = 0;
  const { result } = setup({ listAiDrafts: async () => ++listCalls === 1 ? [draft, next] : [draft, next, generated], createProjectProfileDraft: () => pending.promise });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  act(() => { result.current.setInstruction('调整简介'); result.current.setFieldKeys(['summary']); });
  let work!: Promise<void>;
  act(() => { work = result.current.handleGenerateProjectProfile(); });
  act(() => result.current.setActiveDraftId(next.id));
  assert.equal(result.current.activeDraft?.id, draft.id);
  act(() => result.current.updateDraftValue('title', '输入保留'));
  await act(async () => { pending.resolve(generated); await work; });
  assert.equal(result.current.activeDraft?.id, draft.id);
  assert.equal(result.current.draftEditorState.values.title, '输入保留');
});

test('empty review has one invitation and no inactive bulk controls', () => {
  render(<ProjectProfileDraftReviewColumn project={project} mode="create" editorState={buildProjectProfileDraftEditorState({}, undefined)} onValueChange={() => {}} onDecisionChange={() => {}} />);
  assert.equal(screen.queryByRole('button', { name: '全部采用' }), null);
  assert.equal(screen.queryByText(/已选择 0/), null);
  assert.ok(screen.getByText('从一个故事想法开始'));
});

test('clarification appears as a question without fake field changes', () => {
  const questionDraft = { ...draft, payload: {}, generationMetadata: { intent: 'revise', fieldKeys: ['summary'], note: '当前设定需要澄清', question: '希望保留现有结局吗？' } };
  render(<ProjectProfileDraftReviewColumn project={project} activeDraft={questionDraft} editorState={buildProjectProfileDraftEditorState(project, {})} onValueChange={() => {}} onDecisionChange={() => {}} />);
  assert.ok(screen.getByText('希望保留现有结局吗？'));
  assert.equal(screen.queryByRole('radio'), null);
});

test('reply to a clarification includes the question and selected field scope', async () => {
  const questionDraft = { ...draft, payload: {}, generationMetadata: { intent: 'revise', fieldKeys: ['summary'], instruction: '缩短简介，不改结局', question: '保留当前结局吗？' } };
  const create = mock.fn<ProjectProfileDraftApi['createProjectProfileDraft']>(async () => generated);
  const { result } = setup({ listAiDrafts: async () => [questionDraft], createProjectProfileDraft: create });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, questionDraft.id));
  act(() => { result.current.setInstruction('保留，简介不剧透'); result.current.setFieldKeys(['summary']); });
  await act(async () => result.current.handleRegenerateDraft());
  const request = create.mock.calls[0].arguments[1];
  assert.match(request.instruction, /保留当前结局吗/);
  assert.match(request.instruction, /保留，简介不剧透/);
  assert.match(request.instruction, /缩短简介，不改结局/);
  assert.deepEqual(request.fieldKeys, ['summary']);
});

test('legacy null placeholders remain unselected while explicit revision clears stay adoptable', async () => {
  const legacy = { ...draft, payload: { title: '建议标题', summary: null } };
  const { result, rerender } = setup({ listAiDrafts: async () => [legacy] });
  rerender({ project: { ...project, summary: '必须保留的简介' }, visible: true });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, legacy.id));
  assert.equal(result.current.draftEditorState.decisions.summary, 'keep_current');
  assert.ok(!('summary' in buildProjectProfileSelectedPayload(result.current.draftEditorState)));
});

test('new result does not replace suggestion edits made while generation is running', async () => {
  const pending = deferred<GeneratedDraft>();
  let lists = 0;
  const { result } = setup({ listAiDrafts: async () => ++lists === 1 ? [draft] : [draft, generated], createProjectProfileDraft: () => pending.promise });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  act(() => { result.current.setInstruction('改写简介'); result.current.setFieldKeys(['summary']); });
  let work!: Promise<void>;
  act(() => { work = result.current.handleGenerateProjectProfile(); });
  act(() => result.current.updateDraftValue('title', '生成期间的新编辑'));
  await act(async () => { pending.resolve(generated); await work; });
  assert.equal(result.current.activeDraft?.id, draft.id);
  assert.equal(result.current.draftEditorState.values.title, '生成期间的新编辑');
  assert.ok(result.current.aiDrafts.some((item) => item.id === generated.id));
});

test('review disables adopting blank and invalid numeric suggestions but keeps current selectable', async () => {
  const onValueChange = mock.fn();
  const onDecisionChange = mock.fn();
  const editorState = buildProjectProfileDraftEditorState(project, { title: ' ', estimatedChapters: 'abc', wordsPerChapter: '3000' });
  editorState.decisions.wordsPerChapter = 'keep_current';
  render(<ProjectProfileDraftReviewColumn project={project} activeDraft={{ ...draft, payload: { title: ' ', estimatedChapters: 'abc', wordsPerChapter: '3000' } }} editorState={editorState} onValueChange={onValueChange} onDecisionChange={onDecisionChange} />);

  const adoptOptions = screen.getAllByRole('radio', { name: '采用灵稿' }) as HTMLInputElement[];
  const keepOptions = screen.getAllByRole('radio', { name: '保留原文' }) as HTMLInputElement[];
  assert.equal(editorState.decisions.title, 'keep_current');
  assert.equal(editorState.decisions.estimatedChapters, 'keep_current');
  assert.equal(editorState.decisions.wordsPerChapter, 'keep_current');
  assert.equal(adoptOptions[0].disabled, true);
  assert.equal(keepOptions[0].disabled, false);
  assert.equal(adoptOptions[1].disabled, true);
  assert.equal(keepOptions[1].disabled, false);
  assert.equal(adoptOptions[2].disabled, false);
  assert.equal(keepOptions[2].disabled, false);

  fireEvent.click(adoptOptions[0]);
  fireEvent.click(adoptOptions[1]);
  fireEvent.click(keepOptions[1]);
  fireEvent.click(adoptOptions[2]);
  assert.equal(onDecisionChange.mock.callCount(), 1);
  assert.deepEqual(onDecisionChange.mock.calls[0].arguments, ['wordsPerChapter', 'use_ai']);
  assert.deepEqual(buildProjectProfileSelectedPayload({ ...editorState, decisions: { ...editorState.decisions, wordsPerChapter: 'use_ai' } }), { wordsPerChapter: 3000 });
});

test('dossier toc jump focuses the real target and respects reduced motion without extra window scroll', () => {
  const groups = [{ title: '卷宗', filledCount: 1, total: 1, items: [{ key: 'summary', label: '简介', filled: true, chars: 12, target: 'field' as const }] }];
  const target = document.createElement('section');
  target.id = 'dossier-field-summary';
  document.body.appendChild(target);
  const scrollIntoView = mock.fn(() => {});
  Object.defineProperty(target, 'scrollIntoView', { configurable: true, value: scrollIntoView });
  const scrollTo = mock.fn(() => {});
  Object.defineProperty(window, 'scrollTo', { configurable: true, value: scrollTo });
  const matchMedia = mock.fn((query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)', media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }));
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: matchMedia });

  render(<DossierToc groups={groups} onExpandAll={() => {}} onCollapseLong={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: /简介/ }));

  assert.equal(document.activeElement, target);
  assert.deepEqual(scrollIntoView.mock.calls[0].arguments, [{ block: 'start', behavior: 'auto' }]);
  assert.equal(scrollTo.mock.callCount(), 0);
  assert.equal(target.getAttribute('tabindex'), '-1');
  target.remove();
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
  ready.decisions.title = 'keep_current';
  assert.equal(canSubmitProjectProfileCandidate(draft, ready), false);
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

test('reviewed creation sends the candidate ID as a route parameter', async () => {
  const fetch = mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ id: 'created' }), {
    headers: { 'Content-Type': 'application/json' },
  }));
  try {
    await createProject(buildReviewedProjectCreateInput({ title: '审阅后的新书', profileCandidateId: 'candidate/a' }));
    assert.match(String(fetch.mock.calls[0].arguments[0]), /\/ai-drafts\/project-profile\/candidate%2Fa\/create-project$/);
    assert.deepEqual(JSON.parse(String(fetch.mock.calls[0].arguments[1]?.body)), { title: '审阅后的新书', status: 'planning' });
  } finally {
    fetch.mock.restore();
  }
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

test('terminal application locks suggestion edits until completion', async () => {
  const applying = deferred<GeneratedDraft>();
  let listCalls = 0;
  const { result, onClose } = setup({ listAiDrafts: async () => { listCalls++; return [draft]; }, applyAiDraft: () => applying.promise });
  await waitFor(() => assert.equal(result.current.activeDraft?.id, draft.id));
  act(() => result.current.updateDraftValue('title', '提交标题'));
  let action!: Promise<void>;
  act(() => { action = result.current.handleApplyDraft(); });
  act(() => result.current.updateDraftValue('title', '后续编辑'));
  await act(async () => { applying.resolve(draft); await action; });
  assert.equal(result.current.draftEditorState.values.title, '提交标题');
  assert.equal(listCalls, 2);
  assert.equal(onClose.mock.callCount(), 1);
});
