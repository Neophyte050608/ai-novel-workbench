import { strict as assert } from 'node:assert';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { WorldRulesService } from './world-rules.service';

type AnyRecord = Record<string, any>;

function createPrismaStub() {
  const calls: AnyRecord[] = [];
  const projects = [{ id: 'project-1', deletedAt: null }];
  const worldRules: AnyRecord[] = [];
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
    const orders = Array.isArray(orderBy) ? orderBy : [orderBy];
    return [...rows].sort((a, b) => {
      for (const order of orders) {
        const [field, direction] = Object.entries(order)[0] as [string, 'asc' | 'desc'];
        const av = a[field] instanceof Date ? a[field].getTime() : a[field];
        const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
        if (av !== bv) return (av > bv ? 1 : -1) * (direction === 'desc' ? -1 : 1);
      }
      return 0;
    });
  };

  const makeModel = (rows: AnyRecord[], prefix: string) => ({
    findFirst: async (args: AnyRecord) => {
      calls.push({ model: prefix, operation: 'findFirst', args });
      return orderRows(rows.filter((row) => matches(row, args.where)), args.orderBy)[0] ?? null;
    },
    findMany: async (args: AnyRecord) => {
      calls.push({ model: prefix, operation: 'findMany', args });
      const { where, orderBy, skip, take, select } = args;
      if (prefix === 'world-rule' && select) {
        assert.ok(!('name' in select) && !('aliases' in select), 'WorldRule has neither name nor aliases');
      }
      const result = orderRows(rows.filter((row) => matches(row, where)), orderBy)
        .slice(skip ?? 0, take === undefined ? undefined : (skip ?? 0) + take);
      return select ? result.map((row) => Object.fromEntries(Object.keys(select).filter((key) => select[key]).map((key) => [key, row[key]]))) : result;
    },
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
  });

  return {
    calls,
    data: { projects, worldRules },
    prisma: {
      project: makeModel(projects, 'project'),
      worldRule: makeModel(worldRules, 'world-rule'),
    },
  };
}

async function testCreateWorldRuleDraftFirst() {
  const { prisma } = createPrismaStub();
  const service = new WorldRulesService(prisma as any);

  const rule = await service.createWorldRule('project-1', {
    title: '  灵力守恒  ',
    ruleType: 'magic',
    priority: 'high',
    isHardRule: true,
  });

  assert.equal(rule.title, '灵力守恒');
  assert.equal(rule.projectId, 'project-1');
  assert.equal(rule.canonStatus, 'draft');
  assert.equal(rule.status, 'active');
  assert.equal(rule.priority, 'high');
  assert.equal(rule.isHardRule, true);
}

async function testListWorldRulesHidesDeletedAndOrdersByImportance() {
  const { prisma } = createPrismaStub();
  const service = new WorldRulesService(prisma as any);
  const low = await service.createWorldRule('project-1', { title: '低优先', importance: 1 });
  const high = await service.createWorldRule('project-1', { title: '高优先', importance: 10 });
  const deleted = await service.createWorldRule('project-1', { title: '已删除', importance: 99 });
  await service.deleteWorldRule('project-1', deleted.id);

  const rules = await service.listWorldRules('project-1');

  assert.deepEqual(rules.map((item: any) => item.id), [high.id, low.id]);
}

async function testProjectBoundaryRejectsForeignWorldRule() {
  const { prisma } = createPrismaStub();
  const service = new WorldRulesService(prisma as any);
  const rule = await service.createWorldRule('project-1', { title: '灵力守恒' });

  await assert.rejects(
    () => service.getWorldRule('project-2', rule.id),
    (error) => error instanceof NotFoundException,
  );
}

async function testRejectsInvalidImportanceAndEmptyUpdate() {
  const { prisma } = createPrismaStub();
  const service = new WorldRulesService(prisma as any);
  const rule = await service.createWorldRule('project-1', { title: '灵力守恒' });

  await assert.rejects(
    () => service.createWorldRule('project-1', { title: '灵力守恒', importance: -1 }),
    (error) => error instanceof BadRequestException,
  );
  await assert.rejects(
    () => service.updateWorldRule('project-1', rule.id, { importance: 1.5 }),
    (error) => error instanceof BadRequestException,
  );
  await assert.rejects(
    () => service.updateWorldRule('project-1', rule.id, {}),
    (error) => error instanceof BadRequestException,
  );
}

async function run() {
  await testCreateWorldRuleDraftFirst();
  await testListWorldRulesHidesDeletedAndOrdersByImportance();
  await testProjectBoundaryRejectsForeignWorldRule();
  await testRejectsInvalidImportanceAndEmptyUpdate();
  console.log('world rules service behavior tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});


import { test } from 'node:test';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';

test('WorldRule shared CRUD preserves lifecycle, JSON and parent ownership', async () => {
  const { prisma } = createPrismaStub();
  const service = new WorldRulesService(prisma as unknown as PrismaService);
  const first = await service.createWorldRule('project-1', { title: ' first ' });
  const second = await service.createWorldRule('project-1', { title: 'second' });
  assert.equal(first.canonStatus, 'draft');
  assert.equal(first.title, 'first');
  await service.confirmWorldRule('project-1', first.id);
  assert.equal((await service.getWorldRule('project-1', first.id)).canonStatus, 'confirmed');
  await service.archiveWorldRule('project-1', first.id);
  assert.equal((await service.getWorldRule('project-1', first.id)).canonStatus, 'archived');
  await assert.rejects(() => service.getWorldRule('project-1', 'missing'), { message: 'WorldRule missing not found in project project-1' });
  await service.deleteWorldRule('project-1', first.id);
  await assert.rejects(() => service.getWorldRule('project-1', first.id), NotFoundException);
  assert.equal((await service.getWorldRule('project-1', second.id)).id, second.id);
});

function createContextFixture() {
  const stub = createPrismaStub();
  const rows = Array.from({ length: 60 }, (_, index) => ({
    id: `asset-${String(index).padStart(3, '0')}`, projectId: 'project-1',
    title: `规则 ${index}`, summary: '摘要', content: '完整设定',
    ruleType: 'magic', category: null, priority: 'medium', status: 'active',
    condition: null, effect: '灵力守恒', cost: null, exception: null,
    violationConsequence: null, isHardRule: true, isRevealed: false,
    visibility: 'hidden', importance: 60 - index,
    canonStatus: ['draft', 'confirmed', 'archived'][index % 3],
    sourceType: 'generated_draft', sourceId: `draft-${index}`,
    createdAt: new Date('2026-12-01'), updatedAt: new Date('2026-12-02'), deletedAt: null,
  }));
  stub.data.worldRules.push(...[...rows].reverse(),
    { ...rows[0], id: 'foreign', projectId: 'project-2' },
    { ...rows[0], id: 'deleted', deletedAt: new Date('2026-12-03') });
  stub.data.projects.push({ id: 'project-2', deletedAt: null });
  return { ...stub, rows, service: new WorldRulesService(stub.prisma as unknown as PrismaService) };
}

test('WorldRule context directory keeps all 60 titles across canon states without querying nonexistent aliases', async () => {
  const { service, calls } = createContextFixture();
  const directory = await service.listNameDirectoryForContext('project-1');
  assert.equal(directory.length, 60);
  assert.deepEqual(directory, Array.from({ length: 60 }, (_, index) => ({
    id: `asset-${String(index).padStart(3, '0')}`, name: `规则 ${index}`, aliases: [],
  })));
  assert.deepEqual(calls, [
    { model: 'project', operation: 'findFirst', args: { where: { id: 'project-1', deletedAt: null }, select: { id: true } } },
    { model: 'world-rule', operation: 'findMany', args: {
      where: { projectId: 'project-1', deletedAt: null }, orderBy: { id: 'asc' },
      select: { id: true, title: true },
    } },
  ]);
});

test('WorldRule context targets return full draft, confirmed and archived rows in first input order using one batch', async () => {
  const { service, calls, rows } = createContextFixture();
  const ids = ['asset-059', 'asset-001', 'asset-059', 'asset-000'] as const;
  const selected = await service.listSelectedForContext('project-1', ids);
  assert.deepEqual(selected, [rows[59], rows[1], rows[0]]);
  assert.deepEqual(ids, ['asset-059', 'asset-001', 'asset-059', 'asset-000']);
  assert.deepEqual(calls, [
    { model: 'project', operation: 'findFirst', args: { where: { id: 'project-1', deletedAt: null }, select: { id: true } } },
    { model: 'world-rule', operation: 'findMany', args: {
      where: { projectId: 'project-1', deletedAt: null, id: { in: ['asset-059', 'asset-001', 'asset-000'] } },
    } },
  ]);
});

test('WorldRule empty context targets perform zero database queries even for a missing project', async () => {
  const { service, calls } = createContextFixture();
  assert.deepEqual(await service.listSelectedForContext('missing-project', []), []);
  assert.deepEqual(calls, []);
});

for (const id of ['missing', 'foreign', 'deleted']) {
  test(`WorldRule context targets reject the entire batch for ${id}`, async () => {
    const { service, calls } = createContextFixture();
    await assert.rejects(() => service.listSelectedForContext('project-1', ['asset-001', id, 'asset-001']), NotFoundException);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].args, { where: { projectId: 'project-1', deletedAt: null, id: { in: ['asset-001', id] } } });
  });
}

test('WorldRule context reads reject missing and deleted projects before querying entities', async () => {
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

test('WorldRule existing context list still filters confirmed assets and honors take', async () => {
  const { service } = createContextFixture();
  const assets = await service.listForContext('project-1', 1);
  assert.equal(assets.length, 1);
  assert.equal(assets[0].id, 'asset-001');
  assert.equal(assets[0].canonStatus, 'confirmed');
});
