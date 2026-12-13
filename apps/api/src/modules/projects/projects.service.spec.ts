import { strict as assert } from 'node:assert';
import { ProjectsService } from './projects.service';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

type AnyRecord = Record<string, any>;

test('Q3-1 create, update and domain profile writes validate craft before persistence and preserve metadata', async () => {
  const { prisma } = createPrismaStub();
  const service = new ProjectsService(prisma as any);
  const raw = { other: { keep: ['值'] }, writingCraft: { forbiddenPhrases: ['  禁词  '], stylePreset: 'restrained_cold' } };
  const expected = { other: { keep: ['值'] }, writingCraft: {
    styleExemplars: [], forbiddenPhrases: ['禁词'], antiAiClicheEnabled: true, stylePreset: 'restrained_cold',
  } };
  assert.deepEqual((await service.create({ title: '新作', metadata: raw })).metadata, expected);
  assert.deepEqual((await service.update('project-1', { metadata: raw })).metadata, expected);
  assert.deepEqual((await service.updateProfile('project-1', { metadata: raw }, prisma as any)).metadata, expected);
  assert.deepEqual(raw.writingCraft.forbiddenPhrases, ['  禁词  ']);
  const invalid = [{ stylePreset: 'cold' }, { antiAiClicheEnabled: 'false' },
    { styleExemplars: Array(4).fill({ id: 's', title: '样章', excerpt: '雨' }) },
    { styleExemplars: [{ id: 's', title: '样章', excerpt: '雨'.repeat(3001) }] },
    { forbiddenPhrases: Array(41).fill('禁词') }, { forbiddenPhrases: ['禁'.repeat(51)] },
    { narrativeDirectives: '令'.repeat(501) }, { forbiddenPhrases: null }, 'bad'];
  for (const writingCraft of invalid) {
    const is400 = (error: unknown) => error instanceof BadRequestException && error.getStatus() === 400;
    await assert.rejects(service.create({ title: '坏配置', metadata: { writingCraft } }), is400);
    await assert.rejects(service.update('project-1', { metadata: { writingCraft } }), is400);
    await assert.rejects(async () => service.updateProfile('project-1', { metadata: { writingCraft } }, prisma as any), is400);
  }
  assert.deepEqual((await service.get('project-1')).metadata, expected);
  const first = await service.create({ title: '默认一', metadata: { writingCraft: null } });
  const second = await service.create({ title: '默认二', metadata: { writingCraft: {} } });
  (first.metadata as AnyRecord).writingCraft.forbiddenPhrases.push('污染');
  assert.deepEqual((second.metadata as AnyRecord).writingCraft.forbiddenPhrases, []);
});

test('Q3-1 metadata null, omission and unrelated JSON retain their existing write contracts', async () => {
  const { prisma } = createPrismaStub();
  const service = new ProjectsService(prisma as any);
  assert.equal((await service.create({ title: '无配置' })).metadata, undefined);
  assert.equal((await service.create({ title: '清空', metadata: null } as any)).metadata, Prisma.DbNull);
  await service.update('project-1', { metadata: { keep: '值' } });
  assert.deepEqual((await service.update('project-1', { title: '改名' })).metadata, { keep: '值' });
  assert.equal((await service.update('project-1', { metadata: null } as any)).metadata, Prisma.DbNull);
  for (const metadata of ['legacy', [], 1, { keep: true }]) {
    assert.deepEqual((await service.create({ title: '旧路径', metadata })).metadata, metadata);
    assert.deepEqual((await service.updateProfile('project-1', { metadata }, prisma as any)).metadata, metadata);
  }
});

test('getActiveProjectForContext uses bound client with active project and selected drafts', async () => {
  const calls: unknown[] = [];
  const result = { id: 'project', deletedAt: null, generatedDrafts: [] };
  const client = { project: { async findFirst(query: unknown) { calls.push(query); return result; } } };
  const service = new ProjectsService({} as any);
  const selection = { where: { status: 'pending' as const }, orderBy: { updatedAt: 'desc' as const } };
  assert.equal(await service.getActiveProjectForContext('project', selection, client as any), result);
  assert.deepEqual(calls, [{ where: { id: 'project', deletedAt: null }, include: { generatedDrafts: selection } }]);
});

function createPrismaStub() {
  const projects = [{ id: 'project-1', title: '雾港第十三响', status: 'active', deletedAt: null }];
  const genres: AnyRecord[] = [];
  const tags: AnyRecord[] = [];
  const chapters = [
    { id: 'chapter-1', projectId: 'project-1', deletedAt: null },
    { id: 'chapter-deleted', projectId: 'project-1', deletedAt: new Date() },
  ];
  const characters = [
    { id: 'character-deleted-1', projectId: 'project-1', deletedAt: new Date() },
    { id: 'character-deleted-2', projectId: 'project-1', deletedAt: new Date() },
  ];
  const worldItems = [
    { id: 'world-item-1', projectId: 'project-1', deletedAt: null },
    { id: 'world-item-deleted', projectId: 'project-1', deletedAt: new Date() },
  ];
  const generationTasks = [
    { id: 'task-1', projectId: 'project-1' },
    { id: 'task-2', projectId: 'project-1' },
  ];
  const generatedDrafts = [
    { id: 'd1', projectId: 'project-1', deletedAt: null, status: 'pending', targetType: 'story_character' },
    { id: 'd2', projectId: 'project-1', deletedAt: null, status: 'pending', targetType: 'story_location' },
    { id: 'd3', projectId: 'project-1', deletedAt: null, status: 'pending', targetType: 'story_relationship' },
    { id: 'd4', projectId: 'project-1', deletedAt: null, status: 'pending', targetType: 'scene_version' },
    { id: 'd5', projectId: 'project-1', deletedAt: null, status: 'applied', targetType: 'story_character' },
    { id: 'd6', projectId: 'project-1', deletedAt: new Date(), status: 'pending', targetType: 'story_location' },
    { id: 'd7', projectId: 'other', deletedAt: null, status: 'pending', targetType: 'story_character' },
  ];

  const matches = (row: AnyRecord, where?: AnyRecord): boolean => !where || Object.entries(where).every(([key, value]) => {
    if (value && typeof value === 'object' && 'in' in value) return value.in.includes(row[key]);
    return row[key] === value;
  });

  const relationRows: Record<string, AnyRecord[]> = { chapters, characters, worldItems, generationTasks, generatedDrafts };
  const applyInclude = (row: AnyRecord, include?: AnyRecord) => {
    if (!include?._count?.select) return row;
    const counts = Object.fromEntries(Object.entries(include._count.select).map(([relation, selector]) => {
      const rows = relationRows[relation] ?? [];
      const where = selector === true ? undefined : (selector as AnyRecord).where;
      return [relation, rows.filter((item) => item.projectId === row.id && matches(item, where)).length];
    }));
    return { ...row, genres: [], tags: [], _count: counts };
  };

  const makeModel = (rows: AnyRecord[], prefix: string) => ({
    findMany: async ({ where, include }: AnyRecord = {}) => rows.filter((row) => matches(row, where)).map((row) => applyInclude(row, include)),
    findFirst: async ({ where, include, select }: AnyRecord = {}) => {
      const row = rows.find((item) => matches(item, where));
      if (!row) return null;
      if (select) return Object.fromEntries(Object.keys(select).map((key) => [key, row[key]]));
      return applyInclude(row, include);
    },
    create: async ({ data, include }: AnyRecord) => {
      const row = { id: `${prefix}-${rows.length + 1}`, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, ...data };
      rows.push(row);
      return applyInclude(row, include);
    },
    update: async ({ where, data, include }: AnyRecord) => {
      const row = rows.find((item) => matches(item, where));
      if (!row) throw new Error(`${prefix} not found`);
      Object.assign(row, data, { updatedAt: new Date() });
      return applyInclude(row, include);
    },
    deleteMany: async ({ where }: AnyRecord) => {
      for (let index = rows.length - 1; index >= 0; index--) if (matches(rows[index], where)) rows.splice(index, 1);
    },
    createMany: async ({ data }: AnyRecord) => rows.push(...data),
    count: async ({ where }: AnyRecord) => rows.filter((row) => matches(row, where)).length,
  });

  const prisma = {
    project: makeModel(projects, 'project'),
    genre: makeModel(genres, 'genre'),
    tag: makeModel(tags, 'tag'),
    projectGenre: makeModel([], 'project-genre'),
    projectTag: makeModel([], 'project-tag'),
    generatedDraft: {
      async groupBy({ where }: AnyRecord) {
        const counts = new Map<string, number>();
        for (const draft of generatedDrafts.filter((row) => matches(row, where))) counts.set(draft.projectId, (counts.get(draft.projectId) ?? 0) + 1);
        return [...counts].map(([projectId, count]) => ({ projectId, _count: { _all: count } }));
      },
    },
    $queryRaw: async () => [],
    $transaction: async (fn: any) => fn(prisma),
  };

  return { prisma, projects };
}

test('list draft group count equals get filtered count with one batch', async () => {
  const { prisma, projects } = createPrismaStub();
  projects.push({ id: 'project-2', title: '空项目', status: 'active', deletedAt: null });
  const service = new ProjectsService(prisma as any);
  let batches = 0;
  const groupBy = prisma.generatedDraft.groupBy;
  prisma.generatedDraft.groupBy = async (args) => { batches++; return groupBy(args); };
  const list = await service.list();
  assert.equal(batches, 1);
  assert.equal(list[0]._count.generatedDrafts, 3);
  assert.deepEqual(list[0], await service.get('project-1'));
  assert.equal(list[1]._count.generatedDrafts, 0);
  projects.splice(0);
  assert.deepEqual(await service.list(), []);
  assert.equal(batches, 1);
});

test('taxonomy expires at fifteen seconds and update/remove invalidate committed data', async (t) => {
  t.mock.method(Date, 'now', () => 0);
  const { prisma } = createPrismaStub();
  let reads = 0;
  const read = prisma.projectGenre.findMany;
  prisma.projectGenre.findMany = async (args) => { reads++; return read(args); };
  const service = new ProjectsService(prisma as any);
  await service.getContextTaxonomy('project-1');
  await service.getContextTaxonomy('project-1');
  assert.equal(reads, 1);
  await service.getContextTaxonomy('other');
  assert.equal(reads, 2);
  t.mock.method(Date, 'now', () => 15000);
  await service.getContextTaxonomy('project-1');
  assert.equal(reads, 3);
  await service.update('project-1', { title: '更新' });
  await service.getContextTaxonomy('project-1');
  assert.equal(reads, 4);
  await service.remove('project-1');
  await service.getContextTaxonomy('project-1');
  assert.equal(reads, 5);
});

async function testProjectCountsIgnoreSoftDeletedResources() {
  const { prisma } = createPrismaStub();
  const service = new ProjectsService(prisma as any);

  const project = await service.get('project-1');

  assert.equal(project._count.chapters, 1);
  assert.equal(project._count.characters, 0);
  assert.equal(project._count.worldItems, 1);
  assert.equal(project._count.generationTasks, 2);
}

async function run() {
  await testProjectCountsIgnoreSoftDeletedResources();
  console.log('projects service behavior tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
