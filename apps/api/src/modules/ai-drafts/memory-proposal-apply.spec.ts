import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { AiDraftsService } from './ai-drafts.service';
import { NovelMemoryService } from '../novel-memory/novel-memory.service';
import { AiDraftsController } from './ai-drafts.controller';
import { NestFactory } from '@nestjs/core';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { PrismaClient } from '@prisma/client';

type Row = Record<string, any>;
function fixture() {
  const rows: Record<string, Row[]> = {
    project: [{ id: 'p', deletedAt: null }, { id: 'q', deletedAt: null }],
    chapter: [{ id: 'c', projectId: 'p', deletedAt: null, status: 'draft', orderIndex: 4 },
      { id: 'old', projectId: 'p', deletedAt: null, status: 'draft', orderIndex: 1 },
      { id: 'foreign', projectId: 'q', deletedAt: null, status: 'draft', orderIndex: 2 }],
    scene: [{ id: 's', projectId: 'p', chapterId: 'c', deletedAt: null, canonStatus: 'draft' },
      { id: 'other-scene', projectId: 'p', chapterId: 'old', deletedAt: null, canonStatus: 'draft' }],
    chapterVersion: [{ id: 'v', chapterId: 'c' }, { id: 'wrong-v', chapterId: 'old' }],
    sceneVersion: [{ id: 'sv', projectId: 'p', chapterId: 'c', sceneId: 's', deletedAt: null }],
    generationTask: [], generationTaskAttempt: [], generatedDraft: [], memoryEntry: [], memoryEntityLink: [],
  };
  for (const model of ['character', 'location', 'faction', 'species', 'worldRule', 'ability', 'storyItem']) {
    rows[model] = [{ id: model, projectId: 'p', deletedAt: null }, { id: `${model}-foreign`, projectId: 'q', deletedAt: null }];
  }
  const calls: Row[] = [];
  let serial = 0;
  let fail = '';
  function matches(row: Row, where: Row = {}): boolean {
    return Object.entries(where).every(([key, value]: [string, any]) => {
      if (key === 'AND') return value.every((w: Row) => matches(row, w));
      if (key === 'OR') return value.some((w: Row) => matches(row, w));
      if (value && typeof value === 'object') {
        if ('in' in value) return value.in.includes(row[key]);
        if ('not' in value) return row[key] !== value.not;
      }
      return row[key] === value;
    });
  }
  function client(): any {
    const out: any = { $queryRaw: async (sql: any) => { calls.push({ method: 'lock', sql }); return []; } };
    for (const model of Object.keys(rows)) {
      function record(method: string, args: Row) {
        calls.push({ model, method, args });
        if (`${model}.${method}` === fail) throw new Error('injected late failure');
      }
      function result(row: Row | undefined, args: Row) {
        if (!row) return null;
        if (args.select) return Object.fromEntries(Object.keys(args.select).map(key => [key, row[key]]));
        return structuredClone(args.include ? { ...row, entityLinks: rows.memoryEntityLink.filter(link => link.memoryEntryId === row.id) } : row);
      }
      out[model] = {
        findFirst: async (args: Row) => { record('findFirst', args); return result(rows[model].find(row => matches(row, args.where)), args); },
        findMany: async (args: Row = {}) => {
          record('findMany', args);
          return rows[model].filter(row => matches(row, args.where)).sort((a, b) => a.id.localeCompare(b.id)).map(row => result(row, args));
        },
        create: async (args: Row) => {
          record('create', args);
          const row = { id: `m${++serial}`, deletedAt: null, metadata: null, supersededById: null, ...args.data };
          rows[model].push(row); return structuredClone(row);
        },
        createMany: async (args: Row) => { record('createMany', args); rows[model].push(...args.data); return { count: args.data.length }; },
        update: async (args: Row) => {
          record('update', args);
          const row = rows[model].find(row => matches(row, args.where));
          assert.ok(row, `${model} update must find real row`);
          Object.assign(row, args.data); return structuredClone(row);
        },
        deleteMany: async (args: Row) => { record('deleteMany', args); const old = rows[model].length; rows[model] = rows[model].filter(row => !matches(row, args.where)); return { count: old - rows[model].length }; },
      };
    }
    return out;
  }
  const prisma = client();
  // A serialized fixture transaction models draft locking; actual concurrency is tested on PG.
  let tail: Promise<unknown> = Promise.resolve();
  prisma.$transaction = (fn: any) => {
    const next = tail.then(async () => {
      const before = structuredClone(rows);
      try { return await fn(client()); } catch (error) { for (const key of Object.keys(rows)) rows[key] = before[key]; throw error; }
    });
    tail = next.catch(() => undefined);
    return next;
  };
  const service = new AiDraftsService(prisma);
  const memory = new NovelMemoryService(prisma);
  function draft(operations: Row[] = [op()], payload: Row = {}, extra: Row = {}) {
    const row = { id: 'draft', projectId: 'p', targetType: 'memory_proposal', targetId: 'c', draftType: 'extractFacts',
      status: 'pending', deletedAt: null, sourceTaskId: null, sourceAttemptId: null,
      payload: { chapterId: 'c', chapterOrder: 4, operations, ...payload }, generationMetadata: { keep: 1 }, ...extra };
    rows.generatedDraft.push(row); return row;
  }
  return { rows, calls, service, memory, prisma, draft, fail: (value: string) => { fail = value; } };
}
function op(action = 'create', extra: Row = {}): Row {
  return { action, type: 'fact', title: '约定', content: '兑现约定', entityLinks: [], ...extra };
}
async function mixedFixture() {
  const f = fixture();
  const base = { type: 'fact', title: '原题', content: '原文', originChapterId: 'old', sourceType: 'manual', sourceId: 'author' };
  const update = await f.memory.createEntry('p', { ...base, metadata: { keep: 'old' } });
  const close = await f.memory.createEntry('p', { ...base, type: 'thread', payoffHintChapterOrder: 4 });
  const supersede = await f.memory.createEntry('p', base);
  const review = await f.memory.createEntry('p', { ...base, originChapterId: 'c', trustState: 'pinned', metadata: { needsReview: true, keep: 'review', reviewChapterVersionId: 'v' } });
  f.draft([op('create', { type: 'secret', readerKnows: false, entityLinks: [{ entityType: 'character', entityId: 'character', role: 'knows' }] }),
    op('update', { targetMemoryId: update.id, content: '新文' }),
    op('close', { targetMemoryId: close.id, type: 'thread' }),
    op('supersede', { targetMemoryId: supersede.id, title: '新约定' })]);
  return { ...f, update, close, supersede, review };
}

test('MEM43 default nonconflicts and deduplicated subset record selected applied conflict counts', async () => {
  for (const selectedIndexes of [undefined, [2, 0, 2]]) {
    const f = fixture();
    f.draft([op(), op('conflict', { targetMemoryId: 'warning', conflictReason: '冲突' }), op()]);
    const result = await f.service.applyDraft('p', 'draft', { selectedIndexes });
    assert.equal(result.status, 'applied');
    assert.equal(f.rows.memoryEntry.length, 2);
    assert.deepEqual(result.generationMetadata, { keep: 1, selectedIndexes: [0, 2], selectedCount: 2, appliedCount: 2, conflictCount: 1, appliedMemoryIds: ['m1', 'm2'] });
  }
});

test('MEM43 mixed create update close supersede writes provenance links and clears only current review', async () => {
  const f = await mixedFixture();
  const result = await f.service.applyDraft('p', 'draft', {});
  assert.equal(result.appliedTargetType, 'memory_proposal');
  assert.equal(result.appliedTargetId, 'c');
  const get = (id: string) => f.rows.memoryEntry.find(row => row.id === id)!;
  assert.equal(get(f.update.id).content, '新文');
  assert.equal(get(f.update.id).originChapterId, 'old');
  assert.equal(get(f.update.id).sourceId, 'author');
  assert.equal(get(f.close.id).status, 'closed');
  assert.equal(get(f.supersede.id).status, 'closed');
  const next = get(get(f.supersede.id).supersededById);
  assert.equal(next.sourceId, 'draft');
  assert.equal(next.sourceType, 'generated_draft');
  assert.equal(next.originChapterOrder, 4);
  assert.equal(next.trustState, 'confirmed');
  assert.equal(f.rows.memoryEntityLink.length, 1);
  assert.deepEqual(get(f.review.id).metadata, { keep: 'review', needsReview: false, reviewChapterVersionId: 'v' });
  assert.equal(get(f.review.id).trustState, 'pinned');
});

test('MEM43 late pinned failure rolls whole batch back and explicit true preserves pinned trust', async () => {
  const f = fixture();
  const pinned = await f.memory.createEntry('p', { type: 'fact', title: '铁律', content: '不可变', trustState: 'pinned' });
  f.draft([op(), op('update', { targetMemoryId: pinned.id, touchesPinned: false })]);
  const before = structuredClone(f.rows);
  await assert.rejects(f.service.applyDraft('p', 'draft'), ConflictException);
  assert.deepEqual(f.rows, before);
  await f.service.applyDraft('p', 'draft', { allowPinnedOverride: true });
  assert.equal(f.rows.memoryEntry[0].trustState, 'pinned');
  assert.equal(f.rows.memoryEntry[0].content, '兑现约定');
});

test('MEM43 conflict explicit selection and empty proposals complete without memory operations', async () => {
  for (const operations of [[], [op('conflict', { targetMemoryId: 'warning' })]]) {
    const f = fixture();
    f.draft(operations);
    const result = await f.service.applyDraft('p', 'draft', operations.length ? { selectedIndexes: [0] } : {});
    assert.equal(result.status, 'applied');
    assert.equal((result.generationMetadata as Row).appliedCount, 0);
    assert.equal(f.rows.memoryEntry.length, 0);
  }
});

test('MEM43 concurrent and repeated same draft return original applied result once', async () => {
  const f = fixture();
  f.draft();
  const results = await Promise.all([f.service.applyDraft('p', 'draft'), f.service.applyDraft('p', 'draft')]);
  assert.deepEqual(results[0], results[1]);
  assert.deepEqual(await f.service.applyDraft('p', 'draft'), results[0]);
  assert.equal(f.rows.memoryEntry.length, 1);
});

test('MEM43 malicious edited payload scope category fields and indexes reject without writes', async () => {
  for (const patch of [{ chapterId: 'old' }, { chapterOrder: 1 }, { sceneId: 'other-scene' }, { sourceVersionId: 'wrong-v' },
    { operations: [op('unknown')] }, { operations: [op('create', { sourceId: 'spoof' })] },
    { operations: [op('create', { trustState: 'pinned' })] }, { operations: [op('create', { type: 'wrong' })] },
    { operations: [op('create', { targetMemoryId: 'existing' })] }, { operations: [op('create', { entityLinks: [{ entityType: 'character', entityId: 'character-foreign', role: 'about' }] })] }]) {
    const f = fixture();
    f.draft([op()], patch);
    const before = structuredClone(f.rows);
    await assert.rejects(f.service.applyDraft('p', 'draft'));
    assert.deepEqual(f.rows, before);
  }
  for (const selectedIndexes of [[], [3], [-1], [0.5], [null], '0']) {
    const f = fixture(); f.draft();
    await assert.rejects(f.service.applyDraft('p', 'draft', { selectedIndexes } as any), BadRequestException);
  }
});

test('MEM43 real traced chapter and optional scene apply through existing references owners', async () => {
  for (const sceneId of [null, 's']) {
    const f = fixture();
    f.rows.generationTask.push({ id: 'task', projectId: 'p', chapterId: 'c', sceneId, type: 'extractFacts', status: 'succeeded', inputFrozenAt: new Date() });
    f.rows.generationTaskAttempt.push({ id: 'attempt', projectId: 'p', taskId: 'task', status: 'succeeded' });
    f.draft([op()], { sceneId, sourceVersionId: sceneId ? 'sv' : 'v' }, { sourceTaskId: 'task', sourceAttemptId: 'attempt', outputIndex: 0 });
    assert.equal((await f.service.applyDraft('p', 'draft')).status, 'applied');
  }
});

test('MEM43 final draft write failure rolls memories links chains review and draft back', async () => {
  const f = await mixedFixture();
  const before = structuredClone(f.rows);
  f.fail('generatedDraft.update');
  await assert.rejects(f.service.applyDraft('p', 'draft'), /injected late failure/);
  assert.deepEqual(f.rows, before);
});

test('MEM43 apply HTTP validates boolean override indexes unknown fields and returns stored result', async () => {
  const f = fixture();
  const target = await f.memory.createEntry('p', { type: 'fact', title: '铁律', content: '不变', trustState: 'pinned' });
  f.draft([op(), op('update', { targetMemoryId: target.id, touchesPinned: false })]);
  // tsx does not emit the constructor metadata supplied by the production Nest build.
  Reflect.defineMetadata('design:paramtypes', [AiDraftsService], AiDraftsController);
  const app = await NestFactory.create({
    module: class TestModule {},
    controllers: [AiDraftsController],
    providers: [{ provide: AiDraftsService, useValue: f.service }],
  }, { logger: false });
  app.useGlobalFilters(new HttpExceptionFilter());
  try {
    await app.listen(0, '127.0.0.1');
    const url = `${await app.getUrl()}/projects/p/ai-drafts/draft/apply`;
    const post = (body: unknown) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    for (const body of [{ allowPinnedOverride: null }, { allowPinnedOverride: 'true' }, { override: true },
      { selectedIndexes: [] }, { selectedIndexes: [99] }]) {
      const response = await post(body);
      assert.equal(response.status, 400);
      assert.equal(f.rows.generatedDraft[0].status, 'pending');
      assert.equal(f.rows.memoryEntry.length, 1);
    }
    assert.equal((await post({})).status, 409);
    const response = await post({ allowPinnedOverride: true });
    assert.equal(response.status, 201);
    const applied = await response.json();
    assert.equal(applied.status, 'applied');
    assert.deepEqual(await (await post({})).json(), applied);
    assert.equal(f.rows.memoryEntry.length, 2);
  } finally {
    await app.close();
  }
});

test('MEM43 lock protocol precedes project chapter draft and memory writes', async () => {
  const f = fixture(); f.draft();
  await f.service.applyDraft('p', 'draft');
  const locks = f.calls.filter(call => call.method === 'lock').map(call => call.sql);
  assert.match(locks[0].sql, /pg_advisory_xact_lock/);
  assert.deepEqual(locks[0].values, ['chapter-order:p']);
  assert.match(locks[1].sql, /"Project".*FOR SHARE/);
  assert.match(locks[2].sql, /"Chapter".*FOR UPDATE/);
  assert.match(locks[3].sql, /"GeneratedDraft".*FOR UPDATE/);
  assert.equal(f.calls.findIndex(call => call.model === 'memoryEntry' && call.method === 'create') > f.calls.findIndex(call => call.sql === locks[3]), true);
});

test('MEM43 foreign deleted superseded targets and withdrawn chapter reject pending atomically', async () => {
  for (const action of ['update', 'close', 'supersede']) {
    for (const patch of [{ projectId: 'q' }, { deletedAt: new Date() }, { supersededById: 'next' }]) {
      const f = fixture();
      const target = await f.memory.createEntry('p', { type: 'fact', title: '旧', content: '旧' });
      Object.assign(f.rows.memoryEntry[0], patch);
      f.draft([op(), op(action, { targetMemoryId: target.id })]);
      const before = structuredClone(f.rows);
      await assert.rejects(f.service.applyDraft('p', 'draft'));
      assert.deepEqual(f.rows, before);
    }
  }
  for (const status of ['failed', 'discarded', 'superseded', 'conflict']) {
    const f = fixture(); f.draft([op()], {}, { status });
    await assert.rejects(f.service.applyDraft('p', 'draft'), /only pending/);
    assert.equal(f.rows.memoryEntry.length, 0);
  }
  for (const patch of [{ deletedAt: new Date() }, { status: 'archived' }]) {
    const f = fixture(); f.draft(); Object.assign(f.rows.chapter[0], patch);
    await assert.rejects(f.service.applyDraft('p', 'draft'));
    assert.equal(f.rows.generatedDraft[0].status, 'pending');
  }
  const f = fixture(); f.draft([op()], {}, { draftType: 'generateScene' });
  await assert.rejects(f.service.applyDraft('p', 'draft'), /extractFacts/);
});

test('MEM43 update omitted optional fields preserves origin provenance and knowledge links', async () => {
  const f = fixture();
  const target = await f.memory.createEntry('p', {
    type: 'secret', title: '秘', content: '秘密', readerKnows: false, importance: 5,
    evidenceSummary: '证据', originChapterId: 'old', sourceType: 'manual', sourceId: 'author',
    entityLinks: [{ entityType: 'character', entityId: 'character', role: 'knows' }],
  });
  const operation = op('update', { type: 'secret', targetMemoryId: target.id });
  delete operation.entityLinks;
  f.draft([operation]);
  await f.service.applyDraft('p', 'draft');
  const result = await f.memory.getEntry('p', target.id);
  assert.equal(result.readerKnows, false);
  assert.equal(result.importance, 5);
  assert.equal(result.evidenceSummary, '证据');
  assert.equal(result.originChapterId, 'old');
  assert.equal(result.sourceId, 'author');
  assert.equal(result.entityLinks.length, 1);
});

test('MEM43 pinned close and supersede require explicit true and never unpin existing memory', async () => {
  for (const action of ['close', 'supersede']) {
    const f = fixture();
    const target = await f.memory.createEntry('p', { type: 'fact', title: '铁律', content: '原', trustState: 'pinned' });
    f.draft([op(), op(action, { targetMemoryId: target.id, touchesPinned: false })]);
    const before = structuredClone(f.rows);
    await assert.rejects(f.service.applyDraft('p', 'draft'), ConflictException);
    assert.deepEqual(f.rows, before);
    await f.service.applyDraft('p', 'draft', { allowPinnedOverride: true });
    const original = await f.memory.getEntry('p', target.id);
    assert.equal(original.trustState, 'pinned');
    assert.equal(original.status, 'closed');
    if (action === 'supersede') assert.equal((await f.memory.getEntry('p', original.supersededById!)).trustState, 'confirmed');
  }
});

test('MEM43 edited traced categories sources and source versions cannot bypass actual scope', async () => {
  for (const patch of [{ type: 'generateScene' }, { chapterId: 'foreign' }, { sceneId: 'other-scene' }, { projectId: 'q' }]) {
    const f = fixture();
    f.rows.generationTask.push({ id: 'task', projectId: 'p', chapterId: 'c', sceneId: 's', type: 'extractFacts', status: 'succeeded', inputFrozenAt: new Date(), ...patch });
    f.rows.generationTaskAttempt.push({ id: 'attempt', projectId: 'p', taskId: 'task', status: 'succeeded' });
    f.draft([op()], {}, { sourceTaskId: 'task', sourceAttemptId: 'attempt', outputIndex: 0 });
    const before = structuredClone(f.rows);
    await assert.rejects(f.service.applyDraft('p', 'draft'));
    assert.deepEqual(f.rows, before);
  }
  for (const extra of [{ sourceTaskId: 'missing' }, { sourceAttemptId: 'missing' }, { outputIndex: -1 }]) {
    const f = fixture(); f.draft([op()], {}, extra);
    await assert.rejects(f.service.applyDraft('p', 'draft'));
    assert.equal(f.rows.memoryEntry.length, 0);
  }
  const f = fixture(); f.draft([op()], { sceneId: 's', sourceVersionId: 'v' });
  await assert.rejects(f.service.applyDraft('p', 'draft'), /SceneVersion/);
});

if (process.env.MEM43_TEST_DATABASE_URL) {
  async function ownedFixture() {
    const url = new URL(process.env.MEM43_TEST_DATABASE_URL!);
    assert.equal(url.hostname, '127.0.0.1');
    assert.ok(Number(url.port) > 49000);
    assert.equal(url.pathname, '/mem43_owned');
    const first = new PrismaClient({ datasourceUrl: url.toString() });
    const second = new PrismaClient({ datasourceUrl: url.toString() });
    try {
      const project = await first.project.create({ data: { title: 'MEM43 owned fixture' } });
      const chapter = await first.chapter.create({ data: { projectId: project.id, title: '当前章', orderIndex: 4 } });
      const old = await first.chapter.create({ data: { projectId: project.id, title: '此前章', orderIndex: 1 } });
      const character = await first.character.create({ data: { projectId: project.id, name: '知情人' } });
      const memory = new NovelMemoryService(first as any);
      const service = new AiDraftsService(first as any), other = new AiDraftsService(second as any);
      const createDraft = (operations: Row[]) => first.generatedDraft.create({ data: {
        projectId: project.id, targetType: 'memory_proposal', targetId: chapter.id, draftType: 'extractFacts',
        payload: { chapterId: chapter.id, chapterOrder: 4, operations }, generationMetadata: { keep: 'draft' },
      } });
      const entries = () => first.memoryEntry.findMany({ where: { projectId: project.id }, orderBy: { id: 'asc' } });
      const links = () => first.memoryEntityLink.findMany({ where: { projectId: project.id }, orderBy: { id: 'asc' } });
      const cleanup = async () => {
        try { await first.project.delete({ where: { id: project.id } }); }
        finally { await Promise.all([first.$disconnect(), second.$disconnect()]); }
      };
      return { first, second, project, chapter, old, character, memory, service, other, createDraft, entries, links, cleanup };
    } catch (error) {
      await Promise.all([first.$disconnect(), second.$disconnect()]);
      throw error;
    }
  }

  test('MEM43 owned PG mixed operations provenance links chain review and other chapter truth', { timeout: 30000 }, async () => {
    const f = await ownedFixture();
    try {
      const base = { type: 'fact', title: '原', content: '原文', originChapterId: f.old.id, sourceType: 'manual', sourceId: 'author' };
      const update = await f.memory.createEntry(f.project.id, base);
      const close = await f.memory.createEntry(f.project.id, { ...base, type: 'thread', payoffHintChapterOrder: 4 });
      const supersede = await f.memory.createEntry(f.project.id, base);
      const review = await f.memory.createEntry(f.project.id, { ...base, originChapterId: f.chapter.id, trustState: 'pinned', metadata: { needsReview: true, keep: 1, reviewChapterVersionId: 'original' } });
      const other = await f.memory.createEntry(f.project.id, { ...base, metadata: { needsReview: true, keep: 2 } });
      const draft = await f.createDraft([op('create', { type: 'secret', readerKnows: false, entityLinks: [{ entityType: 'character', entityId: f.character.id, role: 'knows' }] }),
        op('update', { targetMemoryId: update.id }), op('close', { type: 'thread', targetMemoryId: close.id }),
        op('supersede', { targetMemoryId: supersede.id }), op('conflict', { targetMemoryId: review.id })]);
      const result = await f.service.applyDraft(f.project.id, draft.id);
      assert.equal((result.generationMetadata as Row).appliedCount, 4);
      assert.equal((result.generationMetadata as Row).conflictCount, 1);
      const get = (id: string) => f.memory.getEntry(f.project.id, id);
      assert.equal((await get(update.id)).sourceId, 'author');
      assert.equal((await get(update.id)).originChapterId, f.old.id);
      assert.equal((await get(close.id)).status, 'closed');
      const previous = await get(supersede.id);
      assert.equal(previous.status, 'closed');
      const next = await get(previous.supersededById!);
      assert.equal(next.sourceId, draft.id);
      assert.equal(next.sourceType, 'generated_draft');
      assert.equal(next.originChapterOrder, 4);
      assert.equal(next.trustState, 'confirmed');
      assert.equal((await f.links()).length, 1);
      assert.deepEqual((await get(review.id)).metadata, { needsReview: false, keep: 1, reviewChapterVersionId: 'original' });
      assert.equal((await get(review.id)).trustState, 'pinned');
      assert.deepEqual((await get(other.id)).metadata, { needsReview: true, keep: 2 });
    } finally { await f.cleanup(); }
  });

  test('MEM43 owned PG late pinned or deleted targets roll back writes and explicit override succeeds', { timeout: 30000 }, async () => {
    const f = await ownedFixture();
    try {
      const pinned = await f.memory.createEntry(f.project.id, { type: 'fact', title: '铁律', content: '原', trustState: 'pinned' });
      const deleted = await f.memory.createEntry(f.project.id, { type: 'fact', title: '删', content: '原' });
      await f.memory.deleteEntry(f.project.id, deleted.id);
      for (const target of [pinned, deleted]) {
        const draft = await f.createDraft([op('create', { type: 'secret', entityLinks: [{ entityType: 'character', entityId: f.character.id, role: 'knows' }] }), op('update', { targetMemoryId: target.id, touchesPinned: false })]);
        const before = await f.entries();
        const beforeLinks = await f.links();
        await assert.rejects(f.service.applyDraft(f.project.id, draft.id));
        assert.deepEqual(await f.entries(), before);
        assert.deepEqual(await f.links(), beforeLinks);
        assert.equal((await f.first.generatedDraft.findUniqueOrThrow({ where: { id: draft.id } })).status, 'pending');
        if (target.id === pinned.id) {
          await f.service.applyDraft(f.project.id, draft.id, { allowPinnedOverride: true });
          assert.equal((await f.memory.getEntry(f.project.id, pinned.id)).trustState, 'pinned');
        }
      }
    } finally { await f.cleanup(); }
  });

  test('MEM43 owned PG final draft update fault rolls back create links close supersession and review', { timeout: 30000 }, async () => {
    const f = await ownedFixture();
    try {
      const base = { type: 'fact', title: '原', content: '原文', originChapterId: f.chapter.id, metadata: { needsReview: true, keep: 1 } };
      const close = await f.memory.createEntry(f.project.id, base);
      const supersede = await f.memory.createEntry(f.project.id, base);
      const draft = await f.createDraft([op('create', { type: 'secret', entityLinks: [{ entityType: 'character', entityId: f.character.id, role: 'knows' }] }),
        op('close', { targetMemoryId: close.id }), op('supersede', { targetMemoryId: supersede.id })]);
      const before = await f.entries();
      // Override only this fixture client's transaction delegate after actual owner writes.
      const faulty = f.first.$extends({ query: { generatedDraft: { async update({ args, query }) {
        if (args.where.id === draft.id && args.data.status === 'applied') throw new Error('MEM43 final write injected');
        return query(args);
      } } } });
      await assert.rejects(new AiDraftsService(faulty as any).applyDraft(f.project.id, draft.id), /MEM43 final write injected/);
      assert.deepEqual(await f.entries(), before);
      assert.deepEqual(await f.links(), []);
      assert.equal((await f.first.generatedDraft.findUniqueOrThrow({ where: { id: draft.id } })).status, 'pending');
    } finally { await f.cleanup(); }
  });

  test('MEM43 owned PG two independent clients apply same draft once and replay after target withdrawal', { timeout: 30000 }, async () => {
    const f = await ownedFixture();
    try {
      const draft = await f.createDraft([op()]);
      const results = await Promise.all([f.service.applyDraft(f.project.id, draft.id), f.other.applyDraft(f.project.id, draft.id)]);
      assert.deepEqual(results[0], results[1]);
      assert.equal((await f.entries()).length, 1);
      await f.second.chapter.update({ where: { id: f.chapter.id }, data: { status: 'archived', deletedAt: new Date() } });
      assert.deepEqual(await f.service.applyDraft(f.project.id, draft.id), results[0]);
      assert.equal((await f.entries()).length, 1);
    } finally { await f.cleanup(); }
  });

  test('MEM43 owned PG waits for pinned and chapter revocation locks then reads committed real state', { timeout: 30000 }, async () => {
    const f = await ownedFixture();
    try {
      const waitForDatabaseLock = async () => {
        for (let attempt = 0; attempt < 200; attempt++) {
          const [state] = await f.second.$queryRaw<Array<{ count: number }>>`
            SELECT count(*)::int AS count FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()
          `;
          if (state.count > 0) return;
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.fail('apply must actually wait on a PostgreSQL lock before fixture commits');
      };
      const target = await f.memory.createEntry(f.project.id, { type: 'fact', title: '原', content: '原' });
      const draft = await f.createDraft([op(), op('update', { targetMemoryId: target.id, touchesPinned: false })]);
      let release!: () => void, acquired!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      const ready = new Promise<void>(resolve => { acquired = resolve; });
      const blocker = f.second.$transaction(async tx => {
        await new NovelMemoryService(f.second as any).withClient(tx).pinEntry(f.project.id, target.id);
        acquired(); await gate;
      });
      await ready;
      const applying = f.service.applyDraft(f.project.id, draft.id).catch(error => error);
      try { await waitForDatabaseLock(); } finally { release(); await blocker; }
      assert.ok(await applying instanceof ConflictException);
      assert.equal((await f.entries()).length, 1);
      assert.equal((await f.memory.getEntry(f.project.id, target.id)).trustState, 'pinned');

      const revoked = await f.createDraft([op()]);
      let releaseChapter!: () => void, acquiredChapter!: () => void;
      const chapterGate = new Promise<void>(resolve => { releaseChapter = resolve; });
      const chapterReady = new Promise<void>(resolve => { acquiredChapter = resolve; });
      const deleting = f.second.$transaction(async tx => {
        await tx.chapter.update({ where: { id: f.chapter.id }, data: { status: 'archived', deletedAt: new Date() } });
        acquiredChapter(); await chapterGate;
      });
      await chapterReady;
      const rejected = f.other.applyDraft(f.project.id, revoked.id).catch(error => error);
      try { await waitForDatabaseLock(); } finally { releaseChapter(); await deleting; }
      assert.ok(await rejected instanceof Error);
      assert.equal((await f.first.generatedDraft.findUniqueOrThrow({ where: { id: revoked.id } })).status, 'pending');
      assert.equal((await f.entries()).length, 1);
    } finally { await f.cleanup(); }
  });
}
