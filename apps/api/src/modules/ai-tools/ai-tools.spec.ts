import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AI_TOOL_NAMES } from '@ai-novel/shared-types';
import { AI_TOOL_ERROR_CODES } from '../../common/errors/ai-tool-error';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { ManuscriptService } from '../manuscript/manuscript.service';
import type { RelationshipsService } from '../relationships/relationships.service';
import type { SearchService } from '../search/search.service';
import {
  isToolAllowedInProfile,
  resolveEffectiveToolMode,
  resolveToolProfile,
  TOOL_PROFILES,
} from './tool-profiles';
import { ToolRegistryService } from './tool-registry.service';
import { stableJsonStringify, validateToolInput } from './tool-schema-validator';
import { createToolExecutionContext, TOOL_PROFILE_KEYS } from './tool.types';
import { AssetQueryHelper } from './tools/asset-query.helper';
import { CheckContinuityRulesTool } from './tools/check-continuity-rules.tool';
import { GetAssetProfileTool } from './tools/get-asset-profile.tool';
import { GetEntityNetworkTool } from './tools/get-entity-network.tool';
import { GetProjectBibleTool } from './tools/get-project-bible.tool';
import { ListAssetsIndexTool } from './tools/list-assets-index.tool';
import { QueryMemoriesTool } from './tools/query-memories.tool';
import { ReadStoryExcerptTool } from './tools/read-story-excerpt.tool';
import { SearchStoryTool } from './tools/search-story.tool';

function createBaseCtx(overrides: Partial<Parameters<typeof createToolExecutionContext>[0]> = {}) {
  return createToolExecutionContext({
    projectId: 'proj_1',
    taskId: 'task_1',
    attemptId: 'att_1',
    taskType: 'generateChapter',
    totalCharBudget: 6000,
    ...overrides,
  });
}

function createFullMockRegistry(overrides: {
  prisma?: Record<string, unknown>;
  manuscript?: Partial<ManuscriptService>;
  search?: Partial<SearchService>;
  relationships?: Partial<RelationshipsService>;
} = {}) {
  const emptyList = async () => [];
  const defaultPrisma: Record<string, Record<string, unknown>> = {
    project: {
      findFirst: async () => ({
        id: 'proj_1',
        title: '霜月纪事',
        subtitle: '北境编年',
        summary: '北境孤城中的暗流与旧盟。',
        logline: '守夜学徒揭开旧盟真相',
        coreIdea: '代价与记忆',
        premise: '寒冬将至，钟塔下的誓言即将失效',
        protagonist: '能听见金属余音的学徒林渊',
        eraBackground: '冻土蒸汽纪元',
        worldview: '霜火驱动的冰原城邦',
        mainPlot: '从铜钥失窃到重建旧盟',
        storySeed: '一场大雪中的失踪案',
        targetLength: '长篇',
        estimatedChapters: 120,
        wordsPerChapter: 3500,
        pov: '第三人称限知',
        tone: '冷峻克制',
        writingStyle: '白描克制、多感官细节',
        genres: [{ genre: { name: '奇幻' } }],
        tags: [{ tag: { name: '悬疑' } }],
        metadata: {
          writingCraft: {
            stylePreset: 'restrained_cold',
            antiAiClicheEnabled: true,
            narrativeDirectives: '用动作和停顿表现紧张感',
            forbiddenPhrases: ['禁忌黑话'],
          },
        },
      }),
    },
    character: {
      findMany: async () => [
        {
          id: 'char_1',
          name: '林渊',
          aliases: ['渊子', '小林'],
          role: '主角',
          summary: '霜城钟塔学徒',
          canonStatus: 'confirmed',
          deletedAt: null,
        },
        {
          id: 'char_2',
          name: '林远山',
          aliases: ['老林'],
          role: '导师',
          summary: '守夜团老工匠',
          canonStatus: 'confirmed',
          deletedAt: null,
        },
      ],
      findFirst: async () => ({
        id: 'char_1',
        projectId: 'proj_1',
        name: '林渊',
        aliases: ['渊子'],
        roleType: 'protagonist',
        role: '主角',
        lifeStatus: 'alive',
        summary: '霜城钟塔学徒',
        appearance: '黑发灰瞳，左腕有烫伤疤痕',
        personality: '寡言谨慎',
        motivation: '查清师父失踪原因',
        background: '自幼被守夜团收养',
        voiceStyle: '简短克制',
        arc: '从逃避责任到主动承担守夜契约',
        canonStatus: 'confirmed',
        deletedAt: null,
        identities: [
          { title: '钟塔学徒', type: '职业', isPublic: true, description: '负责维护北塔寒霜齿轮' },
        ],
        states: [
          {
            id: 'cs_future',
            characterId: 'char_1',
            chapterId: 'ch_5',
            orderIndex: 2,
            createdAt: new Date('2026-12-10T00:00:00Z'),
            stage: '后期',
            location: '南境废墟',
            physicalState: '重伤',
            emotionalState: '绝望',
            goal: '逃亡',
            statusNote: '未来剧透状态',
            chapter: { orderIndex: 4, title: '第五章 剧透' },
          },
          {
            id: 'cs_past',
            characterId: 'char_1',
            chapterId: 'ch_2',
            orderIndex: 1,
            createdAt: new Date('2026-12-05T00:00:00Z'),
            stage: '第二章',
            location: '霜城北塔',
            physicalState: '轻伤',
            emotionalState: '警觉',
            goal: '寻找密信',
            statusNote: '刚拿到铜钥',
            chapter: { orderIndex: 1, title: '第二章 铜钥' },
          },
        ],
      }),
    },
    characterState: {
      findMany: async () => [
        {
          id: 'cs_future',
          characterId: 'char_1',
          chapterId: 'ch_5',
          stage: '后期',
          location: '南境废墟',
          physicalState: '重伤',
          emotionalState: '绝望',
          goal: '逃亡',
          statusNote: '未来剧透状态',
          character: { id: 'char_1', name: '林渊', deletedAt: null },
          chapter: { orderIndex: 4, title: '第五章 剧透' },
        },
        {
          id: 'cs_past',
          characterId: 'char_1',
          chapterId: 'ch_2',
          stage: '第二章',
          location: '霜城北塔',
          physicalState: '轻伤',
          emotionalState: '警觉',
          goal: '寻找密信',
          statusNote: '刚拿到铜钥',
          character: { id: 'char_1', name: '林渊', deletedAt: null },
          chapter: { orderIndex: 1, title: '第二章 铜钥' },
        },
      ],
    },
    location: { findMany: emptyList, findFirst: async () => null },
    locationState: { findMany: emptyList },
    faction: { findMany: emptyList, findFirst: async () => null },
    factionState: { findMany: emptyList },
    species: { findMany: emptyList, findFirst: async () => null },
    storyItem: { findMany: emptyList, findFirst: async () => null },
    storyItemState: { findMany: emptyList },
    ability: { findMany: emptyList, findFirst: async () => null },
    worldRule: {
      findMany: async () => [
        {
          id: 'rule_1',
          title: '霜火不可离塔三里',
          category: '魔法规则',
          summary: '离塔超过三里霜火会熄灭',
          content: '霜火依赖钟塔地脉维持燃烧',
          condition: '离塔超三里',
          cost: '熄灭并反噬持有者',
          isHardRule: true,
          importance: 5,
          canonStatus: 'confirmed',
        },
      ],
      findFirst: async () => null,
    },
    worldItem: { findMany: emptyList, findFirst: async () => null },
    chapter: {
      findFirst: async (args: { where?: { id?: string } }) => {
        if (args.where?.id === 'ch_5') {
          return { id: 'ch_5', projectId: 'proj_1', title: '剧透章', orderIndex: 4, summary: '未来事件', currentVersionId: 'cv_5' };
        }
        if (args.where?.id === 'ch_2') {
          return { id: 'ch_2', projectId: 'proj_1', title: '铜钥', orderIndex: 1, summary: '林渊发现铜钥', currentVersionId: 'cv_2' };
        }
        if (args.where?.id === 'ch_3') {
          return { id: 'ch_3', projectId: 'proj_1', title: '无合稿章', orderIndex: 2, summary: '', currentVersionId: null };
        }
        return null;
      },
      findMany: async () => [
        { id: 'ch_2', orderIndex: 1 },
        { id: 'ch_5', orderIndex: 4 },
      ],
    },
    chapterSummary: {
      findFirst: async (args: { where?: { chapterId?: string; canonStatus?: string } }) => {
        if (args.where?.chapterId === 'ch_2' && args.where?.canonStatus === 'confirmed') {
          return {
            id: 'chsum_2',
            chapterId: 'ch_2',
            canonStatus: 'confirmed',
            summary: '林渊在钟塔暗格里发现了一把刻有旧盟徽记的铜钥。',
            keyEvents: ['发现铜钥', '听见铁门异响'],
          };
        }
        return null;
      },
    },
    chapterVersion: {
      findFirst: async (args: { where?: { id?: string; chapterId?: string } }) => {
        if (args.where?.id === 'cv_2' || args.where?.chapterId === 'ch_2') {
          return {
            id: 'cv_2',
            chapterId: 'ch_2',
            content: '雪风灌进钟塔的石缝。'.repeat(400),
          };
        }
        return null;
      },
    },
    scene: {
      findFirst: async () => null,
      findMany: async (args: { where?: { chapterId?: string } }) => {
        if (args.where?.chapterId === 'ch_3') {
          return [
            { id: 'sc_3_1', title: '夜巡', orderIndex: 0, currentVersionId: 'sv_3_1' },
            { id: 'sc_3_2', title: '对峙', orderIndex: 1, currentVersionId: 'sv_3_2' },
          ];
        }
        return [];
      },
    },
    sceneSummary: { findFirst: async () => null },
    sceneHandoff: { findFirst: async () => null },
    sceneVersion: {
      findFirst: async () => null,
      findMany: async () => [
        { id: 'sv_3_1', sceneId: 'sc_3_1', content: '第一场夜巡正文内容。' },
        { id: 'sv_3_2', sceneId: 'sc_3_2', content: '第二场对峙正文内容。' },
      ],
    },
    memoryEntry: {
      findMany: async () => [
        {
          id: 'mem_fact_1',
          type: 'fact',
          title: '铜钥刻有旧盟印',
          content: '林渊在第二章确认铜钥来自百年前的旧盟',
          evidenceSummary: '第二章正文',
          trustState: 'confirmed',
          importance: 5,
          originChapterOrder: 1,
          payoffHintChapterOrder: null,
          readerKnows: true,
          entityLinks: [{ entityType: 'character', entityId: 'char_1', role: 'subject' }],
        },
        {
          id: 'mem_secret_known',
          type: 'secret',
          title: '钟塔密道入口',
          content: '林渊知晓北塔底层暗门通往城外',
          evidenceSummary: null,
          trustState: 'confirmed',
          importance: 4,
          originChapterOrder: 0,
          payoffHintChapterOrder: null,
          readerKnows: true,
          entityLinks: [{ entityType: 'character', entityId: 'char_1', role: 'knows' }],
        },
        {
          id: 'mem_secret_unaware',
          type: 'secret',
          title: '导师实为内应',
          content: '林远山暗中与南境议会通气，林渊目前毫不知情',
          evidenceSummary: null,
          trustState: 'confirmed',
          importance: 5,
          originChapterOrder: 1,
          payoffHintChapterOrder: null,
          readerKnows: true,
          entityLinks: [{ entityType: 'character', entityId: 'char_2', role: 'knows' }],
        },
      ],
    },
  };

  const prisma = { ...defaultPrisma, ...(overrides.prisma ?? {}) } as unknown as PrismaService;

  const manuscript: ManuscriptService = {
    getToc: async () => ({
      projectId: 'proj_1',
      projectTitle: '霜月纪事',
      summary: {
        totalVolumes: 1,
        totalChapters: 2,
        writtenChapters: 2,
        confirmedSummaryChapters: 2,
        totalWordCount: 8000,
      },
      volumes: [
        {
          volumeId: 'vol_1',
          title: '卷一 霜雪初降',
          orderIndex: 0,
          chapterCount: 2,
          writtenChapterCount: 2,
          wordCount: 8000,
          chapters: [
            { chapterId: 'ch_2', title: '铜钥', orderIndex: 1, wordCount: 4000, hasContent: true, hasConfirmedSummary: true, sceneCount: 2, completedSceneCount: 2 },
            { chapterId: 'ch_5', title: '剧透章', orderIndex: 4, wordCount: 4000, hasContent: true, hasConfirmedSummary: true, sceneCount: 2, completedSceneCount: 2 },
          ],
        },
      ],
    }),
    getReadiness: async () => ({
      projectId: 'proj_1',
      projectTitle: '霜月纪事',
      summary: { totalChapters: 5, writtenChapters: 3, totalWordCount: 12000, blockerCount: 1, warningCount: 1, infoCount: 0 },
      issues: [
        { severity: 'blocker', type: 'missing_content', title: '第4章缺少正文', message: '尚未生成或激活正文版本', chapterOrderIndex: 3 },
      ],
    }),
    ...(overrides.manuscript ?? {}),
  } as unknown as ManuscriptService;

  const search: SearchService = {
    search: async () => ({
      projectId: 'proj_1',
      query: '铜钥',
      total: 3,
      items: [
        { hitType: 'chapter', id: 'ch_2', title: '铜钥', subtitle: '第2章', snippet: '林渊找到铜钥', matchedField: 'content', chapterId: 'ch_2' },
        { hitType: 'chapter', id: 'ch_5', title: '剧透章', subtitle: '第5章', snippet: '铜钥在第五章碎裂', matchedField: 'content', chapterId: 'ch_5' },
        { hitType: 'memory', id: 'mem_secret_unaware', title: '导师实为内应', subtitle: 'secret', snippet: '林远山暗中通气', matchedField: 'content' },
      ],
    }),
    ...(overrides.search ?? {}),
  } as unknown as SearchService;

  const relationships: RelationshipsService = {
    listConfirmedForContextByEntities: async () => [
      {
        id: 'rel_1',
        sourceType: 'character',
        sourceId: 'char_1',
        sourceName: '林渊',
        targetType: 'character',
        targetId: 'char_2',
        targetName: '林远山',
        relationType: '师徒',
        label: '师徒',
        description: '林远山收养并教导林渊',
        isCurrent: true,
        startsAt: null,
        endsAt: null,
      },
    ],
    ...(overrides.relationships ?? {}),
  } as unknown as RelationshipsService;

  const assetQuery = new AssetQueryHelper(prisma);
  const registry = new ToolRegistryService(
    new GetProjectBibleTool(prisma, manuscript),
    new ListAssetsIndexTool(assetQuery),
    new GetAssetProfileTool(prisma, relationships, assetQuery),
    new GetEntityNetworkTool(prisma, relationships, assetQuery),
    new SearchStoryTool(search, prisma),
    new ReadStoryExcerptTool(prisma),
    new QueryMemoriesTool(prisma),
    new CheckContinuityRulesTool(prisma, manuscript, assetQuery),
  );

  return { registry, prisma };
}

describe('tool-schema-validator & tool-profiles', () => {
  it('validates JSON Schema bounds and rejects unknown keys with recoverable field errors', () => {
    const schema = {
      type: 'object' as const,
      additionalProperties: false,
      properties: {
        section: { type: 'string' as const, enum: ['profile', 'craft', 'toc'] as const },
        limit: { type: 'integer' as const, minimum: 1, maximum: 20 },
      },
      required: ['section'] as const,
    };

    const ok = validateToolInput({ section: 'toc', limit: 10 }, schema);
    assert.equal(ok.ok, true);

    const bad = validateToolInput({ projectId: 'hack', limit: 99 }, schema);
    assert.equal(bad.ok, false);
    if (!bad.ok) {
      assert.equal(bad.error.code, AI_TOOL_ERROR_CODES.VALIDATION_FAILED);
      assert.ok(bad.error.fields?.includes('section'));
      assert.ok(bad.error.fields?.includes('projectId'));
      assert.ok(bad.error.fields?.includes('limit'));
    }
  });

  it('produces deterministic stableJsonStringify regardless of object key order', () => {
    assert.equal(
      stableJsonStringify({ b: 2, a: { d: 4, c: 3 } }),
      stableJsonStringify({ a: { c: 3, d: 4 }, b: 2 }),
    );
  });

  it('freezes all 8 TOOL_PROFILES with alphabetical tools and relaxed prose/review budgets', () => {
    assert.equal(TOOL_PROFILE_KEYS.length, 8);
    for (const key of TOOL_PROFILE_KEYS) {
      const profile = resolveToolProfile(key);
      assert.equal(Object.isFrozen(profile), true);
      assert.equal(Object.isFrozen(profile.tools), true);
      const sorted = [...profile.tools].sort((a, b) => a.localeCompare(b));
      assert.deepEqual([...profile.tools], sorted);
    }

    const prose = TOOL_PROFILES['writing.prose'];
    assert.equal(prose.defaultToolMode, 'off');
    assert.equal(prose.totalCharBudget, 8000);
    assert.equal(resolveEffectiveToolMode(prose), 'off');
    assert.equal(resolveEffectiveToolMode(prose, 'auto'), 'auto');

    const review = TOOL_PROFILES['writing.review'];
    assert.equal(review.maxRounds, 4);
    assert.equal(review.totalCharBudget, 10000);
    assert.equal(isToolAllowedInProfile(review, 'search_story'), true);
    assert.equal(isToolAllowedInProfile(prose, 'search_story'), false);

    assert.equal(resolveEffectiveToolMode(TOOL_PROFILES['project_profile.create'], 'auto'), 'off');
  });
});

describe('ToolRegistryService guardrails & budgets', () => {
  it('registers all 8 shared-types AI_TOOL_NAMES and never exposes runtime sandbox params', () => {
    const { registry } = createFullMockRegistry();
    const llmDefs = registry.toLlmToolDefinitions(AI_TOOL_NAMES);
    assert.equal(llmDefs.length, AI_TOOL_NAMES.length);

    const names = llmDefs.map((d) => d.name);
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));

    for (const def of llmDefs) {
      const props = (def.parameters as { properties?: Record<string, unknown> }).properties ?? {};
      assert.equal('projectId' in props, false, `${def.name} must not expose projectId`);
      assert.equal('asOfChapterOrder' in props, false, `${def.name} must not expose asOfChapterOrder`);
      assert.equal('povCharacterId' in props, false, `${def.name} must not expose povCharacterId`);
    }
  });

  it('blocks calls outside whitelist with TOOL_NOT_ALLOWED', async () => {
    const { registry } = createFullMockRegistry();
    const ctx = createBaseCtx();
    const res = await registry.executeToolCall(
      ctx,
      'search_story',
      { query: '铜钥' },
      TOOL_PROFILES['writing.prose'].tools,
    );
    assert.equal(res.result.ok, false);
    assert.equal(res.result.error?.code, AI_TOOL_ERROR_CODES.TOOL_NOT_ALLOWED);
  });

  it('deduplicates identical calls without consuming remainingTotalChars', async () => {
    const { registry } = createFullMockRegistry();
    const ctx = createBaseCtx({ totalCharBudget: 4000 });
    const first = await registry.executeToolCall(ctx, 'get_project_bible', { section: 'profile' });
    assert.equal(first.result.ok, true);
    const remainingAfterFirst = ctx.remainingTotalChars;
    assert.ok(remainingAfterFirst < 4000);

    const second = await registry.executeToolCall(ctx, 'get_project_bible', '{"section":"profile"}');
    assert.equal(second.result.ok, true);
    assert.equal(second.result.cached, true);
    assert.equal(ctx.remainingTotalChars, remainingAfterFirst);
    assert.match(second.result.content, /已复用前文结果/);
  });

  it('enforces remainingTotalChars truncation and returns BUDGET_EXHAUSTED when depleted', async () => {
    const { registry } = createFullMockRegistry();
    const ctx = createBaseCtx({ totalCharBudget: 120 });
    const first = await registry.executeToolCall(ctx, 'get_project_bible', { section: 'profile' });
    assert.equal(first.result.ok, true);
    assert.equal(first.result.truncated, true);
    assert.ok(first.result.content.length <= 120);
    assert.equal(ctx.remainingTotalChars, 0);

    const second = await registry.executeToolCall(ctx, 'get_project_bible', { section: 'craft' });
    assert.equal(second.result.ok, false);
    assert.equal(second.result.error?.code, AI_TOOL_ERROR_CODES.BUDGET_EXHAUSTED);
  });

  it('aborts immediately when abortSignal is aborted', async () => {
    const { registry } = createFullMockRegistry();
    const controller = new AbortController();
    controller.abort();
    const ctx = createBaseCtx({ abortSignal: controller.signal });
    const res = await registry.executeToolCall(ctx, 'get_project_bible', { section: 'profile' });
    assert.equal(res.result.ok, false);
    assert.equal(res.result.error?.code, AI_TOOL_ERROR_CODES.ABORTED);
  });
});

describe('8 built-in AI tools behavior & narrative sandbox', () => {
  it('get_project_bible hides future chapters in toc when asOfChapterOrder is set', async () => {
    const { registry } = createFullMockRegistry();
    const ctx = createBaseCtx({ asOfChapterOrder: 2 });
    const res = await registry.executeToolCall(ctx, 'get_project_bible', { section: 'toc' });
    assert.equal(res.result.ok, true);
    assert.match(res.result.content, /铜钥/);
    assert.doesNotMatch(res.result.content, /剧透章/);
    assert.match(res.result.content, /叙事时空护栏/);
  });

  it('list_assets_index lists filtered anchors', async () => {
    const { registry } = createFullMockRegistry();
    const ctx = createBaseCtx();
    const res = await registry.executeToolCall(ctx, 'list_assets_index', {
      assetTypes: ['character'],
      keyword: '林',
    });
    assert.equal(res.result.ok, true);
    assert.match(res.result.content, /\[人物:林渊#char_1\]/);
    assert.match(res.result.content, /\[人物:林远山#char_2\]/);
  });

  it('get_asset_profile respects asOfChapterOrder, alreadyPushedRefs, and fuzzy 3-candidate recovery', async () => {
    const { registry } = createFullMockRegistry();

    // Happy path + asOfChapterOrder filtering out cs_future
    const ctx = createBaseCtx({ asOfChapterOrder: 2 });
    const found = await registry.executeToolCall(ctx, 'get_asset_profile', {
      assetType: 'character',
      name: '林渊',
    });
    assert.equal(found.result.ok, true);
    assert.match(found.result.content, /霜城北塔/);
    assert.doesNotMatch(found.result.content, /未来剧透状态/);
    assert.match(found.result.content, /师徒/);

    // alreadyPushedRefs short-circuit
    const pushedCtx = createBaseCtx({ alreadyPushedRefs: ['character:char_1'] });
    const cached = await registry.executeToolCall(pushedCtx, 'get_asset_profile', {
      assetType: 'character',
      id: 'char_1',
    });
    assert.equal(cached.result.ok, true);
    assert.equal(cached.result.cached, true);
    assert.match(cached.result.content, /已在初始上下文中提供/);

    // Fuzzy disambiguation on miss
    const miss = await registry.executeToolCall(ctx, 'get_asset_profile', {
      assetType: 'character',
      name: '林',
    });
    assert.equal(miss.result.ok, false);
    assert.equal(miss.result.error?.code, AI_TOOL_ERROR_CODES.ENTITY_NOT_FOUND);
    assert.match(miss.result.content, /最接近的候选/);
    assert.match(miss.result.content, /char_1/);
    assert.match(miss.result.content, /char_2/);
  });

  it('get_entity_network formats confirmed relationships', async () => {
    const { registry } = createFullMockRegistry();
    const ctx = createBaseCtx();
    const res = await registry.executeToolCall(ctx, 'get_entity_network', {
      entityType: 'character',
      entityId: 'char_1',
    });
    assert.equal(res.result.ok, true);
    assert.match(res.result.content, /师徒/);
    assert.match(res.result.content, /char_2/);
  });

  it('search_story filters future chapters and marks POV-unaware secrets', async () => {
    const { registry } = createFullMockRegistry();
    const ctx = createBaseCtx({ asOfChapterOrder: 2, povCharacterId: 'char_1' });
    const res = await registry.executeToolCall(ctx, 'search_story', { query: '铜钥' });
    assert.equal(res.result.ok, true);
    assert.match(res.result.content, /铜钥/);
    assert.doesNotMatch(res.result.content, /剧透章/);
    assert.match(res.result.content, /POV未知秘密护栏/);
  });

  it('read_story_excerpt enforces spoiler blocking, pagination up to 6000 chars, and scene fallback', async () => {
    const { registry } = createFullMockRegistry();
    const ctx = createBaseCtx({ asOfChapterOrder: 2, totalCharBudget: 10000 });

    // Future chapter blocked
    const blocked = await registry.executeToolCall(ctx, 'read_story_excerpt', {
      chapterId: 'ch_5',
      mode: 'summary',
    });
    assert.equal(blocked.result.ok, false);
    assert.equal(blocked.result.error?.code, AI_TOOL_ERROR_CODES.CHAPTER_SPOILER_BLOCKED);

    // Confirmed summary returned
    const summary = await registry.executeToolCall(ctx, 'read_story_excerpt', {
      chapterId: 'ch_2',
      mode: 'summary',
    });
    assert.equal(summary.result.ok, true);
    assert.match(summary.result.content, /旧盟徽记的铜钥/);

    // Range pagination with custom maxChars
    const range = await registry.executeToolCall(ctx, 'read_story_excerpt', {
      chapterId: 'ch_2',
      mode: 'range',
      offset: 0,
      maxChars: 1200,
    });
    assert.equal(range.result.ok, true);
    assert.equal(range.result.truncated, true);
    assert.match(range.result.content, /分页提示/);

    // Scene fallback when chapter has no ChapterVersion
    const fallback = await registry.executeToolCall(ctx, 'read_story_excerpt', {
      chapterId: 'ch_3',
      mode: 'tail',
    });
    assert.equal(fallback.result.ok, true);
    assert.match(fallback.result.content, /第一场夜巡正文内容/);
    assert.match(fallback.result.content, /第二场对峙正文内容/);
  });

  it('query_memories enforces POV secret partitioning and world rules', async () => {
    const { registry } = createFullMockRegistry();
    const ctx = createBaseCtx({ asOfChapterOrder: 2, povCharacterId: 'char_1' });
    const res = await registry.executeToolCall(ctx, 'query_memories', {
      types: ['fact', 'secret', 'rule', 'state'],
    });
    assert.equal(res.result.ok, true);
    assert.match(res.result.content, /POV已知秘密/);
    assert.match(res.result.content, /钟塔密道入口/);
    assert.match(res.result.content, /POV未知秘密护栏/);
    assert.match(res.result.content, /导师实为内应/);
    assert.match(res.result.content, /霜火不可离塔三里/);
    assert.match(res.result.content, /霜城北塔/);
    assert.doesNotMatch(res.result.content, /未来剧透状态/);
  });

  it('check_continuity_rules detects name conflicts, AI cliches, forbidden phrases, and readiness', async () => {
    const { registry } = createFullMockRegistry();
    const ctx = createBaseCtx();
    const res = await registry.executeToolCall(ctx, 'check_continuity_rules', {
      checks: ['name_conflicts', 'cliches', 'readiness'],
      candidateNames: ['林渊', '林远', '全新路人甲'],
      text: '刹那间，空气仿佛凝固了，他又说了一句禁忌黑话。',
    });
    assert.equal(res.result.ok, true);
    assert.match(res.result.content, /重名冲突/);
    assert.match(res.result.content, /近名提示/);
    assert.match(res.result.content, /AI套话/);
    assert.match(res.result.content, /项目禁词/);
    assert.match(res.result.content, /第4章缺少正文/);
  });
});
