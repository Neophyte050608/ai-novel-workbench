import { strict as assert } from 'node:assert';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { SpeciesService } from './species.service';

type AnyRecord = Record<string, any>;

function createPrismaStub() {
  const calls: AnyRecord[] = [];
  const projects = [{ id: 'project-1', deletedAt: null }];
  const species: AnyRecord[] = [];
  const traits: AnyRecord[] = [];
  const abilities: AnyRecord[] = [];
  const rules: AnyRecord[] = [];
  const worldRules: AnyRecord[] = [{ id: 'rule-1', projectId: 'project-1', deletedAt: null }];
  let idCounter = 1;

  const matches = (row: AnyRecord, where: AnyRecord): boolean =>
    Object.entries(where).every(([key, value]) => {
      if (key === 'worldRule' && value && typeof value === 'object') {
        const target = worldRules.find((item) => item.id === row.worldRuleId);
        return Boolean(target && matches(target, value));
      }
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
    updateMany: async ({ where, data }: AnyRecord) => {
      let count = 0;
      for (const row of rows) {
        if (matches(row, where)) {
          Object.assign(row, data, { updatedAt: new Date() });
          count++;
        }
      }
      return { count };
    },
    delete: async ({ where }: AnyRecord) => {
      const index = rows.findIndex((item) => matches(item, where));
      if (index < 0) throw new Error(`${prefix} not found`);
      return rows.splice(index, 1)[0];
    },
  });

  return {
    calls,
    data: { projects, species, traits, abilities, rules, worldRules },
    prisma: {
      $queryRaw: async () => [],
      async $transaction(work: any) { return work(this); },
      project: makeModel(projects, 'project'),
      species: makeModel(species, 'species'),
      speciesTrait: makeModel(traits, 'trait'),
      speciesAbility: makeModel(abilities, 'ability'),
      speciesRule: makeModel(rules, 'species-rule'),
      worldRule: makeModel(worldRules, 'world-rule'),
    },
  };
}

async function testCreateSpeciesDraftFirstAndTrimmed() {
  const { prisma } = createPrismaStub();
  const service = new SpeciesService(prisma as any);

  const created = await service.createSpecies('project-1', {
    name: '  九尾灵狐  ',
    speciesType: ' beast ',
    aliases: [' 狐族 ', '', '灵狐'],
  });

  assert.equal(created.name, '九尾灵狐');
  assert.equal(created.speciesType, 'beast');
  assert.equal(created.projectId, 'project-1');
  assert.equal(created.canonStatus, 'draft');
  assert.deepEqual(created.aliases, ['狐族', '灵狐']);
}

async function testProfileUsesTraitsAbilitiesAndRules() {
  const { prisma } = createPrismaStub();
  const service = new SpeciesService(prisma as any);
  const species = await service.createSpecies('project-1', { name: '九尾灵狐' });
  const weakerTrait = await service.createTrait('project-1', species.id, { name: '畏惧雷火', importance: 1 });
  const strongerTrait = await service.createTrait('project-1', species.id, { name: '九尾血脉', importance: 9 });
  const ability = await service.createAbility('project-1', species.id, { name: ' 幻心术 ', aliases: ['狐幻', ' '] });
  const rule = await service.createRule('project-1', species.id, { worldRuleId: 'rule-1', isPrimary: true });

  const profile = await service.getProfile('project-1', species.id);

  assert.equal(profile.species.id, species.id);
  assert.deepEqual(profile.traits.map((item: any) => item.id), [strongerTrait.id, weakerTrait.id]);
  assert.deepEqual(profile.abilities.map((item: any) => item.id), [ability.id]);
  assert.deepEqual(profile.rules.map((item: any) => item.id), [rule.id]);
  assert.deepEqual(profile.abilities[0].aliases, ['狐幻']);
}

async function testSpeciesRelationsEnforceProjectBoundary() {
  const { prisma } = createPrismaStub();
  const service = new SpeciesService(prisma as any);
  const species = await service.createSpecies('project-1', { name: '九尾灵狐' });

  await assert.rejects(
    () => service.createRule('project-1', species.id, { worldRuleId: 'foreign-rule' }),
    (error) => error instanceof BadRequestException,
  );
  await assert.rejects(
    () => service.getSpecies('project-2', species.id),
    (error) => error instanceof NotFoundException,
  );
}

async function testWhitespaceRelationIdsAreTrimmedBeforeBoundaryChecks() {
  const { prisma } = createPrismaStub();
  const service = new SpeciesService(prisma as any);
  const parent = await service.createSpecies('project-1', { name: '灵族' });
  const child = await service.createSpecies('project-1', { name: '九尾灵狐', parentId: ` ${parent.id} ` });
  const linkedRule = await service.createRule('project-1', child.id, { worldRuleId: ' rule-1 ' });

  assert.equal(child.parentId, parent.id);
  assert.equal(linkedRule.worldRuleId, 'rule-1');
  await assert.rejects(
    () => service.updateSpecies('project-1', child.id, { parentId: '   ' }),
    (error) => error instanceof BadRequestException,
  );
}

async function run() {
  await testCreateSpeciesDraftFirstAndTrimmed();
  await testProfileUsesTraitsAbilitiesAndRules();
  await testSpeciesRelationsEnforceProjectBoundary();
  await testWhitespaceRelationIdsAreTrimmedBeforeBoundaryChecks();
  console.log('species service behavior tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});


import { test } from 'node:test';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';

test('Species shared CRUD preserves lifecycle, JSON and parent ownership', async () => {
  const { prisma } = createPrismaStub();
  const service = new SpeciesService(prisma as unknown as PrismaService);
  const first = await service.createSpecies('project-1', { name: ' first ' });
  const second = await service.createSpecies('project-1', { name: 'second' });
  assert.equal(first.canonStatus, 'draft');
  assert.equal(first.name, 'first');
  await service.confirmSpecies('project-1', first.id);
  assert.equal((await service.getSpecies('project-1', first.id)).canonStatus, 'confirmed');
  await service.archiveSpecies('project-1', first.id);
  assert.equal((await service.getSpecies('project-1', first.id)).canonStatus, 'archived');
  await assert.rejects(() => service.getSpecies('project-1', 'missing'), { message: 'Species missing not found in project project-1' });
  await service.deleteSpecies('project-1', first.id);
  await assert.rejects(() => service.getSpecies('project-1', first.id), NotFoundException);
  assert.equal((await service.getSpecies('project-1', second.id)).id, second.id);
  const rule = await service.createRule('project-1', second.id, { worldRuleId: ' rule-1 ', notes: ' keep ', isPrimary: true });
  const other = await service.createSpecies('project-1', { name: 'other' });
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
    name: `物种 ${index}`, aliases: [`别名 ${index}`, `旧名 ${index}`],
    parentId: null, speciesType: 'beast', narrativeRole: 'supporting',
    summary: '摘要', description: '完整设定', appearance: '九尾',
    lifespan: null, reproduction: null, socialStructure: null, rarity: 'rare',
    status: 'active', visibility: 'public', importance: 60 - index, orderIndex: index,
    canonStatus: ['draft', 'confirmed', 'archived'][index % 3],
    sourceType: 'generated_draft', sourceId: `draft-${index}`,
    createdAt: new Date('2026-12-01'), updatedAt: new Date('2026-12-02'), deletedAt: null,
  }));
  stub.data.species.push(...[...rows].reverse(),
    { ...rows[0], id: 'foreign', projectId: 'project-2' },
    { ...rows[0], id: 'deleted', deletedAt: new Date('2026-12-03') });
  stub.data.projects.push({ id: 'project-2', deletedAt: null });
  return { ...stub, rows, service: new SpeciesService(stub.prisma as unknown as PrismaService) };
}

test('Species context directory keeps all 60 names and aliases across canon states with one narrow query', async () => {
  const { service, calls } = createContextFixture();
  const directory = await service.listNameDirectoryForContext('project-1');
  assert.equal(directory.length, 60);
  assert.deepEqual(directory, Array.from({ length: 60 }, (_, index) => ({
    id: `asset-${String(index).padStart(3, '0')}`, name: `物种 ${index}`,
    aliases: [`别名 ${index}`, `旧名 ${index}`],
  })));
  assert.deepEqual(calls, [
    { model: 'project', operation: 'findFirst', args: { where: { id: 'project-1', deletedAt: null }, select: { id: true } } },
    { model: 'species', operation: 'findMany', args: {
      where: { projectId: 'project-1', deletedAt: null }, orderBy: { id: 'asc' },
      select: { id: true, name: true, aliases: true },
    } },
  ]);
});

test('Species context targets return full draft, confirmed and archived rows in first input order using one batch', async () => {
  const { service, calls, rows } = createContextFixture();
  const ids = ['asset-059', 'asset-001', 'asset-059', 'asset-000'] as const;
  const selected = await service.listSelectedForContext('project-1', ids);
  assert.deepEqual(selected, [rows[59], rows[1], rows[0]]);
  assert.deepEqual(ids, ['asset-059', 'asset-001', 'asset-059', 'asset-000']);
  assert.deepEqual(calls, [
    { model: 'project', operation: 'findFirst', args: { where: { id: 'project-1', deletedAt: null }, select: { id: true } } },
    { model: 'species', operation: 'findMany', args: {
      where: { projectId: 'project-1', deletedAt: null, id: { in: ['asset-059', 'asset-001', 'asset-000'] } },
    } },
  ]);
});

test('Species empty context targets perform zero database queries even for a missing project', async () => {
  const { service, calls } = createContextFixture();
  assert.deepEqual(await service.listSelectedForContext('missing-project', []), []);
  assert.deepEqual(calls, []);
});

for (const id of ['missing', 'foreign', 'deleted']) {
  test(`Species context targets reject the entire batch for ${id}`, async () => {
    const { service, calls } = createContextFixture();
    await assert.rejects(() => service.listSelectedForContext('project-1', ['asset-001', id, 'asset-001']), NotFoundException);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].args, { where: { projectId: 'project-1', deletedAt: null, id: { in: ['asset-001', id] } } });
  });
}

test('Species context reads reject missing and deleted projects before querying entities', async () => {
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

test('Species existing context list still filters confirmed assets and honors take', async () => {
  const { service } = createContextFixture();
  const assets = await service.listForContext('project-1', 1);
  assert.equal(assets.length, 1);
  assert.equal(assets[0].id, 'asset-001');
  assert.equal(assets[0].canonStatus, 'confirmed');
});
