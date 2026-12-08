import './setupDom.ts';
import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useGenerationStream } from '../src/features/ai-drafts/useGenerationStream';
import type { GenerationProgress } from '../src/features/ai-drafts/types';

class EventSourceMock {
  static instances: EventSourceMock[] = [];
  onerror?: () => void;
  handler?: (event: { data: string }) => void;
  closed = false;
  constructor(public url: string) { EventSourceMock.instances.push(this); }
  addEventListener(_type: string, handler: (event: { data: string }) => void) { this.handler = handler; }
  close() { this.closed = true; }
  emit(progress: GenerationProgress) { this.handler?.({ data: JSON.stringify(progress) }); }
}
Object.assign(globalThis, { EventSource: EventSourceMock });
afterEach(() => { cleanup(); mock.restoreAll(); localStorage.clear(); EventSourceMock.instances = []; });

const progress = (patch: Partial<GenerationProgress> = {}): GenerationProgress => ({
  taskId: 'task1', sequence: 1, status: 'running', text: '{"title":"半',
  startedAt: '2026-12-04T00:00:00Z', ...patch,
});

test('restores a saved task, displays partial progress and completes once', async () => {
  localStorage.setItem('stream-test', 'task1');
  const completed: GenerationProgress[] = [];
  const hook = renderHook(() => useGenerationStream({ storageKey: 'stream-test', onComplete: (result) => { completed.push(result); } }));
  await waitFor(() => assert.equal(EventSourceMock.instances.length, 1));
  const source = EventSourceMock.instances[0];
  act(() => source.emit(progress()));
  assert.equal(hook.result.current.progress?.text, '{"title":"半');
  assert.equal(hook.result.current.active, true);
  await act(async () => source.emit(progress({ status: 'succeeded', sequence: 2, text: '{"title":"完整"}', drafts: [] })));
  assert.equal(completed.length, 1);
  assert.equal(source.closed, true);
  assert.equal(hook.result.current.active, false);
});

test('disconnect recovers the final result from the same task and cancellation retains preview', async () => {
  localStorage.setItem('stream-test', 'task1');
  mock.method(globalThis, 'fetch', async (url: string) => new Response(JSON.stringify(
    String(url).endsWith('/cancel')
      ? progress({ status: 'canceled', sequence: 3 })
      : progress({ status: 'running', sequence: 2, text: '{"title":"更长的预览' }),
  )));
  const hook = renderHook(() => useGenerationStream({ storageKey: 'stream-test', onComplete: () => {} }));
  await waitFor(() => assert.equal(EventSourceMock.instances.length, 1));
  const source = EventSourceMock.instances[0];
  act(() => source.emit(progress()));
  await act(async () => source.onerror?.());
  assert.equal(hook.result.current.progress?.sequence, 2);
  await act(() => hook.result.current.stop());
  assert.equal(hook.result.current.progress?.status, 'canceled');
  assert.equal(hook.result.current.progress?.text, '{"title":"半');
  assert.equal(hook.result.current.active, false);
});

test('a stream finishing after unmount cannot update a later session', async () => {
  localStorage.setItem('stream-test', 'task1');
  let completed = false;
  const hook = renderHook(() => useGenerationStream({ storageKey: 'stream-test', onComplete: () => { completed = true; } }));
  await waitFor(() => assert.equal(EventSourceMock.instances.length, 1));
  const source = EventSourceMock.instances[0];
  hook.unmount();
  source.emit(progress({ status: 'succeeded', sequence: 2 }));
  assert.equal(completed, false);
  assert.equal(source.closed, true);
});

test('a failed new start restores the previous preview and unlocks generation', async () => {
  localStorage.setItem('stream-test', 'task1');
  const hook = renderHook(() => useGenerationStream({ storageKey: 'stream-test', onComplete: () => {} }));
  await waitFor(() => assert.equal(EventSourceMock.instances.length, 1));
  act(() => EventSourceMock.instances[0].emit(progress({ status: 'canceled' })));
  await act(() => hook.result.current.start(async () => { throw new Error('start rejected'); }));
  assert.equal(hook.result.current.active, false);
  assert.equal(hook.result.current.progress?.text, '{"title":"半');
  assert.match(hook.result.current.error, /start rejected/);
});

test('stop prevents duplicate cancellation requests and unlocks after a failed cancellation', async () => {
  localStorage.setItem('stream-test', 'task1');
  let reject!: (error: Error) => void;
  const request = new Promise<Response>((_, failure) => { reject = failure; });
  const fetch = mock.method(globalThis, 'fetch', () => request);
  const hook = renderHook(() => useGenerationStream({ storageKey: 'stream-test', onComplete: () => {} }));
  await waitFor(() => assert.equal(EventSourceMock.instances.length, 1));
  act(() => EventSourceMock.instances[0].emit(progress()));
  let first!: Promise<void>;
  act(() => { first = hook.result.current.stop(); void hook.result.current.stop(); });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(hook.result.current.stopping, true);
  await act(async () => { reject(new Error('暂时断线')); await first; });
  assert.equal(hook.result.current.stopping, false);
  assert.equal(hook.result.current.active, true);
  assert.match(hook.result.current.error, /暂时断线/);
});

test('a completed stream refreshes adopted drafts when completion arrives through cancellation', async () => {
  localStorage.setItem('stream-test', 'task1');
  const completed: GenerationProgress[] = [];
  mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(
    progress({ status: 'succeeded', sequence: 3, drafts: [] }),
  )));
  const hook = renderHook(() => useGenerationStream({
    storageKey: 'stream-test', onComplete: (result) => { completed.push(result); },
  }));
  await waitFor(() => assert.equal(EventSourceMock.instances.length, 1));
  act(() => EventSourceMock.instances[0].emit(progress()));
  await act(() => hook.result.current.stop());
  assert.equal(completed.length, 1);
  act(() => EventSourceMock.instances[0].emit(progress({ status: 'succeeded', sequence: 3 })));
  assert.equal(completed.length, 1);
});

test('project stream accepts a pushed full-text terminal snapshot with drafts and closes without polling', async () => {
  localStorage.setItem('stream-test', 'task1');
  const completed: GenerationProgress[] = [];
  const fetch = mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected polling'); });
  const hook = renderHook(() => useGenerationStream({
    projectId: 'project-1', storageKey: 'stream-test', onComplete: (result) => { completed.push(result); },
  }));
  await waitFor(() => assert.equal(EventSourceMock.instances.length, 1));
  const source = EventSourceMock.instances[0];
  assert.match(source.url, /projects\/project-1\/generation-tasks\/task1\/events/);
  for (let sequence = 1; sequence <= 50; sequence++) {
    act(() => source.emit(progress({ sequence, text: '全文'.repeat(sequence) })));
  }
  const terminal = progress({ sequence: 52, status: 'succeeded', text: '全文'.repeat(50), drafts: [] });
  await act(async () => source.emit(terminal));
  assert.deepEqual(completed, [terminal]);
  assert.equal(source.closed, true);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(hook.result.current.progress?.text, terminal.text);
});

test('reconnected task receives a terminal first frame and completes exactly once', async () => {
  localStorage.setItem('stream-test', 'task1');
  const completed: GenerationProgress[] = [];
  const hook = renderHook(() => useGenerationStream({ storageKey: 'stream-test', onComplete: (state) => { completed.push(state); } }));
  await waitFor(() => assert.equal(EventSourceMock.instances.length, 1));
  const source = EventSourceMock.instances[0];
  const terminal = progress({ sequence: 55, status: 'succeeded', text: '已保存全文', drafts: [] });
  await act(async () => source.emit(terminal));
  await act(async () => source.emit(terminal));
  assert.deepEqual(completed, [terminal]);
  assert.equal(source.closed, true);
  assert.equal(hook.result.current.active, false);
});
