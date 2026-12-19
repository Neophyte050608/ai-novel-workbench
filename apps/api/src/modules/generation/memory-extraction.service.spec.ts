import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { standardGenerationTaskTypes } from '../generation-references/generation.contracts';
import { GENERATION_TASK_TYPES, GENERATION_OUTPUT_RULES, generationDraftRecords } from './generation.types';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { ChaptersService } from '../chapters/chapters.service';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { GenerationReferencesService } from '../generation-references/generation-references.service';
import { PromptsService } from '../prompts/prompts.service';
import { memoryPromptVersions, memoryUserTemplates } from '../prompts/memory.prompts';
import { MemoryExtractionDto, MemoryExtractionService } from './memory-extraction.service';
import { MemoryExtractionGenerationController, GenerationProgressController } from './generation.controller';
import { GenerationProgressBus } from './generation-progress-bus';
import { GenerationProgressService, type GenerationProgress } from './generation-progress.service';
import { TracedGenerationExecutionService } from './traced-generation-execution.service';
import { GenerationTraceService } from './generation-trace.service';
import { GenerationModule } from './generation.module';
import { ChaptersModule } from '../chapters/chapters.module';

type Row = Record<string, any>;
const raw = JSON.stringify({ operations: [{
  action: 'create', type: 'fact', title: '身份', content: '船长是林砚的父亲', entityLinks: [],
}] });
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

/** Strict delegate fixtures preserve row scope, lock order, commit and rollback. */
function fixture(text = raw) {
  const tables: Record<string, Row[]> = {};
  const queries: Row[] = [];
  const locks: Array<{ sql: string; values: unknown[] }> = [];
  let nextId = 0;
  const matches = (row: Row, where: Row = {}): boolean => Object.entries(where).every(([key, value]: [string, any]) => {
    if (value === undefined) return true;
    if (key === 'OR') return value.some((branch: Row) => matches(row, branch));
    if (key === 'AND') return value.every((branch: Row) => matches(row, branch));
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('in' in value) return value.in.includes(row[key]);
      if ('not' in value) return row[key] !== value.not;
      if ('gt' in value) return row[key] > value.gt;
      throw new Error(`Unsupported fixture predicate ${key}:${JSON.stringify(value)}`);
    }
    return value instanceof Date ? row[key]?.getTime() === value.getTime() : row[key] === value;
  });
  const prisma: Row = {};
  for (const table of ['project', 'chapter', 'scene', 'scenePlan', 'sceneVersion', 'generationTask', 'generationTaskAttempt', 'generationEvent',
    'contextSnapshot', 'generatedDraft', 'promptTemplate', 'promptVersion', 'promptRender']) {
    const rows: Row[] = tables[table] = [];
    const find = ({ where = {}, orderBy, take }: Row) => {
      queries.push({ table, where: structuredClone(where) });
      const sorted = rows.filter(row => matches(row, where));
      for (const item of [...(Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [])].reverse()) {
        const [key, direction] = Object.entries(item)[0];
        sorted.sort((a, b) => {
          const av = a[key] instanceof Date ? a[key].getTime() : a[key];
          const bv = b[key] instanceof Date ? b[key].getTime() : b[key];
          return (av === bv ? 0 : av > bv ? 1 : -1) * (direction === 'desc' ? -1 : 1);
        });
      }
      return take === undefined ? sorted : sorted.slice(0, take);
    };
    prisma[table] = {
      async create({ data }: Row) {
        if (table === 'generationTask' && data.requestKey != null) {
          assert.ok(!rows.some(row => row.projectId === data.projectId && row.requestKey === data.requestKey), 'unique persisted request key');
        }
        if (table === 'generatedDraft' && data.sourceAttemptId != null) {
          assert.ok(!rows.some(row => row.sourceAttemptId === data.sourceAttemptId && row.outputIndex === data.outputIndex), 'unique output index');
        }
        const row = { id: `${table}-${++nextId}`, projectId: 'p', chapterId: null, sceneId: null,
          createdAt: new Date(1000), updatedAt: new Date(1000), deletedAt: null,
          status: 'pending', canonStatus: 'draft', error: null, appliedTargetId: null, appliedTargetType: null, ...data };
        rows.push(row);
        return row;
      },
      async findFirst(query: Row) { return find(query)[0] ?? null; },
      async findUnique(query: Row) { return find(query)[0] ?? null; },
      async findUniqueOrThrow(query: Row) { const row = find(query)[0]; assert.ok(row, `${table} row required`); return row; },
      async findMany(query: Row) { return find(query); },
      async update({ where, data }: Row) { const row = find({ where })[0]; assert.ok(row, `${table} update row required`); return Object.assign(row, data); },
      async updateMany({ where, data }: Row) { const found = find({ where }); found.forEach(row => Object.assign(row, data)); return { count: found.length }; },
      async upsert({ where, create, update }: Row) {
        const existing = find({ where })[0];
        return existing ? Object.assign(existing, update) : prisma[table].create({ data: create });
      },
    };
  }
  let chain = Promise.resolve();
  let locked: string[] = [];
  prisma.$queryRaw = async (query: any, ...values: unknown[]) => {
    const sql = Array.isArray(query) ? query.join('?') : query.sql;
    const bound = Array.isArray(query) ? values : query.values;
    assert.ok(typeof sql === 'string' && /SELECT/.test(sql));
    locks.push({ sql, values: bound });
    if (/pg_advisory_xact_lock/.test(sql)) {
      assert.ok(bound[0] && /^(generation:project:p:|prompt-template:)/.test(String(bound[0])));
      return [{ pg_advisory_xact_lock: '' }];
    }
    const table = sql.match(/FROM "(\w+)"/)?.[1];
    assert.ok(table && /FOR (SHARE|UPDATE)/.test(sql), `Unrecognized lock ${sql}`);
    const model = table[0].toLowerCase() + table.slice(1);
    const row = tables[model].find(row => row.id === bound[0] && (bound.length === 1 || row.projectId === bound[1]));
    if (table === 'Project') locked.push('project');
    if (table === 'Chapter') assert.ok(locked.includes('project'), 'project lock precedes chapter');
    if (table === 'Scene') assert.ok(locked.includes('project'), 'project lock precedes scene');
    if (table === 'GeneratedDraft') assert.ok(locked.includes('project'), 'target lock precedes drafts');
    return row ? [{ id: row.id }] : [];
  };
  prisma.$transaction = (work: (tx: Row) => Promise<unknown>) => {
    const result = chain.then(async () => {
      const before = structuredClone(tables);
      locked = [];
      try { return await work(prisma); }
      catch (error) {
        for (const name of Object.keys(tables)) tables[name].splice(0, tables[name].length, ...before[name]);
        throw error;
      }
    });
    chain = result.then(() => undefined, () => undefined);
    return result;
  };
  tables.project.push({ id: 'p', title: '小说', deletedAt: null });
  tables.chapter.push({ id: 'c', projectId: 'p', title: '章', orderIndex: 1, status: 'draft', deletedAt: null });
  tables.chapter.push({ id: 'other', projectId: 'p', title: '别章', orderIndex: 2, status: 'draft', deletedAt: null });
  tables.scene.push({ id: 's', projectId: 'p', chapterId: 'c', canonStatus: 'draft', deletedAt: null });
  tables.scene.push({ id: 'wrong', projectId: 'p', chapterId: 'other', canonStatus: 'draft', deletedAt: null });
  const contextCalls: Row[] = [];
  const context = {
    async preview(projectId: string, dto: Row) {
      contextCalls.push({ projectId, ...dto });
      if (dto.sceneId === 'wrong') throw new BadRequestException('scene chapter mismatch');
      const payload = {
        project: { id: projectId, title: '小说' }, chapterId: dto.chapterId, chapterOrder: 1,
        sceneId: dto.sceneId ?? null, sourceVersionId: 'v1',
        source: { sourceType: dto.sceneId ? 'scene_version' : 'chapter_version', id: 'v1', content: '船长是林砚的父亲' },
        existingMemories: [], entityDirectory: [], request: { chapterId: dto.chapterId, userGuidance: dto.userGuidance ?? null },
      };
      return { projectId, purpose: 'extract_memory', targetType: dto.sceneId ? 'scene' : 'chapter',
        targetId: dto.sceneId ?? dto.chapterId, payload, sourceRefs: [{ type: 'chapter_version', id: 'v1' }],
        tokenEstimate: 10, metadata: {}, builderVersion: 'context-builder-p1' };
    },
    async saveSnapshot(input: Row, tx: Row) { return tx.contextSnapshot.create({ data: input }); },
    async getTraceSnapshot(projectId: string, id: string) { return prisma.contextSnapshot.findFirst({ where: { id, projectId } }); },
  };
  let hook: () => Promise<void> = async () => undefined;
  const providerCalls: Row[] = [];
  const provider = {
    async prepareTextGeneration(projectId: string, input: Row) {
      providerCalls.push({ projectId, ...input });
      return {
        providerId: 'mock', config: { model: 'mock', temperature: input.temperature, maxTokens: input.maxTokens },
        async execute() { await hook(); return { text, finishReason: 'stop', tokenUsage: { totalTokens: 12 } }; },
        async *stream() { await hook(); yield { type: 'delta', text: text.slice(0, 8) }; yield { type: 'delta', text: text.slice(8) };
          yield { type: 'usage', tokenUsage: { totalTokens: 12 } }; yield { type: 'done', finishReason: 'stop' }; },
      };
    },
  };
  const drafts = new AiDraftsService(prisma as any);
  const prompts = new PromptsService(prisma as any);
  const bus = new GenerationProgressBus<GenerationProgress>();
  const progress = new GenerationProgressService(prisma as any, undefined, drafts, bus);
  const execution = new TracedGenerationExecutionService(prisma as any, context as any, drafts, provider as any, prompts, undefined, progress);
  const chapters = new ChaptersService(prisma as any);
  const service = new MemoryExtractionService(context as any, drafts, execution, prisma as any, chapters);
  const trace = new GenerationTraceService(prisma as any, undefined, drafts, prompts, context as any);
  const old = (id: string, extra: Row = {}) => prisma.generatedDraft.create({ data: {
    id, projectId: 'p', targetType: 'memory_proposal', targetId: 'c', draftType: 'extractFacts', payload: { operations: [] }, ...extra,
  } });
  const finish = async (taskId: string) => {
    const stream = await progress.stream('p', taskId);
    return new Promise<GenerationProgress>((resolve, reject) => stream.subscribe({
      next(state) { if (['succeeded', 'failed', 'canceled'].includes(state.status)) resolve(state); }, error: reject,
    }));
  };
  return { tables, queries, locks, prisma, context, contextCalls, providerCalls, drafts, execution, chapters, service, trace, progress, bus, old, finish,
    setHook(value: () => Promise<void>) { hook = value; } };
}

test('MEM4.2 activates chapter memory output in the active task registry with previous provenance', () => {
  assert.equal(GENERATION_TASK_TYPES.length, 15);
  assert.equal(standardGenerationTaskTypes.length, 15);
  assert.deepEqual([...standardGenerationTaskTypes].sort(), [...GENERATION_TASK_TYPES].sort());
  assert.deepEqual(GENERATION_OUTPUT_RULES.extractFacts, {
    targetType: 'memory_proposal', targetId: GENERATION_OUTPUT_RULES.generateChapter.targetId,
    draftType: 'extractFacts', previous: true,
  });
  assert.deepEqual(generationDraftRecords('extractFacts', {
    projectId: 'p', chapterId: 'c', sceneId: 's', taskId: 't', sourceDraftId: 'old',
  }, { payload: { operations: [] }, textPreview: 'empty' })[0], {
    targetType: 'memory_proposal', targetId: 'c', draftType: 'extractFacts',
    payload: { operations: [] }, textPreview: 'empty', previousDraftId: 'old', metadata: undefined,
  });
});

for (const streaming of [false, true] as const) {
  test(`MEM4.2 real ${streaming ? 'stream' : 'sync'} parser publishes pending chapter proposals with immutable trace and source supersession`, { timeout: 5000 }, async t => {
    const f = fixture();
    t.after(() => f.bus.onModuleDestroy());
    await f.old('old');
    await f.old('another', { payload: { sceneId: 'different-scene' } });
    for (const [id, extra] of [
      ['applied', { status: 'applied' }], ['discarded', { status: 'discarded' }],
      ['foreign', { projectId: 'foreign' }], ['other-chapter', { targetId: 'other' }],
      ['wrong-type', { draftType: 'other' }], ['deleted', { deletedAt: new Date() }],
    ] as Array<[string, Row]>) await f.old(id, extra);
    const dto = { chapterId: ' c ', sceneId: 's', sourceDraftId: 'old', instruction: '证据 $& 保持', requestKey: 'rk' };
    const original = structuredClone(dto);
    let taskId: string;
    if (streaming) {
      const start = await f.service.extract('p', dto, true);
      assert.equal(start.created, true);
      taskId = start.taskId;
      const terminal = await f.finish(taskId);
      assert.equal(terminal.status, 'succeeded', terminal.error);
      assert.equal(terminal.text, raw);
      const events = new GenerationProgressController(f.progress).projectEvents('p', taskId);
      await new Promise<void>((resolve, reject) => events.subscribe({ next(event) {
        assert.equal(event.type, 'progress');
        assert.equal((event.data as any).taskId, taskId);
      }, complete: resolve, error: reject }));
      const reads = f.contextCalls.length;
      assert.deepEqual(await f.service.extract('p', dto, true), { taskId, created: false });
      assert.equal(f.contextCalls.length, reads);
      for (const changed of [{ sceneId: undefined }, { chapterId: 'other' }, { sourceDraftId: 'another' },
        { temperature: 0.3 }, { instruction: 'changed' }, { feedback: 'changed' }, { selectedDraftIds: ['selected'] },
        { providerId: 'changed' }, { model: 'changed' }]) {
        await assert.rejects(f.service.extract('p', { ...dto, ...changed }, true), BadRequestException);
      }
    } else {
      const draft = await f.service.extract('p', dto) as Row;
      taskId = draft.sourceTaskId;
    }
    assert.deepEqual(dto, original);
    assert.equal(f.providerCalls.length, 1);
    assert.equal(f.providerCalls[0].temperature, 0.25);
    assert.equal(f.providerCalls[0].maxTokens, 4500);
    const draft = f.tables.generatedDraft.find(row => row.sourceTaskId === taskId)!;
    assert.deepEqual([draft.targetType, draft.targetId, draft.draftType, draft.status, draft.outputIndex, draft.previousDraftId],
      ['memory_proposal', 'c', 'extractFacts', 'pending', 0, 'old']);
    assert.equal(draft.payload.sourceVersionId, 'v1');
    assert.equal(draft.payload.sceneId, 's');
    assert.equal(draft.payload.operations[0].content, '船长是林砚的父亲');
    assert.equal(draft.payload.content, undefined, 'proposal does not duplicate source manuscript');
    assert.deepEqual(draft.generationMetadata.sourceDraftIds, ['old', 'another']);
    assert.deepEqual(draft.generationMetadata.sourceRefs, [{ type: 'chapter_version', id: 'v1' }]);
    assert.equal(draft.generationMetadata.sourceVersionId, 'v1');
    for (const id of ['old', 'another']) assert.equal(f.tables.generatedDraft.find(row => row.id === id)!.status, 'superseded');
    for (const id of ['applied', 'discarded', 'foreign', 'other-chapter', 'wrong-type', 'deleted']) {
      assert.equal(f.tables.generatedDraft.find(row => row.id === id)!.status, id === 'applied' ? 'applied' : id === 'discarded' ? 'discarded' : 'pending');
    }
    const task = f.tables.generationTask[0], attempt = f.tables.generationTaskAttempt[0];
    assert.equal(task.type, 'extractFacts');
    assert.equal(task.status, 'succeeded');
    assert.ok(task.inputFrozenAt && task.contextSnapshotId && task.promptVersionId);
    assert.equal(attempt.rawOutputText, raw);
    assert.equal(attempt.outputPayload.payload.chapterId, 'c');
    assert.equal(attempt.status, 'succeeded');
    assert.equal(f.tables.promptVersion[0].version, memoryPromptVersions.extract_memory);
    assert.equal(f.tables.promptVersion[0].userPrompt, memoryUserTemplates.extract_memory);
    const render = f.tables.promptRender[0];
    assert.match(render.renderedUser, /证据 \$& 保持/);
    assert.doesNotMatch(render.renderedSystem, /船长是林砚的父亲|证据 \$& 保持/);
    assert.equal(render.renderedHash, attempt.requestHash);
    assert.deepEqual(f.tables.contextSnapshot[0].payload.request.sourceDraftIds, ['old', 'another']);
    const trace = await f.trace.getTrace('p', taskId, true);
    assert.deepEqual(trace.warnings, []);
    assert.equal((trace.attempts[0] as any).rawOutputText, raw);
    assert.equal((trace.drafts[0] as any).payload.chapterId, 'c');
    f.tables.scene.find(row => row.id === 's')!.deletedAt = new Date();
    assert.deepEqual((await f.trace.getTrace('p', taskId)).warnings, [{ code: 'target_unavailable', id: 's' }]);
  });
}

test('MEM4.2 preview calls only Context and validates DTO without provider, task or mutation', async t => {
  const f = fixture(); t.after(() => f.bus.onModuleDestroy());
  await f.old('old');
  const preview = await f.service.preview('p', { chapterId: 'c', sourceDraftId: 'old', selectedDraftIds: [' explicit '] });
  assert.ok(preview);
  assert.equal(preview.purpose, 'extract_memory');
  assert.deepEqual(f.contextCalls[0].selectedDraftIds, ['explicit', 'old']);
  assert.equal(f.providerCalls.length, 0);
  assert.equal(f.tables.generationTask.length, 0);
  assert.equal(f.tables.generatedDraft[0].status, 'pending');
  const invalid = [
    { chapterId: null }, { chapterId: 1 }, { chapterId: ' ' }, { sceneId: ' ' }, { sceneId: null },
    { sourceDraftId: '' }, { sourceDraftId: null }, { temperature: null }, { temperature: -0.1 }, { temperature: 2.1 },
    { temperature: NaN }, { temperature: '0.25' }, { selectedDraftIds: [''] }, { selectedDraftIds: [1] },
    { selectedDraftIds: null }, { requestKey: '' }, { requestKey: ' ' }, { requestKey: 'k'.repeat(201) },
    { selectedIndexes: [0] }, { sourceDraftIds: ['old'] }, { unknown: true },
  ];
  for (const value of invalid) await assert.rejects(f.service.preview('p', { chapterId: 'c', ...value } as any), BadRequestException);
  await f.service.preview('p', { chapterId: 'c', temperature: 0 });
  await f.service.preview('p', { chapterId: 'c', temperature: 2 });
  await assert.rejects(f.service.preview('p', { chapterId: 'c', sceneId: 'wrong' }), BadRequestException);
  for (const [id, extra, error] of [
    ['foreign', { projectId: 'q' }, NotFoundException],
    ['other', { targetId: 'other' }, BadRequestException],
    ['applied', { status: 'applied' }, ConflictException],
    ['wrong-type', { draftType: 'summarizeChapter' }, BadRequestException],
  ] as const) {
    await f.old(id, extra);
    await assert.rejects(f.service.preview('p', { chapterId: 'c', sourceDraftId: id }), error);
  }
  f.context.preview = async () => { throw new BadRequestException('no source'); };
  await assert.rejects(f.service.extract('p', { chapterId: 'c' }), BadRequestException);
  assert.equal(f.providerCalls.length, 0);
});

for (const failure of ['provider', 'parser', 'source_changed', 'source_applied', 'target_revoked', 'canceled'] as const) {
  test(`MEM4.2 ${failure} preserves old pending proposals and exposes real error/target trace`, { timeout: 5000 }, async t => {
    const f = fixture(failure === 'parser' ? '{"operations":' : raw); t.after(() => f.bus.onModuleDestroy());
    await f.old('old');
    let unblock: () => void = () => undefined;
    const gate = new Promise<void>(resolve => { unblock = resolve; });
    f.setHook(async () => {
      if (failure === 'provider') throw new Error('provider failure');
      if (failure === 'source_changed') f.tables.generatedDraft[0].updatedAt = new Date(3000);
      if (failure === 'source_applied') f.tables.generatedDraft[0].status = 'applied';
      if (failure === 'target_revoked') f.tables.chapter[0].deletedAt = new Date();
      if (failure === 'canceled') await gate;
    });
    const start = await f.service.extract('p', { chapterId: 'c' }, true);
    if (failure === 'canceled') {
      await tick(); await f.progress.cancel('p', start.taskId); unblock();
    }
    const terminal = await f.finish(start.taskId);
    assert.equal(terminal.status, failure === 'canceled' ? 'canceled' : 'failed');
    await tick();
    assert.equal(f.tables.generatedDraft.length, 1);
    assert.equal(f.tables.generatedDraft[0].status, failure === 'source_applied' ? 'applied' : 'pending');
    const trace = await f.trace.getTrace('p', start.taskId, true);
    assert.equal(trace.task.status, terminal.status);
    if (failure !== 'canceled') assert.ok(trace.task.error);
    if (failure === 'target_revoked') assert.ok(trace.warnings.some(row => row.code === 'target_unavailable' && row.id === 'c'));
  });
}

test('MEM4.2 source validation rejects forged frozen phase, index, chapter, project and scene provenance', async t => {
  const f = fixture(); t.after(() => f.bus.onModuleDestroy());
  const refs = new GenerationReferencesService(f.prisma as any);
  const task = await f.prisma.generationTask.create({ data: { id: 'task', projectId: 'p', chapterId: 'c', type: 'extractFacts', status: 'succeeded', inputFrozenAt: new Date() } });
  const attempt = await f.prisma.generationTaskAttempt.create({ data: { id: 'attempt', taskId: 'task', projectId: 'p', status: 'succeeded' } });
  const draft = { sourceTaskId: 'task', sourceAttemptId: 'attempt', outputIndex: 0, targetType: 'memory_proposal', targetId: 'c' };
  await refs.validateDraftSource('p', draft);
  for (const change of [{ outputIndex: 1 }, { outputIndex: null }, { sourceAttemptId: null }, { targetId: 's' }, { targetType: 'scene_version' }]) {
    await assert.rejects(refs.validateDraftSource('p', { ...draft, ...change }), BadRequestException);
  }
  for (const change of [{ chapterId: null }, { chapterId: 'missing' }, { sceneId: 'wrong' }, { inputFrozenAt: null }, { status: 'running' }]) {
    const original = structuredClone(task); Object.assign(task, change);
    await assert.rejects(refs.validateDraftSource('p', draft));
    Object.assign(task, original);
  }
  await assert.rejects(refs.validateDraftSource('q', draft), NotFoundException);
  attempt.projectId = 'q'; await assert.rejects(refs.validateDraftSource('p', draft), BadRequestException); attempt.projectId = 'p';
  task.status = 'running'; attempt.status = 'running'; task.sceneId = 's';
  await refs.validateDraftSource('p', draft, true);
  await assert.rejects(refs.validateDraftSource('p', draft), BadRequestException);
});

test('MEM4.2 automatic trigger coalesces two local calls, skips active/latest, and retries only a new source', { timeout: 5000 }, async t => {
  const f = fixture(); t.after(() => { f.service.onModuleDestroy(); f.bus.onModuleDestroy(); });
  await Promise.all([f.service.triggerIfIdle('p', 'c'), f.service.triggerIfIdle('p', 'c')]);
  assert.equal(f.tables.generationTask.length, 1);
  await f.finish(f.tables.generationTask[0].id);
  await f.service.triggerIfIdle('p', 'c');
  assert.equal(f.tables.generationTask.length, 1, 'latest pending proposal skips');
  f.tables.generatedDraft[0].status = 'discarded';
  await f.service.triggerIfIdle('p', 'c');
  assert.equal(f.tables.generationTask.length, 1, 'same source replays persistent completed key');
  const original = f.context.preview;
  f.context.preview = async (p, dto) => {
    const context = await original(p, dto);
    context.payload.sourceVersionId = 'v2';
    context.payload.source.id = 'v2';
    return context;
  };
  await f.service.triggerIfIdle('p', 'c');
  assert.equal(f.tables.generationTask.length, 2);
  await f.finish(f.tables.generationTask[1].id);
  f.context.preview = async () => { throw new BadRequestException('no current source'); };
  await f.service.triggerIfIdle('p', 'other');
  assert.equal(f.tables.generationTask.length, 2);
  const taskQuery = f.queries.find(row => row.table === 'generationTask' && row.where.type === 'extractFacts')!;
  assert.deepEqual(taskQuery.where, { projectId: 'p', chapterId: 'c', type: 'extractFacts', status: { in: ['pending', 'running'] } });
  f.service.onModuleDestroy();
  await f.service.triggerIfIdle('p', 'c');
  assert.equal(f.tables.generationTask.length, 2);
});

test('MEM4.2 automatic task creation deduplicates across service instances through real progress locks', { timeout: 5000 }, async t => {
  const f = fixture(); t.after(() => f.bus.onModuleDestroy());
  const second = new MemoryExtractionService(f.context as any, f.drafts, f.execution, f.prisma as any, f.chapters);
  await Promise.all([f.service.triggerIfIdle('p', 'c'), second.triggerIfIdle('p', 'c')]);
  assert.equal(f.tables.generationTask.length, 1);
  await f.finish(f.tables.generationTask[0].id);
  assert.equal(f.providerCalls.length, 1);
  assert.ok(f.locks.some(lock => String(lock.values[0]).startsWith('generation:project:p:memory-extraction:')));
});

test('MEM4.2 three routes expose DTO and Generation imports Chapters without a reverse dependency', () => {
  assert.ok(new MemoryExtractionDto() instanceof MemoryExtractionDto);
  assert.equal(Reflect.getMetadata(PATH_METADATA, MemoryExtractionGenerationController), 'projects/:projectId/ai-drafts/generation');
  for (const [method, path] of [['extract', 'memory-extraction'], ['stream', 'memory-extraction/stream'], ['preview', 'memory-extraction/context']]) {
    const handler = (MemoryExtractionGenerationController.prototype as any)[method];
    assert.equal(Reflect.getMetadata(PATH_METADATA, handler), path);
    assert.equal(Reflect.getMetadata(METHOD_METADATA, handler), RequestMethod.POST);
  }
  assert.ok(Reflect.getMetadata('imports', GenerationModule).includes(ChaptersModule));
  assert.ok(!Reflect.getMetadata('imports', ChaptersModule).includes(GenerationModule));
  assert.ok(Reflect.getMetadata('controllers', GenerationModule).includes(MemoryExtractionGenerationController));
  assert.ok(Reflect.getMetadata('providers', GenerationModule).includes(MemoryExtractionService));
});

test('MEM4.2 lifecycle registers only one optional callback and teardown removes it', async t => {
  const f = fixture(); t.after(() => f.bus.onModuleDestroy());
  const calls: string[] = [];
  f.service.triggerIfIdle = async (p, c) => { calls.push(`${p}:${c}`); };
  f.service.onModuleInit();
  const callback = (f.chapters as any).summaryConfirmedCallback;
  assert.equal(typeof callback, 'function');
  await callback('p', 'c');
  assert.deepEqual(calls, ['p:c']);
  f.service.onModuleDestroy();
  assert.equal((f.chapters as any).summaryConfirmedCallback, undefined);
});

test('MEM4.2 automatic trigger skips same version chapter proposals but not an unrelated scene or task', async t => {
  const f = fixture(); t.after(() => f.bus.onModuleDestroy());
  await f.old('legacy-latest', { payload: { chapterId: 'c', sceneId: null, sourceVersionId: 'v1', operations: [] } });
  await f.service.triggerIfIdle('p', 'c');
  assert.equal(f.tables.generationTask.length, 0);
  f.tables.generatedDraft[0].payload.sceneId = 's';
  await f.prisma.generationTask.create({ data: { type: 'generateChapter', projectId: 'p', chapterId: 'c', status: 'running' } });
  await f.service.triggerIfIdle('p', 'c');
  assert.equal(f.tables.generationTask.length, 2);
  await f.finish(f.tables.generationTask[1].id);
});

test('MEM4.2 repair audit accepts optional scene chapter proposals and rejects forged proposal categories or chapter scope', async t => {
  const f = fixture(); t.after(() => f.bus.onModuleDestroy());
  const draft = await f.service.extract('p', { chapterId: 'c', sceneId: 's' }) as Row;
  assert.deepEqual(await f.trace.auditReferences('p'), []);
  const persisted = f.tables.generatedDraft.find(row => row.id === draft.id)!;
  for (const change of [
    { targetId: 's' }, { targetId: 'other' }, { targetId: null },
    { targetType: 'scene_version' }, { draftType: 'generateScene' },
  ]) {
    const original = structuredClone(persisted); Object.assign(persisted, change);
    assert.ok((await f.trace.auditReferences('p')).some(row => row.code === 'target_mismatch' && row.id === draft.id),
      `forged proposal ${JSON.stringify(change)}`);
    Object.assign(persisted, original);
  }
  const task = f.tables.generationTask[0];
  for (const chapterId of [null, '', 'missing', 'foreign-chapter']) {
    f.tables.chapter.push({ id: 'foreign-chapter', projectId: 'q', status: 'draft', deletedAt: null });
    const original = task.chapterId; task.chapterId = chapterId;
    persisted.targetId = chapterId;
    assert.ok((await f.trace.auditReferences('p')).some(row => row.code === 'target_mismatch' && row.id === draft.id),
      `invalid task chapter ${chapterId}`);
    task.chapterId = original; persisted.targetId = original;
  }
  assert.deepEqual(await f.trace.auditReferences('p'), []);
});

test('MEM4.2 repair audit detects scene-ID proposal forgery without relying on a clean audit first', async t => {
  const f = fixture(); t.after(() => f.bus.onModuleDestroy());
  const draft = await f.service.extract('p', { chapterId: 'c', sceneId: 's' }) as Row;
  f.tables.generatedDraft.find(row => row.id === draft.id)!.targetId = 's';
  assert.ok((await f.trace.auditReferences('p')).some(row => row.code === 'target_mismatch' && row.id === draft.id));
});

for (const sceneId of [undefined, 's']) {
  test(`MEM4.2 repair audit accepts ${sceneId ? 'scene' : 'chapter'} feedback source and rejects forged source categories`, async t => {
    const f = fixture(); t.after(() => f.bus.onModuleDestroy());
    const first = await f.service.extract('p', { chapterId: 'c', sceneId }) as Row;
    const second = await f.service.extract('p', { chapterId: 'c', sceneId, sourceDraftId: first.id, feedback: '更简洁' }) as Row;
    assert.equal(second.previousDraftId, first.id);
    assert.deepEqual(await f.trace.auditReferences('p'), []);
    const source = f.tables.generatedDraft.find(row => row.id === first.id)!;
    for (const change of [{ targetId: 's' }, { targetId: 'other' }, { targetType: 'chapter_summary' }, { draftType: 'summarizeChapter' }]) {
      const original = structuredClone(source); Object.assign(source, change);
      assert.ok((await f.trace.auditReferences('p')).some(row => row.code === 'target_mismatch'
        && row.id === second.sourceTaskId && row.field === 'sourceDraftId'), `forged source ${JSON.stringify(change)}`);
      Object.assign(source, original);
    }
    const task = f.tables.generationTask.find(row => row.id === second.sourceTaskId)!;
    for (const chapterId of [null, '', 'missing']) {
      const original = task.chapterId, targetId = source.targetId;
      task.chapterId = chapterId; source.targetId = chapterId;
      assert.ok((await f.trace.auditReferences('p')).some(row => row.code === 'target_mismatch'
        && row.id === task.id && row.field === 'sourceDraftId'), `invalid source chapter ${chapterId}`);
      task.chapterId = original; source.targetId = targetId;
    }
    source.projectId = 'q';
    assert.ok((await f.trace.auditReferences('p')).some(row => row.code === 'missing_reference'
      && row.id === task.id && row.field === 'sourceDraftId'), 'foreign source preserves historical missing reference');
    source.projectId = 'p';
    assert.deepEqual(await f.trace.auditReferences('p'), []);
  });
}

test('MEM4.2 repair audit preserves historical non-extraction scene target and missing project/attempt errors', async t => {
  const f = fixture(); t.after(() => f.bus.onModuleDestroy());
  const task = await f.prisma.generationTask.create({ data: { id: 'legacy-task', projectId: 'p', chapterId: 'c', sceneId: 's', type: 'generateScene', status: 'succeeded' } });
  await f.prisma.generationTaskAttempt.create({ data: { id: 'legacy-attempt', projectId: 'p', taskId: task.id, status: 'succeeded' } });
  const draft = await f.prisma.generatedDraft.create({ data: { id: 'legacy-draft', projectId: 'p',
    targetType: 'scene_version', targetId: 's', draftType: 'generateScene', sourceTaskId: task.id, sourceAttemptId: 'legacy-attempt' } });
  assert.deepEqual((await f.trace.auditReferences('p')).filter(row => row.code !== 'legacy_incomplete'), []);
  draft.targetId = 'c';
  assert.ok((await f.trace.auditReferences('p')).some(row => row.code === 'target_mismatch' && row.id === draft.id));
  draft.targetId = 's'; task.projectId = 'q';
  assert.ok((await f.trace.auditReferences('p')).some(row => row.code === 'project_mismatch' && row.id === draft.id && row.field === 'sourceTaskId'));
  task.projectId = 'p'; draft.sourceAttemptId = 'missing';
  assert.ok((await f.trace.auditReferences('p')).some(row => row.code === 'missing_reference' && row.id === draft.id && row.field === 'sourceAttemptId'));
});

if (process.env.MEM42_TEST_DATABASE_URL) test('MEM4.2 owned PostgreSQL proves real Context pipeline, multi-instance request locking and atomic supersession', { timeout: 30000 }, async t => {
  const url = new URL(process.env.MEM42_TEST_DATABASE_URL!);
  assert.equal(url.hostname, '127.0.0.1');
  assert.ok(Number(url.port) > 49000);
  assert.equal(url.pathname, '/mem42_owned');
  const first = new PrismaClient({ datasourceUrl: url.toString() });
  const second = new PrismaClient({ datasourceUrl: url.toString() });
  const project = await first.project.create({ data: { title: 'MEM42 owned probe' } });
  const chapter = await first.chapter.create({ data: { projectId: project.id, title: '章', orderIndex: 1 } });
  const version = await first.chapterVersion.create({ data: { chapterId: chapter.id, content: '船长是林砚的父亲' } });
  await first.chapter.update({ where: { id: chapter.id }, data: { currentVersionId: version.id } });
  const provider = await first.lLMProvider.create({ data: { projectId: project.id, name: 'MEM42 fixture', type: 'mock', model: 'mock' } });
  const buses: GenerationProgressBus<GenerationProgress>[] = [];
  t.after(async () => {
    buses.forEach(bus => bus.onModuleDestroy());
    await first.project.delete({ where: { id: project.id } });
    await Promise.all([first.$disconnect(), second.$disconnect()]);
  });
  let calls = 0;
  let hook: () => Promise<void> = async () => undefined;
  let text = raw;
  function create(client: PrismaClient) {
    const context = new ContextBuilderService(client as any);
    const drafts = new AiDraftsService(client as any);
    const prompts = new PromptsService(client as any);
    const bus = new GenerationProgressBus<GenerationProgress>(); buses.push(bus);
    const progress = new GenerationProgressService(client as any, undefined, drafts, bus);
    const providers = {
      prepareTextGeneration: async () => {
        calls++;
        return { providerId: provider.id, config: { model: 'mock' },
          execute: async () => { await hook(); return { text, finishReason: 'stop' }; },
          async *stream() { await hook(); yield { type: 'delta', text }; yield { type: 'done', finishReason: 'stop' }; } };
      },
    };
    const execution = new TracedGenerationExecutionService(client as any, context, drafts, providers as any, prompts, undefined, progress);
    const chapters = new ChaptersService(client as any);
    return { context, progress, service: new MemoryExtractionService(context, drafts, execution, client as any, chapters), trace: new GenerationTraceService(client as any) };
  }
  const a = create(first), b = create(second);
  const terminal = async (progress: GenerationProgressService, taskId: string) => {
    const stream = await progress.stream(project.id, taskId);
    return new Promise<GenerationProgress>((resolve, reject) => stream.subscribe({
      next(state) { if (['succeeded', 'failed', 'canceled'].includes(state.status)) resolve(state); }, error: reject,
    }));
  };
  const old = await first.generatedDraft.create({ data: { projectId: project.id, targetType: 'memory_proposal',
    targetId: chapter.id, draftType: 'extractFacts', payload: { operations: [] } } });
  await Promise.all([a.service.triggerIfIdle(project.id, chapter.id), b.service.triggerIfIdle(project.id, chapter.id)]);
  const tasks = await first.generationTask.findMany({ where: { projectId: project.id, type: 'extractFacts' } });
  assert.equal(tasks.length, 1, 'advisory request lock and unique key create one task across clients');
  assert.equal((await Promise.race([terminal(a.progress, tasks[0].id), terminal(b.progress, tasks[0].id)])).status, 'succeeded');
  assert.equal(calls, 1);
  assert.equal((await first.generatedDraft.findUniqueOrThrow({ where: { id: old.id } })).status, 'superseded');
  const trace = await a.trace.getTrace(project.id, tasks[0].id, true);
  assert.deepEqual(trace.warnings, []);
  assert.equal((trace.drafts[0] as any).payload.sourceVersionId, version.id);
  assert.equal((trace.input.contextSnapshot as any).payload.source.content, '船长是林砚的父亲');
  assert.equal((await first.generationTaskAttempt.findFirstOrThrow({ where: { taskId: tasks[0].id } })).rawOutputText, raw);
  await Promise.all([a.service.triggerIfIdle(project.id, chapter.id), b.service.triggerIfIdle(project.id, chapter.id)]);
  assert.equal(await first.generationTask.count({ where: { projectId: project.id } }), 1);
  const pending = await first.generatedDraft.findFirstOrThrow({ where: { sourceTaskId: tasks[0].id } });
  text = '{"operations":';
  await assert.rejects(a.service.extract(project.id, { chapterId: chapter.id }), (error: any) => error.getStatus() === 400);
  assert.equal((await first.generatedDraft.findUniqueOrThrow({ where: { id: pending.id } })).status, 'pending');
  text = raw;
  hook = async () => { await second.generatedDraft.update({ where: { id: pending.id }, data: { textPreview: '作者的新编辑' } }); };
  await assert.rejects(a.service.extract(project.id, { chapterId: chapter.id }), (error: any) => error.getStatus() === 409);
  assert.equal((await first.generatedDraft.findUniqueOrThrow({ where: { id: pending.id } })).status, 'pending');
  assert.equal(await first.generatedDraft.count({ where: { projectId: project.id } }), 2, 'failed publication rolls back all new rows and supersession');
  hook = async () => undefined;
  const next = await first.chapterVersion.create({ data: { chapterId: chapter.id, content: '父子身份已公开' } });
  await first.chapter.update({ where: { id: chapter.id }, data: { currentVersionId: next.id } });
  await Promise.all([a.service.triggerIfIdle(project.id, chapter.id), b.service.triggerIfIdle(project.id, chapter.id)]);
  const latest = await first.generationTask.findFirstOrThrow({ where: { projectId: project.id, requestKey: { not: null }, id: { not: tasks[0].id } } });
  assert.equal((await Promise.race([terminal(a.progress, latest.id), terminal(b.progress, latest.id)])).status, 'succeeded');
  assert.notEqual(latest.requestKey, tasks[0].requestKey);
  assert.equal((await first.generatedDraft.findUniqueOrThrow({ where: { id: pending.id } })).status, 'superseded');
  const empty = await first.chapter.create({ data: { projectId: project.id, title: '摘要来源', orderIndex: 2 } });
  await assert.rejects(a.service.preview(project.id, { chapterId: empty.id }), BadRequestException);
  const summary = await first.chapterSummary.create({ data: { projectId: project.id, chapterId: empty.id, summary: '身份已公开', canonStatus: 'confirmed' } });
  const summaryDraft = await a.service.extract(project.id, { chapterId: empty.id }) as any;
  assert.equal(summaryDraft.payload.sourceVersionId, null);
  assert.equal(summaryDraft.generationMetadata.extractionSource.id, summary.id);
  assert.equal(summaryDraft.generationMetadata.extractionSource.sourceType, 'chapter_summary');
  const scene = await first.scene.create({ data: { projectId: project.id, chapterId: empty.id } });
  await first.sceneVersion.create({ data: { projectId: project.id, sceneId: scene.id, chapterId: empty.id, content: '船長现身' } });
  await assert.rejects(a.service.preview(project.id, { chapterId: chapter.id, sceneId: scene.id }), BadRequestException);
  console.log(`MEM42 owned PostgreSQL: tasks=${await first.generationTask.count({ where: { projectId: project.id } })}, providers=${calls}, current=${next.id}`);
});
