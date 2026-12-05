import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GenerationProgressService } from './generation-progress.service';

function fixture() {
  const tasks: any[] = [];
  const events = new Map<string, any>();
  const attempts: any[] = [];
  const prisma: any = {
    $queryRaw: async () => [],
    $transaction: async (work: (tx: any) => unknown) => work(prisma),
    project: { findFirst: async () => ({ id: 'project' }) },
    generationTask: {
      findFirst: async ({ where }: any) => tasks.find((task) =>
        task.projectId === where.projectId && (!where.id || task.id === where.id) && (!where.requestKey || task.requestKey === where.requestKey)),
      create: async ({ data }: any) => {
        const task = { id: `task-${tasks.length}`, createdAt: new Date(), status: 'pending', ...data };
        tasks.push(task);
        return task;
      },
      update: async ({ where, data }: any) => Object.assign(tasks.find((task) => task.id === where.id), data),
      findMany: async () => tasks.filter((task) => ['pending', 'running'].includes(task.status)),
    },
    generationEvent: {
      findUnique: async ({ where }: any) => events.get(where.id),
      upsert: async ({ where, create, update }: any) => {
        const event = events.get(where.id);
        if (event) Object.assign(event, update);
        else events.set(where.id, create);
      },
    },
    generationTaskAttempt: {
      updateMany: async ({ where, data }: any) => {
        for (const attempt of attempts) {
          if (attempt.taskId === where.taskId && attempt.status === where.status) Object.assign(attempt, data);
        }
      },
    },
    generatedDraft: { findMany: async () => [] },
  };
  return { service: new GenerationProgressService(prisma), tasks, attempts };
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
