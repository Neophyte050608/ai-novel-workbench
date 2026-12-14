import { strict as assert } from 'node:assert';
import type { ChapterProfile } from '@ai-novel/shared-types';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ScenesService } from '../scenes/scenes.service';
import { ChaptersService } from './chapters.service';
import { ChaptersController } from './chapters.controller';
import { NestFactory } from '@nestjs/core';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';

type AnyRecord = Record<string, any>;

test('MEM4.2 confirmation callback is optional, asynchronous, removable and never blocks confirmation', async () => {
  const { prisma, data } = createPrismaStub();
  data.chapters.push({ id: 'memory-ch', projectId: 'project-1', deletedAt: null, status: 'draft' });
  data.chapterSummaries.push({ id: 'memory-sum', projectId: 'project-1', chapterId: 'memory-ch', deletedAt: null, canonStatus: 'draft' });
  const service = new ChaptersService(prisma as any);
  let calls = 0;
  let resolveBackground: () => void = () => undefined;
  const background = new Promise<void>(resolve => { resolveBackground = resolve; });
  const unsubscribe = service.registerSummaryConfirmedCallback(async (p, c) => {
    assert.deepEqual([p, c], ['project-1', 'memory-ch']);
    calls++;
    await background;
    throw new Error('background failure');
  });
  await service.confirmSummary('project-1', 'memory-sum');
  await service.confirmSummary('project-1', 'memory-sum', { extractMemory: false });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(calls, 0);
  assert.equal((await service.confirmSummary('project-1', 'memory-sum', { extractMemory: true })).canonStatus, 'confirmed');
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(calls, 1, 'confirmation returns with background callback still unresolved');
  resolveBackground();
  await new Promise<void>(resolve => setImmediate(resolve));
  await assert.rejects(service.confirmSummary('project-1', 'missing', { extractMemory: true }), NotFoundException);
  assert.equal(calls, 1);
  unsubscribe();
  await service.confirmSummary('project-1', 'memory-sum', { extractMemory: true });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  const old = service.registerSummaryConfirmedCallback(() => { throw new Error('old callback'); });
  const newer = service.registerSummaryConfirmedCallback(() => { calls++; });
  old();
  await service.confirmSummary('project-1', 'memory-sum', { extractMemory: true });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(calls, 2, 'old teardown does not remove a newer registration');
  newer();
});

test('MEM4.2 confirm controller accepts only the optional extractMemory boolean', async () => {
  const calls: any[] = [];
  const controller = new ChaptersController({ confirmSummary: async (...args: any[]) => { calls.push(args); } } as any);
  await controller.confirmSummary('p', 'sum');
  await controller.confirmSummary('p', 'sum', {});
  await controller.confirmSummary('p', 'sum', { extractMemory: false });
  await controller.confirmSummary('p', 'sum', { extractMemory: true });
  assert.deepEqual(calls.map(call => call[2]), [{ extractMemory: false }, { extractMemory: false }, { extractMemory: false }, { extractMemory: true }]);
  for (const dto of [null, [], true, '', { extractMemory: null }, { extractMemory: 1 }, { extractMemory: 'true' }, { other: true }]) {
    assert.throws(() => controller.confirmSummary('p', 'sum', dto as any), BadRequestException);
  }
  assert.equal(calls.length, 4);
});

test('MEM-1.1 strict predecessor has bounded scoped ordering and invalid boundaries cost zero reads', async () => {
  const queries: AnyRecord[] = [];
  const { prisma, data } = createPrismaStub();
  const current = { id: 'current', orderIndex: 3, createdAt: new Date(3) };
  for (const row of [
    { id: 'earlier', orderIndex: 2, createdAt: new Date(9) },
    { id: 'a', orderIndex: 3, createdAt: current.createdAt, volumeId: 'other-volume' },
    { id: 'z', orderIndex: 3, createdAt: current.createdAt },
    { id: 'later', orderIndex: 4, createdAt: new Date(1) },
    { id: 'archived', orderIndex: 3, createdAt: new Date(2), status: 'archived' },
    { id: 'deleted', orderIndex: 3, createdAt: new Date(2), deletedAt: new Date(1) },
    { id: 'foreign', orderIndex: 3, createdAt: new Date(2), projectId: 'project-2' },
    current,
  ]) data.chapters.push({ projectId: 'project-1', status: 'draft', deletedAt: null, ...row });
  const original = prisma.chapter.findMany;
  prisma.chapter.findMany = async (query: any) => { queries.push(structuredClone(query)); return original(query); };
  const service = new ChaptersService(prisma as any);
  assert.equal((await service.findPreviousChapterForContext('project-1', current))?.id, 'a');
  assert.deepEqual(queries, [{
    where: { projectId: 'project-1', deletedAt: null, status: { not: 'archived' }, OR: [
      { orderIndex: { lt: 3 } }, { orderIndex: 3, createdAt: { lt: current.createdAt } },
      { orderIndex: 3, createdAt: current.createdAt, id: { lt: 'current' } },
    ] },
    orderBy: [{ orderIndex: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], take: 1,
  }]);
  data.chapters.find((row) => row.id === 'a')!.deletedAt = new Date(1);
  assert.equal((await service.findPreviousChapterForContext('project-1', current))?.id, 'earlier');
  assert.equal((await service.findPreviousChapterForContext('project-1', { ...current, createdAt: new Date(4) }))?.id, 'z');
  assert.equal(await service.findPreviousChapterForContext('project-1', { id: 'first', orderIndex: 0, createdAt: new Date(0) }), null);
  const before = queries.length;
  for (const boundary of [null, { ...current, createdAt: new Date(NaN) }, { ...current, orderIndex: -1 }, { ...current, id: '' }]) {
    await assert.rejects(service.findPreviousChapterForContext('project-1', boundary as any), BadRequestException);
  }
  await assert.rejects(service.findPreviousChapterForContext('', current), BadRequestException);
  assert.equal(queries.length, before);
});

test('MEM-1.1 chapter fallback reads only the active version under its valid project chapter relation', async () => {
  const queries: any[] = [];
  const service = new ChaptersService({
    project: { findFirst: async () => ({ id: 'p', deletedAt: null }) },
    chapterVersion: { findFirst: async (q: any) => { queries.push(structuredClone(q)); return { id: 'v', content: '正文' }; } },
  } as any);
  assert.equal(await service.findCurrentVersionForContext('p', { id: 'c', currentVersionId: null }), null);
  assert.equal(queries.length, 0);
  assert.equal((await service.findCurrentVersionForContext('p', { id: 'c', currentVersionId: 'v' }))?.id, 'v');
  assert.deepEqual(queries, [{ where: { id: 'v', chapterId: 'c',
    chapter: { is: { projectId: 'p', deletedAt: null, status: { not: 'archived' } } } } }]);
});

test('B4 current-version batch uses bounded parameterized owner SQL and empty input costs zero reads', async () => {
  const queries: Array<{ sql: string; values: unknown[] }> = [];
  const service = new ChaptersService({ $queryRaw: async (query: any) => {
    queries.push(query);
    return [{ chapterId: 'c', id: 'v', createdAt: new Date(1) }];
  } } as any);
  assert.deepEqual(await service.listCurrentVersionsForContext('p', []), new Map());
  assert.equal(queries.length, 0);
  assert.deepEqual(await service.listCurrentVersionsForContext("p' OR true --", ['c', 'c', "x' --"]), new Map([['c', { id: 'v', createdAt: new Date(1) }]]));
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0].values, ["p' OR true --", 'c', "x' --"]);
  assert.ok(!queries[0].sql.includes("p' OR"));
  assert.match(queries[0].sql, /v\.id = c\."currentVersionId"/);
  assert.match(queries[0].sql, /v\."chapterId" = c\.id/);
  assert.match(queries[0].sql, /c\."projectId" = \?/);
  assert.match(queries[0].sql, /c\."deletedAt" IS NULL/);
  assert.match(queries[0].sql, /c\.status <> 'archived'/);
  assert.match(queries[0].sql, /c\.id IN \(\?,\?\)/);
  assert.ok(!queries[0].sql.includes('to_jsonb'));
  console.log('B4 current version SQL', queries[0].sql, 'values', queries[0].values);
});

test('B4 owner batch excludes foreign, deleted, archived, absent and mismatched current pointers', async () => {
  const { data, prisma, calls, queries } = createPrismaStub();
  const base = data.chapters[0];
  data.chapters.push(
    { ...base, id: 'deleted', deletedAt: new Date(1), currentVersionId: 'deleted-body' },
    { ...base, id: 'archived', status: 'archived', currentVersionId: 'archived-body' },
    { ...base, id: 'mismatched', currentVersionId: 'foreign-body' },
    { ...base, id: 'missing', currentVersionId: 'not-found' },
    { ...base, id: 'no-current', currentVersionId: null },
  );
  base.currentVersionId = 'active';
  data.chapters[1].currentVersionId = 'foreign-body';
  for (const chapter of data.chapters) {
    if (chapter.currentVersionId && !['mismatched', 'missing'].includes(chapter.id)) {
      data.chapterVersions.push({ id: chapter.currentVersionId, chapterId: chapter.id, createdAt: new Date(1) });
    }
  }
  const result = await new ChaptersService(prisma as any).listCurrentVersionsForContext('project-1', data.chapters.map((row) => row.id));
  assert.deepEqual([...result], [['chapter-1', { id: 'active', createdAt: new Date(1) }]]);
  assert.equal(calls.filter((call) => call === 'chapter.currentVersions').length, 1);
  assert.equal(queries.length, 1);
});

function createPrismaStub() {
  const now = new Date();
  const projects: AnyRecord[] = [{ id: 'project-1', deletedAt: null }, { id: 'project-2', deletedAt: null }];
  const volumes: AnyRecord[] = [];
  const chapterPlans: AnyRecord[] = [];
  const chapters: AnyRecord[] = [
    { id: 'chapter-1', projectId: 'project-1', title: '第一章', orderIndex: 0, status: 'draft', currentVersionId: null, deletedAt: null, createdAt: now, updatedAt: now },
    { id: 'chapter-2', projectId: 'project-2', title: '他项章节', orderIndex: 0, status: 'draft', currentVersionId: null, deletedAt: null, createdAt: now, updatedAt: now },
  ];
  const chapterVersions: AnyRecord[] = [];
  const chapterSummaries: AnyRecord[] = [];
  const scenes: AnyRecord[] = [];
  const sceneVersions: AnyRecord[] = [];
  const sceneSummaries: AnyRecord[] = [];
  const sceneHandoffs: AnyRecord[] = [];
  const memoryEntries: AnyRecord[] = [];
  const memoryLinks: AnyRecord[] = [];
  const calls: string[] = [];
  const queries: Array<{ sql: string; values: unknown[] }> = [];
  let idCounter = 1;

  const matches = (row: AnyRecord, where: AnyRecord): boolean =>
    Object.entries(where ?? {}).every(([key, value]) => {
      if (key === 'OR') return value.some((condition: AnyRecord) => matches(row, condition));
      if (value && typeof value === 'object' && 'not' in value) return row[key] !== value.not;
      if (value && typeof value === 'object' && 'in' in value) return value.in.includes(row[key]);
      if (value && typeof value === 'object' && 'lt' in value) return row[key] < value.lt;
      return row[key] === value;
    });

  const compareRows = (a: AnyRecord, b: AnyRecord, order: AnyRecord) => {
    for (const [field, direction] of Object.entries(order) as [string, 'asc' | 'desc'][]) {
      const av = a[field] instanceof Date ? a[field].getTime() : a[field];
      const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
      if (av === bv) continue;
      return (av > bv ? 1 : -1) * (direction === 'desc' ? -1 : 1);
    }
    return 0;
  };

  const orderRows = (rows: AnyRecord[], orderBy?: AnyRecord | AnyRecord[]) => {
    if (!orderBy) return rows;
    const orders = Array.isArray(orderBy) ? orderBy : [orderBy];
    return [...rows].sort((a, b) => {
      for (const order of orders) {
        const result = compareRows(a, b, order);
        if (result !== 0) return result;
      }
      return 0;
    });
  };

  const selectRow = (row: AnyRecord, select?: AnyRecord) => {
    if (!row || !select) return row;
    return Object.fromEntries(Object.entries(select).filter(([, enabled]) => enabled).map(([key, value]) => [
      key, key === '_count'
        ? { summaries: chapterSummaries.filter(summary => summary.chapterId === row.id && matches(summary, value.select.summaries.where)).length }
        : row[key],
    ]));
  };

  const makeModel = (rows: AnyRecord[], prefix: string) => ({
    findFirst: async ({ where, orderBy, select }: AnyRecord) => {
      calls.push(`${prefix}.findFirst`);
      return selectRow(orderRows(rows.filter((row) => matches(row, where)), orderBy)[0] ?? null, select);
    },
    findMany: async ({ where, orderBy, select, take, distinct }: AnyRecord) => {
      calls.push(`${prefix}.findMany`);
      const seen = new Set<string>();
      const found = orderRows(rows.filter((row) => matches(row, where)), orderBy).filter(row => {
        if (!distinct) return true;
        const key = JSON.stringify(distinct.map((field: string) => row[field]));
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return (take === undefined ? found : found.slice(0, take)).map((row) => selectRow(row, select));
    },
    create: async ({ data }: AnyRecord) => {
      const row = { id: `${prefix}-${idCounter++}`, createdAt: now, updatedAt: now, deletedAt: null, ...data };
      rows.push(row);
      return row;
    },
    update: async ({ where, data }: AnyRecord) => {
      const row = rows.find((item) => matches(item, where));
      if (!row) throw new Error(`${prefix} not found`);
      Object.assign(row, data, { updatedAt: now });
      return row;
    },
    updateMany: async ({ where, data }: AnyRecord) => {
      const found = rows.filter((row) => matches(row, where));
      found.forEach((row) => Object.assign(row, data));
      return { count: found.length };
    },
    count: async ({ where }: AnyRecord) => rows.filter(row => matches(row, where)).length,
    createMany: async ({ data }: AnyRecord) => { rows.push(...data); return { count: data.length }; },
    deleteMany: async ({ where }: AnyRecord) => {
      const found = rows.filter(row => matches(row, where));
      for (const row of found) rows.splice(rows.indexOf(row), 1);
      return { count: found.length };
    },
  });

  const prisma = {
    project: makeModel(projects, 'project'),
    volume: makeModel(volumes, 'volume'),
    chapterPlan: makeModel(chapterPlans, 'chapter-plan'),
    chapter: makeModel(chapters, 'chapter'),
    chapterVersion: makeModel(chapterVersions, 'chapter-version'),
    chapterSummary: makeModel(chapterSummaries, 'chapter-summary'),
    scene: makeModel(scenes, 'scene'),
    sceneVersion: makeModel(sceneVersions, 'scene-version'),
    sceneSummary: makeModel(sceneSummaries, 'scene-summary'),
    sceneHandoff: makeModel(sceneHandoffs, 'scene-handoff'),
    memoryEntry: makeModel(memoryEntries, 'memory-entry'),
    memoryEntityLink: makeModel(memoryLinks, 'memory-link'),
    $queryRaw: async (query?: { text?: string; sql?: string; values?: unknown[] }) => {
      if (query?.sql?.includes('AS "chapterId"')) {
        queries.push({ sql: query.sql, values: query.values ?? [] });
        calls.push('chapter.currentVersions');
        const [projectId, ...ids] = query.values ?? [];
        return chapters.filter((row) => row.projectId === projectId && row.deletedAt === null && row.status !== 'archived' && ids.includes(row.id))
          .flatMap((chapter) => chapterVersions.filter((version) => version.id === chapter.currentVersionId && version.chapterId === chapter.id)
            .map((version) => ({ chapterId: chapter.id, id: version.id, createdAt: version.createdAt })));
      }
      if (!query?.sql?.includes('AS "latestConfirmedSummary"')) return [];
      queries.push({ sql: query.sql, values: query.values ?? [] });
      calls.push('chapter.progress');
      const projectId = query.values?.[0];
      return orderRows(chapters.filter(chapter => chapter.projectId === projectId && chapter.deletedAt === null),
        [{ orderIndex: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]).map(chapter => {
        const summary = orderRows(chapterSummaries.filter(summary => summary.chapterId === chapter.id
          && summary.projectId === projectId && summary.canonStatus === 'confirmed' && summary.deletedAt === null),
        [{ createdAt: 'desc' }, { id: 'desc' }])[0];
        const version = chapterVersions.find(version => version.id === chapter.currentVersionId && version.chapterId === chapter.id);
        return {
          id: chapter.id,
          currentVersion: version ? { id: version.id, createdAt: version.createdAt instanceof Date ? version.createdAt.toISOString() : version.createdAt } : null,
          latestConfirmedSummary: summary ? { versionId: summary.chapterVersionId, updatedAt: summary.updatedAt instanceof Date ? summary.updatedAt.toISOString() : summary.updatedAt } : null,
        };
      });
    },
    $transaction: async (operations: any) => {
      const tables = [chapters, chapterVersions, chapterSummaries, scenes, sceneVersions, sceneSummaries, sceneHandoffs, memoryEntries, memoryLinks];
      const before = structuredClone(tables);
      try { return await (typeof operations === 'function' ? operations(prisma) : Promise.all(operations)); }
      catch (error) { tables.forEach((table, index) => table.splice(0, table.length, ...before[index])); throw error; }
    },
  };

  return { data: { projects, chapters, chapterVersions, chapterSummaries, scenes, sceneVersions, sceneSummaries, sceneHandoffs, memoryEntries, memoryLinks }, prisma, calls, queries };
}

test('MEM-2.2 real Chapter reorder and all current activation paths synchronize memory in the same transaction', async () => {
  const { data, prisma } = createPrismaStub();
  const chapter = data.chapters[0];
  data.chapters.push({ ...chapter, id: 'chapter-3', orderIndex: 1 });
  data.memoryEntries.push({ id: 'memory', projectId: 'project-1', originChapterId: chapter.id, originChapterOrder: 0,
    deletedAt: null, content: '保留', trustState: 'pinned', metadata: { keep: 1 } });
  const service = new ChaptersService(prisma as any);
  await service.reorderChapters('project-1', { chapterIds: ['chapter-3', chapter.id] });
  assert.equal(data.memoryEntries[0].originChapterOrder, 1);
  const first = await service.createVersion('project-1', chapter.id, { content: '原文' });
  await service.activateVersion('project-1', chapter.id, first.id);
  assert.equal(data.memoryEntries[0].metadata.needsReview, true);
  data.memoryEntries[0].metadata = { keep: 1 };
  await service.activateVersion('project-1', chapter.id, first.id);
  assert.deepEqual(data.memoryEntries[0].metadata, { keep: 1 });
  const revised = await service.updateVersion('project-1', first.id, { content: '新版' });
  assert.equal(chapter.currentVersionId, revised.id);
  assert.equal((data.memoryEntries[0].metadata as AnyRecord).reviewChapterVersionId, revised.id);
  assert.equal(first.content, '原文');
  data.memoryEntries[0].metadata = { keep: 1 };
  await service.updateVersion('project-1', first.id, { content: '非当前修订' });
  assert.deepEqual(data.memoryEntries[0].metadata, { keep: 1 });
  data.scenes.push({ id: 'scene', projectId: 'project-1', chapterId: chapter.id, deletedAt: null, canonStatus: 'confirmed', currentVersionId: 'scene-v', orderIndex: 0 });
  data.sceneVersions.push({ id: 'scene-v', projectId: 'project-1', chapterId: chapter.id, sceneId: 'scene', content: '场正文', deletedAt: null });
  const assembled = await service.assembleFromScenes('project-1', chapter.id, { activate: true });
  assert.equal((data.memoryEntries[0].metadata as AnyRecord).reviewChapterVersionId, assembled.id);
  assert.equal(data.memoryEntries[0].content, '保留');
  assert.equal(data.memoryEntries[0].trustState, 'pinned');
  assert.equal(data.memoryEntries[0].metadata.keep, 1);
});

test('MEM-2.2 memory failure rolls back real Chapter reorder, pointer switch and revision creation', async () => {
  const { data, prisma } = createPrismaStub();
  const chapter = data.chapters[0];
  data.chapters.push({ ...chapter, id: 'chapter-3', orderIndex: 1 });
  data.memoryEntries.push({ id: 'memory', projectId: 'project-1', originChapterId: chapter.id, deletedAt: null, metadata: { keep: 1 } });
  const service = new ChaptersService(prisma as any);
  const version = await service.createVersion('project-1', chapter.id, { content: '正文' });
  prisma.memoryEntry.update = async () => { throw new Error('memory failure'); };
  prisma.memoryEntry.updateMany = async () => { throw new Error('memory failure'); };
  await assert.rejects(service.reorderChapters('project-1', { chapterIds: ['chapter-3', chapter.id] }), /memory failure/);
  assert.equal(data.chapters[0].orderIndex, 0);
  await assert.rejects(service.activateVersion('project-1', chapter.id, version.id), /memory failure/);
  assert.equal(data.chapters[0].currentVersionId, null);
  data.chapters[0].currentVersionId = version.id;
  await assert.rejects(service.updateVersion('project-1', version.id, { content: '修订' }), /memory failure/);
  assert.equal(data.chapterVersions.length, 1);
  assert.equal(data.chapters[0].currentVersionId, version.id);
});

test('MEM-2.2 Chapter activation honors a caller-owned transaction client without opening a nested transaction', async () => {
  const { prisma, data } = createPrismaStub();
  data.chapterVersions.push({ id: 'bound-version', chapterId: 'chapter-1', content: 'bound' });
  const tx = { ...prisma, $transaction: undefined };
  const scoped = new ChaptersService(prisma as any).withClient(tx);
  await scoped.activateVersion('project-1', 'chapter-1', 'bound-version');
  assert.equal(data.chapters[0].currentVersionId, 'bound-version');
});

test('MEM-2.2 single Chapter order patch synchronizes origin orders and empty memory still activates normally', async () => {
  const { prisma, data } = createPrismaStub();
  data.memoryEntries.push({ id: 'memory', projectId: 'project-1', originChapterId: 'chapter-1', originChapterOrder: 0, deletedAt: null });
  const service = new ChaptersService(prisma as any);
  await service.updateChapter('project-1', 'chapter-1', { orderIndex: 8 });
  assert.equal(data.memoryEntries[0].originChapterOrder, 8);
  data.memoryEntries.splice(0);
  const version = await service.createVersion('project-1', 'chapter-1', { content: 'no memory' });
  await service.activateVersion('project-1', 'chapter-1', version.id);
  assert.equal(data.chapters[0].currentVersionId, version.id);
});

function chapterServiceWithSceneStub(prisma: ReturnType<typeof createPrismaStub>['prisma']) {
  return new ChaptersService(prisma as unknown as PrismaService);
}

async function testSummaryBatchPreservesLatestAndChapterOrder() {
  const { data, prisma, calls } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  data.chapters.splice(0);
  for (let i = 0; i < 5; i++) {
    data.chapters.push({ id: `c${i}`, projectId: 'project-1', orderIndex: i, createdAt: new Date(i), deletedAt: null, status: 'draft' });
    for (const [suffix, canonStatus, deletedAt, date] of [
      ['old', 'confirmed', null, 1], ['new', 'confirmed', null, 2],
      ['draft', 'draft', null, 3], ['deleted', 'confirmed', new Date(), 4],
    ] as const) data.chapterSummaries.push({ id: `c${i}-${suffix}`, chapterId: `c${i}`, projectId: 'project-1', canonStatus, deletedAt, createdAt: new Date(date) });
  }
  for (const read of [
    () => service.listPreviousConfirmedSummaries('project-1', { id: 'c5', orderIndex: 5, createdAt: new Date(5) }, 5),
    () => service.listRecentConfirmedSummaries('project-1', 5),
  ]) {
    calls.splice(0);
    assert.deepEqual((await read()).map(summary => summary.id), Array.from({ length: 5 }, (_, i) => `c${i}-new`));
    assert.equal(calls.filter(call => call.startsWith('chapter-summary.')).length, 1);
    assert.equal(calls.filter(call => call === 'chapter-summary.findMany').length, 1);
  }
  calls.splice(0);
  assert.deepEqual(await service.findConfirmedSummaries('project-1', []), []);
  assert.equal(calls.length, 0);
  assert.deepEqual((await service.findConfirmedSummaries('project-1', ['c3', 'missing', 'c1'])).map(summary => summary.id), ['c3-new', 'c1-new']);
}

async function testBatchProgressPreservesScopeAndPointers() {
  const { data, prisma, calls } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  const now = new Date();
  data.chapters.push(
    { ...data.chapters[0], id: 'empty', orderIndex: 1 },
    { ...data.chapters[0], id: 'archived', orderIndex: 2, status: 'archived' },
    { ...data.chapters[0], id: 'deleted', deletedAt: now },
  );
  for (const [id, currentVersionId, canonStatus, deletedAt] of [
    ['valid', 'v-valid', 'draft', null], ['missing', null, 'draft', null],
    ['wrong-scene', 'v-valid', 'draft', null], ['deleted-version', 'v-deleted', 'draft', null],
    ['archived-scene', 'v-archived', 'archived', null], ['deleted-scene', null, 'draft', now],
  ] as const) data.scenes.push({ id, projectId: 'project-1', chapterId: 'chapter-1', orderIndex: data.scenes.length, title: id, currentVersionId, canonStatus, deletedAt, createdAt: now });
  data.sceneVersions.push(
    { id: 'v-valid', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'valid', deletedAt: null },
    { id: 'v-deleted', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'deleted-version', deletedAt: now },
    { id: 'v-archived', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'archived-scene', deletedAt: null },
  );
  data.chapterSummaries.push({ projectId: 'project-1', chapterId: 'chapter-1', canonStatus: 'confirmed', deletedAt: null });
  data.sceneSummaries.push(
    { projectId: 'project-1', sceneId: 'valid', canonStatus: 'confirmed', deletedAt: null },
    { projectId: 'project-1', sceneId: 'missing', canonStatus: 'draft', deletedAt: null },
    { projectId: 'project-1', sceneId: 'wrong-scene', canonStatus: 'confirmed', deletedAt: now },
  );
  data.sceneHandoffs.push({ projectId: 'project-1', sceneId: 'archived-scene', canonStatus: 'confirmed', deletedAt: null });
  data.sceneHandoffs.push(
    { projectId: 'project-1', sceneId: 'missing', canonStatus: 'draft', deletedAt: null },
    { projectId: 'project-1', sceneId: 'valid', canonStatus: 'confirmed', deletedAt: now },
  );
  const result = await service.listChaptersProgress('project-1');
  assert.deepEqual(result.items.map(item => item.chapterId), ['chapter-1', 'empty', 'archived']);
  const first = result.items[0];
  assert.equal(first.sceneCount, 5);
  assert.equal(first.currentVersionCount, 2);
  assert.equal(first.confirmedSummaryCount, 1);
  assert.equal(first.confirmedHandoffCount, 1);
  assert.equal(first.hasConfirmedSummary, true);
  assert.equal(first.scenes.find(scene => scene.id === 'wrong-scene')?.hasValidCurrentVersion, false);
  assert.equal(result.items[1].sceneCount, 0);
  calls.splice(0);
  await assert.rejects(() => service.listChaptersProgress('missing-project'), NotFoundException);
  assert.deepEqual(calls, ['project.findFirst']);
  data.projects[0].deletedAt = now;
  calls.splice(0);
  await assert.rejects(() => service.listChaptersProgress('project-1'), NotFoundException);
  assert.deepEqual(calls, ['project.findFirst']);
  data.projects[0].deletedAt = null;
  data.scenes.splice(0);
  calls.splice(0);
  await service.listChaptersProgress('project-1');
  assert.equal(calls.length, 5);
  assert.equal(calls.includes('scene-version.findMany'), false);
}

async function testAssemblyAndRollupUseOneBatchOnTransactionClient() {
  const { data, prisma, calls } = createPrismaStub();
  for (let i = 0; i < 5; i++) {
    data.scenes.push({ id: `s${i}`, projectId: 'project-1', chapterId: 'chapter-1', title: `S${i}`, orderIndex: i, currentVersionId: `v${i}`, deletedAt: null, createdAt: new Date() });
    data.sceneVersions.push({ id: `v${i}`, projectId: 'project-1', chapterId: 'chapter-1', sceneId: `s${i}`, content: ` body${i} `, deletedAt: null });
    for (const [suffix, time, canonStatus, deletedAt] of [
      ['old', 1, 'confirmed', null], ['new', 2, 'confirmed', null], ['draft', 3, 'draft', null], ['deleted', 4, 'confirmed', new Date()],
    ] as const) data.sceneSummaries.push({ id: `s${i}-${suffix}`, projectId: 'project-1', chapterId: 'chapter-1', sceneId: `s${i}`, summary: `summary${i}-${suffix}`, createdAt: new Date(time), canonStatus, deletedAt });
  }
  const tx = { ...prisma };
  const locks: string[] = [];
  tx.$queryRaw = async (query?: { text?: string; sql?: string; values?: unknown[] }) => { locks.push(query?.text ?? ''); return []; };
  const root = { ...prisma, sceneVersion: { ...prisma.sceneVersion, findMany: async () => { throw new Error('assembly escaped transaction'); } } };
  root.$transaction = async (work: (client: typeof tx) => Promise<unknown>) => work(tx);
  const service = chapterServiceWithSceneStub(root);
  const version = await service.assembleFromScenes('project-1', 'chapter-1');
  assert.equal(version.content, 'body0\n\nbody1\n\nbody2\n\nbody3\n\nbody4');
  assert.equal(data.chapters[0].currentVersionId, null);
  assert.equal(calls.filter(call => call.startsWith('scene-version.')).length, 1);
  assert.equal(calls.filter(call => call === 'scene-version.findMany').length, 1);
  assert.equal(locks.length, 2);
  calls.splice(0);
  const summary = await service.rollupSummaryFromScenes('project-1', 'chapter-1');
  assert.equal(summary.canonStatus, 'draft');
  assert.equal(summary.sourceId, 's0-new,s1-new,s2-new,s3-new,s4-new');
  assert.equal(calls.filter(call => call.startsWith('scene-summary.')).length, 1);
  assert.equal(calls.filter(call => call === 'scene-summary.findMany').length, 1);
}

async function testProfileUsesLoadedSummariesAndCurrentVersionFallback() {
  const { data, prisma, calls } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  data.chapters[0].currentVersionId = 'v-current';
  data.chapterSummaries.push(
    { id: 'linked', projectId: 'project-1', chapterId: 'chapter-1', chapterVersionId: 'v-current', canonStatus: 'confirmed', deletedAt: null, createdAt: new Date(1) },
    { id: 'latest', projectId: 'project-1', chapterId: 'chapter-1', chapterVersionId: 'v-other', canonStatus: 'confirmed', deletedAt: null, createdAt: new Date(2) },
    { id: 'draft', projectId: 'project-1', chapterId: 'chapter-1', canonStatus: 'draft', deletedAt: null, createdAt: new Date(3) },
  );
  const profile = await service.getProfile('project-1', 'chapter-1');
  assert.equal(profile.latestSummary?.id, 'latest');
  assert.equal(profile.currentSummary?.id, 'linked');
  assert.equal(calls.filter(call => call.startsWith('chapter-summary.')).length, 1);
  data.chapters[0].currentVersionId = 'missing';
  assert.equal((await service.getProfile('project-1', 'chapter-1')).currentSummary?.id, 'latest');
}

test('20 chapters x 5 scenes include permission, aggregate and version reads in the six-query budget', async () => {
  const { data, prisma, calls } = createPrismaStub();
  data.chapters.splice(0);
  for (let i = 0; i < 20; i++) {
    data.chapters.push({ id: `c${i}`, projectId: 'project-1', orderIndex: i, deletedAt: null, createdAt: new Date(i) });
    for (let j = 0; j < 5; j++) {
      const id = `s${i}-${j}`;
      data.scenes.push({ id, projectId: 'project-1', chapterId: `c${i}`, orderIndex: j, currentVersionId: `v-${id}`, deletedAt: null, createdAt: new Date(j) });
      data.sceneVersions.push({ id: `v-${id}`, sceneId: id, chapterId: `c${i}`, projectId: 'project-1', deletedAt: null });
    }
  }
  const result = await chapterServiceWithSceneStub(prisma).listChaptersProgress('project-1');
  assert.equal(result.items.length, 20);
  assert.ok(result.items.every(item => item.sceneCount === 5 && item.currentVersionCount === 5));
  const permission = calls.filter(call => call.startsWith('project.')).length;
  const versions = calls.filter(call => call.startsWith('scene-version.')).length;
  console.log(`T01 progress queries: permission=${permission}, aggregates=${calls.length - permission - versions}, versions=${versions}, total=${calls.length}`);
  assert.ok(calls.length <= 6, `all Prisma reads including permission: ${calls.length} > 6`);
});

test('chapter context refuses forged scopes and requires a fresh permission result on the same client', async () => {
  const { prisma, calls } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  let aggregateReads = 0;
  prisma.$queryRaw = async () => { aggregateReads++; return []; };
  assert.equal(await service.findChapterContextProfile('project-1', 'chapter-1', 3, { id: 'project-1', deletedAt: null }), null);
  assert.equal(aggregateReads, 0);
  const scope = await service.verifyProjectForChapterContext('project-1');
  assert.ok(scope);
  assert.deepEqual(calls, ['project.findFirst']);
  await assert.rejects(() => service.findChapterContextProfile('project-1', 'chapter-1', -1, scope), BadRequestException);
  assert.equal(aggregateReads, 0);
  assert.equal(await service.findChapterContextProfile('project-1', 'missing', 3, scope), null);
  assert.equal(aggregateReads, 1);
  assert.equal(await service.findChapterContextProfile('project-1', 'chapter-1', 3, scope), null);
  assert.equal(aggregateReads, 1);
});

test('joined project selection preserves original scope identity and client binding', async () => {
  const project = { id: 'p', deletedAt: null, generatedDrafts: [] };
  const calls: unknown[] = [];
  const client = { async $queryRaw() { calls.push('sql'); return []; } };
  const projects = { async getActiveProjectForContext(id: string, selection: unknown, tx: unknown) { calls.push({ id, selection, tx }); return project; } };
  const service = new ChaptersService(client as any, undefined, projects as any);
  const selection = { where: { status: 'pending' as const } };
  const verified = await service.verifyProjectForChapterContext('p', client as any, selection);
  assert.equal(verified, project);
  assert.deepEqual(calls, [{ id: 'p', selection, tx: client }]);
  assert.equal(await service.findChapterContextProfile('p', 'c', 0, { ...project }), null);
  assert.equal(await service.withClient({}).findChapterContextProfile('p', 'c', 0, project), null);
  assert.equal(calls.length, 1);
  assert.equal(await service.findChapterContextProfile('p', 'c', 0, project), null);
  assert.equal(calls.length, 2);
  assert.equal(await service.findChapterContextProfile('p', 'c', 0, project), null);
  assert.equal(calls.length, 2);
});

if (process.env.T01_DATABASE_URL) test('isolated PostgreSQL verifies six SQL queries and detailed scene progress equivalence', async () => {
  const url = new URL(process.env.T01_DATABASE_URL!);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.port, '55441');
  assert.equal(url.pathname, '/novel_t01');
  const client = new PrismaClient({ datasourceUrl: url.toString(), log: [{ emit: 'event', level: 'query' }] });
  const queries: string[] = [];
  client.$on('query', event => { queries.push(event.query); });
  const service = new ChaptersService(client as unknown as PrismaService);
  const projectId = 't01-isolated-check';
  try {
    await client.project.deleteMany({ where: { id: projectId } });
    await client.project.create({ data: { id: projectId, title: 'T01 isolated validation' } });
    const verified = await service.verifyProjectForChapterContext(projectId);
    assert.ok(verified);
    assert.equal(await service.findChapterContextProfile(projectId, 'missing', 3, { ...verified }), null);
    assert.equal(await service.findChapterContextProfile('wrong', 'missing', 3, verified), null);
    for (let i = 0; i < 20; i++) {
      const chapterId = `db-c${i}`;
      await client.chapter.create({ data: { id: chapterId, projectId, title: chapterId, orderIndex: i } });
      for (let j = 0; j < 5; j++) {
        const sceneId = `db-s${i}-${j}`;
        await client.scene.create({ data: { id: sceneId, projectId, chapterId, orderIndex: j, canonStatus: j === 4 ? 'archived' : 'draft' } });
        const version = await client.sceneVersion.create({ data: { projectId, chapterId, sceneId, content: 'body' } });
        await client.scene.update({ where: { id: sceneId }, data: { currentVersionId: version.id } });
      }
      await client.chapterSummary.create({ data: { projectId, chapterId, summary: 'confirmed chapter', canonStatus: 'confirmed' } });
    }
    queries.splice(0);
    const context = await service.findChapterContextProfile(projectId, 'db-c4', 3, verified);
    assert.ok(context);
    assert.equal(queries.length, 1);
    assert.deepEqual(context.previousChapterSummaries.map(summary => summary.chapterId), ['db-c1', 'db-c2', 'db-c3']);
    assert.equal(context.currentVersion, null);
    assert.equal(context.currentChapterSummary?.chapterId, 'db-c4');
    assert.ok(context.chapter.createdAt instanceof Date);
    assert.ok(context.currentChapterSummary?.updatedAt instanceof Date);
    queries.splice(0);
    assert.equal(await service.findChapterContextProfile(projectId, 'db-c4', 3, verified), null);
    assert.equal(queries.length, 0);
    const result = await service.listChaptersProgress(projectId);
    assert.equal(result.items.length, 20);
    assert.ok(result.items.every(item => item.sceneCount === 5 && item.currentVersionCount === 5 && item.hasConfirmedSummary));
    console.log(`T01 PostgreSQL progress: permission=1, aggregates=4, versions=1, SQL total=${queries.length}`);
    assert.equal(queries.length, 6);
    await client.scene.update({ where: { id: 'db-s0-0' }, data: { currentVersionId: null } });
    const wrongVersion = await client.scene.findUniqueOrThrow({ where: { id: 'db-s0-2' } });
    await client.scene.update({ where: { id: 'db-s0-1' }, data: { currentVersionId: wrongVersion.currentVersionId } });
    await client.sceneVersion.update({ where: { id: wrongVersion.currentVersionId! }, data: { deletedAt: new Date() } });
    await client.scene.update({ where: { id: 'db-s0-3' }, data: { deletedAt: new Date() } });
    await client.sceneSummary.create({ data: { projectId, chapterId: 'db-c0', sceneId: 'db-s0-4', summary: 'confirmed scene', canonStatus: 'confirmed' } });
    await client.sceneHandoff.create({ data: { projectId, chapterId: 'db-c0', sceneId: 'db-s0-4', canonStatus: 'confirmed' } });
    const batch = (await service.listChaptersProgress(projectId)).items[0];
    const detailedScenes = await client.scene.findMany({ where: { projectId, chapterId: 'db-c0', deletedAt: null }, orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] });
    const scenesService = new (await import('../scenes/scenes.service')).ScenesService(client as unknown as PrismaService);
    const profiles = await Promise.all(detailedScenes.map(scene => scenesService.getProfile(projectId, scene.id)));
    assert.deepEqual(batch.scenes.map(scene => ({
      id: scene.id, valid: scene.hasValidCurrentVersion, summary: scene.hasConfirmedSummary, handoff: scene.hasConfirmedHandoff,
    })), profiles.map(profile => ({
      id: profile.scene.id, valid: Boolean(profile.currentVersion), summary: Boolean(profile.latestSummary), handoff: Boolean(profile.latestHandoff),
    })));
    assert.equal(batch.sceneCount, 4);
    assert.equal(batch.currentVersionCount, 1);
    assert.equal(batch.confirmedSummaryCount, 1);
    assert.equal(batch.confirmedHandoffCount, 1);
    queries.splice(0);
    const assembled = await service.assembleFromScenes(projectId, 'db-c1', { activate: true });
    assert.equal(assembled.content, 'body\n\nbody\n\nbody\n\nbody\n\nbody');
    assert.equal(assembled.source, 'user');
    assert.equal(queries.filter(query => query.includes('FROM "public"."SceneVersion"')).length, 1);
    assert.equal((await client.chapter.findUniqueOrThrow({ where: { id: 'db-c1' } })).currentVersionId, assembled.id);
    const sourceIds: string[] = [];
    for (let j = 0; j < 5; j++) {
      const summary = await client.sceneSummary.create({ data: {
        projectId, chapterId: 'db-c1', sceneId: `db-s1-${j}`, summary: `confirmed-${j}`, canonStatus: 'confirmed',
      } });
      sourceIds.push(summary.id);
      await client.sceneSummary.create({ data: {
        projectId, chapterId: 'db-c1', sceneId: `db-s1-${j}`, summary: 'later draft', canonStatus: 'draft',
      } });
    }
    queries.splice(0);
    const rolledUp = await service.rollupSummaryFromScenes(projectId, 'db-c1');
    assert.equal(queries.filter(query => query.includes('FROM "public"."SceneSummary"')).length, 1);
    assert.equal(rolledUp.canonStatus, 'draft');
    assert.equal(rolledUp.chapterVersionId, assembled.id);
    assert.equal(rolledUp.sourceId, sourceIds.join(','));
    assert.equal(rolledUp.summary, Array.from({ length: 5 }, (_, j) => `## 场景 ${j}\nconfirmed-${j}`).join('\n\n'));
    console.log('T01 PostgreSQL assembly version reads=1; rollup summary reads=1; activate and draft provenance preserved');
    // tsx does not emit constructor metadata; production nest build does.
    Reflect.defineMetadata('design:paramtypes', [ChaptersService], ChaptersController);
    const app = await NestFactory.create({
      module: class ChapterHttpCheck {},
      controllers: [ChaptersController],
      providers: [{ provide: ChaptersService, useValue: service }],
    }, { logger: false });
    try {
      app.setGlobalPrefix('api');
      app.useGlobalFilters(new HttpExceptionFilter());
      await app.listen(0, '127.0.0.1');
      const address = await app.getUrl();
      const response = await fetch(`${address}/api/projects/${projectId}/chapters/progress`);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).items.length, 20);
      const missing = await fetch(`${address}/api/projects/missing-project/chapters/progress`);
      assert.equal(missing.status, 404);
      assert.equal((await missing.json()).success, false);
      console.log('T01 real Nest HTTP: progress route 200/20 chapters; missing project 404 with existing error envelope');
    } finally {
      await app.close();
    }
    const tiedDate = new Date('2030-01-01T00:00:00.000Z');
    for (const [id, status, deletedAt] of [
      ['ctx-a', 'draft', null], ['ctx-b', 'draft', null], ['ctx-z', 'draft', null],
      ['ctx-x-archived', 'archived', null], ['ctx-y-deleted', 'draft', new Date()],
    ] as const) await client.chapter.create({ data: {
      id, projectId, title: id, orderIndex: 50, createdAt: tiedDate, status, deletedAt,
    } });
    const confirmed = await client.chapterSummary.create({ data: {
      projectId, chapterId: 'ctx-a', summary: 'a confirmed', canonStatus: 'confirmed',
      keyEvents: [{ createdAt: 'JSON date stays a string', nested: ['fact'] }], sourceType: 'test', sourceId: 'evidence',
    } });
    await client.chapterSummary.create({ data: { projectId, chapterId: 'ctx-a', summary: 'draft', canonStatus: 'draft' } });
    await client.chapterSummary.create({ data: { projectId, chapterId: 'ctx-a', summary: 'deleted', canonStatus: 'confirmed', deletedAt: new Date() } });
    await client.chapter.update({ where: { id: 'ctx-z' }, data: { currentVersionId: assembled.id } });
    async function readContext(chapterId: string, count = 3) {
      queries.splice(0);
      const scope = await service.verifyProjectForChapterContext(projectId);
      assert.ok(scope);
      assert.equal(queries.length, 1, 'scope comes from one real permission query');
      const read = await service.findChapterContextProfile(projectId, chapterId, count, scope);
      assert.equal(queries.length, 2, 'permission plus exactly one aggregate SQL');
      return read;
    }
    const tied = await readContext('ctx-z');
    assert.ok(tied);
    assert.deepEqual(tied.previousChapterSummaries.map(summary => summary.chapterId), ['db-c19', 'ctx-a']);
    assert.equal(tied.currentVersion, null, 'wrong chapter pointer is rejected');
    assert.deepEqual(tied.previousChapterSummaries[1], confirmed, 'JSON, provenance and Date fields remain intact');
    const activated = await readContext('db-c1');
    assert.deepEqual(activated?.currentVersion, assembled);
    assert.equal(activated?.currentChapterSummary?.summary, 'confirmed chapter', 'latest draft does not replace confirmed');
    assert.equal(await readContext('ctx-y-deleted'), null);
    assert.equal(await readContext('missing'), null);
    assert.equal(await readContext("ctx-z' OR 1=1 --"), null, 'external IDs remain bound parameters');
    assert.deepEqual((await readContext('ctx-z', 0))?.previousChapterSummaries, []);
    await client.$transaction(async tx => {
      const scoped = service.withClient(tx);
      const scope = await service.verifyProjectForChapterContext(projectId, tx);
      assert.ok(scope);
      queries.splice(0);
      assert.equal(await service.findChapterContextProfile(projectId, 'ctx-z', 3, scope), null, 'scope is bound to its transaction client');
      const read = await scoped.findChapterContextProfile(projectId, 'ctx-z', 3, scope);
      assert.equal(queries.length, 1, 'aggregate stays in the supplied transaction without nesting');
      assert.deepEqual(read?.previousChapterSummaries.map(summary => summary.chapterId), ['db-c19', 'ctx-a']);
    });
    const changedScope = await service.verifyProjectForChapterContext(projectId);
    assert.ok(changedScope);
    changedScope.deletedAt = new Date();
    queries.splice(0);
    assert.equal(await service.findChapterContextProfile(projectId, 'ctx-z', 3, changedScope), null);
    assert.equal(queries.length, 0);
    await client.project.update({ where: { id: projectId }, data: { deletedAt: new Date() } });
    assert.equal(await service.verifyProjectForChapterContext(projectId), null);
    console.log('T01 chapter context: permission=1, aggregate=1 SQL; forged/consumed/client/deleted scopes rejected; tie order/JSON/Date/transaction verified');
  } finally {
    await client.project.deleteMany({ where: { id: projectId } });
    await client.$disconnect();
  }
});

async function testActivateVersionRequiresSameProjectAndChapter() {
  const { prisma } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  const ownVersion = await service.createVersion('project-1', 'chapter-1', { content: '本章正文' });
  const otherVersion = await service.createVersion('project-2', 'chapter-2', { content: '他项正文' });

  const chapter = await service.activateVersion('project-1', 'chapter-1', ownVersion.id);
  assert.equal(chapter.currentVersionId, ownVersion.id);

  await assert.rejects(
    () => service.activateVersion('project-1', 'chapter-1', otherVersion.id),
    (error) => error instanceof BadRequestException,
  );
}

async function testChapterPatchCannotChangeCurrentVersion() {
  const { prisma } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  const version = await service.createVersion('project-1', 'chapter-1', { content: '正文' });

  const updated = await service.updateChapter('project-1', 'chapter-1', { title: '新标题', currentVersionId: version.id } as any);

  assert.equal(updated.title, '新标题');
  assert.equal(updated.currentVersionId, null);
}

async function testVersionPatchCannotMoveChapter() {
  const { prisma } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  const version = await service.createVersion('project-1', 'chapter-1', { content: '正文' });

  const updated = await service.updateVersion('project-1', version.id, { content: '新正文', chapterId: 'chapter-2' } as any);

  assert.equal(updated.content, '新正文');
  assert.equal(updated.chapterId, 'chapter-1');
}

async function testAssembleFromScenesCreatesAndActivatesChapterVersion() {
  const { data, prisma } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  data.scenes.push(
    { id: 'scene-1', projectId: 'project-1', chapterId: 'chapter-1', title: '开场', orderIndex: 0, currentVersionId: 'scene-version-1', deletedAt: null, createdAt: new Date() },
    { id: 'scene-2', projectId: 'project-1', chapterId: 'chapter-1', title: '冲突', orderIndex: 1, currentVersionId: 'scene-version-2', deletedAt: null, createdAt: new Date() },
  );
  data.sceneVersions.push(
    { id: 'scene-version-1', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-1', content: '第一段', deletedAt: null },
    { id: 'scene-version-2', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-2', content: '第二段', deletedAt: null },
  );

  const version = await service.assembleFromScenes('project-1', 'chapter-1', { includeSceneTitles: true, activate: true });

  assert.equal(version.content, '## 开场\n\n第一段\n\n## 冲突\n\n第二段');
  assert.equal(version.source, 'user');
  assert.equal(version.changeSummary, 'assembled from current scene versions');
  assert.equal(data.chapters.find((chapter) => chapter.id === 'chapter-1')?.currentVersionId, version.id);
}

async function testAssembleReportsMissingOrDeletedSceneVersion() {
  const { data, prisma } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  await assert.rejects(() => service.assembleFromScenes('project-1', 'chapter-1'), /cannot assemble chapter without scenes/);
  await assert.rejects(() => service.rollupSummaryFromScenes('project-1', 'chapter-1'), /cannot roll up chapter summary without scenes/);
  data.scenes.push({ id: 'scene-1', projectId: 'project-1', chapterId: 'chapter-1', title: '开场', orderIndex: 0, currentVersionId: null, deletedAt: null, createdAt: new Date() });

  await assert.rejects(
    () => service.assembleFromScenes('project-1', 'chapter-1', {}),
    (error) => error instanceof BadRequestException && /missing currentVersionId/.test(error.message),
  );

  data.scenes[0].currentVersionId = 'scene-version-1';
  data.sceneVersions.push({ id: 'scene-version-1', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-1', content: '正文', deletedAt: new Date() });

  await assert.rejects(
    () => service.assembleFromScenes('project-1', 'chapter-1', {}),
    (error) => error instanceof BadRequestException && /active SceneVersion/.test(error.message),
  );
  data.sceneVersions[0].deletedAt = null;
  data.sceneVersions[0].sceneId = 'another-scene';
  await assert.rejects(
    () => service.assembleFromScenes('project-1', 'chapter-1', {}),
    (error) => error instanceof BadRequestException && /active SceneVersion/.test(error.message),
  );
  assert.equal(data.chapterVersions.length, 0);
}

async function testSummaryPatchCannotMoveProjectOrChapter() {
  const { prisma } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  const summary = await service.createSummary('project-1', 'chapter-1', { summary: '初始摘要' });

  const updated = await service.updateSummary('project-1', summary.id, { summary: '更新摘要', projectId: 'project-2', chapterId: 'chapter-2', canonStatus: 'confirmed' } as any);

  assert.equal(updated.summary, '更新摘要');
  assert.equal(updated.projectId, 'project-1');
  assert.equal(updated.chapterId, 'chapter-1');
  assert.equal(updated.canonStatus, 'draft');
}

async function testSummaryVersionBoundaryAndSoftDelete() {
  const { data, prisma } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  const ownVersion = await service.createVersion('project-1', 'chapter-1', { content: '正文' });
  const otherVersion = await service.createVersion('project-2', 'chapter-2', { content: '他项正文' });

  await assert.rejects(
    () => service.createSummary('project-1', 'chapter-1', { summary: '摘要', chapterVersionId: otherVersion.id }),
    (error) => error instanceof BadRequestException && /chapterVersionId/.test(error.message),
  );

  const summary = await service.createSummary('project-1', 'chapter-1', { summary: '摘要', chapterVersionId: ownVersion.id });
  const deleted = await service.deleteSummary('project-1', summary.id);
  assert.ok(deleted.deletedAt instanceof Date);
  assert.equal(data.chapterSummaries.length, 1);
}

async function testRollupSummaryRequiresConfirmedSceneSummaries() {
  const { data, prisma } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  data.scenes.push({ id: 'scene-1', projectId: 'project-1', chapterId: 'chapter-1', title: '开场', orderIndex: 0, currentVersionId: null, deletedAt: null, createdAt: new Date() });

  await assert.rejects(
    () => service.rollupSummaryFromScenes('project-1', 'chapter-1'),
    (error) => error instanceof BadRequestException && /no confirmed SceneSummary/.test(error.message),
  );
}

async function testRollupSummaryCombinesConfirmedSceneSummaries() {
  const { data, prisma } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  const version = await service.createVersion('project-1', 'chapter-1', { content: '章节正文' });
  await service.activateVersion('project-1', 'chapter-1', version.id);
  data.scenes.push(
    { id: 'scene-1', projectId: 'project-1', chapterId: 'chapter-1', title: '开场', orderIndex: 0, currentVersionId: null, deletedAt: null, createdAt: new Date('2026-01-01') },
    { id: 'scene-2', projectId: 'project-1', chapterId: 'chapter-1', title: '转折', orderIndex: 1, currentVersionId: null, deletedAt: null, createdAt: new Date('2026-01-02') },
  );
  data.sceneSummaries.push(
    { id: 'summary-1', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-1', summary: '主角收到密信。', keyEvents: ['收到密信'], characterChanges: [{ name: '主角', change: '决定出发' }], newFacts: null, canonStatus: 'confirmed', deletedAt: null, createdAt: new Date('2026-01-03') },
    { id: 'summary-2', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-2', summary: '主角离开故乡。', keyEvents: ['离开故乡'], characterChanges: null, newFacts: ['故乡被监视'], canonStatus: 'confirmed', deletedAt: null, createdAt: new Date('2026-01-04') },
  );

  const summary = await service.rollupSummaryFromScenes('project-1', 'chapter-1');

  assert.equal(summary.chapterVersionId, version.id);
  assert.equal(summary.canonStatus, 'draft');
  assert.equal(summary.createdBy, 'system');
  assert.equal(summary.sourceType, 'sceneSummaryRollup');
  assert.equal(summary.sourceId, 'summary-1,summary-2');
  assert.equal(summary.summary, '## 开场\n主角收到密信。\n\n## 转折\n主角离开故乡。');
  assert.deepEqual(summary.keyEvents, [
    { sceneId: 'scene-1', sceneTitle: '开场', sceneOrderIndex: 0, value: '收到密信' },
    { sceneId: 'scene-2', sceneTitle: '转折', sceneOrderIndex: 1, value: '离开故乡' },
  ]);
  assert.deepEqual(summary.characterChanges, [{ sceneId: 'scene-1', sceneTitle: '开场', sceneOrderIndex: 0, value: { name: '主角', change: '决定出发' } }]);
  assert.deepEqual(summary.newFacts, [{ sceneId: 'scene-2', sceneTitle: '转折', sceneOrderIndex: 1, value: '故乡被监视' }]);
}

async function run() {
  await testProfileStalenessPreservesFallbackAndConfirmedRecords();
  await testChapterProfileScopedLatestAndLegacyDates();
  await testSummaryBatchPreservesLatestAndChapterOrder();
  await testBatchProgressPreservesScopeAndPointers();
  await testAssemblyAndRollupUseOneBatchOnTransactionClient();
  await testProfileUsesLoadedSummariesAndCurrentVersionFallback();
  await testActivateVersionRequiresSameProjectAndChapter();
  await testChapterPatchCannotChangeCurrentVersion();
  await testVersionPatchCannotMoveChapter();
  await testAssembleFromScenesCreatesAndActivatesChapterVersion();
  await testAssembleReportsMissingOrDeletedSceneVersion();
  await testSummaryPatchCannotMoveProjectOrChapter();
  await testSummaryVersionBoundaryAndSoftDelete();
  await testRollupSummaryRequiresConfirmedSceneSummaries();
  await testRollupSummaryCombinesConfirmedSceneSummaries();
  console.log('chapters.service.spec.ts passed');
}

async function testProfileStalenessPreservesFallbackAndConfirmedRecords() {
  const { data, prisma } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  const v1 = await service.createVersion('project-1', 'chapter-1', { content: '旧正文' });
  await service.activateVersion('project-1', 'chapter-1', v1.id);
  let profile = await service.getProfile('project-1', 'chapter-1');
  assert.equal(profile.latestConfirmedSummary, null);
  assert.equal(profile.summaryStale, false);
  const summary = await service.createSummary('project-1', 'chapter-1', { chapterVersionId: v1.id, summary: '旧摘要' });
  await service.confirmSummary('project-1', summary.id);
  profile = await service.getProfile('project-1', 'chapter-1');
  assert.equal(profile.summaryStale, false);
  assert.equal(profile.latestConfirmedSummary?.id, summary.id);
  const preserved = JSON.stringify(summary);
  const v2 = await service.updateVersion('project-1', v1.id, { content: '新正文' });
  assert.equal(data.chapters[0].currentVersionId, v2.id);
  profile = await service.getProfile('project-1', 'chapter-1');
  assert.equal(profile.summaryStale, true);
  const internal: ChapterProfile<Date> = profile;
  assert.equal(internal.currentVersion?.id, v2.id);
  assert.equal(profile.currentSummary?.id, summary.id, 'unmatched current summary retains old fallback');
  assert.equal(JSON.stringify(summary), preserved);
  const newSummary = await service.createSummary('project-1', 'chapter-1', { chapterVersionId: v2.id, summary: '新摘要' });
  newSummary.createdAt = new Date('2090-01-01');
  assert.equal((await service.getProfile('project-1', 'chapter-1')).latestConfirmedSummary?.id, summary.id);
  await service.confirmSummary('project-1', newSummary.id);
  assert.equal((await service.getProfile('project-1', 'chapter-1')).summaryStale, false);
  await service.activateVersion('project-1', 'chapter-1', v1.id);
  profile = await service.getProfile('project-1', 'chapter-1');
  assert.equal(profile.summaryStale, true);
  assert.equal(profile.latestSummary?.id, newSummary.id);
  assert.equal(profile.latestConfirmedSummary?.id, newSummary.id);
  assert.equal(profile.currentSummary?.id, summary.id, 'exact matching summary remains distinct from latest confirmed');
  assert.equal(JSON.stringify(summary), preserved);
  data.chapters[0].currentVersionId = 'missing';
  profile = await service.getProfile('project-1', 'chapter-1');
  assert.equal(profile.summaryStale, false);
  assert.equal(profile.currentSummary?.id, newSummary.id);
  assert.equal(data.chapterSummaries.length, 2);
}

async function testProgressStalenessUsesScopedLatestConfirmedAndValidPointers() {
  const { data, prisma, calls, queries } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  const old = new Date('2026-01-01'), current = new Date('2026-02-01'), future = new Date('2099-01-01');
  data.chapters[0].currentVersionId = 'chapter-current';
  data.chapters.push({ ...data.chapters[0], id: 'invalid', orderIndex: 1, currentVersionId: 'chapter-current' },
    { ...data.chapters[0], id: 'legacy', orderIndex: 2, currentVersionId: 'chapter-legacy' },
    { ...data.chapters[0], id: 'deleted', deletedAt: current });
  data.chapterVersions.push({ id: 'chapter-current', chapterId: 'chapter-1', createdAt: current },
    { id: 'chapter-legacy', chapterId: 'legacy', createdAt: current });
  const chapterBase = { projectId: 'project-1', chapterId: 'chapter-1', canonStatus: 'confirmed',
    deletedAt: null, createdAt: old, updatedAt: future };
  data.chapterSummaries.push(
    { ...chapterBase, id: 'a', chapterVersionId: 'chapter-current' },
    { ...chapterBase, id: 'z', chapterVersionId: 'old-chapter' },
    { ...chapterBase, id: 'draft', canonStatus: 'draft', createdAt: future, chapterVersionId: 'chapter-current' },
    { ...chapterBase, id: 'foreign', projectId: 'project-2', createdAt: future },
    { ...chapterBase, id: 'deleted-summary', deletedAt: current, createdAt: future },
    { ...chapterBase, id: 'invalid-summary', chapterId: 'invalid', chapterVersionId: 'other' },
    { ...chapterBase, id: 'legacy-summary', chapterId: 'legacy', chapterVersionId: null, updatedAt: old },
  );
  for (const [id, pointer] of [['s1', 'v1'], ['s2', 'v2'], ['missing', null], ['wrong-scene', 'v1'],
    ['deleted-version', 'vd'], ['foreign-version', 'vf']] as const) {
    data.scenes.push({ id, projectId: 'project-1', chapterId: 'chapter-1', orderIndex: data.scenes.length,
      title: id, currentVersionId: pointer, deletedAt: null, createdAt: old });
  }
  data.scenes.push({ ...data.scenes[0], id: 'deleted-scene', deletedAt: current },
    { ...data.scenes[0], id: 'foreign-scene', projectId: 'project-2' });
  data.sceneVersions.push(
    { id: 'v1', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 's1', createdAt: current, deletedAt: null },
    { id: 'v2', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 's2', createdAt: current, deletedAt: null },
    { id: 'vd', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'deleted-version', createdAt: current, deletedAt: current },
    { id: 'vf', projectId: 'project-2', chapterId: 'chapter-1', sceneId: 'foreign-version', createdAt: current, deletedAt: null },
  );
  const sceneBase = { projectId: 'project-1', chapterId: 'chapter-1', sceneId: 's1',
    canonStatus: 'confirmed', deletedAt: null, createdAt: old, updatedAt: future };
  data.sceneSummaries.push(
    { ...sceneBase, id: 'a', sceneVersionId: 'v1' }, { ...sceneBase, id: 'z', sceneVersionId: 'old-v1' },
    { ...sceneBase, id: 'draft', canonStatus: 'draft', createdAt: future, sceneVersionId: 'v1' },
    { ...sceneBase, id: 'foreign', projectId: 'project-2', createdAt: future },
    { ...sceneBase, id: 'wrong-chapter', chapterId: 'chapter-2', createdAt: future },
    { ...sceneBase, id: 'deleted', deletedAt: current, createdAt: future },
    { ...sceneBase, id: 'legacy', sceneId: 's2', sceneVersionId: null, updatedAt: old },
    ...['missing', 'wrong-scene', 'deleted-version', 'foreign-version'].map(sceneId =>
      ({ ...sceneBase, id: sceneId, sceneId, sceneVersionId: 'other' })),
  );
  data.sceneHandoffs.push(
    { ...sceneBase, id: 'h-a', sceneVersionId: 'old-v1' },
    { ...sceneBase, id: 'h-z', sceneVersionId: 'v1' },
    { ...sceneBase, id: 'h-draft', sceneVersionId: 'old-v1', canonStatus: 'draft', createdAt: future },
    { ...sceneBase, id: 'h-foreign', sceneVersionId: 'old-v1', projectId: 'project-2', createdAt: future },
    { ...sceneBase, id: 'h-deleted', sceneVersionId: 'old-v1', deletedAt: current, createdAt: future },
    { ...sceneBase, id: 'h2', sceneId: 's2', sceneVersionId: null, updatedAt: current });
  const before = JSON.stringify([data.chapterSummaries, data.sceneSummaries, data.sceneHandoffs]);
  const result = await service.listChaptersProgress('project-1');
  const first = result.items[0];
  assert.equal(first.isSummaryStale, true);
  assert.equal(first.hasConfirmedSummary, true);
  assert.equal(first.sceneCount, 6);
  assert.equal(first.currentVersionCount, 2);
  assert.equal(first.confirmedSummaryCount, 6, 'stale records retain confirmed existence/counts');
  assert.equal(first.confirmedHandoffCount, 2);
  assert.deepEqual(first.scenes.map(scene => [scene.id, scene.isSummaryStale, scene.isHandoffStale]), [
    ['s1', true, false], ['s2', true, false], ['missing', false, false],
    ['wrong-scene', false, false], ['deleted-version', false, false], ['foreign-version', false, false],
  ]);
  assert.equal(result.items[1].isSummaryStale, false, 'chapter pointer to another chapter is invalid');
  assert.equal(result.items[2].isSummaryStale, true, 'legacy chapter summary uses actual current time');
  assert.equal(JSON.stringify([data.chapterSummaries, data.sceneSummaries, data.sceneHandoffs]), before);
  assert.equal(calls.length, 6, 'progress remains six batched reads');
  assert.equal(queries.length, 1);
  const query = queries[0];
  assert.ok(query.values.includes('project-1'));
  assert.ok(query.sql.includes('c."projectId" ='));
  assert.ok(query.sql.includes('c."deletedAt" IS NULL'));
  assert.ok(query.sql.includes('v."chapterId" = c.id'));
  assert.ok(query.sql.includes('s."projectId" ='));
  assert.ok(query.sql.includes('s."canonStatus" = \'confirmed\''));
  assert.ok(query.sql.includes('s."deletedAt" IS NULL'));
  assert.ok(query.sql.includes('s."createdAt" DESC, s.id DESC'));
  data.sceneSummaries.find(summary => summary.id === 'z')!.sceneVersionId = 'v1';
  assert.equal((await service.listChaptersProgress('project-1')).items[0].scenes[0].isSummaryStale, false);
}

async function testChapterProfileScopedLatestAndLegacyDates() {
  const { data, prisma } = createPrismaStub();
  const service = chapterServiceWithSceneStub(prisma);
  const version = await service.createVersion('project-1', 'chapter-1', { content: '正文' });
  version.createdAt = new Date('2026-02-02');
  await service.activateVersion('project-1', 'chapter-1', version.id);
  const unused = await service.createVersion('project-1', 'chapter-1', { content: '未激活正文' });
  unused.createdAt = new Date('2099-01-01');
  const base = { projectId: 'project-1', chapterId: 'chapter-1', canonStatus: 'confirmed',
    deletedAt: null, createdAt: new Date('2026-02-01'), updatedAt: new Date('2026-02-01') };
  data.chapterSummaries.push(
    { ...base, id: 'a', chapterVersionId: version.id },
    { ...base, id: 'z', chapterVersionId: null },
    { ...base, id: 'deleted', createdAt: new Date('2099-01-01'), deletedAt: new Date() },
    { ...base, id: 'foreign', createdAt: new Date('2099-01-01'), projectId: 'project-2' },
    { ...base, id: 'other-chapter', createdAt: new Date('2099-01-01'), chapterId: 'chapter-2' },
    { ...base, id: 'draft', createdAt: new Date('2099-01-01'), canonStatus: 'draft' },
  );
  let profile = await service.getProfile('project-1', 'chapter-1');
  assert.equal(profile.latestConfirmedSummary?.id, 'z');
  assert.equal(profile.currentVersion?.id, version.id, 'legacy fallback uses actual current version');
  assert.equal(profile.latestSummary?.id, 'z');
  assert.equal(profile.currentSummary?.id, 'a');
  assert.equal(profile.summaryStale, true);
  const legacy = data.chapterSummaries[1];
  legacy.updatedAt = version.createdAt;
  assert.equal((await service.getProfile('project-1', 'chapter-1')).summaryStale, false);
  legacy.updatedAt = 'invalid';
  assert.equal((await service.getProfile('project-1', 'chapter-1')).summaryStale, false);
  data.chapters[0].currentVersionId = null;
  profile = await service.getProfile('project-1', 'chapter-1');
  assert.equal(profile.summaryStale, false);
  assert.equal(profile.currentSummary?.id, 'z', 'no pointer keeps latest confirmed fallback');
}

test('chapter writes, batches, progress scope and profile summaries preserve behavior', run);
test('progress derives stale flags from scoped latest confirmed records in six reads', testProgressStalenessUsesScopedLatestConfirmedAndValidPointers);
