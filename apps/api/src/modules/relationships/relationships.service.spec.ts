import { strict as assert } from 'node:assert';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { RelationshipsService } from './relationships.service';
import { test } from 'node:test';

type AnyRecord = Record<string, any>;

function createPrismaStub() {
  const now = new Date();
  const projects = [{ id: 'project-1', deletedAt: null }, { id: 'project-2', deletedAt: null }];
  const relationships: AnyRecord[] = [];
  const characters = [
    { id: 'char-1', projectId: 'project-1', deletedAt: null },
    { id: 'char-foreign', projectId: 'project-2', deletedAt: null },
  ];
  const locations = [{ id: 'loc-1', projectId: 'project-1', deletedAt: null }];
  const factions = [{ id: 'fac-1', projectId: 'project-1', deletedAt: null }];
  const species = [{ id: 'spe-1', projectId: 'project-1', deletedAt: null }];
  const storyItems = [{ id: 'item-1', projectId: 'project-1', deletedAt: null }];
  const abilities = [{ id: 'ability-1', projectId: 'project-1', deletedAt: null }];
  const worldRules = [{ id: 'rule-1', projectId: 'project-1', deletedAt: null }];
  const worldItems = [{ id: 'world-item-1', projectId: 'project-1', deletedAt: null }];
  const chapters = [{ id: 'chapter-1', projectId: 'project-1', deletedAt: null }];
  const chapterPlans: AnyRecord[] = [{ id: 'chapter-plan-1', projectId: 'project-1', deletedAt: null }];
  let idCounter = 1;

  const matchesValue = (actual: unknown, expected: unknown): boolean => {
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      const typed = expected as AnyRecord;
      if ('in' in typed) return typed.in.includes(actual);
      if ('not' in typed) return actual !== typed.not;
    }
    return actual === expected;
  };
  const matches = (row: AnyRecord, where: AnyRecord): boolean => Object.entries(where).every(([key, value]) => {
    if (key === 'OR' && Array.isArray(value)) return value.some((branch) => matches(row, branch));
    if (key === 'AND' && Array.isArray(value)) return value.every((branch) => matches(row, branch));
    if (key === 'NOT') return !matches(row, value as AnyRecord);
    return matchesValue(row[key], value);
  });
  const orderRows = (rows: AnyRecord[], orderBy?: AnyRecord | AnyRecord[]) => !orderBy ? rows : [...rows].sort((a, b) => {
    for (const order of (Array.isArray(orderBy) ? orderBy : [orderBy])) {
      const [field, direction] = Object.entries(order)[0] as [string, 'asc' | 'desc'];
      const av = a[field] instanceof Date ? a[field].getTime() : a[field];
      const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
      if (av !== bv) return (av > bv ? 1 : -1) * (direction === 'desc' ? -1 : 1);
    }
    return 0;
  });
  const makeModel = (rows: AnyRecord[], prefix: string) => ({
    findFirst: async ({ where, orderBy }: AnyRecord) => orderRows(rows.filter((row) => matches(row, where)), orderBy)[0] ?? null,
    findMany: async ({ where, orderBy, cursor, skip = 0, take }: AnyRecord) => {
      const ordered = orderRows(rows.filter((row) => matches(row, where)), orderBy);
      const offset = (cursor ? ordered.findIndex((row) => row.id === cursor.id) : 0) + skip;
      return ordered.slice(offset, take === undefined ? undefined : offset + take);
    },
    count: async ({ where }: AnyRecord) => rows.filter((row) => matches(row, where)).length,
    create: async ({ data }: AnyRecord) => { const row = { id: `${prefix}-${idCounter++}`, createdAt: now, updatedAt: now, deletedAt: null, ...data }; rows.push(row); return row; },
    update: async ({ where, data }: AnyRecord) => { const row = rows.find((item) => matches(item, where)); if (!row) throw new Error(`${prefix} not found`); Object.assign(row, data, { updatedAt: new Date() }); return row; },
  });

  const prisma = {
      project: makeModel(projects, 'project'),
      relationship: makeModel(relationships, 'relationship'),
      character: makeModel(characters, 'character'),
      location: makeModel(locations, 'location'),
      faction: makeModel(factions, 'faction'),
      species: makeModel(species, 'species'),
      storyItem: makeModel(storyItems, 'story-item'),
      ability: makeModel(abilities, 'ability'),
      worldRule: makeModel(worldRules, 'world-rule'),
      worldItem: makeModel(worldItems, 'world-item'),
      chapter: makeModel(chapters, 'chapter'),
      chapterPlan: makeModel(chapterPlans, 'chapter-plan'),
      $queryRaw: async () => [],
      $transaction: async (work: (tx: unknown) => unknown) => work(prisma),
  };
  return { prisma, relationships, entities: { characters, locations, factions, species, storyItems, abilities, worldRules, worldItems, chapters, chapterPlans } };
}

test('Q2-1 context relationships rank both endpoints before importance and limit after endpoint validation', async () => {
  const { prisma, relationships, entities } = createPrismaStub();
  for (const [kind, rows] of Object.entries(entities)) for (const row of rows) Object.assign(row, {
    canonStatus: 'confirmed', status: 'planned', name: `${kind}:${row.id}`, title: `${kind}:${row.id}`,
  });
  const row = (id: string, changes: AnyRecord = {}) => ({
    id, projectId: 'project-1', sourceType: 'character', sourceId: 'char-1', targetType: 'location', targetId: 'loc-1',
    canonStatus: 'confirmed', isCurrent: true, deletedAt: null, importance: 1,
    createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01'), ...changes,
  });
  relationships.push(...Array.from({ length: 30 }, (_, i) => row(`single-${i}`, { targetType: 'faction', targetId: 'fac-1', importance: 100 })));
  relationships.push(row('both-old'), row('both-new', { updatedAt: new Date('2026-02-01') }));
  relationships.push(row('invalid-high', { sourceId: 'char-foreign', importance: 999 }));
  const service = new RelationshipsService(prisma as any);
  const result = await service.listConfirmedForContextByEntities('project-1', ['char-1', 'loc-1'], 2);
  assert.deepEqual(result.map((item) => item.id), ['both-new', 'both-old']);
  assert.equal(result[0].sourceName, 'characters:char-1');
  assert.equal(result[0].targetName, 'locations:loc-1');
  assert.equal((await service.listConfirmedForContextByEntities('project-1', [], 1))[0].importance, 100);
  assert.deepEqual(await service.listConfirmedForContextByEntities('project-1', ['unknown']), []);
  assert.deepEqual(await service.listConfirmedForContextByEntities('project-1', [], 0), []);
  assert.equal((await service.listConfirmedForContextByEntities('project-1', [])).length, 16);
  relationships.unshift(...Array.from({ length: 30 }, (_, i) => row(`invalid-both-${i}`, { sourceType: 'location', sourceId: 'char-1', importance: 999 })));
  assert.deepEqual((await service.listConfirmedForContextByEntities('project-1', ['char-1', 'loc-1'], 2)).map((item) => item.id), ['both-new', 'both-old']);
  relationships.push(row('both-important', { importance: 2 }));
  assert.deepEqual((await service.listConfirmedForContextByEntities('project-1', ['char-1', 'loc-1'], 2)).map((item) => item.id), ['both-important', 'both-new']);
});

test('Q2-1 context filters relationship and typed endpoint lifecycle, scope and deleted records', async () => {
  const { prisma, relationships, entities } = createPrismaStub();
  for (const rows of Object.values(entities)) for (const row of rows) Object.assign(row, { canonStatus: 'confirmed', status: 'planned', name: row.id, title: row.id });
  entities.locations.push({ id: 'char-1', projectId: 'project-1', deletedAt: null, canonStatus: 'confirmed', name: '同ID地点' } as any);
  const types = ['character', 'location', 'faction', 'species', 'story_item', 'ability', 'world_rule', 'world_item', 'chapter', 'chapter_plan'];
  const ids = ['char-1', 'loc-1', 'fac-1', 'spe-1', 'item-1', 'ability-1', 'rule-1', 'world-item-1', 'chapter-1', 'chapter-plan-1'];
  const base = { projectId: 'project-1', sourceType: 'character', sourceId: 'char-1', canonStatus: 'confirmed', isCurrent: true, deletedAt: null, importance: 1, updatedAt: new Date(), createdAt: new Date() };
  types.forEach((type, i) => relationships.push({ ...base, id: type, targetType: type, targetId: ids[i] }));
  relationships.push({ ...base, id: 'same-id', targetType: 'location', targetId: 'char-1' });
  for (const changes of [{ projectId: 'project-2' }, { canonStatus: 'draft' }, { canonStatus: 'archived' }, { isCurrent: false }, { deletedAt: new Date() }, { targetType: 'unknown' }, { targetId: 'missing' }, { targetType: 'character', targetId: 'char-foreign' }]) {
    relationships.push({ ...base, id: `excluded-${relationships.length}`, targetType: 'location', targetId: 'loc-1', ...changes });
  }
  const service = new RelationshipsService(prisma as any);
  const all = await service.listConfirmedForContextByEntities('project-1', [], 30);
  assert.equal(all.length, 11);
  assert.equal(all.find((row) => row.id === 'same-id')?.targetName, '同ID地点');
  assert.equal(all.find((row) => row.id === 'same-id')?.sourceName, 'char-1');
  entities.chapterPlans[0].status = 'archived';
  assert.ok(!(await service.listConfirmedForContextByEntities('project-1', [], 30)).some((row) => row.id === 'chapter_plan'));
  entities.chapterPlans[0].status = 'planned';
  for (const rows of Object.values(entities)) {
    const endpoint = rows[0] as AnyRecord;
    const previous = { ...endpoint };
    for (const change of [{ deletedAt: new Date() }, { canonStatus: 'draft', status: 'archived' }, { canonStatus: 'archived', status: 'archived' }, { projectId: 'project-2' }]) {
      Object.assign(endpoint, change);
      const current = await service.listConfirmedForContextByEntities('project-1', [], 30);
      assert.ok(current.every((row) => !(row.sourceId === endpoint.id && row.sourceType === types[Object.values(entities).indexOf(rows)]) && !(row.targetId === endpoint.id && row.targetType === types[Object.values(entities).indexOf(rows)])));
      Object.assign(endpoint, previous);
    }
  }
});

async function testCreateDefaults() {
  const { prisma } = createPrismaStub();
  const service = new RelationshipsService(prisma as any);
  const relationship = await service.createRelationship('project-1', {
    sourceType: 'character',
    sourceId: 'char-1',
    targetType: 'location',
    targetId: 'loc-1',
    relationType: ' lives_in ',
  });
  assert.equal(relationship.relationType, 'lives_in');
  assert.equal(relationship.direction, 'directed');
  assert.equal(relationship.canonStatus, 'draft');
  assert.equal(relationship.isCurrent, true);
  assert.equal(relationship.importance, 0);
}

async function testCrossProjectTargetRejected() {
  const { prisma } = createPrismaStub();
  const service = new RelationshipsService(prisma as any);
  await assert.rejects(() => service.createRelationship('project-1', {
    sourceType: 'character',
    sourceId: 'char-1',
    targetType: 'character',
    targetId: 'char-foreign',
    relationType: 'rival',
  }), (error) => error instanceof BadRequestException);
}

async function testEntityQueryMatchesSourceOrTarget() {
  const { prisma } = createPrismaStub();
  const service = new RelationshipsService(prisma as any);
  const sourceHit = await service.createRelationship('project-1', { sourceType: 'character', sourceId: 'char-1', targetType: 'location', targetId: 'loc-1', relationType: 'visited' });
  const targetHit = await service.createRelationship('project-1', { sourceType: 'faction', sourceId: 'fac-1', targetType: 'character', targetId: 'char-1', relationType: 'protects' });
  await service.createRelationship('project-1', { sourceType: 'species', sourceId: 'spe-1', targetType: 'ability', targetId: 'ability-1', relationType: 'uses' });
  const result = await service.listRelationships('project-1', { entityType: 'character', entityId: 'char-1' });
  assert.equal(result.total, 2);
  assert.deepEqual(new Set(result.items.map((item: AnyRecord) => item.id)), new Set([sourceHit.id, targetHit.id]));
}

async function testBidirectionalRelationshipAppearsFromEitherSide() {
  const { prisma } = createPrismaStub();
  const service = new RelationshipsService(prisma as any);
  const relationship = await service.createRelationship('project-1', {
    sourceType: 'character',
    sourceId: 'char-1',
    targetType: 'location',
    targetId: 'loc-1',
    relationType: 'bonded_to',
    direction: 'bidirectional',
  });
  const fromTargetSide = await service.listRelationships('project-1', { entityType: 'location', entityId: 'loc-1' });
  assert.equal(fromTargetSide.total, 1);
  assert.equal(fromTargetSide.items[0].id, relationship.id);
  assert.equal(fromTargetSide.items[0].direction, 'bidirectional');
}

async function testDuplicateDetection() {
  const { prisma } = createPrismaStub();
  const service = new RelationshipsService(prisma as any);
  const input = { sourceType: 'character', sourceId: 'char-1', targetType: 'location', targetId: 'loc-1', relationType: 'visited' };
  await service.createRelationship('project-1', input);
  await assert.rejects(() => service.createRelationship('project-1', input), (error) => error instanceof ConflictException);
}

async function run() {
  await testSelectedBatch();
  await testCreateDefaults();
  await testCrossProjectTargetRejected();
  await testEntityQueryMatchesSourceOrTarget();
  await testBidirectionalRelationshipAppearsFromEitherSide();
  await testDuplicateDetection();
  console.log('relationships service behavior tests passed');
}

async function testSelectedBatch() {
  const { prisma, relationships } = createPrismaStub();
  const service = new RelationshipsService(prisma as any);
  relationships.push(
    { id: 'r1', projectId: 'project-1', deletedAt: null },
    { id: 'r2', projectId: 'project-1', deletedAt: null },
    { id: 'foreign', projectId: 'project-2', deletedAt: null },
    { id: 'deleted', projectId: 'project-1', deletedAt: new Date() },
  );
  let reads = 0;
  const read = prisma.relationship.findMany;
  prisma.relationship.findMany = async (args) => { reads++; return read(args); };
  assert.deepEqual((await service.listSelectedForContext('project-1', ['r2', 'r1', 'r2'])).map((row) => row.id), ['r2', 'r1', 'r2']);
  assert.equal(reads, 1);
  assert.deepEqual(await service.listSelectedForContext('project-1', []), []);
  assert.equal(reads, 1);
  for (const id of ['missing', 'deleted', 'foreign']) await assert.rejects(() => service.listSelectedForContext('project-1', [id]), NotFoundException);
}

run().catch((error) => { console.error(error); process.exit(1); });
