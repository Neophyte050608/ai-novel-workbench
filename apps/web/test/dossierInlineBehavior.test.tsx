import './setupDom.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { afterEach, mock } from 'node:test';
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import type { Project } from '../src/features/projects/types';
import type { ProjectProfileDraftApi } from '../src/features/projects/dossier/useProjectProfileDrafts';
import { hasUnsavedChanges } from '../src/shared/hooks/unsavedChangesRegistry';

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@douyinfe/semi-illustrations') {
      return { url: 'data:text/javascript,export const IllustrationNoContent = () => null, IllustrationNoContentDark = () => null;', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    if (/\.(png|webp)$/.test(url)) return { format: 'module', source: 'export default "test-image";', shortCircuit: true };
    if (url.startsWith('file:') && (url.endsWith('.js') || url.endsWith('.cjs'))) {
      const file = new URL(url);
      let source = readFileSync(file, 'utf8');
      if (file.pathname.endsWith('/utils/date-fns-extra.js')) source = source.replace(/import \{.*?\} from 'date-fns-tz';/, `import tz from 'date-fns-tz'; const { toDate, format: dateFnsFormat, utcToZonedTime: dateFnsUtcToZonedTime, zonedTimeToUtc: dateFnsZonedTimeToUtc } = tz;`);
      if (file.pathname.endsWith('/form/utils.js')) source = source.replace("import AsyncValidator from 'async-validator';", "import AsyncValidatorModule from 'async-validator'; const AsyncValidator = AsyncValidatorModule.default ?? AsyncValidatorModule;");
      return { format: /(^|\n)\s*(?:import\s|export\s)/.test(source) ? 'module' : 'commonjs', source, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
Object.assign(globalThis, { React, ResizeObserver: class { observe() {} disconnect() {} } });
Object.assign(window, { requestAnimationFrame: (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 0), cancelAnimationFrame: (id: number) => window.clearTimeout(id) });
const canvas = mock.method(window.HTMLCanvasElement.prototype, 'getContext', () => ({ fillRect() {} }));
const { ProjectDossier } = await import('../src/features/projects/dossier/ProjectDossier');
// These imports also define the intended editor and field-suggestion contracts.
const { useDossierEditor } = await import('../src/features/projects/dossier/useDossierEditor');
const { useDossierFieldSuggestion } = await import('../src/features/projects/dossier/useDossierFieldSuggestion');
const { DossierTaxonomyEditor } = await import('../src/features/projects/dossier/DossierTaxonomyEditor');
canvas.mock.restore();
hooks.deregister();

afterEach(() => { cleanup(); mock.restoreAll(); });

const project: Project = {
  id: 'dossier-a', title: '雾港书', status: 'planning', language: 'zh-CN',
  summary: '原有简介', mainPlot: '原有主线', genres: [], tags: [], createdAt: '', updatedAt: '',
  _count: { chapters: 0, characters: 0, worldItems: 0, generationTasks: 0, generatedDrafts: 0 },
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { resolve, reject, promise };
}
const draft = { id: 'suggestion', projectId: project.id, targetId: project.id, targetType: 'project_profile', draftType: 'update', payload: { summary: '书灵建议' }, status: 'pending', createdAt: '', updatedAt: '', generationMetadata: { currentValues: { summary: project.summary } } };
function draftApi(overrides: Partial<ProjectProfileDraftApi> = {}): ProjectProfileDraftApi {
  return { listAiDrafts: async () => [], createProjectProfileDraft: async () => draft, updateAiDraft: async () => draft, applyAiDraft: async () => draft, discardAiDraft: async () => draft, ...overrides };
}

test('single-field save updates only that field and supports clearing nullable text', async () => {
  const onSave = mock.fn(async () => {});
  const { result } = renderHook(() => useDossierEditor({ project, onSave }));
  act(() => { result.current.start('summary'); result.current.update('summary', ''); });
  await act(() => result.current.save());
  assert.deepEqual(onSave.mock.calls[0].arguments, [{ summary: null }]);
  assert.equal(result.current.mode, undefined);
  assert.equal(hasUnsavedChanges(), false);
});

test('switching editor shows an inline guard and continuing keeps the same input', () => {
  const { result } = renderHook(() => useDossierEditor({ project, onSave: async () => {} }));
  act(() => { result.current.start('summary'); result.current.update('summary', '未保存简介'); result.current.start('mainPlot'); });
  assert.equal(result.current.mode, 'summary');
  assert.equal(result.current.confirming, true);
  act(() => result.current.stay());
  assert.equal(result.current.values.summary, '未保存简介');
  assert.equal(result.current.confirming, false);
  act(() => { result.current.start('mainPlot'); result.current.discard(); });
  assert.equal(result.current.mode, 'mainPlot');
  assert.equal(hasUnsavedChanges(), false);
});

test('a failed save retains input, error and navigation protection', async () => {
  const { result } = renderHook(() => useDossierEditor({ project, onSave: async () => { throw new Error('保存失败'); } }));
  act(() => { result.current.start('summary'); result.current.update('summary', '重试时仍在'); });
  await act(() => result.current.save());
  assert.equal(result.current.values.summary, '重试时仍在');
  assert.equal(result.current.error, '保存失败');
  assert.equal(hasUnsavedChanges(), true);
});

test('edits typed during save remain pending, duplicate saves are ignored', async () => {
  const pending = deferred<void>();
  const onSave = mock.fn(() => pending.promise);
  const { result } = renderHook(() => useDossierEditor({ project, onSave }));
  act(() => { result.current.start('summary'); result.current.update('summary', '提交版本'); });
  let action!: Promise<void>;
  act(() => { action = result.current.save(); });
  act(() => { void result.current.save(); result.current.update('summary', '继续输入'); });
  await act(async () => { pending.resolve(); await action; });
  assert.equal(onSave.mock.callCount(), 1);
  assert.deepEqual(onSave.mock.calls[0].arguments, [{ summary: '提交版本' }]);
  assert.equal(result.current.values.summary, '继续输入');
  assert.equal(result.current.mode, 'summary');
  assert.equal(hasUnsavedChanges(), true);
});

test('a late save cannot close or overwrite an editor for another project', async () => {
  const pending = deferred<void>();
  const { result, rerender } = renderHook((props) => useDossierEditor(props), { initialProps: { project, onSave: () => pending.promise } });
  act(() => { result.current.start('summary'); result.current.update('summary', '旧书输入'); });
  let saving!: Promise<void>;
  act(() => { saving = result.current.save(); });
  rerender({ project: { ...project, id: 'other', summary: '另一部小说' }, onSave: async () => {} });
  act(() => { result.current.start('summary'); result.current.update('summary', '新书输入'); });
  await act(async () => { pending.resolve(); await saving; });
  assert.equal(result.current.values.summary, '新书输入');
  assert.equal(result.current.mode, 'summary');
});

test('full editor retains the TOC and inline exit prompt does not remount the form', async () => {
  render(<ProjectDossier project={project} onSave={async () => {}} onProjectApplied={async () => {}} onDelete={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: /整页执笔态/ }));
  assert.ok(screen.getByRole('navigation', { name: '小说卷宗目录' }));
  const input = screen.getByRole('textbox', { name: '小说名' });
  fireEvent.change(input, { target: { value: '未保存标题' } });
  fireEvent.click(screen.getByRole('button', { name: '退出执笔' }));
  const guard = screen.getByRole('region', { name: '未保存修改' });
  fireEvent.click(within(guard).getByRole('button', { name: '继续执笔' }));
  assert.equal(screen.getByRole('textbox', { name: '小说名' }), input);
  assert.equal((input as HTMLInputElement).value, '未保存标题');
  fireEvent.click(screen.getByRole('button', { name: '退出执笔' }));
  fireEvent.click(within(screen.getByRole('region', { name: '未保存修改' })).getByRole('button', { name: '放弃并退出' }));
  assert.equal(screen.queryByRole('textbox', { name: '小说名' }), null);
});

test('reading fields expose accessible inline editing, saving affects no other field', async () => {
  const onSave = mock.fn(async () => {});
  render(<ProjectDossier project={project} onSave={onSave} onProjectApplied={async () => {}} onDelete={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '修改简介' }));
  fireEvent.change(screen.getByRole('textbox', { name: '简介' }), { target: { value: '原地修改' } });
  fireEvent.click(screen.getByRole('button', { name: '保存此项' }));
  await act(async () => { await Promise.resolve(); });
  assert.equal(onSave.mock.callCount(), 1);
  assert.deepEqual(onSave.mock.calls[0].arguments, [{ summary: '原地修改' }]);
  assert.equal(screen.queryByRole('textbox', { name: '简介' }), null);
});

test('StrictMode opening and reopening long prose sizes the first mount without input or dirty state', () => {
  // JSDOM has no layout: supply only the measured dimensions, keeping Semi and the editor real.
  const textareaPrototype = window.HTMLTextAreaElement.prototype;
  const originalScrollHeight = Object.getOwnPropertyDescriptor(textareaPrototype, 'scrollHeight');
  const originalClientHeight = Object.getOwnPropertyDescriptor(textareaPrototype, 'clientHeight');
  Object.defineProperties(textareaPrototype, {
    scrollHeight: { configurable: true, get: () => 922 },
    clientHeight: { configurable: true, get: () => 124 },
  });
  try {
    const summary = Array.from({ length: 32 }, (_, i) => `第${i + 1}段：雾港旧灯塔留下了寻找失踪朋友的线索。`).join('\n');
    const onSave = mock.fn(async () => {});
    render(<React.StrictMode><ProjectDossier project={{ ...project, summary }} onSave={onSave}
      onProjectApplied={async () => {}} onDelete={() => {}} /></React.StrictMode>);
    for (let opening = 0; opening < 2; opening++) {
      fireEvent.click(screen.getByRole('button', { name: '修改简介' }));
      const input = screen.getByRole('textbox', { name: '简介' }) as HTMLTextAreaElement;
      assert.ok(Number.parseFloat(input.style.height) >= input.scrollHeight);
      assert.equal(input.value, summary);
      assert.equal(document.activeElement, input);
      assert.equal(hasUnsavedChanges(), false);
      assert.equal(onSave.mock.callCount(), 0);
      fireEvent.click(screen.getByRole('button', { name: '取消' }));
      assert.equal(screen.queryByRole('region', { name: '未保存修改' }), null);
      assert.equal(screen.queryByRole('textbox', { name: '简介' }), null);
      assert.equal(document.activeElement, screen.getByRole('button', { name: '修改简介' }));
    }
  } finally {
    cleanup();
    if (originalScrollHeight) Object.defineProperty(textareaPrototype, 'scrollHeight', originalScrollHeight);
    else Reflect.deleteProperty(textareaPrototype, 'scrollHeight');
    if (originalClientHeight) Object.defineProperty(textareaPrototype, 'clientHeight', originalClientHeight);
    else Reflect.deleteProperty(textareaPrototype, 'clientHeight');
  }
});

test('field generation is scoped and never overwrites the original before adoption', async () => {
  const createProjectProfileDraft = mock.fn(async () => draft);
  const applyAiDraft = mock.fn(async () => draft);
  const updateAiDraft = mock.fn(async () => draft);
  const onApplied = mock.fn(async () => {});
  const { result } = renderHook(() => useDossierFieldSuggestion({ project, draftApi: draftApi({ createProjectProfileDraft, applyAiDraft, updateAiDraft }), onApplied }));
  await act(() => result.current.generate('summary'));
  assert.equal(createProjectProfileDraft.mock.calls[0].arguments[1].intent, 'revise');
  assert.deepEqual(createProjectProfileDraft.mock.calls[0].arguments[1].fieldKeys, ['summary']);
  assert.equal(project.summary, '原有简介');
  assert.equal(applyAiDraft.mock.callCount(), 0);
  act(() => result.current.edit('作者修订后的建议'));
  await act(() => result.current.apply());
  assert.deepEqual(updateAiDraft.mock.calls[0].arguments, [project.id, draft.id, { payload: { summary: '作者修订后的建议' } }]);
  assert.equal(applyAiDraft.mock.callCount(), 1);
  assert.equal(onApplied.mock.callCount(), 1);
});

test('declared dossier field command opens a real scoped suggestion without applying it', async () => {
  const bus = await import('../src/shared/book-spirit/bookSpiritBus');
  const createProjectProfileDraft = mock.fn(async () => draft);
  const applyAiDraft = mock.fn(async () => draft);
  const { container } = render(<ProjectDossier project={project} onSave={async () => {}}
    onProjectApplied={async () => {}} onDelete={() => {}}
    draftApi={draftApi({ createProjectProfileDraft, applyAiDraft })} />);
  const target = container.querySelector('[data-spirit-drop-target="true"][data-spirit-drop-label*="简介"]');
  assert.ok(target);
  const command = JSON.parse(target.getAttribute('data-spirit-drop-payload')!);
  act(() => { bus.dispatchBookSpiritCommand(project.id, command); });
  await waitFor(() => assert.equal(createProjectProfileDraft.mock.callCount(), 1));
  assert.deepEqual(createProjectProfileDraft.mock.calls[0].arguments[1].fieldKeys, ['summary']);
  assert.ok(screen.getByRole('region', { name: '简介书灵建议' }));
  assert.equal(project.summary, '原有简介');
  assert.equal(applyAiDraft.mock.callCount(), 0);
});

test('field adoption rejects a changed baseline and preserves the suggestion', async () => {
  const applyAiDraft = mock.fn(async () => draft);
  const api = draftApi({ applyAiDraft });
  const { result, rerender } = renderHook((props) => useDossierFieldSuggestion(props), { initialProps: { project, draftApi: api, onApplied: async () => {} } });
  await act(() => result.current.generate('summary'));
  rerender({ project: { ...project, summary: '已由其他操作修改' }, draftApi: api, onApplied: async () => {} });
  await act(() => result.current.apply());
  assert.equal(applyAiDraft.mock.callCount(), 0);
  assert.match(result.current.error ?? '', /已变化/);
  assert.equal(result.current.text, '书灵建议');
});

test('full-page save sends changed taxonomy and text while preserving unrelated fields', async () => {
  const onSave = mock.fn(async () => {});
  const { result } = renderHook(() => useDossierEditor({ project, onSave }));
  act(() => result.current.start('all'));
  act(() => result.current.update('summary', '修改简介'));
  act(() => result.current.update('genreIds', ['mystery', 'fantasy']));
  act(() => result.current.update('tagIds', ['harbor']));
  await act(() => result.current.save());
  assert.deepEqual(onSave.mock.calls[0].arguments, [{
    summary: '修改简介', genreIds: ['mystery', 'fantasy'], primaryGenreId: 'mystery', tagIds: ['harbor'],
  }]);
});

test('invalid required or numeric fields stay open without sending a save', async () => {
  const onSave = mock.fn(async () => {});
  const { result } = renderHook(() => useDossierEditor({ project, onSave }));
  act(() => { result.current.start('title'); result.current.update('title', '   '); });
  await act(() => result.current.save());
  assert.match(result.current.error ?? '', /不能为空/);
  assert.equal(onSave.mock.callCount(), 0);
  act(() => { result.current.start('estimatedChapters'); result.current.discard(); result.current.update('estimatedChapters', 2.5); });
  await act(() => result.current.save());
  assert.match(result.current.error ?? '', /整数/);
  assert.equal(onSave.mock.callCount(), 0);
});

test('feedback regeneration uses the author-edited suggestion as candidate input', async () => {
  const createProjectProfileDraft = mock.fn(async () => draft);
  const { result } = renderHook(() => useDossierFieldSuggestion({ project, draftApi: draftApi({ createProjectProfileDraft }), onApplied: async () => {} }));
  await act(() => result.current.generate('summary'));
  act(() => { result.current.edit('作者编辑后的建议'); result.current.updateInstruction('节奏再紧凑一些'); });
  mock.method(window, 'confirm', () => true);
  await act(() => result.current.generate('summary'));
  assert.deepEqual(createProjectProfileDraft.mock.calls[1].arguments[1].candidate, { summary: '作者编辑后的建议' });
});

test('failed field generation shows inline error and preserves the original text', async () => {
  const { result } = renderHook(() => useDossierFieldSuggestion({
    project, draftApi: draftApi({ createProjectProfileDraft: async () => { throw new Error('模型不可用'); } }), onApplied: async () => {},
  }));
  await act(() => result.current.generate('summary'));
  assert.equal(result.current.error, '模型不可用');
  assert.equal(result.current.key, 'summary');
  assert.equal(result.current.busy, undefined);
  assert.equal(project.summary, '原有简介');
});

test('late field generation from another book is ignored', async () => {
  const pending = deferred<typeof draft>();
  const api = draftApi({ createProjectProfileDraft: () => pending.promise });
  const { result, rerender } = renderHook((props) => useDossierFieldSuggestion(props), { initialProps: { project, draftApi: api, onApplied: async () => {} } });
  let generating!: Promise<void>;
  act(() => { generating = result.current.generate('summary'); });
  rerender({ project: { ...project, id: 'other' }, draftApi: api, onApplied: async () => {} });
  await act(async () => { pending.resolve(draft); await generating; });
  assert.equal(result.current.key, undefined);
  assert.equal(result.current.text, '');
});

test('a committed adoption cannot be repeated after a refresh failure', async () => {
  const applyAiDraft = mock.fn(async () => draft);
  const { result } = renderHook(() => useDossierFieldSuggestion({
    project, draftApi: draftApi({ applyAiDraft }), onApplied: async () => { throw new Error('refresh'); },
  }));
  await act(() => result.current.generate('summary'));
  await act(() => result.current.apply());
  assert.match(result.current.error ?? '', /已采用/);
  assert.equal(result.current.canApply, false);
  await act(() => result.current.apply());
  assert.equal(applyAiDraft.mock.callCount(), 1);
});

test('saving a full page with no changes exits locally without an empty write', async () => {
  const onSave = mock.fn(async () => {});
  const { result } = renderHook(() => useDossierEditor({ project, onSave }));
  act(() => result.current.start('all'));
  await act(() => result.current.save());
  assert.equal(onSave.mock.callCount(), 0);
  assert.equal(result.current.mode, undefined);
});

test('an empty optional field matches the null baseline returned by generation', async () => {
  const applyAiDraft = mock.fn(async () => draft);
  const emptyProject = { ...project, summary: '' };
  const { result } = renderHook(() => useDossierFieldSuggestion({
    project: emptyProject,
    draftApi: draftApi({ createProjectProfileDraft: async () => ({ ...draft, generationMetadata: { currentValues: { summary: null } } }), applyAiDraft }),
    onApplied: async () => {},
  }));
  await act(() => result.current.generate('summary'));
  await act(() => result.current.apply());
  assert.equal(applyAiDraft.mock.callCount(), 1);
});

test('unavailable selected classifications remain visible and removable after loading', async () => {
  mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify([]), { status: 200 }));
  const genre = { id: 'old-genre', name: '旧类型', slug: 'old' };
  const tag = { id: 'old-tag', name: '旧标签', slug: 'old' };
  const onChange = mock.fn();
  render(<DossierTaxonomyEditor project={{ ...project, genres: [{ genre, isPrimary: true }], tags: [{ tag }] }}
    genreIds={[genre.id]} tagIds={[tag.id]} onChange={onChange} />);
  await waitFor(() => assert.ok(screen.getByRole('button', { name: /旧类型.*已停用/ })));
  fireEvent.click(screen.getByRole('button', { name: /旧类型.*已停用/ }));
  fireEvent.click(screen.getByRole('button', { name: /旧标签.*已停用/ }));
  assert.deepEqual(onChange.mock.calls.map((call) => call.arguments), [['genreIds', []], ['tagIds', []]]);
});

test('filled short fields keep manual editing without per-field AI polish', () => {
  render(<ProjectDossier project={{ ...project, subtitle: '潮声', estimatedChapters: 60, wordsPerChapter: 3000, tone: '沉静', pov: '第三人称', protagonist: '陈默' }}
    onSave={async () => {}} onProjectApplied={async () => {}} onDelete={() => {}} />);
  for (const label of ['小说名', '副标题', '状态', '语言', '预计章节', '单章字数', '基调', '视角', '主角']) {
    assert.ok(screen.getByRole('button', { name: `修改${label}` }));
    assert.equal(screen.queryByRole('button', { name: new RegExp(`请书灵.*${label}`) }), null);
  }
  fireEvent.doubleClick(screen.getByText('60'));
  assert.ok(screen.getByRole('button', { name: '保存此项' }));
});

test('empty short fields keep manual completion without per-field AI completion', () => {
  render(<ProjectDossier project={project} onSave={async () => {}} onProjectApplied={async () => {}} onDelete={() => {}} />);
  for (const label of ['副标题', '预计章节', '单章字数', '基调', '视角', '主角']) {
    assert.ok(screen.getByRole('button', { name: `补写${label}` }));
    assert.equal(screen.queryByRole('button', { name: new RegExp(`请书灵.*${label}`) }), null);
  }
  assert.equal(screen.queryByRole('button', { name: /请书灵.*小说名/ }), null);
});

test('only supported long narrative fields expose AI polish or completion', () => {
  const { container } = render(<ProjectDossier project={{ ...project, intro: '封底介绍' }}
    onSave={async () => {}} onProjectApplied={async () => {}} onDelete={() => {}} />);
  const actions = [...container.querySelectorAll('.spirit-dossier-field-ai')];
  assert.deepEqual(actions.map((button) => button.getAttribute('aria-label')), [
    '请书灵补写一句话梗概', '请书灵润色简介', '请书灵补写故事前提', '请书灵补写核心创意',
    '请书灵润色主线剧情', '请书灵补写故事种子', '请书灵补写世界观', '请书灵补写时代背景', '请书灵补写写作风格',
  ]);
  assert.deepEqual(actions.map((button) => button.textContent?.trim()), [
    '✦ 补写', '✦ 润色', '✦ 补写', '✦ 补写', '✦ 润色', '✦ 补写', '✦ 补写', '✦ 补写', '✦ 补写',
  ]);
  assert.ok(screen.getByRole('button', { name: '修改介绍' }));
  assert.equal(screen.queryByRole('button', { name: /请书灵.*介绍/ }), null);
});
