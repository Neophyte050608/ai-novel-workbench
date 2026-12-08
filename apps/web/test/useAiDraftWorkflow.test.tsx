import './setupDom.ts';
import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { GeneratedDraft, GenerationProgress } from '../src/features/ai-drafts/types';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@douyinfe/semi-ui') return {
      url: 'data:text/javascript,export const Notification = {success(){},error(){}};', shortCircuit: true,
    };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith('file:') && /\.(js|cjs)$/.test(url)) {
      const source = readFileSync(new URL(url), 'utf8');
      return { format: /(^|\n)\s*(?:import\s|export\s)/.test(source) ? 'module' : 'commonjs', source, shortCircuit: true };
    }
    const result = next(url, context);
    return url.endsWith('/shared/api/client.ts')
      ? { ...result, source: String(result.source).replace('import.meta.env.VITE_API_BASE', 'undefined') } : result;
  },
});
const { Notification } = await import('@douyinfe/semi-ui');
const { useAiDraftWorkflow } = await import('../src/features/ai-drafts/useAiDraftWorkflow');

const draft = { id: 'draft', projectId: 'project', targetType: 'scene_plan', targetId: 'scene', status: 'pending', payload: { goal: '旧目标' } } as GeneratedDraft;
class Source {
  static instances: Source[] = [];
  handler?: (event: { data: string }) => void;
  taskId: string;
  constructor(url: string) { this.taskId = url.split('/').at(-2)!; Source.instances.push(this); }
  addEventListener(_type: string, handler: Source['handler']) { this.handler = handler; }
  close() {}
  emit(patch: Partial<GenerationProgress>) {
    this.handler?.({ data: JSON.stringify({ taskId: this.taskId, status: 'running', sequence: 1, text: '', ...patch }) });
  }
}
Object.assign(globalThis, { EventSource: Source });
afterEach(() => { cleanup(); mock.restoreAll(); localStorage.clear(); Source.instances = []; });

function options() {
  return {
    visible: true, projectId: 'project', scopeKey: 'scene', storageKey: 'workflow',
    loadPreview: async () => ({ title: '参考' }),
    startStream: async (_params: { instruction: string }, _key: string) => ({ taskId: 'task' }),
    acceptDraft: (item: GeneratedDraft) => item.targetId === 'scene',
    onGenerated: (_drafts: GeneratedDraft[]) => {},
    generatedTitle: '已生成', onDraftsChanged: async () => {},
    onApplied: async (_draft: GeneratedDraft, _applied: GeneratedDraft) => {},
  };
}

test('preview errors expose retry, and a late result cannot replace a new scope preview', async () => {
  let attempt = 0;
  const opts = { ...options(), loadPreview: async () => {
    if (++attempt === 1) throw new Error('读取失败');
    return { title: '重试成功' };
  } };
  const hook = renderHook((value) => useAiDraftWorkflow(value), { initialProps: opts });
  await waitFor(() => assert.equal(hook.result.current.previewError, '读取失败'));
  await act(() => hook.result.current.reloadPreview());
  assert.equal(hook.result.current.preview?.title, '重试成功');
  let resolve!: (value: { title: string }) => void;
  hook.rerender({ ...opts, scopeKey: 'slow', loadPreview: () => new Promise((done) => { resolve = done; }) });
  await waitFor(() => assert.equal(hook.result.current.previewLoading, true));
  hook.rerender({ ...opts, scopeKey: 'new', loadPreview: async () => ({ title: '新场景' }) });
  await waitFor(() => assert.equal(hook.result.current.preview?.title, '新场景'));
  await act(async () => resolve({ title: '陈旧结果' }));
  assert.equal(hook.result.current.preview?.title, '新场景');
});

test('generation forwards requestKey, cancellation retains stream text, and completion filters provenance', async () => {
  mock.method(Notification, 'success', () => '');
  const opts = options();
  const start = mock.fn(async (_params: { instruction: string }, _key: string) => ({ taskId: `task${Source.instances.length + 1}` }));
  const generated = mock.fn(opts.onGenerated);
  mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    taskId: 'task1', status: 'canceled', sequence: 3, text: '已生成片段',
  })));
  const hook = renderHook(() => useAiDraftWorkflow({ ...opts, startStream: start, onGenerated: generated }));
  await act(() => hook.result.current.startGenerate({ instruction: '要求' }));
  assert.match(start.mock.calls[0].arguments[1], /^[\da-f-]{36}$/);
  await waitFor(() => assert.equal(Source.instances.length, 1));
  act(() => Source.instances[0].emit({ text: '已生成片段' }));
  await act(() => hook.result.current.cancelGenerate());
  assert.equal(hook.result.current.generating, false);
  assert.equal(hook.result.current.stream.progress?.text, '已生成片段');
  act(() => hook.result.current.stream.dismiss());
  await act(() => hook.result.current.startGenerate({ instruction: '再写' }));
  await waitFor(() => assert.equal(Source.instances.length, 2));
  await act(async () => Source.instances[1].emit({
    status: 'succeeded', sequence: 5,
    drafts: [
      draft,
      { ...draft, id: 'foreign', projectId: 'foreign' },
      { ...draft, id: 'global', projectId: null },
    ],
  }));
  assert.deepEqual(generated.mock.calls[0].arguments[0], [draft]);
});

test('edit/save, discard and apply share an action lock and clear feedback after adoption', async () => {
  mock.method(Notification, 'success', () => '');
  const notifications = mock.method(Notification, 'error', () => '');
  const changed = mock.fn(async () => {});
  const applied = mock.fn(async () => {});
  const requests: string[] = [];
  mock.method(globalThis, 'fetch', async (url: string, input?: RequestInit) => {
    requests.push(String(url));
    const patch = input?.body ? JSON.parse(String(input.body)) : {};
    return new Response(JSON.stringify({ ...draft, ...patch }));
  });
  const hook = renderHook(() => useAiDraftWorkflow({ ...options(), onDraftsChanged: changed, onApplied: applied }));
  await act(async () => {
    await hook.result.current.runAction('save', async () => {
      const saved = await hook.result.current.saveDraft(draft, { payload: { goal: '编辑目标' } });
      assert.deepEqual(saved?.payload, { goal: '编辑目标' });
    }, '保存失败');
  });
  assert.equal(changed.mock.callCount(), 1);
  act(() => hook.result.current.setFeedback('修改意见'));
  await act(() => hook.result.current.runAction('apply', async () => {
    await hook.result.current.applyDraft(draft, { activate: true });
  }, '应用失败'));
  assert.equal(applied.mock.callCount(), 1);
  assert.equal(hook.result.current.feedback, '');
  await act(() => hook.result.current.runAction('discard', async () => {
    await hook.result.current.discardDraft(draft);
  }, '丢弃失败'));
  assert.equal(changed.mock.callCount(), 2);
  assert.equal(requests.length, 3);
  assert.equal(notifications.mock.callCount(), 0);
});

test('reentrant actions and invalid feedback sources cannot issue duplicate or foreign writes', async () => {
  const errors = mock.method(Notification, 'error', () => '');
  let finish!: () => void;
  const start = mock.fn(options().startStream);
  const hook = renderHook(() => useAiDraftWorkflow({ ...options(), startStream: start }));
  let first!: Promise<void>;
  let executions = 0;
  act(() => {
    first = hook.result.current.runAction('regenerate', async () => {
      executions++;
      await new Promise<void>((resolve) => { finish = resolve; });
    }, '反馈失败');
    void hook.result.current.runAction('apply', async () => { executions++; }, '应用失败');
  });
  assert.equal(executions, 1);
  await act(async () => { finish(); await first; });
  await act(() => hook.result.current.runAction('regenerate', async () => {
    await hook.result.current.startGenerate({ instruction: '反馈' }, [{ ...draft, projectId: 'foreign' }]);
  }, '反馈失败'));
  assert.equal(start.mock.callCount(), 0);
  assert.equal(errors.mock.callCount(), 1);
  await act(() => hook.result.current.runAction('regenerate', async () => {
    await hook.result.current.startGenerate({ instruction: '反馈' }, [{ ...draft, projectId: null }]);
  }, '反馈失败'));
  assert.equal(start.mock.callCount(), 0);
  assert.equal(errors.mock.callCount(), 2);
});

test('late saved edits and old completion cannot take ownership of a replacement scope', async () => {
  mock.method(Notification, 'success', () => '');
  let resolveSave!: (response: Response) => void;
  mock.method(globalThis, 'fetch', () => new Promise<Response>((resolve) => { resolveSave = resolve; }));
  const generated = mock.fn(options().onGenerated);
  const changed = mock.fn(async () => {});
  const opts = { ...options(), onGenerated: generated, onDraftsChanged: changed };
  const hook = renderHook((value) => useAiDraftWorkflow(value), { initialProps: opts });
  await act(() => hook.result.current.startGenerate({ instruction: '旧场景' }));
  await waitFor(() => assert.equal(Source.instances.length, 1));
  act(() => Source.instances[0].emit({ status: 'canceled' }));
  let saved!: Promise<GeneratedDraft | undefined>;
  act(() => { saved = hook.result.current.saveDraft(draft, { payload: { goal: '旧编辑' } }); });
  hook.rerender({ ...opts, scopeKey: 'replacement', storageKey: 'replacement-stream' });
  await act(async () => { resolveSave(new Response(JSON.stringify(draft))); assert.equal(await saved, undefined); });
  await act(async () => Source.instances[0].emit({ status: 'succeeded', sequence: 3, drafts: [draft] }));
  assert.equal(changed.mock.callCount(), 0);
  assert.equal(generated.mock.callCount(), 0);
});

test('a replaced editor ignores a late save and rejects stale feedback even within the same scope', async () => {
  let finish!: (response: Response) => void;
  const fetch = mock.method(globalThis, 'fetch', () => new Promise<Response>((resolve) => { finish = resolve; }));
  const opts = { ...options(), editorKey: draft.id };
  const hook = renderHook((value) => useAiDraftWorkflow(value), { initialProps: opts });
  let saved!: Promise<GeneratedDraft | undefined>;
  act(() => { saved = hook.result.current.saveDraft(draft, { payload: { goal: '延迟编辑' } }); });
  hook.rerender({ ...opts, editorKey: 'replacement-draft' });
  await act(async () => { finish(new Response(JSON.stringify(draft))); assert.equal(await saved, undefined); });
  await assert.rejects(hook.result.current.startGenerate({ instruction: '陈旧反馈' }, [draft]), /待审草案已切换/);
  assert.equal(fetch.mock.callCount(), 1);
});

test('completion rejects an old result after the editor changes in the same project, scope and storage', async () => {
  const success = mock.method(Notification, 'success', () => '');
  const generated = mock.fn(options().onGenerated);
  const changed = mock.fn(async () => {});
  const opts = { ...options(), editorKey: 'original', onGenerated: generated, onDraftsChanged: changed };
  const hook = renderHook((value) => useAiDraftWorkflow(value), { initialProps: opts });
  await act(() => hook.result.current.startGenerate({ instruction: '原稿' }));
  hook.rerender({ ...opts, editorKey: 'replacement' });
  await act(async () => Source.instances[0].emit({ status: 'succeeded', drafts: [{ ...draft, id: 'old-result' }] }));
  assert.equal(changed.mock.callCount(), 0);
  assert.equal(generated.mock.callCount(), 0);
  assert.equal(success.mock.callCount(), 0);
});

test('completion awaiting draft refresh rejects an editor replacement before delivering its result', async () => {
  const success = mock.method(Notification, 'success', () => '');
  let release!: () => void;
  const changed = mock.fn(() => new Promise<void>((resolve) => { release = resolve; }));
  const generated = mock.fn(options().onGenerated);
  const opts = { ...options(), editorKey: 'original', onDraftsChanged: changed, onGenerated: generated };
  const hook = renderHook((value) => useAiDraftWorkflow(value), { initialProps: opts });
  await act(() => hook.result.current.startGenerate({ instruction: '原稿' }));
  act(() => Source.instances[0].emit({ status: 'succeeded', drafts: [draft] }));
  assert.equal(changed.mock.callCount(), 1);
  hook.rerender({ ...opts, editorKey: 'replacement' });
  await act(async () => release());
  assert.equal(generated.mock.callCount(), 0);
  assert.equal(success.mock.callCount(), 0);
});

test('a new task started during completion refresh supersedes the old callback before creation returns', async () => {
  const success = mock.method(Notification, 'success', () => '');
  let releaseRefresh!: () => void;
  let resolveStart!: (result: { taskId: string }) => void;
  const generated = mock.fn(options().onGenerated);
  let starts = 0;
  const changed = mock.fn(() => starts === 1
    ? new Promise<void>((resolve) => { releaseRefresh = resolve; }) : Promise.resolve());
  const hook = renderHook(() => useAiDraftWorkflow({
    ...options(), editorKey: 'original', onGenerated: generated, onDraftsChanged: changed,
    startStream: async () => ++starts === 1 ? { taskId: 'old-task' }
      : new Promise<{ taskId: string }>((resolve) => { resolveStart = resolve; }),
  }));
  await act(() => hook.result.current.startGenerate({ instruction: '旧任务' }));
  act(() => Source.instances[0].emit({ status: 'succeeded', drafts: [{ ...draft, id: 'old-result' }] }));
  let starting!: Promise<void>;
  act(() => { starting = hook.result.current.startGenerate({ instruction: '新任务' }); });
  await act(async () => releaseRefresh());
  assert.equal(generated.mock.callCount(), 0);
  assert.equal(success.mock.callCount(), 0);
  assert.equal(hook.result.current.stream.starting, true);
  await act(async () => { resolveStart({ taskId: 'new-task' }); await starting; });
  assert.equal(hook.result.current.generating, true);
  await act(async () => Source.instances[1].emit({ status: 'succeeded', drafts: [{ ...draft, id: 'new-result' }] }));
  assert.deepEqual(generated.mock.calls.map((call) => call.arguments[0].map((item) => item.id)), [['new-result']]);
  assert.equal(success.mock.callCount(), 1);
});

test('returning to the same editor key does not restore ownership of a task from its previous editor session', async () => {
  mock.method(Notification, 'success', () => '');
  const generated = mock.fn(options().onGenerated);
  const opts = { ...options(), editorKey: 'original', onGenerated: generated };
  const hook = renderHook((value) => useAiDraftWorkflow(value), { initialProps: opts });
  await act(() => hook.result.current.startGenerate({ instruction: '旧会话' }));
  hook.rerender({ ...opts, editorKey: 'replacement' });
  hook.rerender(opts);
  await act(async () => Source.instances[0].emit({ status: 'succeeded', drafts: [draft] }));
  assert.equal(generated.mock.callCount(), 0);
});

test('a restored task can complete in the unchanged editor session', async () => {
  mock.method(Notification, 'success', () => '');
  localStorage.setItem('workflow', 'restored-task');
  const generated = mock.fn(options().onGenerated);
  const hook = renderHook(() => useAiDraftWorkflow({ ...options(), editorKey: 'original', onGenerated: generated }));
  await act(async () => Source.instances[0].emit({ status: 'succeeded', drafts: [draft] }));
  assert.deepEqual(generated.mock.calls[0].arguments[0], [draft]);
  assert.equal(hook.result.current.generating, false);
});

test('completion refresh from an old task cannot deliver or dismiss an already accepted new task', async () => {
  mock.method(Notification, 'success', () => '');
  let release!: () => void;
  let starts = 0;
  const generated = mock.fn(options().onGenerated);
  const hook = renderHook(() => useAiDraftWorkflow({
    ...options(), editorKey: 'original', onGenerated: generated,
    startStream: async () => ({ taskId: `task-${++starts}` }),
    onDraftsChanged: () => starts === 1 ? new Promise<void>((resolve) => { release = resolve; }) : Promise.resolve(),
  }));
  await act(() => hook.result.current.startGenerate({ instruction: '旧任务' }));
  act(() => Source.instances[0].emit({ status: 'succeeded', drafts: [{ ...draft, id: 'old-result' }] }));
  await act(() => hook.result.current.startGenerate({ instruction: '新任务' }));
  act(() => Source.instances[1].emit({ text: '新任务片段' }));
  await act(async () => release());
  assert.equal(generated.mock.callCount(), 0);
  assert.equal(hook.result.current.generating, true);
  assert.equal(hook.result.current.stream.progress?.taskId, 'task-2');
  assert.equal(hook.result.current.stream.progress?.text, '新任务片段');
  await act(async () => Source.instances[1].emit({
    status: 'succeeded', sequence: 2, drafts: [{ ...draft, id: 'new-result' }],
  }));
  assert.deepEqual(generated.mock.calls[0].arguments[0].map((item) => item.id), ['new-result']);
});
