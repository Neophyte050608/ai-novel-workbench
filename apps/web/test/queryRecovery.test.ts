import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createPlanningQueryScope } from '../src/features/planning/planningQueryScope';
import { createEntityQuery } from '../src/features/entities/entityQuery';
import { loadAllRelationships } from '../src/features/entities/relationshipQuery';
import type { Relationship } from '../src/features/entities/types';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

test('rapid volume/archive scope changes invalidate requests, including return to the original scope', () => {
  const scope = createPlanningQueryScope();
  scope.update('novel:volume-a:false', 'plan-a');
  const first = scope.start('plans');
  scope.update('novel:volume-b:true', 'plan-b');
  assert.equal(first.current(), false);
  scope.update('novel:volume-a:false', 'plan-a');
  assert.equal(first.current(), false);
  const second = scope.start('plans');
  const third = scope.start('plans');
  assert.equal(second.current(), false);
  assert.equal(third.current(), true);
});

test('late save and preferred query selection cannot reclaim newer plan or volume choice', () => {
  const scope = createPlanningQueryScope();
  scope.update('novel:volume-a:false', 'plan-a');
  const save = scope.capture();
  const request = scope.start('plans');
  scope.update('novel:volume-a:false', 'plan-b');
  assert.equal(request.current(), true, 'same-scope data can still sync');
  assert.equal(scope.matches(request, true), false, 'but preferred ID cannot take selection');
  assert.equal(scope.matches(save, true), false);
  scope.update('novel:volume-b:false', 'plan-b');
  assert.equal(scope.matches(save), false);
});

test('query failure retains existing data and a retry replaces data only when successful', async () => {
  const query = createEntityQuery();
  let data = ['existing'];
  let error: string | undefined;
  let loading = false;
  const callbacks = { data: (next: string[]) => { data = next; }, error: (next: string | undefined) => { error = next; }, loading: (next: boolean) => { loading = next; } };
  await query.run(async () => { throw new Error('offline'); }, callbacks);
  assert.deepEqual(data, ['existing']);
  assert.equal(error, 'offline');
  assert.equal(loading, false);
  await query.run(async () => ['retried'], callbacks);
  assert.deepEqual(data, ['retried']);
  assert.equal(error, undefined);
});

test('out of order query and disposal cannot publish stale data/error/loading', async () => {
  const query = createEntityQuery();
  const first = deferred<string[]>();
  let data: string[] = [];
  const callbacks = { data: (next: string[]) => { data = next; }, error: () => {}, loading: () => {} };
  const pending = query.run(() => first.promise, callbacks);
  await query.run(async () => ['latest'], callbacks);
  first.resolve(['stale']);
  await pending;
  assert.deepEqual(data, ['latest']);
  const disposed = deferred<string[]>();
  const pendingDisposed = query.run(() => disposed.promise, callbacks);
  query.invalidate();
  disposed.resolve(['disposed']);
  await pendingDisposed;
  assert.deepEqual(data, ['latest']);
});

const relationship = (id: string): Relationship => ({ id, projectId: 'novel' } as Relationship);
test('relationship pagination loads all pages with scoped query rather than truncating at 100', async () => {
  const calls: unknown[] = [];
  const result = await loadAllRelationships('novel', { entityType: 'character', entityId: 'a' }, undefined, async (_id, query) => {
    calls.push(query);
    const items = query.page === 1 ? Array.from({ length: 100 }, (_, i) => relationship(String(i))) : [relationship('100')];
    return { items, total: 101, page: query.page!, pageSize: 100 };
  });
  assert.equal(result?.length, 101);
  assert.deepEqual(calls, [1, 2].map((page) => ({ entityType: 'character', entityId: 'a', page, pageSize: 100 })));
});

test('relationship pagination rejects incomplete, duplicated and unstable snapshots', async () => {
  for (const failure of ['empty', 'duplicate', 'total']) {
    await assert.rejects(loadAllRelationships('novel', {}, undefined, async (_id, query) => ({
      items: query.page === 1 ? [relationship('a')] : failure === 'empty' ? [] : [relationship(failure === 'duplicate' ? 'a' : 'b')],
      total: failure === 'total' && query.page === 2 ? 3 : 2,
      page: query.page!, pageSize: 100,
    })), /重试/);
  }
});

test('relationship pagination stops cancelled scope before loading the next page', async () => {
  let cancelled = false;
  let calls = 0;
  const result = await loadAllRelationships('novel', {}, () => cancelled, async (_id, query) => {
    calls += 1;
    cancelled = true;
    return { items: [relationship('a')], total: 2, page: query.page!, pageSize: 100 };
  });
  assert.equal(result, null);
  assert.equal(calls, 1);
});

test('keeps SceneWorkspace free of direct request orchestration', () => {
  const source = readFileSync('/Users/bytedance/bits/My/ai-novel-workbench/apps/web/src/features/scenes/SceneWorkspace.tsx', 'utf8');
  assert.ok(source.split('\n').length <= 720, `SceneWorkspace should be reduced after extracting request orchestration, got ${source.split('\n').length}`);
  assert.doesNotMatch(source, /Promise\.all|requestVersion|scopeEpoch/);
  assert.match(source, /useSceneWorkspace/);
});

test('keeps PlanningWorkspace delegated to a domain hook', () => {
  const source = readFileSync('/Users/bytedance/bits/My/ai-novel-workbench/apps/web/src/features/planning/PlanningWorkspace.tsx', 'utf8');
  assert.match(source, /usePlanningWorkspace/);
});

test('scopes query keys by project and resource kind', async () => {
  const { queryKeys } = await import('../src/shared/query/keys');
  assert.notDeepEqual(queryKeys.chapters('project-a'), queryKeys.chapters('project-b'));
  assert.notDeepEqual(queryKeys.entities('project-a', 'characters'), queryKeys.entities('project-a', 'locations'));
  assert.deepEqual(queryKeys.relationships('project-a'), ['projects', 'project-a', 'relationships']);
});
