import { strict as assert } from 'node:assert';
import { ProjectsService } from './projects.service';

type AnyRecord = Record<string, any>;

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

  const matches = (row: AnyRecord, where?: AnyRecord): boolean => !where || Object.entries(where).every(([key, value]) => {
    if (value && typeof value === 'object' && 'in' in value) return value.in.includes(row[key]);
    return row[key] === value;
  });

  const relationRows: Record<string, AnyRecord[]> = { chapters, characters, worldItems, generationTasks };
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
    $transaction: async (fn: any) => fn(prisma),
  };

  return { prisma };
}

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
