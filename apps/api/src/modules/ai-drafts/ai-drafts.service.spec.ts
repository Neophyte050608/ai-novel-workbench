import { strict as assert } from 'node:assert';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AiDraftsService } from './ai-drafts.service';
import { test } from 'node:test';
import { storyCharacterFields } from '@ai-novel/shared-types';

type AnyRecord = Record<string, any>;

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
      const row = { id: `${prefix}-${idCounter++}`, createdAt: now, updatedAt: now, deletedAt: null, ...data };
      rows.push(row);
      return row;
    },
    update: async ({ where, data }: AnyRecord) => {
      const row = rows.find((item) => matches(item, where));
      if (!row) throw new Error(`${prefix} not found`);
      Object.assign(row, data, { updatedAt: now });
      return row;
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
    $queryRaw: async () => [],
    $transaction: async (callbackOrOps: any) => typeof callbackOrOps === 'function' ? callbackOrOps(prisma) : Promise.all(callbackOrOps),
  };

  return { data: { projects, chapters, scenes, generatedDrafts, chapterVersions, scenePlans, sceneVersions, chapterSummaries, characters, locations, relationships }, prisma };
}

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
