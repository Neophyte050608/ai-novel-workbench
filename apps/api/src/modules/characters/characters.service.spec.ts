import { strict as assert } from 'node:assert';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CharactersService } from './characters.service';

type AnyRecord = Record<string, any>;

function createPrismaStub() {
  const projects = [{ id: 'project-1', deletedAt: null }];
  const characters: AnyRecord[] = [];
  const states: AnyRecord[] = [];
  const identities: AnyRecord[] = [];
  let idCounter = 1;

  const matches = (row: AnyRecord, where: AnyRecord): boolean =>
    Object.entries(where).every(([key, value]) => {
      if (value && typeof value === 'object' && 'in' in value) {
        return value.in.includes(row[key]);
      }
      return row[key] === value;
    });

  const orderRows = (rows: AnyRecord[], orderBy?: AnyRecord | AnyRecord[]) => {
    if (!orderBy) return rows;
    const order = Array.isArray(orderBy) ? orderBy[0] : orderBy;
    const [field, direction] = Object.entries(order)[0] as [string, 'asc' | 'desc'];
    return [...rows].sort((a, b) => {
      const av = a[field] instanceof Date ? a[field].getTime() : a[field];
      const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
      if (av === bv) return 0;
      return (av > bv ? 1 : -1) * (direction === 'desc' ? -1 : 1);
    });
  };

  const makeModel = (rows: AnyRecord[], prefix: string) => ({
    findFirst: async ({ where, orderBy }: AnyRecord) => orderRows(rows.filter((row) => matches(row, where)), orderBy)[0] ?? null,
    findMany: async ({ where, orderBy }: AnyRecord) => orderRows(rows.filter((row) => matches(row, where)), orderBy),
    create: async ({ data }: AnyRecord) => {
      const now = new Date();
      const row = { id: `${prefix}-${idCounter++}`, createdAt: now, updatedAt: now, deletedAt: null, ...data };
      rows.push(row);
      return row;
    },
    update: async ({ where, data }: AnyRecord) => {
      const row = rows.find((item) => matches(item, where));
      if (!row) throw new Error(`${prefix} not found`);
      Object.assign(row, data, { updatedAt: new Date() });
      return row;
    },
    delete: async ({ where }: AnyRecord) => {
      const index = rows.findIndex((item) => matches(item, where));
      if (index < 0) throw new Error(`${prefix} not found`);
      return rows.splice(index, 1)[0];
    },
  });

  return {
    data: { projects, characters, states, identities },
    prisma: {
      project: makeModel(projects, 'project'),
      character: makeModel(characters, 'character'),
      characterState: makeModel(states, 'state'),
      characterIdentity: makeModel(identities, 'identity'),
      chapter: makeModel([], 'chapter'),
      $transaction: async (fn: any) => fn({
        $queryRaw: async () => [],
        project: makeModel(projects, 'project'),
        character: makeModel(characters, 'character'),
        characterState: makeModel(states, 'state'),
        characterIdentity: makeModel(identities, 'identity'),
        chapter: makeModel([], 'chapter'),
      }),
    },
  };
}

async function testCreateCharacterDraftFirst() {
  const { prisma } = createPrismaStub();
  const service = new CharactersService(prisma as any);

  const character = await service.createCharacter('project-1', {
    name: '  林晚  ',
    role: 'protagonist',
    sourceType: 'user',
    sourceId: 'note-1',
  });

  assert.equal(character.name, '林晚');
  assert.equal(character.projectId, 'project-1');
  assert.equal(character.canonStatus, 'draft');
  assert.equal(character.sourceType, 'user');
  assert.equal(character.sourceId, 'note-1');
}

async function testProfileUsesLatestStateAndVisibleIdentities() {
  const { prisma } = createPrismaStub();
  const service = new CharactersService(prisma as any);
  const character = await service.createCharacter('project-1', { name: '林晚' });
  await service.createState('project-1', character.id, { stage: 'old', orderIndex: 1 });
  const latest = await service.createState('project-1', character.id, { stage: 'new', orderIndex: 2 });
  const identity = await service.createIdentity('project-1', character.id, { title: '真实身份', isPublic: false });
  const deleted = await service.createIdentity('project-1', character.id, { title: '旧身份' });
  await service.deleteIdentity('project-1', character.id, deleted.id);

  const profile = await service.getProfile('project-1', character.id);

  assert.equal(profile.character.id, character.id);
  assert.equal(profile.latestState?.id, latest.id);
  assert.deepEqual(profile.identities.map((item: any) => item.id), [identity.id]);
}

async function testProjectBoundaryRejectsForeignCharacter() {
  const { prisma } = createPrismaStub();
  const service = new CharactersService(prisma as any);
  const character = await service.createCharacter('project-1', { name: '林晚' });

  await assert.rejects(
    () => service.getCharacter('project-2', character.id),
    (error) => error instanceof NotFoundException,
  );
}

async function testNumericValidationAndEmptyChapterBoundary() {
  const { prisma } = createPrismaStub();
  const service = new CharactersService(prisma as any);
  const character = await service.createCharacter('project-1', { name: '林晚' });

  await assert.rejects(
    () => service.createCharacter('project-1', { name: '林晚', importance: -1 }),
    (error) => error instanceof BadRequestException,
  );
  await assert.rejects(
    () => service.updateCharacter('project-1', character.id, { importance: 1.5 }),
    (error) => error instanceof BadRequestException,
  );
  await assert.rejects(
    () => service.createState('project-1', character.id, { chapterId: '   ' }),
    (error) => error instanceof BadRequestException,
  );
}

async function run() {
  await testSelectedBatch();
  await testCreateCharacterDraftFirst();
  await testProfileUsesLatestStateAndVisibleIdentities();
  await testProjectBoundaryRejectsForeignCharacter();
  await testNumericValidationAndEmptyChapterBoundary();
  console.log('characters service behavior tests passed');
}

async function testSelectedBatch() {
  const { prisma } = createPrismaStub();
  const service = new CharactersService(prisma as any);
  const first = await service.createCharacter('project-1', { name: '甲' });
  const second = await service.createCharacter('project-1', { name: '乙' });
  let reads = 0;
  const read = prisma.character.findMany;
  prisma.character.findMany = async (args) => { reads++; return read(args); };
  assert.deepEqual(await service.listSelectedForContext('project-1', [second.id, first.id, second.id]), [second, first, second]);
  assert.equal(reads, 1);
  assert.deepEqual(await service.listSelectedForContext('project-1', []), []);
  assert.equal(reads, 1);
  await assert.rejects(() => service.listSelectedForContext('project-1', ['missing']), NotFoundException);
  await service.deleteCharacter('project-1', first.id);
  await assert.rejects(() => service.listSelectedForContext('project-1', [first.id]), NotFoundException);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});


import { test } from 'node:test';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';

test('Character shared CRUD preserves lifecycle, JSON and parent ownership', async () => {
  const { prisma } = createPrismaStub();
  const service = new CharactersService(prisma as unknown as PrismaService);
  const first = await service.createCharacter('project-1', { name: ' first ' });
  const second = await service.createCharacter('project-1', { name: 'second' });
  assert.equal(first.canonStatus, 'draft');
  assert.equal(first.name, 'first');
  await service.confirmCharacter('project-1', first.id);
  assert.equal((await service.getCharacter('project-1', first.id)).canonStatus, 'confirmed');
  await service.archiveCharacter('project-1', first.id);
  assert.equal((await service.getCharacter('project-1', first.id)).canonStatus, 'archived');
  await assert.rejects(() => service.getCharacter('project-1', 'missing'), { message: 'Character missing not found in project project-1' });
  await service.deleteCharacter('project-1', first.id);
  await assert.rejects(() => service.getCharacter('project-1', first.id), NotFoundException);
  assert.equal((await service.getCharacter('project-1', second.id)).id, second.id);
  const state = await service.createState('project-1', second.id, { stage: ' earlier ', orderIndex: 1 });
  const third = await service.createCharacter('project-1', { name: 'third' });
  await assert.rejects(() => service.updateState('project-1', third.id, state.id, { stage: 'wrong parent' }), NotFoundException);
  assert.equal((await service.getState('project-1', second.id, state.id)).stage, 'earlier');
  await service.updateState('project-1', second.id, state.id, { stage: 'later' });
  await service.deleteState('project-1', second.id, state.id);
  assert.deepEqual(await service.listStates('project-1', second.id), []);
  const identity = await service.createIdentity('project-1', second.id, { title: ' hidden ', isPublic: false });
  assert.equal(identity.canonStatus, 'draft');
  await service.deleteIdentity('project-1', second.id, identity.id);
  assert.deepEqual(await service.listIdentities('project-1', second.id), []);
});

test('Character story draft application keeps formal provenance and stale-write rejection', async () => {
  const { prisma } = createPrismaStub();
  const service = new CharactersService(prisma as unknown as PrismaService);
  const client = { ...prisma, $queryRaw: async () => [] } as unknown as import('@prisma/client').Prisma.TransactionClient;
  const row = await service.createFromStoryDraft(client, 'project-1', 'draft-1', { name: ' reviewed ', background: ' approved ' }, 1);
  assert.equal(row.name, 'reviewed');
  assert.equal(row.canonStatus, 'confirmed');
  assert.equal(row.sourceType, 'generated_draft');
  assert.equal(row.sourceId, 'draft-1');
  const metadata = { mode: 'complete', schemaVersion: 2, fieldKeys: ['background'], baselineUpdatedAt: row.updatedAt.toISOString() };
  const updated = await service.completeFromStoryDraft(client, 'project-1', row.id, { background: 'new' }, metadata);
  assert.equal(updated.background, 'new');
  await assert.rejects(() => service.completeFromStoryDraft(client, 'project-1', row.id, { background: 'stale' },
    { ...metadata, baselineUpdatedAt: '2000-01-01T00:00:00.000Z' }), { message: '资料已修改，请重新生成补全建议' });
  assert.equal((await service.getCharacter('project-1', row.id)).background, 'new');
});

test('MEM-1.2 states are sliced before selecting latest, with deterministic chapter/order/time/id priority', async () => {
  const chapters = [
    { id: 'first', projectId: 'p', orderIndex: 1, status: 'draft', deletedAt: null },
    { id: 'second', projectId: 'p', orderIndex: 2, status: 'draft', deletedAt: null },
    { id: 'future', projectId: 'p', orderIndex: 5, status: 'draft', deletedAt: null },
    { id: 'foreign', projectId: 'foreign', orderIndex: 1, status: 'draft', deletedAt: null },
    { id: 'deleted', projectId: 'p', orderIndex: 1, status: 'draft', deletedAt: new Date() },
    { id: 'archived', projectId: 'p', orderIndex: 1, status: 'archived', deletedAt: null },
  ];
  const characters = [
    { id: 'hero', projectId: 'p', canonStatus: 'confirmed', deletedAt: null },
    { id: 'unlinked', projectId: 'p', canonStatus: 'confirmed', deletedAt: null },
    { id: 'draft', projectId: 'p', canonStatus: 'draft', deletedAt: null },
    { id: 'deleted', projectId: 'p', canonStatus: 'confirmed', deletedAt: new Date() },
    { id: 'foreign', projectId: 'foreign', canonStatus: 'confirmed', deletedAt: null },
  ];
  const states: AnyRecord[] = [
    { id: 'healthy', chapterId: 'first', orderIndex: 9999, physicalState: '健康', updatedAt: new Date('2030-01-01') },
    { id: 'lost-arm', chapterId: 'future', orderIndex: 999, physicalState: '断臂' },
    { id: 'no-chapter-hero', chapterId: null, orderIndex: 999 },
    ...['foreign', 'deleted', 'archived'].map((chapterId) => ({ id: `bad-${chapterId}`, chapterId, orderIndex: 999 })),
    { id: 'second-low-order', chapterId: 'second', orderIndex: 1, updatedAt: new Date('2030-01-01') },
    { id: 'second-old-time', chapterId: 'second', orderIndex: 2, updatedAt: new Date('2025-01-01') },
    { id: 'z-tie', chapterId: 'second', orderIndex: 2 },
    { id: 'a-tie', chapterId: 'second', orderIndex: 2, knownSecrets: ['真实快照'], statusNote: '实际字段' },
    { id: 'unlinked-old', characterId: 'unlinked', chapterId: null, orderIndex: 0 },
    { id: 'unlinked-old-time', characterId: 'unlinked', chapterId: null, orderIndex: 1, updatedAt: new Date('2025-01-01') },
    { id: 'z-unlinked-tie', characterId: 'unlinked', chapterId: null, orderIndex: 1 },
    { id: 'a-unlinked-tie', characterId: 'unlinked', chapterId: null, orderIndex: 1 },
    ...['draft', 'deleted', 'foreign'].map((characterId) => ({ id: `bad-character-${characterId}`, characterId, chapterId: null })),
    { id: 'foreign-state', projectId: 'foreign', chapterId: 'first', orderIndex: 999 },
  ].map((row) => ({ projectId: 'p', characterId: 'hero', updatedAt: new Date('2026-01-01'), ...row }));
  let queries = 0;
  const matches = (row: AnyRecord, where: AnyRecord): boolean => Object.entries(where).every(([key, value]) => {
    if (key === 'OR') return value.some((part: AnyRecord) => matches(row, part));
    if (value && typeof value === 'object') {
      if ('is' in value) return row[key] != null && matches(row[key], value.is);
      if ('in' in value) return value.in.includes(row[key]);
      if ('lte' in value) return row[key] <= value.lte;
      if ('not' in value) return row[key] !== value.not;
      return row[key] != null && matches(row[key], value);
    }
    return row[key] === value;
  });
  const service = new CharactersService({ characterState: { findMany: async (args: AnyRecord) => {
    queries++;
    assert.equal(args.take, undefined, 'do not take latest before filtering chapter scope');
    assert.deepEqual(args.where.characterId.in, ['hero', 'unlinked', 'draft', 'deleted', 'foreign']);
    return states.map((row) => ({ ...row, character: characters.find((character) => character.id === row.characterId),
      chapter: chapters.find((chapter) => chapter.id === row.chapterId) ?? null }))
      .filter((row) => matches(row, args.where)).map(({ character: _character, chapter, ...row }) => ({ ...row, chapter }));
  } } } as any);
  const ids = ['hero', 'unlinked', 'hero', 'draft', 'deleted', 'foreign'];
  const first = await service.listLatestStatesAsOfChapterForContext('p', ids, 1);
  assert.deepEqual(first.map((row) => row.id), ['healthy', 'a-unlinked-tie']);
  const second = await service.listLatestStatesAsOfChapterForContext('p', ids, 2);
  assert.deepEqual(second.map((row) => row.id), ['a-tie', 'a-unlinked-tie']);
  assert.deepEqual(second[0].knownSecrets, ['真实快照']);
  assert.equal(second[0].statusNote, '实际字段');
  assert.equal(Object.hasOwn(second[0], 'chapter'), false);
  assert.equal(queries, 2, 'one batch for any number of selected characters');
  assert.deepEqual(await service.listLatestStatesAsOfChapterForContext('p', [], 2), []);
  assert.equal(queries, 2);
  for (const order of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(() => service.listLatestStatesAsOfChapterForContext('p', ids, order), BadRequestException);
  }
  assert.equal(queries, 2);
});
