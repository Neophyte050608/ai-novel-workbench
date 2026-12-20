import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { SearchController } from './search.controller';
import { SearchService, buildSnippet } from './search.service';

type Row = Record<string, any>;

type FixtureData = {
  project?: Row[];
  chapter?: Row[];
  chapterVersion?: Row[];
  scene?: Row[];
  sceneVersion?: Row[];
  character?: Row[];
  location?: Row[];
  faction?: Row[];
  species?: Row[];
  storyItem?: Row[];
  ability?: Row[];
  worldRule?: Row[];
  worldItem?: Row[];
  memoryEntry?: Row[];
  volume?: Row[];
  chapterPlan?: Row[];
  scenePlan?: Row[];
};

function createFixture(seed: FixtureData = {}) {
  const rows: Record<string, Row[]> = {
    project: seed.project ?? [],
    chapter: seed.chapter ?? [],
    chapterVersion: seed.chapterVersion ?? [],
    scene: seed.scene ?? [],
    sceneVersion: seed.sceneVersion ?? [],
    character: seed.character ?? [],
    location: seed.location ?? [],
    faction: seed.faction ?? [],
    species: seed.species ?? [],
    storyItem: seed.storyItem ?? [],
    ability: seed.ability ?? [],
    worldRule: seed.worldRule ?? [],
    worldItem: seed.worldItem ?? [],
    memoryEntry: seed.memoryEntry ?? [],
    volume: seed.volume ?? [],
    chapterPlan: seed.chapterPlan ?? [],
    scenePlan: seed.scenePlan ?? [],
  };

  const calls: Array<{ model: string; method: string; args: Row }> = [];

  function matches(row: Row, where: Row = {}): boolean {
    return Object.entries(where).every(([key, value]: [string, any]) => {
      if (value === undefined) return true;
      if (key === 'OR' && Array.isArray(value)) {
        return value.some((clause) => matches(row, clause));
      }
      if (key === 'AND' && Array.isArray(value)) {
        return value.every((clause) => matches(row, clause));
      }
      if (value && typeof value === 'object' && !(value instanceof Date)) {
        if ('in' in value) return Array.isArray(value.in) && value.in.includes(row[key]);
        if ('contains' in value) {
          const raw = row[key];
          if (typeof raw !== 'string') return false;
          if (value.mode === 'insensitive') {
            return raw.toLowerCase().includes(String(value.contains).toLowerCase());
          }
          return raw.includes(String(value.contains));
        }
        if ('isEmpty' in value) {
          const arr = Array.isArray(row[key]) ? row[key] : [];
          return value.isEmpty ? arr.length === 0 : arr.length > 0;
        }
        if ('has' in value) {
          return Array.isArray(row[key]) && row[key].includes(value.has);
        }
      }
      return row[key] === value;
    });
  }

  function projectRow(row: Row | undefined, select?: Record<string, boolean>) {
    if (!row) return null;
    if (!select) return { ...row };
    return Object.fromEntries(Object.keys(select).filter((k) => select[k]).map((k) => [k, row[k]]));
  }

  const prisma: Record<string, any> = {};
  for (const model of Object.keys(rows)) {
    prisma[model] = {
      findFirst: async (args: Row = {}) => {
        calls.push({ model, method: 'findFirst', args });
        const found = rows[model].find((row) => matches(row, args.where));
        return projectRow(found, args.select);
      },
      findMany: async (args: Row = {}) => {
        calls.push({ model, method: 'findMany', args });
        return rows[model]
          .filter((row) => matches(row, args.where))
          .map((row) => projectRow(row, args.select));
      },
      create: async () => {
        throw new Error(`SearchService must be read-only (unexpected ${model}.create)`);
      },
      update: async () => {
        throw new Error(`SearchService must be read-only (unexpected ${model}.update)`);
      },
      delete: async () => {
        throw new Error(`SearchService must be read-only (unexpected ${model}.delete)`);
      },
    };
  }

  const service = new SearchService(prisma as any);
  const controller = new SearchController(service);
  return { service, controller, calls };
}

test('parameter validation rejects invalid q, scopes, limit and returns 404 for missing or deleted project', async () => {
  const { service, calls } = createFixture({
    project: [
      { id: 'proj-1', deletedAt: null },
      { id: 'proj-deleted', deletedAt: new Date('2026-12-01T00:00:00.000Z') },
    ],
  });

  await assert.rejects(() => service.search('proj-1', {}), BadRequestException);
  await assert.rejects(() => service.search('proj-1', { q: '' }), BadRequestException);
  await assert.rejects(() => service.search('proj-1', { q: '   \t\n  ' }), BadRequestException);
  await assert.rejects(() => service.search('proj-1', { q: 'a'.repeat(101) }), BadRequestException);
  await assert.rejects(
    () => service.search('proj-1', { q: '黑塔', scopes: 'unknown' }),
    BadRequestException,
  );
  await assert.rejects(
    () => service.search('proj-1', { q: '黑塔', scopes: 'chapters,knowledge_chunks' }),
    BadRequestException,
  );
  await assert.rejects(
    () => service.search('proj-1', { q: '黑塔', scopes: ',' }),
    BadRequestException,
  );
  await assert.rejects(
    () => service.search('proj-1', { q: '黑塔', scopes: 'chapters,' }),
    BadRequestException,
  );
  await assert.rejects(
    () => service.search('proj-1', { q: '黑塔', limit: 0 }),
    BadRequestException,
  );
  await assert.rejects(
    () => service.search('proj-1', { q: '黑塔', limit: 51 }),
    BadRequestException,
  );
  await assert.rejects(
    () => service.search('proj-1', { q: '黑塔', limit: -5 }),
    BadRequestException,
  );
  await assert.rejects(
    () => service.search('proj-1', { q: '黑塔', limit: 1.5 }),
    BadRequestException,
  );
  await assert.rejects(
    () => service.search('proj-1', { q: '黑塔', limit: 'abc' }),
    BadRequestException,
  );
  await assert.rejects(
    () => service.search('proj-1', { q: '黑塔', limit: '' }),
    BadRequestException,
  );
  assert.equal(calls.length, 0, 'invalid query parameters should fail before hitting Prisma');

  await assert.rejects(
    () => service.search('proj-missing', { q: '黑塔' }),
    NotFoundException,
  );
  await assert.rejects(
    () => service.search('proj-deleted', { q: '黑塔' }),
    NotFoundException,
  );

  const valid = await service.search('proj-1', {
    q: `  ${'a'.repeat(100)}  `,
    scopes: 'chapters, scenes, chapters',
    limit: '50',
  });
  assert.equal(valid.query.length, 100);
  assert.deepEqual(valid.scopes, ['chapters', 'scenes']);
  assert.equal(valid.limit, 50);
  assert.deepEqual(valid.totalsByScope, { chapters: 0, scenes: 0 });
  assert.equal(valid.total, 0);
});

test('searches all 5 scopes, filters soft-deleted/cross-project rows, and excludes inactive chapter/scene versions', async () => {
  const { service, calls } = createFixture({
    project: [{ id: 'proj-1', deletedAt: null }],
    chapter: [
      {
        id: 'ch-1',
        projectId: 'proj-1',
        volumeId: 'vol-1',
        title: '第一章 雨夜启程',
        plannedTitle: null,
        summary: '主角抵达码头',
        orderIndex: 0,
        currentVersionId: 'cv-active',
        updatedAt: new Date('2026-12-20T01:00:00.000Z'),
        deletedAt: null,
      },
      {
        id: 'ch-old-only',
        projectId: 'proj-1',
        volumeId: 'vol-1',
        title: '第二章 港口风波',
        plannedTitle: null,
        summary: '没有目标关键词',
        orderIndex: 1,
        currentVersionId: 'cv-2-active',
        updatedAt: new Date('2026-12-20T02:00:00.000Z'),
        deletedAt: null,
      },
      {
        id: 'ch-deleted',
        projectId: 'proj-1',
        volumeId: 'vol-1',
        title: '雾灯遗章',
        plannedTitle: null,
        summary: null,
        orderIndex: 2,
        currentVersionId: null,
        updatedAt: new Date('2026-12-20T03:00:00.000Z'),
        deletedAt: new Date('2026-12-20T03:10:00.000Z'),
      },
      {
        id: 'ch-other-proj',
        projectId: 'proj-2',
        volumeId: null,
        title: '雾灯跨项目',
        plannedTitle: null,
        summary: null,
        orderIndex: 0,
        currentVersionId: null,
        updatedAt: new Date('2026-12-20T03:00:00.000Z'),
        deletedAt: null,
      },
    ],
    chapterVersion: [
      {
        id: 'cv-active',
        chapterId: 'ch-1',
        content: '码头尽头亮起一盏雾灯，照亮了潮湿的石阶。',
      },
      {
        id: 'cv-2-stale',
        chapterId: 'ch-old-only',
        content: '旧版本里曾写过雾灯，但正文已经被完全重写。',
      },
      {
        id: 'cv-2-active',
        chapterId: 'ch-old-only',
        content: '重写后的正文只剩下海浪声与铁链撞击声。',
      },
    ],
    scene: [
      {
        id: 'sc-1',
        projectId: 'proj-1',
        chapterId: 'ch-1',
        title: '暗巷接头',
        goal: '确认联络信号',
        orderIndex: 0,
        currentVersionId: 'sv-1-active',
        updatedAt: new Date('2026-12-20T01:30:00.000Z'),
        deletedAt: null,
      },
      {
        id: 'sc-old-only',
        projectId: 'proj-1',
        chapterId: 'ch-1',
        title: '船舱密谈',
        goal: '交换情报',
        orderIndex: 1,
        currentVersionId: 'sv-2-active',
        updatedAt: new Date('2026-12-20T01:40:00.000Z'),
        deletedAt: null,
      },
    ],
    sceneVersion: [
      {
        id: 'sv-1-active',
        projectId: 'proj-1',
        chapterId: 'ch-1',
        sceneId: 'sc-1',
        content: '他在巷口提着青铜雾灯等了半刻钟。',
        deletedAt: null,
      },
      {
        id: 'sv-2-stale',
        projectId: 'proj-1',
        chapterId: 'ch-1',
        sceneId: 'sc-old-only',
        content: '历史废稿提到了雾灯，绝不应该被搜出来。',
        deletedAt: null,
      },
      {
        id: 'sv-2-active',
        projectId: 'proj-1',
        chapterId: 'ch-1',
        sceneId: 'sc-old-only',
        content: '正式版本改成了油纸伞和铜钥匙。',
        deletedAt: null,
      },
    ],
    character: [
      {
        id: 'char-1',
        projectId: 'proj-1',
        name: '林砚',
        aliases: ['雾灯守夜人'],
        role: '主角',
        roleType: 'protagonist',
        personality: '沉静',
        motivation: null,
        background: null,
        appearance: null,
        arc: null,
        updatedAt: new Date('2026-12-20T02:00:00.000Z'),
        deletedAt: null,
      },
    ],
    memoryEntry: [
      {
        id: 'mem-1',
        projectId: 'proj-1',
        type: 'thread',
        title: '雾灯失窃案',
        content: '码头仓库丢失三盏特制灯具。',
        evidenceSummary: '第一章目击证词',
        originChapterId: 'ch-1',
        originSceneId: 'sc-1',
        updatedAt: new Date('2026-12-20T02:30:00.000Z'),
        deletedAt: null,
      },
    ],
    volume: [
      {
        id: 'vol-1',
        projectId: 'proj-1',
        title: '卷一 雾灯海港',
        orderIndex: 0,
        summary: '海港篇开端',
        goal: '揭开走私网',
        updatedAt: new Date('2026-12-20T02:20:00.000Z'),
        deletedAt: null,
      },
    ],
    chapterPlan: [
      {
        id: 'cp-1',
        projectId: 'proj-1',
        volumeId: 'vol-1',
        chapterId: 'ch-1',
        title: '第一章计划',
        goal: '引出线索',
        outline: '夜色中依靠雾灯识别暗桩',
        orderIndex: 0,
        updatedAt: new Date('2026-12-20T02:10:00.000Z'),
        deletedAt: null,
      },
    ],
    scenePlan: [
      {
        id: 'sp-1',
        projectId: 'proj-1',
        chapterId: 'ch-1',
        sceneId: 'sc-1',
        title: '场景一计划',
        goal: '完成接头',
        outline: '二人核对暗号',
        conflict: '巡夜队发现雾灯火光',
        orderIndex: 0,
        updatedAt: new Date('2026-12-20T02:05:00.000Z'),
        deletedAt: null,
      },
    ],
  });

  const res = await service.search('proj-1', { q: '雾灯' });
  assert.equal(res.projectId, 'proj-1');
  assert.equal(res.query, '雾灯');
  assert.deepEqual(res.scopes, ['chapters', 'scenes', 'entities', 'memories', 'plans']);
  assert.equal(res.limit, 20);
  assert.deepEqual(res.totalsByScope, {
    chapters: 1,
    scenes: 1,
    entities: 1,
    memories: 1,
    plans: 3,
  });
  assert.equal(res.total, 7);

  const ids = res.items.map((item) => item.id);
  assert.ok(ids.includes('ch-1'));
  assert.ok(!ids.includes('ch-old-only'), 'inactive ChapterVersion must never be searched');
  assert.ok(!ids.includes('ch-deleted'), 'soft-deleted Chapter must be excluded');
  assert.ok(!ids.includes('ch-other-proj'), 'other project Chapter must be excluded');
  assert.ok(ids.includes('sc-1'));
  assert.ok(!ids.includes('sc-old-only'), 'inactive SceneVersion must never be searched');
  assert.ok(ids.includes('char-1'));
  assert.ok(ids.includes('mem-1'));
  assert.ok(ids.includes('vol-1'));
  assert.ok(ids.includes('cp-1'));
  assert.ok(ids.includes('sp-1'));

  const memoryHit = res.items.find((item) => item.id === 'mem-1')!;
  assert.equal(memoryHit.chapterId, 'ch-1');
  assert.equal(memoryHit.sceneId, 'sc-1');

  const scenePlanHit = res.items.find((item) => item.id === 'sp-1')!;
  assert.equal(scenePlanHit.matchedField, 'conflict');
  assert.equal(scenePlanHit.score, 60);

  // Scoped search only queries selected scopes
  calls.length = 0;
  const memoriesOnly = await service.search('proj-1', { q: '雾灯', scopes: 'memories' });
  assert.deepEqual(memoriesOnly.scopes, ['memories']);
  assert.deepEqual(memoriesOnly.totalsByScope, { memories: 1 });
  assert.equal(memoriesOnly.total, 1);
  assert.deepEqual(
    calls.map((c) => c.model),
    ['project', 'memoryEntry'],
  );
});

test('covers all 8 entity types and case-insensitive aliases/tags substring matching', async () => {
  const ts = new Date('2026-12-20T01:00:00.000Z');
  const { service } = createFixture({
    project: [{ id: 'proj-1', deletedAt: null }],
    character: [
      {
        id: 'char-alias',
        projectId: 'proj-1',
        name: '陈默',
        aliases: ['西街老陈', 'Master Chen'],
        role: '线人',
        roleType: 'supporting',
        personality: null,
        motivation: null,
        background: '常年在港边卖茶。',
        appearance: null,
        arc: null,
        updatedAt: ts,
        deletedAt: null,
      },
      {
        id: 'char-bg',
        projectId: 'proj-1',
        name: '沈青',
        aliases: [],
        role: '捕快',
        roleType: null,
        personality: null,
        motivation: '追查老陈失踪之谜',
        background: null,
        appearance: null,
        arc: null,
        updatedAt: ts,
        deletedAt: null,
      },
    ],
    location: [
      {
        id: 'loc-1',
        projectId: 'proj-1',
        name: '青石巷',
        aliases: ['老陈茶馆旧址'],
        locationType: 'street',
        narrativeRole: null,
        summary: '城南老街',
        description: null,
        updatedAt: ts,
        deletedAt: null,
      },
    ],
    faction: [
      {
        id: 'fac-1',
        projectId: 'proj-1',
        name: '潮声帮',
        aliases: [],
        factionType: 'guild',
        narrativeRole: null,
        summary: '港口帮派',
        description: null,
        ideology: '义字当头',
        goal: '联络老陈打通航线',
        updatedAt: ts,
        deletedAt: null,
      },
    ],
    species: [
      {
        id: 'spe-1',
        projectId: 'proj-1',
        name: '海雾族',
        aliases: [],
        speciesType: 'humanoid',
        narrativeRole: null,
        summary: '擅长在雾中辨向',
        description: '传说老陈年轻时见过他们。',
        updatedAt: ts,
        deletedAt: null,
      },
    ],
    storyItem: [
      {
        id: 'item-1',
        projectId: 'proj-1',
        name: '青铜怀表',
        aliases: ['老陈的旧表'],
        itemType: 'relic',
        narrativeRole: null,
        summary: '刻着编号',
        description: null,
        updatedAt: ts,
        deletedAt: null,
      },
    ],
    ability: [
      {
        id: 'abi-1',
        projectId: 'proj-1',
        name: '听潮术',
        aliases: [],
        abilityType: 'perception',
        narrativeRole: null,
        summary: '辨别远方船影',
        description: null,
        effect: '老陈曾借此提前发现官船',
        updatedAt: ts,
        deletedAt: null,
      },
    ],
    worldRule: [
      {
        id: 'rule-1',
        projectId: 'proj-1',
        title: '港口宵禁令',
        ruleType: 'law',
        category: '治安',
        summary: '子时后禁船入港',
        content: null,
        condition: '老陈所持通行牌除外',
        effect: '违者扣船',
        updatedAt: ts,
        deletedAt: null,
      },
    ],
    worldItem: [
      {
        id: 'wi-1',
        projectId: 'proj-1',
        type: 'custom',
        name: '暗语账册',
        summary: '记录港口暗号',
        content: '纯数字编码',
        tags: ['老陈密档', 'PORT-CODE'],
        updatedAt: ts,
        deletedAt: null,
      },
    ],
  });

  const zhRes = await service.search('proj-1', { q: '老陈', scopes: 'entities' });
  assert.equal(zhRes.total, 9);
  const hitTypes = new Set(zhRes.items.map((item) => item.hitType));
  assert.deepEqual(hitTypes, new Set([
    'character',
    'location',
    'faction',
    'species',
    'story_item',
    'ability',
    'world_rule',
    'world_item',
  ]));

  const aliasHit = zhRes.items.find((item) => item.id === 'char-alias')!;
  assert.equal(aliasHit.matchedField, 'aliases');
  assert.equal(aliasHit.score, 80);
  assert.equal(aliasHit.snippet, '西街老陈');

  const tagHit = zhRes.items.find((item) => item.id === 'wi-1')!;
  assert.equal(tagHit.matchedField, 'tags');
  assert.equal(tagHit.score, 60);
  assert.equal(tagHit.snippet, '老陈密档');

  // Case-insensitive ASCII alias and tag substring matching
  const enAliasRes = await service.search('proj-1', { q: 'chen', scopes: 'entities' });
  assert.equal(enAliasRes.total, 1);
  assert.equal(enAliasRes.items[0].id, 'char-alias');
  assert.equal(enAliasRes.items[0].matchedField, 'aliases');
  assert.equal(enAliasRes.items[0].snippet, 'Master Chen');

  const enTagRes = await service.search('proj-1', { q: 'port-code', scopes: 'entities' });
  assert.equal(enTagRes.total, 1);
  assert.equal(enTagRes.items[0].id, 'wi-1');
  assert.equal(enTagRes.items[0].matchedField, 'tags');
});

test('ranks hits by exact title > contains title > summary/goal > body/detail with updatedAt desc tie-break, snippet extraction and limit truncation', async () => {
  const { controller } = createFixture({
    project: [{ id: 'proj-1', deletedAt: null }],
    chapter: [
      {
        id: 'ch-exact-old',
        projectId: 'proj-1',
        volumeId: null,
        title: '黑塔',
        plannedTitle: null,
        summary: null,
        orderIndex: 0,
        currentVersionId: null,
        updatedAt: new Date('2026-12-19T00:00:00.000Z'),
        deletedAt: null,
      },
      {
        id: 'ch-exact-new',
        projectId: 'proj-1',
        volumeId: null,
        title: '黑塔',
        plannedTitle: null,
        summary: null,
        orderIndex: 1,
        currentVersionId: null,
        updatedAt: new Date('2026-12-20T00:00:00.000Z'),
        deletedAt: null,
      },
      {
        id: 'ch-title-contains',
        projectId: 'proj-1',
        volumeId: null,
        title: '重返黑塔之夜',
        plannedTitle: null,
        summary: null,
        orderIndex: 2,
        currentVersionId: null,
        updatedAt: new Date('2026-12-20T05:00:00.000Z'),
        deletedAt: null,
      },
      {
        id: 'ch-summary',
        projectId: 'proj-1',
        volumeId: null,
        title: '第四章 黎明',
        plannedTitle: null,
        summary: '一行人决定在天亮前潜入黑塔顶层。',
        orderIndex: 3,
        currentVersionId: null,
        updatedAt: new Date('2026-12-20T06:00:00.000Z'),
        deletedAt: null,
      },
      {
        id: 'ch-body',
        projectId: 'proj-1',
        volumeId: null,
        title: '第五章 远行',
        plannedTitle: null,
        summary: '无关键词摘要',
        orderIndex: 4,
        currentVersionId: 'cv-body',
        updatedAt: new Date('2026-12-20T07:00:00.000Z'),
        deletedAt: null,
      },
    ],
    chapterVersion: [
      {
        id: 'cv-body',
        chapterId: 'ch-body',
        content: `${'甲'.repeat(180)}远处海平面上矗立着黑塔的剪影${'乙'.repeat(180)}`,
      },
    ],
    character: [
      {
        id: 'char-alias-exact',
        projectId: 'proj-1',
        name: '守望者',
        aliases: ['黑塔'],
        role: null,
        roleType: null,
        personality: null,
        motivation: null,
        background: '关于黑塔的漫长往事',
        appearance: null,
        arc: null,
        updatedAt: new Date('2026-12-19T12:00:00.000Z'),
        deletedAt: null,
      },
    ],
  });

  const full = await controller.search('proj-1', { q: '黑塔', scopes: 'chapters,entities' });
  assert.equal(full.total, 6);
  assert.deepEqual(full.totalsByScope, { chapters: 5, entities: 1 });
  assert.deepEqual(
    full.items.map((item) => ({ id: item.id, score: item.score, field: item.matchedField })),
    [
      { id: 'ch-exact-new', score: 100, field: 'title' },
      { id: 'char-alias-exact', score: 100, field: 'aliases' },
      { id: 'ch-exact-old', score: 100, field: 'title' },
      { id: 'ch-title-contains', score: 80, field: 'title' },
      { id: 'ch-summary', score: 60, field: 'summary' },
      { id: 'ch-body', score: 40, field: 'content' },
    ],
  );

  const bodySnippet = full.items[5].snippet;
  assert.ok(bodySnippet.startsWith('...'), 'middle match snippet should start with ellipsis');
  assert.ok(bodySnippet.endsWith('...'), 'middle match snippet should end with ellipsis');
  assert.ok(bodySnippet.includes('黑塔'), 'snippet must contain the matched query');
  assert.ok(bodySnippet.length >= 80 && bodySnippet.length <= 140, `unexpected snippet length ${bodySnippet.length}`);

  // Truncation respects limit while preserving full total & totalsByScope
  const limited = await controller.search('proj-1', {
    q: '黑塔',
    scopes: 'chapters,entities',
    limit: 3,
  });
  assert.equal(limited.limit, 3);
  assert.equal(limited.total, 6);
  assert.deepEqual(limited.totalsByScope, { chapters: 5, entities: 1 });
  assert.equal(limited.items.length, 3);
  assert.deepEqual(
    limited.items.map((item) => item.id),
    ['ch-exact-new', 'char-alias-exact', 'ch-exact-old'],
  );
});

test('buildSnippet handles short text, middle match, start match, end match and case-insensitive match', () => {
  assert.equal(buildSnippet('  雨夜\n落在了  石阶上  ', '雨夜'), '雨夜 落在了 石阶上');

  const mid = buildSnippet(`${'A'.repeat(200)}Old Chen${'B'.repeat(200)}`, 'old chen');
  assert.ok(mid.startsWith('...') && mid.endsWith('...'));
  assert.ok(mid.includes('Old Chen'));
  assert.ok(mid.length >= 80 && mid.length <= 140);

  const start = buildSnippet(`黑塔${'甲'.repeat(220)}`, '黑塔');
  assert.ok(!start.startsWith('...') && start.endsWith('...'));
  assert.ok(start.startsWith('黑塔'));

  const end = buildSnippet(`${'甲'.repeat(220)}黑塔`, '黑塔');
  assert.ok(end.startsWith('...') && !end.endsWith('...'));
  assert.ok(end.endsWith('黑塔'));
});
