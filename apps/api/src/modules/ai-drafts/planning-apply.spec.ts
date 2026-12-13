import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { AiDraftsService } from './ai-drafts.service';

type Row = Record<string, any>;

function createPlanningPrismaStub() {
  let seq = 1;
  const projects: Row[] = [{ id: 'proj-1', title: '雾港', deletedAt: null }];
  const volumes: Row[] = [
    { id: 'vol-existing', projectId: 'proj-1', title: '序卷', goal: '铺垫', summary: null, status: null, orderIndex: 0, deletedAt: null, createdAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-01T00:00:00Z') },
  ];
  const plans: Row[] = [
    {
      id: 'plan-existing',
      projectId: 'proj-1',
      volumeId: 'vol-existing',
      chapterId: 'ch-linked',
      title: '旧计划',
      goal: '旧目标',
      outline: '旧大纲',
      pov: '旧视角',
      constraints: null,
      orderIndex: 0,
      status: 'confirmed',
      canonStatus: 'confirmed',
      sourceType: null,
      sourceId: null,
      deletedAt: null,
      createdAt: new Date('2026-12-01T00:00:00Z'),
      updatedAt: new Date('2026-12-01T00:00:00Z'),
    },
    {
      id: 'plan-archived',
      projectId: 'proj-1',
      volumeId: 'vol-existing',
      chapterId: null,
      title: '归档计划',
      goal: '目标',
      outline: null,
      pov: null,
      constraints: null,
      orderIndex: 1,
      status: 'archived',
      canonStatus: 'archived',
      sourceType: null,
      sourceId: null,
      deletedAt: null,
      createdAt: new Date('2026-12-01T00:00:00Z'),
      updatedAt: new Date('2026-12-01T00:00:00Z'),
    },
  ];
  const drafts: Row[] = [];
  const tasks: Row[] = [];
  const attempts: Row[] = [];
  const chapters: Row[] = [
    { id: 'ch-linked', projectId: 'proj-1', title: '第一章', status: 'writing', deletedAt: null, currentVersionId: null, createdAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-01T00:00:00Z') },
  ];
  const chapterVersions: Row[] = [];
  const chapterSummaries: Row[] = [];
  const memoryEntries: Row[] = [];
  const memoryLinks: Row[] = [];

  function matches(row: Row, where: Row = {}) {
    return Object.entries(where).every(([key, value]) => {
      if (value === undefined) return true;
      if (value && typeof value === 'object' && 'not' in value) return row[key] !== value.not;
      return row[key] === value;
    });
  }

  function sortByOrder(rows: Row[], orderBy?: Row[]) {
    if (!orderBy?.length) return rows;
    return [...rows].sort((a, b) => {
      for (const spec of orderBy) {
        const [field, dir] = Object.entries(spec)[0];
        const av = a[field];
        const bv = b[field];
        if (av === bv) continue;
        return dir === 'desc' ? (av < bv ? 1 : -1) : (av > bv ? 1 : -1);
      }
      return 0;
    });
  }

  const prisma: Row = {
    $queryRaw: async () => [],
    $transaction: async (fn: (tx: Row) => Promise<unknown>) => fn(prisma),
    project: {
      findFirst: async ({ where }: Row) => projects.find((p) => matches(p, where)) ?? null,
    },
    volume: {
      findFirst: async ({ where, orderBy }: Row) => sortByOrder(volumes.filter((v) => matches(v, where)), orderBy)[0] ?? null,
      findMany: async ({ where, orderBy }: Row) => sortByOrder(volumes.filter((v) => matches(v, where)), orderBy),
      create: async ({ data }: Row) => {
        const row = { id: `vol-${seq++}`, deletedAt: null, createdAt: new Date(), updatedAt: new Date(), ...data };
        volumes.push(row);
        return row;
      },
    },
    chapterPlan: {
      findFirst: async ({ where, orderBy }: Row) => sortByOrder(plans.filter((p) => matches(p, where)), orderBy)[0] ?? null,
      findMany: async ({ where, orderBy }: Row) => sortByOrder(plans.filter((p) => matches(p, where)), orderBy),
      create: async ({ data }: Row) => {
        const row = { id: `plan-${seq++}`, deletedAt: null, createdAt: new Date(), updatedAt: new Date(), ...data };
        plans.push(row);
        return row;
      },
      update: async ({ where, data }: Row) => {
        const row = plans.find((p) => p.id === where.id);
        Object.assign(row!, data, { updatedAt: new Date() });
        return row;
      },
    },
    generatedDraft: {
      findFirst: async ({ where }: Row) => drafts.find((d) => matches(d, where)) ?? null,
      findMany: async ({ where }: Row) => drafts.filter((d) => matches(d, where)),
      create: async ({ data }: Row) => {
        const row = { id: `draft-${seq++}`, deletedAt: null, createdAt: new Date(), updatedAt: new Date(), ...data };
        drafts.push(row);
        return row;
      },
      update: async ({ where, data }: Row) => {
        const row = drafts.find((d) => d.id === where.id);
        Object.assign(row!, data, { updatedAt: new Date() });
        return row;
      },
    },
    generationTask: {
      findFirst: async ({ where }: Row) => tasks.find((t) => matches(t, where)) ?? null,
    },
    generationTaskAttempt: {
      findFirst: async ({ where }: Row) => attempts.find((a) => matches(a, where)) ?? null,
    },
    chapter: {
      findFirst: async ({ where }: Row) => chapters.find((c) => matches(c, where)) ?? null,
      update: async ({ where, data }: Row) => {
        const row = chapters.find((c) => c.id === where.id);
        Object.assign(row!, data, { updatedAt: new Date() });
        return row;
      },
    },
    chapterVersion: {
      findFirst: async ({ where, orderBy }: Row) => sortByOrder(chapterVersions.filter((v) => matches(v, where)), orderBy)[0] ?? null,
      create: async ({ data }: Row) => {
        const row = { id: `ch-ver-${seq++}`, deletedAt: null, createdAt: new Date(), updatedAt: new Date(), ...data };
        chapterVersions.push(row);
        return row;
      },
    },
    chapterSummary: {
      findFirst: async ({ where, orderBy }: Row) => sortByOrder(chapterSummaries.filter((s) => matches(s, where)), orderBy)[0] ?? null,
      create: async ({ data }: Row) => {
        const row = { id: `ch-sum-${seq++}`, deletedAt: null, createdAt: new Date(), updatedAt: new Date(), ...data };
        chapterSummaries.push(row);
        return row;
      },
    },
  };
  for (const [model, rows] of [['memoryEntry', memoryEntries], ['memoryEntityLink', memoryLinks]] as const) {
    prisma[model] = {
      findFirst: async ({ where }: Row) => rows.find(row => matches(row, where)) ?? null,
      findMany: async ({ where }: Row) => rows.filter(row => matches(row, where)),
      create: async ({ data }: Row) => { const row = { id: `memory-${seq++}`, deletedAt: null, ...data }; rows.push(row); return row; },
      update: async ({ where, data }: Row) => { const row = rows.find(row => matches(row, where))!; Object.assign(row, data); return row; },
      updateMany: async ({ where, data }: Row) => { const found = rows.filter(row => matches(row, where)); found.forEach(row => Object.assign(row, data)); return { count: found.length }; },
      count: async ({ where }: Row) => rows.filter(row => matches(row, where)).length,
      createMany: async ({ data }: Row) => { rows.push(...data); return { count: data.length }; },
      deleteMany: async ({ where }: Row) => { const found = rows.filter(row => matches(row, where)); found.forEach(row => rows.splice(rows.indexOf(row), 1)); return { count: found.length }; },
    };
  }

  return { prisma, volumes, plans, drafts, tasks, attempts, chapters, chapterVersions, chapterSummaries, memoryEntries, memoryLinks };
}

test('applyDraft for volumes appends selected volumes after existing orderIndex and rejects invalid indexes', async () => {
  const { prisma, volumes } = createPlanningPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const draft = await service.createDraft('proj-1', {
    targetType: 'volumes',
    targetId: 'proj-1',
    draftType: 'generateVolumes',
    payload: {
      volumes: [
        { title: '第一卷 潮起', goal: '起势', summary: '开端' },
        { title: '第二卷 暗涌', goal: '升级', summary: '冲突' },
        { title: '第三卷 决潮', goal: '终局', summary: '收束' },
      ],
    },
  });

  await assert.rejects(() => service.applyDraft('proj-1', draft.id, { selectedIndexes: [] }), BadRequestException);
  await assert.rejects(() => service.applyDraft('proj-1', draft.id, { selectedIndexes: [5] }), BadRequestException);

  const applied = await service.applyDraft('proj-1', draft.id, { selectedIndexes: [0, 2] });
  assert.equal(applied.status, 'applied');
  assert.equal(volumes.length, 3);
  assert.equal(volumes[0].title, '序卷');
  assert.equal(volumes[1].title, '第一卷 潮起');
  assert.equal(volumes[1].orderIndex, 1);
  assert.equal(volumes[2].title, '第三卷 决潮');
  assert.equal(volumes[2].orderIndex, 2);
});

test('applyDraft for chapter_plans appends draft-status plans to target volume without auto-confirming or creating chapters', async () => {
  const { prisma, plans } = createPlanningPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const draft = await service.createDraft('proj-1', {
    targetType: 'chapter_plans',
    targetId: 'vol-existing',
    draftType: 'generateChapterPlans',
    payload: {
      volumeId: 'vol-existing',
      plans: [
        { title: '第一章 夜港', goal: '入局', outline: '林砚登岸', pov: '林砚', constraints: ['保留灯塔悬念'] },
        { title: '第二章 暗账', goal: '查证', outline: '核对货单', pov: null, constraints: [] },
      ],
    },
  });

  const applied = await service.applyDraft('proj-1', draft.id, { selectedIndexes: [1] });
  assert.equal(applied.status, 'applied');
  const created = plans[plans.length - 1];
  assert.equal(created.title, '第二章 暗账');
  assert.equal(created.volumeId, 'vol-existing');
  assert.equal(created.orderIndex, 2);
  assert.equal(created.status, 'planned');
  assert.equal(created.canonStatus, 'draft');
  assert.equal(created.chapterId, null);
  assert.equal(created.sourceType, 'generated_draft');
  assert.equal(created.sourceId, draft.id);
});

test('applyDraft for chapter_plan updates only writable content fields and rejects archived target', async () => {
  const { prisma, plans } = createPlanningPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const draft = await service.createDraft('proj-1', {
    targetType: 'chapter_plan',
    targetId: 'plan-existing',
    draftType: 'generateChapterPlan',
    payload: {
      title: '补写后的标题',
      goal: '补写后的目标',
      outline: '补写后的细化大纲',
      pov: '林砚',
      constraints: ['不要提前揭露真凶'],
    },
  });

  const applied = await service.applyDraft('proj-1', draft.id);
  assert.equal(applied.status, 'applied');
  const updated = plans.find((p) => p.id === 'plan-existing')!;
  assert.equal(updated.title, '补写后的标题');
  assert.equal(updated.goal, '补写后的目标');
  assert.equal(updated.outline, '补写后的细化大纲');
  assert.equal(updated.pov, '林砚');
  assert.deepEqual(updated.constraints, ['不要提前揭露真凶']);
  // Controlled fields preserved
  assert.equal(updated.volumeId, 'vol-existing');
  assert.equal(updated.chapterId, 'ch-linked');
  assert.equal(updated.status, 'confirmed');
  assert.equal(updated.canonStatus, 'confirmed');
  assert.equal(updated.sourceType, 'generated_draft');
  assert.equal(updated.sourceId, draft.id);

  const archivedDraft = await service.createDraft('proj-1', {
    targetType: 'chapter_plan',
    targetId: 'plan-archived',
    draftType: 'generateChapterPlan',
    payload: { title: '不应生效' },
  });
  await assert.rejects(() => service.applyDraft('proj-1', archivedDraft.id), BadRequestException);
});

test('applyDraft accepts traced planning and chapter drafts with sourceAttemptId and no sceneId', async () => {
  const { prisma, volumes, plans, drafts, tasks, attempts, chapterVersions, chapterSummaries, memoryEntries } = createPlanningPrismaStub();
  memoryEntries.push({ id: 'derived-memory', projectId: 'proj-1', originChapterId: 'ch-linked', deletedAt: null,
    content: '保留正史', trustState: 'pinned', metadata: { keep: 'origin' } });
  const service = new AiDraftsService(prisma as any);

  const registerTracedDraft = (spec: {
    id: string;
    taskType: string;
    targetType: string;
    targetId: string;
    chapterId?: string | null;
    input?: Row;
    payload: Row;
  }) => {
    const taskId = `task-${spec.id}`;
    const attemptId = `att-${spec.id}`;
    tasks.push({
      id: taskId,
      projectId: 'proj-1',
      type: spec.taskType,
      status: 'succeeded',
      inputFrozenAt: new Date('2026-12-12T00:00:00Z'),
      chapterId: spec.chapterId ?? null,
      sceneId: null,
      input: spec.input ?? {},
    });
    attempts.push({ id: attemptId, taskId, projectId: 'proj-1', status: 'succeeded' });
    drafts.push({
      id: spec.id,
      projectId: 'proj-1',
      targetType: spec.targetType,
      targetId: spec.targetId,
      draftType: spec.taskType,
      payload: spec.payload,
      status: 'pending',
      sourceTaskId: taskId,
      sourceAttemptId: attemptId,
      outputIndex: 0,
      generationMetadata: {},
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  };

  registerTracedDraft({
    id: 'traced-volumes',
    taskType: 'generateVolumes',
    targetType: 'volumes',
    targetId: 'proj-1',
    payload: { volumes: [{ title: '第一卷 启程', goal: '破局', summary: '概览' }] },
  });
  registerTracedDraft({
    id: 'traced-plans',
    taskType: 'generateChapterPlans',
    targetType: 'chapter_plans',
    targetId: 'vol-existing',
    input: { request: { volumeId: 'vol-existing' } },
    payload: { volumeId: 'vol-existing', plans: [{ title: '第一章 开篇', goal: '立意' }] },
  });
  registerTracedDraft({
    id: 'traced-plan',
    taskType: 'generateChapterPlan',
    targetType: 'chapter_plan',
    targetId: 'plan-existing',
    input: { request: { planId: 'plan-existing' } },
    payload: { title: '补写后的计划', goal: '更清晰的目标' },
  });
  registerTracedDraft({
    id: 'traced-ch-ver',
    taskType: 'generateChapter',
    targetType: 'chapter_version',
    targetId: 'ch-linked',
    chapterId: 'ch-linked',
    payload: { content: '正文内容' },
  });
  registerTracedDraft({
    id: 'traced-ch-sum',
    taskType: 'summarizeChapter',
    targetType: 'chapter_summary',
    targetId: 'ch-linked',
    chapterId: 'ch-linked',
    payload: { summary: '章节摘要' },
  });

  assert.equal((await service.applyDraft('proj-1', 'traced-volumes', { selectedIndexes: [0] })).status, 'applied');
  assert.equal(volumes.some((v) => v.title === '第一卷 启程'), true);

  assert.equal((await service.applyDraft('proj-1', 'traced-plans', { selectedIndexes: [0] })).status, 'applied');
  assert.equal(plans.some((p) => p.title === '第一章 开篇'), true);

  assert.equal((await service.applyDraft('proj-1', 'traced-plan')).status, 'applied');
  assert.equal(plans.find((p) => p.id === 'plan-existing')?.title, '补写后的计划');

  assert.equal((await service.applyDraft('proj-1', 'traced-ch-ver', { activate: true })).status, 'applied');
  assert.equal(chapterVersions.length, 1);
  assert.deepEqual(memoryEntries[0].metadata, { keep: 'origin', needsReview: true, reviewChapterVersionId: chapterVersions[0].id });
  assert.equal(memoryEntries[0].content, '保留正史');
  assert.equal(memoryEntries[0].trustState, 'pinned');

  assert.equal((await service.applyDraft('proj-1', 'traced-ch-sum')).status, 'applied');
  assert.equal(chapterSummaries.length, 1);
});
