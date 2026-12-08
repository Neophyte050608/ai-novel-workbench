import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { NotFoundException } from '@nestjs/common';
import { lastValueFrom, toArray } from 'rxjs';
import { PrismaClient } from '@prisma/client';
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
  let activeProject = true;
  const prisma: any = {
    $queryRaw: async () => [],
    $transaction: async (work: (tx: any) => unknown) => {
      counts.transactions++;
      const before = structuredClone({ tasks, events, attempts, draftRows });
      try {
        const result = await work(prisma);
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

test('cancellation merges a delta received during task persistence into the terminal and raw attempt', async () => {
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
  assert.equal(terminal.text, '提交时的最新全文');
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

function executionFixture(t: TestContext, options: { failure?: boolean; rejectSuccess?: boolean; rejectStart?: boolean } = {}) {
  const f = fixture();
  t.after(() => f.bus.onModuleDestroy());
  const context = { saveNewProjectSnapshot: async () => ({ id: 'snapshot' }) };
  const drafts = {
    createProfileGenerationOutput: async () => {
      const draft = { id: 'draft', projectId: null, sourceTaskId: 'task-0', deletedAt: null, outputIndex: 0 };
      f.draftRows.push(draft);
      if (options.rejectSuccess) f.rejectNextCommit('success rollback');
      return draft;
    },
  };
  const providers = {
    prepareTextGeneration: async () => ({
      providerId: 'provider', config: { model: 'mock' },
      stream: async function* () {
        yield { type: 'delta', text: '全' };
        yield { type: 'delta', text: '文' };
        if (options.failure) yield { type: 'error', error: { code: 'TIMEOUT', message: 'timeout' } };
        else yield { type: 'done', finishReason: 'stop' };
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

if (process.env.T02_TEST_DATABASE_URL) {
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
