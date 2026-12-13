import { strict as assert } from 'node:assert';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FactionsService } from './factions.service';

type AnyRecord = Record<string, any>;

function createPrismaStub() {
  const calls: AnyRecord[] = [];
  const projects = [{ id: 'project-1', deletedAt: null }];
  const factions: AnyRecord[] = [];
  const states: AnyRecord[] = [];
  const memberships: AnyRecord[] = [];
  const relations: AnyRecord[] = [];
  const rules: AnyRecord[] = [];
  const locationFactions: AnyRecord[] = [];
  const characters: AnyRecord[] = [{ id: 'character-1', projectId: 'project-1', deletedAt: null }];
  const worldRules: AnyRecord[] = [{ id: 'rule-1', projectId: 'project-1', deletedAt: null }];
  const chapters: AnyRecord[] = [{ id: 'chapter-1', projectId: 'project-1', deletedAt: null }];
  let idCounter = 1;

  const matchesValue = (rowValue: any, expected: any): boolean => {
    if (expected && typeof expected === 'object' && 'in' in expected) {
      return expected.in.includes(rowValue);
    }
    if (expected && typeof expected === 'object' && 'contains' in expected) {
      const source = String(rowValue ?? '');
      const needle = String(expected.contains ?? '');
      return expected.mode === 'insensitive' ? source.toLowerCase().includes(needle.toLowerCase()) : source.includes(needle);
    }
    if (expected === null) {
      return rowValue == null;
    }
    return rowValue === expected;
  };

  const matches = (row: AnyRecord, where: AnyRecord): boolean =>
    Object.entries(where).every(([key, value]) => {
      if (key === 'OR' && Array.isArray(value)) {
        return value.some((item) => matches(row, item));
      }
      if (key === 'character' && value && typeof value === 'object') {
        const target = characters.find((item) => item.id === row.characterId);
        return Boolean(target && matches(target, value));
      }
      if (key === 'worldRule' && value && typeof value === 'object') {
        const target = worldRules.find((item) => item.id === row.worldRuleId);
        return Boolean(target && matches(target, value));
      }
      if (key === 'sourceFaction' && value && typeof value === 'object') {
        const target = factions.find((item) => item.id === row.sourceFactionId);
        return Boolean(target && matches(target, value));
      }
      if (key === 'targetFaction' && value && typeof value === 'object') {
        const target = factions.find((item) => item.id === row.targetFactionId);
        return Boolean(target && matches(target, value));
      }
      if (key === 'location' && value && typeof value === 'object') {
        return true;
      }
      return matchesValue(row[key], value);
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
    count: async ({ where }: AnyRecord) => rows.filter((row) => matches(row, where)).length,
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
    data: { projects, factions, states, memberships, relations, rules, locationFactions, characters, worldRules, chapters },
    prisma: {
      $queryRaw: async () => [],
      async $transaction(work: any) { return work(this); },
      project: makeModel(projects, 'project'),
      faction: makeModel(factions, 'faction'),
      factionState: makeModel(states, 'state'),
      factionMembership: makeModel(memberships, 'membership'),
      factionRelation: makeModel(relations, 'relation'),
      factionRule: makeModel(rules, 'rule'),
      locationFaction: makeModel(locationFactions, 'location-faction'),
      character: makeModel(characters, 'character'),
      worldRule: makeModel(worldRules, 'world-rule'),
      chapter: makeModel(chapters, 'chapter'),
    },
  };
}

async function testCreateFactionDraftFirstParentAndListFilters() {
  const { prisma } = createPrismaStub();
  const service = new FactionsService(prisma as any);

  const parent = await service.createFaction('project-1', { name: '  青云宗  ', aliases: [' 青云门 '], factionType: 'sect', narrativeRole: 'protagonist_side' });
  const child = await service.createFaction('project-1', { name: '剑阁', parentId: parent.id, factionType: 'sect', status: 'active' });
  const hidden = await service.createFaction('project-1', { name: '黑莲教', factionType: 'cult', status: 'hidden' });

  assert.equal(parent.name, '青云宗');
  assert.equal(parent.projectId, 'project-1');
  assert.equal(parent.canonStatus, 'draft');
  assert.deepEqual(parent.aliases, ['青云门']);

  const listed = await service.listFactions('project-1', { factionType: 'sect', parentId: parent.id, keyword: '剑', page: '1', pageSize: '10' });
  assert.equal(listed.total, 1);
  assert.deepEqual(listed.items.map((item: any) => item.id), [child.id]);

  const roots = await service.listFactions('project-1', { parentId: ' null ' });
  assert.deepEqual(roots.items.map((item: any) => item.id).sort(), [parent.id, hidden.id].sort());
}

async function testProfileUsesLatestStateAndRelations() {
  const { prisma } = createPrismaStub();
  const service = new FactionsService(prisma as any);
  const faction = await service.createFaction('project-1', { name: '青云宗' });
  const target = await service.createFaction('project-1', { name: '黑莲教' });
  await service.createState('project-1', faction.id, { stage: 'old', orderIndex: 1, chapterId: 'chapter-1' });
  const latest = await service.createState('project-1', faction.id, { stage: 'new', orderIndex: 2 });
  const membership = await service.createMembership('project-1', faction.id, { characterId: 'character-1', membershipType: 'disciple' });
  const relation = await service.createRelation('project-1', faction.id, { targetFactionId: target.id, relationType: 'enemy_of' });
  const rule = await service.createRule('project-1', faction.id, { worldRuleId: 'rule-1', isPrimary: true });

  const profile = await service.getProfile('project-1', faction.id);

  assert.equal(profile.faction.id, faction.id);
  assert.equal(profile.latestState?.id, latest.id);
  assert.deepEqual(profile.memberships.map((item: any) => item.id), [membership.id]);
  assert.deepEqual(profile.relations.map((item: any) => item.id), [relation.id]);
  assert.deepEqual(profile.rules.map((item: any) => item.id), [rule.id]);
}

async function testRelationsEnforceProjectBoundaryAndSoftDelete() {
  const { prisma } = createPrismaStub();
  const service = new FactionsService(prisma as any);
  const faction = await service.createFaction('project-1', { name: '青云宗' });
  const membership = await service.createMembership('project-1', faction.id, { characterId: 'character-1' });

  await assert.rejects(
    () => service.createMembership('project-1', faction.id, { characterId: 'missing-character' }),
    (error) => error instanceof BadRequestException,
  );
  await assert.rejects(
    () => service.getFaction('project-2', faction.id),
    (error) => error instanceof NotFoundException,
  );

  const deleted = await service.deleteMembership('project-1', faction.id, membership.id);
  assert.ok(deleted.deletedAt instanceof Date);
  const memberships = await service.listMemberships('project-1', faction.id);
  assert.deepEqual(memberships, []);
}

async function testParentCannotPointToSelf() {
  const { prisma } = createPrismaStub();
  const service = new FactionsService(prisma as any);
  const faction = await service.createFaction('project-1', { name: '青云宗' });

  await assert.rejects(
    () => service.updateFaction('project-1', faction.id, { parentId: faction.id }),
    (error) => error instanceof BadRequestException,
  );
}

async function testRelationIdsTrimAndRejectSelfRelations() {
  const { prisma } = createPrismaStub();
  const service = new FactionsService(prisma as any);
  const faction = await service.createFaction('project-1', { name: '青云宗' });
  const target = await service.createFaction('project-1', { name: '黑莲教' });

  const relation = await service.createRelation('project-1', faction.id, { targetFactionId: ` ${target.id} ` });
  assert.equal(relation.targetFactionId, target.id);
  await assert.rejects(
    () => service.createRelation('project-1', faction.id, { targetFactionId: ` ${faction.id} ` }),
    (error) => error instanceof BadRequestException,
  );
  await assert.rejects(
    () => service.updateFaction('project-1', faction.id, { parentId: '   ' }),
    (error) => error instanceof BadRequestException,
  );
}

async function run() {
  await testCreateFactionDraftFirstParentAndListFilters();
  await testProfileUsesLatestStateAndRelations();
  await testRelationsEnforceProjectBoundaryAndSoftDelete();
  await testParentCannotPointToSelf();
  await testRelationIdsTrimAndRejectSelfRelations();
  console.log('factions service behavior tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});


import { test } from 'node:test';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';

test('Faction shared CRUD preserves lifecycle, JSON and parent ownership', async () => {
  const { prisma } = createPrismaStub();
  const service = new FactionsService(prisma as unknown as PrismaService);
  const first = await service.createFaction('project-1', { name: ' first ' });
  const second = await service.createFaction('project-1', { name: 'second' });
  assert.equal(first.canonStatus, 'draft');
  assert.equal(first.name, 'first');
  await service.confirmFaction('project-1', first.id);
  assert.equal((await service.getFaction('project-1', first.id)).canonStatus, 'confirmed');
  await service.archiveFaction('project-1', first.id);
  assert.equal((await service.getFaction('project-1', first.id)).canonStatus, 'archived');
  await assert.rejects(() => service.getFaction('project-1', 'missing'), { message: 'Faction missing not found in project project-1' });
  await service.deleteFaction('project-1', first.id);
  await assert.rejects(() => service.getFaction('project-1', first.id), NotFoundException);
  assert.equal((await service.getFaction('project-1', second.id)).id, second.id);
  const state = await service.createState('project-1', second.id, { stage: ' earlier ', orderIndex: 1 });
  const third = await service.createFaction('project-1', { name: 'third' });
  await assert.rejects(() => service.updateState('project-1', third.id, state.id, { stage: 'wrong parent' }), NotFoundException);
  assert.equal((await service.getState('project-1', second.id, state.id)).stage, 'earlier');
  await service.updateState('project-1', second.id, state.id, { stage: 'later' });
  await service.deleteState('project-1', second.id, state.id);
  assert.deepEqual(await service.listStates('project-1', second.id), []);
  const rule = await service.createRule('project-1', second.id, { worldRuleId: ' rule-1 ', notes: ' keep ', isPrimary: true });
  const other = await service.createFaction('project-1', { name: 'other' });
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
    name: `势力 ${index}`, aliases: [`别名 ${index}`, `旧名 ${index}`],
    parentId: null, factionType: 'sect', narrativeRole: 'supporting',
    summary: '摘要', description: '完整设定', ideology: null, goal: '守护',
    structure: null, resources: null, status: 'active', visibility: 'public',
    importance: 60 - index, orderIndex: index,
    canonStatus: ['draft', 'confirmed', 'archived'][index % 3],
    sourceType: 'generated_draft', sourceId: `draft-${index}`,
    createdAt: new Date('2026-12-01'), updatedAt: new Date('2026-12-02'), deletedAt: null,
  }));
  stub.data.factions.push(...[...rows].reverse(),
    { ...rows[0], id: 'foreign', projectId: 'project-2' },
    { ...rows[0], id: 'deleted', deletedAt: new Date('2026-12-03') });
  stub.data.projects.push({ id: 'project-2', deletedAt: null });
  return { ...stub, rows, service: new FactionsService(stub.prisma as unknown as PrismaService) };
}

test('Faction context directory keeps all 60 names and aliases across canon states with one narrow query', async () => {
  const { service, calls } = createContextFixture();
  const directory = await service.listNameDirectoryForContext('project-1');
  assert.equal(directory.length, 60);
  assert.deepEqual(directory, Array.from({ length: 60 }, (_, index) => ({
    id: `asset-${String(index).padStart(3, '0')}`, name: `势力 ${index}`,
    aliases: [`别名 ${index}`, `旧名 ${index}`],
  })));
  assert.deepEqual(calls, [
    { model: 'project', operation: 'findFirst', args: { where: { id: 'project-1', deletedAt: null }, select: { id: true } } },
    { model: 'faction', operation: 'findMany', args: {
      where: { projectId: 'project-1', deletedAt: null }, orderBy: { id: 'asc' },
      select: { id: true, name: true, aliases: true },
    } },
  ]);
});

test('Faction context targets return full draft, confirmed and archived rows in first input order using one batch', async () => {
  const { service, calls, rows } = createContextFixture();
  const ids = ['asset-059', 'asset-001', 'asset-059', 'asset-000'] as const;
  const selected = await service.listSelectedForContext('project-1', ids);
  assert.deepEqual(selected, [rows[59], rows[1], rows[0]]);
  assert.deepEqual(ids, ['asset-059', 'asset-001', 'asset-059', 'asset-000']);
  assert.deepEqual(calls, [
    { model: 'project', operation: 'findFirst', args: { where: { id: 'project-1', deletedAt: null }, select: { id: true } } },
    { model: 'faction', operation: 'findMany', args: {
      where: { projectId: 'project-1', deletedAt: null, id: { in: ['asset-059', 'asset-001', 'asset-000'] } },
    } },
  ]);
});

test('Faction empty context targets perform zero database queries even for a missing project', async () => {
  const { service, calls } = createContextFixture();
  assert.deepEqual(await service.listSelectedForContext('missing-project', []), []);
  assert.deepEqual(calls, []);
});

for (const id of ['missing', 'foreign', 'deleted']) {
  test(`Faction context targets reject the entire batch for ${id}`, async () => {
    const { service, calls } = createContextFixture();
    await assert.rejects(() => service.listSelectedForContext('project-1', ['asset-001', id, 'asset-001']), NotFoundException);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].args, { where: { projectId: 'project-1', deletedAt: null, id: { in: ['asset-001', id] } } });
  });
}

test('Faction context reads reject missing and deleted projects before querying entities', async () => {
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

test('Faction existing context list still filters confirmed assets and honors take', async () => {
  const { service } = createContextFixture();
  const assets = await service.listForContext('project-1', 1);
  assert.equal(assets.length, 1);
  assert.equal(assets[0].id, 'asset-001');
  assert.equal(assets[0].canonStatus, 'confirmed');
});
