import { strict as assert } from 'node:assert';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AbilitiesService } from './abilities.service';

type AnyRecord = Record<string, any>;
function createPrismaStub() {
  const calls: AnyRecord[] = [];
  const projects = [{ id: 'project-1', deletedAt: null }];
  const abilities: AnyRecord[] = [];
  const rules: AnyRecord[] = [];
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
    delete: async ({ where }: AnyRecord) => rows.splice(rows.findIndex((item) => matches(item, where)), 1)[0],
  });
  return { calls, data: { projects, abilities }, prisma: { project: makeModel(projects, 'project'), ability: makeModel(abilities, 'ability'), abilityRule: makeModel(rules, 'rule'), worldRule: makeModel(worldRules, 'world-rule') } };
}

async function testCreateProfileAndTrim() {
  const { prisma } = createPrismaStub();
  const service = new AbilitiesService(prisma as any);
  const ability = await service.createAbility('project-1', { name: ' 御剑术 ', aliases: [' 飞剑 ', ' '] });
  const rule = await service.createRule('project-1', ability.id, { worldRuleId: ' rule-1 ' });
  const profile = await service.getProfile('project-1', ability.id);
  assert.equal(ability.name, '御剑术');
  assert.deepEqual(ability.aliases, ['飞剑']);
  assert.equal(rule.worldRuleId, 'rule-1');
  assert.equal(profile.ability.id, ability.id);
  assert.equal(profile.rules[0].id, rule.id);
}

async function testBoundaries() {
  const { prisma } = createPrismaStub();
  const service = new AbilitiesService(prisma as any);
  const ability = await service.createAbility('project-1', { name: '御剑术' });
  await assert.rejects(() => service.createRule('project-1', ability.id, { worldRuleId: 'foreign-rule' }), (error) => error instanceof BadRequestException);
  await assert.rejects(() => service.getAbility('project-2', ability.id), (error) => error instanceof NotFoundException);
}

async function run() {
  await testCreateProfileAndTrim();
  await testBoundaries();
  console.log('abilities service behavior tests passed');
}
run().catch((error) => { console.error(error); process.exit(1); });


import { test } from 'node:test';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';

test('Ability shared CRUD preserves lifecycle, JSON and parent ownership', async () => {
  const { prisma } = createPrismaStub();
  const service = new AbilitiesService(prisma as unknown as PrismaService);
  const first = await service.createAbility('project-1', { name: ' first ' });
  const second = await service.createAbility('project-1', { name: 'second' });
  assert.equal(first.canonStatus, 'draft');
  assert.equal(first.name, 'first');
  await service.confirmAbility('project-1', first.id);
  assert.equal((await service.getAbility('project-1', first.id)).canonStatus, 'confirmed');
  await service.archiveAbility('project-1', first.id);
  assert.equal((await service.getAbility('project-1', first.id)).canonStatus, 'archived');
  await assert.rejects(() => service.getAbility('project-1', 'missing'), { message: 'Ability missing not found in project project-1' });
  await service.deleteAbility('project-1', first.id);
  await assert.rejects(() => service.getAbility('project-1', first.id), NotFoundException);
  assert.equal((await service.getAbility('project-1', second.id)).id, second.id);
  const rule = await service.createRule('project-1', second.id, { worldRuleId: ' rule-1 ', notes: ' keep ', isPrimary: true });
  const other = await service.createAbility('project-1', { name: 'other' });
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
    name: `能力 ${index}`, aliases: [`别名 ${index}`, `旧名 ${index}`],
    abilityType: 'magic', narrativeRole: 'supporting', summary: '摘要', description: '完整设定',
    effect: '御剑', cost: null, limitation: null, condition: null, source: null,
    progression: null, masteryNotes: null, countermeasure: null, visibility: 'public',
    importance: 60 - index, orderIndex: index,
    canonStatus: ['draft', 'confirmed', 'archived'][index % 3],
    sourceType: 'generated_draft', sourceId: `draft-${index}`,
    createdAt: new Date('2026-12-01'), updatedAt: new Date('2026-12-02'), deletedAt: null,
  }));
  stub.data.abilities.push(...[...rows].reverse(),
    { ...rows[0], id: 'foreign', projectId: 'project-2' },
    { ...rows[0], id: 'deleted', deletedAt: new Date('2026-12-03') });
  stub.data.projects.push({ id: 'project-2', deletedAt: null });
  return { ...stub, rows, service: new AbilitiesService(stub.prisma as unknown as PrismaService) };
}

test('Ability context directory keeps all 60 names and aliases across canon states with one narrow query', async () => {
  const { service, calls } = createContextFixture();
  const directory = await service.listNameDirectoryForContext('project-1');
  assert.equal(directory.length, 60);
  assert.deepEqual(directory, Array.from({ length: 60 }, (_, index) => ({
    id: `asset-${String(index).padStart(3, '0')}`, name: `能力 ${index}`,
    aliases: [`别名 ${index}`, `旧名 ${index}`],
  })));
  assert.deepEqual(calls, [
    { model: 'project', operation: 'findFirst', args: { where: { id: 'project-1', deletedAt: null }, select: { id: true } } },
    { model: 'ability', operation: 'findMany', args: {
      where: { projectId: 'project-1', deletedAt: null }, orderBy: { id: 'asc' },
      select: { id: true, name: true, aliases: true },
    } },
  ]);
});

test('Ability context targets return full draft, confirmed and archived rows in first input order using one batch', async () => {
  const { service, calls, rows } = createContextFixture();
  const ids = ['asset-059', 'asset-001', 'asset-059', 'asset-000'] as const;
  const selected = await service.listSelectedForContext('project-1', ids);
  assert.deepEqual(selected, [rows[59], rows[1], rows[0]]);
  assert.deepEqual(ids, ['asset-059', 'asset-001', 'asset-059', 'asset-000']);
  assert.deepEqual(calls, [
    { model: 'project', operation: 'findFirst', args: { where: { id: 'project-1', deletedAt: null }, select: { id: true } } },
    { model: 'ability', operation: 'findMany', args: {
      where: { projectId: 'project-1', deletedAt: null, id: { in: ['asset-059', 'asset-001', 'asset-000'] } },
    } },
  ]);
});

test('Ability empty context targets perform zero database queries even for a missing project', async () => {
  const { service, calls } = createContextFixture();
  assert.deepEqual(await service.listSelectedForContext('missing-project', []), []);
  assert.deepEqual(calls, []);
});

for (const id of ['missing', 'foreign', 'deleted']) {
  test(`Ability context targets reject the entire batch for ${id}`, async () => {
    const { service, calls } = createContextFixture();
    await assert.rejects(() => service.listSelectedForContext('project-1', ['asset-001', id, 'asset-001']), NotFoundException);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].args, { where: { projectId: 'project-1', deletedAt: null, id: { in: ['asset-001', id] } } });
  });
}

test('Ability context reads reject missing and deleted projects before querying entities', async () => {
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

test('Ability existing context list still filters confirmed assets and honors take', async () => {
  const { service } = createContextFixture();
  const assets = await service.listForContext('project-1', 1);
  assert.equal(assets.length, 1);
  assert.equal(assets[0].id, 'asset-001');
  assert.equal(assets[0].canonStatus, 'confirmed');
});
