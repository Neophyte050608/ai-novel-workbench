import { strict as assert } from 'node:assert';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ContextBuilderService } from './context-builder.service';
import { test } from 'node:test';
import { SceneWritingGenerationService } from '../generation/scene-writing-generation.service';
import { ScenesService } from '../scenes/scenes.service';
import { CharactersService } from '../characters/characters.service';
import { LocationsService } from '../locations/locations.service';
import { RelationshipsService } from '../relationships/relationships.service';
import { PrismaClient } from '@prisma/client';

type AnyRecord = Record<string, any>;

function createPrismaStub() {
  const now = new Date('2026-11-27T00:00:00.000Z');
  const projects: AnyRecord[] = [{
    id: 'project-1',
    title: '星海遗民',
    logline: '少女在废墟星海中寻找失落王座',
    premise: '王座会选择愿意牺牲的人',
    coreIdea: '权力与记忆互为代价',
    mainPlot: '主角追索星门真相',
    summary: '银河帝国崩塌后的冒险故事',
    worldview: '群星之间存在记忆潮汐',
    writingStyle: '冷峻诗性',
    tone: '史诗、悬疑',
    pov: '第三人称有限视角',
    targetLength: '30万字',
    wordsPerChapter: 5000,
    deletedAt: null,
  }, { id: 'project-2', title: '旁支项目', deletedAt: null }];
  const volumes: AnyRecord[] = [{ id: 'volume-1', projectId: 'project-1', title: '第一卷', summary: '启程', goal: '找到星门', orderIndex: 0, deletedAt: null }];
  const chapters: AnyRecord[] = [
    { id: 'chapter-0', projectId: 'project-1', volumeId: 'volume-1', title: '序章', goal: '展示灾难', orderIndex: 0, deletedAt: null },
    { id: 'chapter-1', projectId: 'project-1', volumeId: 'volume-1', title: '星门之前', goal: '进入遗迹', orderIndex: 1, deletedAt: null },
    { id: 'chapter-other', projectId: 'project-2', volumeId: null, title: '边界', orderIndex: 0, deletedAt: null },
  ];
  const chapterPlans: AnyRecord[] = [
    { id: 'chapter-plan-draft', projectId: 'project-1', chapterId: 'chapter-1', title: '草稿计划', outline: '不应优先', canonStatus: 'draft', createdAt: new Date('2026-11-26T00:00:00Z'), deletedAt: null },
    { id: 'chapter-plan-confirmed', projectId: 'project-1', chapterId: 'chapter-1', title: '确认计划', goal: '揭开第一道门', outline: '潜入、受阻、付出代价', pov: '林眠', canonStatus: 'confirmed', createdAt: new Date('2026-11-25T00:00:00Z'), deletedAt: null },
  ];
  const chapterSummaries: AnyRecord[] = [
    { id: 'chapter-summary-prev', projectId: 'project-1', chapterId: 'chapter-0', summary: '母星陷落，主角带走星图。', canonStatus: 'confirmed', createdAt: new Date('2026-11-24T00:00:00Z'), deletedAt: null },
    { id: 'chapter-summary-draft', projectId: 'project-1', chapterId: 'chapter-0', summary: '未确认摘要不应出现', canonStatus: 'draft', createdAt: new Date('2026-11-26T00:00:00Z'), deletedAt: null },
    { id: 'chapter-summary-current', projectId: 'project-1', chapterId: 'chapter-1', summary: '当前章已有确认摘要。', canonStatus: 'confirmed', createdAt: new Date('2026-11-27T00:00:00Z'), deletedAt: null },
  ];
  const scenes: AnyRecord[] = [
    { id: 'scene-1', projectId: 'project-1', chapterId: 'chapter-1', title: '抵达遗迹', goal: '找到入口', orderIndex: 0, povCharacterId: 'character-1', primaryLocationId: 'location-1', currentPlanId: 'scene-plan-1', canonStatus: 'confirmed', deletedAt: null },
    { id: 'scene-2', projectId: 'project-1', chapterId: 'chapter-1', title: '门前交易', goal: '交换秘密', orderIndex: 1, povCharacterId: 'character-1', primaryLocationId: 'location-1', currentPlanId: 'scene-plan-2', canonStatus: 'confirmed', deletedAt: null },
    { id: 'scene-archived', projectId: 'project-1', chapterId: 'chapter-1', title: '废弃场景', orderIndex: 2, canonStatus: 'archived', deletedAt: new Date('2026-11-27T01:00:00Z') },
  ];
  const scenePlans: AnyRecord[] = [
    { id: 'scene-plan-1', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-1', title: '进入遗迹', outline: '主角找到入口', canonStatus: 'confirmed', createdAt: new Date('2026-11-25T00:00:00Z'), deletedAt: null },
    { id: 'scene-plan-2', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-2', title: '秘密交易', outline: '主角用记忆换钥匙', canonStatus: 'confirmed', createdAt: new Date('2026-11-26T00:00:00Z'), deletedAt: null },
  ];
  const sceneSummaries: AnyRecord[] = [
    { id: 'scene-summary-1', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-1', summary: '主角抵达遗迹入口。', canonStatus: 'confirmed', createdAt: new Date('2026-11-26T00:00:00Z'), deletedAt: null },
    { id: 'scene-summary-draft', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-2', summary: '未确认场景摘要不应出现', canonStatus: 'draft', createdAt: new Date('2026-11-27T00:00:00Z'), deletedAt: null },
  ];
  const sceneHandoffs: AnyRecord[] = [{ id: 'scene-handoff-1', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-1', nextSceneId: 'scene-2', readerKnows: ['遗迹需要记忆开门'], nextSceneMust: ['解释代价'], canonStatus: 'confirmed', createdAt: new Date('2026-11-26T01:00:00Z'), deletedAt: null }];
  const characters: AnyRecord[] = [
    { id: 'character-1', projectId: 'project-1', name: '林眠', role: 'protagonist', summary: '失忆的领航员', importance: 10, canonStatus: 'confirmed', deletedAt: null },
    { id: 'character-draft', projectId: 'project-1', name: '草稿角色', summary: '不应出现', importance: 99, canonStatus: 'draft', deletedAt: null },
  ];
  const locations: AnyRecord[] = [{ id: 'location-1', projectId: 'project-1', name: '无光遗迹', summary: '吞噬记忆的星门遗迹', importance: 9, canonStatus: 'confirmed', deletedAt: null }];
  const factions: AnyRecord[] = [{ id: 'faction-1', projectId: 'project-1', name: '旧帝国残党', summary: '追索王座的势力', importance: 8, canonStatus: 'confirmed', deletedAt: null }];
  const species: AnyRecord[] = [{ id: 'species-1', projectId: 'project-1', name: '潮汐民', summary: '能读取记忆潮汐', importance: 7, canonStatus: 'confirmed', deletedAt: null }];
  const worldRules: AnyRecord[] = [{ id: 'world-rule-1', projectId: 'project-1', title: '记忆守恒', summary: '开启星门必须失去一段记忆', importance: 10, canonStatus: 'confirmed', deletedAt: null }];
  const worldItems: AnyRecord[] = [{ id: 'world-item-1', projectId: 'project-1', name: '星图', summary: '指向王座的残片', importance: 6, canonStatus: 'confirmed', deletedAt: null }];
  const storyItems: AnyRecord[] = [{ id: 'story-item-1', projectId: 'project-1', name: '骨钥', summary: '开门道具', importance: 5, canonStatus: 'confirmed', deletedAt: null }];
  const abilities: AnyRecord[] = [{ id: 'ability-1', projectId: 'project-1', name: '潮汐视', summary: '看见过去', importance: 4, canonStatus: 'confirmed', deletedAt: null }];
  const genres: AnyRecord[] = [{ id: 'genre-1', name: '科幻', slug: 'sci-fi', isEnabled: true, deletedAt: null }];
  const tags: AnyRecord[] = [{ id: 'tag-1', name: '废土', slug: 'wasteland', isEnabled: true, deletedAt: null }];
  const projectGenres: AnyRecord[] = [{ projectId: 'project-1', genreId: 'genre-1', isPrimary: true, genre: genres[0], createdAt: now }];
  const projectTags: AnyRecord[] = [{ projectId: 'project-1', tagId: 'tag-1', tag: tags[0], createdAt: now }];
  const generatedDrafts: AnyRecord[] = [
    { id: 'draft-profile', projectId: 'project-1', targetType: 'project_profile', targetId: 'project-1', draftType: 'update', payload: { logline: '旧建议' }, textPreview: '旧建议', status: 'pending', deletedAt: null },
    { id: 'draft-1', projectId: 'project-1', targetType: 'chapter_version', targetId: 'chapter-1', draftType: 'write', payload: { content: '候选正文' }, textPreview: '候选正文', status: 'pending', deletedAt: null },
    { id: 'draft-applied', projectId: 'project-1', targetType: 'chapter_version', targetId: 'chapter-1', draftType: 'write', payload: { content: '已应用不应出现' }, textPreview: '已应用', status: 'applied', deletedAt: null },
  ];
  const contextSnapshots: AnyRecord[] = [];
  const sceneVersions: AnyRecord[] = [];
  const chapterVersions: AnyRecord[] = [];
  const calls: Record<string, number> = {};
  let idCounter = 1;

  const matches = (row: AnyRecord, where: AnyRecord = {}): boolean => Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true;
    if (key === 'OR') return value.some((condition: AnyRecord) => matches(row, condition));
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if ('in' in value) return value.in.includes(row[key]);
      if ('not' in value) return row[key] !== value.not;
      if ('lt' in value) return row[key] < value.lt;
      if ('lte' in value) return row[key] <= value.lte;
      if ('gt' in value) return row[key] > value.gt;
      if ('gte' in value) return row[key] >= value.gte;
    }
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
    findFirst: async ({ where, orderBy }: AnyRecord = {}) => {
      calls[`${prefix}.findFirst`] = (calls[`${prefix}.findFirst`] ?? 0) + 1;
      return orderRows(rows.filter((row) => matches(row, where)), orderBy)[0] ?? null;
    },
    findMany: async ({ where, orderBy, take }: AnyRecord = {}) => {
      calls[`${prefix}.findMany`] = (calls[`${prefix}.findMany`] ?? 0) + 1;
      const result = orderRows(rows.filter((row) => matches(row, where)), orderBy);
      return typeof take === 'number' ? result.slice(0, take) : result;
    },
    create: async ({ data }: AnyRecord) => {
      const row = { id: `${prefix}-${idCounter++}`, createdAt: now, updatedAt: now, ...data };
      rows.push(row);
      return row;
    },
  });

  const prisma = {
    project: makeModel(projects, 'project'),
    volume: makeModel(volumes, 'volume'),
    chapter: makeModel(chapters, 'chapter'),
    chapterPlan: makeModel(chapterPlans, 'chapter-plan'),
    chapterSummary: makeModel(chapterSummaries, 'chapter-summary'),
    scene: makeModel(scenes, 'scene'),
    scenePlan: makeModel(scenePlans, 'scene-plan'),
    sceneVersion: makeModel(sceneVersions, 'scene-version'),
    chapterVersion: makeModel(chapterVersions, 'chapter-version'),
    sceneSummary: makeModel(sceneSummaries, 'scene-summary'),
    sceneHandoff: makeModel(sceneHandoffs, 'scene-handoff'),
    character: makeModel(characters, 'character'),
    location: makeModel(locations, 'location'),
    faction: makeModel(factions, 'faction'),
    species: makeModel(species, 'species'),
    worldRule: makeModel(worldRules, 'world-rule'),
    worldItem: makeModel(worldItems, 'world-item'),
    storyItem: makeModel(storyItems, 'story-item'),
    ability: makeModel(abilities, 'ability'),
    genre: makeModel(genres, 'genre'),
    tag: makeModel(tags, 'tag'),
    projectGenre: makeModel(projectGenres, 'project-genre'),
    projectTag: makeModel(projectTags, 'project-tag'),
    generatedDraft: makeModel(generatedDrafts, 'draft'),
    contextSnapshot: makeModel(contextSnapshots, 'snapshot'),
    relationship: makeModel([], 'relationship'),
  };

  return { data: { contextSnapshots, scenes, scenePlans, sceneVersions, sceneSummaries, sceneHandoffs, projects, chapters, generatedDrafts }, prisma, calls };
}

test('ten scenes use only batch assembly and preserve ordered source references', async () => {
  for (const purpose of ['generate_chapter', 'summarize_chapter', 'generate_chapter_scenes'] as const) {
    const { data, prisma, calls } = createPrismaStub();
    data.scenes.splice(0);
    data.scenePlans.splice(0);
    data.sceneSummaries.splice(0);
    data.sceneHandoffs.splice(0);
    for (let index = 0; index < 10; index++) {
      const scope = { projectId: 'project-1', chapterId: 'chapter-1', sceneId: `s${index}`, deletedAt: null };
      data.scenes.push({ ...scope, id: `s${index}`, orderIndex: index, title: `场景${index}`, currentPlanId: `p${index}`, currentVersionId: `v${index}`, canonStatus: 'confirmed' });
      data.scenePlans.push({ ...scope, id: `p${index}`, title: `计划${index}`, canonStatus: 'draft', createdAt: new Date(1) });
      data.sceneVersions.push({ ...scope, id: `v${index}`, content: `正文${index}` });
      data.sceneSummaries.push({ ...scope, id: `sum${index}`, canonStatus: 'confirmed', createdAt: new Date(2) }, { ...scope, id: `old${index}`, canonStatus: 'confirmed', createdAt: new Date(1) });
      data.sceneHandoffs.push({ ...scope, id: `h${index}`, canonStatus: 'confirmed', createdAt: new Date(2) });
    }
    const scenes = new ScenesService(prisma as any);
    for (const name of ['findPlanForContext', 'findCurrentVersionForContext', 'findConfirmedSummary', 'findConfirmedHandoff'] as const) {
      scenes[name] = (() => { throw new Error(`single scene read: ${name}`); }) as any;
    }
    const service = new ContextBuilderService(prisma as any, undefined, undefined, undefined, scenes);
    const built = await service.preview('project-1', { purpose, chapterId: 'chapter-1' });
    const contexts = built.payload.scenes ?? built.payload.existingScenes;
    assert.equal(contexts.length, 10);
    for (let index = 0; index < 10; index++) {
      assert.equal(contexts[index].currentPlan.id, `p${index}`);
      assert.equal(contexts[index].confirmedSummary.id, `sum${index}`);
      const refs = built.sourceRefs.filter((ref) => [ `s${index}`, `p${index}`, `v${index}`, `sum${index}`, `h${index}` ].includes(ref.id));
      assert.deepEqual(refs.map((ref) => ref.id), purpose === 'generate_chapter' ? [`s${index}`, `p${index}`, `v${index}`, `sum${index}`, `h${index}`] : [`s${index}`, `p${index}`, `sum${index}`, `h${index}`]);
    }
    assert.equal(calls['scene-plan.findMany'], 1);
    assert.equal(calls['scene-version.findMany'] ?? 0, purpose === 'generate_chapter' ? 1 : 0);
    assert.equal(calls['scene-summary.findMany'], 1);
    assert.equal(calls['scene-handoff.findMany'], 1);
    assert.equal(Object.values(calls).reduce((sum, count) => sum + count, 0), purpose === 'generate_chapter' ? 21 : purpose === 'summarize_chapter' ? 20 : 23);
    console.log('T03 full Prisma reads', purpose, calls, 'total', Object.values(calls).reduce((sum, count) => sum + count, 0));
  }
});

test('real generation consumes preview context once and snapshot reuse does not rebuild', async () => {
  const { prisma, calls, data } = createPrismaStub();
  const builder = new ContextBuilderService(prisma as any);
  let starts = 0;
  const execution = { async start(input: AnyRecord) { starts++; await builder.saveSnapshot(input.context); return { taskId: 'task-1', created: true }; } };
  const generation = new SceneWritingGenerationService(builder, {} as any, execution as any);
  const dto = { chapterId: 'chapter-1', previousChapterCount: 0, mode: 'draft' as const };
  await generation.previewChapterVersion('project-1', dto);
  const assemblyReads = calls['scene-plan.findMany'];
  await generation.generateChapterVersion('project-1', dto, true);
  assert.equal(starts, 1);
  assert.equal(data.contextSnapshots.length, 1);
  assert.equal(calls['scene-plan.findMany'], assemblyReads);
  await builder.preview('project-1', { purpose: 'generate_chapter', chapterId: 'chapter-1', previousChapterCount: 0 });
  assert.equal(calls['scene-plan.findMany'], assemblyReads + 1);
  await builder.createSnapshot('project-1', { purpose: 'generate_chapter', chapterId: 'chapter-1', previousChapterCount: 0 });
  assert.equal(calls['scene-plan.findMany'], assemblyReads + 1);
});

test('preview cache isolates parameters, scope, expiry, errors and revoked boundaries', async (t) => {
  t.mock.method(Date, 'now', () => 1000);
  const { prisma, data, calls } = createPrismaStub();
  const builder = new ContextBuilderService(prisma as any);
  const dto = { purpose: 'generate_chapter' as const, chapterId: 'chapter-1', previousChapterCount: 0 };
  const first = await builder.preview('project-1', dto);
  first.payload.project.title = 'caller mutation';
  const second = await builder.preview('project-1', dto);
  assert.equal(second.payload.project.title, '星海遗民');
  assert.equal(calls['scene-plan.findMany'], 1);
  await builder.preview('project-1', dto);
  await builder.preview('project-1', { ...dto, userGuidance: 'different' });
  assert.equal(calls['scene-plan.findMany'], 3);
  await assert.rejects(() => builder.preview('project-2', dto), NotFoundException);
  await assert.rejects(() => builder.preview('project-1', { ...dto, previousChapterCount: -1 }), BadRequestException);
  t.mock.method(Date, 'now', () => 11000);
  await builder.preview('project-1', dto);
  assert.equal(calls['scene-plan.findMany'], 4);
  data.chapters[1].status = 'archived';
  await assert.rejects(() => builder.preview('project-1', dto), NotFoundException);
  data.chapters[1].status = 'draft';
  await builder.preview('project-1', dto);
  assert.equal(calls['scene-plan.findMany'], 5);
  data.projects[0].deletedAt = new Date();
  await assert.rejects(() => builder.preview('project-1', dto), NotFoundException);
});

test('preview cache retains only fifty entries and detects changed selected sources', async () => {
  const { prisma, calls, data } = createPrismaStub();
  const builder = new ContextBuilderService(prisma as any);
  const dto = { purpose: 'generate_chapter' as const, chapterId: 'chapter-1', previousChapterCount: 0 };
  for (let index = 0; index < 51; index++) await builder.preview('project-1', { ...dto, userGuidance: String(index) });
  await builder.preview('project-1', { ...dto, userGuidance: '0' });
  assert.equal(calls['scene-plan.findMany'], 52);
  await builder.preview('project-1', { ...dto, selectedDraftIds: ['draft-1'] });
  data.generatedDrafts.find((draft) => draft.id === 'draft-1')!.status = 'applied';
  const fresh = await builder.preview('project-1', { ...dto, selectedDraftIds: ['draft-1'] });
  assert.equal(fresh.payload.selectedDrafts.length, 0);
  assert.equal(calls['scene-plan.findMany'], 54);
});

test('token estimates match JSON with numbers, unicode and escaping', async () => {
  const { prisma } = createPrismaStub();
  const builder = new ContextBuilderService(prisma as any);
  for (const sample of [
    { ordinary: 1, zero: 0, negative: -23, fraction: 0.123, large: 1.7976931348623157e308 },
    { text: '中文😀𠮷', escaped: '"\\\n\r\t\b\f\u0000', surrogate: '\ud800', keys: { 'a"\n': 'value' } },
    { nested: [true, false, null, undefined, { omitted: undefined, a: 123456789012345 }], empty: [] },
  ]) {
    let saved: AnyRecord | undefined;
    const client = { contextSnapshot: { async create({ data }: AnyRecord) { saved = data; return data; } } };
    await builder.saveNewProjectSnapshot(sample as any, client as any);
    assert.equal(saved!.tokenEstimate, Math.ceil(JSON.stringify(sample).length / 4));
  }
});

test('selected entity batch reads preserve order, duplicates, project validation and missing errors', async () => {
  const { prisma, calls } = createPrismaStub();
  for (const [service, method, ids, model] of [
    [new CharactersService(prisma as any), 'listSelectedForContext', ['character-draft', 'character-1', 'character-draft'], 'character'],
    [new LocationsService(prisma as any), 'listSelectedForContext', ['location-1', 'location-1'], 'location'],
    [new RelationshipsService(prisma as any), 'listSelectedForContext', [], 'relationship'],
  ] as const) {
    const read = (service as any)[method].bind(service);
    const before = calls[`${model}.findMany`] ?? 0;
    const projectReads = calls['project.findFirst'] ?? 0;
    assert.deepEqual((await read('project-1', ids)).map((row: AnyRecord) => row.id), ids);
    assert.equal((calls[`${model}.findMany`] ?? 0) - before, ids.length ? 1 : 0);
    assert.equal((calls['project.findFirst'] ?? 0) - projectReads, ids.length ? 1 : 0);
    await assert.rejects(() => read('project-2', ['character-1']), NotFoundException);
    await assert.rejects(() => read('project-1', ['missing']), NotFoundException);
  }
});

test('empty and archived scenes never query child context tables', async () => {
  for (const purpose of ['generate_chapter', 'summarize_chapter', 'generate_chapter_scenes'] as const) {
    const { prisma, data, calls } = createPrismaStub();
    data.scenes.forEach((scene) => { scene.canonStatus = 'archived'; });
    const builder = new ContextBuilderService(prisma as any);
    if (purpose === 'summarize_chapter') await assert.rejects(() => builder.preview('project-1', { purpose, chapterId: 'chapter-1' }), BadRequestException);
    else await builder.preview('project-1', { purpose, chapterId: 'chapter-1' });
    for (const table of ['scene-plan', 'scene-version', 'scene-summary', 'scene-handoff']) {
      assert.equal(calls[`${table}.findMany`] ?? 0, 0);
      assert.equal(calls[`${table}.findFirst`] ?? 0, 0);
    }
  }
});

test('minimum chapter reads still include all eight domains and boundaries', async () => {
  for (const purpose of ['generate_chapter', 'summarize_chapter'] as const) {
    const { prisma, data, calls } = createPrismaStub();
    data.chapters[1].volumeId = null;
    data.scenes[0].currentVersionId = 'v1';
    data.sceneVersions.push({ id: 'v1', sceneId: 'scene-1', projectId: 'project-1', chapterId: 'chapter-1', deletedAt: null, content: '正文' });
    await new ContextBuilderService(prisma as any).preview('project-1', { purpose, chapterId: 'chapter-1', previousChapterCount: 0 });
    assert.equal(Object.values(calls).reduce((sum, count) => sum + count, 0), purpose === 'generate_chapter' ? 18 : 17);
    console.log('T03 minimum Prisma reads', purpose, calls);
  }
});

test('scene recap preserves only last handoff, version provenance and recap fields', async () => {
  const { prisma, data } = createPrismaStub();
  data.scenes[1].currentVersionId = 'v2';
  data.sceneVersions.push({ id: 'v2', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-2', content: '已激活正文', wordCount: 5, source: 'manual', changeSummary: '版本', deletedAt: null });
  const built = await new ContextBuilderService(prisma as any).preview('project-1', { purpose: 'summarize_scene', sceneId: 'scene-2' });
  assert.deepEqual(built.sourceRefs.map((ref) => ref.type), ['project', 'chapter', 'scene', 'scene_version', 'scene_plan', 'character', 'location', 'scene_handoff']);
  assert.deepEqual(Object.keys(built.payload), ['project', 'chapter', 'scene', 'scenePlan', 'currentVersion', 'previousHandoff', 'related', 'selectedDrafts']);
  assert.equal(built.payload.currentVersion.content, '已激活正文');
  assert.equal(built.payload.previousHandoff.id, 'scene-handoff-1');
});

if (process.env.T03_TEST_DATABASE_URL) test('isolated PostgreSQL counts complete contexts and real preview to generation', async () => {
  const prisma = new PrismaClient({ datasourceUrl: process.env.T03_TEST_DATABASE_URL, log: [{ emit: 'event', level: 'query' }] });
  const queries: string[] = [];
  prisma.$on('query', (event) => { queries.push(event.query); });
  const project = await prisma.project.create({ data: { title: 'T03 integration' } });
  try {
    const volume = await prisma.volume.create({ data: { projectId: project.id, title: '卷' } });
    const previous = await Promise.all([0, 1, 2].map((orderIndex) => prisma.chapter.create({ data: { projectId: project.id, title: `前章${orderIndex}`, orderIndex } })));
    for (const chapter of previous) await prisma.chapterSummary.create({ data: { projectId: project.id, chapterId: chapter.id, summary: '前情', canonStatus: 'confirmed' } });
    const chapter = await prisma.chapter.create({ data: { projectId: project.id, volumeId: volume.id, title: '目标章', orderIndex: 3 } });
    const version = await prisma.chapterVersion.create({ data: { chapterId: chapter.id, content: '章节正文', source: 'user' } });
    await prisma.chapter.update({ where: { id: chapter.id }, data: { currentVersionId: version.id } });
    await prisma.chapterPlan.create({ data: { projectId: project.id, chapterId: chapter.id, title: '章纲', canonStatus: 'confirmed' } });
    for (let index = 0; index < 10; index++) {
      const scene = await prisma.scene.create({ data: { projectId: project.id, chapterId: chapter.id, orderIndex: index } });
      const plan = await prisma.scenePlan.create({ data: { projectId: project.id, chapterId: chapter.id, sceneId: scene.id, canonStatus: 'draft' } });
      const sceneVersion = await prisma.sceneVersion.create({ data: { projectId: project.id, chapterId: chapter.id, sceneId: scene.id, content: '场景正文' } });
      await prisma.scene.update({ where: { id: scene.id }, data: { currentPlanId: plan.id, currentVersionId: sceneVersion.id } });
      await prisma.sceneSummary.create({ data: { projectId: project.id, chapterId: chapter.id, sceneId: scene.id, summary: '场景摘要', canonStatus: 'confirmed' } });
      await prisma.sceneHandoff.create({ data: { projectId: project.id, chapterId: chapter.id, sceneId: scene.id, canonStatus: 'confirmed' } });
    }
    const builder = new ContextBuilderService(prisma as any);
    await prisma.$transaction(async (tx) => {
      const scenes = new ScenesService(prisma as any).withClient(tx);
      for (const read of [
        () => scenes.listProjectScenesForProgress(project.id),
        () => scenes.listConfirmedSummarySceneIds(project.id),
        () => scenes.listConfirmedHandoffSceneIds(project.id),
        () => scenes.listActiveVersionPointers(project.id, ['missing']),
        () => scenes.listActiveVersionContents(project.id, chapter.id, ['missing']),
        () => scenes.listConfirmedSummariesForScenes(project.id, chapter.id, ['missing']),
      ]) {
        queries.splice(0);
        await read();
        assert.equal(queries.length, 1);
      }
      queries.splice(0);
      await scenes.listActiveVersionPointers(project.id, []);
      await scenes.listActiveVersionContents(project.id, chapter.id, []);
      await scenes.listConfirmedSummariesForScenes(project.id, chapter.id, []);
      assert.equal(queries.length, 0);
    });
    console.log('T03 PostgreSQL T01 handoff: six methods each one SQL in transaction; empty collections zero');
    for (const purpose of ['generate_chapter', 'summarize_chapter'] as const) {
      queries.splice(0);
      const result = await builder.preview(project.id, { purpose, chapterId: chapter.id });
      assert.equal(result.payload.scenes.length, 10);
      const sceneReads = queries.filter((query) => /FROM "public"\."Scene(?:Plan|Version|Summary|Handoff)"/.test(query)).length;
      assert.equal(sceneReads, purpose === 'generate_chapter' ? 4 : 3);
      assert.equal(queries.length, purpose === 'generate_chapter' ? 25 : 24);
      console.log('T03 PostgreSQL complete count', purpose, queries.length, 'scene children', sceneReads);
    }
    const generationBuilder = new ContextBuilderService(prisma as any);
    const execution = { async start(input: AnyRecord) { await generationBuilder.saveSnapshot(input.context); return { taskId: 'test', created: true }; } };
    const generation = new SceneWritingGenerationService(generationBuilder, {} as any, execution as any);
    const dto = { chapterId: chapter.id, mode: 'draft' as const, previousChapterCount: 3 };
    queries.splice(0);
    await generation.previewChapterVersion(project.id, dto);
    assert.equal(queries.length, 25);
    queries.splice(0);
    await generation.generateChapterVersion(project.id, dto, true);
    assert.equal(queries.filter((query) => /FROM "public"\."Scene(?:Plan|Version|Summary|Handoff)"/.test(query)).length, 0);
    assert.equal(queries.filter((query) => /INSERT INTO "public"\."ContextSnapshot"/.test(query)).length, 1);
    console.log('T03 PostgreSQL generation after preview', queries.length, 'SQL, scene rebuild=0, snapshot insert=1');
    await prisma.chapter.update({ where: { id: chapter.id }, data: { volumeId: null, currentVersionId: null } });
    for (const purpose of ['generate_chapter', 'summarize_chapter'] as const) {
      queries.splice(0);
      await new ContextBuilderService(prisma as any).preview(project.id, { purpose, chapterId: chapter.id, previousChapterCount: 0 });
      assert.equal(queries.length, purpose === 'generate_chapter' ? 18 : 17);
      console.log('T03 PostgreSQL minimum', purpose, queries.length);
    }
  } finally {
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.$disconnect();
  }
});

function hasSourceRef(result: AnyRecord, type: string, id: string) {
  return result.sourceRefs.some((ref: AnyRecord) => ref.type === type && ref.id === id);
}

async function testGenerateChapterPreviewUsesConfirmedStructuredSources() {
  const { prisma } = createPrismaStub();
  const service = new ContextBuilderService(prisma as any);

  const preview = await service.preview('project-1', { purpose: 'generate_chapter', chapterId: 'chapter-1' });

  assert.equal(preview.projectId, 'project-1');
  assert.equal(preview.purpose, 'generate_chapter');
  assert.equal(preview.targetType, 'chapter');
  assert.equal(preview.targetId, 'chapter-1');
  assert.equal(preview.payload.project.title, '星海遗民');
  assert.equal(preview.payload.chapterPlan.id, 'chapter-plan-confirmed');
  assert.equal(preview.payload.previousChapterSummaries.length, 1);
  assert.equal(preview.payload.previousChapterSummaries[0].id, 'chapter-summary-prev');
  assert.equal(preview.payload.previousChapterSummaries[0].summary.includes('未确认'), false);
  assert.equal(preview.payload.assets.characters.some((character: AnyRecord) => character.id === 'character-draft'), false);
  assert.equal(preview.payload.selectedDrafts.length, 0);
  assert(hasSourceRef(preview, 'project', 'project-1'));
  assert(hasSourceRef(preview, 'chapter', 'chapter-1'));
  assert(hasSourceRef(preview, 'chapter_plan', 'chapter-plan-confirmed'));
  assert(hasSourceRef(preview, 'chapter_summary', 'chapter-summary-prev'));
  assert(hasSourceRef(preview, 'character', 'character-1'));
}

async function testDraftsOnlyEnterWhenExplicitlySelected() {
  const { prisma } = createPrismaStub();
  const service = new ContextBuilderService(prisma as any);

  const defaultPreview = await service.preview('project-1', { purpose: 'generate_chapter', chapterId: 'chapter-1' });
  assert.equal(defaultPreview.payload.selectedDrafts.length, 0);
  assert.equal(hasSourceRef(defaultPreview, 'generated_draft', 'draft-1'), false);

  const selectedPreview = await service.preview('project-1', { purpose: 'generate_chapter', chapterId: 'chapter-1', selectedDraftIds: ['draft-1'] });
  assert.equal(selectedPreview.payload.selectedDrafts.length, 1);
  assert.equal(selectedPreview.payload.selectedDrafts[0].id, 'draft-1');
  assert(hasSourceRef(selectedPreview, 'generated_draft', 'draft-1'));
}

async function testGenerateScenePreviewIncludesPreviousHandoffAndRelatedAssets() {
  const { prisma } = createPrismaStub();
  const service = new ContextBuilderService(prisma as any);

  const preview = await service.preview('project-1', { purpose: 'generate_scene', sceneId: 'scene-2' });

  assert.equal(preview.targetType, 'scene');
  assert.equal(preview.chapterId, 'chapter-1');
  assert.equal(preview.sceneId, 'scene-2');
  assert.equal(preview.payload.scene.id, 'scene-2');
  assert.equal(preview.payload.scenePlan.id, 'scene-plan-2');
  assert.equal(preview.payload.previousSceneHandoffs.length, 1);
  assert.equal(preview.payload.previousHandoff.id, 'scene-handoff-1');
  assert.equal(preview.payload.related.povCharacter.id, 'character-1');
  assert.equal(preview.payload.related.primaryLocation.id, 'location-1');
  assert(hasSourceRef(preview, 'scene', 'scene-2'));
  assert(hasSourceRef(preview, 'scene_plan', 'scene-plan-2'));
  assert(hasSourceRef(preview, 'scene_handoff', 'scene-handoff-1'));
}


async function testGenerateProjectProfileUsesOnlyProjectTaxonomyInputAndSelectedDrafts() {
  const { prisma } = createPrismaStub();
  const service = new ContextBuilderService(prisma as any);

  const preview = await service.preview('project-1', {
    purpose: 'generate_project_profile',
    includeDrafts: true,
    selectedDraftIds: ['draft-profile'],
    userInput: '废土里捡到一颗会说话的星星',
    userGuidance: '偏轻喜剧，保留史诗感',
  } as any);

  assert.equal(preview.projectId, 'project-1');
  assert.equal(preview.purpose, 'generate_project_profile');
  assert.equal(preview.targetType, 'project');
  assert.equal(preview.targetId, 'project-1');
  assert.equal(preview.chapterId, undefined);
  assert.equal(preview.sceneId, undefined);
  assert.equal(preview.payload.project.title, '星海遗民');
  assert.equal(preview.payload.userInput, '废土里捡到一颗会说话的星星');
  assert.equal(preview.payload.userGuidance, '偏轻喜剧，保留史诗感');
  assert.deepEqual(preview.payload.genres.map((item: AnyRecord) => item.name), ['科幻']);
  assert.deepEqual(preview.payload.tags.map((item: AnyRecord) => item.name), ['废土']);
  assert.equal(preview.payload.selectedDrafts.length, 1);
  assert.equal(preview.payload.selectedDrafts[0].id, 'draft-profile');
  assert.equal(Object.prototype.hasOwnProperty.call(preview.payload, 'assets'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(preview.payload, 'chapters'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(preview.payload, 'scenes'), false);
  assert(hasSourceRef(preview, 'project', 'project-1'));
  assert(hasSourceRef(preview, 'genre', 'genre-1'));
  assert(hasSourceRef(preview, 'tag', 'tag-1'));
  assert(hasSourceRef(preview, 'generated_draft', 'draft-profile'));
  assert.equal(hasSourceRef(preview, 'generated_draft', 'draft-1'), false);
}

async function testUnimplementedPurposeReturnsP1BoundaryErrorWithoutFallback() {
  const { prisma } = createPrismaStub();
  const service = new ContextBuilderService(prisma as any);

  await assert.rejects(
    () => service.preview('project-1', { purpose: 'generate_factions' }),
    (error) => error instanceof BadRequestException && error.message === 'Context purpose generate_factions is not implemented in P1',
  );
}

async function testStoryEntityPreviewIncludesConfirmedAssetsAndRequest() {
  const { prisma } = createPrismaStub();
  const service = new ContextBuilderService(prisma as any);

  const preview = await service.preview('project-1', { purpose: 'generate_characters', count: 3, userGuidance: '重点构思阻止主角调查的人' });

  assert.equal(preview.purpose, 'generate_characters');
  assert.deepEqual(preview.payload.request, { kind: 'characters', count: 3, instruction: '重点构思阻止主角调查的人' });
  assert.equal(preview.payload.confirmed.characters.length, 1);
  assert.equal(preview.payload.confirmed.characters[0].name, '林眠');
  assert.equal(preview.payload.confirmed.characters.some((item: AnyRecord) => item.name === '草稿角色'), false);
  assert.equal(preview.payload.confirmed.locations[0].name, '无光遗迹');
  assert(hasSourceRef(preview, 'character', 'character-1'));
  assert(hasSourceRef(preview, 'location', 'location-1'));
}

async function testMissingSceneAndProjectBoundaryErrors() {
  const { prisma } = createPrismaStub();
  const service = new ContextBuilderService(prisma as any);

  await assert.rejects(() => service.preview('project-1', { purpose: 'generate_scene', sceneId: 'missing' }), (error) => error instanceof NotFoundException);
  await assert.rejects(() => service.preview('project-2', { purpose: 'generate_chapter', chapterId: 'chapter-1' }), (error) => error instanceof NotFoundException);
}

async function testCreateSnapshotPersistsBuiltContext() {
  const { data, prisma } = createPrismaStub();
  const service = new ContextBuilderService(prisma as any);

  const snapshot = await service.createSnapshot('project-1', { purpose: 'generate_chapter', chapterId: 'chapter-1', selectedDraftIds: ['draft-1'] });

  assert.equal(data.contextSnapshots.length, 1);
  assert.equal(snapshot.projectId, 'project-1');
  assert.equal(snapshot.purpose, 'generate_chapter');
  assert.equal(snapshot.targetType, 'chapter');
  assert.equal(snapshot.targetId, 'chapter-1');
  assert.equal(snapshot.chapterId, 'chapter-1');
  assert((snapshot.tokenEstimate ?? 0) > 0);
  assert(hasSourceRef(snapshot, 'generated_draft', 'draft-1'));

  const listed = await service.listSnapshots('project-1');
  assert.equal(listed.length, 1);
  const loaded = await service.getSnapshot('project-1', snapshot.id);
  assert.equal(loaded.id, snapshot.id);
}

async function run() {
  await testGenerateChapterPreviewUsesConfirmedStructuredSources();
  await testDraftsOnlyEnterWhenExplicitlySelected();
  await testGenerateScenePreviewIncludesPreviousHandoffAndRelatedAssets();
  await testGenerateProjectProfileUsesOnlyProjectTaxonomyInputAndSelectedDrafts();
  await testUnimplementedPurposeReturnsP1BoundaryErrorWithoutFallback();
  await testStoryEntityPreviewIncludesConfirmedAssetsAndRequest();
  await testMissingSceneAndProjectBoundaryErrors();
  await testCreateSnapshotPersistsBuiltContext();
  await testStoryFeedbackResolvesPreviouslyAppliedEndpoints();
  console.log('context builder service behavior tests passed');
}

async function testStoryFeedbackResolvesPreviouslyAppliedEndpoints() {
  const { prisma } = createPrismaStub();
  const source = {
    id: 'relationship-draft', targetType: 'story_relationship', sourceTaskId: 'round-1', updatedAt: new Date(),
    payload: { sourceKey: 'c1', targetKey: 'c2', relationType: '对手' },
  };
  const drafts = {
    async listForContext() { return [source]; },
    async listAppliedStoryCharacters() {
      return [{ sourceTaskId: 'round-1', payload: { key: 'c1' }, appliedTargetId: 'confirmed-character-1' }];
    },
  };
  const service = new ContextBuilderService(prisma as any, undefined, undefined, undefined, undefined, drafts as any);
  const sources = await service.getStoryFeedbackSources('project-1', ['relationship-draft'], 'characters');
  assert.equal((sources[0].payload as AnyRecord).sourceKey, 'confirmed-character-1');
  assert.equal((sources[0].payload as AnyRecord).targetKey, 'c2');
  assert.equal(source.payload.sourceKey, 'c1');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
