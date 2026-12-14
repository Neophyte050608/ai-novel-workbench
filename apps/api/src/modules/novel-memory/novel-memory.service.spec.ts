import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { NovelMemoryService } from './novel-memory.service';
import { NovelMemoryController } from './novel-memory.controller';
import { NestFactory } from '@nestjs/core';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';

type Row = Record<string, any>;
function fixture() {
  const rows: Record<string, Row[]> = {
    project: [{ id: 'p', deletedAt: null }, { id: 'q', deletedAt: null }],
    chapter: [{ id: 'c', projectId: 'p', deletedAt: null, orderIndex: 4 }, { id: 'd', projectId: 'q', deletedAt: null, orderIndex: 2 }],
    scene: [{ id: 's', projectId: 'p', chapterId: 'c', deletedAt: null }],
    chapterVersion: [{ id: 'v', chapterId: 'c' }],
    memoryEntry: [], memoryEntityLink: [],
  };
  for (const type of ['character', 'location', 'faction', 'species', 'worldRule', 'storyItem', 'ability']) {
    rows[type] = [{ id: type, projectId: 'p', deletedAt: null }, { id: `${type}-foreign`, projectId: 'q', deletedAt: null }];
  }
  const calls: Row[] = [];
  let fail = '';
  let serial = 0;
  function matches(row: Row, where: Row = {}): boolean {
    return Object.entries(where).every(([key, value]: [string, any]) => {
      if (key === 'AND') return value.every((w: Row) => matches(row, w));
      if (key === 'OR') return value.some((w: Row) => matches(row, w));
      if (key === 'NOT') return !matches(row, value);
      if (key === 'entityLinks') return rows.memoryEntityLink.some(link => link.memoryEntryId === row.id && matches(link, value.some));
      if (value && typeof value === 'object') {
        if ('path' in value) {
          const actual = row[key]?.[value.path[0]] ?? null;
          if ('not' in value) return actual !== value.not;
          return actual === (value.equals === Prisma.AnyNull ? null : value.equals);
        }
        if ('equals' in value) return row[key] === (value.equals === Prisma.DbNull ? null : value.equals);
        if ('in' in value) return value.in.includes(row[key]);
        if ('not' in value) return row[key] !== value.not;
        if ('contains' in value) return String(row[key]).toLowerCase().includes(value.contains.toLowerCase());
        if ('lte' in value) return row[key] !== null && row[key] <= value.lte;
      }
      return row[key] === value;
    });
  }
  function client(bound: boolean): any {
    const out: any = { $queryRaw: async (sql: any) => { calls.push({ method: 'lock', bound, sql }); return []; } };
    for (const model of Object.keys(rows)) {
      function record(method: string, args: Row) {
        calls.push({ model, method, bound, args });
        if (`${model}.${method}` === fail) throw new Error('injected failure');
      }
      function result(row: Row | undefined, args: Row) {
        if (!row) return null;
        if (args.select) return Object.fromEntries(Object.keys(args.select).map(key => [key, row[key]]));
        return args.include ? { ...row, entityLinks: rows.memoryEntityLink.filter(link => link.memoryEntryId === row.id) } : row;
      }
      out[model] = {
        findFirst: async (args: Row) => { record('findFirst', args); return result(rows[model].find(row => matches(row, args.where)), args); },
        findMany: async (args: Row = {}) => {
          record('findMany', args);
          let found = rows[model].filter(row => matches(row, args.where));
          const orders = Array.isArray(args.orderBy) ? args.orderBy : args.orderBy ? [args.orderBy] : [];
          found = [...found].sort((a, b) => {
            for (const order of orders) for (const [key, direction] of Object.entries(order) as [string, any][]) {
              if (a[key] === b[key]) continue;
              if (a[key] == null) return 1;
              if (b[key] == null) return -1;
              return (a[key] > b[key] ? 1 : -1) * ((direction.sort ?? direction) === 'desc' ? -1 : 1);
            }
            return 0;
          });
          return found.slice(args.skip ?? 0, args.take == null ? undefined : (args.skip ?? 0) + args.take).map(row => result(row, args));
        },
        count: async (args: Row) => { record('count', args); return rows[model].filter(row => matches(row, args.where)).length; },
        create: async (args: Row) => {
          record('create', args);
          const row = { id: `m${++serial}`, deletedAt: null, readerKnows: null, payoffHintChapterOrder: null, originChapterId: null, originChapterOrder: null, metadata: null, supersededById: null, ...args.data };
          rows[model].push(row); return row;
        },
        createMany: async (args: Row) => { record('createMany', args); rows[model].push(...args.data); return { count: args.data.length }; },
        update: async (args: Row) => {
          record('update', args);
          const row = rows[model].find(row => matches(row, args.where))!;
          Object.assign(row, args.data);
          if (row.metadata === Prisma.DbNull) row.metadata = null;
          return row;
        },
        updateMany: async (args: Row) => { record('updateMany', args); const found = rows[model].filter(row => matches(row, args.where)); found.forEach(row => Object.assign(row, args.data)); return { count: found.length }; },
        deleteMany: async (args: Row) => { record('deleteMany', args); const old = rows[model].length; rows[model] = rows[model].filter(row => !matches(row, args.where)); return { count: old - rows[model].length }; },
      };
    }
    return out;
  }
  const tx = client(true);
  const prisma = client(false);
  prisma.$transaction = async (fn: any) => {
    calls.push({ method: 'transaction' });
    const before = structuredClone(rows);
    try { return await fn(tx); } catch (error) { for (const key of Object.keys(rows)) rows[key] = before[key]; throw error; }
  };
  return { rows, calls, prisma, tx, service: new NovelMemoryService(prisma), fail: (value: string) => { fail = value; } };
}
const input = { type: 'fact', title: '  约定  ', content: '  必须兑现  ' };

test('MEM43 clear review locks ordered current live entries and preserves metadata pinned and other scopes', async () => {
  const { service, rows, calls, tx } = fixture();
  rows.chapter.push({ id: 'old', projectId: 'p', deletedAt: null, status: 'draft', orderIndex: 1 });
  const base = { projectId: 'p', type: 'fact', title: '铁律', content: '原文', trustState: 'pinned', originChapterId: 'c', deletedAt: null,
    metadata: { needsReview: true, keep: 7, reviewChapterVersionId: 'v' } };
  rows.memoryEntry.push({ ...base, id: 'z' }, { ...base, id: 'a' }, { ...base, id: 'other', originChapterId: 'old' },
    { ...base, id: 'foreign', projectId: 'q' }, { ...base, id: 'deleted', deletedAt: new Date() });
  const before = structuredClone(rows.memoryEntry);
  await service.withClient(tx).clearChapterEntriesReview('p', 'c');
  assert.equal(calls.filter(call => call.method === 'transaction').length, 0);
  assert.deepEqual(calls.filter(call => call.model === 'memoryEntry' && call.method === 'update').map(call => call.args.where.id), ['a', 'z']);
  for (const entry of rows.memoryEntry) {
    const old = before.find(row => row.id === entry.id)!;
    assert.deepEqual(entry, ['a', 'z'].includes(entry.id) ? { ...old, metadata: { ...old.metadata, needsReview: false } } : old);
  }
  const locks = calls.filter(call => call.method === 'lock').map(call => call.sql.sql);
  assert.match(locks[0], /pg_advisory_xact_lock/);
  assert.match(locks.at(-1), /ORDER BY id FOR UPDATE/);
});

test('MEM43 clear review rejects invalid deleted foreign archived scope and rolls late metadata failure back', async () => {
  const { service, rows, fail } = fixture();
  rows.chapter.push({ id: 'archived', projectId: 'p', deletedAt: null, status: 'archived', orderIndex: 5 });
  rows.memoryEntry.push({ id: 'm', projectId: 'p', originChapterId: 'c', deletedAt: null, metadata: { needsReview: true, keep: 1 } });
  for (const [projectId, chapterId] of [['', 'c'], ['p', ''], ['q', 'c'], ['p', 'd'], ['p', 'archived'], ['missing', 'c']]) {
    await assert.rejects(service.clearChapterEntriesReview(projectId, chapterId));
  }
  const before = structuredClone(rows);
  fail('memoryEntry.update');
  await assert.rejects(service.clearChapterEntriesReview('p', 'c'), /injected failure/);
  assert.deepEqual(rows, before);
});

test('MEM-4.1 extraction read rejects invalid scope before reads and unknown/deleted project before memory', async () => {
  const { service, calls, rows } = fixture();
  for (const projectId of ['', ' ', null, 7]) {
    await assert.rejects(() => service.listForExtractionContext(projectId as any, 0), BadRequestException);
  }
  for (const order of [undefined, null, '0', -1, 0.5, NaN, Infinity, 2147483648, Number.MAX_SAFE_INTEGER]) {
    await assert.rejects(() => service.listForExtractionContext('p', order as any), BadRequestException);
  }
  assert.equal(calls.length, 0);
  rows.project.push({ id: 'deleted', deletedAt: new Date() });
  for (const id of ['missing', 'deleted']) {
    await assert.rejects(() => service.listForExtractionContext(id, 0), NotFoundException);
  }
  assert.equal(calls.filter(call => call.model === 'memoryEntry').length, 0);
});

test('MEM-4.1 extraction reads one stable active 60 projection including auto and pinned with no future bypass or writes', async () => {
  const { service, calls, rows } = fixture();
  const base = { projectId: 'p', type: 'fact', title: '原题', content: ' 原文 ', trustState: 'auto',
    status: 'active', deletedAt: null, importance: 3, originChapterOrder: null, payoffHintChapterOrder: null };
  for (let i = 65; i >= 0; i--) rows.memoryEntry.push({ ...base, id: `m${String(i).padStart(3, '0')}`,
    trustState: ['auto', 'confirmed', 'pinned'][i % 3], originChapterOrder: i % 2 ? 0 : null });
  for (const patch of [{ id: 'future', trustState: 'pinned', originChapterOrder: 1 },
    { id: 'foreign', projectId: 'q' }, { id: 'deleted', deletedAt: new Date() },
    { id: 'closed', status: 'closed' }]) rows.memoryEntry.push({ ...base, importance: 5, ...patch });
  const before = structuredClone(rows);
  const result = await service.listForExtractionContext('p', 0);
  assert.deepEqual(result.map(row => row.id), Array.from({ length: 60 }, (_, i) => `m${String(i).padStart(3, '0')}`));
  assert.deepEqual(new Set(result.map(row => row.trustState)), new Set(['auto', 'confirmed', 'pinned']));
  assert.deepEqual(calls.map(call => `${call.model}.${call.method}`), ['project.findFirst', 'memoryEntry.findMany']);
  assert.deepEqual(calls[1].args, {
    where: { projectId: 'p', deletedAt: null, status: 'active', OR: [
      { originChapterOrder: null }, { originChapterOrder: { lte: 0 } },
    ] },
    take: 60, orderBy: [{ importance: 'desc' }, { id: 'asc' }],
    select: { id: true, type: true, title: true, content: true, trustState: true, payoffHintChapterOrder: true },
  });
  assert.deepEqual(rows, before);
  rows.memoryEntry.find(row => row.id === 'm065')!.importance = 5;
  assert.equal((await service.listForExtractionContext('p', 2147483647))[0].id, 'future');
  assert.equal((await service.listForExtractionContext('p', 0))[0].id, 'm065');
});

test('manual CRUD validates scalars, flags, enums and required text without Prisma operation objects', async () => {
  const { service } = fixture();
  for (const patch of [{ title: '' }, { content: null }, { type: 'bad' }, { status: 'draft' }, { trustState: 'bad' }, { importance: 0 }, { importance: 6 }, { importance: '3' }, { title: { set: 'x' } }, { readerKnows: 'false' }, { allowPinnedOverride: 'true' }, { originChapterOrder: -1 }, { metadata: { x: undefined } }]) {
    await assert.rejects(service.createEntry('p', { ...input, ...patch } as any), BadRequestException);
  }
  const entry = await service.createEntry('p', input);
  assert.equal(entry.title, '约定');
  assert.equal(entry.content, '必须兑现');
  assert.equal(entry.trustState, 'confirmed');
  assert.equal(entry.sourceType, 'manual');
  for (const patch of [{}, { content: '' }, { title: null }, { allowPinnedOverride: true }]) await assert.rejects(service.updateEntry('p', entry.id, patch as any), BadRequestException);
  await assert.rejects(service.getEntry('q', entry.id), NotFoundException);
  await assert.rejects(service.createEntry('missing', input), NotFoundException);
  await service.updateEntry('p', entry.id, { content: '修改', metadata: { keep: 1 } });
  await service.closeEntry('p', entry.id);
  await service.reopenEntry('p', entry.id);
  await service.deleteEntry('p', entry.id);
  await assert.rejects(service.getEntry('p', entry.id), NotFoundException);
});

test('all seven link types, both roles, dedupe, explicit replace and type transition preserve valid links', async () => {
  const { service, rows } = fixture();
  const entityLinks = ['character', 'location', 'faction', 'species', 'world_rule', 'story_item', 'ability'].map(entityType => ({
    entityType, entityId: ({ world_rule: 'worldRule', story_item: 'storyItem' } as Row)[entityType] ?? entityType, role: 'about',
  }));
  const entry = await service.createEntry('p', { ...input, type: 'secret', readerKnows: false, entityLinks: [...entityLinks, entityLinks[0], { ...entityLinks[0], role: 'knows' }] });
  assert.equal(entry.readerKnows, false);
  assert.equal((await service.getEntry('p', entry.id)).entityLinks.length, 8);
  await service.updateEntry('p', entry.id, { content: 'new' });
  assert.equal(rows.memoryEntityLink.length, 8);
  await service.updateEntry('p', entry.id, { type: 'thread', payoffHintChapterOrder: 0 });
  assert.equal(rows.memoryEntityLink.length, 7);
  assert.equal(rows.memoryEntry[0].readerKnows, null);
  await service.updateEntry('p', entry.id, { entityLinks: [] });
  assert.equal(rows.memoryEntityLink.length, 0);
  for (const link of [{ ...entityLinks[0], role: 'knows' }, { ...entityLinks[0], role: 'unaware' }, { ...entityLinks[0], entityType: 'bad' }, { ...entityLinks[0], entityId: 'character-foreign' }, { ...entityLinks[0], entityId: { set: 'character' } }]) {
    await assert.rejects(service.createEntry('p', { ...input, entityLinks: [link] } as any), link.entityId === 'character-foreign' ? NotFoundException : BadRequestException);
  }
});

test('origins validate chapter, scene and last chapter scope and canonicalize real chapter order', async () => {
  const { service, rows } = fixture();
  const entry = await service.createEntry('p', { ...input, originChapterId: 'c', originSceneId: 's' });
  assert.equal(entry.originChapterOrder, 4);
  await assert.rejects(service.createEntry('p', { ...input, originChapterId: 'c', originChapterOrder: 0 }), BadRequestException);
  await assert.rejects(service.createEntry('p', { ...input, originChapterOrder: 0 }), BadRequestException);
  for (const patch of [{ originChapterId: 'd' }, { lastChapterId: 'd' }, { originSceneId: 'missing' }, { originChapterId: 'd', originSceneId: 's' }]) await assert.rejects(service.createEntry('p', { ...input, ...patch }), NotFoundException);
  rows.chapter.push({ id: 'c2', projectId: 'p', orderIndex: 6, deletedAt: null });
  await assert.rejects(service.updateEntry('p', entry.id, { originChapterId: 'c2' }), BadRequestException);
  rows.chapter[0].orderIndex = 7;
  await service.syncOriginChapterOrders('p', [{ id: 'c', orderIndex: 7 }]);
  assert.equal(rows.memoryEntry[0].originChapterOrder, 7);
  await assert.rejects(service.syncOriginChapterOrders('p', [{ id: 'c', orderIndex: '0' } as any]), BadRequestException);
});

test('pinned protection reads actual state for update, close, delete and supersede, explicit true permits without unpin', async () => {
  const { service } = fixture();
  const entry = await service.createEntry('p', input);
  await service.pinEntry('p', entry.id);
  for (const action of [
    () => service.updateEntry('p', entry.id, { content: 'x' }),
    () => service.closeEntry('p', entry.id),
    () => service.deleteEntry('p', entry.id),
    () => service.supersedeEntry('p', entry.id, input),
  ]) await assert.rejects(action(), ConflictException);
  assert.equal((await service.reopenEntry('p', entry.id)).trustState, 'pinned');
  await service.updateEntry('p', entry.id, { content: 'x', allowPinnedOverride: true });
  assert.equal((await service.getEntry('p', entry.id)).trustState, 'pinned');
  await service.closeEntry('p', entry.id, { allowPinnedOverride: true });
  await service.reopenEntry('p', entry.id);
  await service.deleteEntry('p', entry.id, { allowPinnedOverride: true });
});

test('transactions bind every validation/write/link/lock and roll back create, replace and supersede last-write faults', async () => {
  const f = fixture();
  f.fail('memoryEntityLink.createMany');
  await assert.rejects(f.service.createEntry('p', { ...input, entityLinks: [{ entityType: 'character', entityId: 'character', role: 'about' }] }), /injected/);
  assert.equal(f.rows.memoryEntry.length, 0);
  f.fail('');
  const first = await f.service.createEntry('p', input);
  f.fail('memoryEntityLink.createMany');
  await assert.rejects(f.service.updateEntry('p', first.id, { content: 'changed', entityLinks: [{ entityType: 'character', entityId: 'character', role: 'about' }] }), /injected/);
  assert.equal(f.rows.memoryEntry[0].content, '必须兑现');
  f.fail('memoryEntry.update');
  await assert.rejects(f.service.supersedeEntry('p', first.id, input), /injected/);
  assert.equal(f.rows.memoryEntry.length, 1);
  assert.equal(f.rows.memoryEntry[0].status, 'active');
  f.fail('');
  f.calls.splice(0);
  const next = await f.service.withClient(f.tx).supersedeEntry('p', first.id, input);
  assert.equal(f.calls.some(call => call.method === 'transaction'), false);
  assert.ok(f.calls.every(call => call.bound));
  assert.equal(f.rows.memoryEntry[0].supersededById, next.id);
  assert.equal(f.rows.memoryEntry[0].status, 'closed');
  await assert.rejects(f.service.supersedeEntry('p', first.id, input), ConflictException);
  await assert.rejects(f.service.reopenEntry('p', first.id), ConflictException);
  const last = await f.service.supersedeEntry('p', next.id, input);
  assert.notEqual(last.id, first.id);
  const locks = f.calls.filter(call => call.method === 'lock');
  assert.ok(locks.some(call => call.sql.sql.includes('"MemoryEntry"') && call.sql.sql.includes('FOR UPDATE')));
});

test('overview, filters, pagination and review markers preserve truth, content, versions and unrelated metadata', async () => {
  const f = fixture();
  const one = await f.service.createEntry('p', { ...input, originChapterId: 'c', metadata: { keep: { value: 1 } } });
  await f.service.pinEntry('p', one.id);
  await f.service.createEntry('p', { ...input, type: 'thread', title: 'late', payoffHintChapterOrder: 9 });
  await f.service.createEntry('p', { ...input, type: 'thread', title: 'near', payoffHintChapterOrder: 1 });
  await f.service.createEntry('p', { ...input, type: 'thread', title: 'unknown' });
  await f.service.createEntry('p', { ...input, type: 'secret', readerKnows: true, originChapterId: 'c', entityLinks: [{ entityType: 'character', entityId: 'character', role: 'knows' }] });
  await f.service.markChapterEntriesForReview('p', 'c', 'v');
  const kept = await f.service.getEntry('p', one.id);
  assert.equal(kept.content, '必须兑现');
  assert.equal(kept.trustState, 'pinned');
  assert.deepEqual(kept.metadata, { keep: { value: 1 }, needsReview: true, reviewChapterVersionId: 'v' });
  await f.service.updateEntry('p', one.id, { metadata: { extra: 2 }, allowPinnedOverride: true });
  assert.deepEqual(((await f.service.getEntry('p', one.id)).metadata as Row).keep, { value: 1 });
  const overview = await f.service.overview('p');
  assert.deepEqual(overview.openThreads.map(row => row.title), ['near', 'late', 'unknown']);
  assert.deepEqual(overview.counts, { activeFacts: 1, openThreads: 3, activeSecrets: 1, pinnedCount: 1, needsReviewChapters: 1 });
  assert.equal((await f.service.listEntries('p', { needsReview: 'true', pageSize: '1', page: '2' })).items.length, 1);
  assert.equal((await f.service.listEntries('p', { needsReview: 'false' })).total, 3);
  assert.equal((await f.service.listEntries('p', { entityType: 'character', entityId: 'character', type: 'secret' })).total, 1);
  assert.equal((await f.service.listEntries('p', { search: 'near' })).total, 1);
  for (const query of [{ pageSize: '101' }, { page: '-1' }, { needsReview: 'no' }, { entityId: 'character' }, { type: 'bad' }]) await assert.rejects(f.service.listEntries('p', query), BadRequestException);
  await assert.rejects(f.service.markChapterEntriesForReview('p', 'c', 'missing'), NotFoundException);
});

test('deleted projects/entities and forged chain, pinned flags or JSON never enter a write', async () => {
  const f = fixture();
  f.rows.project[1].deletedAt = new Date();
  await assert.rejects(f.service.createEntry('q', input), NotFoundException);
  f.rows.character[0].deletedAt = new Date();
  await assert.rejects(f.service.createEntry('p', { ...input, entityLinks: [{ entityType: 'character', entityId: 'character', role: 'about' }] }), NotFoundException);
  const entry = await f.service.createEntry('p', { ...input, metadata: { keep: 1 } });
  for (const patch of [
    { supersededById: entry.id }, { projectId: 'q' }, { id: entry.id }, { touchesPinned: false },
    { metadata: new Date() }, { metadata: { nested: new Date() } },
  ]) await assert.rejects(f.service.updateEntry('p', entry.id, patch as any), BadRequestException);
  await f.service.updateEntry('p', entry.id, { metadata: null });
  assert.equal((await f.service.getEntry('p', entry.id)).metadata, null);
  await f.service.updateEntry('p', entry.id, { metadata: { next: 2 } });
  assert.deepEqual((await f.service.getEntry('p', entry.id)).metadata, { next: 2 });
  assert.equal((await f.service.listEntries('p', { status: 'active', trustState: 'confirmed' })).total, 1);
  await f.service.closeEntry('p', entry.id);
  assert.equal((await f.service.listEntries('p', { status: 'closed' })).total, 1);
});

test('memory REST manual CRUD, finite pagination, filters, pinned 409 and override use the real service', async () => {
  const f = fixture();
  // tsx does not emit constructor metadata; the production Nest build does.
  Reflect.defineMetadata('design:paramtypes', [NovelMemoryService], NovelMemoryController);
  const app = await NestFactory.create({ module: class TestMemoryModule {}, controllers: [NovelMemoryController],
    providers: [{ provide: NovelMemoryService, useValue: f.service }] }, { logger: false });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new HttpExceptionFilter());
  try {
    await app.listen(0, '127.0.0.1');
    const base = `${await app.getUrl()}/api/projects/p/memories`;
    async function request(path: string, method = 'GET', body?: unknown) {
      const response = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() as any };
    }
    const created = await request('', 'POST', input);
    assert.equal(created.status, 201);
    const id = created.body.id;
    assert.equal((await request('?pageSize=101')).status, 400);
    assert.equal((await request('?needsReview=false&type=fact')).body.total, 1);
    assert.equal((await request('/overview')).body.counts.activeFacts, 1);
    assert.equal((await request(`/${id}/pin`, 'POST')).status, 201);
    assert.equal((await request(`/${id}`, 'PATCH', { content: 'blocked' })).status, 409);
    assert.equal((await request(`/${id}/close`, 'POST', { allowPinnedOverride: 'true' })).status, 400);
    assert.equal((await request(`/${id}`, 'PATCH', { content: 'changed', allowPinnedOverride: true })).status, 200);
    assert.equal((await request(`/${id}/close`, 'POST', { allowPinnedOverride: true })).status, 201);
    assert.equal((await request(`/${id}/reopen`, 'POST', {})).body.trustState, 'pinned');
    assert.equal((await request(`/${id}`, 'DELETE', { allowPinnedOverride: true })).status, 200);
    assert.equal((await request(`/${id}`)).status, 404);
  } finally {
    await app.close();
  }
});
