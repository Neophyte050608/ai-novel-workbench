import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { AiDraftsService } from './ai-drafts.service';
import { ScenesService } from '../scenes/scenes.service';
import { parseScenePlanOutput } from '../generation/scene-writing-output';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { SceneWritingGenerationService } from '../generation/scene-writing-generation.service';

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
