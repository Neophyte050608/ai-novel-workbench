import { strict as assert } from 'node:assert';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { StoryItemsService } from './story-items.service';

type AnyRecord = Record<string, any>;
function createPrismaStub() {
  const calls: AnyRecord[] = [];
  const projects = [{ id: 'project-1', deletedAt: null }];
  const storyItems: AnyRecord[] = [];
  const states: AnyRecord[] = [];
  const rules: AnyRecord[] = [];
  const chapters: AnyRecord[] = [{ id: 'chapter-1', projectId: 'project-1', deletedAt: null }];
  const worldRules: AnyRecord[] = [{ id: 'rule-1', projectId: 'project-1', deletedAt: null }];
  let idCounter = 1;
  const matches = (row: AnyRecord, where: AnyRecord): boolean => Object.entries(where).every(([key, value]) => {
    if (key === 'worldRule' && value && typeof value === 'object') {
      const target = worldRules.find((item) => item.id === row.worldRuleId);
      return Boolean(target && matches(target, value));
    }
    return value && typeof value === 'object' && 'in' in value ? value.in.includes(row[key]) : row[key] === value;
  });
  const orderRows = (rows: AnyRecord[], orderBy?: AnyRecord | AnyRecord[]) => !orderBy ? rows : [...rows].sort((a, b) => { for (const order of (Array.isArray(orderBy) ? orderBy : [orderBy])) { const [field, direction] = Object.entries(order)[0] as [string, 'asc' | 'desc']; const av = a[field] instanceof Date ? a[field].getTime() : a[field]; const bv = b[field] instanceof Date ? b[field].getTime() : b[field]; if (av !== bv) return (av > bv ? 1 : -1) * (direction === 'desc' ? -1 : 1); } return 0; });
  const makeModel = (rows: AnyRecord[], prefix: string) => ({
    findFirst: async (args: AnyRecord) => {
      calls.push({ model: prefix, operation: 'findFirst', args });
      return orderRows(rows.filter((row) => matches(row, args.where)), args.orderBy)[0] ?? null;
    },
    findMany: async (args: AnyRecord) => {
      calls.push({ model: prefix, operation: 'findMany', args });
      const { where, orderBy, skip, take, select } = args;
      const result = orderRows(rows.filter((row) => matches(row, where)), orderBy)
        .slice(skip ?? 0, take === undefined ? undefined : (skip ?? 0) + take);
      return select ? result.map((row) => Object.fromEntries(Object.keys(select).filter((key) => select[key]).map((key) => [key, row[key]]))) : result;
    },
    create: async ({ data }: AnyRecord) => { const now = new Date(); const row = { id: `${prefix}-${idCounter++}`, createdAt: now, updatedAt: now, deletedAt: null, ...data }; rows.push(row); return row; },
    update: async ({ where, data }: AnyRecord) => { const row = rows.find((item) => matches(item, where)); if (!row) throw new Error(`${prefix} not found`); Object.assign(row, data, { updatedAt: new Date() }); return row; },
    updateMany: async ({ where, data }: AnyRecord) => { let count = 0; for (const row of rows) if (matches(row, where)) { Object.assign(row, data, { updatedAt: new Date() }); count++; } return { count }; },
    delete: async ({ where }: AnyRecord) => rows.splice(rows.findIndex((item) => matches(item, where)), 1)[0],
  });
  return { calls, data: { projects, storyItems }, prisma: { $queryRaw: async () => [], async $transaction(work: any) { return work(this); }, project: makeModel(projects, 'project'), storyItem: makeModel(storyItems, 'story-item'), storyItemState: makeModel(states, 'state'), storyItemRule: makeModel(rules, 'rule'), chapter: makeModel(chapters, 'chapter'), worldRule: makeModel(worldRules, 'world-rule') } };
}

async function testCreateProfileAndTrim() {
  const { prisma } = createPrismaStub();
  const service = new StoryItemsService(prisma as any);
  const item = await service.createStoryItem('project-1', { name: ' 太玄剑 ', aliases: [' 神剑 ', ' '] });
  const state = await service.createState('project-1', item.id, { chapterId: ' chapter-1 ', owner: ' 主角 ' });
  const rule = await service.createRule('project-1', item.id, { worldRuleId: ' rule-1 ' });
  const profile = await service.getProfile('project-1', item.id);
  assert.equal(item.name, '太玄剑');
  assert.deepEqual(item.aliases, ['神剑']);
  assert.equal(state.chapterId, 'chapter-1');
  assert.equal(rule.worldRuleId, 'rule-1');
  assert.equal(profile.storyItem.id, item.id);
  assert.equal(profile.latestState?.id, state.id);
  assert.equal(profile.rules[0].id, rule.id);
}

async function testBoundaries() {
  const { prisma } = createPrismaStub();
  const service = new StoryItemsService(prisma as any);
  const item = await service.createStoryItem('project-1', { name: '太玄剑' });
  await assert.rejects(() => service.createRule('project-1', item.id, { worldRuleId: 'foreign-rule' }), (error) => error instanceof BadRequestException);
  await assert.rejects(() => service.getStoryItem('project-2', item.id), (error) => error instanceof NotFoundException);
}

async function run() {
  await testCreateProfileAndTrim();
  await testBoundaries();
  console.log('story items service behavior tests passed');
}
run().catch((error) => { console.error(error); process.exit(1); });


import { test } from 'node:test';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';

test('StoryItem shared CRUD preserves lifecycle, JSON and parent ownership', async () => {
  const { prisma } = createPrismaStub();
  const service = new StoryItemsService(prisma as unknown as PrismaService);
  const first = await service.createStoryItem('project-1', { name: ' first ' });
  const second = await service.createStoryItem('project-1', { name: 'second' });
  assert.equal(first.canonStatus, 'draft');
  assert.equal(first.name, 'first');
  await service.confirmStoryItem('project-1', first.id);
  assert.equal((await service.getStoryItem('project-1', first.id)).canonStatus, 'confirmed');
  await service.archiveStoryItem('project-1', first.id);
  assert.equal((await service.getStoryItem('project-1', first.id)).canonStatus, 'archived');
  await assert.rejects(() => service.getStoryItem('project-1', 'missing'), { message: 'StoryItem missing not found in project project-1' });
  await service.deleteStoryItem('project-1', first.id);
  await assert.rejects(() => service.getStoryItem('project-1', first.id), NotFoundException);
  assert.equal((await service.getStoryItem('project-1', second.id)).id, second.id);
  const state = await service.createState('project-1', second.id, { stage: ' earlier ', orderIndex: 1 });
  const third = await service.createStoryItem('project-1', { name: 'third' });
  await assert.rejects(() => service.updateState('project-1', third.id, state.id, { stage: 'wrong parent' }), NotFoundException);
  assert.equal((await service.getState('project-1', second.id, state.id)).stage, 'earlier');
  await service.updateState('project-1', second.id, state.id, { stage: 'later' });
  await service.deleteState('project-1', second.id, state.id);
  assert.deepEqual(await service.listStates('project-1', second.id), []);
  const rule = await service.createRule('project-1', second.id, { worldRuleId: ' rule-1 ', notes: ' keep ', isPrimary: true });
  const other = await service.createStoryItem('project-1', { name: 'other' });
  await assert.rejects(() => service.updateRule('project-1', other.id, rule.id, { notes: 'wrong parent' }), NotFoundException);
  assert.equal((await service.getRule('project-1', second.id, rule.id)).notes, 'keep');
  await service.updateRule('project-1', second.id, rule.id, { notes: ' changed ' });
  assert.equal((await service.getRule('project-1', second.id, rule.id)).notes, 'changed');
  await service.deleteRule('project-1', second.id, rule.id);
  assert.deepEqual(await service.listRules('project-1', second.id), []);
});

function createContextFixture() {
  const stub = createPrismaStub();
  const rows = Array.from({ length: 60 }, (_, index) => ({
    id: `asset-${String(index).padStart(3, '0')}`, projectId: 'project-1',
    name: `道具 ${index}`, aliases: [`别名 ${index}`, `旧名 ${index}`],
    parentId: null, itemType: 'weapon', narrativeRole: 'supporting',
    summary: '摘要', description: '完整设定', origin: null, appearance: '古剑',
    function: '御剑', effect: null, cost: null, limitation: null, owner: null,
    location: null, lifecycleStatus: 'active', visibility: 'public',
    importance: 60 - index, orderIndex: index,
    canonStatus: ['draft', 'confirmed', 'archived'][index % 3],
    sourceType: 'generated_draft', sourceId: `draft-${index}`,
    createdAt: new Date('2026-12-01'), updatedAt: new Date('2026-12-02'), deletedAt: null,
  }));
  stub.data.storyItems.push(...[...rows].reverse(),
    { ...rows[0], id: 'foreign', projectId: 'project-2' },
    { ...rows[0], id: 'deleted', deletedAt: new Date('2026-12-03') });
  stub.data.projects.push({ id: 'project-2', deletedAt: null });
  return { ...stub, rows, service: new StoryItemsService(stub.prisma as unknown as PrismaService) };
}

test('StoryItem context directory keeps all 60 names and aliases across canon states with one narrow query', async () => {
  const { service, calls } = createContextFixture();
  const directory = await service.listNameDirectoryForContext('project-1');
  assert.equal(directory.length, 60);
  assert.deepEqual(directory, Array.from({ length: 60 }, (_, index) => ({
    id: `asset-${String(index).padStart(3, '0')}`, name: `道具 ${index}`,
    aliases: [`别名 ${index}`, `旧名 ${index}`],
  })));
  assert.deepEqual(calls, [
    { model: 'project', operation: 'findFirst', args: { where: { id: 'project-1', deletedAt: null }, select: { id: true } } },
    { model: 'story-item', operation: 'findMany', args: {
      where: { projectId: 'project-1', deletedAt: null }, orderBy: { id: 'asc' },
      select: { id: true, name: true, aliases: true },
    } },
  ]);
});

test('StoryItem context targets return full draft, confirmed and archived rows in first input order using one batch', async () => {
  const { service, calls, rows } = createContextFixture();
  const ids = ['asset-059', 'asset-001', 'asset-059', 'asset-000'] as const;
  const selected = await service.listSelectedForContext('project-1', ids);
  assert.deepEqual(selected, [rows[59], rows[1], rows[0]]);
  assert.deepEqual(ids, ['asset-059', 'asset-001', 'asset-059', 'asset-000']);
  assert.deepEqual(calls, [
    { model: 'project', operation: 'findFirst', args: { where: { id: 'project-1', deletedAt: null }, select: { id: true } } },
    { model: 'story-item', operation: 'findMany', args: {
      where: { projectId: 'project-1', deletedAt: null, id: { in: ['asset-059', 'asset-001', 'asset-000'] } },
    } },
  ]);
});

test('StoryItem empty context targets perform zero database queries even for a missing project', async () => {
  const { service, calls } = createContextFixture();
  assert.deepEqual(await service.listSelectedForContext('missing-project', []), []);
  assert.deepEqual(calls, []);
});

for (const id of ['missing', 'foreign', 'deleted']) {
  test(`StoryItem context targets reject the entire batch for ${id}`, async () => {
    const { service, calls } = createContextFixture();
    await assert.rejects(() => service.listSelectedForContext('project-1', ['asset-001', id, 'asset-001']), NotFoundException);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].args, { where: { projectId: 'project-1', deletedAt: null, id: { in: ['asset-001', id] } } });
  });
}

test('StoryItem context reads reject missing and deleted projects before querying entities', async () => {
  const { service, calls, data } = createContextFixture();
  data.projects[0].deletedAt = new Date() as any;
  for (const projectId of ['missing-project', 'project-1']) {
    for (const read of [
      () => service.listNameDirectoryForContext(projectId),
      () => service.listSelectedForContext(projectId, ['asset-001']),
    ]) {
      calls.length = 0;
      await assert.rejects(read, NotFoundException);
      assert.deepEqual(calls, [{ model: 'project', operation: 'findFirst', args: { where: { id: projectId, deletedAt: null }, select: { id: true } } }]);
    }
  }
});

test('StoryItem existing context list still filters confirmed assets and honors take', async () => {
  const { service } = createContextFixture();
  const assets = await service.listForContext('project-1', 1);
  assert.equal(assets.length, 1);
  assert.equal(assets[0].id, 'asset-001');
  assert.equal(assets[0].canonStatus, 'confirmed');
});
