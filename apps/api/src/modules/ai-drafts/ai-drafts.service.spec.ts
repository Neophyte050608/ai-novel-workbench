import { strict as assert } from 'node:assert';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { AiDraftsService } from './ai-drafts.service';
import { test } from 'node:test';
import { storyCharacterFields, storyEntitySpecByTargetType } from '@ai-novel/shared-types';

type AnyRecord = Record<string, any>;

test('MEM4.2 memory proposal owner reads same target pending plus explicit scoped sources once without mutations', async () => {
  const rows = [
    { id: 'pending', projectId: 'p', targetId: 'c', draftType: 'extractFacts', targetType: 'memory_proposal', status: 'pending', deletedAt: null },
    { id: 'applied', projectId: 'p', targetId: 'c', draftType: 'extractFacts', targetType: 'memory_proposal', status: 'applied', deletedAt: null },
    { id: 'other', projectId: 'p', targetId: 'other', draftType: 'extractFacts', targetType: 'memory_proposal', status: 'pending', deletedAt: null },
    { id: 'foreign', projectId: 'q', targetId: 'c', draftType: 'extractFacts', targetType: 'memory_proposal', status: 'pending', deletedAt: null },
    { id: 'deleted', projectId: 'p', targetId: 'c', draftType: 'extractFacts', targetType: 'memory_proposal', status: 'pending', deletedAt: new Date() },
  ];
  const before = structuredClone(rows);
  const calls: any[] = [];
  const match = (row: any, where: any): boolean => Object.entries(where).every(([key, value]: any) =>
    key === 'OR' ? value.some((entry: any) => match(row, entry))
      : value && typeof value === 'object' && 'in' in value ? value.in.includes(row[key]) : row[key] === value);
  const service = new AiDraftsService({
    project: { findFirst: async () => ({ id: 'p', deletedAt: null }) },
    generatedDraft: { findMany: async (q: any) => { calls.push(q); return rows.filter(row => match(row, q.where)); } },
  } as any);
  assert.deepEqual((await service.getPendingMemoryProposals('p', 'c', ['applied', 'other', 'foreign', 'deleted'])).map(row => row.id),
    ['pending', 'applied', 'other']);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    where: { projectId: 'p', deletedAt: null, OR: [
      { targetType: 'memory_proposal', targetId: 'c', draftType: 'extractFacts', status: 'pending' },
      { id: { in: ['applied', 'other', 'foreign', 'deleted'] } },
    ] }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  assert.deepEqual(rows, before);
});

test('contextSelection retains pending scope, OR selection and original ordering', async () => {
  const calls: unknown[] = [];
  const service = new AiDraftsService({ generatedDraft: { async findMany(query: unknown) { calls.push(query); return []; } } } as any);
  for (const [ids, targetId] of [[['d1'], undefined], [[], 'chapter'], [['d1'], 'chapter']] as Array<[string[], string | undefined]>) {
    await service.listForContext('project', ids, targetId);
    assert.deepEqual(calls.at(-1), service.contextSelection('project', ids, targetId));
  }
  assert.deepEqual(service.contextSelection('project', ['d1'], 'chapter'), {
    where: { projectId: 'project', status: 'pending', deletedAt: null, OR: [{ id: { in: ['d1'] } }, { targetId: 'chapter' }] },
    orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
  });
  await service.listForContext('project', []);
  assert.equal(calls.length, 3);
});

function createPrismaStub() {
  const now = new Date('2026-11-27T00:00:00.000Z');
  const projects: AnyRecord[] = [{ id: 'project-1', title: '旧标题', status: 'planning', logline: null, deletedAt: null }, { id: 'project-2', title: '旁支', status: 'planning', deletedAt: null }];
  const chapters: AnyRecord[] = [{ id: 'chapter-1', projectId: 'project-1', currentVersionId: null, deletedAt: null }];
  const scenes: AnyRecord[] = [{ id: 'scene-1', projectId: 'project-1', chapterId: 'chapter-1', currentPlanId: null, currentVersionId: null, deletedAt: null }];
  const generatedDrafts: AnyRecord[] = [];
  const chapterVersions: AnyRecord[] = [];
  const scenePlans: AnyRecord[] = [];
  const sceneVersions: AnyRecord[] = [];
  const chapterSummaries: AnyRecord[] = [];
  const characters: AnyRecord[] = [];
  const locations: AnyRecord[] = [];
  const relationships: AnyRecord[] = [];
  const factions: AnyRecord[] = [];
  const species: AnyRecord[] = [];
  const worldRules: AnyRecord[] = [];
  const abilities: AnyRecord[] = [];
  const storyItems: AnyRecord[] = [];
  const memoryEntries: AnyRecord[] = [];
  const memoryLinks: AnyRecord[] = [];
  const tables = { projects, chapters, scenes, generatedDrafts, chapterVersions, scenePlans, sceneVersions, chapterSummaries, characters, locations, relationships, factions, species, worldRules, abilities, storyItems, memoryEntries, memoryLinks };
  const events: string[] = [];
  let idCounter = 1;

  const matches = (row: AnyRecord, where: AnyRecord): boolean => Object.entries(where ?? {}).every(([key, value]) => {
    if (value && typeof value === 'object' && 'in' in value) return value.in.includes(row[key]);
    if (value === undefined) return true;
    return row[key] === value;
  });

  const orderRows = (rows: AnyRecord[], orderBy?: AnyRecord | AnyRecord[]) => {
    const orders = Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [];
    return [...rows].sort((a, b) => {
      for (const order of orders) {
        for (const [field, direction] of Object.entries(order) as [string, 'asc' | 'desc'][]) {
          const av = a[field] instanceof Date ? a[field].getTime() : a[field];
          const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
          if (av === bv) continue;
          return (av > bv ? 1 : -1) * (direction === 'desc' ? -1 : 1);
        }
      }
      return 0;
    });
  };

  const makeModel = (rows: AnyRecord[], prefix: string) => ({
    findFirst: async ({ where, orderBy }: AnyRecord) => orderRows(rows.filter((row) => matches(row, where)), orderBy)[0] ?? null,
    findMany: async ({ where, orderBy }: AnyRecord) => orderRows(rows.filter((row) => matches(row, where)), orderBy),
    create: async ({ data }: AnyRecord) => {
      events.push(`create:${prefix}`);
      const row = { id: `${prefix}-${idCounter++}`, createdAt: now, updatedAt: now, deletedAt: null, ...data };
      rows.push(row);
      return row;
    },
    update: async ({ where, data }: AnyRecord) => {
      events.push(`update:${prefix}`);
      const row = rows.find((item) => matches(item, where));
      if (!row) throw new Error(`${prefix} not found`);
      Object.assign(row, data, { updatedAt: now });
      return row;
    },
    updateMany: async ({ where, data }: AnyRecord) => {
      const found = rows.filter(row => matches(row, where));
      found.forEach(row => Object.assign(row, data));
      return { count: found.length };
    },
    count: async ({ where }: AnyRecord) => rows.filter(row => matches(row, where)).length,
    createMany: async ({ data }: AnyRecord) => { rows.push(...data); return { count: data.length }; },
    deleteMany: async ({ where }: AnyRecord) => {
      const found = rows.filter(row => matches(row, where));
      found.forEach(row => rows.splice(rows.indexOf(row), 1));
      return { count: found.length };
    },
  });

  const prisma = {
    project: makeModel(projects, 'project'),
    chapter: makeModel(chapters, 'chapter'),
    scene: makeModel(scenes, 'scene'),
    generatedDraft: makeModel(generatedDrafts, 'draft'),
    chapterVersion: makeModel(chapterVersions, 'chapter-version'),
    scenePlan: makeModel(scenePlans, 'scene-plan'),
    sceneVersion: makeModel(sceneVersions, 'scene-version'),
    chapterSummary: makeModel(chapterSummaries, 'chapter-summary'),
    character: makeModel(characters, 'character'),
    location: makeModel(locations, 'location'),
    relationship: makeModel(relationships, 'relationship'),
    faction: makeModel(factions, 'faction'),
    species: makeModel(species, 'species'),
    worldRule: makeModel(worldRules, 'world-rule'),
    ability: makeModel(abilities, 'ability'),
    storyItem: makeModel(storyItems, 'story-item'),
    memoryEntry: makeModel(memoryEntries, 'memory-entry'),
    memoryEntityLink: makeModel(memoryLinks, 'memory-link'),
    $queryRaw: async (query: AnyRecord) => { events.push(`lock:${query.text ?? query.join('?')}`); return []; },
    $transaction: async (callbackOrOps: any) => {
      const saved = structuredClone(tables);
      try {
        return typeof callbackOrOps === 'function' ? await callbackOrOps(prisma) : await Promise.all(callbackOrOps);
      } catch (error) {
        for (const key of Object.keys(tables) as Array<keyof typeof tables>) tables[key].splice(0, tables[key].length, ...saved[key]);
        throw error;
      }
    },
  };

  return { data: tables, prisma, events };
}

const worldCases = [
  { target: 'story_faction', delegate: 'faction', table: 'factions', sqlTable: 'Faction' },
  { target: 'story_species', delegate: 'species', table: 'species', sqlTable: 'Species' },
  { target: 'story_world_rule', delegate: 'worldRule', table: 'worldRules', sqlTable: 'WorldRule' },
  { target: 'story_ability', delegate: 'ability', table: 'abilities', sqlTable: 'Ability' },
  { target: 'story_item', delegate: 'storyItem', table: 'storyItems', sqlTable: 'StoryItem' },
] as const;

function worldPayload(target: string): AnyRecord {
  return Object.fromEntries(storyEntitySpecByTargetType(target)!.fields.map((field) =>
    [field.key, field.list ? [' 别称 ', '别称'] : field.numeric ? 7 : ` ${field.key}设定 `]));
}

for (const entry of worldCases) {
  test(`${entry.target}: reviewed creation writes only entity fields, keeps draft canon and is idempotent`, async () => {
    const { data, prisma } = createPrismaStub();
    const service = new AiDraftsService(prisma as any);
    const payload = { ...worldPayload(entry.target), evidence: '原文', fieldStatus: {}, projectId: 'project-2',
      id: 'injected', targetId: 'foreign', baselineUpdatedAt: 'invalid', canonStatus: 'confirmed',
      sourceType: 'user', sourceId: 'foreign', parentId: 'foreign', deletedAt: 'now', metadata: { set: 'unsafe' },
      ...(entry.target === 'story_world_rule' ? { name: 'wrong', aliases: ['wrong'] } : {}) };
    const draft = await service.createDraft('project-1', { targetType: entry.target, draftType: 'story_entities', payload });
    await service.updateDraft('project-1', draft.id, { review: { selected: true, endpointMap: {} } });
    const applied = await service.applyDraft('project-1', draft.id);
    const rows = data[entry.table];
    assert.equal(rows.length, 1);
    const row = rows[0];
    assert.equal(row.projectId, 'project-1');
    assert.equal(row.canonStatus, 'draft');
    assert.equal(row.sourceType, 'generated_draft');
    assert.equal(row.sourceId, draft.id);
    assert.equal(row[entry.target === 'story_world_rule' ? 'title' : 'name'], entry.target === 'story_world_rule' ? 'title设定' : 'name设定');
    if (entry.target !== 'story_world_rule') assert.deepEqual(row.aliases, ['别称']);
    for (const key of ['evidence', 'fieldStatus', 'targetId', 'baselineUpdatedAt', 'parentId', 'metadata']) assert.equal(key in row, false, key);
    if (entry.target === 'story_world_rule') { assert.equal('name' in row, false); assert.equal('aliases' in row, false); }
    assert.equal(applied.appliedTargetType, entry.target);
    assert.equal(applied.appliedTargetId, row.id);
    assert.equal(((await service.getDraft('project-1', draft.id)).payload as AnyRecord).evidence, '原文');
    await assert.rejects(service.applyDraft('project-1', draft.id), /pending/);
    assert.equal(rows.length, 1);
  });

  test(`${entry.target}: completion preserves canon, provenance and absent fields under the entity lock`, async () => {
    const { data, prisma, events } = createPrismaStub();
    const service = new AiDraftsService(prisma as any);
    const entity = await prisma[entry.delegate].create({ data: { ...worldPayload(entry.target), projectId: 'project-1', summary: null,
      description: '原内容', canonStatus: 'confirmed', sourceType: 'user', sourceId: 'original' } });
    const draft = await service.createDraft('project-1', { targetType: entry.target, targetId: entity.id, draftType: 'story_entities',
      payload: { summary: ' 用户审核补全 ', evidence: '引用', fieldStatus: {}, canonStatus: 'draft', sourceId: 'unsafe' } },
    { mode: 'complete', schemaVersion: 2, fieldKeys: ['summary'], baselineUpdatedAt: entity.updatedAt.toISOString() });
    // JSON DTOs reject undefined; this exercises an internal stored-payload edge.
    (draft.payload as AnyRecord).description = undefined;
    events.length = 0;
    const originalFind = prisma[entry.delegate].findFirst;
    prisma[entry.delegate].findFirst = async (args: AnyRecord) => { events.push('read:target'); return originalFind(args); };
    await service.applyDraft('project-1', draft.id);
    const row = data[entry.table][0];
    assert.equal(row.summary, '用户审核补全');
    assert.equal(row.description, '原内容');
    assert.equal(row.canonStatus, 'confirmed');
    assert.equal(row.sourceType, 'user');
    assert.equal(row.sourceId, 'original');
    assert.equal('evidence' in row, false);
    const lock = events.findIndex((event) => event.includes(`"${entry.sqlTable}"`) && event.includes('FOR UPDATE'));
    assert.ok(lock >= 0 && lock < events.indexOf('read:target'));
    assert.ok(events.indexOf('read:target') < events.findIndex((event) => event.startsWith('update:') && event !== 'update:draft'));
  });

  test(`${entry.target}: stale and invalid baselines reject with 409 and leave all data pending`, async () => {
    for (const baseline of ['2020-01-01T00:00:00.000Z', 'invalid', '', null, 17, {}]) {
      const { data, prisma } = createPrismaStub();
      const service = new AiDraftsService(prisma as any);
      const entity = await prisma[entry.delegate].create({ data: { ...worldPayload(entry.target), projectId: 'project-1', summary: '原内容', canonStatus: 'draft' } });
      const draft = await service.createDraft('project-1', { targetType: entry.target, targetId: entity.id, draftType: 'story_entities', payload: { summary: '补全' } },
        { baselineUpdatedAt: baseline } as any);
      await assert.rejects(service.applyDraft('project-1', draft.id), (error) => error instanceof ConflictException && error.getStatus() === 409);
      assert.equal(data[entry.table][0].summary, '原内容');
      assert.equal((await service.getDraft('project-1', draft.id)).status, 'pending');
    }
  });

  test(`${entry.target}: a final draft write failure rolls back both creation and completion`, async () => {
    for (const complete of [false, true]) {
      const { data, prisma, events } = createPrismaStub();
      const service = new AiDraftsService(prisma as any);
      const entity = complete ? await prisma[entry.delegate].create({ data: { ...worldPayload(entry.target), projectId: 'project-1', summary: '原内容', canonStatus: 'draft' } }) : null;
      const draft = await service.createDraft('project-1', { targetType: entry.target, targetId: entity?.id, draftType: 'story_entities', payload: complete ? { summary: '补全' } : worldPayload(entry.target) });
      const before = structuredClone(data[entry.table]);
      const beforeDraft = structuredClone(draft);
      const originalUpdate = prisma.generatedDraft.update;
      prisma.generatedDraft.update = async (args: AnyRecord) => {
        await originalUpdate(args);
        throw new Error('injected final status failure');
      };
      events.length = 0;
      await assert.rejects(service.applyDraft('project-1', draft.id), /injected final status failure/);
      assert.ok(events.some((event) => event === `${complete ? 'update' : 'create'}:${entry.delegate === 'worldRule' ? 'world-rule' : entry.delegate === 'storyItem' ? 'story-item' : entry.delegate}`));
      assert.deepEqual(data[entry.table], before);
      assert.deepEqual(await service.getDraft('project-1', draft.id), beforeDraft);
    }
  });

  test(`${entry.target}: unavailable targets, unsafe fields and incomplete reviewed input cannot apply`, async () => {
    const { data, prisma } = createPrismaStub();
    const service = new AiDraftsService(prisma as any);
    for (const state of [{ projectId: 'project-2' }, { deletedAt: new Date() }, { canonStatus: 'archived' }, { id: 'absent' }]) {
      const entity = await prisma[entry.delegate].create({ data: { ...worldPayload(entry.target), projectId: 'project-1', canonStatus: 'confirmed', ...state } });
      const draft = await service.createDraft('project-1', { targetType: entry.target, targetId: state.id ? 'missing' : entity.id, draftType: 'story_entities', payload: { summary: '补全' } });
      await assert.rejects(service.applyDraft('project-1', draft.id), (error) => error instanceof BadRequestException || error instanceof NotFoundException);
      assert.equal((await service.getDraft('project-1', draft.id)).status, 'pending');
    }
    for (const patch of [
      { [entry.target === 'story_world_rule' ? 'title' : 'name']: '' },
      { summary: null, fieldStatus: { summary: { state: 'undetermined', reason: '还未决定' } } },
      { summary: { set: 'unsafe' } }, { importance: 11 }, { importance: 1.5 },
      { importance: '7' }, { importance: null }, { importance: -1 }, { importance: 2147483648 },
      { fieldStatus: { unknown: { state: 'undetermined', reason: '待定' } } },
      ...(entry.target === 'story_world_rule' ? [] : [{ aliases: [1] }]),
    ]) {
      const draft = await service.createDraft('project-1', { targetType: entry.target, draftType: 'story_entities', payload: worldPayload(entry.target) });
      await service.updateDraft('project-1', draft.id, { payload: { ...worldPayload(entry.target), ...patch }, review: { selected: true, endpointMap: {} } });
      await assert.rejects(service.applyDraft('project-1', draft.id), (error) => error instanceof BadRequestException);
      assert.equal((await service.getDraft('project-1', draft.id)).status, 'pending');
    }
    const empty = await service.createDraft('project-1', { targetType: entry.target, draftType: 'story_entities', payload: {} });
    await assert.rejects(service.applyDraft('project-1', empty.id), (error) => error instanceof BadRequestException);
    const missingRequired = worldPayload(entry.target);
    delete missingRequired.summary;
    const missing = await service.createDraft('project-1', { targetType: entry.target, draftType: 'story_entities', payload: missingRequired });
    await service.updateDraft('project-1', missing.id, { review: { selected: true, endpointMap: {} } });
    await assert.rejects(service.applyDraft('project-1', missing.id), (error) => error instanceof BadRequestException);
    assert.equal(data[entry.table].filter((row) => row.sourceType === 'generated_draft').length, 0);
  });

  test(`${entry.target}: completion rejects an invalid scope and destructive confirmed clearing`, async () => {
    const { data, prisma } = createPrismaStub();
    const service = new AiDraftsService(prisma as any);
    const optional = entry.target === 'story_faction' ? 'ideology' : entry.target === 'story_species' ? 'rarity' : 'cost';
    const entity = await prisma[entry.delegate].create({ data: { ...worldPayload(entry.target), projectId: 'project-1', [optional]: '已确认内容', canonStatus: 'confirmed' } });
    for (const [payload, metadata] of [
      [{ [optional]: null, fieldStatus: { [optional]: { state: 'undetermined', reason: '待定' } } }, {}],
      [{ [optional]: '' }, {}],
      [{ summary: null }, {}],
      [{ summary: { set: 'unsafe' } }, {}],
      [{ summary: '修改' }, { mode: 'complete', fieldKeys: [optional] }],
      [{ summary: '修改' }, { mode: 'complete', fieldKeys: ['unknown'] }],
      [{ summary: '修改' }, { mode: 'complete', fieldKeys: 'summary' }],
      [{ evidence: '引用' }, {}],
    ] as Array<[AnyRecord, AnyRecord]>) {
      const draft = await service.createDraft('project-1', { targetType: entry.target, targetId: entity.id, draftType: 'story_entities', payload }, metadata);
      await assert.rejects(service.applyDraft('project-1', draft.id), (error) => error instanceof BadRequestException);
      assert.equal(data[entry.table][0][optional], '已确认内容');
      assert.equal((await service.getDraft('project-1', draft.id)).status, 'pending');
    }
    if (entry.target !== 'story_world_rule') {
      const draft = await service.createDraft('project-1', { targetType: entry.target, targetId: entity.id, draftType: 'story_entities', payload: { aliases: [] } });
      await assert.rejects(service.applyDraft('project-1', draft.id), /清空/);
      assert.deepEqual(data[entry.table][0].aliases, [' 别称 ', '别称']);
    }
  });

  test(`${entry.target}: baseline is read after a writer holding the entity lock finishes`, async () => {
    const { data, prisma } = createPrismaStub();
    const service = new AiDraftsService(prisma as any);
    const entity = await prisma[entry.delegate].create({ data: { ...worldPayload(entry.target), projectId: 'project-1', canonStatus: 'confirmed' } });
    const draft = await service.createDraft('project-1', { targetType: entry.target, targetId: entity.id, draftType: 'story_entities', payload: { summary: '旧基线补全' } },
      { baselineUpdatedAt: entity.updatedAt.toISOString() });
    // Simulate a writer completing before SELECT FOR UPDATE returns. This
    // verifies read ordering; actual PostgreSQL concurrency is not simulated.
    prisma.$queryRaw = async (query: AnyRecord) => {
      if ((query.text ?? '').includes(`"${entry.sqlTable}"`)) {
        entity.updatedAt = new Date('2026-11-28T00:00:00.000Z');
      }
      return [];
    };
    await assert.rejects(service.applyDraft('project-1', draft.id), (error) => error instanceof ConflictException);
    assert.equal(data[entry.table][0].summary, ' summary设定 ');
    assert.equal((await service.getDraft('project-1', draft.id)).status, 'pending');
  });

  test(`${entry.target}: optional uncertainty stays in the draft while draft-target completion keeps canon`, async () => {
    const { data, prisma } = createPrismaStub();
    const service = new AiDraftsService(prisma as any);
    const optional = entry.target === 'story_faction' ? 'ideology' : entry.target === 'story_species' ? 'rarity' : 'cost';
    const fieldStatus = { [optional]: { state: 'undetermined', reason: '等待作者决定' } };
    const draft = await service.createDraft('project-1', { targetType: entry.target, draftType: 'story_entities',
      payload: { ...worldPayload(entry.target), [optional]: null, fieldStatus } });
    const applied = await service.applyDraft('project-1', draft.id);
    assert.equal(data[entry.table][0][optional], null);
    assert.equal('fieldStatus' in data[entry.table][0], false);
    assert.deepEqual((applied.payload as AnyRecord).fieldStatus, fieldStatus);
    const completion = await service.createDraft('project-1', { targetType: entry.target, targetId: applied.appliedTargetId!, draftType: 'story_entities',
      payload: { [optional]: '用户补全' } });
    await service.applyDraft('project-1', completion.id);
    assert.equal(data[entry.table][0][optional], '用户补全');
    assert.equal(data[entry.table][0].canonStatus, 'draft');
    assert.equal(data[entry.table][0].sourceId, draft.id);
    assert.equal(data[entry.table][0].importance, 7);
  });
}

test('review keeps the original story targets and rejects unrelated or malformed review data', async () => {
  const { prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  for (const targetType of ['story_cast', 'story_character', 'story_location', 'story_relationship', 'project_profile', 'story_unknown']) {
    const draft = await service.createDraft('project-1', { targetType, draftType: 'story_entities', payload: {} });
    const review = service.updateDraft('project-1', draft.id, { review: { selected: false, endpointMap: {} } });
    if (targetType === 'project_profile' || targetType === 'story_unknown') await assert.rejects(review, /review/);
    else await review;
    if (targetType === 'story_cast') await assert.rejects(service.applyDraft('project-1', draft.id), /not supported/);
  }
  const draft = await service.createDraft('project-1', { targetType: 'story_faction', draftType: 'story_entities', payload: worldPayload('story_faction') });
  for (const review of [{ selected: 'yes', endpointMap: {} }, { selected: true, endpointMap: { a: 3 } }]) {
    await assert.rejects(service.updateDraft('project-1', draft.id, { review } as any), (error) => error instanceof BadRequestException);
  }
  await assert.rejects(service.applyDraft('project-2', draft.id), (error) => error instanceof NotFoundException);
});

test('story completion preserves existing fields and rejects a changed baseline', async () => {
  const { data, prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const entity = await prisma.character.create({ data: { projectId: 'project-1', name: '砾', motivation: '寻找星火', canonStatus: 'confirmed' } });
  const draft = await service.createDraft('project-1', {
    targetType: 'story_character', targetId: entity.id, draftType: 'story_entities',
    payload: { kind: '人类', fieldStatus: {} },
  }, { schemaVersion: 2, mode: 'complete', fieldKeys: ['kind'], baselineUpdatedAt: entity.updatedAt.toISOString() });
  await service.applyDraft('project-1', draft.id);
  assert.equal(data.characters.length, 1);
  assert.equal(entity.kind, '人类');
  assert.equal(entity.motivation, '寻找星火');
  const stale = await service.createDraft('project-1', {
    targetType: 'story_character', targetId: entity.id, draftType: 'story_entities',
    payload: { appearance: '灰发', fieldStatus: {} },
  }, { schemaVersion: 2, mode: 'complete', fieldKeys: ['appearance'], baselineUpdatedAt: '2020-01-01T00:00:00.000Z' });
  await assert.rejects(() => service.applyDraft('project-1', stale.id), /资料已修改/);
});

test('legacy relationship classification preserves endpoints, description and original label', async () => {
  const { data, prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  await prisma.character.create({ data: { id: 'c1', projectId: 'project-1', name: '砾', canonStatus: 'confirmed' } });
  await prisma.character.create({ data: { id: 'c2', projectId: 'project-1', name: '小七', canonStatus: 'confirmed' } });
  const relationship = await prisma.relationship.create({ data: {
    projectId: 'project-1', sourceType: 'character', sourceId: 'c1', targetType: 'character', targetId: 'c2',
    relationType: '生意伙伴', description: '长期交易', canonStatus: 'confirmed', isCurrent: true,
  } });
  const draft = await service.createDraft('project-1', {
    targetType: 'story_relationship', targetId: relationship.id, draftType: 'story_entities',
    payload: { relationType: 'trade', label: '生意伙伴', description: '长期交易', sourceKey: 'c1', targetKey: 'c2' },
  }, { schemaVersion: 2, mode: 'classify', baselineUpdatedAt: relationship.updatedAt.toISOString(), originalRelationType: '生意伙伴' });
  await service.applyDraft('project-1', draft.id);
  assert.equal(data.relationships.length, 1);
  assert.equal(relationship.relationType, 'trade');
  assert.equal(relationship.label, '生意伙伴');
  assert.equal(relationship.description, '长期交易');
  assert.equal(relationship.targetId, 'c2');
});

test('completion rejects review changes outside the missing-field scope and preserves pending status', async () => {
  const { prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const entity = await prisma.character.create({ data: { projectId: 'project-1', name: '砾', motivation: '寻找星火', canonStatus: 'confirmed' } });
  const draft = await service.createDraft('project-1', {
    targetType: 'story_character', targetId: entity.id, draftType: 'story_entities',
    payload: { kind: '人类', motivation: '越权改写', fieldStatus: {} },
  }, { schemaVersion: 2, mode: 'complete', fieldKeys: ['kind'], baselineUpdatedAt: entity.updatedAt.toISOString() });
  await assert.rejects(() => service.applyDraft('project-1', draft.id), /范围之外/);
  assert.equal(entity.motivation, '寻找星火');
  assert.equal((await service.getDraft('project-1', draft.id)).status, 'pending');
});

test('story aliases cannot create a second record for an existing identity', async () => {
  const { data, prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  await prisma.character.create({ data: { projectId: 'project-1', name: '小七', aliases: ['昴宿七号'], canonStatus: 'confirmed' } });
  const draft = await service.createDraft('project-1', {
    targetType: 'story_character', draftType: 'story_entities', payload: { name: '昴宿七号' },
  });
  await assert.rejects(() => service.applyDraft('project-1', draft.id), /同名或别名/);
  assert.equal(data.characters.length, 1);
});

test('reviewed relationships require their label and description before adoption', async () => {
  const { data, prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  await prisma.character.create({ data: { id: 'c1', projectId: 'project-1', name: '砾', canonStatus: 'confirmed' } });
  await prisma.character.create({ data: { id: 'c2', projectId: 'project-1', name: '小七', canonStatus: 'confirmed' } });
  const draft = await service.createDraft('project-1', {
    targetType: 'story_relationship', draftType: 'story_entities',
    payload: { sourceKey: 'c1', targetKey: 'c2', relationType: 'ally', label: '', description: '' },
  }, { schemaVersion: 2 });
  await assert.rejects(() => service.applyDraft('project-1', draft.id, { endpointMap: { c1: 'c1', c2: 'c2' } }), /label|description/);
  assert.equal(data.relationships.length, 0);
});

test('new dossier aliases normalize whitespace before checking its declared story identity', async () => {
  const { prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const payload = {
    ...Object.fromEntries(storyCharacterFields.map((field) => [field.key, field.list ? [' 小七 '] : field.numeric ? 8 : '设定'])),
    name: ' 昴宿七号 ', roleType: 'supporting', castKey: 'r1', key: 'c1', fieldStatus: {},
  };
  const draft = await service.createDraft('project-1', { targetType: 'story_character', draftType: 'story_entities', payload },
    { schemaVersion: 2, requiredIdentity: { name: '昴宿七号', aliases: ['小七'], roleType: 'supporting', castKey: 'r1' } });
  const adopted = await service.applyDraft('project-1', draft.id);
  assert.ok(adopted.appliedTargetId);
});

test('classification rejects a relationship whose character endpoint was removed', async () => {
  const { prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const relationship = await prisma.relationship.create({ data: {
    projectId: 'project-1', sourceType: 'character', sourceId: 'removed', targetType: 'character', targetId: 'c2',
    relationType: '同行者', canonStatus: 'confirmed', isCurrent: true,
  } });
  const draft = await service.createDraft('project-1', {
    targetType: 'story_relationship', targetId: relationship.id, draftType: 'story_entities',
    payload: { sourceKey: 'removed', targetKey: 'c2', relationType: 'ally', label: '同行者' },
  }, { schemaVersion: 2, mode: 'classify', baselineUpdatedAt: relationship.updatedAt.toISOString() });
  await assert.rejects(() => service.applyDraft('project-1', draft.id), /端点|characters/);
});

test('a completion that introduces a missing name cannot collide with another dossier', async () => {
  const { prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  await prisma.character.create({ data: { projectId: 'project-1', name: '砾', canonStatus: 'confirmed' } });
  const entity = await prisma.character.create({ data: { projectId: 'project-1', name: '', canonStatus: 'confirmed' } });
  const draft = await service.createDraft('project-1', {
    targetType: 'story_character', targetId: entity.id, draftType: 'story_entities',
    payload: { name: '砾', fieldStatus: {} },
  }, { schemaVersion: 2, mode: 'complete', fieldKeys: ['name'], baselineUpdatedAt: entity.updatedAt.toISOString() });
  await assert.rejects(() => service.applyDraft('project-1', draft.id), /同名或别名/);
  assert.equal(entity.name, '');
});

async function testApplyStoryEntitiesCreatesConfirmedRecordsAndResolvesRelationshipEndpoints() {
  const { data, prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const characterDraft = await service.createDraft('project-1', { targetType: 'story_character', draftType: 'story_entities', payload: { key: 'c1', name: '林砚', role: '主角', motivation: '查清父亲失踪', importance: 9, canonStatus: 'draft', projectId: 'project-2' } });
  const locationDraft = await service.createDraft('project-1', { targetType: 'story_location', draftType: 'story_entities', payload: { name: '旧灯塔', narrativeRole: '开篇冲突发生地', aliases: ['灯塔'], importance: 6 } });
  const relationshipDraft = await service.createDraft('project-1', { targetType: 'story_relationship', draftType: 'story_entities', payload: { sourceKey: 'c1', targetKey: 'c2', relationType: '对手', description: '表面合作' } });

  await service.applyDraft('project-1', characterDraft.id);
  await service.applyDraft('project-1', locationDraft.id);
  await assert.rejects(() => service.applyDraft('project-1', relationshipDraft.id), /not mapped/);
  await assert.rejects(() => service.applyDraft('project-1', relationshipDraft.id, { endpointMap: { c1: data.characters[0].id, c2: 'missing' } }), /confirmed characters/);
  const otherCharacter = await prisma.character.create({ data: { projectId: 'project-1', name: '周渡', canonStatus: 'confirmed' } });
  await service.applyDraft('project-1', relationshipDraft.id, { endpointMap: { c1: data.characters[0].id, c2: otherCharacter.id } });

  assert.equal(data.characters.length, 2);
  assert.equal(data.characters[0].name, '林砚');
  assert.equal(data.characters[0].canonStatus, 'confirmed');
  assert.equal(data.characters[0].sourceType, 'generated_draft');
  assert.equal(data.characters[0].sourceId, characterDraft.id);
  assert.equal(data.characters[0].projectId, 'project-1');
  assert.equal(data.characters[0].canonStatus, 'confirmed');
  assert.equal(data.locations.length, 1);
  assert.equal(data.locations[0].name, '旧灯塔');
  assert.deepEqual(data.locations[0].aliases, ['灯塔']);
  assert.equal(data.relationships.length, 1);
  assert.equal(data.relationships[0].sourceId, data.characters[0].id);
  assert.equal(data.relationships[0].targetId, otherCharacter.id);
  assert.equal(data.relationships[0].canonStatus, 'confirmed');
  const mappedDraft = await service.createDraft('project-1', { targetType: 'story_character', draftType: 'story_entities', payload: { name: '新候选内容' } });
  const mapped = await service.applyDraft('project-1', mappedDraft.id, { existingCharacterId: otherCharacter.id });
  assert.equal(mapped.appliedTargetId, otherCharacter.id);
  assert.equal(data.characters.length, 2);
  assert.equal(otherCharacter.name, '周渡');
  const foreign = await prisma.character.create({ data: { projectId: 'project-2', name: '另一部小说角色', canonStatus: 'confirmed' } });
  const invalidRelation = await service.createDraft('project-1', { targetType: 'story_relationship', draftType: 'story_entities', payload: { sourceKey: 'c1', targetKey: 'c2', relationType: '关联' } });
  await assert.rejects(() => service.applyDraft('project-1', invalidRelation.id, { endpointMap: { c1: data.characters[0].id, c2: foreign.id } }), /confirmed characters/);
  assert.equal(invalidRelation.status, 'pending');
}

async function testCreateAndPatchOnlyPendingDraft() {
  const { prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const draft = await service.createDraft('project-1', { targetType: 'chapter_version', targetId: 'chapter-1', draftType: 'continue', payload: { content: '正文' }, textPreview: '预览' });

  assert.equal(draft.status, 'pending');
  assert.equal(draft.projectId, 'project-1');

  const patched = await service.updateDraft('project-1', draft.id, { textPreview: '新预览', feedback: '更燃一点', status: 'applied' } as any);
  assert.equal(patched.textPreview, '新预览');
  assert.equal(patched.feedback, '更燃一点');
  assert.equal(patched.status, 'pending');

  await service.discardDraft('project-1', draft.id);
  await assert.rejects(() => service.updateDraft('project-1', draft.id, { textPreview: '不能改' }), (error) => error instanceof BadRequestException);
}

async function testProjectBoundary() {
  const { prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const draft = await service.createDraft('project-1', { targetType: 'chapter_version', targetId: 'chapter-1', draftType: 'continue', payload: { content: '正文' } });

  await assert.rejects(() => service.getDraft('project-2', draft.id), (error) => error instanceof NotFoundException);
}

async function testApplyChapterVersionActivatesOnlyOnRequest() {
  const { data, prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const draft = await service.createDraft('project-1', { targetType: 'chapter_version', targetId: 'chapter-1', draftType: 'continue', payload: { content: '章节正文' } });

  const applied = await service.applyDraft('project-1', draft.id, { activate: true });

  assert.equal(applied.status, 'applied');
  assert.equal(applied.appliedTargetType, 'chapter_version');
  assert.equal(data.chapterVersions.length, 1);
  assert.equal(data.chapterVersions[0].content, '章节正文');
  assert.equal(data.chapters[0].currentVersionId, data.chapterVersions[0].id);
}

async function testApplyScenePlanAndVersionUseSceneBoundary() {
  const { data, prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const planDraft = await service.createDraft('project-1', { targetType: 'scene_plan', targetId: 'scene-1', draftType: 'create', payload: { title: '计划', outline: '推进冲突' } });
  const versionDraft = await service.createDraft('project-1', { targetType: 'scene_version', targetId: 'scene-1', draftType: 'write', payload: { content: '场景正文' } });

  await service.applyDraft('project-1', planDraft.id, { activate: true });
  await service.applyDraft('project-1', versionDraft.id, { activate: true });

  assert.equal(data.scenePlans.length, 1);
  assert.equal(data.sceneVersions.length, 1);
  assert.equal(data.scenes[0].currentPlanId, data.scenePlans[0].id);
  assert.equal(data.scenes[0].currentVersionId, data.sceneVersions[0].id);
}


async function testApplyProjectProfileUpdatesOnlyAllowedProjectFields() {
  const { data, prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const draft = await service.createDraft('project-1', {
    targetType: 'project_profile',
    targetId: 'project-1',
    draftType: 'update',
    payload: {
      title: '新标题',
      logline: '一句话梗概',
      estimatedChapters: 24,
      status: 'archived',
      deletedAt: '2026-01-01T00:00:00.000Z',
      metadata: { unsafe: true },
      projectId: 'project-2',
    },
  });

  const applied = await service.applyDraft('project-1', draft.id);

  assert.equal(applied.status, 'applied');
  assert.equal(applied.appliedTargetType, 'project_profile');
  assert.equal(applied.appliedTargetId, 'project-1');
  assert.equal(data.projects[0].title, '新标题');
  assert.equal(data.projects[0].logline, '一句话梗概');
  assert.equal(data.projects[0].estimatedChapters, 24);
  assert.equal(data.projects[0].status, 'planning');
  assert.equal(data.projects[0].deletedAt, null);
  assert.equal(data.projects[0].metadata, undefined);
}

async function testApplyProjectProfileMapsCompressedStoryToMainPlotWhenNeeded() {
  const { data, prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const draft = await service.createDraft('project-1', {
    targetType: 'project_profile',
    targetId: 'project-1',
    draftType: 'update',
    payload: {
      compressedStory: '开端、冲突升级、中期转折、高潮、结局完整闭环。',
      title: '新标题',
    },
  });

  await service.applyDraft('project-1', draft.id);

  assert.equal(data.projects[0].title, '新标题');
  assert.equal(data.projects[0].mainPlot, '开端、冲突升级、中期转折、高潮、结局完整闭环。');
  assert.equal((data.projects[0] as any).compressedStory, undefined);
}

async function testApplyProjectProfileKeepsExplicitMainPlotOverCompressedStory() {
  const { data, prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const draft = await service.createDraft('project-1', {
    targetType: 'project_profile',
    targetId: 'project-1',
    draftType: 'update',
    payload: {
      compressedStory: '完整故事雏形。',
      mainPlot: '用户明确编辑后的主线剧情。',
      title: '新标题',
    },
  });

  await service.applyDraft('project-1', draft.id);

  assert.equal(data.projects[0].mainPlot, '用户明确编辑后的主线剧情。');
}

async function testApplyProjectProfileRequiresWritableAllowedFields() {
  const { prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const draft = await service.createDraft('project-1', { targetType: 'project_profile', targetId: 'project-1', draftType: 'update', payload: { status: 'archived', metadata: { unsafe: true } } });

  await assert.rejects(() => service.applyDraft('project-1', draft.id), (error) => error instanceof BadRequestException && /allowed project profile field/.test(error.message));
}

async function testRegenerateSupersedesAndCreatesMockPendingDraft() {
  const { prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const draft = await service.createDraft('project-1', { targetType: 'chapter_version', targetId: 'chapter-1', draftType: 'continue', payload: { content: '第一版' } });

  const next = await service.regenerateDraft('project-1', draft.id, { feedback: '加强悬念' });
  const old = await service.getDraft('project-1', draft.id);

  assert.equal(old.status, 'superseded');
  assert.equal(next.status, 'pending');
  assert.equal(next.previousDraftId, draft.id);
  assert.match(next.textPreview ?? '', /基于反馈创建新草稿/);
}

async function run() {
  await testCreateAndPatchOnlyPendingDraft();
  await testProjectBoundary();
  await testApplyChapterVersionActivatesOnlyOnRequest();
  await testApplyScenePlanAndVersionUseSceneBoundary();
  await testApplyProjectProfileUpdatesOnlyAllowedProjectFields();
  await testApplyProjectProfileMapsCompressedStoryToMainPlotWhenNeeded();
  await testApplyProjectProfileKeepsExplicitMainPlotOverCompressedStory();
  await testApplyProjectProfileRequiresWritableAllowedFields();
  await testRegenerateSupersedesAndCreatesMockPendingDraft();
  await testApplyStoryEntitiesCreatesConfirmedRecordsAndResolvesRelationshipEndpoints();
  console.log('ai drafts service behavior tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});

test('profile revision cannot introduce unselected fields or apply explanation metadata', async () => {
  const { prisma } = createPrismaStub();
  const service = new AiDraftsService(prisma as any);
  const draft = await service.createDraft('project-1', {
    targetType: 'project_profile', targetId: 'project-1', draftType: 'update', payload: { summary: '建议简介' },
  }, { intent: 'revise', fieldKeys: ['summary'], note: '仅改简介', question: '' });
  await assert.rejects(service.regenerateDraft('project-1', draft.id, { feedback: '扩大修改范围' }));
  await assert.rejects(service.updateDraft('project-1', draft.id, { payload: { title: '未经选择的标题' } }));
  await assert.rejects(service.updateDraft('project-1', draft.id, { payload: { summary: null } }));
  const updated = await service.updateDraft('project-1', draft.id, { payload: { summary: '编辑后的简介' } });
  await service.applyDraft('project-1', updated.id);
  assert.equal((await prisma.project.findFirst({ where: { id: 'project-1' } })).title, '旧标题');
  assert.equal((await prisma.project.findFirst({ where: { id: 'project-1' } })).summary, '编辑后的简介');
});
