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
import { createHash } from 'node:crypto';
import { PlanningService } from '../planning/planning.service';
import { ChaptersService } from '../chapters/chapters.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { ProjectsService } from '../projects/projects.service';
import { storyEntityRegistry } from '@ai-novel/shared-types';
import { ANTI_AI_CLICHE_RULES } from '../prompts/writing-craft.rules';
import { formatPlanningContextBrief } from '../prompts/context-brief-formatter';
import { PlanningGenerationService } from '../generation/planning-generation.service';
import { scenePartialEditMessages } from '../prompts/scene-writing.prompts';
import { extractMemoryMessages } from '../prompts/memory.prompts';
import { parseMemoryExtractionOutput } from '../generation/memory-extraction-output';
import { writingReviewMessages, writingReviewPromptVersions } from '../prompts/writing-review.prompts';

type AnyRecord = Record<string, any>;

const emptyMemory = () => ({
  matchedEntities: [], facts: [], threads: [], secrets: { povKnown: [], povUnawareGuard: [] }, sourceRefs: [],
});

test('MEM-3.2 exclusions validate normalize and preserve the input while five purposes carry memory', async () => {
  const { prisma } = createPrismaStub();
  const builder = new ContextBuilderService(prisma as any);
  const dto = { purpose: 'generate_scene' as const, sceneId: 'scene-2', excludedMemoryIds: [' b ', 'a', 'b'] };
  const original = structuredClone(dto);
  const result = await builder.preview('project-1', dto);
  assert.deepEqual(result.payload.memory, { ...emptyMemory(), matchedEntities: [
    { entityType: 'character', id: 'character-1', name: '林眠', matchedBy: 'explicit' },
    { entityType: 'location', id: 'location-1', name: '无光遗迹', matchedBy: 'explicit' },
  ] });
  assert.deepEqual(dto, original);
  for (const excludedMemoryIds of [null, {}, 'a', [null], [1], [''], ['  '], Array.from({ length: 101 }, (_, i) => `${i}`)]) {
    await assert.rejects(() => builder.preview('project-1', { ...dto, excludedMemoryIds } as any), BadRequestException);
  }
  await builder.preview('project-1', { ...dto, excludedMemoryIds: Array.from({ length: 100 }, (_, i) => `${i}`) });
});

function addMemory(data: ReturnType<typeof createPrismaStub>['data'], id: string, patch: AnyRecord = {},
  links: Array<{ entityType?: string; entityId: string; role?: string; projectId?: string }> = []) {
  const row = { id, projectId: 'project-1', type: 'fact', title: `记忆${id}`, content: `内容${id}`,
    trustState: 'confirmed', status: 'active', importance: 3, deletedAt: null,
    originChapterOrder: null, payoffHintChapterOrder: null, readerKnows: false, ...patch };
  data.memories.push(row);
  data.memoryLinks.push(...links.map(link => ({ memoryEntryId: id, projectId: 'project-1',
    entityType: 'character', role: 'about', ...link })));
  return row;
}

test('MEM-3.2 repair linked current ScenePlan alone recalls confirmed memory and retains writing boundaries', async () => {
  const { prisma, data, calls } = createPrismaStub();
  data.factions.push({ id: 'linked-only', projectId: 'project-1', name: '乌灯会', aliases: ['旧灯客'],
    importance: -1, canonStatus: 'confirmed', deletedAt: null });
  data.scenePlans[0].outline = '旧灯客在门后等候';
  const links = [{ entityType: 'faction', entityId: 'linked-only' }];
  for (const type of ['fact', 'thread', 'secret']) {
    addMemory(data, `linked-${type}`, { type, originChapterOrder: 1 }, links);
  }
  addMemory(data, 'linked-future', { originChapterOrder: 2, trustState: 'pinned' }, links);
  addMemory(data, 'linked-excluded', { trustState: 'pinned' }, links);
  const builder = new ContextBuilderService(prisma as any);
  const dto = { purpose: 'generate_chapter_plan' as const, planId: 'chapter-plan-confirmed',
    excludedMemoryIds: [' linked-excluded '] };
  const check = async (factionReads = 3) => {
    const before = { ...calls };
    const hot = await builder.preview('project-1', dto);
    assert.equal(calls['scenes.aggregate'] - (before['scenes.aggregate'] ?? 0), 1, 'reuse the linked profile already loaded by Q2');
    assert.equal(calls['memory.findMany'] - (before['memory.findMany'] ?? 0), 7, 'one real retrieval with mentioned entities');
    assert.equal(calls['faction.findMany'] - (before['faction.findMany'] ?? 0), factionReads,
      'one directory, Q2 selected, top; memory reuses confirmed selected rows');
    const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
    const snapshot = await builder.createSnapshot('project-1', dto);
    assert.deepEqual(hot, cold);
    assert.deepEqual(snapshot.payload, cold.payload);
    assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
    assert.equal(snapshot.tokenEstimate, cold.tokenEstimate);
    return hot;
  };
  let result = await check();
  assert.ok(result.payload.assets.factions.some((row: AnyRecord) => row.id === 'linked-only'));
  assert.deepEqual(result.payload.memory.facts.map((row: AnyRecord) => row.id), ['linked-fact']);
  assert.deepEqual(result.payload.memory.threads.map((row: AnyRecord) => row.id), ['linked-thread']);
  assert.deepEqual(result.payload.memory.secrets.povKnown, []);
  assert.deepEqual(result.payload.memory.secrets.povUnawareGuard.map((row: AnyRecord) => row.id), ['linked-secret']);
  assert.deepEqual(result.sourceRefs.filter(ref => ref.type === 'memory_record'), result.payload.memory.sourceRefs);
  const brief = formatPlanningContextBrief(result.payload);
  for (const id of ['linked-fact', 'linked-thread', 'linked-secret']) assert.ok(brief.includes(`内容${id}`));
  assert.ok(brief.includes('禁止在心理活动或台词中泄露'));
  assert.ok(!brief.includes('内容linked-future') && !brief.includes('内容linked-excluded'));
  for (const canonStatus of ['draft', 'archived', 'confirmed']) {
    data.factions.at(-1)!.canonStatus = canonStatus;
    result = await check();
    assert.equal(result.payload.memory.facts.length, canonStatus === 'confirmed' ? 1 : 0);
    assert.equal(result.payload.memory.secrets.povUnawareGuard.length, canonStatus === 'confirmed' ? 1 : 0);
  }
  data.scenePlans[0].outline = '没有出场势力的同ID修改';
  result = await check(2);
  assert.deepEqual(result.payload.memory.sourceRefs, []);
  data.scenePlans[0].outline = '旧灯客再次等候';
  result = await check();
  assert.equal(result.payload.memory.facts[0].id, 'linked-fact');
  data.chapterPlans[1].chapterId = null;
  const before = calls['memory.findMany'];
  assert.deepEqual((await builder.preview('project-1', dto)).payload.memory, emptyMemory());
  assert.equal(calls['memory.findMany'], before, 'unlinked plan cannot invent chapter order');
});

test('MEM-3.2 repair linked positioning and latest confirmed handoff refresh memory with plan switches and no extra reads', async () => {
  const { prisma, data, calls } = createPrismaStub();
  for (const [id, name, alias] of [
    ['position-only', '青石会', '石阶客'], ['handoff-only', '雨中盟', '墨伞客'], ['plan-only', '暮灯会', '暮灯客'],
  ]) {
    data.factions.push({ id, projectId: 'project-1', name, aliases: [alias], importance: -1,
      canonStatus: 'confirmed', deletedAt: null });
    addMemory(data, `memory-${id}`, { originChapterOrder: 1 }, [{ entityType: 'faction', entityId: id }]);
  }
  data.scenes[0].title = '石阶客登门';
  data.sceneHandoffs[0].nextSceneMust = ['墨伞客留下新的承诺'];
  data.sceneHandoffs[0].createdAt = new Date(2);
  data.sceneHandoffs.push({ ...data.sceneHandoffs[0], id: 'older-handoff', nextSceneMust: ['暮灯客旧承诺'],
    createdAt: new Date(1) }, { ...data.sceneHandoffs[0], id: 'draft-handoff', canonStatus: 'draft',
    nextSceneMust: ['暮灯客未经确认的承诺'], createdAt: new Date(3) });
  const builder = new ContextBuilderService(prisma as any);
  const dto = { purpose: 'generate_chapter_plan' as const, planId: 'chapter-plan-confirmed' };
  const check = async (expected: string[]) => {
    const before = { ...calls };
    const hot = await builder.preview('project-1', dto);
    assert.equal(calls['scenes.aggregate'] - (before['scenes.aggregate'] ?? 0), 1);
    assert.equal(calls['memory.findMany'] - (before['memory.findMany'] ?? 0), 7);
    assert.equal(calls['faction.findMany'] - (before['faction.findMany'] ?? 0), expected.length ? 3 : 2,
      'empty Q2 selected IDs skip the owner delegate; directory and top still execute');
    assert.deepEqual(hot.payload.memory.facts.map((row: AnyRecord) => row.id).sort(), expected.sort());
    assert.deepEqual(hot.sourceRefs.filter(ref => ref.type === 'memory_record'), hot.payload.memory.sourceRefs);
    for (const id of expected) assert.ok(formatPlanningContextBrief(hot.payload).includes(`内容${id}`));
    const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
    const snapshot = await builder.createSnapshot('project-1', dto);
    assert.deepEqual(hot, cold);
    assert.deepEqual(snapshot.payload, cold.payload);
    assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
    assert.equal(snapshot.tokenEstimate, cold.tokenEstimate);
  };
  await check(['memory-position-only', 'memory-handoff-only']);
  data.scenes[0].title = '同ID定位改成无客登门';
  await check(['memory-handoff-only']);
  data.sceneHandoffs[0].nextSceneMust = ['暮灯客替换了同ID承诺'];
  await check(['memory-plan-only']);
  data.sceneHandoffs[0].canonStatus = 'draft';
  await check(['memory-plan-only']); // The older confirmed handoff is now the actual latest source.
  data.sceneHandoffs.find(row => row.id === 'older-handoff')!.canonStatus = 'archived';
  await check([]);
  data.scenePlans.push({ ...data.scenePlans[0], id: 'switched-plan', outline: '暮灯客改走当前计划',
    canonStatus: 'confirmed', createdAt: new Date(4) });
  data.scenes[0].currentPlanId = 'switched-plan';
  await check(['memory-plan-only']);
  data.scenePlans.at(-1)!.outline = '同ID计划改为无客';
  await check([]);
  data.scenePlans[0].outline = '石阶客恢复原计划';
  data.scenePlans.at(-1)!.canonStatus = 'archived';
  await check(['memory-position-only']); // The archived current pointer falls back to the confirmed original plan.
  data.scenePlans.at(-1)!.canonStatus = 'confirmed';
  await check([]);
  data.scenes[0].currentPlanId = data.scenePlans[0].id;
  await check(['memory-position-only']);
});

for (const dto of [
  { purpose: 'generate_chapter_plan', planId: 'chapter-plan-confirmed' },
  { purpose: 'generate_chapter_scenes', chapterId: 'chapter-1' },
  { purpose: 'generate_chapter', chapterId: 'chapter-1' },
  { purpose: 'generate_scene_plan', sceneId: 'scene-2' },
  { purpose: 'generate_scene', sceneId: 'scene-2' },
] as const) {
  test(`MEM-3.2 ${dto.purpose} real retrieval rejects unsafe rows and keeps caps selected refs and typed aliases`, async () => {
    const { prisma, data, calls } = createPrismaStub();
    data.characters.push({ id: 'low', projectId: 'project-1', name: '隐客', aliases: ['灰衣人'],
      importance: 0, canonStatus: 'confirmed', deletedAt: null });
    for (let i = 0; i < 15; i++) data.characters.push({ id: `top${i}`, projectId: 'project-1',
      name: `无关人物${i}`, importance: 20, canonStatus: 'confirmed', deletedAt: null });
    data.locations.push({ id: 'low', projectId: 'project-1', name: '隐巷', aliases: ['暮巷'],
      importance: 0, canonStatus: 'confirmed', deletedAt: null });
    data.characters.push({ id: 'draft-name', projectId: 'project-1', name: '假先知',
      aliases: ['假面'], importance: 100, canonStatus: 'draft', deletedAt: null });
    const aboutHero = [{ entityId: 'character-1' }];
    addMemory(data, 'alias-fact', {}, [{ entityId: 'low' }]);
    addMemory(data, 'location-fact', {}, [{ entityType: 'location', entityId: 'low' }]);
    addMemory(data, 'draft-secret', { type: 'secret' }, [{ entityId: 'draft-name' }]);
    addMemory(data, 'foreign-link', {}, [{ entityId: 'low', projectId: 'project-2' }]);
    addMemory(data, 'secret', { type: 'secret', readerKnows: true }, [
      ...aboutHero, { entityId: 'villain', role: 'knows' },
    ]);
    addMemory(data, 'due', { type: 'thread', payoffHintChapterOrder: 3 });
    addMemory(data, 'far', { type: 'thread', payoffHintChapterOrder: 4 });
    for (const [id, patch] of [
      ['future', { originChapterOrder: 2 }], ['auto', { trustState: 'auto' }],
      ['closed', { status: 'closed' }], ['foreign', { projectId: 'project-2' }],
      ['deleted', { deletedAt: new Date(1) }],
    ] as const) addMemory(data, id, { trustState: 'pinned', ...patch }, aboutHero);
    addMemory(data, 'excluded-pinned', { trustState: 'pinned' });
    const built = await new ContextBuilderService(prisma as any).preview('project-1', {
      ...dto, userGuidance: '灰衣人在暮巷等待，假面必须出现', excludedMemoryIds: [' excluded-pinned '],
    });
    assert.deepEqual(built.payload.memory.facts.map((row: AnyRecord) => row.id), ['alias-fact', 'location-fact']);
    assert.deepEqual(built.payload.memory.threads.map((row: AnyRecord) => row.id), ['due']);
    assert.deepEqual(built.payload.memory.secrets.povKnown, []);
    assert.deepEqual(built.payload.memory.secrets.povUnawareGuard.map((row: AnyRecord) => row.id), ['secret']);
    assert.deepEqual(built.payload.memory.matchedEntities.filter((row: AnyRecord) => row.id === 'low')
      .map((row: AnyRecord) => [row.entityType, row.matchedBy]), [['character', 'alias'], ['location', 'alias']]);
    assert.ok(!built.payload.memory.matchedEntities.some((row: AnyRecord) => row.id === 'draft-name'));
    assert.deepEqual(built.sourceRefs.filter(ref => ref.type === 'memory_record'), built.payload.memory.sourceRefs);
    assert.equal(new Set(built.sourceRefs.map(ref => `${ref.type}:${ref.id}`)).size, built.sourceRefs.length);
    for (const query of data.memoryQueries) {
      assert.deepEqual(query.where.AND[0].id, { notIn: ['excluded-pinned'] });
      assert.deepEqual(query.where.AND[0].OR, [{ originChapterOrder: null }, { originChapterOrder: { lte: 1 } }]);
    }
    for (const model of ['character', 'location', 'faction', 'species', 'world-rule', 'ability', 'story-item']) {
      assert.ok(calls[`${model}.findMany`] <= 3, `${model} uses one directory plus bounded details`);
    }
    assert.ok(calls['memory.findMany'] >= 7 && calls['memory.findMany'] <= 10);
  });
}

test('MEM-3.2 same secret is known only to real scene POV while chapter and invalid bindings stay unaware', async () => {
  const { prisma, data } = createPrismaStub();
  data.characters.push({ id: 'villain', projectId: 'project-1', name: '夜王',
    canonStatus: 'confirmed', deletedAt: null, importance: 1 });
  addMemory(data, 'secret', { type: 'secret', trustState: 'pinned' }, [{ entityId: 'villain', role: 'knows' }]);
  const builder = new ContextBuilderService(prisma as any);
  const dto = { purpose: 'generate_scene' as const, sceneId: 'scene-2' };
  assert.equal((await builder.preview('project-1', dto)).payload.memory.secrets.povUnawareGuard[0].id, 'secret');
  data.scenes[1].povCharacterId = 'villain';
  const known = await builder.preview('project-1', dto);
  assert.equal(known.payload.memory.secrets.povKnown[0].id, 'secret');
  assert.deepEqual(known.payload.memory.secrets.povUnawareGuard, []);
  const chapter = await builder.preview('project-1', { purpose: 'generate_chapter', chapterId: 'chapter-1' });
  assert.deepEqual(chapter.payload.memory.secrets.povKnown, []);
  assert.equal(chapter.payload.memory.secrets.povUnawareGuard[0].id, 'secret');
  data.characters.at(-1)!.canonStatus = 'draft';
  const draft = await builder.preview('project-1', dto);
  assert.deepEqual(draft.payload.memory.secrets.povKnown, []);
  assert.equal(draft.payload.memory.secrets.povUnawareGuard[0].id, 'secret');
});

for (const [kind, entityType] of [
  ['factions', 'faction'], ['species', 'species'], ['worldRules', 'world_rule'],
  ['abilities', 'ability'], ['storyItems', 'story_item'],
] as const) {
  test(`MEM-3.2 ${kind} actual directory rejects draft archived deleted foreign secret names below asset caps`, async () => {
    const { prisma, data } = createPrismaStub();
    const rows = data[kind];
    for (const [id, patch] of [
      ['safe', { canonStatus: 'confirmed' }], ['draft', { canonStatus: 'draft' }],
      ['archived', { canonStatus: 'archived' }], ['deleted', { canonStatus: 'confirmed', deletedAt: new Date(1) }],
      ['foreign', { canonStatus: 'confirmed', projectId: 'project-2' }],
    ] as const) {
      rows.push({ id, projectId: 'project-1', name: `目录${id}`, title: `目录${id}`, aliases: [`别名${id}`],
        importance: 0, deletedAt: null, ...patch });
      addMemory(data, `${kind}-${id}`, { type: 'secret' }, [{ entityType, entityId: id }]);
    }
    for (let i = 0; i < 20; i++) rows.push({ id: `top-${i}`, projectId: 'project-1', name: `未点名${i}`,
      title: `未点名${i}`, importance: 100, canonStatus: 'confirmed', deletedAt: null });
    const result = await new ContextBuilderService(prisma as any).preview('project-1', {
      purpose: 'generate_scene', sceneId: 'scene-2', userGuidance: '目录safe 目录draft 目录archived 目录deleted 目录foreign',
    });
    assert.deepEqual(result.payload.memory.secrets.povUnawareGuard.map((row: AnyRecord) => row.id), [`${kind}-safe`]);
    assert.deepEqual(result.payload.memory.matchedEntities.filter((row: AnyRecord) => row.entityType === entityType)
      .map((row: AnyRecord) => row.id), ['safe']);
  });
}

test('MEM-3.2 confirmed aliases omitted by Q2 caps and aliases appearing only in continuity remain recallable', async () => {
  const { prisma, data, calls } = createPrismaStub();
  for (let i = 0; i < 12; i++) {
    data.factions.push({ id: `f-${i}`, projectId: 'project-1', name: `势力${i}`, aliases: [`盟${i}`],
      importance: i, canonStatus: 'confirmed', deletedAt: null });
  }
  data.factions.find(row => row.id === 'f-8')!.importance = -1;
  addMemory(data, 'below-cap', {}, [{ entityType: 'faction', entityId: 'f-9' }]);
  addMemory(data, 'tail-only', {}, [{ entityType: 'faction', entityId: 'f-8' }]);
  data.scenes[0].currentVersionId = 'tail';
  data.sceneVersions.push({ id: 'tail', projectId: 'project-1', chapterId: 'chapter-1',
    sceneId: 'scene-1', content: '盟8已封锁退路', deletedAt: null });
  const result = await new ContextBuilderService(prisma as any).preview('project-1', {
    purpose: 'generate_scene', sceneId: 'scene-2', userGuidance: Array.from({ length: 8 }, (_, i) => `盟${i}`).join(' ') + ' 盟9',
  });
  assert.ok(!result.payload.assets.factions.some((row: AnyRecord) => row.id === 'f-9'));
  assert.deepEqual(result.payload.memory.facts.map((row: AnyRecord) => row.id), ['below-cap', 'tail-only']);
  assert.equal(calls['faction.findMany'], 4, 'one directory, Q2 selected and top, one continuity-only verification');
});

test('MEM-3.2 missing or invalid actual chapter order yields the exact empty bundle with zero memory reads', async () => {
  for (const orderIndex of [undefined, null, -1, 1.1, Number.MAX_SAFE_INTEGER, 2147483648]) {
    const { prisma, data, calls } = createPrismaStub();
    data.chapters[1].orderIndex = orderIndex;
    addMemory(data, 'pinned', { trustState: 'pinned' });
    for (const dto of [
      { purpose: 'generate_chapter_plan', planId: 'chapter-plan-confirmed' },
      { purpose: 'generate_chapter_scenes', chapterId: 'chapter-1' },
      { purpose: 'generate_chapter', chapterId: 'chapter-1' },
      { purpose: 'generate_scene_plan', sceneId: 'scene-2' }, { purpose: 'generate_scene', sceneId: 'scene-2' },
    ] as const) assert.deepEqual((await new ContextBuilderService(prisma as any).preview('project-1', dto)).payload.memory, emptyMemory());
    assert.equal(calls['memory.findMany'] ?? 0, 0);
  }
  for (const change of [{ chapterId: null }, { chapterId: 'missing' }]) {
    const { prisma, data, calls } = createPrismaStub();
    Object.assign(data.chapterPlans[1], change);
    const result = await new ContextBuilderService(prisma as any).preview('project-1', {
      purpose: 'generate_chapter_plan', planId: 'chapter-plan-confirmed',
    });
    assert.deepEqual(result.payload.memory, emptyMemory());
    assert.equal(calls['memory.findMany'] ?? 0, 0);
  }
});

test('MEM-3.2 same-ID lifecycle links origin and exclusions invalidate hot preview once and match cold snapshot', async () => {
  const { prisma, data, calls } = createPrismaStub();
  const builder = new ContextBuilderService(prisma as any);
  const dto = { purpose: 'generate_scene' as const, sceneId: 'scene-2', excludedMemoryIds: ['b', ' a '] };
  const check = async () => {
    const before = calls['memory.findMany'] ?? 0;
    const hot = await builder.preview('project-1', dto);
    const reads = (calls['memory.findMany'] ?? 0) - before;
    assert.equal(reads, 7, 'one retrieval per request, including cache misses');
    const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
    const snapshot = await builder.createSnapshot('project-1', dto);
    assert.deepEqual(hot, cold);
    assert.deepEqual(snapshot.payload, cold.payload);
    assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
    assert.equal(snapshot.tokenEstimate, cold.tokenEstimate);
    return hot;
  };
  assert.deepEqual((await check()).payload.memory.facts, []);
  const row = addMemory(data, 'new', { originChapterOrder: 1 }, [{ entityId: 'character-1' }]);
  assert.equal((await check()).payload.memory.facts[0].id, 'new');
  row.content = '同ID改写';
  assert.equal((await check()).payload.memory.facts[0].content, '同ID改写');
  row.trustState = 'pinned';
  assert.equal((await check()).payload.memory.facts[0].reason, '作者铁律');
  row.status = 'closed';
  assert.deepEqual((await check()).payload.memory.facts, []);
  row.status = 'active'; row.type = 'secret';
  assert.equal((await check()).payload.memory.secrets.povUnawareGuard[0].id, 'new');
  data.memoryLinks.push({ memoryEntryId: 'new', projectId: 'project-1', entityType: 'character', entityId: 'character-1', role: 'knows' });
  assert.equal((await check()).payload.memory.secrets.povKnown[0].id, 'new');
  data.chapters[1].orderIndex = 0;
  assert.deepEqual((await check()).payload.memory.secrets.povKnown, []);
  data.chapters[1].orderIndex = 1;
  row.status = 'superseded';
  assert.deepEqual((await check()).payload.memory.secrets.povKnown, []);
  row.status = 'active';
  dto.excludedMemoryIds = ['new'];
  assert.deepEqual((await check()).payload.memory.sourceRefs, []);
  await builder.preview('project-1', dto);
  const keyCount = (builder as any).previewCache.size;
  await builder.preview('project-1', { ...dto, excludedMemoryIds: [' new ', 'new'] });
  assert.equal((builder as any).previewCache.size, keyCount, 'sorted deduplicated exclusions share a cache entry');
  await builder.preview('project-1', { ...dto, excludedMemoryIds: [] });
  assert.equal((builder as any).previewCache.size, keyCount + 1);
});

test('MEM-3.2 1 10 100 scenes keep owner and retrieval reads bounded with fixed output caps', async () => {
  const totals: AnyRecord[] = [];
  for (const count of [1, 10, 100]) {
    const { prisma, data, calls } = createPrismaStub();
    data.scenes.splice(0, data.scenes.length, ...Array.from({ length: count }, (_, i) => ({
      id: `s-${i}`, projectId: 'project-1', chapterId: 'chapter-1', orderIndex: i,
      title: '林眠进入遗迹', povCharacterId: 'character-1', primaryLocationId: 'location-1',
      canonStatus: 'confirmed', deletedAt: null,
    })));
    for (const type of ['fact', 'thread', 'secret']) for (let i = 0; i < 30; i++) {
      addMemory(data, `${type}-${i}`, { type, trustState: 'pinned' });
    }
    const result = await new ContextBuilderService(prisma as any).preview('project-1', { purpose: 'generate_chapter', chapterId: 'chapter-1' });
    assert.equal(result.payload.memory.facts.length, 12);
    assert.equal(result.payload.memory.threads.length, 8);
    assert.equal(result.payload.memory.secrets.povKnown.length + result.payload.memory.secrets.povUnawareGuard.length, 8);
    assert.equal(result.payload.memory.sourceRefs.length, 28);
    totals.push({ count, calls, total: Object.values(calls).reduce((a, b) => a + b, 0) });
  }
  assert.deepEqual(totals[0].calls, totals[1].calls);
  assert.deepEqual(totals[1].calls, totals[2].calls);
  console.log('MEM-3.2 actual Prisma budgets', JSON.stringify(totals));
});

test('MEM-3.2 real Context and generation prepare preserve memory refs and user guard across writing planning and partial edits', async () => {
  const { prisma, data } = createPrismaStub();
  addMemory(data, 'secret', { type: 'secret', trustState: 'pinned', readerKnows: true });
  addMemory(data, 'excluded', { trustState: 'pinned' });
  data.scenes[1].currentVersionId = 'body';
  data.sceneVersions.push({ id: 'body', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-2',
    content: '开门之前先听脚步', deletedAt: null });
  const builder = new ContextBuilderService(prisma as any);
  const inputs: AnyRecord[] = [];
  const execution = {
    execute: async (input: AnyRecord) => { inputs.push(input); return input; },
    start: async (input: AnyRecord) => { inputs.push(input); return { taskId: 'task', created: true }; },
  };
  const writing = new SceneWritingGenerationService(builder, new AiDraftsService(prisma as any), execution as any);
  const planning = new PlanningGenerationService(builder, new AiDraftsService(prisma as any), execution as any);
  for (const streaming of [false, true]) {
    await writing.generateChapterScenes('project-1', { chapterId: 'chapter-1', excludedMemoryIds: [' excluded '] }, streaming as true);
    await writing.generateScenePlan('project-1', { sceneId: 'scene-2', excludedMemoryIds: ['excluded'] }, streaming as true);
    await writing.generateSceneVersion('project-1', { sceneId: 'scene-2', excludedMemoryIds: ['excluded'] }, streaming as true);
    await writing.generateChapterVersion('project-1', { chapterId: 'chapter-1', mode: 'draft', excludedMemoryIds: ['excluded'] }, streaming as true);
    await planning.generateChapterPlan('project-1', { planId: 'chapter-plan-confirmed', excludedMemoryIds: ['excluded'] }, streaming as true);
    for (const mode of ['continue', 'rewrite_selection', 'expand_selection', 'condense_selection'] as const) {
      await writing.partialEditSceneVersion('project-1', {
        sceneId: 'scene-2', excludedMemoryIds: [' excluded ', 'excluded'], mode,
        selection: { baseVersionId: 'body', startOffset: 0, endOffset: mode === 'continue' ? 0 : 2,
          selectedText: mode === 'continue' ? '' : '开门' },
      }, streaming as true);
    }
  }
  const previews = await Promise.all([
    writing.previewChapterScenes('project-1', { chapterId: 'chapter-1', excludedMemoryIds: ['excluded'] }),
    writing.previewScenePlan('project-1', { sceneId: 'scene-2', excludedMemoryIds: ['excluded'] }),
    writing.previewSceneVersion('project-1', { sceneId: 'scene-2', excludedMemoryIds: ['excluded'] }),
    writing.previewChapterVersion('project-1', { chapterId: 'chapter-1', mode: 'draft', excludedMemoryIds: ['excluded'] }),
    planning.previewChapterPlan('project-1', { planId: 'chapter-plan-confirmed', excludedMemoryIds: ['excluded'] }),
  ]);
  for (const context of [...previews, ...inputs.map(input => input.context)]) {
    assert.deepEqual(context.payload.memory.facts, []);
    assert.equal(context.payload.memory.secrets.povUnawareGuard[0].id, 'secret');
    assert.deepEqual(context.sourceRefs.filter((ref: AnyRecord) => ref.type === 'memory_record'),
      context.payload.memory.sourceRefs);
    assert.equal(context.tokenEstimate, Math.ceil(JSON.stringify(context.payload).length / 4));
  }
  const identities = new Map<string, string>();
  for (const input of inputs) {
    assert.deepEqual(input.payload.memory, input.context.payload.memory);
    assert.match(input.messages[1].content, /当前视角人物尚不知道以下秘密，禁止在心理活动或台词中泄露/);
    assert.match(input.messages[1].content, /POV 未知秘密护栏（不得写成视角人物已知）/);
    assert.doesNotMatch(input.messages[0].content, /记忆secret|内容secret/);
    if (identities.has(input.intent)) assert.equal(input.messages[0].content, identities.get(input.intent));
    identities.set(input.intent, input.messages[0].content);
    if (input.intent === 'scene_partial_edit') assert.equal(input.messages[0].content, scenePartialEditMessages({})[0].content);
  }
});

for (const purpose of ['generate_scene', 'generate_scene_plan'] as const) {
  test(`MEM-1.1 ${purpose} uses adjacent scene active tail and preserves early volume continuity`, async () => {
    const { prisma, data, calls } = createPrismaStub();
    data.scenes[0].currentVersionId = 'previous-body';
    data.sceneVersions.push({ id: 'previous-body', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-1',
      content: '中'.repeat(3000), deletedAt: null, createdAt: new Date(1), changeSummary: '上一场正文' });
    const result = await new ContextBuilderService(prisma as any).preview('project-1', { purpose, sceneId: 'scene-2' });
    assert.deepEqual(result.payload.continuity, { earlierVolumeSummaries: [], previousSceneTailText: '中'.repeat(500),
      previousSceneTailSource: { chapterId: 'chapter-1', sceneId: 'scene-1', sceneVersionId: 'previous-body', crossChapter: false } });
    assert.deepEqual(result.sourceRefs.find((ref) => ref.id === 'previous-body'), { type: 'scene_version', id: 'previous-body', label: '上一场正文' });
    assert.equal(calls['scenes.aggregate'], 1);
    assert.ok(!JSON.stringify(result.payload).includes('中'.repeat(501)));
    assert.equal(purpose === 'generate_scene_plan' ? calls['scene-version.findFirst'] ?? 0 : 0, 0);
  });
}

for (const dto of [{ purpose: 'generate_scene', sceneId: 'scene-1' }, { purpose: 'generate_scene_plan', sceneId: 'scene-1' },
  { purpose: 'generate_chapter', chapterId: 'chapter-1' }, { purpose: 'generate_chapter_scenes', chapterId: 'chapter-1' }] as const) {
  test(`MEM-1.1 ${dto.purpose} cross chapter tail confirmed handoff fallback missing and hot cold snapshot`, async () => {
    const { prisma, data, calls } = createPrismaStub();
    data.chapters[0].createdAt = new Date(1);
    data.chapters[1].createdAt = new Date(2);
    data.chapters[0].currentVersionId = 'chapter-tail';
    data.chapterVersions.push({ id: 'chapter-tail', chapterId: 'chapter-0', content: '章'.repeat(3000), createdAt: new Date(1) });
    data.scenes.push({ id: 'last', projectId: 'project-1', chapterId: 'chapter-0', orderIndex: 5, createdAt: new Date(1),
      currentVersionId: 'last-body', deletedAt: null, canonStatus: 'confirmed' });
    const body = { id: 'last-body', projectId: 'project-1', chapterId: 'chapter-0', sceneId: 'last', content: '尾'.repeat(3000),
      createdAt: new Date(2), deletedAt: null as Date | null };
    data.sceneVersions.push(body);
    const handoff = { id: 'last-handoff', projectId: 'project-1', chapterId: 'chapter-0', sceneId: 'last', sceneVersionId: 'old',
      nextSceneMust: ['承接尾声'], canonStatus: 'confirmed', createdAt: new Date(3), updatedAt: new Date(3), deletedAt: null as Date | null };
    data.sceneHandoffs.push(handoff, { ...handoff, id: 'draft-h', canonStatus: 'draft', createdAt: new Date(9) },
      { ...handoff, id: 'foreign-h', projectId: 'project-2', createdAt: new Date(9) },
      { ...handoff, id: 'deleted-h', deletedAt: new Date(1), createdAt: new Date(9) });
    const builder = new ContextBuilderService(prisma as any);
    let result = await builder.preview('project-1', dto);
    assert.deepEqual(result.payload.continuity.previousSceneTailSource,
      { chapterId: 'chapter-0', sceneId: 'last', sceneVersionId: 'last-body', crossChapter: true });
    assert.equal(result.payload.continuity.previousSceneTailText, '尾'.repeat(500));
    assert.deepEqual(result.payload.continuity.crossChapterHandoff, [{ id: 'last-handoff', chapterId: 'chapter-0', sceneId: 'last',
      nextSceneMust: ['承接尾声'], canonStatus: 'confirmed', stale: true }]);
    assert.deepEqual(result.sourceRefs.filter((ref) => ['last-body', 'last-handoff'].includes(ref.id)),
      [{ type: 'scene_version', id: 'last-body', label: '上一章末场 last 正文' },
        { type: 'scene_handoff', id: 'last-handoff', label: '上一章末场 last 交接', stale: true }]);
    assert.deepEqual(result.payload.continuity.earlierVolumeSummaries, []);
    for (const mutate of [
      () => { body.content = '改'.repeat(3000); },
      () => { handoff.sceneVersionId = 'last-body'; },
      () => { body.deletedAt = new Date(1); },
      () => { data.chapterVersions[0].content = '新章'.repeat(1500); },
      () => { data.chapters[0].status = 'archived'; },
    ]) {
      mutate();
      const before = { ...calls };
      const hot = await builder.preview('project-1', dto);
      assert.equal(calls['scenes.aggregate'] - (before['scenes.aggregate'] ?? 0), 1);
      const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
      const snapshot = await builder.createSnapshot('project-1', dto);
      assert.deepEqual(hot, cold);
      assert.deepEqual(snapshot.payload, cold.payload);
      assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
      assert.equal(snapshot.tokenEstimate, cold.tokenEstimate);
      result = hot;
      if (body.deletedAt && data.chapters[0].status !== 'archived') {
        assert.deepEqual(hot.payload.continuity.previousSceneTailSource,
          { chapterId: 'chapter-0', chapterVersionId: 'chapter-tail', crossChapter: true });
        assert.equal(hot.payload.continuity.crossChapterHandoff[0].id, 'last-handoff');
        assert.ok(!hot.sourceRefs.some((ref) => ref.id === 'last-body'));
      }
    }
    assert.equal(result.payload.continuity.previousSceneTailMissing, true);
    assert.deepEqual(result.payload.continuity.crossChapterHandoff, []);
    assert.equal(Object.hasOwn(result.payload.continuity, 'previousSceneTailText'), false);
  });
}

for (const purpose of ['generate_scene', 'generate_scene_plan'] as const) {
  test(`MEM-1.1 ${purpose} adjacent same-order scene cannot skip missing body and cache observes switches reorder and scope`, async () => {
    const { prisma, data, calls } = createPrismaStub();
    data.chapters[1].createdAt = new Date(2);
    data.chapters[0].createdAt = new Date(1);
    data.chapters[0].currentVersionId = 'cross-body';
    data.chapterVersions.push({ id: 'cross-body', chapterId: 'chapter-0', content: '跨章不应越过相邻空场', createdAt: new Date(1) });
    data.scenes[0].createdAt = new Date(1);
    data.scenes[1].createdAt = new Date(1);
    data.scenes[1].orderIndex = 0;
    data.scenes[0].currentVersionId = 'v1';
    data.scenes[1].currentVersionId = 'current-v';
    const version = { id: 'v1', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-1',
      content: '😀'.repeat(3000), deletedAt: null as Date | null, createdAt: new Date(1) };
    data.sceneVersions.push(version, { ...version, id: 'current-v', sceneId: 'scene-2', content: '当前场不能当作前场' },
      { ...version, id: 'inactive', content: '未激活候选不能替代' });
    const builder = new ContextBuilderService(prisma as any);
    const dto = { purpose, sceneId: 'scene-2' };
    const validate = async () => {
      const before = { ...calls };
      const hot = await builder.preview('project-1', dto);
      assert.equal(calls['scenes.aggregate'] - (before['scenes.aggregate'] ?? 0), 1);
      assert.equal(calls['scene-version.findMany'] ?? 0, 0);
      assert.equal(calls['scene-version.findFirst'] - (before['scene-version.findFirst'] ?? 0) || 0, purpose === 'generate_scene' ? 1 : 0);
      const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
      const snapshot = await builder.createSnapshot('project-1', dto);
      assert.deepEqual(hot, cold);
      assert.deepEqual(snapshot.payload, cold.payload);
      assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
      assert.equal(snapshot.tokenEstimate, cold.tokenEstimate);
      return hot;
    };
    let result = await validate();
    assert.equal(result.payload.continuity.previousSceneTailText, '😀'.repeat(500));
    version.content = '同ID编辑';
    assert.equal((await validate()).payload.continuity.previousSceneTailText, '同ID编辑');
    data.scenes[0].currentVersionId = 'inactive';
    assert.equal((await validate()).payload.continuity.previousSceneTailSource.sceneVersionId, 'inactive');
    for (const change of [{ deletedAt: new Date(1) }, { deletedAt: null, projectId: 'project-2' },
      { projectId: 'project-1', chapterId: 'wrong' }, { chapterId: 'chapter-1', sceneId: 'scene-2' }]) {
      Object.assign(data.sceneVersions[2], change);
      result = await validate();
      assert.equal(result.payload.continuity.previousSceneTailMissing, true);
      assert.equal(result.payload.continuity.previousSceneTailText, undefined);
      assert.equal(result.payload.continuity.crossChapterHandoff, undefined);
      assert.ok(!result.sourceRefs.some((ref) => ref.id === 'cross-body' || ref.id === 'inactive'));
    }
    data.scenes[0].orderIndex = 1;
    result = await validate();
    assert.equal(result.payload.continuity.previousSceneTailText, '跨章不应越过相邻空场');
    assert.equal(result.payload.continuity.previousSceneTailSource.chapterVersionId, 'cross-body');
    data.scenes[0].orderIndex = 0;
    data.scenes[0].currentVersionId = null;
    result = await validate();
    assert.equal(result.payload.continuity.previousSceneTailMissing, true);
    assert.equal(result.payload.continuity.previousSceneTailSource, undefined);
    data.scenes[0].canonStatus = 'archived';
    result = await validate();
    assert.equal(result.payload.continuity.previousSceneTailSource.crossChapter, true);
    if (purpose === 'generate_scene_plan') assert.equal(result.payload.currentVersion, undefined);
  });
}

for (const dto of [{ purpose: 'generate_scene', sceneId: 'scene-1' }, { purpose: 'generate_scene_plan', sceneId: 'scene-1' },
  { purpose: 'generate_chapter', chapterId: 'chapter-1' }, { purpose: 'generate_chapter_scenes', chapterId: 'chapter-1' }] as const) {
  test(`MEM-1.1 ${dto.purpose} first chapter missing safely and boundary queries remain bounded`, async () => {
    const { prisma, data, calls } = createPrismaStub();
    data.chapters.splice(0, 1);
    data.chapters[0].createdAt = new Date(1);
    const result = await new ContextBuilderService(prisma as any).preview('project-1', dto);
    assert.deepEqual(result.payload.continuity,
      { earlierVolumeSummaries: [], crossChapterHandoff: [], previousSceneTailMissing: true });
    assert.equal(calls['chapter.findMany'], dto.purpose.startsWith('generate_scene') ? 2 : 1,
      'scene requests retain their existing previous-summary query plus one strict predecessor query');
    assert.equal(calls['scene.findMany'] ?? 0, 0);
    assert.equal(calls['scene-handoff.findMany'] ?? 0, 0);
    assert.equal(calls['scenes.aggregate'], 1);
  });
}

test('MEM-1.1 cross boundary cache observes chapter tie reorder and last scene scope while handoff survives missing text', async () => {
  const { prisma, data, calls } = createPrismaStub();
  data.chapters[0].createdAt = new Date(1);
  data.chapters[1].createdAt = new Date(3);
  data.chapters.push({ ...data.chapters[0], id: 'chapter-tie', orderIndex: 1, createdAt: new Date(2), currentVersionId: 'tie-v' });
  data.chapterVersions.push({ id: 'tie-v', chapterId: 'chapter-tie', content: '严格同序前驱', createdAt: new Date(1) });
  const scope = { projectId: 'project-1', chapterId: 'chapter-0', deletedAt: null, canonStatus: 'confirmed' };
  data.scenes.push({ ...scope, id: 'last', orderIndex: 9, createdAt: new Date(1), currentVersionId: 'last-v' },
    { ...scope, id: 'z', orderIndex: 9, createdAt: new Date(1), currentVersionId: 'z-v' },
    { ...scope, id: 'future-archived', orderIndex: 10, canonStatus: 'archived' },
    { ...scope, id: 'future-deleted', orderIndex: 10, deletedAt: new Date(1) },
    { ...scope, id: 'future-foreign', orderIndex: 10, projectId: 'project-2' });
  data.sceneVersions.push({ ...scope, id: 'last-v', sceneId: 'last', content: '末场正文', createdAt: new Date(1) },
    { ...scope, id: 'z-v', sceneId: 'z', content: '同序ID末场正文', createdAt: new Date(1) });
  const handoff = { ...scope, id: 'h-z', sceneId: 'z', sceneVersionId: 'z-v', nextSceneMust: ['原交接'],
    createdAt: new Date(1), updatedAt: new Date(2) };
  data.sceneHandoffs.push(handoff);
  const builder = new ContextBuilderService(prisma as any);
  const dto = { purpose: 'generate_chapter_scenes' as const, chapterId: 'chapter-1' };
  const validate = async () => {
    const before = { ...calls };
    const hot = await builder.preview('project-1', dto);
    assert.equal(calls['scenes.aggregate'] - (before['scenes.aggregate'] ?? 0), 1);
    assert.equal(calls['chapter.findMany'] - (before['chapter.findMany'] ?? 0), 1);
    assert.ok(calls['scene.findMany'] - (before['scene.findMany'] ?? 0) <= 1);
    assert.ok((calls['scene-handoff.findMany'] ?? 0) - (before['scene-handoff.findMany'] ?? 0) <= 1);
    const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
    const snapshot = await builder.createSnapshot('project-1', dto);
    assert.deepEqual(hot, cold);
    assert.deepEqual(snapshot.payload, cold.payload);
    assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
    assert.equal(snapshot.tokenEstimate, cold.tokenEstimate);
    return hot;
  };
  assert.equal((await validate()).payload.continuity.previousSceneTailText, '严格同序前驱');
  data.chapters[3].orderIndex = 2;
  assert.equal((await validate()).payload.continuity.previousSceneTailText, '同序ID末场正文');
  handoff.nextSceneMust = ['同ID修改交接'];
  assert.deepEqual((await validate()).payload.continuity.crossChapterHandoff[0].nextSceneMust, ['同ID修改交接']);
  data.sceneVersions[1].content = '新末场正文';
  assert.equal((await validate()).payload.continuity.previousSceneTailText, '新末场正文');
  data.sceneVersions.push({ ...data.sceneVersions[1], id: 'switched', content: '切换版末场' });
  data.scenes.find((row) => row.id === 'z')!.currentVersionId = 'switched';
  assert.equal((await validate()).payload.continuity.crossChapterHandoff[0].stale, true);
  data.sceneVersions[2].content = ' \n';
  let result = await validate();
  assert.equal(result.payload.continuity.previousSceneTailMissing, true);
  assert.equal(result.payload.continuity.crossChapterHandoff[0].id, 'h-z');
  assert.ok(!result.sourceRefs.some((ref) => ref.id === 'switched'));
  data.scenes.find((row) => row.id === 'z')!.orderIndex = 8;
  assert.equal((await validate()).payload.continuity.previousSceneTailText, '末场正文');
  data.scenes.find((row) => row.id === 'last')!.projectId = 'project-2';
  result = await validate();
  assert.equal(result.payload.continuity.previousSceneTailMissing, true);
  handoff.canonStatus = 'draft';
  assert.deepEqual((await validate()).payload.continuity.crossChapterHandoff, []);
  data.chapters[0].deletedAt = new Date(1);
  result = await validate();
  assert.equal(result.payload.continuity.previousSceneTailMissing, true);
  assert.deepEqual(result.payload.continuity.crossChapterHandoff, []);
  data.projects[0].deletedAt = new Date(1);
  await assert.rejects(builder.preview('project-1', dto), NotFoundException);
});

test('MEM-1.1 current scene count does not multiply previous chapter tail owner queries', async () => {
  const measurements: AnyRecord[] = [];
  for (const count of [1, 10, 100]) {
    const { prisma, data, calls } = createPrismaStub();
    data.chapters[0].createdAt = new Date(1);
    data.chapters[1].createdAt = new Date(2);
    data.scenes.splice(0);
    for (let index = 0; index < count; index++) data.scenes.push({
      id: `current-${index}`, projectId: 'project-1', chapterId: 'chapter-1', orderIndex: index,
      createdAt: new Date(1), deletedAt: null, canonStatus: 'confirmed',
    });
    data.scenes.push({ id: 'previous-last', projectId: 'project-1', chapterId: 'chapter-0', orderIndex: 0,
      currentVersionId: 'previous-last-v', createdAt: new Date(1), deletedAt: null, canonStatus: 'confirmed' });
    data.sceneVersions.push({ id: 'previous-last-v', projectId: 'project-1', chapterId: 'chapter-0', sceneId: 'previous-last',
      content: '尾'.repeat(3000), createdAt: new Date(1), deletedAt: null });
    const builder = new ContextBuilderService(prisma as any);
    const dto = { purpose: 'generate_chapter_scenes' as const, chapterId: 'chapter-1' };
    for (let request = 0; request < 2; request++) {
      const before = { ...calls };
      const result = await builder.preview('project-1', dto);
      const delta = Object.fromEntries(['scenes.aggregate', 'chapter.findMany', 'scene.findMany',
        'scene-version.findFirst', 'scene-handoff.findMany'].map((key) => [key, (calls[key] ?? 0) - (before[key] ?? 0)]));
      assert.deepEqual(delta, { 'scenes.aggregate': 1, 'chapter.findMany': 1, 'scene.findMany': 1,
        'scene-version.findFirst': 1, 'scene-handoff.findMany': 1 });
      assert.equal(result.payload.existingScenes.length, count);
      assert.equal(result.payload.continuity.previousSceneTailText.length, 500);
      assert.ok(!JSON.stringify(result.payload).includes('尾'.repeat(501)));
      measurements.push({ count, request, ...delta });
    }
  }
  console.log('MEM-1.1 bounded owner request budgets', measurements);
});

test('Q2-2 low importance alias in a loaded scene plan outranks unrelated top characters', async () => {
  const { prisma, data } = createPrismaStub();
  for (let index = 0; index < 110; index++) data.characters.push({
    id: `extra-${index}`, projectId: 'project-1', name: `无关人物${index}`,
    importance: 100 + index, canonStatus: 'confirmed', deletedAt: null,
  });
  data.characters.push({ id: 'keeper', projectId: 'project-1', name: '守门人',
    aliases: ['灰衣客'], importance: 0, canonStatus: 'confirmed', deletedAt: null });
  data.scenePlans[1].constraints = { beats: [{ action: '灰衣客递出钥匙' }] };
  const built = await new ContextBuilderService(prisma as any).preview('project-1', { purpose: 'generate_scene', sceneId: 'scene-2' });
  assert.deepEqual(built.payload.assets.characters.slice(0, 2).map((row: AnyRecord) => row.id), ['character-1', 'keeper']);
  assert.equal(built.payload.assets.characters.length, 8);
  assert.ok(hasSourceRef(built, 'character', 'keeper'));
});

const focusedCaps = { characters: 8, locations: 5, worldRules: 8, factions: 4, storyItems: 6, abilities: 6, species: 3, worldItems: 4 };
const focusedTypes = { characters: 'character', locations: 'location', worldRules: 'world_rule', factions: 'faction',
  storyItems: 'story_item', abilities: 'ability', species: 'species', worldItems: 'world_item' };

test('Q2-2 all caps fill without duplicates and WorldRule title/hard candidates preserve plan priority', async () => {
  const { prisma, data } = createPrismaStub();
  const worldItems: AnyRecord[] = [];
  prisma.worldItem.findMany = async ({ take }: AnyRecord = {}) => worldItems.slice(0, take);
  for (const [kind, cap] of Object.entries(focusedCaps)) {
    const rows: AnyRecord[] = kind === 'worldItems' ? worldItems : data[kind as keyof typeof data] as AnyRecord[];
    for (let index = 0; index < 20; index++) rows.push({
      id: `${kind}-top-${index}`, projectId: 'project-1',
      name: `无关${kind}${index}`, title: `无关${kind}${index}`, importance: 200 - index,
      canonStatus: 'confirmed', deletedAt: null,
    });
    if (kind !== 'worldItems') {
      rows.push({ id: `${kind}-mention`, projectId: 'project-1', name: `本场${kind}`, title: `本场${kind}`,
        aliases: [`别称${kind}`], importance: 0, canonStatus: 'confirmed', deletedAt: null });
    }
    assert.ok(cap < rows.length);
  }
  data.worldRules.push({ id: 'hard-mention', projectId: 'project-1', title: '硬性律法', isHardRule: true,
    importance: 0, canonStatus: 'confirmed', deletedAt: null });
  data.worldRules[1].isHardRule = true;
  data.scenePlans[1].outline = '硬性律法 本场worldRules ' + Object.keys(focusedCaps).map((kind) => `别称${kind}`).join(' ');
  data.characterStates.push({ id: 'seven-category-state', projectId: 'project-1', characterId: 'characters-mention',
    chapterId: 'chapter-0', orderIndex: 0, physicalState: '召回后状态', updatedAt: new Date('2026-01-01') });
  const result = await new ContextBuilderService(prisma as any).preview('project-1', { purpose: 'generate_scene', sceneId: 'scene-2' });
  for (const [kind, cap] of Object.entries(focusedCaps)) {
    const rows = result.payload.assets[kind] as AnyRecord[];
    assert.equal(rows.length, cap, kind);
    assert.equal(new Set(rows.map((row) => row.id)).size, cap, kind);
    if (kind !== 'worldItems') assert.ok(rows.some((row) => row.id === `${kind}-mention`), kind);
    assert.deepEqual(new Set(result.sourceRefs.filter((ref) => ref.type === focusedTypes[kind as keyof typeof focusedTypes]).map((ref) => ref.id)),
      new Set(rows.map((row) => row.id)), kind);
  }
  assert.deepEqual(result.payload.assets.worldRules.slice(0, 3).map((row: AnyRecord) => row.id),
    ['hard-mention', 'worldRules-mention', 'worldRules-top-0']);
  assert.equal(result.payload.assets.worldRules[0].title, '硬性律法');
  assert.equal(Object.hasOwn(result.payload.assets.worldRules[0], 'name'), false);
  assert.equal(result.payload.assets.characters.find((row: AnyRecord) => row.id === 'characters-mention').stateAsOfChapter.physicalState, '召回后状态');
});

for (const kind of ['factions', 'species', 'worldRules', 'abilities', 'storyItems'] as const) {
  test(`Q2-2 Track C ${kind} excludes draft archived deleted foreign hits from assets refs and relationship inputs`, async () => {
    const { prisma, data } = createPrismaStub();
    const rows = data[kind];
    for (const state of ['draft', 'archived', 'deleted', 'foreign']) rows.push({
      id: `${kind}-${state}`, projectId: state === 'foreign' ? 'project-2' : 'project-1',
      name: `命中${state}`, title: `命中${state}`, aliases: [`别名${state}`], importance: 500,
      canonStatus: ['draft', 'archived'].includes(state) ? state : 'confirmed',
      deletedAt: state === 'deleted' ? new Date() : null,
    });
    rows.push({ id: `${kind}-good`, projectId: 'project-1', name: '真实资料', title: '真实资料',
      aliases: ['真实别名'], importance: 0, canonStatus: 'confirmed', deletedAt: null });
    data.scenePlans[1].outline = '命中draft 命中archived 命中deleted 命中foreign 真实资料 真实别名';
    const builder = new ContextBuilderService(prisma as any);
    const queried: string[] = [];
    const owner = (builder as any).relationships as RelationshipsService;
    const original = owner.listConfirmedForContextByEntities.bind(owner);
    owner.listConfirmedForContextByEntities = (projectId, ids, take) => { queried.push(...ids); return original(projectId, ids, take); };
    const result = await builder.preview('project-1', { purpose: 'generate_scene_plan', sceneId: 'scene-2' });
    assert.ok(result.payload.assets[kind].some((row: AnyRecord) => row.id === `${kind}-good`));
    assert.ok(queried.includes(`${kind}-good`));
    for (const state of ['draft', 'archived', 'deleted', 'foreign']) {
      assert.ok(!result.payload.assets[kind].some((row: AnyRecord) => row.id === `${kind}-${state}`));
      assert.ok(!result.sourceRefs.some((ref) => ref.id === `${kind}-${state}`));
      assert.ok(!queried.includes(`${kind}-${state}`));
    }
    const good = rows.find((row) => row.id === `${kind}-good`)!;
    for (const changes of [{ canonStatus: 'draft' }, { canonStatus: 'archived' },
      { canonStatus: 'confirmed', deletedAt: new Date() }, { deletedAt: null, projectId: 'project-2' },
      { projectId: 'project-1', name: '新名', title: '新名', aliases: ['新别名'] }]) {
      Object.assign(good, changes);
      const dto = { purpose: 'generate_scene_plan' as const, sceneId: 'scene-2' };
      const hot = await builder.preview('project-1', dto);
      const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
      assert.deepEqual(hot, cold);
      const snapshot = await builder.createSnapshot('project-1', dto);
      assert.deepEqual(snapshot.payload, cold.payload);
      assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
    }
  });
}

test('Q2-2 explicit single-character binding remains valid while unconfirmed binding cannot bypass assets via related', async () => {
  const { prisma, data } = createPrismaStub();
  data.characters[0].name = '林';
  data.characters[0].importance = 0;
  data.scenePlans[1].outline = '林一';
  const builder = new ContextBuilderService(prisma as any);
  const dto = { purpose: 'generate_scene' as const, sceneId: 'scene-2', userGuidance: '保留作者目标' };
  const first = await builder.preview('project-1', dto);
  assert.equal(first.payload.assets.characters[0].id, 'character-1');
  assert.equal(first.payload.related.povCharacter.name, '林');
  data.characters[0].canonStatus = 'draft';
  const result = await builder.preview('project-1', dto);
  assert.ok(!result.payload.assets.characters.some((row: AnyRecord) => row.id === 'character-1'));
  assert.equal(result.payload.related.povCharacter, undefined);
  assert.ok(!result.sourceRefs.some((ref) => ref.type === 'character' && ref.id === 'character-1'));
  assert.equal(result.payload.userGuidance, '保留作者目标');
});

for (const dto of [
  { purpose: 'generate_scene', sceneId: 'scene-2' }, { purpose: 'generate_scene_plan', sceneId: 'scene-2' },
  { purpose: 'generate_chapter', chapterId: 'chapter-1' }, { purpose: 'generate_chapter_scenes', chapterId: 'chapter-1' },
  { purpose: 'generate_chapter_plan', planId: 'chapter-plan-confirmed' },
] as const) {
  test(`Q2-2 ${dto.purpose} scans actual plans handoff and guidance and invalidates same-ID identities details and canon`, async () => {
    const { prisma, data, calls } = createPrismaStub();
    for (let index = 0; index < 10; index++) data.characters.push({
      id: `filler-${index}`, projectId: 'project-1', name: `填充角色${index}`,
      importance: 100, canonStatus: 'confirmed', deletedAt: null,
    });
    data.chapterPlans[1].volumeId = 'volume-1';
    for (const [id, alias] of [['scene-hit', '场景别名'], ['chapter-hit', '章纲别名'], ['handoff-hit', '交接别名'], ['guidance-hit', '指导别名']]) {
      data.characters.push({ id, projectId: 'project-1', name: `真实${id}`, aliases: [alias],
        importance: 0, canonStatus: 'confirmed', deletedAt: null });
    }
    data.scenePlans[1].consequence = '场景别名作出选择';
    data.chapterPlans[1].goal = '章纲别名进入战场';
    data.sceneHandoffs[0].nextSceneMust = ['交接别名赶来'];
    data.relationships.push({ id: 'alias-relationship', projectId: 'project-1', sourceType: 'character', sourceId: 'scene-hit',
      targetType: 'character', targetId: 'character-1', relationType: '同伴', canonStatus: 'confirmed',
      isCurrent: true, importance: 1, deletedAt: null });
    const input = { ...dto, userGuidance: '指导别名应出场' };
    const builder = new ContextBuilderService(prisma as any);
    const initial = await builder.preview('project-1', input);
    for (const id of ['scene-hit', 'chapter-hit', 'handoff-hit', 'guidance-hit']) {
      assert.ok(initial.payload.assets.characters.some((row: AnyRecord) => row.id === id), `${dto.purpose} ${id}`);
      assert.ok(hasSourceRef(initial, 'character', id));
    }
    assert.ok(hasSourceRef(initial, 'relationship', 'alias-relationship'));
    const current = async () => {
      const before = { ...calls };
      const hot = await builder.preview('project-1', input);
      assert.ok(calls['character.findMany'] - (before['character.findMany'] ?? 0) <= 5,
        'one directory, one selected batch, one top batch and at most two disjoint relationship endpoint batches');
      assert.equal(calls['scenes.aggregate'] - (before['scenes.aggregate'] ?? 0), 1);
      const cold = await new ContextBuilderService(prisma as any).preview('project-1', input);
      assert.deepEqual(hot, cold);
      const snapshot = await builder.createSnapshot('project-1', input);
      assert.deepEqual(snapshot.payload, cold.payload);
      assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
      return hot;
    };
    await current();
    const hit = data.characters.find((row) => row.id === 'scene-hit')!;
    hit.aliases = ['另一个别名'];
    assert.ok(!(await current()).payload.assets.characters.some((row: AnyRecord) => row.id === 'scene-hit'));
    hit.aliases = ['场景别名'];
    hit.description = '同 ID 新资料';
    assert.equal((await current()).payload.assets.characters.find((row: AnyRecord) => row.id === hit.id).description, '同 ID 新资料');
    hit.canonStatus = 'archived';
    assert.ok(!(await current()).sourceRefs.some((ref) => ref.id === hit.id || ref.id === 'alias-relationship'));
    hit.canonStatus = 'confirmed';
    hit.deletedAt = new Date();
    await current();
    hit.deletedAt = null;
    hit.name = '更新姓名';
    assert.equal((await current()).payload.assets.characters.find((row: AnyRecord) => row.id === hit.id).name, '更新姓名');
    data.scenePlans[1].consequence = '不再点名';
    await current();
    data.sceneHandoffs[0].nextSceneMust = ['新的交接目标'];
    await current();
  });
}

test('Q2-2 each actual scene-plan field and chapter target field triggers low-importance recall after loading', async () => {
  const sceneFields = ['title', 'goal', 'outline', 'conflict', 'choice', 'consequence', 'constraints'] as const;
  for (const field of sceneFields) {
    for (const purpose of ['generate_scene', 'generate_scene_plan', 'generate_chapter', 'generate_chapter_scenes'] as const) {
      const { prisma, data } = createPrismaStub();
      for (let index = 0; index < 10; index++) data.characters.push({
        id: `unrelated-${index}`, projectId: 'project-1', name: `路人${index}`,
        importance: 90, canonStatus: 'confirmed', deletedAt: null,
      });
      data.characters.push({ id: 'field-hit', projectId: 'project-1', name: '守城人', aliases: ['银面客'],
        importance: 0, canonStatus: 'confirmed', deletedAt: null });
      data.scenePlans[1][field] = field === 'constraints' ? { beats: [{ goal: '银面客现身' }] } : '银面客现身';
      const built = await new ContextBuilderService(prisma as any).preview('project-1', {
        purpose, ...(purpose.startsWith('generate_scene') ? { sceneId: 'scene-2' } : { chapterId: 'chapter-1' }),
      });
      assert.ok(built.payload.assets.characters.some((row: AnyRecord) => row.id === 'field-hit'), `${purpose} ${field}`);
    }
  }
  for (const field of ['title', 'goal', 'outline']) {
    const { prisma, data } = createPrismaStub();
    data.characters.push({ id: 'target-hit', projectId: 'project-1', name: '隐士', aliases: ['青衫客'],
      importance: 0, canonStatus: 'confirmed', deletedAt: null });
    data.chapterPlans[1][field] = '青衫客离开';
    const built = await new ContextBuilderService(prisma as any).preview('project-1', {
      purpose: 'generate_chapter_plan', planId: 'chapter-plan-confirmed',
    });
    assert.ok(built.payload.assets.characters.some((row: AnyRecord) => row.id === 'target-hit'), field);
  }
});

test('Q2-2 capped-out confirmed aliases do not seed relationships and top ranking/hard edits invalidate cached results', async () => {
  const { prisma, data } = createPrismaStub();
  const aliases = [];
  for (let index = 0; index < 12; index++) {
    aliases.push(`配角别名${index}号`);
    data.characters.push({ id: `mentioned-${index}`, projectId: 'project-1', name: `人物${index}`,
      aliases: [aliases[index]], importance: 0, canonStatus: 'confirmed', deletedAt: null });
  }
  data.scenePlans[1].outline = aliases.join(' ');
  const builder = new ContextBuilderService(prisma as any);
  let relationshipIds: readonly string[] = [];
  let stateIds: readonly string[] = [];
  (builder as any).relationships.listConfirmedForContextByEntities = async (_project: string, ids: string[]) => { relationshipIds = ids; return []; };
  (builder as any).characters.listLatestStatesAsOfChapterForContext = async (_project: string, ids: string[]) => { stateIds = ids; return []; };
  const dto = { purpose: 'generate_scene' as const, sceneId: 'scene-2' };
  const first = await builder.preview('project-1', dto);
  assert.equal(first.payload.assets.characters.length, 8);
  for (let index = 7; index < 12; index++) {
    assert.ok(!relationshipIds.includes(`mentioned-${index}`));
    assert.ok(!stateIds.includes(`mentioned-${index}`), 'capped-out aliases must not enter the state batch');
    assert.ok(!first.sourceRefs.some((ref) => ref.id === `mentioned-${index}`));
  }
  const world = { id: 'new-world', projectId: 'project-1', title: '新规则', importance: 0,
    isHardRule: false, canonStatus: 'confirmed', deletedAt: null };
  for (let index = 0; index < 10; index++) data.worldRules.push({
    id: `top-world-${index}`, projectId: 'project-1', title: `普通规则${index}`,
    importance: 50 - index, canonStatus: 'confirmed', deletedAt: null,
  });
  data.worldRules.push(world);
  assert.ok(!(await builder.preview('project-1', dto)).payload.assets.worldRules.some((row: AnyRecord) => row.id === world.id));
  for (const changes of [
    { title: '改名规则' }, { importance: 100 }, { isHardRule: true }, { canonStatus: 'draft' },
    { canonStatus: 'confirmed', deletedAt: new Date() }, { deletedAt: null },
  ]) {
    Object.assign(world, changes);
    const hot = await builder.preview('project-1', dto);
    const coldBuilder = new ContextBuilderService(prisma as any);
    (coldBuilder as any).relationships.listConfirmedForContextByEntities = async () => [];
    assert.deepEqual(hot, await coldBuilder.preview('project-1', dto));
    if (changes.importance === 100) assert.equal(hot.payload.assets.worldRules[0].id, world.id);
  }
});

test('Q3-1 anti-AI rules are a frozen static list of concrete phrase and writing prohibitions', () => {
  assert.equal(ANTI_AI_CLICHE_RULES.length, 9);
  assert.equal(Object.isFrozen(ANTI_AI_CLICHE_RULES), true);
  const rules = ANTI_AI_CLICHE_RULES.join('\n');
  for (const phrase of ['眼中闪过一丝不易察觉的', '空气仿佛凝固', '深吸一口气', '嘴角勾起一抹弧度',
    '心中涌起一股莫名的', '鸡汤总结', '旁白替动作', '形容词', '信息边界']) assert.ok(rules.includes(phrase));
});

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
  const characterStates: AnyRecord[] = [];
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
  const relationships: AnyRecord[] = [];
  const sceneVersions: AnyRecord[] = [];
  const chapterVersions: AnyRecord[] = [];
  const memories: AnyRecord[] = [];
  const memoryLinks: AnyRecord[] = [];
  const memoryQueries: AnyRecord[] = [];
  const calls: Record<string, number> = {};
  let idCounter = 1;

  const matches = (row: AnyRecord, where: AnyRecord = {}): boolean => Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true;
    if (key === 'OR') return value.some((condition: AnyRecord) => matches(row, condition));
    if (key === 'AND') return value.every((condition: AnyRecord) => matches(row, condition));
    if (key === 'NOT') return !matches(row, value);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if ('is' in value) return row[key] != null && matches(row[key], value.is);
      if ('in' in value) return value.in.includes(row[key]);
      if ('not' in value) return row[key] !== value.not;
      if ('lt' in value) return row[key] < value.lt;
      if ('lte' in value) return row[key] <= value.lte;
      if ('gt' in value) return row[key] > value.gt;
      if ('gte' in value) return row[key] >= value.gte;
      return row[key] != null && matches(row[key], value);
    }
    if (value instanceof Date) return row[key] instanceof Date && row[key].getTime() === value.getTime();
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
    findFirst: async ({ where, orderBy, include, select }: AnyRecord = {}) => {
      calls[`${prefix}.findFirst`] = (calls[`${prefix}.findFirst`] ?? 0) + 1;
      const row = orderRows(rows.filter((row) => matches(prefix === 'chapter-version'
        ? { ...row, chapter: chapters.find((chapter) => chapter.id === row.chapterId) } : row, where)), orderBy)[0] ?? null;
      const result = row && include?.generatedDrafts ? { ...row, generatedDrafts: orderRows(generatedDrafts.filter((draft) => matches(draft, include.generatedDrafts.where)), include.generatedDrafts.orderBy) } : row;
      return result && select && ['scene', 'scene-version'].includes(prefix)
        ? structuredClone(Object.fromEntries(Object.keys(select).map((key) => [key, result[key]]))) : structuredClone(result);
    },
    findMany: async ({ where, orderBy, take, select, cursor, skip = 0 }: AnyRecord = {}) => {
      calls[`${prefix}.findMany`] = (calls[`${prefix}.findMany`] ?? 0) + 1;
      const result = orderRows(rows.filter((row) => matches(prefix === 'scene'
        ? { ...row, chapter: chapters.find((chapter) => chapter.id === row.chapterId) } : row, where)), orderBy);
      const offset = (cursor ? result.findIndex((row) => row.id === cursor.id) : 0) + skip;
      const bounded = result.slice(offset, typeof take === 'number' ? offset + take : undefined);
      return structuredClone(select && ['scene', 'volume', 'faction', 'species', 'world-rule', 'ability', 'story-item'].includes(prefix)
        ? bounded.map((row) => Object.fromEntries(Object.keys(select).map((key) => [key, row[key]]))) : bounded);
    },
    create: async ({ data }: AnyRecord) => {
      const row = { id: `${prefix}-${idCounter++}`, createdAt: now, updatedAt: now, ...data };
      rows.push(row);
      return row;
    },
  });

  const prisma = {
    async $queryRaw(query: { sql: string; values: unknown[] }) {
      if (query.sql.includes('AS "chapterId"')) {
        calls['chapter.currentVersions'] = (calls['chapter.currentVersions'] ?? 0) + 1;
        const [projectId, ...ids] = query.values;
        return chapters.filter((row) => row.projectId === projectId && ids.includes(row.id) && !row.deletedAt && row.status !== 'archived')
          .flatMap((chapter) => chapterVersions.filter((version) => version.id === chapter.currentVersionId && version.chapterId === chapter.id)
            .map((version) => ({ chapterId: chapter.id, id: version.id, createdAt: version.createdAt })));
      }
      if (query.sql.includes('to_jsonb(c) AS chapter')) {
        calls['chapter.aggregate'] = (calls['chapter.aggregate'] ?? 0) + 1;
        const chapterId = query.values[query.values.length - 2], projectId = query.values[query.values.length - 1];
        const chapter = chapters.find((row) => row.id === chapterId && row.projectId === projectId && !row.deletedAt);
        if (!chapter) return [];
        const latest = (id: unknown) => orderRows(chapterSummaries.filter((row) => row.chapterId === id && row.projectId === projectId && row.canonStatus === 'confirmed' && !row.deletedAt), { createdAt: 'desc' })[0] ?? null;
        return JSON.parse(JSON.stringify([{
          chapter, currentVersion: chapterVersions.find((row) => row.chapterId === chapterId && row.id === chapter.currentVersionId) ?? null,
          currentChapterSummary: latest(chapterId),
          previousChapterSummaries: orderRows(chapters.filter((row) => row.projectId === projectId && !row.deletedAt && row.status !== 'archived' && row.orderIndex < chapter.orderIndex), { orderIndex: 'desc' }).slice(0, query.values[3] as number).reverse().map((row) => latest(row.id)).filter(Boolean),
        }]));
      }
      if (query.sql.includes('FROM "Volume"')) {
        calls['planning.aggregate'] = (calls['planning.aggregate'] ?? 0) + 1;
        const [volumeId, projectId, , chapterId] = query.values;
        return [{
          volume: volumes.find((row) => row.id === volumeId && row.projectId === projectId && !row.deletedAt) ?? null,
          chapterPlan: orderRows(chapterPlans.filter((row) => row.projectId === projectId && row.chapterId === chapterId && !row.deletedAt && row.status !== 'archived'), { createdAt: 'desc' }).find((row) => row.canonStatus === 'confirmed')
            ?? chapterPlans.find((row) => row.projectId === projectId && row.chapterId === chapterId && row.canonStatus === 'draft' && !row.deletedAt) ?? null,
        }];
      }
      calls['scenes.aggregate'] = (calls['scenes.aggregate'] ?? 0) + 1;
      const projectId = query.values[0], chapterId = query.values[1];
      const latest = (rows: AnyRecord[], sceneId: string) => orderRows(rows.filter((row) => row.projectId === projectId && row.chapterId === chapterId && row.sceneId === sceneId && !row.deletedAt && row.canonStatus === 'confirmed'), { createdAt: 'desc' })[0] ?? null;
      return orderRows(scenes.filter((row) => row.projectId === projectId && row.chapterId === chapterId && !row.deletedAt && row.canonStatus !== 'archived'), [{ orderIndex: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]).map((scene) => ({
        scene: { ...scene },
        plan: scenePlans.find((row) => row.projectId === projectId && row.chapterId === chapterId && row.sceneId === scene.id && row.id === scene.currentPlanId && !row.deletedAt && row.canonStatus !== 'archived')
          ?? latest(scenePlans, scene.id)
          ?? scenePlans.find((row) => row.projectId === projectId && row.chapterId === chapterId && row.sceneId === scene.id && row.canonStatus === 'draft' && !row.deletedAt) ?? null,
        version: query.sql.includes('FROM "SceneVersion"') && !(query.sql.includes('AND s.id <>') && query.values[2] === scene.id)
          ? structuredClone(sceneVersions.find((row) => row.projectId === projectId && row.chapterId === chapterId && row.sceneId === scene.id && row.id === scene.currentVersionId && !row.deletedAt) ?? null) : null,
        summary: latest(sceneSummaries, scene.id), handoff: latest(sceneHandoffs, scene.id),
      }));
    },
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
    characterState: {
      findMany: async ({ where }: AnyRecord) => {
        calls['character-state.findMany'] = (calls['character-state.findMany'] ?? 0) + 1;
        return characterStates.map((row) => ({ ...row,
          character: characters.find((character) => character.id === row.characterId),
          chapter: chapters.find((chapter) => chapter.id === row.chapterId) ?? null,
        })).filter((row) => matches(row, where)).map(({ character: _character, ...row }) => row);
      },
    },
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
    relationship: makeModel(relationships, 'relationship'),
    memoryEntry: {
      async findMany(args: AnyRecord) {
        calls['memory.findMany'] = (calls['memory.findMany'] ?? 0) + 1;
        memoryQueries.push(structuredClone(args));
        const matchesMemory = (row: AnyRecord, where: AnyRecord): boolean => Object.entries(where).every(([key, value]) => {
          if (['AND', 'OR', 'NOT'].includes(key)) {
            const parts = Array.isArray(value) ? value : [value];
            if (key === 'AND') return parts.every(part => matchesMemory(row, part));
            if (key === 'OR') return parts.some(part => matchesMemory(row, part));
            return parts.every(part => !matchesMemory(row, part));
          }
          if (key === 'entityLinks') {
            assert.deepEqual(Object.keys(value), ['some']);
            return memoryLinks.some(link => link.memoryEntryId === row.id && matchesMemory(link, value.some));
          }
          assert.ok(Object.hasOwn(row, key), `unknown memory predicate ${key}`);
          if (value !== null && typeof value === 'object') {
            return Object.entries(value).every(([operator, operand]: [string, any]) => {
              if (operator === 'in') return operand.includes(row[key]);
              if (operator === 'notIn') return !operand.includes(row[key]);
              if (operator === 'not') return row[key] !== operand;
              if (operator === 'lte') return row[key] !== null && row[key] <= operand;
              assert.fail(`unsupported memory operator ${operator}`);
            });
          }
          return row[key] === value;
        });
        const selected = memories.filter(row => matchesMemory(row, args.where)).sort((a, b) => {
          for (const clause of args.orderBy) for (const [key, direction] of Object.entries(clause)) {
            assert.ok(Object.hasOwn(a, key), `unknown memory ordering ${key}`);
            if (a[key] === b[key]) continue;
            const options = (typeof direction === 'object' ? direction : { sort: direction }) as AnyRecord;
            assert.ok(['asc', 'desc'].includes(options.sort));
            if (a[key] === null || b[key] === null) {
              assert.equal(options.nulls, 'last');
              return a[key] === null ? 1 : -1;
            }
            return (a[key] < b[key] ? -1 : 1) * (options.sort === 'asc' ? 1 : -1);
          }
          return 0;
        }).slice(0, args.take);
        if (args.select) {
          assert.equal(args.take, 60);
          assert.deepEqual(args.select, { id: true, type: true, title: true, content: true, trustState: true, payoffHintChapterOrder: true });
          assert.equal(args.include, undefined);
          return structuredClone(selected.map(row => Object.fromEntries(Object.keys(args.select).map(key => [key, row[key]]))));
        }
        assert.ok(Number.isSafeInteger(args.take) && args.take <= 12);
        assert.deepEqual(args.include.entityLinks.select, { entityType: true, entityId: true, role: true });
        return structuredClone(selected.map(row => ({ ...row,
          entityLinks: memoryLinks.filter(link => link.memoryEntryId === row.id
            && matchesMemory(link, args.include.entityLinks.where)).map(({ entityType, entityId, role }) => ({ entityType, entityId, role })),
        })));
      },
    },
  };

  return { data: { volumes, characterStates, contextSnapshots, scenes, scenePlans, sceneVersions, sceneSummaries, sceneHandoffs, projects, chapters, chapterSummaries, chapterVersions, generatedDrafts, chapterPlans,
    characters, locations, factions, species, worldRules, abilities, storyItems, relationships, memories, memoryLinks, memoryQueries }, prisma, calls };
}

const writingRelationshipCases = [
  { purpose: 'generate_chapter_plan', planId: 'chapter-plan-confirmed' },
  { purpose: 'generate_chapter_scenes', chapterId: 'chapter-1' },
  { purpose: 'generate_chapter', chapterId: 'chapter-1' },
  { purpose: 'generate_scene_plan', sceneId: 'scene-2' },
  { purpose: 'generate_scene', sceneId: 'scene-2' },
] as const;

test('MEM-4.1 extraction requires a valid chapter and its scene with safe chapter order and usable current source', async () => {
  const { prisma, data, calls } = createPrismaStub();
  const builder = new ContextBuilderService(prisma as any);
  for (const chapterId of [undefined, '', ' ']) {
    await assert.rejects(() => builder.preview('project-1', { purpose: 'extract_memory', chapterId }), BadRequestException);
  }
  assert.deepEqual(calls, {});
  for (const chapterId of ['missing', 'chapter-other']) {
    await assert.rejects(() => builder.preview('project-1', { purpose: 'extract_memory', chapterId }), NotFoundException);
  }
  data.chapters[1].status = 'archived';
  await assert.rejects(() => builder.preview('project-1', { purpose: 'extract_memory', chapterId: 'chapter-1' }), NotFoundException);
  data.chapters[1].status = 'draft';
  for (const order of [undefined, null, '1', -1, 0.5, NaN, Infinity, 2147483648]) {
    data.chapters[1].orderIndex = order;
    await assert.rejects(() => builder.preview('project-1', { purpose: 'extract_memory', chapterId: 'chapter-1' }), BadRequestException);
  }
  data.chapters[1].orderIndex = 1;
  data.scenes.push({ ...data.scenes[0], id: 'foreign-scene', projectId: 'project-2' },
    { ...data.scenes[0], id: 'wrong-chapter', chapterId: 'chapter-0' });
  for (const sceneId of ['foreign-scene', 'scene-archived', 'missing']) {
    await assert.rejects(() => builder.preview('project-1', { purpose: 'extract_memory', chapterId: 'chapter-1', sceneId }), NotFoundException);
  }
  await assert.rejects(() => builder.preview('project-1', { purpose: 'extract_memory', chapterId: 'chapter-1', sceneId: 'wrong-chapter' }), BadRequestException);
  data.scenes[1].status = 'archived';
  await assert.rejects(() => builder.preview('project-1', { purpose: 'extract_memory', chapterId: 'chapter-1', sceneId: 'scene-2' }), NotFoundException);
  data.scenes[1].status = 'planned';
  data.sceneSummaries.length = 0;
  data.sceneVersions.push({ id: 'unactivated', projectId: 'project-1', chapterId: 'chapter-1',
    sceneId: 'scene-2', content: '未激活不可代替', deletedAt: null });
  await assert.rejects(() => builder.preview('project-1', { purpose: 'extract_memory', chapterId: 'chapter-1', sceneId: 'scene-2' }), BadRequestException);
  data.chapterSummaries[2].summary = ' \n ';
  await assert.rejects(() => builder.preview('project-1', { purpose: 'extract_memory', chapterId: 'chapter-1' }), BadRequestException);
});

for (const sceneId of [undefined, 'scene-2']) {
  test(`MEM-4.1 ${sceneId ?? 'chapter'} uses exact activated text and confirmed summary fallback with actual refs and no extra scenes`, async () => {
    const { prisma, data, calls } = createPrismaStub();
    const parent = sceneId ? data.scenes[1] : data.chapters[1];
    const versions = sceneId ? data.sceneVersions : data.chapterVersions;
    const summaries = sceneId ? data.sceneSummaries : data.chapterSummaries;
    const currentSummary = sceneId
      ? { id: 'confirmed-source', projectId: 'project-1', chapterId: 'chapter-1', sceneId,
        summary: '  确认摘要\n保真  ', canonStatus: 'confirmed', deletedAt: null, createdAt: new Date(5) }
      : data.chapterSummaries[2];
    if (sceneId) summaries.push(currentSummary);
    const sourceType = sceneId ? 'scene_version' : 'chapter_version';
    const summaryType = sceneId ? 'scene_summary' : 'chapter_summary';
    const version = { id: 'active-source', projectId: 'project-1', chapterId: 'chapter-1',
      ...(sceneId ? { sceneId } : {}), content: ' \n激活正文原字节\r\n' + '长'.repeat(3000) + '  ', deletedAt: null };
    versions.push(version, { ...version, id: 'history', content: '不可选取历史' });
    parent.currentVersionId = version.id;
    summaries.push({ ...currentSummary, id: 'draft-newer', canonStatus: 'draft', createdAt: new Date('2030-01-01') },
      { ...currentSummary, id: 'foreign-newer', projectId: 'project-2', createdAt: new Date('2030-01-01') },
      { ...currentSummary, id: 'deleted-newer', deletedAt: new Date(), createdAt: new Date('2030-01-01') });
    const builder = new ContextBuilderService(prisma as any);
    const dto = { purpose: 'extract_memory' as const, chapterId: 'chapter-1', sceneId, userGuidance: '  作者指令\n  ' };
    const check = async (expectedType: string, expectedContent: string, expectedVersion: string | null) => {
      const hot = await builder.preview('project-1', dto);
      const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
      const snapshot = await builder.createSnapshot('project-1', dto);
      assert.deepEqual(hot, cold);
      assert.deepEqual(snapshot.payload, cold.payload);
      assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
      assert.equal(snapshot.tokenEstimate, cold.tokenEstimate);
      assert.equal(hot.payload.chapterId, 'chapter-1');
      assert.equal(hot.payload.chapterOrder, 1);
      assert.equal(hot.payload.sceneId, sceneId ?? null);
      assert.equal(hot.payload.sourceVersionId, expectedVersion);
      assert.deepEqual(hot.payload.source, { sourceType: expectedType,
        id: expectedVersion ?? currentSummary.id, content: expectedContent });
      assert.equal(hot.payload.confirmedSummary.summary, currentSummary.summary);
      assert.equal(hot.payload.userGuidance, dto.userGuidance);
      assert.ok(hasSourceRef(hot, summaryType, currentSummary.id));
      assert.equal(hasSourceRef(hot, sourceType, expectedVersion ?? version.id), expectedVersion !== null);
      assert.equal(hasSourceRef(hot, 'scene', 'scene-1'), false);
      assert.equal(hot.payload.scenes, undefined);
      const messages = extractMemoryMessages(hot.payload);
      assert.deepEqual(JSON.parse(messages[1].content), hot.payload);
      const parsed = parseMemoryExtractionOutput('{"operations":[]}', hot.payload);
      assert.equal(parsed.payload.sourceVersionId, expectedVersion);
      assert.deepEqual(parsed.payload.operations, []);
      return hot;
    };
    await check(sourceType, version.content, version.id);
    version.content = '同 ID 正文修改 \r\n ';
    await check(sourceType, version.content, version.id);
    version.content = ' \r\n ';
    await check(summaryType, currentSummary.summary, null);
    currentSummary.summary = ' 同ID确认摘要修改 ';
    await check(summaryType, currentSummary.summary, null);
    version.content = '切回当前激活正文';
    await check(sourceType, version.content, version.id);
    parent.currentVersionId = 'history';
    const history = versions.find(row => row.id === 'history')!;
    await check(sourceType, history.content, history.id);
    if (sceneId) history.projectId = 'project-2';
    else history.chapterId = 'chapter-other';
    await check(summaryType, currentSummary.summary, null);
    parent.currentVersionId = 'missing';
    await check(summaryType, currentSummary.summary, null);
    currentSummary.canonStatus = 'draft';
    await assert.rejects(() => builder.preview('project-1', dto), BadRequestException);
    assert.equal(calls['scenes.aggregate'], undefined);
  });
}

for (const sceneId of [undefined, 'scene-2']) {
  for (const withBody of [false, true]) {
    test(`MEM-4.1 repair ${sceneId ?? 'chapter'} latest nonempty confirmed summary with ${withBody ? 'active body' : 'no body'} preserves scope tie order refs and snapshot`, async () => {
      const { prisma, data, calls } = createPrismaStub();
      const parent = sceneId ? data.scenes[1] : data.chapters[1];
      const versions = sceneId ? data.sceneVersions : data.chapterVersions;
      const summaries = sceneId ? data.sceneSummaries : data.chapterSummaries;
      summaries.length = 0;
      const summary = { id: 'a-valid', projectId: 'project-1', chapterId: 'chapter-1',
        ...(sceneId ? { sceneId } : {}), summary: ' \r\n确认摘要原文  ', canonStatus: 'confirmed',
        deletedAt: null, createdAt: new Date('2026-01-01') };
      summaries.push(
        { ...summary, id: 'old-valid', createdAt: new Date('2025-01-01'), summary: '更旧有效摘要' },
        summary,
        { ...summary, id: 'z-valid', summary: ' \n同时间较大ID有效摘要  ' },
        { ...summary, id: 'new-blank', summary: ' \r\n ', createdAt: new Date('2027-01-01') },
        { ...summary, id: 'foreign', projectId: 'project-2', createdAt: new Date('2028-01-01') },
        { ...summary, id: 'draft', canonStatus: 'draft', createdAt: new Date('2028-01-01') },
        { ...summary, id: 'deleted', deletedAt: new Date(), createdAt: new Date('2028-01-01') },
        { ...summary, id: 'wrong-chapter', chapterId: 'chapter-0', createdAt: new Date('2028-01-01') },
        ...(sceneId ? [{ ...summary, id: 'wrong-scene', sceneId: 'scene-1', createdAt: new Date('2028-01-01') }] : []),
      );
      const version = { id: 'repair-active', projectId: 'project-1', chapterId: 'chapter-1',
        ...(sceneId ? { sceneId } : {}), content: ' \r\n当前正文原字节  ', deletedAt: null };
      versions.push(version);
      parent.currentVersionId = withBody ? version.id : null;
      const builder = new ContextBuilderService(prisma as any);
      const dto = { purpose: 'extract_memory' as const, chapterId: 'chapter-1', sceneId,
        userInput: ' \n作者输入  ', userGuidance: ' \r\n作者指令  ' };
      const prefix = sceneId ? 'scene-summary' : 'chapter-summary';
      const type = sceneId ? 'scene_summary' : 'chapter_summary';
      const check = async (expected: AnyRecord | null) => {
        const before = { ...calls };
        const hot = await builder.preview('project-1', dto);
        assert.equal((calls[`${prefix}.findMany`] ?? 0) - (before[`${prefix}.findMany`] ?? 0), 1);
        assert.equal(calls[`${prefix}.findFirst`], undefined, 'extraction never lets the newest blank row hide a valid summary');
        assert.equal(hot.payload.confirmedSummary?.id ?? null, expected?.id ?? null);
        assert.equal(hot.payload.confirmedSummary?.summary ?? null, expected?.summary ?? null);
        assert.equal(hot.payload.sourceVersionId, withBody ? version.id : null);
        assert.equal(hot.payload.source.id, withBody ? version.id : expected!.id);
        assert.equal(hot.payload.source.content, withBody ? version.content : expected!.summary);
        assert.deepEqual(hot.sourceRefs.filter(ref => ref.type === type).map(ref => ref.id), expected ? [expected.id] : []);
        assert.equal(hot.payload.userInput, dto.userInput);
        assert.equal(hot.payload.userGuidance, dto.userGuidance);
        assert.deepEqual(hot, await new ContextBuilderService(prisma as any).preview('project-1', dto));
        const snapshot = await builder.createSnapshot('project-1', dto);
        assert.deepEqual(snapshot.payload, hot.payload);
        assert.deepEqual(snapshot.sourceRefs, hot.sourceRefs);
        assert.equal(snapshot.tokenEstimate, hot.tokenEstimate);
      };
      const z = summaries.find(row => row.id === 'z-valid')!;
      await check(z);
      z.summary = ' \n ';
      await check(summary);
      summary.summary = ' 同ID有效摘要编辑 \r\n ';
      await check(summary);
      summaries.find(row => row.id === 'old-valid')!.summary = ' ';
      summary.summary = ' \r\n ';
      if (withBody) await check(null);
      else await assert.rejects(() => builder.preview('project-1', dto), BadRequestException);
    });
  }
}

test('MEM-4.1 extraction has all seven confirmed typed directories without caps and exactly 60 actual memory refs ignoring writing exclusions', async () => {
  const { prisma, data, calls } = createPrismaStub();
  for (const [kind, entityType] of Object.entries(focusedTypes)) {
    if (kind === 'worldItems') continue;
    const rows = data[kind as keyof typeof data] as AnyRecord[];
    for (let i = 0; i < 20; i++) rows.push({ id: `low-${i}`, projectId: 'project-1', name: `${kind}低重要`,
      title: `${kind}真实题`, aliases: [`${kind}别名`], importance: -100, canonStatus: 'confirmed', deletedAt: null });
    for (const state of ['draft', 'archived', 'foreign', 'deleted']) rows.push({ id: `${state}-${kind}`,
      projectId: state === 'foreign' ? 'project-2' : 'project-1', name: '不可用', title: '不可用',
      canonStatus: ['draft', 'archived'].includes(state) ? state : 'confirmed', deletedAt: state === 'deleted' ? new Date() : null });
    assert.ok(entityType);
  }
  for (let i = 65; i >= 0; i--) addMemory(data, `m${String(i).padStart(3, '0')}`,
    { trustState: ['auto', 'confirmed', 'pinned'][i % 3] });
  for (const patch of [{ id: 'future', originChapterOrder: 2, trustState: 'pinned' },
    { id: 'closed', status: 'closed' }, { id: 'foreign', projectId: 'project-2' }, { id: 'deleted', deletedAt: new Date() }]) {
    addMemory(data, patch.id, { importance: 5, ...patch });
  }
  const builder = new ContextBuilderService(prisma as any);
  const dto = { purpose: 'extract_memory' as const, chapterId: 'chapter-1', excludedMemoryIds: ['m000'] };
  const built = await builder.preview('project-1', dto);
  const modelInput = JSON.parse(extractMemoryMessages(built.payload)[1].content);
  const target = modelInput.existingMemories.find((row: AnyRecord) => row.trustState === 'pinned');
  const before = structuredClone(data.memories);
  const draft = parseMemoryExtractionOutput(JSON.stringify({ chapterId: 'forged', chapterOrder: 99,
    operations: [{ action: 'update', targetMemoryId: target.id, type: target.type,
      title: '既定事实更新', content: '确认摘要中确立的事实', touchesPinned: false,
      entityLinks: [{ entityType: 'character', entityId: 'low-19', role: 'about' },
        { entityType: 'location', entityId: 'low-19', role: 'about' },
        { entityType: 'faction', entityId: 'draft-factions', role: 'about' }] }],
  }), modelInput);
  assert.equal(draft.payload.chapterId, 'chapter-1');
  assert.equal(draft.payload.chapterOrder, 1);
  assert.equal((draft.payload.operations as any)[0].touchesPinned, true);
  assert.deepEqual((draft.payload.operations as any)[0].entityLinks, [
    { entityType: 'character', entityId: 'low-19', role: 'about' },
    { entityType: 'location', entityId: 'low-19', role: 'about' },
  ]);
  assert.equal(typeof draft.textPreview, 'string');
  assert.deepEqual(data.memories, before);
  assert.equal(calls['memory.findMany'], 1);
  assert.deepEqual(built.payload.existingMemories.map((row: AnyRecord) => row.id),
    Array.from({ length: 60 }, (_, i) => `m${String(i).padStart(3, '0')}`));
  assert.deepEqual(built.sourceRefs.filter(ref => ref.type === 'memory_record').map(ref => ref.id),
    built.payload.existingMemories.map((row: AnyRecord) => row.id));
  assert.deepEqual(new Set(built.payload.existingMemories.map((row: AnyRecord) => row.trustState)), new Set(['auto', 'confirmed', 'pinned']));
  for (const [kind, entityType] of Object.entries(focusedTypes)) {
    if (kind === 'worldItems') continue;
    const entries = built.payload.entityDirectory.filter((row: AnyRecord) => row.entityType === entityType);
    assert.equal(entries.length, 21);
    assert.ok(entries.some((row: AnyRecord) => row.id === 'low-19'));
    assert.deepEqual(built.sourceRefs.filter(ref => ref.type === entityType).map(ref => ref.id), entries.map((row: AnyRecord) => row.id));
    const prefix = ({ worldRules: 'world-rule', storyItems: 'story-item', abilities: 'ability' } as AnyRecord)[kind] ?? entityType;
    assert.equal(calls[`${prefix}.findMany`], ['characters', 'locations'].includes(kind) ? 1 : 2);
  }
  assert.deepEqual(built.payload.entityDirectory.find((row: AnyRecord) => row.entityType === 'world_rule' && row.id === 'low-0'),
    { entityType: 'world_rule', id: 'low-0', name: 'worldRules真实题', aliases: [] });
  const check = async () => {
    const hot = await builder.preview('project-1', dto);
    const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
    assert.deepEqual(hot, cold);
    const snapshot = await builder.createSnapshot('project-1', dto);
    assert.deepEqual(snapshot.payload, cold.payload);
    assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
    return hot;
  };
  data.memories[0].importance = 5;
  data.memories[0].content = ' 同ID记忆变更 ';
  assert.equal((await check()).payload.existingMemories[0].content, ' 同ID记忆变更 ');
  data.factions[1].aliases = ['同ID别名修改'];
  assert.deepEqual((await check()).payload.entityDirectory.find((row: AnyRecord) => row.entityType === 'faction' && row.id === 'low-0').aliases,
    ['同ID别名修改']);
  data.factions[1].canonStatus = 'draft';
  assert.ok(!(await check()).payload.entityDirectory.some((row: AnyRecord) => row.entityType === 'faction' && row.id === 'low-0'));
  assert.equal((builder as any).previewCache.size, 0);
});

test('CRIT-1.2 review_writing validates chapter, scene, and non-empty activated manuscript', async () => {
  const { prisma, data } = createPrismaStub();
  const builder = new ContextBuilderService(prisma as any);

  for (const chapterId of [undefined, '', '   ']) {
    await assert.rejects(
      () => builder.preview('project-1', { purpose: 'review_writing', chapterId }),
      BadRequestException,
    );
  }
  for (const chapterId of ['missing', 'chapter-other']) {
    await assert.rejects(
      () => builder.preview('project-1', { purpose: 'review_writing', chapterId }),
      NotFoundException,
    );
  }

  data.chapters[1].status = 'archived';
  await assert.rejects(
    () => builder.preview('project-1', { purpose: 'review_writing', chapterId: 'chapter-1' }),
    NotFoundException,
  );
  data.chapters[1].status = 'draft';

  data.scenes.push(
    { ...data.scenes[0], id: 'foreign-scene', projectId: 'project-2' },
    { ...data.scenes[0], id: 'wrong-chapter', chapterId: 'chapter-0' },
  );
  for (const sceneId of ['foreign-scene', 'scene-archived', 'missing']) {
    await assert.rejects(
      () => builder.preview('project-1', { purpose: 'review_writing', chapterId: 'chapter-1', sceneId }),
      NotFoundException,
    );
  }
  await assert.rejects(
    () => builder.preview('project-1', { purpose: 'review_writing', chapterId: 'chapter-1', sceneId: 'wrong-chapter' }),
    BadRequestException,
  );

  // Even though confirmed chapterSummary exists, missing active version must throw 400 with exact message
  await assert.rejects(
    () => builder.preview('project-1', { purpose: 'review_writing', chapterId: 'chapter-1' }),
    (err: unknown) => err instanceof BadRequestException && err.message === '目标章/场尚无非空激活正文，无法进行审稿',
  );

  // Whitespace-only active scene version must also throw 400
  data.sceneVersions.push({
    id: 'sv-blank',
    projectId: 'project-1',
    chapterId: 'chapter-1',
    sceneId: 'scene-2',
    content: '  \n\t  ',
    deletedAt: null,
  });
  data.scenes[1].currentVersionId = 'sv-blank';
  await assert.rejects(
    () => builder.preview('project-1', { purpose: 'review_writing', chapterId: 'chapter-1', sceneId: 'scene-2' }),
    (err: unknown) => err instanceof BadRequestException && err.message === '目标章/场尚无非空激活正文，无法进行审稿',
  );
});

test('CRIT-1.2 review_writing scene context injects hard rules, povUnawareGuard, relationships, static system prompt, and bypasses preview cache', async () => {
  const { prisma, data } = createPrismaStub();
  data.projects[0].writingCraft = {
    stylePreset: 'restrained',
    antiAiClicheEnabled: true,
    forbiddenPhrases: ['冷声说'],
  };
  data.scenePlans[1].constraints = {
    beats: [{ summary: '林眠尝试开启星门', emotionShift: '紧张' }],
  };
  data.sceneVersions.push({
    id: 'sv-active',
    projectId: 'project-1',
    chapterId: 'chapter-1',
    sceneId: 'scene-2',
    content: '林眠推开星门，未付出任何代价。\n\n灰衣人在门后注视着她。',
    deletedAt: null,
  });
  data.scenes[1].currentVersionId = 'sv-active';

  // Characters & 1-hop relationship
  data.characters.push({
    id: 'character-2',
    projectId: 'project-1',
    name: '沈川',
    aliases: ['灰衣人'],
    role: 'supporting',
    summary: '守门人',
    importance: 5,
    canonStatus: 'confirmed',
    deletedAt: null,
  });
  data.relationships.push(
    {
      id: 'rel-confirmed',
      projectId: 'project-1',
      sourceType: 'character',
      sourceId: 'character-1',
      targetType: 'character',
      targetId: 'character-2',
      relationType: 'rival',
      label: '宿敌',
      description: '彼此猜忌',
      canonStatus: 'confirmed',
      isCurrent: true,
      importance: 5,
      deletedAt: null,
    },
    {
      id: 'rel-draft',
      projectId: 'project-1',
      sourceType: 'character',
      sourceId: 'character-1',
      targetType: 'character',
      targetId: 'character-2',
      relationType: 'ally',
      label: '草稿关系',
      canonStatus: 'draft',
      isCurrent: true,
      importance: 10,
      deletedAt: null,
    },
  );

  // WorldRules: 1 hard confirmed (low importance), 15 soft confirmed (high importance), 1 hard draft
  data.worldRules.push(
    {
      id: 'rule-hard-confirmed',
      projectId: 'project-1',
      title: '星门记忆铁律',
      summary: '开启星门必失记忆',
      cost: '随机丧失一段重要记忆',
      isHardRule: true,
      importance: -50,
      canonStatus: 'confirmed',
      deletedAt: null,
    },
    {
      id: 'rule-hard-draft',
      projectId: 'project-1',
      title: '未确认草稿硬规则',
      isHardRule: true,
      importance: 999,
      canonStatus: 'draft',
      deletedAt: null,
    },
  );
  for (let i = 0; i < 15; i += 1) {
    data.worldRules.push({
      id: `rule-soft-${i}`,
      projectId: 'project-1',
      title: `软规则${i}`,
      isHardRule: false,
      importance: 100 - i,
      canonStatus: 'confirmed',
      deletedAt: null,
    });
  }

  // Memory: past fact, future fact (must NOT leak), excluded fact, povUnawareGuard secret
  addMemory(data, 'mem-past-fact', {
    type: 'fact',
    title: '星门旧闻',
    content: '林眠曾在序章见过星门残片',
    originChapterOrder: 0,
  }, [{ entityType: 'character', entityId: 'character-1', role: 'about' }]);
  addMemory(data, 'mem-future-fact', {
    type: 'fact',
    title: '未来剧透',
    content: '第三章才会揭示的真相',
    originChapterOrder: 2,
    trustState: 'pinned',
  }, [{ entityType: 'character', entityId: 'character-1', role: 'about' }]);
  addMemory(data, 'mem-excluded', {
    type: 'fact',
    title: '被排除记忆',
    content: '用户主动排除',
    originChapterOrder: 1,
    trustState: 'pinned',
  }, [{ entityType: 'character', entityId: 'character-1', role: 'about' }]);
  addMemory(data, 'mem-pov-secret', {
    type: 'secret',
    title: '钟楼密钥真相',
    content: '沈川早已拿走真密钥',
    originChapterOrder: 1,
    readerKnows: true,
  }, [
    { entityType: 'character', entityId: 'character-1', role: 'about' },
    { entityType: 'character', entityId: 'character-2', role: 'knows' },
  ]);

  const builder = new ContextBuilderService(prisma as any);
  const dto = {
    purpose: 'review_writing' as const,
    chapterId: 'chapter-1',
    sceneId: 'scene-2',
    excludedMemoryIds: ['mem-excluded'],
  };

  const hot = await builder.preview('project-1', dto);
  assert.equal((builder as any).previewCache.size, 0);
  assert.equal(hot.payload.targetKind, 'scene');
  assert.equal(hot.payload.chapterId, 'chapter-1');
  assert.equal(hot.payload.chapterOrder, 1);
  assert.equal(hot.payload.sceneId, 'scene-2');
  assert.equal(hot.payload.baseVersionId, 'sv-active');
  assert.equal(hot.payload.manuscript.versionId, 'sv-active');
  assert.equal(hot.payload.manuscript.numberedParagraphs.length, 2);
  assert.equal(hot.payload.manuscript.numberedParagraphs[0].label, '[P1]');
  assert.equal(hot.payload.manuscript.numberedParagraphs[1].label, '[P2]');
  assert.equal(hot.payload.scenePlan.id, 'scene-plan-2');
  assert.equal(hot.payload.previousHandoff.id, 'scene-handoff-1');

  // Hard confirmed world rule must be prioritized despite low importance; cap is 12; draft excluded
  assert.equal(hot.payload.worldRules.length, 12);
  assert.equal(hot.payload.worldRules[0].id, 'rule-hard-confirmed');
  assert.equal(hot.payload.worldRules.some((r: AnyRecord) => r.id === 'rule-hard-draft'), false);

  // Confirmed 1-hop relationship included, draft excluded
  assert.deepEqual(
    hot.payload.relationships.map((r: AnyRecord) => r.id),
    ['rel-confirmed'],
  );

  // Memory boundaries: past fact & povUnawareGuard included; future & excluded absent
  assert.ok(hot.payload.memory.facts.some((m: AnyRecord) => m.id === 'mem-past-fact'));
  assert.equal(hot.payload.memory.facts.some((m: AnyRecord) => m.id === 'mem-future-fact'), false);
  assert.equal(hot.payload.memory.facts.some((m: AnyRecord) => m.id === 'mem-excluded'), false);
  assert.ok(hot.payload.memory.secrets.povUnawareGuard.some((m: AnyRecord) => m.id === 'mem-pov-secret'));

  // Source refs cover manuscript, plan, handoff, world_rule, character, relationship, memory_record
  assert.ok(hasSourceRef(hot, 'scene_version', 'sv-active'));
  assert.ok(hasSourceRef(hot, 'scene_plan', 'scene-plan-2'));
  assert.ok(hasSourceRef(hot, 'scene_handoff', 'scene-handoff-1'));
  assert.ok(hasSourceRef(hot, 'world_rule', 'rule-hard-confirmed'));
  assert.ok(hasSourceRef(hot, 'character', 'character-1'));
  assert.ok(hasSourceRef(hot, 'relationship', 'rel-confirmed'));
  assert.ok(hasSourceRef(hot, 'memory_record', 'mem-pov-secret'));

  // Prompt messages: static systemPrompt + grounded user briefing
  assert.equal(writingReviewPromptVersions.review_writing, 'novel.reviewWriting.v1.0.1');
  const messages1 = writingReviewMessages(hot.payload);
  assert.ok(messages1[1].content.includes('[P1] 林眠推开星门，未付出任何代价。'));
  assert.ok(messages1[1].content.includes('[id:rule-hard-confirmed] [硬规则] 星门记忆铁律'));
  assert.ok(messages1[1].content.includes('[id:mem-pov-secret]'));
  assert.ok(messages1[1].content.includes('[id:rel-confirmed]'));

  // Mutate same-ID active manuscript and verify zero stale preview cache
  data.sceneVersions[0].content = '林眠推开星门，骤然忘却了母亲的容貌。\n\n灰衣人沉默点头。';
  const updated = await builder.preview('project-1', dto);
  const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
  const snapshot = await builder.createSnapshot('project-1', dto);
  assert.deepEqual(updated, cold);
  assert.deepEqual(snapshot.payload, cold.payload);
  assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
  assert.equal(updated.payload.manuscript.content, data.sceneVersions[0].content);
  assert.equal((builder as any).previewCache.size, 0);

  const messages2 = writingReviewMessages(updated.payload);
  assert.equal(messages1[0].content, messages2[0].content, 'systemPrompt must remain strictly static');
});

test('CRIT-1.2 review_writing chapter context sets sceneId null and includes chapterPlan and scenes summary', async () => {
  const { prisma, data } = createPrismaStub();
  data.chapterVersions.push({
    id: 'cv-active',
    projectId: 'project-1',
    chapterId: 'chapter-1',
    content: '第一段：星门在夜色下微微震颤。\n\n第二段：林眠踏入无光遗迹。',
    deletedAt: null,
  });
  data.chapters[1].currentVersionId = 'cv-active';

  const builder = new ContextBuilderService(prisma as any);
  const result = await builder.preview('project-1', {
    purpose: 'review_writing',
    chapterId: 'chapter-1',
  });

  assert.equal(result.payload.targetKind, 'chapter');
  assert.equal(result.payload.chapterId, 'chapter-1');
  assert.equal(result.payload.sceneId, null);
  assert.equal(result.payload.baseVersionId, 'cv-active');
  assert.equal(result.payload.chapterPlan.id, 'chapter-plan-confirmed');
  assert.ok(Array.isArray(result.payload.scenes) && result.payload.scenes.length === 2);
  assert.equal(result.payload.manuscript.numberedParagraphs.length, 2);
  assert.ok(hasSourceRef(result, 'chapter_version', 'cv-active'));
  assert.ok(hasSourceRef(result, 'chapter_plan', 'chapter-plan-confirmed'));
  assert.equal((builder as any).previewCache.size, 0);
});

test('MEM-1.2 repair explicit volume chapter plans exclude future summaries from complete payload and actual brief', async () => {
  const { prisma, data, calls } = createPrismaStub();
  data.volumes[0].summary = '  前卷原文\n完整保留  ';
  data.volumes.push(
    { id: 'volume-2', projectId: 'project-1', orderIndex: 1, title: '第二卷', goal: '当前卷目标', summary: 'CURRENT_SUMMARY', deletedAt: null },
    { id: 'volume-3', projectId: 'project-1', orderIndex: 2, title: '第三卷', goal: '未来卷定位', summary: 'FUTURE_SENTINEL', deletedAt: null },
  );
  const builder = new ContextBuilderService(prisma as any);
  const current = async (volumeId = 'volume-2') => {
    const dto = { purpose: 'generate_chapter_plan' as const, volumeId };
    const before = calls['volume.findMany'] ?? 0;
    const hot = await builder.preview('project-1', dto);
    assert.equal((calls['volume.findMany'] ?? 0) - before, volumeId === 'volume-1' ? 1 : 2,
      'projection adds no reads to the directory and earlier summary batches');
    const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
    assert.deepEqual(hot, cold);
    const snapshot = await builder.createSnapshot('project-1', dto);
    assert.deepEqual(snapshot.payload, cold.payload);
    assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
    assert.equal(snapshot.tokenEstimate, cold.tokenEstimate);
    return hot;
  };
  let result = await current();
  assert.ok(!JSON.stringify(result.payload).includes('FUTURE_SENTINEL'));
  assert.ok(!formatPlanningContextBrief(result.payload).includes('FUTURE_SENTINEL'));
  assert.deepEqual(result.payload.allVolumes[2], { id: 'volume-3', orderIndex: 2, title: '第三卷', goal: '未来卷定位' });
  assert.ok(formatPlanningContextBrief(result.payload).includes('未来卷定位'));
  assert.equal(result.payload.allVolumes[0].summary, data.volumes[0].summary);
  assert.equal(result.payload.allVolumes[1].summary, 'CURRENT_SUMMARY');
  assert.equal(result.payload.volume.summary, 'CURRENT_SUMMARY');
  assert.equal(result.payload.volume.goal, '当前卷目标');
  assert.deepEqual(result.payload.continuity.earlierVolumeSummaries.map((row: AnyRecord) => row.id), ['volume-1']);
  assert.ok(hasSourceRef(result, 'volume', 'volume-3'), 'future volume positioning keeps its original ref');
  data.volumes[2].summary = 'FUTURE_SENTINEL_EDITED';
  assert.deepEqual(await current(), result, 'same-ID future summary edits cannot change the complete context');
  data.volumes[2].orderIndex = 1;
  result = await current();
  assert.equal(result.payload.allVolumes[2].summary, 'FUTURE_SENTINEL_EDITED', 'equal-order active volume keeps existing positioning summary semantics');
  data.volumes[2].orderIndex = 2;
  result = await current('volume-3');
  assert.equal(result.payload.allVolumes[1].summary, 'CURRENT_SUMMARY');
  assert.equal(result.payload.volume.summary, 'FUTURE_SENTINEL_EDITED', 'current volume retains its own summary');
  result = await current('volume-1');
  assert.ok(!JSON.stringify(result.payload).includes('CURRENT_SUMMARY'));
  assert.ok(!JSON.stringify(result.payload).includes('FUTURE_SENTINEL'));
  assert.deepEqual(result.payload.continuity.earlierVolumeSummaries, []);
});

test('MEM-1.2 repair reliable volume boundary removes invalid directory summaries while preserving positioning and refs', async () => {
  const { prisma, data } = createPrismaStub();
  data.volumes.push({ id: 'volume-2', projectId: 'project-1', orderIndex: 1, title: '第二卷', summary: '当前摘要', deletedAt: null });
  const invalid = [
    { id: 'foreign', projectId: 'project-2' }, { id: 'deleted', deletedAt: new Date(1) }, { id: 'archived', status: 'archived' },
    ...[undefined, null, -1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1].map((orderIndex, index) => ({ id: `invalid-order-${index}`, orderIndex })),
  ].map((row) => ({ projectId: 'project-1', orderIndex: 0, title: `定位${row.id}`, goal: `目标${row.id}`,
    summary: `INVALID_SENTINEL_${row.id}`, deletedAt: null, ...row }));
  const makeBuilder = () => {
    const service = new ContextBuilderService(prisma as any);
    (service as any).planning.listVolumesForContext = async () => [...data.volumes, ...invalid];
    return service;
  };
  const builder = makeBuilder();
  const current = async () => {
    const dto = { purpose: 'generate_chapter_plan' as const, volumeId: 'volume-2' };
    const hot = await builder.preview('project-1', dto);
    const cold = await makeBuilder().preview('project-1', dto);
    assert.deepEqual(hot, cold);
    const snapshot = await builder.createSnapshot('project-1', dto);
    assert.deepEqual(snapshot.payload, cold.payload);
    assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
    assert.equal(snapshot.tokenEstimate, cold.tokenEstimate);
    return hot;
  };
  let result = await current();
  assert.ok(!JSON.stringify(result.payload).includes('INVALID_SENTINEL'));
  assert.ok(!formatPlanningContextBrief(result.payload).includes('INVALID_SENTINEL'));
  for (const row of invalid) {
    const positioned = result.payload.allVolumes.find((item: AnyRecord) => item.id === row.id);
    assert.equal(positioned.title, row.title);
    assert.equal(positioned.goal, row.goal);
    assert.equal(Object.hasOwn(positioned, 'summary'), false);
    assert.ok(hasSourceRef(result, 'volume', row.id));
  }
  assert.equal(result.payload.allVolumes[0].summary, '启程');
  assert.equal(result.payload.allVolumes[1].summary, '当前摘要');
  for (const changes of [{ status: 'archived' }, { status: null, deletedAt: new Date(1) },
    { deletedAt: null, projectId: 'project-2' }]) {
    Object.assign(data.volumes[0], changes);
    result = await current();
    assert.equal(Object.hasOwn(result.payload.allVolumes.find((row: AnyRecord) => row.id === 'volume-1'), 'summary'), false);
    assert.deepEqual(result.payload.continuity.earlierVolumeSummaries, []);
    assert.ok(hasSourceRef(result, 'volume', 'volume-1'));
  }
});

test('MEM-1.2 repair missing reliable current volume boundary retains existing directory strategy and target-plan projection', async () => {
  const { prisma, data } = createPrismaStub();
  data.volumes.push(
    { id: 'volume-2', projectId: 'project-1', orderIndex: 1, title: '第二卷', summary: 'CURRENT_SUMMARY', deletedAt: null },
    { id: 'volume-3', projectId: 'project-1', orderIndex: 2, title: '第三卷', summary: 'FUTURE_SENTINEL', deletedAt: null },
  );
  const builder = new ContextBuilderService(prisma as any);
  const assertLegacy = async (volumeId?: string) => {
    const dto = { purpose: 'generate_chapter_plan' as const, volumeId };
    const hot = await builder.preview('project-1', dto);
    const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
    assert.deepEqual(hot, cold);
    const snapshot = await builder.createSnapshot('project-1', dto);
    assert.deepEqual(snapshot.payload, cold.payload);
    assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
    assert.equal(hot.payload.allVolumes.find((row: AnyRecord) => row.id === 'volume-3').summary, 'FUTURE_SENTINEL',
      'unknown boundary preserves the legacy all-book directory');
    assert.deepEqual(hot.payload.continuity.earlierVolumeSummaries, []);
  };
  await assertLegacy();
  await builder.preview('project-1', { purpose: 'generate_chapter_plan', volumeId: 'volume-2' });
  for (const order of [undefined, null, -1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    data.volumes[1].orderIndex = order;
    await assertLegacy('volume-2');
  }
  data.volumes[1].orderIndex = 1;
  data.chapterPlans[1].volumeId = 'volume-2';
  const target = await builder.preview('project-1', { purpose: 'generate_chapter_plan', planId: 'chapter-plan-confirmed' });
  assert.ok(target.payload.allVolumes.every((row: AnyRecord) => !Object.hasOwn(row, 'summary')));
});

for (const dto of writingRelationshipCases) {
  test(`MEM-1.2 ${dto.purpose} uses actual volume and chapter boundaries with hot/snapshot/cold equality`, async () => {
    const { prisma, data, calls } = createPrismaStub();
    data.volumes.push({ id: 'volume-2', projectId: 'project-1', orderIndex: 1, title: '第二卷', summary: '当前卷', deletedAt: null },
      { id: 'volume-3', projectId: 'project-1', orderIndex: 2, title: '第三卷', summary: '未来卷', deletedAt: null });
    data.chapters[1].volumeId = 'volume-2';
    data.chapters[1].orderIndex = 2;
    data.chapterPlans[1].volumeId = 'volume-2';
    data.chapters.push({ id: 'chapter-5', projectId: 'project-1', orderIndex: 5, status: 'draft', deletedAt: null });
    for (let index = 0; index < 15; index++) data.characters.push({
      id: `unrelated-${index}`, projectId: 'project-1', name: `无关人物${index}`,
      importance: 99, canonStatus: 'confirmed', deletedAt: null,
    });
    data.characters.push({ id: 'alias-hero', projectId: 'project-1', name: '隐姓者', aliases: ['银面客'],
      importance: 0, canonStatus: 'confirmed', deletedAt: null });
    data.scenePlans[1].outline = '银面客现身';
    data.volumes.push(...[
      { id: 'blank-summary', summary: ' \n\t ' }, { id: 'empty-summary', summary: '' }, { id: 'null-summary', summary: null },
      { id: 'archived-summary', status: 'archived' }, { id: 'deleted-summary', deletedAt: new Date() },
      { id: 'foreign-summary', projectId: 'project-2' },
    ].map((row) => ({ projectId: 'project-1', orderIndex: 0, title: '排除卷', summary: '不应入选', deletedAt: null, ...row })));
    data.characterStates.push(...['character-1', 'alias-hero'].flatMap((characterId) => [
      { id: `${characterId}-healthy`, projectId: 'project-1', characterId, chapterId: 'chapter-0', orderIndex: 0,
        physicalState: '健康', updatedAt: new Date('2026-01-01') },
      { id: `${characterId}-future`, projectId: 'project-1', characterId, chapterId: 'chapter-5', orderIndex: 99,
        physicalState: '断臂', updatedAt: new Date('2026-12-01') },
    ]));
    const builder = new ContextBuilderService(prisma as any);
    const current = async () => {
      const before = { ...calls };
      const hot = await builder.preview('project-1', dto);
      assert.equal(calls['character-state.findMany'] - (before['character-state.findMany'] ?? 0), 1);
      assert.equal(calls['scenes.aggregate'] - (before['scenes.aggregate'] ?? 0), 1);
      assert.ok(calls['volume.findMany'] - (before['volume.findMany'] ?? 0) <= 2, 'one earlier summary batch plus chapter-plan directory');
      const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
      assert.deepEqual(hot, cold);
      const snapshot = await builder.createSnapshot('project-1', dto);
      assert.deepEqual(snapshot.payload, cold.payload);
      assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
      return hot;
    };
    let result = await current();
    assert.deepEqual(result.payload.continuity.earlierVolumeSummaries,
      [{ id: 'volume-1', orderIndex: 0, title: '第一卷', summary: '启程' }]);
    for (const id of ['blank-summary', 'empty-summary', 'null-summary', 'archived-summary', 'deleted-summary', 'foreign-summary']) {
      assert.ok(!result.payload.continuity.earlierVolumeSummaries.some((row: AnyRecord) => row.id === id));
      if (dto.purpose !== 'generate_chapter_plan') assert.ok(!hasSourceRef(result, 'volume', id));
    }
    assert.ok(hasSourceRef(result, 'volume', 'volume-1'));
    for (const characterId of ['character-1', 'alias-hero']) {
      assert.equal(result.payload.assets.characters.find((row: AnyRecord) => row.id === characterId).stateAsOfChapter.physicalState, '健康');
    }
    if ('sceneId' in dto) assert.equal(result.payload.related.povCharacter.stateAsOfChapter.physicalState, '健康');
    assert.equal(result.payload.assets.characters.length, 8, 'Q2 cap survives state enrichment');
    data.volumes[0].summary = '  同 ID 修改的前卷摘要\n原文  ';
    data.characterStates[0].physicalState = '同 ID 康复';
    result = await current();
    assert.equal(result.payload.continuity.earlierVolumeSummaries[0].summary, data.volumes[0].summary);
    assert.equal(result.payload.assets.characters.find((row: AnyRecord) => row.id === 'character-1').stateAsOfChapter.physicalState, '同 ID 康复');
    data.volumes[0].summary = ' \n ';
    assert.deepEqual((await current()).payload.continuity.earlierVolumeSummaries, []);
    data.volumes[0].summary = '恢复前卷摘要';
    data.volumes[0].orderIndex = 2;
    assert.deepEqual((await current()).payload.continuity.earlierVolumeSummaries, []);
    data.volumes[0].orderIndex = 0;
    assert.equal((await current()).payload.continuity.earlierVolumeSummaries[0].summary, '恢复前卷摘要');
    data.chapters[1].orderIndex = 5;
    assert.equal((await current()).payload.assets.characters.find((row: AnyRecord) => row.id === 'character-1').stateAsOfChapter.physicalState, '断臂');
    data.chapters.find((row) => row.id === 'chapter-5')!.deletedAt = new Date();
    assert.equal((await current()).payload.assets.characters.find((row: AnyRecord) => row.id === 'character-1').stateAsOfChapter.physicalState, '同 ID 康复');
    data.chapters.find((row) => row.id === 'chapter-5')!.deletedAt = null;
    data.chapters.find((row) => row.id === 'chapter-5')!.projectId = 'project-2';
    assert.equal((await current()).payload.assets.characters.find((row: AnyRecord) => row.id === 'character-1').stateAsOfChapter.physicalState, '同 ID 康复');
    data.chapters.find((row) => row.id === 'chapter-5')!.projectId = 'project-1';
    data.chapters.find((row) => row.id === 'chapter-5')!.status = 'archived';
    assert.equal((await current()).payload.assets.characters.find((row: AnyRecord) => row.id === 'character-1').stateAsOfChapter.physicalState, '同 ID 康复');
    data.chapters[1].volumeId = 'volume-1';
    data.chapterPlans[1].volumeId = 'volume-1';
    assert.deepEqual((await current()).payload.continuity.earlierVolumeSummaries, []);
    data.chapters[1].volumeId = null;
    data.chapterPlans[1].volumeId = null;
    assert.deepEqual((await current()).payload.continuity.earlierVolumeSummaries, []);
    data.projects[0].deletedAt = new Date();
    await assert.rejects(() => builder.preview('project-1', dto), NotFoundException);
    await assert.rejects(() => new ContextBuilderService(prisma as any).preview('project-1', dto), NotFoundException);
  });
}

test('MEM-1.2 chapter plans without valid linked chapters omit as-of states but retain independent volume summaries', async () => {
  for (const linked of [null, 'missing', 'chapter-other', 'chapter-1']) {
    const { prisma, data, calls } = createPrismaStub();
    data.volumes.push({ id: 'volume-2', projectId: 'project-1', orderIndex: 1, title: '第二卷', deletedAt: null });
    data.chapterPlans[1].volumeId = 'volume-2';
    data.chapterPlans[1].chapterId = linked;
    data.chapters[1].status = 'archived';
    const result = await new ContextBuilderService(prisma as any).preview('project-1',
      { purpose: 'generate_chapter_plan', planId: 'chapter-plan-confirmed' });
    assert.equal(result.payload.continuity.earlierVolumeSummaries.length, 1);
    assert.equal(calls['character-state.findMany'] ?? 0, 0);
    assert.ok(result.payload.assets.characters.every((row: AnyRecord) => !Object.hasOwn(row, 'stateAsOfChapter')));
  }
});

test('MEM-1.2 volume safety, missing chapter order and chapter-wide POV scope remain bounded', async () => {
  for (const changes of [{ status: 'archived' }, { deletedAt: new Date() }, { projectId: 'project-2' }]) {
    const { prisma, data, calls } = createPrismaStub();
    Object.assign(data.volumes[0], changes);
    delete data.chapters[1].orderIndex;
    const result = await new ContextBuilderService(prisma as any).preview('project-1', { purpose: 'generate_scene_plan', sceneId: 'scene-2' });
    assert.deepEqual(result.payload.continuity.earlierVolumeSummaries, []);
    assert.equal(calls['character-state.findMany'] ?? 0, 0);
    assert.equal(result.payload.related.povCharacter.stateAsOfChapter, undefined);
  }
  const { prisma, data, calls } = createPrismaStub();
  data.characters.push({ id: 'second-pov', projectId: 'project-1', name: '第二视角', importance: 0, canonStatus: 'confirmed', deletedAt: null });
  data.scenes[1].povCharacterId = 'second-pov';
  data.characterStates.push({ id: 'pov-state', projectId: 'project-1', characterId: 'second-pov',
    chapterId: null, orderIndex: 0, goal: '真实无章快照', updatedAt: new Date() });
  const result = await new ContextBuilderService(prisma as any).preview('project-1', { purpose: 'generate_chapter', chapterId: 'chapter-1' });
  assert.equal(result.payload.assets.characters.find((row: AnyRecord) => row.id === 'second-pov').stateAsOfChapter.goal, '真实无章快照');
  assert.equal(calls['character-state.findMany'], 1);
});

for (const dto of writingRelationshipCases) {
  test(`MEM-1.2 ${dto.purpose} omits state without a real safe chapter order and omits unknown volume summaries`, async () => {
    for (const order of [undefined, null, -1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      const { prisma, data, calls } = createPrismaStub();
      data.chapters[1].orderIndex = order;
      data.chapters[1].volumeId = null;
      data.chapterPlans[1].volumeId = null;
      data.characterStates.push({ id: 'global-latest', projectId: 'project-1', characterId: 'character-1',
        chapterId: null, orderIndex: 99, physicalState: '不能冒充历史切片', updatedAt: new Date() });
      const result = await new ContextBuilderService(prisma as any).preview('project-1', dto);
      assert.equal(result.payload.continuity.previousSceneTailMissing, dto.purpose === 'generate_chapter_plan' ? undefined : true);
      assert.deepEqual(result.payload.continuity, { earlierVolumeSummaries: [],
        ...(dto.purpose !== 'generate_chapter_plan' ? { previousSceneTailMissing: true } : {}),
        ...(['generate_chapter', 'generate_chapter_scenes'].includes(dto.purpose) ? { crossChapterHandoff: [] } : {}) });
      assert.equal(calls['character-state.findMany'] ?? 0, 0);
      assert.ok(result.payload.assets.characters.every((row: AnyRecord) => !Object.hasOwn(row, 'stateAsOfChapter')));
      assert.equal(result.payload.related?.povCharacter?.stateAsOfChapter, undefined);
    }
  });
}

test('MEM-1.2 target plan volume must be active in this project and unassigned targets never infer a future boundary', async () => {
  for (const changes of [{ status: 'archived' }, { deletedAt: new Date() }, { projectId: 'project-2' }]) {
    const { prisma, data } = createPrismaStub();
    data.volumes.push({ id: 'target-volume', projectId: 'project-1', title: '目标卷', orderIndex: 2, deletedAt: null, ...changes });
    data.chapterPlans[1].volumeId = 'target-volume';
    const result = await new ContextBuilderService(prisma as any).preview('project-1',
      { purpose: 'generate_chapter_plan', planId: 'chapter-plan-confirmed' });
    assert.deepEqual(result.payload.continuity.earlierVolumeSummaries, []);
    assert.equal(result.payload.volume, undefined);
  }
  const { prisma, data } = createPrismaStub();
  data.volumes.push({ id: 'future-volume', projectId: 'project-1', title: '未来卷', orderIndex: 2, summary: '未来', deletedAt: null });
  data.chapterPlans[1].volumeId = null;
  data.chapters[1].volumeId = 'future-volume';
  const result = await new ContextBuilderService(prisma as any).preview('project-1',
    { purpose: 'generate_chapter_plan', planId: 'chapter-plan-confirmed' });
  assert.deepEqual(result.payload.continuity.earlierVolumeSummaries, []);
});

test('MEM-1.2 non-writing purposes retain their payloads without continuity or state reads', async () => {
  for (const dto of [
    { purpose: 'generate_project_profile' }, { purpose: 'generate_volume' },
    { purpose: 'generate_characters' }, { purpose: 'generate_locations' },
    { purpose: 'summarize_chapter', chapterId: 'chapter-1' }, { purpose: 'summarize_scene', sceneId: 'scene-2' },
    ...['generate_factions', 'generate_species', 'generate_world_rules', 'generate_abilities', 'generate_story_items'].map((purpose) => ({ purpose })),
  ]) {
    const { prisma, data, calls } = createPrismaStub();
    data.scenes[1].currentVersionId = 'v2';
    data.sceneVersions.push({ id: 'v2', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-2', content: '已激活正文', deletedAt: null });
    const result = await new ContextBuilderService(prisma as any).preview('project-1', dto as any);
    assert.equal(Object.hasOwn(result.payload, 'continuity'), false, dto.purpose);
    assert.equal(calls['character-state.findMany'] ?? 0, 0, dto.purpose);
  }
});

for (const dto of writingRelationshipCases) {
  test(`Q3-1 ${dto.purpose} defaults, disabling and same-ID craft edits match cold context and snapshots`, async () => {
    const { prisma, data } = createPrismaStub();
    const builder = new ContextBuilderService(prisma as any);
    const defaults = { styleExemplars: [], forbiddenPhrases: [], antiAiClicheEnabled: true, stylePreset: 'none' };
    const initial = await builder.preview('project-1', dto);
    assert.deepEqual(initial.payload.writingCraft, defaults);
    (initial.payload.writingCraft.forbiddenPhrases as string[]).push('调用方污染');
    assert.deepEqual((await builder.preview('project-1', dto)).payload.writingCraft, defaults);
    const raw: AnyRecord = { antiAiClicheEnabled: false };
    data.projects[0].metadata = { unrelated: '不应进入上下文', writingCraft: raw };
    const current = async (expected: AnyRecord | undefined) => {
      const hot = await builder.preview('project-1', dto);
      const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
      assert.deepEqual(hot, cold);
      assert.deepEqual(hot.payload.writingCraft, expected);
      assert.equal(Object.hasOwn(hot.payload, 'writingCraft'), expected !== undefined);
      assert.equal(hot.sourceRefs.some((ref) => ref.type === 'writing_craft'), false);
      const snapshot = await builder.createSnapshot('project-1', dto);
      assert.deepEqual(snapshot.payload, cold.payload);
      assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
    };
    await current(undefined);
    Object.assign(raw, { styleExemplars: [{ id: 'same-id', title: '雨', excerpt: '旧雨' }] });
    await current({ ...defaults, antiAiClicheEnabled: false, styleExemplars: raw.styleExemplars });
    raw.styleExemplars[0].excerpt = '新雨';
    await current({ ...defaults, antiAiClicheEnabled: false, styleExemplars: raw.styleExemplars });
    raw.forbiddenPhrases = ['禁词'];
    await current({ ...defaults, ...raw });
    raw.stylePreset = 'dialogue_driven';
    await current({ ...defaults, ...raw });
    raw.narrativeDirectives = '多用对白';
    await current({ ...defaults, ...raw });
    Object.assign(raw, { styleExemplars: [], forbiddenPhrases: [], stylePreset: 'none', narrativeDirectives: ' \n ' });
    await current(undefined);
    delete data.projects[0].metadata;
    await current(defaults);
  });
}

test('Q3-1 non-writing purposes never inject craft or react to project craft edits', async () => {
  const cases = [
    { purpose: 'generate_project_profile' }, { purpose: 'generate_volume' },
    { purpose: 'generate_characters' }, { purpose: 'generate_locations' },
    { purpose: 'summarize_scene', sceneId: 'scene-2' }, { purpose: 'summarize_chapter', chapterId: 'chapter-1' },
    ...['generate_factions', 'generate_species', 'generate_world_rules', 'generate_abilities', 'generate_story_items'].map((purpose) => ({ purpose })),
  ];
  for (const dto of cases) {
    const { prisma, data } = createPrismaStub();
    data.sceneVersions.push({ id: 'v2', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-2', content: '已激活正文', deletedAt: null });
    data.scenes[1].currentVersionId = 'v2';
    const builder = new ContextBuilderService(prisma as any);
    const before = await builder.preview('project-1', dto as any);
    data.projects[0].metadata = { writingCraft: { stylePreset: 'fast_webnovel', forbiddenPhrases: ['禁'] } };
    const after = await builder.preview('project-1', dto as any);
    assert.equal(Object.hasOwn(after.payload, 'writingCraft'), false);
    assert.deepEqual(after, before, dto.purpose);
  }
});

for (const dto of writingRelationshipCases) {
  test(`Q2-1 ${dto.purpose} uses known entity IDs, readable relationships and complete refs`, async () => {
    const { prisma, data } = createPrismaStub();
    data.relationships.push({
      id: 'relationship-canon', projectId: 'project-1', sourceType: 'character', sourceId: 'character-1',
      targetType: 'location', targetId: 'location-1', relationType: '守护', description: '以记忆为代价',
      canonStatus: 'confirmed', isCurrent: true, deletedAt: null, importance: 4, updatedAt: new Date(),
    }, {
      id: 'relationship-candidate', projectId: 'project-1', sourceType: 'character', sourceId: 'character-draft',
      targetType: 'location', targetId: 'location-1', relationType: '草稿关系',
      canonStatus: 'confirmed', isCurrent: true, deletedAt: null, importance: 99, updatedAt: new Date(),
    });
    data.generatedDrafts.push({ id: 'explicit-candidate', projectId: 'project-1', targetType: 'story_character', targetId: 'character-draft', payload: { name: '候选' }, status: 'pending', deletedAt: null });
    const builder = new ContextBuilderService(prisma as any);
    const owner = (builder as any).relationships as RelationshipsService;
    const query = owner.listConfirmedForContextByEntities.bind(owner);
    const ids: string[][] = [];
    owner.listConfirmedForContextByEntities = (projectId, entityIds, take) => { ids.push([...entityIds]); return query(projectId, entityIds, take); };
    const result = await builder.preview('project-1', { ...dto, selectedDraftIds: ['explicit-candidate'] } as any);
    assert.deepEqual(new Set(ids[0]), new Set(['character-1', 'location-1']));
    assert.deepEqual(result.payload.relationships.map((row: AnyRecord) => row.id), ['relationship-canon']);
    assert.equal(result.payload.relationships[0].sourceName, '林眠');
    assert.equal(result.payload.relationships[0].targetName, '无光遗迹');
    assert.ok(result.sourceRefs.some((ref) => ref.type === 'relationship' && ref.id === 'relationship-canon' && ref.label?.includes('林眠') && ref.label?.includes('无光遗迹')));
    assert.equal(result.payload.selectedDrafts[0].id, 'explicit-candidate');
    assert.ok(!result.sourceRefs.some((ref) => ref.id === 'relationship-candidate'));
  });

  test(`Q2-1 ${dto.purpose} relationship mutations keep hot/cold payload, refs and snapshot equal`, async () => {
    const { prisma, data, calls } = createPrismaStub();
    const builder = new ContextBuilderService(prisma as any);
    const baseline = await builder.preview('project-1', dto);
    assert.deepEqual(baseline.payload.relationships, []);
    const relationship = {
      id: 'relationship-same-id', projectId: 'project-1', sourceType: 'character', sourceId: 'character-1',
      targetType: 'location', targetId: 'location-1', relationType: '守护', description: '最初',
      canonStatus: 'confirmed', isCurrent: true, deletedAt: null, importance: 4, updatedAt: new Date(),
    } as AnyRecord;
    data.relationships.push(relationship);
    const assertCurrent = async (expected: string[]) => {
      const before = calls['relationship.findMany'] ?? 0;
      const hot = await builder.preview('project-1', dto);
      assert.equal((calls['relationship.findMany'] ?? 0) - before, 2, 'verification and rebuild share the two disjoint relationship buckets');
      const cold = await new ContextBuilderService(prisma as any).preview('project-1', dto);
      assert.deepEqual(hot, cold);
      assert.deepEqual(hot.payload.relationships.map((row: AnyRecord) => row.id), expected);
      const snapshot = await builder.createSnapshot('project-1', dto);
      assert.deepEqual(snapshot.payload, cold.payload);
      assert.deepEqual(snapshot.sourceRefs, cold.sourceRefs);
      return hot;
    };
    await assertCurrent(['relationship-same-id']);
    relationship.description = '同 ID 修改后的内容';
    const updated = await assertCurrent(['relationship-same-id']);
    assert.equal(updated.payload.relationships[0].description, '同 ID 修改后的内容');
    updated.payload.relationships[0].description = '调用方污染';
    const cached = await builder.preview('project-1', dto);
    assert.equal(cached.payload.relationships[0].description, relationship.description);
    cached.payload.relationships[0].description = '热缓存返回污染';
    assert.equal((await builder.preview('project-1', dto)).payload.relationships[0].description, relationship.description);
    for (const changes of [{ canonStatus: 'draft' }, { canonStatus: 'archived' }, { isCurrent: false }, { deletedAt: new Date() }]) {
      Object.assign(relationship, { canonStatus: 'confirmed', isCurrent: true, deletedAt: null }, changes);
      await assertCurrent([]);
    }
    Object.assign(relationship, { canonStatus: 'confirmed', isCurrent: true, deletedAt: null });
    for (const changes of [{ canonStatus: 'draft' }, { canonStatus: 'archived' }, { deletedAt: new Date() }, { projectId: 'project-2' }]) {
      Object.assign(data.locations[0], { canonStatus: 'confirmed', deletedAt: null, projectId: 'project-1' }, changes);
      await assertCurrent([]);
    }
    Object.assign(data.locations[0], { canonStatus: 'confirmed', deletedAt: null, projectId: 'project-1', name: '更新后的地点名' });
    assert.equal((await assertCurrent(['relationship-same-id'])).payload.relationships[0].targetName, '更新后的地点名');
  });
}

test('Q2-1 chapter scene sets feed the owner and plans without linked scenes fall back to core relationships', async () => {
  const { prisma, data } = createPrismaStub();
  data.scenes[0].povCharacterId = 'character-other';
  for (const dto of [...writingRelationshipCases.slice(0, 3), { purpose: 'generate_chapter_plan' }]) {
    const builder = new ContextBuilderService(prisma as any);
    let actual: readonly string[] = [];
    (builder as any).relationships.listConfirmedForContextByEntities = async (_projectId: string, ids: readonly string[]) => { actual = ids; return []; };
    await builder.preview('project-1', dto as any);
    assert.deepEqual(new Set(actual), dto.purpose === 'generate_chapter_plan' && !('planId' in dto)
      ? new Set() : new Set(['character-1', 'location-1']), 'nonexistent explicit IDs never seed canon relationships');
  }
});

const worldCases = [
  { kind: 'factions', purpose: 'generate_factions', key: 'factions', source: 'faction', id: 'faction-1', nameField: 'name', title: '旧帝国残党' },
  { kind: 'species', purpose: 'generate_species', key: 'species', source: 'species', id: 'species-1', nameField: 'name', title: '潮汐民' },
  { kind: 'world_rules', purpose: 'generate_world_rules', key: 'worldRules', source: 'world_rule', id: 'world-rule-1', nameField: 'title', title: '记忆守恒' },
  { kind: 'abilities', purpose: 'generate_abilities', key: 'abilities', source: 'ability', id: 'ability-1', nameField: 'name', title: '潮汐视' },
  { kind: 'story_items', purpose: 'generate_story_items', key: 'storyItems', source: 'story_item', id: 'story-item-1', nameField: 'name', title: '骨钥' },
] as const;

for (const entry of worldCases) {
  test(`C2 ${entry.kind} preview includes confirmed core, twelve current assets and only explicit pending drafts`, async () => {
    const { prisma, data, calls } = createPrismaStub();
    const rows = data[entry.key];
    for (let index = 0; index < 15; index++) rows.push({
      id: `extra-${index}`, projectId: 'project-1', [entry.nameField]: `资料${index}`,
      ...(entry.kind === 'world_rules' ? {} : { aliases: ['别名'] }), summary: '摘要', importance: index, canonStatus: 'confirmed', deletedAt: null,
    });
    rows.push({ id: 'draft-asset', projectId: 'project-1', [entry.nameField]: '尚未确认', importance: 100, canonStatus: 'draft', deletedAt: null },
      { id: 'archived-asset', projectId: 'project-1', [entry.nameField]: '已归档', importance: 100, canonStatus: 'archived', deletedAt: null },
      { id: 'deleted-asset', projectId: 'project-1', importance: 100, canonStatus: 'confirmed', deletedAt: new Date() },
      { id: 'foreign-asset', projectId: 'project-2', importance: 100, canonStatus: 'confirmed', deletedAt: null });
    const draft = { id: 'selected-world', projectId: 'project-1', targetType: storyEntityRegistry[entry.kind].targetType,
      targetId: null, payload: { [entry.nameField]: '本轮候选' }, textPreview: '本轮候选', sourceTaskId: 'round-1',
      status: 'pending', deletedAt: null, updatedAt: new Date() };
    data.generatedDrafts.push(draft, { ...draft, id: 'unselected-world' });
    const builder = new ContextBuilderService(prisma as any);
    const defaultContext = await builder.preview('project-1', { purpose: entry.purpose, includeDrafts: true });
    assert.deepEqual(defaultContext.payload.selectedDrafts, []);
    assert.equal(defaultContext.payload.confirmed[entry.key].length, 12);
    assert.deepEqual(defaultContext.payload.confirmed.characters.map((row: AnyRecord) => row.id), ['character-1']);
    assert.deepEqual(defaultContext.payload.confirmed.locations.map((row: AnyRecord) => row.id), ['location-1']);
    assert.equal(defaultContext.payload.confirmed.characters[0].summary, '失忆的领航员');
    assert.equal(defaultContext.payload.confirmed.locations[0].summary, '吞噬记忆的星门遗迹');
    assert.deepEqual(Object.keys(defaultContext.payload.confirmed), ['characters', 'locations', entry.key]);
    assert.equal(defaultContext.payload.pendingCharacters, undefined);
    assert.equal(defaultContext.payload.pendingEntities, undefined);
    assert.equal(defaultContext.payload.selectedCharacters, undefined);
    const selected = await builder.preview('project-1', { purpose: entry.purpose, selectedDraftIds: [draft.id, draft.id], count: 3, userGuidance: '补强冲突' });
    assert.deepEqual(selected.payload.request, { kind: entry.kind, count: 3, instruction: '补强冲突' });
    assert.equal(selected.payload.project.title, '星海遗民');
    assert.equal(selected.targetType, 'project');
    assert.deepEqual(selected.payload.selectedDrafts.map((row: AnyRecord) => [row.id, row.candidate, row.roundId]), [[draft.id, true, 'round-1']]);
    assert.deepEqual(selected.sourceRefs.slice(0, 6), [
      { type: 'project', id: 'project-1', label: '星海遗民' }, { type: 'genre', id: 'genre-1', label: '科幻' },
      { type: 'tag', id: 'tag-1', label: '废土' }, { type: 'generated_draft', id: draft.id, label: '本轮候选' },
      { type: 'character', id: 'character-1', label: '林眠' }, { type: 'location', id: 'location-1', label: '无光遗迹' },
    ]);
    assert.equal(selected.sourceRefs.filter((ref) => ref.type === entry.source).length, 12);
    assert.ok(selected.sourceRefs.filter((ref) => ref.type === entry.source).every((ref) => Boolean(ref.label)));
    assert.ok(!selected.payload.confirmed[entry.key].some((row: AnyRecord) => ['draft-asset', 'archived-asset', 'deleted-asset', 'foreign-asset'].includes(row.id)));
    assert.equal(calls['relationship.findMany'] ?? 0, 0);
    const current = selected.payload.confirmed[entry.key].find((row: AnyRecord) => row.id === entry.id);
    assert.equal(current[entry.nameField], entry.title);
    if (entry.kind === 'world_rules') assert.equal(current.name, undefined);
  });

  test(`C2 ${entry.kind} complete supplies full name directory, fields, ordered targets and baseline`, async () => {
    const { prisma, data, calls } = createPrismaStub();
    const rows = data[entry.key];
    if (entry.kind !== 'world_rules') rows[0].aliases = ['旧称'];
    rows[0].updatedAt = new Date('2026-12-12T12:00:00Z');
    for (let index = 0; index < 61; index++) rows.push({
      id: `directory-${index}`, projectId: 'project-1', [entry.nameField]: `未确认${index}`,
      ...(entry.kind === 'world_rules' ? {} : { aliases: [`别称${index}`] }), canonStatus: index === 60 ? 'archived' : 'draft', deletedAt: null, updatedAt: rows[0].updatedAt,
    });
    rows.push({ ...rows[0], id: 'directory-deleted', deletedAt: new Date() }, { ...rows[0], id: 'directory-foreign', projectId: 'project-2' });
    const builder = new ContextBuilderService(prisma as any);
    const details = await builder.storyPreparationDetails('project-1', { kind: entry.kind, mode: 'complete', targetIds: ['directory-59', entry.id, 'directory-59'] });
    const directory = details.existingNames[entry.key];
    assert.equal(directory.length, 62);
    assert.deepEqual(directory.find((row: AnyRecord) => row.id === 'directory-60'), {
      id: 'directory-60', name: '未确认60', aliases: entry.kind === 'world_rules' ? [] : ['别称60'],
    });
    assert.deepEqual(directory.find((row: AnyRecord) => row.id === entry.id), {
      id: entry.id, name: entry.title, aliases: entry.kind === 'world_rules' ? [] : ['旧称'],
    });
    assert.deepEqual(details.completionTargets.map((row: AnyRecord) => row.targetId), ['directory-59', entry.id]);
    const target = details.completionTargets[1];
    assert.equal(target.baselineUpdatedAt, '2026-12-12T12:00:00.000Z');
    assert.equal(target.current.id, entry.id);
    assert.ok(!target.missingFields.includes(entry.nameField));
    assert.ok(target.missingFields.includes(entry.kind === 'world_rules' ? 'effect' : 'description'));
    assert.ok(!target.missingFields.includes('fieldStatus'));
    if (entry.kind === 'world_rules') assert.ok(!target.missingFields.includes('name') && !target.missingFields.includes('aliases'));
    assert.equal(calls[`${entry.source.replace('_', '-')}.findMany`], 2, 'one full directory and one selected batch');
    const preview = await builder.preview('project-1', { purpose: entry.purpose });
    assert.deepEqual(preview.payload.existingNames, details.existingNames);
  });

  test(`C2 ${entry.kind} complete rejects missing, foreign, deleted, archived and complete targets`, async () => {
    for (const invalid of ['missing', 'foreign', 'deleted', 'archived', 'complete'] as const) {
      const { prisma, data } = createPrismaStub();
      const row = data[entry.key][0];
      row.updatedAt = new Date();
      if (invalid === 'foreign') row.projectId = 'project-2';
      if (invalid === 'deleted') row.deletedAt = new Date();
      if (invalid === 'archived') row.canonStatus = 'archived';
      if (invalid === 'complete') for (const field of storyEntityRegistry[entry.kind].fields) {
        row[field.key] = field.numeric ? 0 : field.list ? [] : '已有资料';
      }
      await assert.rejects(() => new ContextBuilderService(prisma as any).storyPreparationDetails('project-1', {
        kind: entry.kind, mode: 'complete', targetIds: [invalid === 'missing' ? 'absent' : entry.id],
      }), ['missing', 'foreign', 'deleted'].includes(invalid) ? NotFoundException : BadRequestException);
    }
  });

  test(`C2 ${entry.kind} feedback and preview refuse wrong type, nonpending, deleted and foreign sources`, async () => {
    for (const invalid of ['valid', 'type', 'applied', 'discarded', 'deleted', 'foreign', 'missing'] as const) {
      const { prisma, data } = createPrismaStub();
      const source = { id: 'feedback-world', projectId: invalid === 'foreign' ? 'project-2' : 'project-1',
        targetType: invalid === 'type' ? 'story_character' : storyEntityRegistry[entry.kind].targetType,
        targetId: null, payload: { [entry.nameField]: '反馈候选' }, textPreview: '反馈候选',
        status: ['applied', 'discarded'].includes(invalid) ? invalid : 'pending',
        deletedAt: invalid === 'deleted' ? new Date() : null };
      if (invalid !== 'missing') data.generatedDrafts.push(source);
      const builder = new ContextBuilderService(prisma as any);
      if (invalid === 'valid') {
        assert.deepEqual(await builder.getStoryFeedbackSources('project-1', [source.id, source.id], entry.kind), [source]);
      } else {
        await assert.rejects(() => builder.getStoryFeedbackSources('project-1', [source.id], entry.kind), BadRequestException);
        await assert.rejects(() => builder.preview('project-1', { purpose: entry.purpose, selectedDraftIds: [source.id] }), BadRequestException);
      }
    }
  });

  test(`C2 ${entry.kind} cache rechecks draft type, scope, status and completion target lifecycle`, async () => {
    for (const change of ['type', 'status', 'delete', 'project', 'target-delete', 'target-project', 'target-archive'] as const) {
      const { prisma, data } = createPrismaStub();
      const draft = { id: 'cached-world', projectId: 'project-1', targetType: storyEntityRegistry[entry.kind].targetType,
        targetId: entry.id, status: 'pending', deletedAt: null, payload: { [entry.nameField]: '候选' } };
      data.generatedDrafts.push(draft);
      const builder = new ContextBuilderService(prisma as any);
      const dto = { purpose: entry.purpose, selectedDraftIds: [draft.id] };
      await builder.preview('project-1', dto);
      if (change === 'type') draft.targetType = 'story_character' as any;
      if (change === 'status') draft.status = 'applied';
      if (change === 'delete') draft.deletedAt = new Date() as any;
      if (change === 'project') draft.projectId = 'project-2';
      if (change === 'target-delete') data[entry.key][0].deletedAt = new Date();
      if (change === 'target-project') data[entry.key][0].projectId = 'project-2';
      if (change === 'target-archive') data[entry.key][0].canonStatus = 'archived';
      await assert.rejects(() => builder.preview('project-1', dto),
        change.startsWith('target-') && change !== 'target-archive' ? NotFoundException : BadRequestException);
    }
  });

  test(`C2 ${entry.kind} cache refreshes confirmed assets and complete current/baseline`, async () => {
    const { prisma, data } = createPrismaStub();
    const row = data[entry.key][0];
    row.updatedAt = new Date('2026-12-11T00:00:00Z');
    const builder = new ContextBuilderService(prisma as any);
    const dto = { purpose: entry.purpose };
    const before = await builder.preview('project-1', dto);
    row.summary = '更新后的概要';
    row.updatedAt = new Date('2026-12-13T00:00:00Z');
    const after = await builder.preview('project-1', dto);
    assert.notEqual(before.payload.confirmed[entry.key][0].summary, after.payload.confirmed[entry.key][0].summary);
    const details = await builder.storyPreparationDetails('project-1', { kind: entry.kind, mode: 'complete', targetIds: [entry.id] });
    assert.equal(details.completionTargets[0].current.summary, '更新后的概要');
    assert.equal(details.completionTargets[0].baselineUpdatedAt, '2026-12-13T00:00:00.000Z');
  });

  test(`C2 ${entry.kind} cache verifies directories and core with one request batch on hits and misses`, async () => {
    const { prisma, data, calls } = createPrismaStub();
    if (entry.kind !== 'world_rules') data[entry.key][0].aliases = ['旧称'];
    data.generatedDrafts.push({ id: 'batch-world', projectId: 'project-1', targetType: storyEntityRegistry[entry.kind].targetType,
      targetId: entry.id, status: 'pending', deletedAt: null, payload: { [entry.nameField]: '本轮候选' } });
    const builder = new ContextBuilderService(prisma as any);
    const dto = { purpose: entry.purpose, selectedDraftIds: ['batch-world'] };
    let context = await builder.preview('project-1', dto);
    for (const change of ['none', 'directory', 'core', 'payload'] as const) {
      for (const key of Object.keys(calls)) delete calls[key];
      if (change === 'directory') data[entry.key].push({ id: 'new-directory', projectId: 'project-1', [entry.nameField]: '新增待定',
        ...(entry.kind === 'world_rules' ? {} : { aliases: ['新别名'] }), canonStatus: 'draft', deletedAt: null });
      if (change === 'core') data.characters[0].canonStatus = 'archived';
      if (change === 'payload') data.generatedDrafts.at(-1)!.payload[entry.nameField] = '修订后的候选';
      const next = await builder.preview('project-1', dto);
      if (change === 'none') assert.deepEqual(next, context);
      if (change === 'directory') assert.ok(next.payload.existingNames[entry.key].some((row: AnyRecord) => row.id === 'new-directory'));
      if (change === 'core') assert.deepEqual(next.payload.confirmed.characters, []);
      if (change === 'payload') assert.equal(next.payload.selectedDrafts[0].payload[entry.nameField], '修订后的候选');
      assert.equal(calls[`${entry.source.replace('_', '-')}.findMany`], 3, 'one top list, one directory, one selected target batch');
      assert.equal(calls['character.findMany'], 1);
      assert.equal(calls['location.findMany'], 1);
      assert.equal(calls['draft.findMany'], 1);
      assert.equal(calls['project.findFirst'], 3, 'preview scope plus owner directory and nonempty target scope');
      assert.equal(Object.values(calls).reduce((sum, count) => sum + count, 0), 9);
      context = next;
    }
  });

  test(`C2 ${entry.kind} extracts actual chapter and scene planning/manuscript material`, async () => {
    const { prisma, data } = createPrismaStub();
    const updatedAt = new Date('2026-12-12T00:00:00Z');
    data.chapterPlans.forEach((row) => { row.updatedAt = updatedAt; });
    data.scenePlans.forEach((row) => { row.updatedAt = updatedAt; });
    data.chapterVersions.push({ id: 'chapter-body', chapterId: 'chapter-1', content: '章节里的记忆守恒', updatedAt, deletedAt: null });
    data.chapters[1].currentVersionId = 'chapter-body';
    data.sceneVersions.push({ id: 'scene-body', sceneId: 'scene-1', projectId: 'project-1', chapterId: 'chapter-1', content: '场景里的潮汐民', updatedAt, deletedAt: null });
    data.scenes[0].currentVersionId = 'scene-body';
    const builder = new ContextBuilderService(prisma as any);
    for (const sourceType of ['planning', 'manuscript'] as const) {
      const chapter = await builder.storyPreparationDetails('project-1', { kind: entry.kind, mode: 'extract', chapterId: 'chapter-1', sourceType });
      assert.equal(chapter.sourceMaterial.type, sourceType === 'planning' ? 'chapter_plan' : 'chapter_version');
      assert.equal(chapter.sourceMaterial.id, sourceType === 'planning' ? 'chapter-plan-confirmed' : 'chapter-body');
      assert.equal(chapter.sourceMaterial.updatedAt, updatedAt.toISOString());
      assert.equal(chapter.sourceMaterial.content[sourceType === 'planning' ? 'outline' : 'content'], sourceType === 'planning' ? '潜入、受阻、付出代价' : '章节里的记忆守恒');
      const scene = await builder.storyPreparationDetails('project-1', { kind: entry.kind, mode: 'extract', sceneId: 'scene-1', chapterId: 'chapter-1', sourceType });
      assert.equal(scene.sourceMaterial.type, sourceType === 'planning' ? 'scene_plan' : 'scene_version');
      assert.equal(scene.sourceMaterial.id, sourceType === 'planning' ? 'scene-plan-1' : 'scene-body');
      assert.equal(scene.sourceMaterial.content[sourceType === 'planning' ? 'outline' : 'content'], sourceType === 'planning' ? '主角找到入口' : '场景里的潮汐民');
    }
    await assert.rejects(() => builder.storyPreparationDetails('project-1', { kind: entry.kind, mode: 'extract', sourceType: 'manuscript' }), BadRequestException);
    await assert.rejects(() => builder.storyPreparationDetails('project-1', { kind: entry.kind, mode: 'extract', sceneId: 'scene-1', chapterId: 'chapter-0', sourceType: 'planning' }), BadRequestException);
  });

  test(`C2 ${entry.kind} permits only add complete extract and verifies project read permission`, async () => {
    const builder = new ContextBuilderService(createPrismaStub().prisma as any);
    for (const mode of ['cast', 'prepare', 'classify', 'invalid']) await assert.rejects(
      () => builder.storyPreparationDetails('project-1', { kind: entry.kind, mode }), BadRequestException);
    await assert.rejects(() => builder.storyPreparationDetails('missing-project', { kind: entry.kind, mode: 'add' }), NotFoundException);
    await assert.rejects(() => builder.getStoryFeedbackSources('missing-project', ['absent'], entry.kind), NotFoundException);
  });
}

test('C2 original character relationship feedback keeps applied endpoint mapping and location feedback boundaries', async () => {
  const { prisma, data } = createPrismaStub();
  const base = { projectId: 'project-1', status: 'pending', deletedAt: null, sourceTaskId: 'cast-round' };
  const relation = { ...base, id: 'relation-feedback', targetType: 'story_relationship', payload: { sourceKey: 'hero', targetKey: 'rival' } };
  const location = { ...base, id: 'location-feedback', targetType: 'story_location', payload: { name: '候选地点' } };
  data.generatedDrafts.push(relation, location, { ...base, id: 'applied-hero', status: 'applied', targetType: 'story_character', appliedTargetId: 'character-1', payload: { key: 'hero' } });
  const builder = new ContextBuilderService(prisma as any);
  const feedback = await builder.getStoryFeedbackSources('project-1', [relation.id], 'characters');
  assert.deepEqual(feedback[0].payload, { sourceKey: 'character-1', targetKey: 'rival' });
  assert.deepEqual(await builder.getStoryFeedbackSources('project-1', [location.id], 'locations'), [location]);
  await assert.rejects(() => builder.getStoryFeedbackSources('project-1', [location.id], 'characters'), BadRequestException);
  await assert.rejects(() => builder.getStoryFeedbackSources('project-1', [relation.id], 'locations'), BadRequestException);
  location.status = 'applied';
  await assert.rejects(() => builder.getStoryFeedbackSources('project-1', [location.id], 'locations'), BadRequestException);
});

test('B4 all assembled recaps compare real active versions and mark payload and refs together', async () => {
  for (const purpose of ['generate_volume', 'generate_chapter_plan', 'generate_chapter', 'summarize_chapter', 'generate_chapter_scenes', 'generate_scene_plan', 'generate_scene', 'summarize_scene'] as const) {
    const { prisma, data, calls } = createPrismaStub();
    data.chapters.forEach((chapter) => {
      chapter.currentVersionId = `body:${chapter.id}`;
      data.chapterVersions.push({ id: chapter.currentVersionId, chapterId: chapter.id, content: '正文', createdAt: new Date('2026-12-01') });
    });
    data.chapterSummaries.forEach((summary) => { summary.chapterVersionId = 'old-chapter-body'; });
    data.scenes.slice(0, 2).forEach((scene) => {
      scene.currentVersionId = `body:${scene.id}`;
      data.sceneVersions.push({ id: scene.currentVersionId, sceneId: scene.id, chapterId: scene.chapterId, projectId: scene.projectId,
        content: '当前场景正文', createdAt: new Date('2026-12-01'), deletedAt: null });
    });
    data.sceneSummaries.forEach((summary) => { summary.sceneVersionId = 'old-scene-body'; });
    data.sceneHandoffs.forEach((handoff) => { handoff.sceneVersionId = 'old-scene-body'; });
    const built = await new ContextBuilderService(prisma as any).preview('project-1', {
      purpose, chapterId: purpose === 'generate_chapter_plan' ? undefined : 'chapter-1',
      sceneId: purpose.includes('scene') && purpose !== 'generate_chapter_scenes' ? 'scene-2' : undefined,
    });
    const recaps: AnyRecord[] = [
      ...(built.payload.previousChapterSummaries ?? []), ...(built.payload.previousSceneSummaries ?? []),
      ...(built.payload.previousSceneHandoffs ?? []), built.payload.currentChapterSummary, built.payload.previousHandoff,
      ...(built.payload.scenes ?? built.payload.existingScenes ?? []).flatMap((item: AnyRecord) => [item.confirmedSummary, item.confirmedHandoff]),
    ].filter(Boolean);
    assert.ok(recaps.length > 0, purpose);
    for (const recap of recaps) {
      assert.equal(recap.stale, true, `${purpose}:${recap.id}`);
      assert.equal(built.sourceRefs.find((ref) => ref.id === recap.id)?.stale, true, `${purpose}:ref:${recap.id}`);
      assert.equal(recap.canonStatus, 'confirmed');
    }
    assert.equal(new Set(built.sourceRefs.map((ref) => `${ref.type}:${ref.id}`)).size, built.sourceRefs.length);
    assert.ok((calls['chapter.currentVersions'] ?? 0) <= 1);
    assert.equal(calls['scene-version.findFirst'] ?? 0, purpose === 'generate_scene' || purpose === 'summarize_scene' ? 1 : 0);
    if (purpose === 'summarize_scene') {
      assert.equal(built.payload.currentVersion.id, 'body:scene-2', 'recap input stays the target body, prior handoff uses scene-1 body');
      assert.equal(built.payload.previousSceneSummaries, undefined);
    }
  }
});

test('B4 ID and legacy Date/string comparisons omit fresh, missing and invalid stale fields', async () => {
  for (const scenario of [
    { versionId: 'active', updatedAt: new Date(1), current: { id: 'active', createdAt: new Date(10) }, stale: false },
    { versionId: 'old', updatedAt: new Date(20), current: { id: 'active', createdAt: new Date(10) }, stale: true },
    { versionId: null, updatedAt: new Date(1), current: { id: 'active', createdAt: new Date(10) }, stale: true },
    { versionId: ' ', updatedAt: new Date(1).toISOString(), current: { id: 'active', createdAt: new Date(10) }, stale: true },
    { versionId: null, updatedAt: new Date(1).toISOString(), current: { id: 'active', createdAt: new Date(10).toISOString() }, stale: true },
    { versionId: null, updatedAt: new Date(20), current: { id: 'active', createdAt: new Date(10).toISOString() }, stale: false },
    { versionId: null, updatedAt: new Date(10), current: { id: 'active', createdAt: new Date(10) }, stale: false },
    { versionId: null, updatedAt: 'invalid', current: { id: 'active', createdAt: new Date(10) }, stale: false },
    { versionId: null, updatedAt: new Date(1), current: { id: 'active', createdAt: new Date(NaN) }, stale: false },
    { versionId: null, updatedAt: new Date(1), current: { id: 'active', createdAt: 'invalid' }, stale: false },
    { versionId: 'old', updatedAt: new Date(1), current: null, stale: false },
  ]) {
    const { prisma, data } = createPrismaStub();
    const scenes = new ScenesService(prisma as any);
    const original = scenes.listChapterSceneProfilesForContext.bind(scenes);
    scenes.listChapterSceneProfilesForContext = async (...args) => {
      const profile = await original(...args);
      profile.summaries.forEach((row) => { row.updatedAt = scenario.updatedAt as any; });
      profile.handoffs.forEach((row) => { row.updatedAt = scenario.updatedAt as any; });
      profile.versions.clear();
      if (scenario.current) profile.versions.set('scene-1', { ...scenario.current, content: '正文' } as any);
      return profile;
    };
    Object.assign(data.sceneSummaries[0], { sceneVersionId: scenario.versionId, updatedAt: scenario.updatedAt });
    Object.assign(data.sceneHandoffs[0], { sceneVersionId: scenario.versionId, updatedAt: scenario.updatedAt });
    const built = await new ContextBuilderService(prisma as any, undefined, undefined, undefined, scenes).preview('project-1', {
      purpose: 'generate_chapter', chapterId: 'chapter-1',
    });
    for (const record of [built.payload.scenes[0].confirmedSummary, built.payload.scenes[0].confirmedHandoff]) {
      assert.equal(record.stale, scenario.stale ? true : undefined, JSON.stringify(scenario));
      assert.equal(Object.hasOwn(record, 'stale'), scenario.stale);
      const ref = built.sourceRefs.find((ref) => ref.id === record.id)!;
      assert.equal(Object.hasOwn(ref, 'stale'), scenario.stale);
    }
  }
});

test('B4 cached prior body changes revalidate all paths and reuse one request batch on misses', async () => {
  for (const purpose of ['generate_volume', 'generate_chapter_plan', 'generate_chapter', 'summarize_chapter', 'generate_chapter_scenes', 'generate_scene_plan', 'generate_scene', 'summarize_scene'] as const) {
    const { prisma, data, calls } = createPrismaStub();
    data.chapters[0].currentVersionId = 'chapter-body-1';
    data.chapterVersions.push({ id: 'chapter-body-1', chapterId: 'chapter-0', createdAt: new Date(1) });
    data.chapterSummaries[0].chapterVersionId = 'chapter-body-1';
    data.scenes[0].currentVersionId = 'scene-body-1';
    data.sceneVersions.push({ id: 'scene-body-1', sceneId: 'scene-1', chapterId: 'chapter-1', projectId: 'project-1', content: '前场正文', createdAt: new Date(1), deletedAt: null });
    data.sceneSummaries[0].sceneVersionId = 'scene-body-1';
    data.sceneHandoffs[0].sceneVersionId = 'scene-body-1';
    data.scenes[1].currentVersionId = 'recap-body';
    data.sceneVersions.push({ id: 'recap-body', sceneId: 'scene-2', chapterId: 'chapter-1', projectId: 'project-1', content: '提炼正文', deletedAt: null });
    const service = new ContextBuilderService(prisma as any);
    const dto = { purpose, chapterId: purpose === 'generate_chapter_plan' ? undefined : 'chapter-1',
      sceneId: purpose.includes('scene') && purpose !== 'generate_chapter_scenes' ? 'scene-2' : undefined };
    const first = await service.preview('project-1', dto);
    const before = calls['chapter.currentVersions'] ?? 0, sceneBefore = calls['scenes.aggregate'] ?? 0;
    data.chapters[0].currentVersionId = 'chapter-body-2';
    data.chapterVersions.push({ id: 'chapter-body-2', chapterId: 'chapter-0', createdAt: new Date(2) });
    data.scenes[0].currentVersionId = 'scene-body-2';
    data.sceneVersions.push({ id: 'scene-body-2', sceneId: 'scene-1', chapterId: 'chapter-1', projectId: 'project-1', content: '改写', createdAt: new Date(2), deletedAt: null });
    const rebuilt = await service.preview('project-1', dto);
    assert.ok((calls['chapter.currentVersions'] ?? 0) - before <= 1, 'cache verification and miss rebuild share the owner batch');
    assert.ok((calls['scenes.aggregate'] ?? 0) - sceneBefore <= 1, 'cache verification and miss rebuild share the scene batch');
    const expected = await new ContextBuilderService(prisma as any).preview('project-1', dto);
    assert.deepEqual(rebuilt, expected, purpose);
    assert.notDeepEqual(rebuilt.payload, first.payload, purpose);
    assert.ok((calls['chapter.currentVersions'] ?? 0) - before <= 2, 'one batch per request, including cache miss and independent cold request');
    assert.ok((calls['scenes.aggregate'] ?? 0) - sceneBefore <= 2, 'one scene batch per request');
    assert.ok(rebuilt.sourceRefs.some((ref) => ref.stale === true));
    const stableBefore = calls['chapter.currentVersions'] ?? 0, stableSceneBefore = calls['scenes.aggregate'] ?? 0;
    assert.deepEqual(await service.preview('project-1', dto), rebuilt, 'stable cache keeps flags');
    assert.ok((calls['chapter.currentVersions'] ?? 0) - stableBefore <= 1);
    assert.ok((calls['scenes.aggregate'] ?? 0) - stableSceneBefore <= 1);
    console.log('B4 request budgets', purpose, 'chapter-current batch', (calls['chapter.currentVersions'] ?? 0) - stableBefore,
      'scene batch', (calls['scenes.aggregate'] ?? 0) - stableSceneBefore);
    data.chapters[0].currentVersionId = 'missing-chapter-body';
    data.scenes[0].currentVersionId = 'missing-scene-body';
    const unavailable = await service.preview('project-1', dto);
    assert.deepEqual(unavailable, await new ContextBuilderService(prisma as any).preview('project-1', dto));
    assert.ok(unavailable.sourceRefs.every((ref) => !Object.hasOwn(ref, 'stale')), 'missing real current cannot preserve cached stale');
  }
});

test('B4 ten prior scenes use one batch, include only chosen confirmed recaps and retain explicit drafts', async () => {
  for (const purpose of ['generate_scene_plan', 'generate_scene', 'summarize_scene'] as const) {
    const { prisma, data, calls } = createPrismaStub();
    data.scenes.splice(0);
    data.sceneSummaries.splice(0);
    data.sceneHandoffs.splice(0);
    for (let index = 0; index <= 10; index++) {
      const scope = { projectId: 'project-1', chapterId: 'chapter-1', sceneId: `scene:${index}`, deletedAt: null };
      data.scenes.push({ ...scope, id: scope.sceneId, orderIndex: index, title: `场${index}`, canonStatus: 'confirmed', currentVersionId: `version:${index}` });
      data.sceneVersions.push({ ...scope, id: `version:${index}`, content: '正文', createdAt: new Date(100), updatedAt: new Date(100) });
      for (const canonStatus of ['confirmed', 'draft']) {
        data.sceneSummaries.push({ ...scope, id: `summary:${index}:${canonStatus}`, canonStatus, sceneVersionId: 'old', createdAt: new Date(index) });
        data.sceneHandoffs.push({ ...scope, id: `handoff:${index}:${canonStatus}`, canonStatus, sceneVersionId: 'old', createdAt: new Date(index) });
      }
    }
    const built = await new ContextBuilderService(prisma as any).preview('project-1', {
      purpose, sceneId: 'scene:10', selectedDraftIds: ['draft-1'],
    });
    assert.equal(calls['scenes.aggregate'], 1);
    assert.equal(calls['scene-version.findFirst'] ?? 0, purpose === 'generate_scene_plan' ? 0 : 1);
    for (const model of ['scene-summary', 'scene-handoff']) {
      assert.equal(calls[`${model}.findMany`] ?? 0, 0);
      assert.equal(calls[`${model}.findFirst`] ?? 0, 0);
    }
    assert.deepEqual(built.payload.selectedDrafts.map((draft: AnyRecord) => draft.id), ['draft-1']);
    assert.equal(data.generatedDrafts[1].status, 'pending');
    const summaryRefs = built.sourceRefs.filter((ref) => ref.type === 'scene_summary');
    const handoffRefs = built.sourceRefs.filter((ref) => ref.type === 'scene_handoff');
    assert.equal(summaryRefs.length, purpose === 'summarize_scene' ? 0 : 10);
    assert.equal(handoffRefs.length, purpose === 'summarize_scene' ? 1 : 10);
    assert.ok([...summaryRefs, ...handoffRefs].every((ref) => ref.stale === true && ref.id.endsWith(':confirmed')));
    if (purpose !== 'summarize_scene') {
      assert.deepEqual(summaryRefs.map((ref) => ref.id), Array.from({ length: 10 }, (_, index) => `summary:${index}:confirmed`));
      assert.deepEqual(handoffRefs.map((ref) => ref.id), Array.from({ length: 10 }, (_, index) => `handoff:${index}:confirmed`));
    } else {
      assert.equal(built.payload.currentVersion.id, 'version:10');
      assert.equal(handoffRefs[0].id, built.payload.previousHandoff.id, 'only the actual selected recap handoff is referenced');
    }
  }
});

test('B4 explicit target plan keeps recap scope when a separate volumeId is supplied', async () => {
  const { prisma, data, calls } = createPrismaStub();
  data.chapterPlans[1].volumeId = null;
  data.chapters.push({ ...data.chapters[0], id: 'unassigned', volumeId: null, currentVersionId: 'unassigned-body' });
  data.chapterVersions.push({ chapterId: 'unassigned', id: 'unassigned-body', createdAt: new Date(10) });
  data.chapterSummaries.push({ ...data.chapterSummaries[0], chapterId: 'unassigned', id: 'unassigned-summary', chapterVersionId: 'old' });
  const service = new ContextBuilderService(prisma as any);
  const dto = { purpose: 'generate_chapter_plan' as const, planId: 'chapter-plan-confirmed', volumeId: 'volume-1' };
  const first = await service.preview('project-1', dto);
  assert.equal(first.sourceRefs.find((ref) => ref.id === 'unassigned-summary')?.stale, true);
  const before = calls['chapter.currentVersions'];
  assert.deepEqual(await service.preview('project-1', dto), first);
  assert.equal(calls['chapter.currentVersions'] - before, 1);
});

test('all planning, story and writing paths preserve complete ordered outputs', async () => {
  const cases = [
    { purpose: 'generate_project_profile', userInput: '故事', userGuidance: '指导' },
    { purpose: 'generate_volume' },
    { purpose: 'generate_chapter_plan' },
    { purpose: 'generate_chapter_plan', volumeId: 'volume-1' },
    { purpose: 'generate_chapter_plan', planId: 'chapter-plan-confirmed' },
    { purpose: 'generate_chapter_plan', planId: 'chapter-plan-draft' },
    { purpose: 'generate_chapter', chapterId: 'chapter-1' },
    { purpose: 'summarize_chapter', chapterId: 'chapter-1' },
    { purpose: 'generate_chapter_scenes', chapterId: 'chapter-1' },
    { purpose: 'generate_scene_plan', sceneId: 'scene-2' },
    { purpose: 'generate_scene', sceneId: 'scene-2' },
    { purpose: 'summarize_scene', sceneId: 'scene-2' },
    { purpose: 'generate_characters', selectedCharacterIds: ['character-draft'], count: 2 },
    { purpose: 'generate_locations', selectedLocationIds: ['location-1'], count: 1 },
  ] as const;
  const expected = [
    '43ae3d78b6a1b0e4506be0650f0358067c70af0a76dd5a0696c91bdd9b19b72e',
    'faf3c8a52081dbd21a1c9334744a49e399efca829ec98b47b11b9d4648f361b4',
    '8634a0212abca3291fdb82a569d365ffbbf144b76d5bf4c2fbdeee479c0a8bf6',
    '81c3b5a62d7a9a30c921980d0f00dfda4131a83c26c40880fa736355ab253d16',
    '369115473f14c57b1510e32b41949f0a5418aa3556a59b8aa434657a43acc163',
    'b56cc3ee86d71fda1f873469ce5929e7ce87420a85d02c5c5f2568041f3a4244',
    'be23ca326b39bd4a3adcfccea062089623c60888f8154d3ba9438964d0f204b1',
    'ca2b62d5bc52bd196664e1889e7892e2896b1b4f26960556f85fb1c0534e779c',
    'de59aca0ddf7f963513c2ef5e0d9098c5ecef2aa62a1d8ec61fe2e35d8344ad1',
    'c5b1eef1404e7e4df9e309cb0ebdefd140b3f7435c4b258d47b8d5944d458edf',
    '6102f0cac12d6ef8a47d27615493c9a0ee91a84eddf86a30082de5e09a2a8c07',
    '6f3240cda710a14eb97d87ff22c554e2ca2a6821e52d45f1846bd1d1a9f42904',
    'e528708a3e39d633d4284ce88c78d3acfa04b512e748ca0cadd86c3281748108',
    '8d0479606682b5f43f575a6f7f6c6fbe14448d036b46c44bed0ff430b5d3964e',
  ];
  const fingerprints = [];
  for (const dto of cases) {
    const { prisma, data } = createPrismaStub();
    data.chapterPlans[0].volumeId = null;
    data.chapterPlans[1].volumeId = 'volume-1';
    data.sceneVersions.push({ id: 'v2', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-2', content: ' 已激活正文 ', wordCount: 6, source: 'user', deletedAt: null });
    data.scenes[1].currentVersionId = 'v2';
    const builder = new ContextBuilderService(prisma as any);
    const result = await builder.preview('project-1', { ...dto, selectedDraftIds: ['draft-1'], userGuidance: '指导' } as any);
    // Compare the entire legacy context unchanged after removing the approved additive contract.
    if (writingRelationshipCases.some((writing) => writing.purpose === dto.purpose)) {
      const scoped = !['generate_chapter_plan'].includes(dto.purpose) || 'planId' in dto;
      assert.deepEqual(result.payload.memory, { ...emptyMemory(), matchedEntities: scoped ? [
        { entityType: 'character', id: 'character-1', name: '林眠',
          matchedBy: dto.purpose.startsWith('generate_scene') ? 'explicit' : 'name' },
        { entityType: 'location', id: 'location-1', name: '无光遗迹',
          matchedBy: dto.purpose.startsWith('generate_scene') ? 'explicit' : 'name' },
      ] : [] });
      delete result.payload.memory;
      assert.deepEqual(result.payload.writingCraft, { styleExemplars: [], forbiddenPhrases: [], antiAiClicheEnabled: true, stylePreset: 'none' });
      if (['generate_scene', 'generate_scene_plan', 'generate_chapter', 'generate_chapter_scenes'].includes(dto.purpose)) {
        assert.equal(result.payload.continuity.previousSceneTailMissing, true);
        assert.equal(Object.hasOwn(result.payload.continuity, 'previousSceneTailText'), false);
        assert.equal(Object.hasOwn(result.payload.continuity, 'previousSceneTailSource'), false);
        if (['generate_chapter', 'generate_chapter_scenes'].includes(dto.purpose)) {
          assert.deepEqual(result.payload.continuity.crossChapterHandoff, []);
        } else assert.equal(Object.hasOwn(result.payload.continuity, 'crossChapterHandoff'), false);
        delete result.payload.continuity.previousSceneTailMissing;
        delete result.payload.continuity.crossChapterHandoff;
      }
      assert.deepEqual(result.payload.continuity, { earlierVolumeSummaries: [] });
      assert.ok(result.payload.assets.characters.every((row: AnyRecord) => !Object.hasOwn(row, 'stateAsOfChapter')));
      delete result.payload.continuity;
      delete result.payload.writingCraft;
      result.tokenEstimate = Math.ceil(JSON.stringify(result.payload).length / 4);
    }
    fingerprints.push(createHash('sha256').update(JSON.stringify(result)).digest('hex'));
  }
  assert.deepEqual(fingerprints, expected);
});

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
    assert.equal(calls['scenes.aggregate'], 1);
    for (const table of ['scene-plan', 'scene-version', 'scene-summary', 'scene-handoff']) assert.equal(calls[`${table}.findMany`] ?? 0, 0);
    assert.equal(calls['chapter.currentVersions'], 1, 'one additional owner batch for included previous chapter summaries');
    assert.equal(calls['relationship.findMany'] ?? 0, purpose === 'summarize_chapter' ? 0 : 1, 'unbound scenes fall back to one core relationship query');
    if (purpose !== 'summarize_chapter') {
      assert.equal(calls['project.findFirst'], 7, 'preview scope, five Track C directory scopes and one retrieval scope');
      assert.equal(calls['memory.findMany'], 7, 'chapter plan names are scanned without inventing a chapter POV');
      for (const model of ['character', 'location', 'faction', 'species', 'world-rule', 'ability', 'story-item']) {
        assert.equal(calls[`${model}.findMany`], 2, 'one complete directory and one bounded top batch, no mentions in this fixture');
      }
    }
    assert.equal(calls['character-state.findMany'] ?? 0, purpose === 'summarize_chapter' ? 0 : 1, 'one new state batch; first volume has zero summary reads');
    assert.equal(Object.values(calls).reduce((sum, count) => sum + count, 0), purpose === 'generate_chapter_scenes' ? 37 : purpose === 'summarize_chapter' ? 13 : 35);
    console.log('T03 full Prisma reads', purpose, calls, 'total', Object.values(calls).reduce((sum, count) => sum + count, 0));
  }
});

test('real generation and snapshots validate focused assets in one batch set per request', async () => {
  const { prisma, calls, data } = createPrismaStub();
  const builder = new ContextBuilderService(prisma as any);
  let starts = 0;
  const execution = { async start(input: AnyRecord) { starts++; await builder.saveSnapshot(input.context); return { taskId: 'task-1', created: true }; } };
  const generation = new SceneWritingGenerationService(builder, {} as any, execution as any);
  const dto = { chapterId: 'chapter-1', previousChapterCount: 0, mode: 'draft' as const };
  await generation.previewChapterVersion('project-1', dto);
  const assemblyReads = calls['character.findMany'];
  await generation.generateChapterVersion('project-1', dto, true);
  assert.equal(starts, 1);
  assert.equal(data.contextSnapshots.length, 1);
  assert.equal(calls['character.findMany'], assemblyReads + 3, 'generation validates directory, selected and top once before snapshot save');
  await builder.preview('project-1', { purpose: 'generate_chapter', chapterId: 'chapter-1', previousChapterCount: 0 });
  assert.equal(calls['character.findMany'], assemblyReads + 6, 'directory, selected explicit batch and top batch are revalidated once');
  await builder.createSnapshot('project-1', { purpose: 'generate_chapter', chapterId: 'chapter-1', previousChapterCount: 0 });
  assert.equal(calls['character.findMany'], assemblyReads + 9, 'snapshot request validates the same three batches once');
});

test('chapter generation rejects cached deleted, archived, moved or repointed scene sources', async () => {
  for (const change of ['delete', 'archive', 'move', 'version', 'plan'] as const) {
    const { prisma, data } = createPrismaStub();
    data.scenes[0].currentVersionId = 'v1';
    data.sceneVersions.push({ id: 'v1', projectId: 'project-1', chapterId: 'chapter-1', sceneId: 'scene-1', content: 'revoked body', deletedAt: null });
    const builder = new ContextBuilderService(prisma as any);
    const captured: AnyRecord[] = [];
    const execution = { async start(input: AnyRecord) { captured.push(input.context); await builder.saveSnapshot(input.context); return { taskId: 'test', created: true }; } };
    const generation = new SceneWritingGenerationService(builder, {} as any, execution as any);
    const dto = { chapterId: 'chapter-1', mode: 'draft' as const, previousChapterCount: 0 };
    await generation.previewChapterVersion('project-1', dto);
    const scene = data.scenes[0];
    if (change === 'delete') scene.deletedAt = new Date();
    if (change === 'archive') scene.canonStatus = 'archived';
    if (change === 'move') scene.chapterId = 'other-chapter';
    if (change === 'version') scene.currentVersionId = null;
    if (change === 'plan') scene.currentPlanId = null;
    await generation.generateChapterVersion('project-1', dto, true);
    const cold = await new ContextBuilderService(prisma as any).preview('project-1', { purpose: 'generate_chapter', chapterId: 'chapter-1', previousChapterCount: 0 });
    assert.deepEqual(captured[0].payload.scenes, cold.payload.scenes, change);
    assert.deepEqual(captured[0].sourceRefs, cold.sourceRefs, change);
    assert.deepEqual(data.contextSnapshots[0].payload.scenes, cold.payload.scenes, change);
  }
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
  assert.equal(calls['character.findMany'], 6, 'two requests, each with directory, explicit selected and top batches');
  await builder.preview('project-1', dto);
  await builder.preview('project-1', { ...dto, userGuidance: 'different' });
  assert.equal(calls['character.findMany'], 12);
  await assert.rejects(() => builder.preview('project-2', dto), NotFoundException);
  await assert.rejects(() => builder.preview('project-1', { ...dto, previousChapterCount: -1 }), BadRequestException);
  t.mock.method(Date, 'now', () => 11000);
  await builder.preview('project-1', dto);
  assert.equal(calls['character.findMany'], 15);
  data.chapters[1].status = 'archived';
  await assert.rejects(() => builder.preview('project-1', dto), NotFoundException);
  data.chapters[1].status = 'draft';
  await builder.preview('project-1', dto);
  assert.equal(calls['character.findMany'], 18);
  data.projects[0].deletedAt = new Date();
  await assert.rejects(() => builder.preview('project-1', dto), NotFoundException);
});

test('preview cache retains only fifty entries and detects changed selected sources', async () => {
  const { prisma, calls, data } = createPrismaStub();
  const builder = new ContextBuilderService(prisma as any);
  const dto = { purpose: 'generate_chapter' as const, chapterId: 'chapter-1', previousChapterCount: 0 };
  for (let index = 0; index < 51; index++) await builder.preview('project-1', { ...dto, userGuidance: String(index) });
  await builder.preview('project-1', { ...dto, userGuidance: '0' });
  assert.equal(calls['character.findMany'], 156, '52 requests use three bounded batches apiece');
  await builder.preview('project-1', { ...dto, selectedDraftIds: ['draft-1'] });
  data.generatedDrafts.find((draft) => draft.id === 'draft-1')!.status = 'applied';
  const fresh = await builder.preview('project-1', { ...dto, selectedDraftIds: ['draft-1'] });
  assert.equal(fresh.payload.selectedDrafts.length, 0);
  assert.equal(calls['character.findMany'], 162);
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
    assert.equal(calls['relationship.findMany'] ?? 0, purpose === 'generate_chapter' ? 2 : 0, 'explicit scene bindings use two disjoint buckets');
    assert.equal(calls['character-state.findMany'] ?? 0, purpose === 'generate_chapter' ? 1 : 0, 'one additional batched state read, no volume read without a boundary');
    assert.equal(Object.values(calls).reduce((sum, count) => sum + count, 0), purpose === 'generate_chapter' ? 39 : 12);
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
  let countBoundary: (() => void) | undefined;
  prisma.$on('query', (event) => {
    if (event.query.includes('t03-count-boundary')) countBoundary?.();
    else queries.push(event.query);
  });
  const finishQueryEvents = async () => {
    const delivered = new Promise<void>((resolve) => { countBoundary = resolve; });
    // This instrument-only sentinel is excluded above; all business SQL remains counted.
    await prisma.$queryRaw`SELECT 't03-count-boundary'`;
    await delivered;
    countBoundary = undefined;
  };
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
    const planning = new PlanningService(prisma as any);
    queries.splice(0);
    const planningProfile = await planning.findChapterPlanningProfile(project.id, chapter.id, volume.id);
    assert.equal(queries.length, 1);
    assert.deepEqual(planningProfile.volume, await planning.findActiveVolume(project.id, volume.id));
    assert.deepEqual(planningProfile.chapterPlan, await planning.findChapterPlanForContext(project.id, chapter.id));
    const scenesService = new ScenesService(prisma as any);
    queries.splice(0);
    const profiles = await scenesService.listChapterSceneProfilesForContext(project.id, chapter.id, true);
    assert.equal(queries.length, 1);
    assert.equal(profiles.scenes.length, 10);
    assert.deepEqual(profiles.scenes, await scenesService.listChapterScenes(project.id, chapter.id));
    for (const scene of profiles.scenes) {
      assert.deepEqual(profiles.plans.get(scene.id), await scenesService.findPlanForContext(project.id, scene));
      assert.deepEqual(profiles.versions.get(scene.id), await scenesService.findCurrentVersionForContext(project.id, scene));
      assert.deepEqual(profiles.summaries.find((row) => row.sceneId === scene.id), await scenesService.findConfirmedSummary(project.id, chapter.id, scene.id));
      assert.deepEqual(profiles.handoffs.find((row) => row.sceneId === scene.id), await scenesService.findConfirmedHandoff(project.id, chapter.id, scene.id));
    }
    const firstScene = profiles.scenes[0];
    const confirmedPlan = await prisma.scenePlan.create({ data: { projectId: project.id, chapterId: chapter.id, sceneId: firstScene.id, canonStatus: 'confirmed', constraints: { nested: [true, '中文'] } } });
    const newestDraft = await prisma.scenePlan.create({ data: { projectId: project.id, chapterId: chapter.id, sceneId: firstScene.id, canonStatus: 'draft' } });
    await prisma.sceneSummary.create({ data: { projectId: project.id, chapterId: chapter.id, sceneId: firstScene.id, summary: '最新', canonStatus: 'confirmed', newFacts: [{ nested: 'value' }] } });
    await prisma.sceneSummary.create({ data: { projectId: project.id, chapterId: chapter.id, sceneId: firstScene.id, summary: '已删', canonStatus: 'confirmed', deletedAt: new Date() } });
    for (const currentPlanId of [firstScene.currentPlanId, null, newestDraft.id]) {
      await prisma.scene.update({ where: { id: firstScene.id }, data: { currentPlanId } });
      const scene = await prisma.scene.findUniqueOrThrow({ where: { id: firstScene.id } });
      const aggregated = await scenesService.listChapterSceneProfilesForContext(project.id, chapter.id, true);
      assert.deepEqual(aggregated.plans.get(scene.id), await scenesService.findPlanForContext(project.id, scene));
      assert.deepEqual(aggregated.summaries.find((row) => row.sceneId === scene.id), await scenesService.findConfirmedSummary(project.id, chapter.id, scene.id));
      if (!currentPlanId) assert.equal(aggregated.plans.get(scene.id)?.id, confirmedPlan.id);
    }
    await prisma.scene.update({ where: { id: firstScene.id }, data: { currentPlanId: firstScene.currentPlanId, currentVersionId: profiles.scenes[1].currentVersionId } });
    assert.equal((await scenesService.listChapterSceneProfilesForContext(project.id, chapter.id, true)).versions.has(firstScene.id), false);
    await prisma.scene.update({ where: { id: firstScene.id }, data: { currentVersionId: firstScene.currentVersionId } });
    await prisma.$transaction(async (tx) => {
      queries.splice(0);
      await planning.withClient(tx).findChapterPlanningProfile(project.id, chapter.id, volume.id);
      assert.equal(queries.length, 1);
      queries.splice(0);
      await scenesService.withClient(tx).listChapterSceneProfilesForContext(project.id, chapter.id, false);
      assert.equal(queries.length, 1);
      assert.equal(queries[0].includes('"SceneVersion"'), false);
    });
    const chapterPlan = await prisma.chapterPlan.findFirstOrThrow({ where: { chapterId: chapter.id } });
    const draftPlan = await prisma.chapterPlan.create({ data: { projectId: project.id, chapterId: chapter.id, canonStatus: 'draft', title: 'fallback' } });
    assert.equal((await planning.findChapterPlanningProfile(project.id, chapter.id, volume.id)).chapterPlan?.id, chapterPlan.id);
    await prisma.chapterPlan.update({ where: { id: chapterPlan.id }, data: { status: 'archived' } });
    assert.equal((await planning.findChapterPlanningProfile(project.id, chapter.id, volume.id)).chapterPlan?.id, draftPlan.id);
    await prisma.chapterPlan.update({ where: { id: chapterPlan.id }, data: { status: 'planned' } });
    console.log('T03 aggregate semantics: current/confirmed/draft, nested JSON, soft-delete, paired pointers and transaction one-SQL verified');
    queries.splice(0);
    await prisma.scene.findMany({
      where: { projectId: project.id, chapterId: chapter.id, deletedAt: null },
      include: {
        plans: { where: { deletedAt: null, canonStatus: { not: 'archived' } }, orderBy: { createdAt: 'desc' } },
        versions: { where: { deletedAt: null } },
        summaries: { where: { deletedAt: null, canonStatus: 'confirmed' }, orderBy: { createdAt: 'desc' } },
        handoffs: { where: { deletedAt: null, canonStatus: 'confirmed' }, orderBy: { createdAt: 'desc' } },
      },
    });
    assert.equal(queries.length, 5);
    console.log('T03 ordinary scene relation include SQL', queries.length);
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
    queries.splice(0);
    const progress = await new ChaptersService(prisma as any).listChaptersProgress(project.id);
    await finishQueryEvents();
    assert.equal(queries.length, 6);
    assert.equal(progress.items.find((item) => item.chapterId === chapter.id)?.sceneCount, 10);
    console.log('T03 integrated T01 chapter progress SQL', queries.length);
    for (const purpose of ['generate_chapter', 'summarize_chapter'] as const) {
      queries.splice(0);
      const result = await builder.preview(project.id, { purpose, chapterId: chapter.id });
      await finishQueryEvents();
      assert.equal(result.payload.scenes.length, 10);
      const sceneReads = queries.filter((query) => /FROM "public"\."Scene(?:Plan|Version|Summary|Handoff)"/.test(query)).length;
      assert.equal(sceneReads, 0);
      assert.equal(queries.filter((query) => query.includes('to_jsonb(s) AS scene')).length, 1);
      console.log('T03 cold query tables', purpose, queries.map((query) => query.match(/FROM\s+"(?:public"\.")?(\w+)"/)?.[1] ?? 'aggregate'));
      assert.equal(queries.length, 12);
      console.log('T03 PostgreSQL complete count', purpose, queries.length, 'scene profile SQL=1, individual scene children', sceneReads);
    }
    const generationBuilder = new ContextBuilderService(prisma as any);
    const execution = { async start(input: AnyRecord) { await generationBuilder.saveSnapshot(input.context); return { taskId: 'test', created: true }; } };
    const generation = new SceneWritingGenerationService(generationBuilder, {} as any, execution as any);
    const dto = { chapterId: chapter.id, mode: 'draft' as const, previousChapterCount: 3 };
    queries.splice(0);
    await generation.previewChapterVersion(project.id, dto);
    await finishQueryEvents();
    assert.equal(queries.length, 12);
    queries.splice(0);
    await generation.generateChapterVersion(project.id, dto, true);
    await finishQueryEvents();
    assert.equal(queries.filter((query) => /FROM "public"\."Scene(?:Plan|Version|Summary|Handoff)"/.test(query)).length, 0);
    assert.equal(queries.filter((query) => /INSERT INTO "public"\."ContextSnapshot"/.test(query)).length, 1);
    assert.equal(queries.length, 5);
    assert.equal(queries.filter((query) => query.includes('to_jsonb(s) AS scene')).length, 1);
    assert.equal(queries.filter((query) => /FROM "public"\."(?:Character|Location|Faction|Species|WorldRule|WorldItem|StoryItem|Ability)"/.test(query)).length, 0);
    console.log('T03 PostgreSQL generation after preview', queries.length, 'SQL, scene validation=1, full context rebuild=0, asset reads=0, snapshot insert=1');
    const sourceTask = await prisma.generationTask.create({ data: { projectId: project.id, type: 'generateChapter' } });
    const draft = await prisma.generatedDraft.create({ data: { projectId: project.id, targetType: 'chapter_version', targetId: chapter.id, draftType: 'write', sourceTaskId: sourceTask.id, payload: { content: 'selected' } } });
    queries.splice(0);
    await new ContextBuilderService(prisma as any).preview(project.id, { purpose: 'generate_chapter', chapterId: chapter.id, selectedDraftIds: [draft.id] });
    await finishQueryEvents();
    assert.equal(queries.length, 13);
    console.log('T03 PostgreSQL explicit selected draft cold SQL', queries.length);
    assert.equal(queries.filter((query) => /FROM "public"\."GeneratedDraft"/.test(query)).length, 1);
    const draftsService = new AiDraftsService(prisma as any);
    const projectsService = new ProjectsService(prisma as any);
    const chapterService = new ChaptersService(prisma as any);
    await prisma.generatedDraft.create({ data: { projectId: project.id, targetType: 'chapter_version', targetId: 'other', draftType: 'write', sourceTaskId: sourceTask.id, status: 'applied', payload: {} } });
    await prisma.generatedDraft.create({ data: { projectId: project.id, targetType: 'chapter_version', targetId: chapter.id, draftType: 'write', sourceTaskId: sourceTask.id, deletedAt: new Date(), payload: {} } });
    const otherDraft = await prisma.generatedDraft.create({ data: { projectId: project.id, targetType: 'chapter_version', targetId: 'other', draftType: 'write', sourceTaskId: sourceTask.id, payload: { nested: ['中文', { value: true }] }, updatedAt: new Date('2030-01-01') } });
    for (const [ids, target] of [[[draft.id, otherDraft.id], undefined], [[], chapter.id], [[otherDraft.id], chapter.id]] as Array<[string[], string | undefined]>) {
      const selection = draftsService.contextSelection(project.id, ids, target);
      queries.splice(0);
      const selectedProject = await projectsService.getActiveProjectForContext(project.id, selection);
      await finishQueryEvents();
      assert.equal(queries.length, 2);
      assert.equal(queries.filter((query) => /FROM "public"\."GeneratedDraft"/.test(query)).length, 1);
      assert.deepEqual(selectedProject!.generatedDrafts, await draftsService.listForContext(project.id, ids, target));
      assert.ok(selectedProject!.generatedDrafts.every((item) => item.createdAt instanceof Date && item.updatedAt instanceof Date));
    }
    await prisma.$transaction(async (tx) => {
      const scoped = chapterService.withClient(tx);
      const verified = await scoped.verifyProjectForChapterContext(project.id, tx, draftsService.contextSelection(project.id, [draft.id]));
      assert.ok(verified && 'generatedDrafts' in verified);
      assert.equal(await scoped.findChapterContextProfile(project.id, chapter.id, 3, { ...verified }), null);
      assert.equal(await chapterService.findChapterContextProfile(project.id, chapter.id, 3, verified), null);
      assert.equal(await scoped.findChapterContextProfile('wrong', chapter.id, 3, verified), null);
      assert.ok(await scoped.findChapterContextProfile(project.id, chapter.id, 3, verified));
      assert.equal(await scoped.findChapterContextProfile(project.id, chapter.id, 3, verified), null);
    });
    const selectedBuilder = new ContextBuilderService(prisma as any);
    const selectedGeneration = new SceneWritingGenerationService(selectedBuilder, {} as any, {
      async start(input: AnyRecord) { await selectedBuilder.saveSnapshot(input.context); return { taskId: 'selected', created: true }; },
    } as any);
    const selectedDto = { ...dto, selectedDraftIds: [draft.id] };
    await selectedGeneration.previewChapterVersion(project.id, selectedDto);
    queries.splice(0);
    await selectedGeneration.generateChapterVersion(project.id, selectedDto, true);
    await finishQueryEvents();
    assert.equal(queries.length, 6);
    const saved = await prisma.contextSnapshot.findFirstOrThrow({ where: { projectId: project.id }, orderBy: { createdAt: 'desc' } });
    assert.equal('generatedDrafts' in (saved.payload as AnyRecord).project, false);
    const selected = await selectedBuilder.preview(project.id, { purpose: 'generate_chapter', chapterId: chapter.id, selectedDraftIds: [draft.id] });
    assert.equal(selected.payload.selectedDrafts.length, 1);
    await prisma.generatedDraft.update({ where: { id: draft.id }, data: { status: 'applied' } });
    const revoked = await selectedBuilder.preview(project.id, { purpose: 'generate_chapter', chapterId: chapter.id, selectedDraftIds: [draft.id] });
    assert.equal(revoked.payload.selectedDrafts.length, 0);
    await prisma.generatedDraft.update({ where: { id: draft.id }, data: { status: 'pending' } });
    await selectedBuilder.preview(project.id, { purpose: 'generate_chapter', chapterId: chapter.id, selectedDraftIds: [draft.id] });
    await prisma.generatedDraft.update({ where: { id: draft.id }, data: { deletedAt: new Date() } });
    assert.equal((await selectedBuilder.preview(project.id, { purpose: 'generate_chapter', chapterId: chapter.id, selectedDraftIds: [draft.id] })).payload.selectedDrafts.length, 0);
    const wrongProject = await projectsService.getActiveProjectForContext('missing-project', draftsService.contextSelection(project.id, [otherDraft.id]));
    assert.equal(wrongProject, null);
    const foreignProject = await prisma.project.create({ data: { title: 'foreign draft scope' } });
    try {
      const foreignDraft = await prisma.generatedDraft.create({ data: { projectId: foreignProject.id, targetType: 'chapter_version', targetId: chapter.id, draftType: 'write', sourceTaskId: sourceTask.id, payload: {} } });
      const filtered = await projectsService.getActiveProjectForContext(project.id, draftsService.contextSelection(project.id, [foreignDraft.id]));
      assert.deepEqual(filtered!.generatedDrafts, []);
    } finally {
      await prisma.project.delete({ where: { id: foreignProject.id } });
    }
    const targetDraft = await prisma.generatedDraft.create({ data: { projectId: project.id, targetType: 'chapter_version', targetId: chapter.id, draftType: 'write', sourceTaskId: sourceTask.id, payload: {} } });
    queries.splice(0);
    const included = await new ContextBuilderService(prisma as any).preview(project.id, { purpose: 'summarize_chapter', chapterId: chapter.id, selectedDraftIds: [otherDraft.id], includeDrafts: true });
    await finishQueryEvents();
    assert.equal(queries.length, 13);
    assert.deepEqual(included.payload.selectedDrafts.map((item: AnyRecord) => item.id), [otherDraft.id, targetDraft.id]);
    console.log('T03 relation query scope/selection/date/OR/revocation verified; explicit hot SQL=6; snapshot relation fields=0');
    await prisma.chapter.update({ where: { id: chapter.id }, data: { volumeId: null, currentVersionId: null } });
    for (const purpose of ['generate_chapter', 'summarize_chapter'] as const) {
      queries.splice(0);
      await new ContextBuilderService(prisma as any).preview(project.id, { purpose, chapterId: chapter.id, previousChapterCount: 0 });
      await finishQueryEvents();
      assert.equal(queries.length, 12);
      console.log('T03 PostgreSQL minimum', purpose, queries.length);
    }
    await prisma.project.update({ where: { id: project.id }, data: { deletedAt: new Date() } });
    await assert.rejects(() => selectedBuilder.preview(project.id, { purpose: 'generate_chapter', chapterId: chapter.id, selectedDraftIds: [otherDraft.id] }), NotFoundException);
  } finally {
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.$disconnect();
  }
});

if (process.env.T03_TEST_DATABASE_URL) test('direct scene generation rechecks edited current plan before consuming preview cache', async () => {
  const prisma = new PrismaClient({ datasourceUrl: process.env.T03_TEST_DATABASE_URL });
  const project = await prisma.project.create({ data: { title: 'C2 direct scene source' } });
  try {
    const chapter = await prisma.chapter.create({ data: { projectId: project.id, title: 'target' } });
    const scenes = new ScenesService(prisma as any);
    const scene = await scenes.createScene(project.id, chapter.id, {});
    const plan = await scenes.createPlan(project.id, scene.id, { goal: 'old goal' });
    await scenes.activatePlan(project.id, scene.id, plan.id);
    const builder = new ContextBuilderService(prisma as any);
    let captured: AnyRecord | undefined;
    const execution = { async start(input: AnyRecord) { captured = input.context; await builder.saveSnapshot(input.context); return { taskId: 'test', created: true }; } };
    const generation = new SceneWritingGenerationService(builder, {} as any, execution as any);
    const dto = { sceneId: scene.id, chapterId: chapter.id, mode: 'draft' as const, previousChapterCount: 0 };
    await generation.previewSceneVersion(project.id, dto);
    await scenes.updatePlan(project.id, plan.id, { goal: 'new goal' });
    await generation.generateSceneVersion(project.id, dto, true);
    const cold = await new ContextBuilderService(prisma as any).preview(project.id, { purpose: 'generate_scene', sceneId: scene.id, chapterId: chapter.id, previousChapterCount: 0 });
    assert.equal(captured!.payload.scenePlan.goal, cold.payload.scenePlan.goal);
    const snapshot = await prisma.contextSnapshot.findFirstOrThrow({ where: { projectId: project.id } });
    assert.equal((snapshot.payload as AnyRecord).scenePlan.goal, 'new goal');
    console.log('C2 direct scene currentPlanId unchanged: generated goal equals cold new goal');
  } finally {
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.$disconnect();
  }
});

if (process.env.T03_TEST_DATABASE_URL) test('direct scene generation revalidates current plan and version availability and ownership', async () => {
  const prisma = new PrismaClient({ datasourceUrl: process.env.T03_TEST_DATABASE_URL });
  const project = await prisma.project.create({ data: { title: 'C2 availability' } });
  const foreign = await prisma.project.create({ data: { title: 'foreign' } });
  try {
    const chapter = await prisma.chapter.create({ data: { projectId: project.id, title: 'target' } });
    const other = await prisma.chapter.create({ data: { projectId: project.id, title: 'other' } });
    const scenes = new ScenesService(prisma as any);
    for (const change of ['delete-plan', 'archive-plan', 'edit-version', 'same-pointer-version', 'delete-version', 'wrong-version', 'move-chapter', 'move-project'] as const) {
      const scene = await scenes.createScene(project.id, chapter.id, { title: change });
      const plan = await scenes.createPlan(project.id, scene.id, { goal: 'before' });
      const version = await scenes.createVersion(project.id, scene.id, { content: 'before body' });
      await scenes.activatePlan(project.id, scene.id, plan.id);
      await scenes.activateVersion(project.id, scene.id, version.id);
      const builder = new ContextBuilderService(prisma as any);
      let captured: AnyRecord | undefined;
      const execution = { async start(input: AnyRecord) { captured = input.context; await builder.saveSnapshot(input.context); return { taskId: change, created: true }; } };
      const generation = new SceneWritingGenerationService(builder, {} as any, execution as any);
      const dto = { sceneId: scene.id, chapterId: chapter.id, mode: 'draft' as const, previousChapterCount: 0 };
      await generation.previewSceneVersion(project.id, dto);
      if (change === 'delete-plan') {
        await scenes.deletePlan(project.id, plan.id);
        await prisma.scene.update({ where: { id: scene.id }, data: { currentPlanId: plan.id } });
      }
      if (change === 'archive-plan') await prisma.scenePlan.update({ where: { id: plan.id }, data: { canonStatus: 'archived' } });
      if (change === 'edit-version') await scenes.updateVersion(project.id, version.id, { content: 'after body' });
      if (change === 'same-pointer-version') await prisma.sceneVersion.update({ where: { id: version.id }, data: { content: 'changed at same pointer' } });
      if (change === 'delete-version') {
        await scenes.deleteVersion(project.id, version.id);
        await prisma.scene.update({ where: { id: scene.id }, data: { currentVersionId: version.id } });
      }
      if (change === 'wrong-version') {
        const foreignScene = await scenes.createScene(project.id, other.id, { title: 'foreign pointer' });
        const foreignVersion = await scenes.createVersion(project.id, foreignScene.id, { content: 'foreign body' });
        await prisma.scene.update({ where: { id: scene.id }, data: { currentVersionId: foreignVersion.id } });
      }
      if (change === 'move-chapter') await prisma.scene.update({ where: { id: scene.id }, data: { chapterId: other.id } });
      if (change === 'move-project') await prisma.scene.update({ where: { id: scene.id }, data: { projectId: foreign.id } });
      const coldBuilder = new ContextBuilderService(prisma as any);
      const cold = await coldBuilder.preview(project.id, { purpose: 'generate_scene', sceneId: scene.id, chapterId: chapter.id, previousChapterCount: 0 })
        .then((value) => ({ value, error: undefined }), (error: Error) => ({ value: undefined, error }));
      if (cold.error) {
        await assert.rejects(() => generation.generateSceneVersion(project.id, dto, true), (error: Error) => error.constructor === cold.error!.constructor && error.message === cold.error!.message);
        assert.equal(captured, undefined);
      } else {
        await generation.generateSceneVersion(project.id, dto, true);
        for (const key of ['scene', 'scenePlan', 'currentVersion']) assert.deepEqual(captured!.payload[key] ?? null, cold.value!.payload[key] ?? null, change);
        assert.deepEqual(captured!.sourceRefs, cold.value!.sourceRefs, change);
        const snapshot = await prisma.contextSnapshot.findFirstOrThrow({ where: { projectId: project.id, sceneId: scene.id }, orderBy: { createdAt: 'desc' } });
        assert.deepEqual((snapshot.payload as AnyRecord).currentVersion ?? null, cold.value!.payload.currentVersion ?? null, change);
      }
    }
    console.log('C2 direct scene plan delete/archive, version revision/delete/wrong pointer and chapter/project move match cold behavior');
  } finally {
    await prisma.project.deleteMany({ where: { id: { in: [project.id, foreign.id] } } });
    await prisma.$disconnect();
  }
});

if (process.env.T03_TEST_DATABASE_URL) test('PostgreSQL generation cannot save revoked scene sources from preview cache', async () => {
  const prisma = new PrismaClient({ datasourceUrl: process.env.T03_TEST_DATABASE_URL });
  const project = await prisma.project.create({ data: { title: 'C1 revocation' } });
  try {
    const chapter = await prisma.chapter.create({ data: { projectId: project.id, title: '目标' } });
    const destination = await prisma.chapter.create({ data: { projectId: project.id, title: '移动目标' } });
    const service = new ScenesService(prisma as any);
    for (const change of ['delete', 'archive', 'move', 'version', 'plan', 'deleted_version', 'summary', 'handoff'] as const) {
      const scene = await service.createScene(project.id, chapter.id, { title: change });
      const version = await service.createVersion(project.id, scene.id, { content: 'revoked scene body' });
      const plan = await service.createPlan(project.id, scene.id, { title: 'current draft' });
      await service.activateVersion(project.id, scene.id, version.id);
      await service.activatePlan(project.id, scene.id, plan.id);
      const summary = await prisma.sceneSummary.create({ data: { projectId: project.id, chapterId: chapter.id, sceneId: scene.id, summary: '已确认', canonStatus: 'confirmed' } });
      const handoff = await prisma.sceneHandoff.create({ data: { projectId: project.id, chapterId: chapter.id, sceneId: scene.id, canonStatus: 'confirmed' } });
      const builder = new ContextBuilderService(prisma as any);
      let context: AnyRecord | undefined;
      const execution = { async start(input: AnyRecord) { context = input.context; await builder.saveSnapshot(input.context); return { taskId: 'test', created: true }; } };
      const generation = new SceneWritingGenerationService(builder, {} as any, execution as any);
      const dto = { chapterId: chapter.id, mode: 'draft' as const, previousChapterCount: 0 };
      await generation.previewChapterVersion(project.id, dto);
      if (change === 'delete') await service.deleteScene(project.id, scene.id);
      if (change === 'archive') await service.archiveScene(project.id, scene.id);
      if (change === 'move') await prisma.scene.update({ where: { id: scene.id }, data: { chapterId: destination.id } });
      if (change === 'deleted_version') await prisma.sceneVersion.update({ where: { id: version.id }, data: { deletedAt: new Date() } });
      if (change === 'summary') await prisma.sceneSummary.update({ where: { id: summary.id }, data: { deletedAt: new Date() } });
      if (change === 'handoff') await prisma.sceneHandoff.update({ where: { id: handoff.id }, data: { canonStatus: 'archived' } });
      if (change === 'version') {
        const replacement = await service.createVersion(project.id, scene.id, { content: 'replacement' });
        await service.activateVersion(project.id, scene.id, replacement.id);
      }
      if (change === 'plan') {
        const replacement = await service.createPlan(project.id, scene.id, { title: 'replacement' });
        await service.activatePlan(project.id, scene.id, replacement.id);
      }
      await generation.generateChapterVersion(project.id, dto, true);
      const cold = await new ContextBuilderService(prisma as any).preview(project.id, { purpose: 'generate_chapter', chapterId: chapter.id, previousChapterCount: 0 });
      assert.deepEqual(context!.payload.scenes, cold.payload.scenes, change);
      assert.deepEqual(context!.sourceRefs, cold.sourceRefs, change);
      const snapshot = await prisma.contextSnapshot.findFirstOrThrow({ where: { projectId: project.id }, orderBy: { createdAt: 'desc' } });
      assert.deepEqual((snapshot.payload as AnyRecord).scenes, cold.payload.scenes, change);
    }
    console.log('T03 C1 PostgreSQL delete/archive/move/version/plan revocation: generation and snapshots equal cold context');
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

async function testExtractMemoryRequiresChapterWithoutFallback() {
  const { prisma } = createPrismaStub();
  const service = new ContextBuilderService(prisma as any);

  await assert.rejects(
    () => service.preview('project-1', { purpose: 'extract_memory' }),
    (error) => error instanceof BadRequestException && error.message === 'chapterId is required for extract_memory',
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
  await testExtractMemoryRequiresChapterWithoutFallback();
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
