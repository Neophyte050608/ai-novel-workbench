import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { AiDraftsService } from './ai-drafts.service';
import { ScenesService } from '../scenes/scenes.service';
import { parseScenePlanOutput, parseScenePartialEditOutput } from '../generation/scene-writing-output';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { SceneWritingGenerationService } from '../generation/scene-writing-generation.service';
import { PrismaClient, Prisma } from '@prisma/client';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { GenerationProgressBus } from '../generation/generation-progress-bus';
import { GenerationProgressService, type GenerationProgress } from '../generation/generation-progress.service';
import { TracedGenerationExecutionService } from '../generation/traced-generation-execution.service';
import { PromptsService } from '../prompts/prompts.service';
import { GenerationTraceService } from '../generation/generation-trace.service';

function scenePlanApplyFixture(failFinalWrite = false) {
  const now = new Date();
  const state: any = {
    project: { id: 'p', deletedAt: null },
    chapter: { id: 'ch', projectId: 'p', status: 'draft', deletedAt: null },
    scene: { id: 's', projectId: 'p', chapterId: 'ch', orderIndex: 0, currentPlanId: 'old', currentVersionId: 'v', deletedAt: null, canonStatus: 'draft' },
    plans: [{ id: 'old', projectId: 'p', chapterId: 'ch', sceneId: 's', title: '作者原计划', constraints: { author: '不可覆盖' }, canonStatus: 'draft', deletedAt: null }],
    versions: [{ id: 'v', projectId: 'p', chapterId: 'ch', sceneId: 's', content: '作者已写的正文', deletedAt: null }],
    task: { id: 't', projectId: 'p', chapterId: 'ch', sceneId: 's', type: 'generateScenePlan', status: 'running', inputFrozenAt: now },
    attempt: { id: 'a', projectId: 'p', taskId: 't', status: 'running' },
    drafts: [],
  };
  const match = (row: any, where: any) => Object.entries(where).every(([key, value]) => value === undefined || row[key] === value);
  const prisma: any = {
    project: { findFirst: async ({ where }: any) => match(state.project, where) ? state.project : null },
    chapter: { findFirst: async ({ where }: any) => match(state.chapter, where) ? state.chapter : null },
    scene: {
      findFirst: async ({ where }: any) => match(state.scene, where) ? state.scene : null,
      update: async ({ data }: any) => Object.assign(state.scene, data),
    },
    scenePlan: {
      findFirst: async ({ where }: any) => state.plans.find((row: any) => match(row, where)) ?? null,
      create: async ({ data }: any) => {
        const row = { id: `plan-${state.plans.length}`, createdAt: now, updatedAt: now, deletedAt: null, ...data };
        state.plans.push(row);
        return row;
      },
    },
    sceneVersion: { findFirst: async ({ where }: any) => state.versions.find((row: any) => match(row, where)) ?? null },
    generationTask: { findFirst: async ({ where }: any) => match(state.task, where) ? state.task : null },
    generationTaskAttempt: { findFirst: async ({ where }: any) => match(state.attempt, where) ? state.attempt : null },
    generatedDraft: {
      findFirst: async ({ where }: any) => state.drafts.find((row: any) => match(row, where)) ?? null,
      create: async ({ data }: any) => {
        const row = { id: `draft-${state.drafts.length}`, deletedAt: null, ...data };
        state.drafts.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        if (failFinalWrite) throw new Error('injected scene plan final write failure');
        return Object.assign(state.drafts.find((row: any) => match(row, where)), data);
      },
    },
    $queryRaw: async (query: any) => query.strings?.join('').includes('FROM "Scene" s WHERE')
      ? [{ scene: { ...state.scene }, plan: state.plans.find((row: any) => row.id === state.scene.currentPlanId),
        version: null, summary: null, handoff: null }] : [{ id: 'd' }],
    $transaction: async (fn: any) => {
      const saved = structuredClone(state);
      try { return await fn(prisma); } catch (error) { Object.assign(state, saved); throw error; }
    },
  };
  return { state, prisma, service: new AiDraftsService(prisma) };
}

function partialApplyFixture(content = ' \n前😀  原文\n后文 \n', failFinalWrite = false) {
  const f = scenePlanApplyFixture(failFinalWrite);
  f.state.versions[0].content = content;
  f.prisma.sceneVersion.create = async ({ data }: any) => {
    const row = { id: `version-${f.state.versions.length}`, deletedAt: null, ...data };
    f.state.versions.push(row);
    return row;
  };
  f.state.task.type = 'generateScene';
  return f;
}

test('partial apply creates immutable versions with exact whitespace and UTF16 anchors, activation and idempotency', async () => {
  for (const mode of ['continue', 'rewrite_selection', 'expand_selection', 'condense_selection']) {
    for (const activate of [false, true]) {
      const { state, service, prisma } = partialApplyFixture();
      const content = state.versions[0].content;
      const startOffset = 3, endOffset = mode === 'continue' ? 3 : 11;
      const selection = { mode, baseVersionId: 'v', startOffset, endOffset, selectedText: content.slice(startOffset, endOffset) };
      const output = parseScenePartialEditOutput('林砚抬眼望向楼梯，听清那人踏上台阶的脚步声，随即退入暗处。', { selection });
      state.task.status = state.attempt.status = 'running';
      const [draft] = await service.publishGenerationOutputs(prisma, { projectId: 'p', taskId: 't', attemptId: 'a' },
        [{ targetType: 'scene_version', targetId: 's', draftType: 'generateScene', payload: { ...output.payload, wordCount: 9999 }, metadata: output.metadata }]);
      assert.equal(draft.status, 'pending');
      assert.equal(state.versions.length, 1);
      state.task.status = state.attempt.status = 'succeeded';
      const before = structuredClone(state.versions[0]);
      const applied = await service.applyDraft('p', draft.id, { activate });
      assert.equal(state.versions.length, 2);
      const next = state.versions[1];
      assert.equal(next.content, content.slice(0, startOffset) + output.payload.replacementText + content.slice(endOffset));
      assert.equal(next.wordCount, next.content.replace(/\s+/g, '').length);
      assert.equal(next.basedOnVersionId, 'v');
      assert.equal(next.sourceType, 'generated_draft');
      assert.equal(next.sourceId, draft.id);
      assert.equal(next.source, 'ai');
      assert.deepEqual(state.versions[0], before);
      assert.equal(state.scene.currentVersionId, activate ? next.id : 'v');
      assert.equal(applied.appliedTargetId, next.id);
      const repeated = await service.applyDraft('p', draft.id, { activate });
      assert.equal(repeated.appliedTargetId, next.id);
      assert.equal(state.versions.length, 2);
    }
  }
});

test('partial apply rejects malformed flags, payloads and drift without falling back to whole text', async () => {
  const base = {
    partialEdit: true, mode: 'rewrite_selection', baseVersionId: 'v', startOffset: 3, endOffset: 11,
    originalText: '😀  原文\n后', replacementText: '文'.repeat(20), changeSummary: '调整', wordCount: 20,
  };
  for (const patch of [
    { partialEdit: false, content: '全文回退不可发生' }, { partialEdit: 'true', content: '全文回退不可发生' },
    { partialEdit: undefined, replacementText: '文'.repeat(20), content: '全文回退不可发生' },
    { mode: 'invalid' }, { baseVersionId: '' }, { originalText: {} }, { replacementText: {} },
    { replacementText: '' }, { changeSummary: {} }, { wordCount: '20' },
    { startOffset: -1 }, { startOffset: 0.1 }, { endOffset: Number.MAX_SAFE_INTEGER + 1 },
    { endOffset: 2 }, { mode: 'continue' }, { endOffset: 3, originalText: '' },
  ]) {
    const { service, state } = partialApplyFixture();
    const payload: any = { ...base, ...patch };
    for (const key of Object.keys(payload)) if (payload[key] === undefined) delete payload[key];
    const draft = await service.createDraft('p', { targetType: 'scene_version', targetId: 's', draftType: 'manual', payload });
    const before = structuredClone(state);
    await assert.rejects(() => service.applyDraft('p', draft.id, { activate: true }), BadRequestException);
    assert.deepEqual(state, before);
  }
  for (const patch of [{ baseVersionId: 'other' }, { originalText: '漂移' }, { endOffset: 999 }]) {
    const { service, state } = partialApplyFixture();
    const draft = await service.createDraft('p', { targetType: 'scene_version', targetId: 's', draftType: 'manual', payload: { ...base, ...patch } });
    const before = structuredClone(state);
    await assert.rejects(() => service.applyDraft('p', draft.id, { activate: true }), ConflictException);
    assert.deepEqual(state, before);
  }
});

test('partial apply inserts at first and last UTF16 cursor and accepts the five-unit condense minimum', async () => {
  for (const atEnd of [false, true]) {
    const { service, state } = partialApplyFixture();
    const content = state.versions[0].content;
    const offset = atEnd ? content.length : 0;
    const replacementText = '文'.repeat(20);
    const draft = await service.createDraft('p', { targetType: 'scene_version', targetId: 's', draftType: 'manual',
      payload: { partialEdit: true, mode: 'continue', baseVersionId: 'v', startOffset: offset, endOffset: offset,
        originalText: '', replacementText, changeSummary: '插入', wordCount: 1 } });
    await service.applyDraft('p', draft.id);
    assert.equal(state.versions[1].content, content.slice(0, offset) + replacementText + content.slice(offset));
  }
  const { service, state } = partialApplyFixture();
  const originalText = state.versions[0].content.slice(3, 11);
  const draft = await service.createDraft('p', { targetType: 'scene_version', targetId: 's', draftType: 'manual',
    payload: { partialEdit: true, mode: 'condense_selection', baseVersionId: 'v', startOffset: 3, endOffset: 11,
      originalText, replacementText: '雨落灯熄灭', changeSummary: '精简', wordCount: 1 } });
  await service.applyDraft('p', draft.id);
  assert.ok(state.versions[1].content.includes('雨落灯熄灭'));
});

test('real Scenes trims manual content and rejects forged provenance while preserving full draft apply', async () => {
  const { service, state, prisma } = partialApplyFixture();
  const scenes = new ScenesService(prisma);
  const content = ' \n手动正文 \n';
  const manual = await scenes.createVersion('p', 's', { content });
  assert.equal(manual.content, content.trim());
  await assert.rejects(() => scenes.createVersion('p', 's', { content, sourceType: 'generated_draft', sourceId: 'fake' }), /generated provenance/);
  await assert.rejects(() => scenes.withClient(prisma).createVersion('p', 's', { content, sourceType: 'generated_draft', sourceId: 'fake' }), /generated provenance/);
  const draft = await service.createDraft('p', { targetType: 'scene_version', targetId: 's', draftType: 'manual', payload: { content } });
  await service.applyDraft('p', draft.id);
  assert.equal(state.versions[2].content, content.trim());
});

if (process.env.Q43_TEST_DATABASE_URL) test('owned PostgreSQL proves partial traced publication, row lock drift, concurrent acceptance and actual final-write rollback', { timeout: 30000 }, async (t) => {
  const url = new URL(process.env.Q43_TEST_DATABASE_URL!);
  assert.equal(url.hostname, '127.0.0.1');
  assert.ok(Number(url.port) > 49000 && ![55441, 55432].includes(Number(url.port)));
  assert.match(url.pathname, /^\/q43_owned_[a-z0-9_]+$/);
  const prisma = new PrismaClient({ datasourceUrl: url.toString() });
  const client = prisma as unknown as PrismaService;
  const project = await prisma.project.create({ data: { title: 'Q43 owned integration' } });
  let foreignProjectId: string | undefined;
  t.after(async () => {
    if (foreignProjectId) await prisma.project.delete({ where: { id: foreignProjectId } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.$disconnect();
  });
  const chapter = await prisma.chapter.create({ data: { projectId: project.id, title: 'Q43 chapter' } });
  const scene = await prisma.scene.create({ data: { projectId: project.id, chapterId: chapter.id } });
  const providerRow = await prisma.lLMProvider.create({ data: { projectId: project.id, name: 'Q43 mock', type: 'mock', model: 'mock' } });
  // Seed whitespace via the existing formal Prisma client; all applied versions use real services.
  const content = ' \n前😀  原文\n后文 \n';
  const base = await prisma.sceneVersion.create({ data: { projectId: project.id, chapterId: chapter.id, sceneId: scene.id, content, wordCount: 10 } });
  await prisma.scene.update({ where: { id: scene.id }, data: { currentVersionId: base.id } });
  const drafts = new AiDraftsService(client);
  const scenes = new ScenesService(client);
  const context = new ContextBuilderService(client);
  const bus = new GenerationProgressBus<GenerationProgress>();
  t.after(() => bus.onModuleDestroy());
  const progress = new GenerationProgressService(client, undefined, drafts, bus);
  const prose = '林砚抬眼望向楼梯，听清那人踏上台阶的脚步声，随即退入暗处。';
  const raw = `${prose}\n<<<CHANGE_SUMMARY>>>\n局部调整`;
  const provider = {
    async prepareTextGeneration(_project: string, input: any) {
      return { providerId: providerRow.id, config: { model: 'mock', temperature: input.temperature, maxTokens: input.maxTokens },
        async execute() { return { text: raw, finishReason: 'stop' }; } };
    },
  };
  const execution = new TracedGenerationExecutionService(client, context, drafts, provider as any, new PromptsService(client), undefined, progress);
  const generation = new SceneWritingGenerationService(context, drafts, execution);
  const selection = { baseVersionId: base.id, startOffset: 3, endOffset: 11, selectedText: content.slice(3, 11) };
  const input = { sceneId: scene.id, mode: 'rewrite_selection' as const, selection };
  const noTask = async (body: any, exception: any) => {
    const beforeTasks = await prisma.generationTask.count({ where: { projectId: project.id } });
    const beforeDrafts = await prisma.generatedDraft.count({ where: { projectId: project.id } });
    await assert.rejects(() => generation.partialEditSceneVersion(project.id, body), exception);
    assert.equal(await prisma.generationTask.count({ where: { projectId: project.id } }), beforeTasks);
    assert.equal(await prisma.generatedDraft.count({ where: { projectId: project.id } }), beforeDrafts);
  };
  const foreign = await prisma.project.create({ data: { title: 'Q43 foreign owner' } });
  foreignProjectId = foreign.id;
  const foreignChapter = await prisma.chapter.create({ data: { projectId: foreign.id, title: 'Foreign chapter' } });
  const foreignScene = await prisma.scene.create({ data: { projectId: foreign.id, chapterId: foreignChapter.id } });
  const foreignVersion = await prisma.sceneVersion.create({ data: { projectId: foreign.id, chapterId: foreignChapter.id, sceneId: foreignScene.id, content } });
  await noTask({ ...input, sceneId: foreignScene.id }, Error);
  await noTask({ ...input, chapterId: foreignChapter.id }, BadRequestException);
  for (const patch of [
    { baseVersionId: foreignVersion.id }, { baseVersionId: 'missing' }, { selectedText: '漂移' }, { endOffset: 999 },
  ]) await noTask({ ...input, selection: { ...selection, ...patch } }, ConflictException);
  await prisma.scene.update({ where: { id: scene.id }, data: { currentVersionId: null } });
  await noTask(input, ConflictException);
  await prisma.scene.update({ where: { id: scene.id }, data: { currentVersionId: base.id, canonStatus: 'archived' } });
  await noTask(input, Error);
  await prisma.scene.update({ where: { id: scene.id }, data: { canonStatus: 'draft', deletedAt: new Date() } });
  await noTask(input, Error);
  await prisma.scene.update({ where: { id: scene.id }, data: { deletedAt: null } });
  await prisma.chapter.update({ where: { id: chapter.id }, data: { status: 'archived' } });
  await noTask(input, Error);
  await prisma.chapter.update({ where: { id: chapter.id }, data: { status: 'draft', deletedAt: new Date() } });
  await noTask(input, Error);
  await prisma.chapter.update({ where: { id: chapter.id }, data: { deletedAt: null } });
  await prisma.sceneVersion.update({ where: { id: base.id }, data: { deletedAt: new Date() } });
  await noTask(input, ConflictException);
  await prisma.sceneVersion.update({ where: { id: base.id }, data: { deletedAt: null } });
  const baselineBeforeGeneration = await scenes.getVersion(project.id, base.id);
  const draft = await generation.partialEditSceneVersion(project.id, { sceneId: scene.id, mode: 'rewrite_selection', selection }) as any;
  assert.equal(draft.status, 'pending');
  const task = await prisma.generationTask.findUniqueOrThrow({ where: { id: draft.sourceTaskId } });
  const attempt = await prisma.generationTaskAttempt.findUniqueOrThrow({ where: { id: draft.sourceAttemptId } });
  assert.equal(task.status, 'succeeded');
  assert.ok(task.inputFrozenAt && task.promptVersionId && task.contextSnapshotId);
  assert.equal(attempt.status, 'succeeded');
  assert.equal(attempt.rawOutputText, raw);
  const trace = await new GenerationTraceService(client).getTrace(project.id, task.id, true);
  assert.deepEqual(trace.warnings, []);
  assert.equal((trace.input.contextSnapshot as any).payload.selection.selectedText, selection.selectedText);
  assert.equal(trace.input.promptRender!.renderedHash, attempt.requestHash);
  assert.equal((trace.attempts[0] as any).rawOutputText, raw);
  assert.equal((trace.drafts[0] as any).payload.partialEdit, true);
  assert.equal(await prisma.sceneVersion.count({ where: { sceneId: scene.id } }), 1);
  const applied = await drafts.applyDraft(project.id, draft.id, { activate: false });
  const next = await scenes.getVersion(project.id, applied.appliedTargetId!);
  assert.equal(next.content, content.slice(0, 3) + prose + content.slice(11));
  assert.equal(next.basedOnVersionId, base.id);
  assert.equal(next.sourceType, 'generated_draft');
  assert.equal(next.sourceId, draft.id);
  assert.equal(next.wordCount, next.content.replace(/\s+/g, '').length);
  assert.equal((await scenes.getScene(project.id, scene.id)).currentVersionId, base.id);
  assert.deepEqual(await scenes.getVersion(project.id, base.id), baselineBeforeGeneration);
  assert.equal((await drafts.applyDraft(project.id, draft.id, { activate: true })).appliedTargetId, next.id);
  assert.equal((await scenes.getScene(project.id, scene.id)).currentVersionId, base.id);

  const output = parseScenePartialEditOutput(raw, { selection: { ...selection, mode: 'rewrite_selection' } });
  const create = () => drafts.createDraft(project.id, { targetType: 'scene_version', targetId: scene.id, draftType: 'manual', payload: output.payload });
  const boundaryDraft = await create();
  for (const patch of [{ currentVersionId: null }, { currentVersionId: foreignVersion.id }]) {
    await prisma.scene.update({ where: { id: scene.id }, data: patch });
    await assert.rejects(() => drafts.applyDraft(project.id, boundaryDraft.id), ConflictException);
  }
  await prisma.scene.update({ where: { id: scene.id }, data: { currentVersionId: base.id } });
  await prisma.sceneVersion.update({ where: { id: base.id }, data: { deletedAt: new Date() } });
  await assert.rejects(() => drafts.applyDraft(project.id, boundaryDraft.id), ConflictException);
  await prisma.sceneVersion.update({ where: { id: base.id }, data: { deletedAt: null } });
  for (const patch of [{ canonStatus: 'archived' as const }, { deletedAt: new Date() }]) {
    await prisma.scene.update({ where: { id: scene.id }, data: patch });
    await assert.rejects(() => drafts.applyDraft(project.id, boundaryDraft.id), BadRequestException);
    await prisma.scene.update({ where: { id: scene.id }, data: { canonStatus: 'draft', deletedAt: null } });
  }
  for (const patch of [{ status: 'archived' as const }, { deletedAt: new Date() }]) {
    await prisma.chapter.update({ where: { id: chapter.id }, data: patch });
    await assert.rejects(() => drafts.applyDraft(project.id, boundaryDraft.id), BadRequestException);
    await prisma.chapter.update({ where: { id: chapter.id }, data: { status: 'draft', deletedAt: null } });
  }
  assert.equal((await drafts.getDraft(project.id, boundaryDraft.id)).status, 'pending');
  const waitingDraft = await create();
  let locked!: () => void, release!: () => void;
  const gotLock = new Promise<void>((resolve) => { locked = resolve; });
  const unlock = new Promise<void>((resolve) => { release = resolve; });
  const switchBase = prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM "Scene" WHERE id = ${scene.id} FOR UPDATE`);
    await tx.scene.update({ where: { id: scene.id }, data: { currentVersionId: next.id } });
    locked();
    await unlock;
  }, { timeout: 10000 });
  await gotLock;
  const waiting = drafts.applyDraft(project.id, waitingDraft.id, { activate: true });
  const rejection = assert.rejects(waiting, ConflictException);
  let observedWait = false;
  try {
    for (let i = 0; i < 100; i++) {
      const waits = await prisma.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`SELECT count(*) AS count FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%Scene%'`);
      if (Number(waits[0].count) > 0) { observedWait = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  } finally { release(); }
  await switchBase;
  await rejection;
  assert.ok(observedWait, 'actual PostgreSQL row lock wait must be observed');
  assert.equal((await drafts.getDraft(project.id, waitingDraft.id)).status, 'pending');
  assert.equal(await prisma.sceneVersion.count({ where: { sceneId: scene.id } }), 2);

  await prisma.scene.update({ where: { id: scene.id }, data: { currentVersionId: base.id } });
  const concurrent = await Promise.all([create(), create()]);
  const accepted = await Promise.allSettled(concurrent.map((row) => drafts.applyDraft(project.id, row.id, { activate: true })));
  assert.equal(accepted.filter((row) => row.status === 'fulfilled').length, 1);
  const rejected = accepted.find((row) => row.status === 'rejected') as PromiseRejectedResult;
  assert.ok(rejected.reason instanceof ConflictException);
  assert.equal(await prisma.sceneVersion.count({ where: { sceneId: scene.id } }), 3);
  assert.equal((await scenes.getVersion(project.id, base.id)).content, content);

  await prisma.scene.update({ where: { id: scene.id }, data: { currentVersionId: base.id } });
  const failing = await create();
  let actualAppliedWrite = false;
  const failingClient = prisma.$extends({
    query: { generatedDraft: { async update({ args, query }) {
      const result = await query(args);
      if (args.where.id === failing.id && result.status === 'applied') {
        actualAppliedWrite = true;
        throw new Error('Q43 actual final draft write then throw');
      }
      return result;
    } } },
  });
  const beforeVersions = await prisma.sceneVersion.findMany({ where: { sceneId: scene.id }, orderBy: { id: 'asc' } });
  const beforeScene = await scenes.getScene(project.id, scene.id);
  const beforeDraft = await drafts.getDraft(project.id, failing.id);
  await assert.rejects(() => new AiDraftsService(failingClient as unknown as PrismaService).applyDraft(project.id, failing.id, { activate: true }), /actual final draft write then throw/);
  assert.ok(actualAppliedWrite);
  assert.deepEqual(await prisma.sceneVersion.findMany({ where: { sceneId: scene.id }, orderBy: { id: 'asc' } }), beforeVersions);
  assert.deepEqual(await scenes.getScene(project.id, scene.id), beforeScene);
  assert.deepEqual(await drafts.getDraft(project.id, failing.id), beforeDraft);
  const sameDraft = await create();
  const duplicateAccepts = await Promise.all([drafts.applyDraft(project.id, sameDraft.id, { activate: true }),
    drafts.applyDraft(project.id, sameDraft.id, { activate: true })]);
  assert.equal(duplicateAccepts[0].appliedTargetId, duplicateAccepts[1].appliedTargetId);
  assert.equal(await prisma.sceneVersion.count({ where: { sceneId: scene.id } }), beforeVersions.length + 1);
  console.log('Q43 PostgreSQL evidence: traced task/attempt/pending, exact prefix/suffix, basedOn/source, activate:false, same-draft replay, observed row-lock wait then 409, two-draft one winner, actual applied-write then throw full rollback');
});

test('parsed scene beat draft stays pending until real apply creates a separate plan and next writing brief', async () => {
  const { state, prisma, service } = scenePlanApplyFixture();
  const original = structuredClone({ plan: state.plans[0], versions: state.versions });
  const output = parseScenePlanOutput(JSON.stringify({ goal: '查账', beats: [
    { summary: '  打开货栈  ', emotionShift: '警惕→犹疑', wordShare: 'short' },
    { summary: '追问守卫', emotionShift: '犹疑→决断', wordShare: 'long' },
  ] }), { request: { userGuidance: '承接上一场' } });
  const payload = { ...output.payload, constraints: { ...(output.payload.constraints as object), authorNote: '保留对白 $&' } };
  const [draft] = await service.publishGenerationOutputs(prisma, { projectId: 'p', taskId: 't', attemptId: 'a' },
    [{ targetType: 'scene_plan', targetId: 's', draftType: 'generateScenePlan', payload, metadata: output.metadata }]);
  assert.equal(draft.status, 'pending');
  assert.equal(draft.sourceTaskId, 't');
  assert.equal(draft.sourceAttemptId, 'a');
  assert.equal(draft.outputIndex, 0);
  assert.deepEqual(draft.generationMetadata, output.metadata);
  assert.equal(state.plans.length, 1);
  assert.equal(state.scene.currentPlanId, 'old');
  state.task.status = state.attempt.status = 'succeeded';
  await service.applyDraft('p', draft.id, { activate: false });
  const created = state.plans[1];
  assert.equal(created.canonStatus, 'draft');
  assert.equal(created.sourceType, 'generated_draft');
  assert.equal(created.sourceId, draft.id);
  assert.deepEqual(created.constraints, payload.constraints);
  assert.equal(draft.status, 'applied');
  assert.equal(draft.sourceTaskId, 't');
  assert.equal(draft.sourceAttemptId, 'a');
  assert.deepEqual(draft.generationMetadata, output.metadata);
  assert.equal(draft.appliedTargetId, created.id);
  assert.equal(state.scene.currentPlanId, 'old');
  const selected = await service.createDraft('p', { targetType: 'scene_plan', targetId: 's', draftType: 'manual', payload });
  await service.applyDraft('p', selected.id, { activate: true });
  assert.equal(state.scene.currentPlanId, state.plans[2].id);
  const scenes = new ScenesService(prisma);
  const owner = { listForContext: async () => [], listSelectedForContext: async () => [], listNameDirectoryForContext: async () => [],
    listLatestStatesAsOfChapterForContext: async () => [] };
  const chapters = { verifyProjectForChapterContext: async () => ({ ...state.project }),
    getChapter: async () => state.chapter, listPreviousConfirmedSummaries: async () => [],
    listCurrentVersionsForContext: async () => new Map() };
  const context = new ContextBuilderService(prisma, {} as any,
    { findChapterPlanForContext: async () => null, listEarlierVolumeSummariesForContext: async () => [] } as any, chapters as any, scenes, service,
    owner as any, owner as any, owner as any, owner as any, owner as any, owner as any, owner as any, owner as any,
    { listConfirmedForContextByEntities: async () => [] } as any);
  let input: any;
  const generation = new SceneWritingGenerationService(context, service, {
    execute: async (prepared: any) => { input = prepared; return prepared; },
  } as any);
  await generation.generateSceneVersion('p', { sceneId: 's', mode: 'draft' });
  const [system, user] = input.messages;
  assert.deepEqual(input.payload.scenePlan.constraints, state.plans[2].constraints);
  assert.deepEqual(input.context.payload, input.payload);
  assert.ok(input.context.sourceRefs.some((ref: any) => ref.type === 'scene_plan' && ref.id === state.plans[2].id));
  assert.ok(user.content.includes('打开货栈'));
  assert.ok(user.content.indexOf('打开货栈') < user.content.indexOf('追问守卫'));
  for (const text of ['警惕→犹疑', '犹疑→决断', 'short', 'long', '保留对白 $&']) assert.ok(user.content.includes(text), text);
  assert.doesNotMatch(system.content, /打开货栈|追问守卫|保留对白/);
  assert.deepEqual(state.plans[0], original.plan);
  assert.deepEqual(state.versions, original.versions);
  assert.equal(state.scene.currentVersionId, 'v');
  state.task.status = state.attempt.status = 'running';
  const before = structuredClone(state);
  await assert.rejects(() => service.publishGenerationOutputs(prisma, { projectId: 'p', taskId: 't', attemptId: 'a' },
    [{ targetType: 'scene_plan', targetId: 'foreign', draftType: 'generateScenePlan', payload }]), /target does not match/);
  assert.deepEqual(state, before);
});

test('real scene plan apply rejects edited malformed beats and rolls back plan plus activation on final failure', async () => {
  for (const failFinalWrite of [false, true]) {
    const { state, service } = scenePlanApplyFixture(failFinalWrite);
    const beats = failFinalWrite ? [{ summary: '开门' }] : [{ summary: ' ', wordShare: 'huge' }];
    const draft = await service.createDraft('p', { targetType: 'scene_plan', targetId: 's', draftType: 'manual',
      payload: { goal: '查账', constraints: { beats, authorNote: '作者内容' } } });
    const before = structuredClone(state);
    await assert.rejects(() => service.applyDraft('p', draft.id, { activate: true }),
      failFinalWrite ? /injected scene plan final write failure/ : /summary/);
    assert.deepEqual(state, before);
    assert.equal(state.drafts[0].status, 'pending');
    assert.equal(state.scene.currentPlanId, 'old');
  }
});

test('draft apply rolls back formal data when final status write fails', async () => {
  const state: any = { draft: { id: 'd', projectId: 'p', targetType: 'project_profile', targetId: 'p', payload: { title: 'new' }, status: 'pending', deletedAt: null }, project: { id: 'p', title: 'old', deletedAt: null } };
  const prisma: any = {
    project: { findFirst: async () => state.project, update: async ({ data }: any) => Object.assign(state.project, data) },
    generatedDraft: { findFirst: async () => state.draft, update: async () => { throw new Error('injected final write failure'); } },
    $queryRaw: async () => [{ id: 'd' }],
    $transaction: async (fn: any) => {
      const saved = structuredClone(state);
      try { return await fn(prisma); } catch (error) { Object.assign(state, saved); throw error; }
    },
  };
  await assert.rejects(new AiDraftsService(prisma).applyDraft('p', 'd'));
  assert.equal(state.project.title, 'old');
  assert.equal(state.draft.status, 'pending');
});

test('draft lifecycle checks pending after entering the transaction', async () => {
  const draft: any = { id: 'd', projectId: 'p', targetType: 'project_profile', targetId: 'p', payload: { title: 'new' }, status: 'pending', deletedAt: null };
  let writes = 0;
  const prisma: any = {
    project: { findFirst: async () => ({ id: 'p', deletedAt: null }), update: async () => { writes++; return {}; } },
    generatedDraft: { findFirst: async () => ({ ...draft }), update: async () => ({}) },
    $queryRaw: async () => [{ id: 'd' }],
    $transaction: async (fn: any) => { draft.status = 'discarded'; return fn(prisma); },
  };
  await assert.rejects(new AiDraftsService(prisma).applyDraft('p', 'd'), /pending/);
  assert.equal(writes, 0);
});

test('createDraft rejects manual sourceTaskId binding for standard generation task types', async () => {
  const prisma: any = {
    project: { findFirst: async () => ({ id: 'p', deletedAt: null }) },
    generationTask: {
      findFirst: async () => ({ id: 't', projectId: 'p', type: 'generateScenePlan', status: 'pending', inputFrozenAt: null }),
    },
    generatedDraft: { create: async () => { throw new Error('should not create'); } },
    $queryRaw: async () => [{ id: 'p' }],
    $transaction: async (fn: any) => fn(prisma),
  };
  await assert.rejects(
    new AiDraftsService(prisma).createDraft('p', {
      targetType: 'scene_plan',
      draftType: 'generateScenePlan',
      payload: { goal: 'test' },
      sourceTaskId: 't',
    }),
    /standard generated drafts must be created by generation completion/,
  );
});

test('applyDraft rejects archived chapter and scene targets even without sourceAttemptId', async () => {
  const chapterPrisma: any = {
    project: { findFirst: async () => ({ id: 'p', deletedAt: null }) },
    chapter: { findFirst: async () => ({ id: 'ch', projectId: 'p', status: 'archived', deletedAt: null }) },
    generatedDraft: {
      findFirst: async () => ({
        id: 'd', projectId: 'p', targetType: 'chapter_summary', targetId: 'ch',
        payload: { summary: 'test' }, status: 'pending', sourceAttemptId: null, deletedAt: null,
      }),
    },
    $queryRaw: async () => [{ id: 'd' }],
    $transaction: async (fn: any) => fn(chapterPrisma),
  };
  await assert.rejects(new AiDraftsService(chapterPrisma).applyDraft('p', 'd'), /target_unavailable/);

  const scenePrisma: any = {
    project: { findFirst: async () => ({ id: 'p', deletedAt: null }) },
    scene: { findFirst: async () => ({ id: 's', projectId: 'p', chapterId: 'ch', canonStatus: 'archived', deletedAt: null }) },
    chapter: { findFirst: async () => ({ id: 'ch', projectId: 'p', status: 'draft', deletedAt: null }) },
    generatedDraft: {
      findFirst: async () => ({
        id: 'd2', projectId: 'p', targetType: 'scene_summary', targetId: 's',
        payload: { summary: 'test' }, status: 'pending', sourceAttemptId: null, deletedAt: null,
      }),
    },
    $queryRaw: async () => [{ id: 'd2' }],
    $transaction: async (fn: any) => fn(scenePrisma),
  };
  await assert.rejects(new AiDraftsService(scenePrisma).applyDraft('p', 'd2'), /target_unavailable/);
});
