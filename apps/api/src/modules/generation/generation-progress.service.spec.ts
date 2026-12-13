import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { HttpException, NotFoundException } from '@nestjs/common';
import { lastValueFrom, toArray } from 'rxjs';
import { PrismaClient } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { GenerationProgressService, type GenerationProgress } from './generation-progress.service';
import { GenerationProgressBus } from './generation-progress-bus';
import { GenerationProgressController } from './generation.controller';
import { TracedGenerationExecutionService } from './traced-generation-execution.service';

function fixture() {
  const tasks: any[] = [];
  const events = new Map<string, any>();
  const attempts: any[] = [];
  const draftRows: any[] = [];
  const counts = { transactions: 0, progressReads: 0, progressWrites: 0, taskReads: 0, projectReads: 0 };
  let rejectCommit: string | undefined;
  let beforeCommit: (() => void) | undefined;
  let activeProject = true;
  const prisma: any = {
    $queryRaw: async () => [],
    $transaction: async (work: (tx: any) => unknown) => {
      counts.transactions++;
      const before = structuredClone({ tasks, events, attempts, draftRows });
      try {
        const result = await work(prisma);
        beforeCommit?.();
        if (rejectCommit) {
          const message = rejectCommit;
          rejectCommit = undefined;
          throw new Error(message);
        }
        return result;
      } catch (error) {
        tasks.splice(0, tasks.length, ...before.tasks);
        attempts.splice(0, attempts.length, ...before.attempts);
        draftRows.splice(0, draftRows.length, ...before.draftRows);
        events.clear();
        for (const [key, value] of before.events) events.set(key, value);
        throw error;
      }
    },
    project: { findFirst: async () => { counts.projectReads++; return activeProject ? { id: 'project' } : null; } },
    generationTask: {
      findFirst: async ({ where }: any) => {
        counts.taskReads++;
        return tasks.find((task) =>
          task.projectId === where.projectId && (!where.id || task.id === where.id) &&
          (!where.requestKey || task.requestKey === where.requestKey) &&
          (!where.type || (typeof where.type === 'string' ? task.type === where.type : where.type.in.includes(task.type))));
      },
      findUniqueOrThrow: async ({ where }: any) => tasks.find((task) => task.id === where.id),
      create: async ({ data }: any) => {
        const task = { id: `task-${tasks.length}`, createdAt: new Date(), status: 'pending', ...data };
        tasks.push(task);
        return task;
      },
      update: async ({ where, data }: any) => Object.assign(tasks.find((task) => task.id === where.id), data),
      findMany: async () => tasks.filter((task) => ['pending', 'running'].includes(task.status)),
    },
    generationEvent: {
      findUnique: async ({ where }: any) => { counts.progressReads++; return events.get(where.id); },
      upsert: async ({ where, create, update }: any) => {
        counts.progressWrites++;
        const event = events.get(where.id);
        if (event) Object.assign(event, update);
        else events.set(where.id, create);
      },
    },
    generationTaskAttempt: {
      create: async ({ data }: any) => {
        const attempt = { id: `attempt-${attempts.length}`, ...data };
        attempts.push(attempt);
        return attempt;
      },
      update: async ({ where, data }: any) => Object.assign(attempts.find((attempt) => attempt.id === where.id), data),
      updateMany: async ({ where, data }: any) => {
        for (const attempt of attempts) {
          if (attempt.taskId === where.taskId && attempt.status === where.status) Object.assign(attempt, data);
        }
      },
    },
    generatedDraft: { findMany: async ({ where }: any) => draftRows
      .filter((draft) => draft.projectId === where.projectId && draft.sourceTaskId === where.sourceTaskId && (!('deletedAt' in where) || draft.deletedAt === null))
      .sort((a, b) => a.outputIndex - b.outputIndex) },
  };
  const bus = new GenerationProgressBus<GenerationProgress>();
  return {
    service: new GenerationProgressService(prisma, undefined, undefined, bus), bus, prisma, tasks, attempts, events, draftRows, counts,
    rejectNextCommit: (message = 'rollback') => { rejectCommit = message; },
    beforeCommit: (callback: () => void) => { beforeCommit = callback; },
    disableProject: () => { activeProject = false; },
  };
}

test('starting with the same key returns one task and mismatched inputs are rejected', async () => {
  const { service, tasks } = fixture();
  const first = await service.create(null, 'generateProjectProfile', { userInput: '书店' }, 'request');
  const repeated = await service.create(null, 'generateProjectProfile', { userInput: '书店' }, 'request');
  assert.equal(first.taskId, repeated.taskId);
  assert.equal(repeated.created, false);
  assert.equal(tasks.length, 1);
  await assert.rejects(() => service.create(null, 'generateProjectProfile', { userInput: '另一本' }, 'request'), /different generation input/);
});

test('cancel retains text, aborts the request and makes later progress updates inert', async () => {
  const { service, tasks, attempts } = fixture();
  const { taskId } = await service.create(null, 'generateProjectProfile', {});
  const controller = service.register(taskId);
  attempts.push({ taskId, status: 'running' });
  await service.update(taskId, { status: 'running', text: '{"title":"半' });
  const canceled = await service.cancel(null, taskId);
  assert.equal(canceled.status, 'canceled');
  assert.equal(canceled.text, '{"title":"半');
  assert.equal(controller.signal.aborted, true);
  assert.equal(tasks[0].status, 'canceled');
  assert.equal(attempts[0].status, 'canceled');
  await service.update(taskId, { text: 'late text', status: 'saving' });
  assert.deepEqual(await service.read(taskId), canceled);
});

test('a restart marks unfinished streams failed and preserves their preview', async () => {
  const { service, tasks, attempts } = fixture();
  const { taskId } = await service.create(null, 'generateProjectProfile', {});
  tasks[0].status = 'running';
  attempts.push({ taskId, status: 'running' });
  await service.update(taskId, { status: 'running', text: 'partial text' });
  await service.onModuleInit();
  const progress = await service.read(taskId);
  assert.equal(progress.status, 'failed');
  assert.equal(progress.text, 'partial text');
  assert.match(progress.error!, /重启/);
  assert.equal(attempts[0].rawOutputText, 'partial text');
});

test('a completed stream remains successful after a later cancellation request', async () => {
  const { service } = fixture();
  const { taskId } = await service.create(null, 'generateProjectProfile', {});
  const result = await service.update(taskId, { status: 'succeeded', text: 'complete' });
  await service.cancel(null, taskId);
  assert.deepEqual(await service.read(taskId), result);
});

function observe(stream: Awaited<ReturnType<GenerationProgressService['stream']>>) {
  const states: GenerationProgress[] = [];
  let completed = false;
  const subscription = stream.subscribe({ next: (state) => states.push(state), complete: () => { completed = true; } });
  return { states, subscription, isCompleted: () => completed };
}

test('progress persistence serializes internal Date drafts without changing memory or nested JSON', async () => {
  const f = fixture();
  const { taskId } = await f.service.create(null, 'generateProjectProfile', {});
  const timestamp = new Date('2026-12-09T01:02:03.456Z');
  const draft = {
    id: 'global', projectId: null, targetType: 'project_profile', draftType: 'create',
    payload: { nested: [null, false, '2026-12-09'], createdAt: 'literal' },
    status: 'pending', sourceAttemptId: 'attempt', outputIndex: null,
    createdAt: timestamp, updatedAt: timestamp, appliedAt: timestamp, deletedAt: null,
  };
  const internal = await f.service.write(f.prisma, {
    ...await f.service.read(taskId), status: 'succeeded', drafts: [draft],
  });
  assert.equal(internal.drafts?.[0], draft);
  assert.equal(draft.createdAt, timestamp);
  const json = f.events.get(`stream:${taskId}`).payload;
  assert.deepEqual(json, JSON.parse(JSON.stringify(internal)));
  assert.equal(json.drafts[0].createdAt, timestamp.toISOString());
  assert.equal(json.drafts[0].appliedAt, timestamp.toISOString());
  assert.equal(json.drafts[0].projectId, null);
  assert.equal(json.drafts[0].outputIndex, null);
  assert.deepEqual(json.drafts[0].payload, draft.payload);
  assert.deepEqual(await f.service.read(taskId), json);
  f.bus.onModuleDestroy();
});

test('unknown stored progress is checked before it is used as a shared snapshot', async () => {
  const f = fixture();
  const { taskId } = await f.service.create(null, 'generateProjectProfile', {});
  const event = f.events.get(`stream:${taskId}`);
  const valid = event.payload;
  for (const value of [
    null, [], { ...valid, taskId: 1 }, { ...valid, sequence: '1' },
    { ...valid, status: 'invalid' }, { ...valid, text: null },
    { ...valid, startedAt: new Date() }, { ...valid, error: 1 },
    { ...valid, drafts: {} }, { ...valid, input: [] },
  ]) {
    event.payload = value;
    await assert.rejects(f.service.read(taskId), /Invalid stored generation progress/);
  }
  event.payload = { ...valid, drafts: [{ legacy: true }], input: { nested: [null, true] } };
  assert.deepEqual(await f.service.read(taskId), event.payload);
  f.bus.onModuleDestroy();
});

test('undefined array entries reject before progress writes and never publish a terminal', async () => {
  const f = fixture();
  const { taskId } = await f.service.create(null, 'generateProjectProfile', {});
  const observed = observe(await f.service.stream(null, taskId));
  const before = structuredClone(f.events.get(`stream:${taskId}`).payload);
  const writes = f.counts.progressWrites;
  for (const input of [
    { nested: [undefined] },
    { nested: [{ deeper: [undefined] }] },
    { nested: [[undefined]] },
  ]) {
    await assert.rejects(f.service.update(taskId, { status: 'succeeded', input }), /undefined.*within array/);
    assert.deepEqual(f.events.get(`stream:${taskId}`).payload, before);
    assert.equal(f.counts.progressWrites, writes);
    assert.equal(observed.isCompleted(), false);
    assert.equal(observed.states.length, 1);
  }
  const timestamp = new Date('2026-12-09T01:02:03.456Z');
  await f.service.update(taskId, { input: { omit: undefined, nested: [NaN, { omit: undefined, timestamp }] } });
  assert.deepEqual(f.events.get(`stream:${taskId}`).payload.input, {
    nested: [null, { timestamp: timestamp.toISOString() }],
  });
  f.bus.onModuleDestroy();
});

test('50 full-text deltas make zero transactions or reads and success includes active ordered drafts', async (t) => {
  const { service, bus, counts, draftRows } = fixture();
  const { taskId } = await service.create(null, 'generateProjectProfile', {});
  await service.update(taskId, { status: 'running' });
  const observed = observe(await service.stream(null, taskId));
  const before = { ...counts };
  const latencies: number[] = [];
  for (let n = 1; n <= 50; n++) {
    const start = performance.now();
    service.emitDelta(taskId, '文'.repeat(n));
    latencies.push(performance.now() - start);
  }
  assert.equal(counts.transactions - before.transactions, 0);
  assert.equal(counts.progressWrites - before.progressWrites, 0);
  assert.deepEqual(counts, before);
  assert.equal(observed.states.length, 51);
  assert.equal(observed.states.at(-1)!.text, '文'.repeat(50));
  await service.update(taskId, { status: 'saving' });
  service.emitDelta(taskId, 'ignored while saving');
  draftRows.push(
    { id: 'second', projectId: null, sourceTaskId: taskId, deletedAt: null, outputIndex: 1 },
    { id: 'deleted', projectId: null, sourceTaskId: taskId, deletedAt: new Date(), outputIndex: 0 },
    { id: 'first', projectId: null, sourceTaskId: taskId, deletedAt: null, outputIndex: 0 },
  );
  const start = performance.now();
  await service.update(taskId, { status: 'succeeded' });
  const completeMs = performance.now() - start;
  assert.ok(completeMs < 50);
  assert.equal(observed.isCompleted(), true);
  const terminal = observed.states.at(-1)!;
  assert.equal(terminal.text, '文'.repeat(50));
  assert.deepEqual(terminal.drafts, [draftRows[2], draftRows[0]]);
  for (let n = 1; n < observed.states.length; n++) assert.ok(observed.states[n].sequence > observed.states[n - 1].sequence);
  service.emitDelta(taskId, 'ignored after success');
  assert.equal(bus.get(taskId), terminal);
  assert.equal(counts.transactions, 4);
  assert.equal(counts.progressWrites, 4);
  t.diagnostic(JSON.stringify({ deltas: 50, deltaTransactions: 0, deltaQueries: 0, maxPushMs: Math.max(...latencies), completeMs }));
  bus.onModuleDestroy();
});

test('cancel publishes and completes within 50ms, persisting memory text and sequence into attempt', async (t) => {
  const { service, bus, attempts, events } = fixture();
  const { taskId } = await service.create('project', 'generateScene', {});
  const controller = service.register(taskId);
  attempts.push({ taskId, status: 'running' });
  const observed = observe(await service.stream('project', taskId));
  for (let n = 1; n <= 50; n++) service.emitDelta(taskId, '未保存'.repeat(n));
  const last = observed.states.at(-1)!;
  const start = performance.now();
  const canceled = await service.cancel('project', taskId);
  const cancelMs = performance.now() - start;
  assert.ok(cancelMs < 50);
  assert.equal(observed.isCompleted(), true);
  assert.equal(canceled.text, last.text);
  assert.equal(canceled.sequence, last.sequence + 1);
  assert.equal(attempts[0].rawOutputText, last.text);
  assert.deepEqual(events.get(`stream:${taskId}`).payload, canceled);
  assert.equal(controller.signal.aborted, true);
  service.emitDelta(taskId, 'late delta');
  assert.equal(bus.get(taskId)!.text, last.text);
  t.diagnostic(JSON.stringify({ cancelMs, complete: observed.isCompleted(), sequence: canceled.sequence }));
  bus.onModuleDestroy();
});

test('cancellation stops delta reception during task persistence and preserves the accepted text', async () => {
  const { service, bus, prisma, attempts } = fixture();
  const { taskId } = await service.create(null, 'generateProjectProfile', {});
  attempts.push({ taskId, status: 'running' });
  service.emitDelta(taskId, '旧文本');
  const update = prisma.generationTask.update;
  prisma.generationTask.update = async (args: unknown) => {
    service.emitDelta(taskId, '提交时的最新全文');
    return update(args);
  };
  const terminal = await service.cancel(null, taskId);
  assert.equal(terminal.text, '旧文本');
  assert.equal(attempts[0].rawOutputText, terminal.text);
  bus.onModuleDestroy();
});

test('first-frame scope checks reject missing, wrong-project, global mismatch and deleted projects even with memory state', async () => {
  const { service, bus, disableProject } = fixture();
  const global = await service.create(null, 'generateProjectProfile', {});
  const scoped = await service.create('project', 'generateScene', {});
  await assert.rejects(service.stream(null, 'missing'), NotFoundException);
  await assert.rejects(service.stream('other', scoped.taskId), NotFoundException);
  await assert.rejects(service.stream(null, scoped.taskId), NotFoundException);
  await assert.rejects(service.stream('project', global.taskId), NotFoundException);
  disableProject();
  await assert.rejects(service.stream('project', scoped.taskId), /Project unavailable/);
  bus.onModuleDestroy();
});

test('global and project controllers flatten async streams into the unchanged SSE envelope', async () => {
  const { service, bus } = fixture();
  const controller = new GenerationProgressController(service);
  for (const projectId of [null, 'project']) {
    const { taskId } = await service.create(projectId, projectId ? 'generateScene' : 'generateProjectProfile', {});
    await service.update(taskId, { status: 'succeeded', text: '完成' });
    const messages = await lastValueFrom((projectId ? controller.projectEvents(projectId, taskId) : controller.globalEvents(taskId)).pipe(toArray()));
    assert.equal(messages.length, 1);
    const state = await service.get(projectId, taskId);
    assert.deepEqual(messages[0], { type: 'progress', id: String(state.sequence), data: state });
  }
  await assert.rejects(lastValueFrom(controller.globalEvents('missing')), NotFoundException);
  bus.onModuleDestroy();
});

test('disconnect, reconnect and terminal TTL expiry retain DB terminal and stop subscriptions', async (t) => {
  const { service, bus, counts } = fixture();
  const { taskId } = await service.create(null, 'generateProjectProfile', {});
  const disconnected = observe(await service.stream(null, taskId));
  disconnected.subscription.unsubscribe();
  service.emitDelta(taskId, '重连全文');
  const reconnect = observe(await service.stream(null, taskId));
  assert.equal(reconnect.states[0].text, '重连全文');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await service.update(taskId, { status: 'succeeded' });
  assert.equal(disconnected.states.length, 1);
  assert.equal(reconnect.isCompleted(), true);
  t.mock.timers.tick(60_000);
  assert.equal(bus.get(taskId), undefined);
  const before = counts.progressReads;
  const terminal = observe(await service.stream(null, taskId));
  assert.equal(counts.progressReads, before + 1);
  assert.equal(terminal.states[0].status, 'succeeded');
  assert.equal(terminal.states[0].text, '重连全文');
  assert.deepEqual(terminal.states[0].drafts, []);
  assert.equal(terminal.isCompleted(), true);
  assert.equal(bus.get(taskId), undefined);
  bus.onModuleDestroy();
});

test('rolled back creation, updates and cancellation never publish or complete a false terminal', async () => {
  const { service, bus, rejectNextCommit, events } = fixture();
  rejectNextCommit();
  await assert.rejects(service.create(null, 'generateProjectProfile', {}), /rollback/);
  assert.equal(bus.get('task-0'), undefined);
  const { taskId } = await service.create(null, 'generateProjectProfile', {});
  const controller = service.register(taskId);
  service.emitDelta(taskId, '保留全文');
  const observed = observe(await service.stream(null, taskId));
  for (const status of ['running', 'succeeded', 'failed'] as const) {
    rejectNextCommit();
    await assert.rejects(service.update(taskId, { status }), /rollback/);
    assert.equal(observed.states.length, 1);
    assert.equal(observed.isCompleted(), false);
  }
  rejectNextCommit();
  await assert.rejects(service.cancel(null, taskId), /rollback/);
  assert.equal(controller.signal.aborted, false);
  assert.equal(observed.states.length, 1);
  assert.equal(events.get(`stream:${taskId}`).payload.status, 'pending');
  bus.onModuleDestroy();
  assert.equal(observed.isCompleted(), true);
});

test('module destruction completes active channels and clears terminal TTL timers', async (t) => {
  const { service, bus } = fixture();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { taskId } = await service.create(null, 'generateProjectProfile', {});
  const observed = observe(await service.stream(null, taskId));
  bus.onModuleDestroy();
  assert.equal(observed.isCompleted(), true);
  assert.equal(bus.get(taskId), undefined);
  const other = await service.create(null, 'generateProjectProfile', {});
  await service.update(other.taskId, { status: 'failed' });
  bus.onModuleDestroy();
  t.mock.timers.tick(60_000);
  assert.equal(bus.get(other.taskId), undefined);
});

test('terminal reconnect refreshes active drafts changed after original completion', async () => {
  const { service, bus, draftRows } = fixture();
  const { taskId } = await service.create(null, 'generateProjectProfile', {});
  draftRows.push({ id: 'draft', projectId: null, sourceTaskId: taskId, deletedAt: null, outputIndex: 0 });
  await service.update(taskId, { status: 'succeeded' });
  draftRows[0].deletedAt = new Date();
  const reconnected = observe(await service.stream(null, taskId));
  assert.deepEqual(reconnected.states[0].drafts, []);
  assert.equal(reconnected.isCompleted(), true);
  bus.onModuleDestroy();
});

test('subscription listens before first-frame observers synchronously publish a delta', async () => {
  const { service, bus } = fixture();
  const { taskId } = await service.create(null, 'generateProjectProfile', {});
  const states: GenerationProgress[] = [];
  (await service.stream(null, taskId)).subscribe((state) => {
    states.push(state);
    if (states.length === 1) service.emitDelta(taskId, 'first-frame delta');
  });
  assert.equal(states.length, 2);
  assert.equal(states[1].text, 'first-frame delta');
  bus.onModuleDestroy();
});

test('a fresh process recovers the last persisted phase and fails unfinished streams', async () => {
  const { service, bus, prisma, tasks, attempts } = fixture();
  const { taskId } = await service.create(null, 'generateProjectProfile', {});
  await service.update(taskId, { status: 'saving', text: '持久化全文' });
  tasks[0].status = 'running';
  attempts.push({ taskId, status: 'running' });
  bus.onModuleDestroy();
  const restartedBus = new GenerationProgressBus<GenerationProgress>();
  const restarted = new GenerationProgressService(prisma, undefined, undefined, restartedBus);
  await restarted.onModuleInit();
  const state = await restarted.get(null, taskId);
  assert.equal(state.status, 'failed');
  assert.equal(state.text, '持久化全文');
  assert.equal(attempts[0].rawOutputText, state.text);
  assert.match(state.error!, /重启/);
  restartedBus.onModuleDestroy();
});

test('10-second live push window has zero polling queries, zero delta writes and exactly four phase writes', { timeout: 15_000 }, async (t) => {
  const { service, bus, counts } = fixture();
  const { taskId } = await service.create(null, 'generateProjectProfile', {});
  await service.update(taskId, { status: 'running' });
  const observed = observe(await service.stream(null, taskId));
  const before = { ...counts };
  const start = performance.now();
  for (let n = 1; n <= 50; n++) {
    service.emitDelta(taskId, '流'.repeat(n));
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const elapsedMs = performance.now() - start;
  const pollingQueries = counts.progressReads - before.progressReads + counts.taskReads - before.taskReads + counts.projectReads - before.projectReads;
  const deltaWrites = counts.progressWrites - before.progressWrites;
  assert.equal(pollingQueries, 0);
  assert.equal(deltaWrites, 0);
  assert.equal(counts.transactions, before.transactions);
  await service.update(taskId, { status: 'saving' });
  await service.update(taskId, { status: 'succeeded' });
  assert.equal(counts.progressWrites, 4);
  assert.equal(counts.transactions, 4);
  assert.equal(observed.isCompleted(), true);
  t.diagnostic(JSON.stringify({ elapsedMs, deltas: 50, pollingQueries, deltaWrites, phaseWrites: counts.progressWrites, transactions: counts.transactions }));
  bus.onModuleDestroy();
});

function executionFixture(t: TestContext, options: { failure?: boolean; rejectSuccess?: boolean; rejectStart?: boolean; truncated?: boolean } = {}) {
  const f = fixture();
  t.after(() => f.bus.onModuleDestroy());
  const context = { saveNewProjectSnapshot: async () => ({ id: 'snapshot' }) };
  const drafts = {
    publishGenerationOutputs: async () => {
      const draft = { id: 'draft', projectId: null, sourceTaskId: 'task-0', deletedAt: null, outputIndex: 0 };
      f.draftRows.push(draft);
      if (options.rejectSuccess) f.rejectNextCommit('success rollback');
      return [draft];
    },
  };
  const providers = {
    prepareTextGeneration: async () => ({
      providerId: 'provider', config: { model: 'mock' },
      stream: async function* () {
        yield { type: 'delta', text: '全' };
        yield { type: 'delta', text: '文' };
        if (options.failure) yield { type: 'error', error: { code: 'TIMEOUT', message: 'timeout' } };
        else yield { type: 'done', finishReason: options.truncated ? 'length' : 'stop' };
      },
    }),
  };
  const prompts = {
    getProfileVersion: async () => {
      if (options.rejectStart) f.rejectNextCommit('start rollback');
      return { id: 'prompt' };
    },
    withClient: () => ({ recordRender: async () => undefined }),
  };
  const execution = new TracedGenerationExecutionService(
    f.prisma, context as never, drafts as never, providers as never, prompts as never, undefined, f.service,
  );
  const input: Parameters<TracedGenerationExecutionService['execute']>[0] = {
    context: null, payload: {}, taskType: 'generateProjectProfile', intent: 'create',
    messages: [{ role: 'system', content: 'system' }, { role: 'user', content: 'user' }],
    temperature: 0.5, maxTokens: 100, parse: (text) => ({ payload: { title: text }, textPreview: text }),
  };
  return { ...f, execution, input };
}

test('real traced execution emits delta without DB writes and publishes terminal only after committed drafts and attempt', async (t) => {
  const f = executionFixture(t);
  const { taskId } = await f.service.create(null, 'generateProjectProfile', {});
  const observed = observe(await f.service.stream(null, taskId));
  const terminalChecks: string[] = [];
  const check = f.bus.subscribe(taskId, observed.states[0]).subscribe((state) => {
    if (state.status === 'succeeded') {
      terminalChecks.push(f.tasks[0].status, f.attempts[0].status);
      assert.equal(f.events.get(`stream:${taskId}`).payload.status, 'succeeded');
      assert.deepEqual(state.drafts, f.draftRows);
    }
  });
  const result = await f.execution.execute(f.input, taskId);
  assert.ok(!Array.isArray(result));
  assert.equal(result.id, 'draft');
  assert.deepEqual(terminalChecks, ['succeeded', 'succeeded']);
  assert.deepEqual(observed.states.map((state) => state.status), ['pending', 'running', 'running', 'running', 'saving', 'succeeded']);
  assert.equal(f.counts.transactions, 4);
  assert.equal(f.attempts[0].rawOutputText, '全文');
  assert.equal(observed.isCompleted(), true);
  check.unsubscribe();
});

test('provider failure retains latest delta text in persisted failure and attempt', async (t) => {
  const f = executionFixture(t, { failure: true });
  const { taskId } = await f.service.create(null, 'generateProjectProfile', {});
  const observed = observe(await f.service.stream(null, taskId));
  await assert.rejects(f.execution.execute(f.input, taskId), /超时/);
  assert.equal(observed.states.at(-1)!.status, 'failed');
  assert.equal(observed.states.at(-1)!.text, '全文');
  assert.equal(f.events.get(`stream:${taskId}`).payload.text, '全文');
  assert.equal(f.attempts[0].rawOutputText, '全文');
  assert.equal(f.attempts[0].status, 'failed');
  assert.equal(observed.isCompleted(), true);
});

test('OUTPUT_TRUNCATED keeps full preview and attempt while publishing no incomplete drafts', async (t) => {
  const f = executionFixture(t, { truncated: true });
  const { taskId } = await f.service.create(null, 'generateProjectProfile', {});
  const observed = observe(await f.service.stream(null, taskId));
  await assert.rejects(f.execution.execute(f.input, taskId), (error: unknown) =>
    error instanceof HttpException && (error.getResponse() as { error: string }).error === 'OUTPUT_TRUNCATED');
  assert.equal(f.draftRows.length, 0);
  assert.equal(f.attempts[0].rawOutputText, '全文');
  assert.equal(f.attempts[0].error.reason, 'OUTPUT_TRUNCATED');
  assert.equal(observed.states.at(-1)!.status, 'failed');
  assert.equal(observed.states.at(-1)!.text, '全文');
  assert.equal(observed.isCompleted(), true);
});

test('traced transaction rollbacks never broadcast uncommitted running or success', async (t) => {
  for (const options of [{ rejectStart: true }, { rejectSuccess: true }]) {
    const f = executionFixture(t, options);
    const { taskId } = await f.service.create(null, 'generateProjectProfile', {});
    const observed = observe(await f.service.stream(null, taskId));
    await assert.rejects(f.execution.execute(f.input, taskId));
    assert.equal(observed.states.some((state) => state.status === 'succeeded'), false);
    if (options.rejectStart) assert.equal(observed.states.some((state) => state.status === 'running'), false);
    assert.equal(observed.states.at(-1)!.status, 'failed');
    assert.equal(f.draftRows.length, 0);
    assert.equal(f.tasks[0].status, 'failed');
    assert.equal(observed.isCompleted(), true);
  }
});

test('cancel stops two post-write pre-commit deltas and persists the exact published terminal', async () => {
  const f = fixture();
  const { taskId } = await f.service.create(null, 'generateProjectProfile', {});
  f.attempts.push({ taskId, status: 'running' });
  const observed = observe(await f.service.stream(null, taskId));
  f.service.emitDelta(taskId, 'old');
  f.beforeCommit(() => {
    f.service.emitDelta(taskId, 'old+late1');
    f.service.emitDelta(taskId, 'old+late1+late2');
    assert.equal(observed.isCompleted(), false);
  });
  const terminal = await f.service.cancel(null, taskId);
  assert.equal(observed.states.length, 3);
  assert.deepEqual(observed.states.at(-1), terminal);
  assert.deepEqual(f.events.get(`stream:${taskId}`).payload, terminal);
  assert.equal(f.attempts[0].rawOutputText, terminal.text);
  f.bus.onModuleDestroy();
});

test('cancel rollback after final writes resumes deltas without terminal or abort', async () => {
  const f = fixture();
  const { taskId } = await f.service.create(null, 'generateProjectProfile', {});
  const controller = f.service.register(taskId);
  const observed = observe(await f.service.stream(null, taskId));
  f.service.emitDelta(taskId, 'old');
  f.beforeCommit(() => {
    f.service.emitDelta(taskId, 'ignored+late1');
    f.service.emitDelta(taskId, 'ignored+late2');
  });
  f.rejectNextCommit();
  await assert.rejects(f.service.cancel(null, taskId), /rollback/);
  assert.equal(observed.states.length, 2);
  assert.equal(controller.signal.aborted, false);
  assert.equal(observed.isCompleted(), false);
  f.service.emitDelta(taskId, 'after rollback');
  assert.equal(observed.states.at(-1)!.text, 'after rollback');
  f.bus.onModuleDestroy();
});

test('failed final writes stop pre-commit deltas and rollback restores acceptance', async (t) => {
  for (const rollback of [false, true]) {
    const f = executionFixture(t, { failure: true });
    const { taskId } = await f.service.create(null, 'generateProjectProfile', {});
    const observed = observe(await f.service.stream(null, taskId));
    f.beforeCommit(() => {
      if (f.events.get(`stream:${taskId}`).payload.status !== 'failed') return;
      f.service.emitDelta(taskId, 'ignored+late1');
      f.service.emitDelta(taskId, 'ignored+late2');
      if (rollback) f.rejectNextCommit('failure rollback');
      assert.equal(observed.isCompleted(), false);
    });
    await assert.rejects(f.execution.execute(f.input, taskId), /超时/);
    assert.equal(observed.states.some((state) => state.text.includes('ignored')), false);
    if (rollback) {
      assert.equal(observed.isCompleted(), false);
      f.service.emitDelta(taskId, 'resumed');
      assert.equal(observed.states.at(-1)!.text, 'resumed');
    } else {
      assert.equal(observed.isCompleted(), true);
      assert.deepEqual(f.events.get(`stream:${taskId}`).payload, observed.states.at(-1));
      assert.equal(f.attempts[0].rawOutputText, observed.states.at(-1)!.text);
    }
  }
});

test('committed traced success uses returned drafts even if the post-commit draft reader fails once', async (t) => {
  const f = executionFixture(t);
  const { taskId } = await f.service.create(null, 'generateProjectProfile', {});
  const observed = observe(await f.service.stream(null, taskId));
  const findMany = f.prisma.generatedDraft.findMany;
  let failedReads = 0;
  f.prisma.generatedDraft.findMany = async (args: unknown) => {
    if (f.tasks[0].status === 'succeeded' && failedReads++ === 0) throw new Error('transient draft query');
    return findMany(args);
  };
  const result = await f.execution.execute(f.input, taskId);
  assert.ok(!Array.isArray(result));
  assert.equal(result.id, 'draft');
  assert.equal(observed.isCompleted(), true);
  assert.equal(f.tasks[0].status, 'succeeded');
  assert.equal(f.attempts[0].status, 'succeeded');
  assert.deepEqual(observed.states.at(-1)!.drafts, f.draftRows);
  await assert.rejects(f.service.get(null, taskId), /transient draft query/);
  assert.deepEqual((await f.service.get(null, taskId)).drafts, f.draftRows);
  const reconnected = observe(await f.service.stream(null, taskId));
  assert.equal(reconnected.isCompleted(), true);
  assert.deepEqual(reconnected.states[0].drafts, f.draftRows);
});

test('get recovers a committed terminal after enrichment failure and completes the original saving stream', async () => {
  const f = fixture();
  const { taskId } = await f.service.create(null, 'generateProjectProfile', {});
  await f.service.update(taskId, { status: 'saving', text: 'complete' });
  const observed = observe(await f.service.stream(null, taskId));
  const terminal = await f.prisma.$transaction(async (tx: any) =>
    f.service.write(tx, { ...await f.service.read(taskId, tx), status: 'succeeded' }));
  const findMany = f.prisma.generatedDraft.findMany;
  f.prisma.generatedDraft.findMany = async () => { throw new Error('transient draft query'); };
  await assert.rejects(f.service.publish(terminal, null), /transient draft query/);
  assert.equal(observed.isCompleted(), false);
  f.prisma.generatedDraft.findMany = findMany;
  const recovered = await f.service.get(null, taskId);
  assert.equal(recovered.status, 'succeeded');
  assert.deepEqual(recovered.drafts, []);
  assert.equal(observed.isCompleted(), true);
  assert.deepEqual(observed.states.at(-1), recovered);
  const reconnected = observe(await f.service.stream(null, taskId));
  assert.equal(reconnected.isCompleted(), true);
  f.bus.onModuleDestroy();
});

test('progress bus delivers terminal states even when sequence is behind cached deltas and cleans up subscribe-only channels', () => {
  const bus = new GenerationProgressBus<GenerationProgress>();
  const now = new Date().toISOString();
  bus.publish({ taskId: 't-term', sequence: 5, status: 'running', text: 'partial', startedAt: now });
  const observed = observe(bus.subscribe('t-term', { taskId: 't-term', sequence: 1, status: 'running', text: 'old', startedAt: now }));
  bus.publish({ taskId: 't-term', sequence: 3, status: 'failed', text: 'partial', error: 'boom', startedAt: now });
  assert.equal(observed.isCompleted(), true);
  assert.equal(observed.states.at(-1)!.status, 'failed');
  assert.ok(observed.states.at(-1)!.sequence > 5);

  const subOnly = bus.subscribe('t-sub', { taskId: 't-sub', sequence: 1, status: 'running', text: '', startedAt: now }).subscribe();
  assert.ok(bus.get('t-sub'));
  subOnly.unsubscribe();
  assert.equal(bus.get('t-sub'), undefined);
  bus.onModuleDestroy();
});

if (process.env.T02_TEST_DATABASE_URL) {
  test('PostgreSQL 50 emitDelta calls make zero transactions and zero generation event writes', async (t) => {
    const prisma = new PrismaService({ datasourceUrl: process.env.T02_TEST_DATABASE_URL });
    const bus = new GenerationProgressBus<GenerationProgress>();
    const counts = { transactions: 0, eventWrites: 0 };
    const writeMethods = new Set(['create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'updateManyAndReturn', 'upsert', 'delete', 'deleteMany']);
    // Observe calls while forwarding every operation to the real PostgreSQL client.
    const client = new Proxy(prisma, {
      get(target, key) {
        if (key === 'generationEvent') return new Proxy(target.generationEvent, {
          get(delegate, method) {
            const value = Reflect.get(delegate, method);
            if (typeof value !== 'function') return value;
            return (...args: unknown[]) => {
              if (writeMethods.has(String(method))) counts.eventWrites++;
              return Reflect.apply(value, delegate, args);
            };
          },
        });
        const value = Reflect.get(target, key);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          if (key === '$transaction') counts.transactions++;
          return Reflect.apply(value, target, args);
        };
      },
    });
    const service = new GenerationProgressService(client, undefined, undefined, bus);
    let taskId: string | undefined;
    t.after(async () => {
      bus.onModuleDestroy();
      if (taskId) await prisma.generationTask.delete({ where: { id: taskId } });
      await prisma.$disconnect();
    });
    ({ taskId } = await service.create(null, 'generateProjectProfile', {}));
    await service.update(taskId, { status: 'running' });
    const observed = observe(await service.stream(null, taskId));
    const before = await prisma.generationEvent.findMany({ where: { taskId } });
    await client.generationEvent.update({ where: { id: before[0].id }, data: { type: before[0].type } });
    assert.ok(counts.transactions > 0, 'setup must execute real transactions');
    assert.equal(counts.eventWrites, 1, 'observer must count a real event write');
    counts.transactions = 0;
    counts.eventWrites = 0;
    for (let n = 1; n <= 50; n++) service.emitDelta(taskId, '数据库流式'.repeat(n));
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(counts.transactions, 0);
    assert.equal(counts.eventWrites, 0);
    assert.deepEqual(await prisma.generationEvent.findMany({ where: { taskId } }), before);
    assert.equal(observed.states.length, 51);
    assert.equal(observed.states.at(-1)!.text, '数据库流式'.repeat(50));
    t.diagnostic('real PostgreSQL: deltas=50, prisma.$transaction=0, GenerationEvent writes=0');
  });

  async function pgFixture(t: TestContext) {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.T02_TEST_DATABASE_URL } } });
    let failDraftRead = false;
    let beforeCommit: ((tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<void>) | undefined;
    const client = new Proxy(prisma, {
      get(target, key) {
        if (key === 'generatedDraft') return new Proxy(target.generatedDraft, {
          get(delegate, method) {
            if (method === 'findMany') return async (args: Parameters<typeof delegate.findMany>[0]) => {
              if (failDraftRead) { failDraftRead = false; throw new Error('transient draft query'); }
              return delegate.findMany(args);
            };
            return Reflect.get(delegate, method);
          },
        });
        if (key === '$transaction') return (work: (tx: unknown) => Promise<unknown>) =>
          target.$transaction(async (tx) => {
            const result = await work(tx);
            await beforeCommit?.(tx);
            return result;
          });
        const value = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const bus = new GenerationProgressBus<GenerationProgress>();
    const service = new GenerationProgressService(client as never, undefined, undefined, bus);
    const { taskId } = await service.create(null, 'generateProjectProfile', {});
    t.after(async () => {
      bus.onModuleDestroy();
      await prisma.generatedDraft.deleteMany({ where: { sourceTaskId: taskId } });
      await prisma.generationTask.delete({ where: { id: taskId } });
      await prisma.$disconnect();
    });
    return {
      prisma, client, bus, service, taskId,
      beforeCommit: (callback: NonNullable<typeof beforeCommit>) => { beforeCommit = callback; },
      failNextDraftRead: () => { failDraftRead = true; },
    };
  }

  async function pgExecution(t: TestContext, failure = false) {
    const f = await pgFixture(t);
    const snapshotIds: string[] = [];
    const templateIds: string[] = [];
    t.after(async () => {
      const cleanup = new PrismaClient({ datasources: { db: { url: process.env.T02_TEST_DATABASE_URL } } });
      await cleanup.contextSnapshot.deleteMany({ where: { id: { in: snapshotIds } } });
      await cleanup.promptTemplate.deleteMany({ where: { id: { in: templateIds } } });
      await cleanup.$disconnect();
    });
    const context = {
      saveNewProjectSnapshot: async (payload: object, tx: any) => {
        const snapshot = await tx.contextSnapshot.create({ data: { purpose: 'generate_project_profile', payload } });
        snapshotIds.push(snapshot.id);
        return snapshot;
      },
    };
    const prompts = {
      getProfileVersion: async (_intent: string, system: string, user: string, tx: any) => {
        const template = await tx.promptTemplate.create({ data: { name: f.taskId, domain: 'project', task: 'profile' } });
        templateIds.push(template.id);
        return tx.promptVersion.create({ data: { promptTemplateId: template.id, version: 'test', systemPrompt: system, userPrompt: user } });
      },
      withClient: (tx: any) => ({ recordRender: (data: object) => tx.promptRender.create({ data }) }),
    };
    const drafts = {
      publishGenerationOutputs: async (tx: any, meta: { taskId: string; attemptId: string; projectId: null }, records: any[]) => [
        await tx.generatedDraft.create({ data: {
          ...records[0], projectId: meta.projectId, sourceTaskId: meta.taskId, sourceAttemptId: meta.attemptId, outputIndex: 0,
        } }),
      ],
    };
    const provider = {
      prepareTextGeneration: async () => ({
        providerId: undefined, config: { model: 'mock' },
        stream: async function* () {
          yield { type: 'delta', text: '全文' };
          if (failure) yield { type: 'error', error: { code: 'TIMEOUT', message: 'timeout' } };
          else yield { type: 'done', finishReason: 'stop' };
        },
      }),
    };
    const execution = new TracedGenerationExecutionService(f.client as never, context as never, drafts as never, provider as never, prompts as never, undefined, f.service);
    const input: Parameters<typeof execution.execute>[0] = {
      context: null, payload: {}, taskType: 'generateProjectProfile', intent: 'create', temperature: 0.5, maxTokens: 100,
      messages: [{ role: 'system', content: 'system' }, { role: 'user', content: 'user' }],
      parse: (text) => ({ payload: { title: text }, textPreview: text }),
    };
    return { ...f, execution, input };
  }

  test('PostgreSQL progress JSON preserves Date drafts, nullable scope and nested payload', async (t) => {
    const f = await pgFixture(t);
    const timestamp = new Date('2026-12-09T01:02:03.456Z');
    const draft = await f.prisma.generatedDraft.create({ data: {
      projectId: null, targetType: 'project_profile', draftType: 'create',
      payload: { nested: [null, false, '2026-12-09'], createdAt: 'literal' },
      sourceTaskId: f.taskId, outputIndex: null, appliedAt: timestamp,
      createdAt: timestamp, updatedAt: timestamp,
    } });
    const terminal = await f.prisma.$transaction(async (tx) => f.service.write(tx, {
      ...await f.service.read(f.taskId, tx), status: 'succeeded', drafts: [draft],
    }));
    const expected = JSON.parse(JSON.stringify(terminal));
    const event = await f.prisma.generationEvent.findUniqueOrThrow({ where: { id: `stream:${f.taskId}` } });
    assert.deepEqual(event.payload, expected);
    assert.deepEqual(await f.service.read(f.taskId), expected);
    assert.deepEqual(terminal.drafts?.[0].createdAt, timestamp);
    assert.equal(expected.drafts[0].createdAt, timestamp.toISOString());
    assert.equal(expected.drafts[0].appliedAt, timestamp.toISOString());
    assert.equal(expected.drafts[0].projectId, null);
    assert.equal(expected.drafts[0].outputIndex, null);
    assert.deepEqual(expected.drafts[0].payload, draft.payload);
  });

  test('PostgreSQL rejects recursive undefined array entries without event writes or false terminals', async (t) => {
    const f = await pgFixture(t);
    const observed = observe(await f.service.stream(null, f.taskId));
    const before = await f.prisma.generationEvent.findUniqueOrThrow({ where: { id: `stream:${f.taskId}` } });
    for (const input of [
      { nested: [undefined] },
      { nested: [{ deeper: [undefined] }] },
      { nested: [[undefined]] },
    ]) {
      await assert.rejects(f.service.update(f.taskId, { status: 'succeeded', input }), (error: unknown) => {
        assert.equal(error instanceof Error && error.name, 'PrismaClientValidationError');
        assert.match(String(error), /undefined.*within array/);
        return true;
      });
      assert.deepEqual(await f.prisma.generationEvent.findUniqueOrThrow({ where: { id: `stream:${f.taskId}` } }), before);
      assert.equal(observed.isCompleted(), false);
      assert.equal(observed.states.length, 1);
    }
    await f.service.update(f.taskId, { input: { omit: undefined, nested: [NaN, { omit: undefined }] } });
    const after = await f.prisma.generationEvent.findUniqueOrThrow({ where: { id: `stream:${f.taskId}` } });
    assert.deepEqual((after.payload as { input: unknown }).input, { nested: [null, {}] });
    f.service.emitDelta(f.taskId, 'accepted after rejected update');
    assert.equal(observed.states.at(-1)?.text, 'accepted after rejected update');
  });

  test('PostgreSQL cancel final-write window rejects two deltas and rollback restores reception', async (t) => {
    for (const rollback of [false, true]) {
      const f = await pgFixture(t);
      const controller = f.service.register(f.taskId);
      await f.prisma.generationTaskAttempt.create({ data: { taskId: f.taskId, attemptNo: 1, status: 'running' } });
      const observed = observe(await f.service.stream(null, f.taskId));
      f.service.emitDelta(f.taskId, 'old');
      f.beforeCommit(async () => {
        f.service.emitDelta(f.taskId, 'old+late1');
        f.service.emitDelta(f.taskId, 'old+late1+late2');
        assert.equal(observed.states.length, 2);
        assert.equal(controller.signal.aborted, false);
        if (rollback) throw new Error('PG cancellation rollback');
      });
      if (rollback) {
        await assert.rejects(f.service.cancel(null, f.taskId), /PG cancellation rollback/);
        assert.equal(controller.signal.aborted, false);
        f.service.emitDelta(f.taskId, 'resumed');
        assert.equal(observed.states.at(-1)!.text, 'resumed');
      } else {
        const terminal = await f.service.cancel(null, f.taskId);
        assert.deepEqual(await f.service.read(f.taskId), terminal);
        assert.deepEqual(f.bus.get(f.taskId), terminal);
        assert.equal((await f.prisma.generationTaskAttempt.findFirstOrThrow({ where: { taskId: f.taskId } })).rawOutputText, terminal.text);
        assert.equal(observed.isCompleted(), true);
        t.diagnostic(JSON.stringify({ problem: 'B1 cancel', accepted: 'old', attemptedLateDeltas: 2, terminalText: terminal.text, dbSequence: terminal.sequence }));
      }
    }
  });

  test('PostgreSQL traced failure final-write window stops deltas and rollback resumes', async (t) => {
    for (const rollback of [false, true]) {
      const f = await pgExecution(t, true);
      const observed = observe(await f.service.stream(null, f.taskId));
      f.beforeCommit(async (tx) => {
        const task = await tx.generationTask.findUniqueOrThrow({ where: { id: f.taskId } });
        if (task.status !== 'failed') return;
        f.service.emitDelta(f.taskId, 'late1');
        f.service.emitDelta(f.taskId, 'late2');
        assert.equal(observed.states.some((state) => state.text.startsWith('late')), false);
        if (rollback) throw new Error('PG failure rollback');
      });
      await assert.rejects(f.execution.execute(f.input, f.taskId), /超时/);
      if (rollback) {
        assert.equal(observed.isCompleted(), false);
        f.service.emitDelta(f.taskId, 'resumed');
        assert.equal(observed.states.at(-1)!.text, 'resumed');
      } else {
        const persisted = await f.service.read(f.taskId);
        assert.deepEqual(f.bus.get(f.taskId), persisted);
        assert.equal(persisted.text, '全文');
        assert.equal((await f.prisma.generationTaskAttempt.findFirstOrThrow({ where: { taskId: f.taskId } })).rawOutputText, persisted.text);
        assert.equal(observed.isCompleted(), true);
      }
    }
  });

  test('PostgreSQL traced committed drafts survive one transient read failure and reconnect returns active ordered results', async (t) => {
    const f = await pgExecution(t);
    const observed = observe(await f.service.stream(null, f.taskId));
    f.failNextDraftRead();
    const result = await f.execution.execute(f.input, f.taskId);
    assert.ok(!Array.isArray(result));
    assert.equal(observed.isCompleted(), true);
    assert.deepEqual(observed.states.at(-1)!.drafts, [result]);
    assert.equal((await f.prisma.generationTask.findUniqueOrThrow({ where: { id: f.taskId } })).status, 'succeeded');
    assert.equal((await f.prisma.generationTaskAttempt.findFirstOrThrow({ where: { taskId: f.taskId } })).status, 'succeeded');
    await assert.rejects(f.service.get(null, f.taskId), /transient draft query/);
    await f.prisma.generatedDraft.create({ data: {
      projectId: null, targetType: 'project_profile', draftType: 'create', payload: {}, sourceTaskId: f.taskId, outputIndex: 1, deletedAt: new Date(),
    } });
    const later = await f.prisma.generatedDraft.create({ data: {
      projectId: null, targetType: 'project_profile', draftType: 'create', payload: {}, sourceTaskId: f.taskId, outputIndex: 3,
    } });
    const middle = await f.prisma.generatedDraft.create({ data: {
      projectId: null, targetType: 'project_profile', draftType: 'create', payload: {}, sourceTaskId: f.taskId, outputIndex: 2,
    } });
    const legacy = await f.prisma.generatedDraft.create({ data: {
      projectId: null, targetType: 'project_profile', draftType: 'create', payload: {}, sourceTaskId: f.taskId, outputIndex: null,
    } });
    const recovered = await f.service.get(null, f.taskId);
    assert.deepEqual(recovered.drafts, [result, middle, later, legacy]);
    const reconnected = observe(await f.service.stream(null, f.taskId));
    assert.equal(reconnected.isCompleted(), true);
    assert.deepEqual(reconnected.states[0].drafts, [result, middle, later, legacy]);
    t.diagnostic(JSON.stringify({ problem: 'B2', taskStatus: recovered.status, activeCompleted: observed.isCompleted(), reconnectCompleted: reconnected.isCompleted(), returnedDrafts: recovered.drafts!.length }));
  });

  test('PostgreSQL get recovers failed post-commit enrichment without polling', async (t) => {
    const f = await pgFixture(t);
    await f.service.update(f.taskId, { status: 'saving', text: 'complete' });
    const observed = observe(await f.service.stream(null, f.taskId));
    const terminal = await f.prisma.$transaction(async (tx) => {
      await tx.generationTask.update({ where: { id: f.taskId }, data: { status: 'succeeded' } });
      return f.service.write(tx, { ...await f.service.read(f.taskId, tx), status: 'succeeded' });
    });
    f.failNextDraftRead();
    await assert.rejects(f.service.publish(terminal, null), /transient draft query/);
    const recovered = await f.service.get(null, f.taskId);
    assert.equal(recovered.status, 'succeeded');
    assert.equal(observed.isCompleted(), true);
    assert.deepEqual(recovered.drafts, []);
    assert.deepEqual(f.bus.get(f.taskId), recovered);
  });

  test('isolated PostgreSQL 10-second window and rollback preserve the real persistence contract', { timeout: 20_000 }, async (t) => {
    const prisma = new PrismaClient({
      datasources: { db: { url: process.env.T02_TEST_DATABASE_URL } },
      log: [{ emit: 'event', level: 'query' }],
    });
    const queries: string[] = [];
    prisma.$on('query', (event) => queries.push(event.query));
    const bus = new GenerationProgressBus<GenerationProgress>();
    const service = new GenerationProgressService(prisma as never, undefined, undefined, bus);
    const taskIds: string[] = [];
    t.after(async () => {
      bus.onModuleDestroy();
      await prisma.generationTask.deleteMany({ where: { id: { in: taskIds } } });
      await prisma.$disconnect();
    });
    const { taskId } = await service.create(null, 'generateProjectProfile', {});
    taskIds.push(taskId);
    await service.update(taskId, { status: 'running' });
    const observed = observe(await service.stream(null, taskId));
    const before = queries.length;
    const start = performance.now();
    for (let n = 1; n <= 50; n++) {
      service.emitDelta(taskId, '数据库流式'.repeat(n));
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const elapsedMs = performance.now() - start;
    const streamQueries = queries.slice(before);
    assert.deepEqual(streamQueries, []);
    await service.update(taskId, { status: 'saving' });
    const finishStart = performance.now();
    const succeeded = await prisma.$transaction(async (tx) => {
      await service.lock(tx, taskId);
      return service.write(tx, { ...await service.read(taskId, tx), status: 'succeeded' });
    });
    await service.publish(succeeded, null);
    const completeMs = performance.now() - finishStart;
    t.diagnostic(JSON.stringify({ completeMs }));
    assert.ok(completeMs < 50);
    assert.equal(observed.isCompleted(), true);
    const persisted = await prisma.generationEvent.findUniqueOrThrow({ where: { id: `stream:${taskId}` } });
    assert.equal((persisted.payload as unknown as GenerationProgress).text, '数据库流式'.repeat(50));
    const stageWrites = queries.filter((query) => /(?:INSERT INTO|UPDATE) "public"\."GenerationEvent"/.test(query)).length;
    assert.equal(stageWrites, 4);
    const second = await service.create(null, 'generateProjectProfile', {});
    taskIds.push(second.taskId);
    const attempt = await prisma.generationTaskAttempt.create({ data: { taskId: second.taskId, attemptNo: 1, status: 'running' } });
    service.emitDelta(second.taskId, '取消前全文');
    const canceled = observe(await service.stream(null, second.taskId));
    const cancelStart = performance.now();
    await service.cancel(null, second.taskId);
    const cancelMs = performance.now() - cancelStart;
    t.diagnostic(JSON.stringify({ cancelMs }));
    assert.ok(cancelMs < 50);
    assert.equal(canceled.isCompleted(), true);
    assert.equal((await prisma.generationTaskAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).rawOutputText, '取消前全文');
    const third = await service.create(null, 'generateProjectProfile', {});
    taskIds.push(third.taskId);
    const active = observe(await service.stream(null, third.taskId));
    await assert.rejects(prisma.$transaction(async (tx) => {
      await service.write(tx, { ...await service.read(third.taskId, tx), status: 'succeeded' });
      throw new Error('real rollback');
    }), /real rollback/);
    assert.equal(active.isCompleted(), false);
    assert.equal(active.states.length, 1);
    assert.equal((await service.read(third.taskId)).status, 'pending');
    t.diagnostic(JSON.stringify({ database: 'isolated PostgreSQL', elapsedMs, deltas: 50, pollingQueries: 0, deltaWrites: 0, phaseWrites: stageWrites, completeMs, cancelMs, rollbackTerminalEvents: 0 }));
  });
}
