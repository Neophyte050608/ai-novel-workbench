import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException, ConflictException, NotFoundException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import type { WritingReviewDraftMetadata, WritingReviewDraftPayload } from '@ai-novel/shared-types';
import { AiDraftsController } from './ai-drafts.controller';
import { AiDraftsService } from './ai-drafts.service';
import { ChaptersService } from '../chapters/chapters.service';
import { ScenesService } from '../scenes/scenes.service';
import { GenerationReferencesService } from '../generation-references/generation-references.service';
import { PromptsService } from '../prompts/prompts.service';
import { GenerationProgressBus } from '../generation/generation-progress-bus';
import { GenerationProgressService } from '../generation/generation-progress.service';
import { SceneWritingGenerationService } from '../generation/scene-writing-generation.service';
import { TracedGenerationExecutionService } from '../generation/traced-generation-execution.service';
import { WritingReviewGenerationService } from '../generation/writing-review-generation.service';
import { splitReviewParagraphs } from '../generation/writing-review-precheck';

type Row = Record<string, any>;

function createMockDb(options: {
  sceneContent?: string;
  chapterContent?: string;
  sceneCurrentVersionId?: string | null;
  chapterCurrentVersionId?: string | null;
} = {}) {
  const tables: Record<string, Row[]> = {};
  const queryCounts: Record<string, number> = {};
  let nextId = 0;

  const matches = (row: Row, where: Row = {}): boolean =>
    Object.entries(where).every(([key, value]: [string, any]) => {
      if (value === undefined) return true;
      if (key === 'OR') return value.some((branch: Row) => matches(row, branch));
      if (key === 'AND') return value.every((branch: Row) => matches(row, branch));
      if (value && typeof value === 'object' && !(value instanceof Date)) {
        if ('in' in value) return value.in.includes(row[key]);
        if ('not' in value) return row[key] !== value.not;
        if ('gt' in value) return row[key] > value.gt;
        throw new Error(`Unsupported fixture predicate ${key}:${JSON.stringify(value)}`);
      }
      return value instanceof Date ? row[key]?.getTime() === value.getTime() : row[key] === value;
    });

  const prisma: Row = {};
  for (const table of [
    'project',
    'chapter',
    'scene',
    'scenePlan',
    'sceneVersion',
    'chapterVersion',
    'generationTask',
    'generationTaskAttempt',
    'generationEvent',
    'contextSnapshot',
    'generatedDraft',
    'promptTemplate',
    'promptVersion',
    'promptRender',
  ]) {
    const rows: Row[] = (tables[table] = []);
    const bump = (op: string) => {
      const key = `${table}.${op}`;
      queryCounts[key] = (queryCounts[key] ?? 0) + 1;
    };
    const find = ({ where = {}, orderBy, take }: Row) => {
      const sorted = rows.filter((row) => matches(row, where));
      for (const item of [...(Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [])].reverse()) {
        const [key, direction] = Object.entries(item)[0];
        sorted.sort((a, b) => {
          const av = a[key] instanceof Date ? a[key].getTime() : a[key];
          const bv = b[key] instanceof Date ? b[key].getTime() : b[key];
          return (av === bv ? 0 : av > bv ? 1 : -1) * (direction === 'desc' ? -1 : 1);
        });
      }
      return take === undefined ? sorted : sorted.slice(0, take);
    };

    prisma[table] = {
      async create({ data }: Row) {
        bump('create');
        const definedData = Object.fromEntries(
          Object.entries(structuredClone(data)).filter(([, value]) => value !== undefined),
        );
        const now = new Date(10_000 + ++nextId * 100);
        const row = {
          id: `${table}-${nextId}`,
          projectId: 'p1',
          chapterId: null,
          sceneId: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          status: 'pending',
          canonStatus: 'draft',
          previousDraftId: null,
          sourceTaskId: null,
          sourceAttemptId: null,
          outputIndex: null,
          appliedTargetType: null,
          appliedTargetId: null,
          sourceDraftId: null,
          previousTaskId: null,
          inputFrozenAt: null,
          effectiveConfig: null,
          error: null,
          ...definedData,
        };
        rows.push(row);
        return structuredClone(row);
      },
      async findFirst(args: Row = {}) {
        bump('findFirst');
        const found = find({ ...args, take: 1 })[0];
        return found ? structuredClone(found) : null;
      },
      async findUnique(args: Row) {
        bump('findUnique');
        const found = find({ ...args, take: 1 })[0];
        return found ? structuredClone(found) : null;
      },
      async findUniqueOrThrow(args: Row) {
        bump('findUniqueOrThrow');
        const found = find({ ...args, take: 1 })[0];
        assert.ok(found, `${table}.findUniqueOrThrow target exists`);
        return structuredClone(found);
      },
      async findMany(args: Row = {}) {
        bump('findMany');
        return structuredClone(find(args));
      },
      async count({ where = {} }: Row = {}) {
        bump('count');
        return find({ where }).length;
      },
      async update({ where, data }: Row) {
        bump('update');
        const row = rows.find((item) => matches(item, where));
        assert.ok(row, `${table}.update target exists`);
        Object.assign(row, structuredClone(data), {
          updatedAt: data.updatedAt ?? new Date(row.updatedAt.getTime() + 1000),
        });
        return structuredClone(row);
      },
      async updateMany({ where = {}, data }: Row) {
        bump('updateMany');
        const matched = rows.filter((item) => matches(item, where));
        for (const row of matched) {
          Object.assign(row, structuredClone(data), {
            updatedAt: data.updatedAt ?? new Date(row.updatedAt.getTime() + 1000),
          });
        }
        return { count: matched.length };
      },
      async upsert({ where, create, update }: Row) {
        bump('upsert');
        const existing = rows.find((item) => matches(item, where));
        if (existing) {
          Object.assign(existing, structuredClone(update));
          return structuredClone(existing);
        }
        return prisma[table].create({ data: create });
      },
    };
  }

  prisma.$queryRaw = async (query: any, ...values: unknown[]) => {
    const sql = Array.isArray(query) ? query.join('?') : query.sql;
    const bound = Array.isArray(query) ? values : query.values;
    if (/pg_advisory_xact_lock/.test(String(sql))) {
      return [{ pg_advisory_xact_lock: '' }];
    }
    return [{ id: bound?.[0] ?? 'locked' }];
  };
  prisma.$transaction = async (fn: (tx: Row) => Promise<unknown>) => fn(prisma);

  const now = new Date(5_000);
  tables.project.push({ id: 'p1', deletedAt: null, title: '雾港纪事' });
  tables.project.push({ id: 'p2', deletedAt: null, title: '他山记' });

  const initialSceneVersionId = options.sceneCurrentVersionId === undefined ? 'sv-1' : options.sceneCurrentVersionId;
  const initialChapterVersionId = options.chapterCurrentVersionId === undefined ? 'cv-1' : options.chapterCurrentVersionId;

  tables.chapter.push({
    id: 'ch1',
    projectId: 'p1',
    title: '第一章 雾港旧船',
    orderIndex: 1,
    status: 'draft',
    currentVersionId: initialChapterVersionId,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  });
  tables.scene.push({
    id: 'sc1',
    projectId: 'p1',
    chapterId: 'ch1',
    title: '审讯旧船舱',
    orderIndex: 1,
    canonStatus: 'draft',
    currentVersionId: initialSceneVersionId,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  });
  if (initialSceneVersionId) {
    tables.sceneVersion.push({
      id: initialSceneVersionId,
      projectId: 'p1',
      chapterId: 'ch1',
      sceneId: 'sc1',
      versionNumber: 1,
      source: 'user',
      content: options.sceneContent ?? '默认场景正文。',
      wordCount: (options.sceneContent ?? '默认场景正文。').replace(/\s/g, '').length,
      changeSummary: '初稿',
      basedOnVersionId: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }
  if (initialChapterVersionId) {
    tables.chapterVersion.push({
      id: initialChapterVersionId,
      projectId: 'p1',
      chapterId: 'ch1',
      versionNumber: 1,
      source: 'user',
      content: options.chapterContent ?? '默认章节正文。',
      changeSummary: '初稿',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }

  const scenesService = new ScenesService(prisma as any);
  const chaptersService = new ChaptersService(prisma as any);
  const providerRef = {
    withClient: () => providerRef,
    resolveProvider: async () => ({
      id: 'prov-1',
      name: 'Mock Critic & Editor',
      type: 'openai_compatible',
      model: 'mock-model',
    }),
  };
  const references = new GenerationReferencesService(
    prisma as any,
    scenesService,
    chaptersService,
    providerRef as any,
  );
  const drafts = new AiDraftsService(prisma as any, chaptersService, scenesService, references);

  const seedReviewDraft = (overrides: Partial<Row> = {}) => {
    const payload: WritingReviewDraftPayload = overrides.payload ?? {
      targetKind: 'scene',
      chapterId: 'ch1',
      sceneId: 'sc1',
      baseVersionId: 'sv-1',
      summary: '发现 2 处问题。',
      issues: [
        {
          id: 'llm_1',
          category: 'world_rule',
          severity: 'blocker',
          title: '城内动用明火违背禁火铁律',
          quote: '他掌心腾起一团明火',
          paragraphIndex: 0,
          startOffset: 0,
          endOffset: 10,
          reason: '禁火铁律明令城内禁止明火灵诀。',
          evidenceRef: { sourceType: 'world_rule', sourceId: 'rule-no-fire', label: '禁火铁律' },
          suggestion: '改为施展无火寒霜灵诀。',
          origin: 'llm',
        },
        {
          id: 'det_cliche_1',
          category: 'pacing_cliche',
          severity: 'warning',
          title: '命中高频 AI 套话',
          quote: '深吸一口气',
          paragraphIndex: 1,
          startOffset: 12,
          endOffset: 17,
          reason: '命中内置去 AI 味红线短语。',
          evidenceRef: { sourceType: 'writing_craft', label: '内置去 AI 味红线' },
          suggestion: '改为具体肢体动作。',
          origin: 'deterministic',
        },
      ],
    };
    const metadata: WritingReviewDraftMetadata = overrides.generationMetadata ?? {
      intent: 'review_writing',
      schemaVersion: 1,
      targetKind: payload.targetKind,
      chapterId: payload.chapterId,
      sceneId: payload.sceneId,
      baseVersionId: payload.baseVersionId,
      deterministicCount: 1,
      llmCount: 1,
      totalCount: payload.issues.length,
      itemStatuses: Object.fromEntries(payload.issues.map((issue) => [issue.id, 'open' as const])),
    };
    const row: Row = {
      id: overrides.id ?? `draft-review-${++nextId}`,
      projectId: 'p1',
      targetType: 'writing_review',
      targetId: payload.targetKind === 'scene' ? payload.sceneId : payload.chapterId,
      draftType: 'reviewWriting',
      payload,
      textPreview: payload.summary,
      status: 'pending',
      sourceTaskId: null,
      sourceAttemptId: null,
      outputIndex: null,
      feedback: null,
      previousDraftId: null,
      appliedTargetType: null,
      appliedTargetId: null,
      appliedAt: null,
      discardedAt: null,
      supersededAt: null,
      deletedAt: null,
      createdAt: new Date(20_000 + nextId * 100),
      updatedAt: new Date(20_000 + nextId * 100),
      ...overrides,
      generationMetadata: overrides.generationMetadata !== undefined ? overrides.generationMetadata : metadata,
    };
    tables.generatedDraft.push(row);
    return structuredClone(row);
  };

  return {
    prisma,
    tables,
    queryCounts,
    scenesService,
    chaptersService,
    references,
    drafts,
    seedReviewDraft,
    resetCounts() {
      for (const key of Object.keys(queryCounts)) delete queryCounts[key];
    },
  };
}

function createEndToEndFixture(options: {
  sceneContent: string;
  contextExtras?: Record<string, unknown>;
  llmHandler: (request: { messages: Array<{ role: string; content: string }>; temperature?: number }) => string;
}) {
  const db = createMockDb({ sceneContent: options.sceneContent });
  const bus = new GenerationProgressBus();
  const progress = new GenerationProgressService(db.prisma as any, undefined, db.drafts, bus as any);
  const prompts = new PromptsService(db.prisma as any);

  const buildPreviewPayload = (purpose: string) => {
    const scene = db.tables.scene.find((row) => row.id === 'sc1' && !row.deletedAt);
    const chapter = db.tables.chapter.find((row) => row.id === 'ch1' && !row.deletedAt);
    if (!scene || !chapter) {
      throw new Error('Missing seeded scene or chapter in test fixture');
    }
    const currentVersion = scene.currentVersionId
      ? db.tables.sceneVersion.find((row) => row.id === scene.currentVersionId)
      : null;
    const basePayload: Record<string, unknown> = {
      project: { id: 'p1', title: '雾港纪事', writingStyle: '冷峻克制', pov: '第三人称限知' },
      chapter: { id: chapter.id, title: chapter.title, orderIndex: chapter.orderIndex, goal: '揭开旧港失火真相' },
      scene: { id: scene.id, chapterId: scene.chapterId, title: scene.title, orderIndex: scene.orderIndex, goal: '在旧船舱暗中探查线索' },
      currentVersion: currentVersion
        ? { id: currentVersion.id, versionNumber: currentVersion.versionNumber, content: currentVersion.content }
        : null,
      ...(purpose === 'review_writing'
        ? {
            targetKind: 'scene',
            chapterId: chapter.id,
            sceneId: scene.id,
            chapterOrder: chapter.orderIndex,
            baseVersionId: currentVersion?.id ?? null,
            manuscript: currentVersion
              ? {
                  versionId: currentVersion.id,
                  versionNumber: currentVersion.versionNumber,
                  content: currentVersion.content,
                  numberedParagraphs: splitReviewParagraphs(currentVersion.content)
                    .map((p) => `[P${p.index + 1}] ${p.text}`)
                    .join('\n\n'),
                }
              : null,
          }
        : {}),
      writingCraft: { antiAiClicheEnabled: true, forbiddenPhrases: [] },
      request: { purpose },
      ...options.contextExtras,
    };
    return {
      projectId: 'p1',
      purpose,
      targetType: 'scene',
      targetId: scene.id,
      chapterId: chapter.id,
      sceneId: scene.id,
      payload: basePayload,
      sourceRefs: [
        ...(currentVersion ? [{ type: 'scene_version', id: currentVersion.id }] : []),
      ],
      tokenEstimate: 600,
      metadata: {},
      builderVersion: 'context-builder-p1',
    };
  };

  const contextBuilder = {
    async preview(_projectId: string, dto: { purpose: string }) {
      return buildPreviewPayload(dto.purpose);
    },
    async saveSnapshot(snapshot: Row, client: Row = db.prisma) {
      return client.contextSnapshot.create({ data: snapshot });
    },
    async getTraceSnapshot(projectId: string | null, id: string) {
      return db.prisma.contextSnapshot.findFirst({ where: { id, projectId } });
    },
  };

  const llmCalls: Array<{ messages: Array<{ role: string; content: string }>; temperature?: number }> = [];
  const llmProvider = {
    async prepareTextGeneration(_projectId: string, input: any) {
      llmCalls.push({ messages: input.messages, temperature: input.temperature });
      return {
        providerId: 'prov-1',
        config: { model: input.model ?? 'mock-model', temperature: input.temperature, maxTokens: input.maxTokens },
        async execute() {
          const text = options.llmHandler({ messages: input.messages, temperature: input.temperature });
          return {
            text,
            model: input.model ?? 'mock-model',
            usage: { promptTokens: 200, completionTokens: 150, totalTokens: 350 },
          };
        },
        async *stream() {
          throw new Error('stream not used in sync fixture');
        },
      };
    },
  };

  const execution = new TracedGenerationExecutionService(
    db.prisma as any,
    contextBuilder as any,
    db.drafts,
    llmProvider as any,
    prompts,
    undefined,
    progress,
    db.references,
  );
  const reviewService = new WritingReviewGenerationService(contextBuilder as any, db.drafts, execution);
  const sceneWritingService = new SceneWritingGenerationService(contextBuilder as any, db.drafts, execution);

  return {
    ...db,
    bus,
    reviewService,
    sceneWritingService,
    llmCalls,
  };
}

test('CRIT-2.2 controller registers PATCH :draftId/review-items/:issueId and delegates to AiDraftsService', async () => {
  const handler = AiDraftsController.prototype.updateWritingReviewItemStatus;
  assert.equal(Reflect.getMetadata(PATH_METADATA, handler), ':draftId/review-items/:issueId');
  assert.equal(Reflect.getMetadata(METHOD_METADATA, handler), RequestMethod.PATCH);

  const calls: unknown[][] = [];
  const controller = new AiDraftsController({
    updateWritingReviewItemStatus: async (...args: unknown[]) => {
      calls.push(args);
      return { id: 'draft-1', isStale: false };
    },
  } as any);

  const result = await controller.updateWritingReviewItemStatus('p1', 'draft-1', 'llm_1', { status: 'resolved' });
  assert.deepEqual(result, { id: 'draft-1', isStale: false });
  assert.deepEqual(calls, [['p1', 'draft-1', 'llm_1', { status: 'resolved' }]]);
});

test('CRIT-2.2 applyDraft forbids writing_review drafts (scene and chapter) without side effects', async () => {
  const f = createMockDb();
  const sceneReview = f.seedReviewDraft({ id: 'draft-scene-review' });
  const chapterReview = f.seedReviewDraft({
    id: 'draft-chapter-review',
    targetId: 'ch1',
    payload: {
      targetKind: 'chapter',
      chapterId: 'ch1',
      sceneId: null,
      baseVersionId: 'cv-1',
      summary: '章节审稿结论',
      issues: [],
    },
    generationMetadata: {
      intent: 'review_writing',
      schemaVersion: 1,
      targetKind: 'chapter',
      chapterId: 'ch1',
      sceneId: null,
      baseVersionId: 'cv-1',
      deterministicCount: 0,
      llmCount: 0,
      totalCount: 0,
      itemStatuses: {},
    },
  });

  for (const draft of [sceneReview, chapterReview]) {
    await assert.rejects(
      f.drafts.applyDraft('p1', draft.id, { activate: true }),
      (error: unknown) =>
        error instanceof BadRequestException
        && error.message.includes('Applying targetType writing_review is not supported')
        && error.message.includes('审稿报告仅用于诊断'),
    );
  }

  assert.equal(f.tables.sceneVersion.length, 1);
  assert.equal(f.tables.chapterVersion.length, 1);
  assert.ok(f.tables.generatedDraft.every((row) => row.status === 'pending'));
});

test('CRIT-2.2 updateWritingReviewItemStatus supports open/resolved/ignored transitions, preserves metadata, and enforces 400/404/409', async () => {
  const f = createMockDb();
  const reviewDraft = f.seedReviewDraft({ id: 'draft-review-1' });
  const discardedReview = f.seedReviewDraft({ id: 'draft-review-discarded', status: 'discarded' });
  const supersededReview = f.seedReviewDraft({ id: 'draft-review-superseded', status: 'superseded' });
  const deletedReview = f.seedReviewDraft({ id: 'draft-review-deleted', deletedAt: new Date(30_000) });
  const otherProjectReview = f.seedReviewDraft({ id: 'draft-review-p2', projectId: 'p2' });
  f.tables.generatedDraft.push({
    id: 'draft-scene-ver-1',
    projectId: 'p1',
    targetType: 'scene_version',
    targetId: 'sc1',
    draftType: 'generateScene',
    payload: { content: '正文内容' },
    status: 'pending',
    generationMetadata: {},
    createdAt: new Date(20_000),
    updatedAt: new Date(20_000),
    deletedAt: null,
  });

  // open -> resolved -> ignored -> open
  const r1 = await f.drafts.updateWritingReviewItemStatus('p1', reviewDraft.id, 'llm_1', { status: 'resolved' });
  assert.equal(r1.isStale, false);
  assert.deepEqual((r1.generationMetadata as WritingReviewDraftMetadata).itemStatuses, {
    llm_1: 'resolved',
    det_cliche_1: 'open',
  });
  assert.equal((r1.generationMetadata as WritingReviewDraftMetadata).baseVersionId, 'sv-1');
  assert.equal((r1.generationMetadata as WritingReviewDraftMetadata).totalCount, 2);

  const r2 = await f.drafts.updateWritingReviewItemStatus('p1', reviewDraft.id, 'llm_1', { status: 'ignored' });
  assert.deepEqual((r2.generationMetadata as WritingReviewDraftMetadata).itemStatuses, {
    llm_1: 'ignored',
    det_cliche_1: 'open',
  });

  const r3 = await f.drafts.updateWritingReviewItemStatus('p1', reviewDraft.id, 'llm_1', { status: 'open' });
  assert.deepEqual((r3.generationMetadata as WritingReviewDraftMetadata).itemStatuses, {
    llm_1: 'open',
    det_cliche_1: 'open',
  });

  // Persisted state visible via getDraft
  const fetched = await f.drafts.getDraft('p1', reviewDraft.id);
  assert.equal(fetched.isStale, false);
  assert.deepEqual((fetched.generationMetadata as WritingReviewDraftMetadata).itemStatuses, {
    llm_1: 'open',
    det_cliche_1: 'open',
  });

  // 400: invalid status values, unknown fields, empty body, non-writing_review draft
  for (const badBody of [
    {},
    { status: 'dismissed' },
    { status: 'closed' },
    { status: '   ' },
    { status: null },
    { status: 123 },
    { status: 'resolved', extra: true },
  ]) {
    await assert.rejects(
      f.drafts.updateWritingReviewItemStatus('p1', reviewDraft.id, 'llm_1', badBody as any),
      BadRequestException,
    );
  }
  await assert.rejects(
    f.drafts.updateWritingReviewItemStatus('p1', 'draft-scene-ver-1', 'llm_1', { status: 'resolved' }),
    BadRequestException,
  );

  // 409: non-pending writing_review drafts
  await assert.rejects(
    f.drafts.updateWritingReviewItemStatus('p1', discardedReview.id, 'llm_1', { status: 'resolved' }),
    ConflictException,
  );
  await assert.rejects(
    f.drafts.updateWritingReviewItemStatus('p1', supersededReview.id, 'llm_1', { status: 'ignored' }),
    ConflictException,
  );

  // 404: unknown issueId, soft-deleted draft, missing draft, cross-project draft
  await assert.rejects(
    f.drafts.updateWritingReviewItemStatus('p1', reviewDraft.id, 'unknown-issue', { status: 'resolved' }),
    NotFoundException,
  );
  await assert.rejects(
    f.drafts.updateWritingReviewItemStatus('p1', deletedReview.id, 'llm_1', { status: 'resolved' }),
    NotFoundException,
  );
  await assert.rejects(
    f.drafts.updateWritingReviewItemStatus('p1', 'missing-draft', 'llm_1', { status: 'resolved' }),
    NotFoundException,
  );
  await assert.rejects(
    f.drafts.updateWritingReviewItemStatus('p1', otherProjectReview.id, 'llm_1', { status: 'resolved' }),
    NotFoundException,
  );
});

test('CRIT-2.2 derives isStale accurately for scene and chapter reviews across version switches, deletions, archives, and null versions', async () => {
  const f = createMockDb();
  const sceneDraft = f.seedReviewDraft({ id: 'dr-scene' });
  const chapterDraft = f.seedReviewDraft({
    id: 'dr-chapter',
    targetId: 'ch1',
    payload: {
      targetKind: 'chapter',
      chapterId: 'ch1',
      sceneId: null,
      baseVersionId: 'cv-1',
      summary: '章节审稿',
      issues: [],
    },
    generationMetadata: null, // Verify fallback to payload.baseVersionId + targetKind + itemStatuses normalization
  });

  // Matching currentVersionId -> isStale === false
  assert.equal((await f.drafts.getDraft('p1', sceneDraft.id)).isStale, false);
  const fetchedChapter = await f.drafts.getDraft('p1', chapterDraft.id);
  assert.equal(fetchedChapter.isStale, false);
  assert.deepEqual((fetchedChapter.generationMetadata as Record<string, unknown>).itemStatuses, {});

  // Scene switches version -> scene review stale, chapter review still fresh
  f.tables.scene[0].currentVersionId = 'sv-2';
  assert.equal((await f.drafts.getDraft('p1', sceneDraft.id)).isStale, true);
  assert.equal((await f.drafts.getDraft('p1', chapterDraft.id)).isStale, false);

  // Scene archived -> stale even if currentVersionId matches baseVersionId
  f.tables.scene[0].currentVersionId = 'sv-1';
  f.tables.scene[0].canonStatus = 'archived';
  assert.equal((await f.drafts.getDraft('p1', sceneDraft.id)).isStale, true);

  // Scene soft-deleted -> stale
  f.tables.scene[0].canonStatus = 'draft';
  f.tables.scene[0].deletedAt = new Date(50_000);
  assert.equal((await f.drafts.getDraft('p1', sceneDraft.id)).isStale, true);

  // Scene currentVersionId null with non-empty baseVersionId -> stale
  f.tables.scene[0].deletedAt = null;
  f.tables.scene[0].currentVersionId = null;
  assert.equal((await f.drafts.getDraft('p1', sceneDraft.id)).isStale, true);

  // Chapter version switch -> stale
  f.tables.chapter[0].currentVersionId = 'cv-2';
  assert.equal((await f.drafts.getDraft('p1', chapterDraft.id)).isStale, true);

  // Chapter archived -> stale even if currentVersionId matches
  f.tables.chapter[0].currentVersionId = 'cv-1';
  f.tables.chapter[0].status = 'archived';
  assert.equal((await f.drafts.getDraft('p1', chapterDraft.id)).isStale, true);

  // Chapter soft-deleted -> stale
  f.tables.chapter[0].status = 'draft';
  f.tables.chapter[0].deletedAt = new Date(50_000);
  assert.equal((await f.drafts.getDraft('p1', chapterDraft.id)).isStale, true);

  // Chapter currentVersionId null with non-empty baseVersionId -> stale
  f.tables.chapter[0].deletedAt = null;
  f.tables.chapter[0].currentVersionId = null;
  assert.equal((await f.drafts.getDraft('p1', chapterDraft.id)).isStale, true);
});

test('CRIT-2.2 listDrafts batches currentVersionId lookups with zero N+1 queries and leaves non-review drafts untouched', async () => {
  const f = createMockDb();
  const now = new Date(6_000);
  f.tables.chapter.push({
    id: 'ch2',
    projectId: 'p1',
    title: '第二章 潮声',
    orderIndex: 2,
    status: 'draft',
    currentVersionId: 'cv-2-new',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  });
  f.tables.scene.push({
    id: 'sc2',
    projectId: 'p1',
    chapterId: 'ch2',
    title: '码头对峙',
    orderIndex: 1,
    canonStatus: 'draft',
    currentVersionId: 'sv-2-new',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  });

  // 3 scene reviews (sc1 fresh, sc1 stale, sc2 stale) + 2 chapter reviews (ch1 fresh, ch2 stale) + 2 non-review drafts
  f.seedReviewDraft({ id: 'rev-sc1-fresh' });
  f.seedReviewDraft({
    id: 'rev-sc1-stale',
    payload: { targetKind: 'scene', chapterId: 'ch1', sceneId: 'sc1', baseVersionId: 'sv-old', summary: '旧版', issues: [] },
    generationMetadata: {
      intent: 'review_writing', schemaVersion: 1, targetKind: 'scene', chapterId: 'ch1', sceneId: 'sc1',
      baseVersionId: 'sv-old', deterministicCount: 0, llmCount: 0, totalCount: 0, itemStatuses: {},
    },
  });
  f.seedReviewDraft({
    id: 'rev-sc2-stale',
    targetId: 'sc2',
    payload: { targetKind: 'scene', chapterId: 'ch2', sceneId: 'sc2', baseVersionId: 'sv-2-old', summary: '旧版', issues: [] },
    generationMetadata: {
      intent: 'review_writing', schemaVersion: 1, targetKind: 'scene', chapterId: 'ch2', sceneId: 'sc2',
      baseVersionId: 'sv-2-old', deterministicCount: 0, llmCount: 0, totalCount: 0, itemStatuses: {},
    },
  });
  f.seedReviewDraft({
    id: 'rev-ch1-fresh',
    targetId: 'ch1',
    payload: { targetKind: 'chapter', chapterId: 'ch1', sceneId: null, baseVersionId: 'cv-1', summary: '章审', issues: [] },
    generationMetadata: {
      intent: 'review_writing', schemaVersion: 1, targetKind: 'chapter', chapterId: 'ch1', sceneId: null,
      baseVersionId: 'cv-1', deterministicCount: 0, llmCount: 0, totalCount: 0, itemStatuses: {},
    },
  });
  f.seedReviewDraft({
    id: 'rev-ch2-stale',
    targetId: 'ch2',
    payload: { targetKind: 'chapter', chapterId: 'ch2', sceneId: null, baseVersionId: 'cv-2-old', summary: '章审旧版', issues: [] },
    generationMetadata: {
      intent: 'review_writing', schemaVersion: 1, targetKind: 'chapter', chapterId: 'ch2', sceneId: null,
      baseVersionId: 'cv-2-old', deterministicCount: 0, llmCount: 0, totalCount: 0, itemStatuses: {},
    },
  });
  f.tables.generatedDraft.push(
    {
      id: 'non-review-scene',
      projectId: 'p1',
      targetType: 'scene_version',
      targetId: 'sc1',
      draftType: 'generateScene',
      payload: { content: '场景正文' },
      status: 'pending',
      createdAt: new Date(25_000),
      updatedAt: new Date(25_000),
      deletedAt: null,
    },
    {
      id: 'non-review-summary',
      projectId: 'p1',
      targetType: 'chapter_summary',
      targetId: 'ch1',
      draftType: 'summarizeChapter',
      payload: { summary: '章节摘要' },
      status: 'pending',
      createdAt: new Date(25_100),
      updatedAt: new Date(25_100),
      deletedAt: null,
    },
  );

  f.resetCounts();
  const listed = await f.drafts.listDrafts('p1');
  assert.equal(listed.length, 7);
  assert.equal(f.queryCounts['scene.findMany'], 1, 'scene.findMany should be called exactly once in batch');
  assert.equal(f.queryCounts['chapter.findMany'], 1, 'chapter.findMany should be called exactly once in batch');

  const byId = new Map(listed.map((draft) => [draft.id, draft]));
  assert.equal(byId.get('rev-sc1-fresh')!.isStale, false);
  assert.equal(byId.get('rev-sc1-stale')!.isStale, true);
  assert.equal(byId.get('rev-sc2-stale')!.isStale, true);
  assert.equal(byId.get('rev-ch1-fresh')!.isStale, false);
  assert.equal(byId.get('rev-ch2-stale')!.isStale, true);
  assert.equal('isStale' in byId.get('non-review-scene')!, false);
  assert.equal('isStale' in byId.get('non-review-summary')!, false);

  // Listing only non-review drafts performs 0 scene/chapter lookups
  f.resetCounts();
  const nonReviewOnly = await f.drafts.listDrafts('p1', { targetType: 'scene_version' });
  assert.equal(nonReviewOnly.length, 1);
  assert.equal('isStale' in nonReviewOnly[0], false);
  assert.equal(f.queryCounts['scene.findMany'] ?? 0, 0);
  assert.equal(f.queryCounts['chapter.findMany'] ?? 0, 0);
});

test('CRIT-2.2 E2E Scenarios 1 & 4: world_rule blocker detection -> Q4-3 partialEdit repair loop activates new version and marks old review stale', async (t) => {
  const quoteToFix = '林砚抬起右手，掌心骤然腾起一团炽烈明火，将潮湿的货舱照得通亮。';
  const prefix = '雾气顺着舷窗缝隙涌入旧船舱，铁链在暗处发出低沉的摩擦声。\n\n';
  const suffix = '\n\n门外巡港卫兵的脚步声忽然停顿了片刻，又缓缓远去。';
  const originalContent = `${prefix}${quoteToFix}${suffix}`;
  const replacementText = '林砚压低呼吸，指尖悄然凝出三枚无声寒霜灵符，借冷白微光将潮湿货舱里的暗格轮廓照了出来。';

  let callCount = 0;
  const f = createEndToEndFixture({
    sceneContent: originalContent,
    contextExtras: {
      worldRules: [
        {
          id: 'rule-no-fire',
          title: '禁火铁律',
          summary: '雾港城内严禁动用明火灵诀，违者必遭反噬失明并引来巡港铁卫。',
          isHardRule: true,
        },
      ],
    },
    llmHandler: () => {
      callCount += 1;
      if (callCount === 1) {
        return JSON.stringify({
          summary: '发现 1 处硬性世界律令违背：城内擅自燃起明火灵诀。',
          issues: [
            {
              category: 'world_rule',
              severity: 'blocker',
              title: '违背雾港禁火铁律',
              quote: quoteToFix,
              paragraphIndex: 1,
              reason: '雾港城内严禁动用明火灵诀，正文却描写林砚掌心腾起明火且未触发反噬。',
              evidenceRef: {
                sourceType: 'world_rule',
                sourceId: 'rule-no-fire',
                label: '禁火铁律',
              },
              suggestion: '改为施展无明火的寒霜灵符或暗影借光探查货舱。',
            },
          ],
        });
      }
      return replacementText;
    },
  });
  t.after(() => f.bus.onModuleDestroy());

  // Scenario 1: Run world_rule critic review
  const reviewDraft = (await f.reviewService.review('p1', { chapterId: 'ch1', sceneId: 'sc1' })) as Row;
  assert.equal(reviewDraft.targetType, 'writing_review');
  const reviewPayload = reviewDraft.payload as WritingReviewDraftPayload;
  assert.equal(reviewPayload.baseVersionId, 'sv-1');
  assert.equal(reviewPayload.issues.length, 1);

  const worldRuleIssue = reviewPayload.issues[0];
  assert.equal(worldRuleIssue.category, 'world_rule');
  assert.equal(worldRuleIssue.severity, 'blocker');
  assert.equal(worldRuleIssue.quote, quoteToFix);
  assert.equal(worldRuleIssue.startOffset, prefix.length);
  assert.equal(worldRuleIssue.endOffset, prefix.length + quoteToFix.length);
  assert.equal(originalContent.slice(worldRuleIssue.startOffset!, worldRuleIssue.endOffset!), quoteToFix);
  assert.deepEqual(worldRuleIssue.evidenceRef, {
    sourceType: 'world_rule',
    sourceId: 'rule-no-fire',
    label: '禁火铁律',
  });

  // Before repair: review is fresh and cannot be applied directly
  assert.equal((await f.drafts.getDraft('p1', reviewDraft.id)).isStale, false);
  await assert.rejects(f.drafts.applyDraft('p1', reviewDraft.id, {}), BadRequestException);

  // Scenario 4: Feed review issue's quote + offsets + suggestion straight into Q4-3 partialEditSceneVersion
  const editDraft = (await f.sceneWritingService.partialEditSceneVersion('p1', {
    chapterId: 'ch1',
    sceneId: 'sc1',
    mode: 'rewrite_selection',
    selection: {
      baseVersionId: reviewPayload.baseVersionId,
      startOffset: worldRuleIssue.startOffset!,
      endOffset: worldRuleIssue.endOffset!,
      selectedText: worldRuleIssue.quote,
    },
    instruction: worldRuleIssue.suggestion,
  })) as Row;
  assert.equal(editDraft.targetType, 'scene_version');
  assert.equal(editDraft.payload.partialEdit, true);
  assert.equal(editDraft.payload.replacementText, replacementText);

  // Apply & activate the partial edit draft
  const appliedEdit = await f.drafts.applyDraft('p1', editDraft.id, { activate: true });
  assert.equal(appliedEdit.status, 'applied');
  assert.ok(appliedEdit.appliedTargetId);
  assert.notEqual(appliedEdit.appliedTargetId, 'sv-1');

  const activeScene = f.tables.scene.find((row) => row.id === 'sc1')!;
  assert.equal(activeScene.currentVersionId, appliedEdit.appliedTargetId);

  const newVersion = f.tables.sceneVersion.find((row) => row.id === appliedEdit.appliedTargetId)!;
  assert.equal(newVersion.content, `${prefix}${replacementText}${suffix}`);
  assert.equal(newVersion.content.slice(0, prefix.length), prefix);
  assert.equal(newVersion.content.slice(newVersion.content.length - suffix.length), suffix);

  // Old writing_review draft now derives isStale === true in getDraft, listDrafts, and status update
  const staleFetched = await f.drafts.getDraft('p1', reviewDraft.id);
  assert.equal(staleFetched.isStale, true);

  const listedReviews = await f.drafts.listDrafts('p1', { targetType: 'writing_review', targetId: 'sc1' });
  assert.equal(listedReviews.length, 1);
  assert.equal(listedReviews[0].isStale, true);

  const resolvedReview = await f.drafts.updateWritingReviewItemStatus('p1', reviewDraft.id, worldRuleIssue.id, {
    status: 'resolved',
  });
  assert.equal(resolvedReview.isStale, true);
  assert.equal((resolvedReview.generationMetadata as WritingReviewDraftMetadata).itemStatuses[worldRuleIssue.id], 'resolved');
});

test('CRIT-2.2 E2E Scenario 2: pov_leak blocker detection with povUnawareGuard evidence', async (t) => {
  const leakedQuote = '他心底早已明白老船长正是失踪二十年的亲生父亲，只是此刻还不愿挑破。';
  const sceneContent = `油灯在桌上晃出昏黄光圈。\n\n${leakedQuote}\n\n老船长推过一碗热茶，没有多言。`;

  const f = createEndToEndFixture({
    sceneContent,
    contextExtras: {
      memory: {
        facts: [],
        threads: [],
        secrets: {
          povKnown: [],
          povAware: [],
          povUnawareGuard: [
            {
              id: 'mem-secret-father',
              title: '船长真实身份',
              content: '老船长是林砚的生父，但林砚当前对此完全不知情。',
            },
          ],
        },
      },
    },
    llmHandler: () =>
      JSON.stringify({
        summary: '发现 1 处 POV 信息泄密硬伤。',
        issues: [
          {
            category: 'pov_leak',
            severity: 'blocker',
            title: '林砚视角提前知晓生父秘密',
            quote: leakedQuote,
            paragraphIndex: 1,
            reason: '记忆护栏标明林砚尚不知晓老船长是其生父，内心独白直接泄密。',
            evidenceRef: {
              sourceType: 'memory_record',
              sourceId: 'mem-secret-father',
              label: '船长真实身份',
            },
            suggestion: '删除内心确认血缘关系的句子，改为只察觉对方眼角旧疤似曾相识。',
          },
        ],
      }),
  });
  t.after(() => f.bus.onModuleDestroy());

  const reviewDraft = (await f.reviewService.review('p1', { chapterId: 'ch1', sceneId: 'sc1' })) as Row;
  const payload = reviewDraft.payload as WritingReviewDraftPayload;
  assert.equal(payload.issues.length, 1);
  const issue = payload.issues[0];
  assert.equal(issue.category, 'pov_leak');
  assert.equal(issue.severity, 'blocker');
  assert.equal(sceneContent.slice(issue.startOffset!, issue.endOffset!), leakedQuote);
  assert.deepEqual(issue.evidenceRef, {
    sourceType: 'memory_record',
    sourceId: 'mem-secret-father',
    label: '船长真实身份',
  });
  assert.equal((await f.drafts.getDraft('p1', reviewDraft.id)).isStale, false);
});

test('CRIT-2.2 E2E Scenario 3: ooc warning detection with ignored/resolved/open status transitions', async (t) => {
  const oocQuote = '林砚一脚踹翻木桌，指着沈青的鼻子破口大骂：“你这蠢货也配跟我称兄道弟！”';
  const sceneContent = `货舱里一时只剩雨声。\n\n${oocQuote}\n\n沈青愣在原地，半晌没接话。`;

  const f = createEndToEndFixture({
    sceneContent,
    contextExtras: {
      characters: [
        {
          id: 'char-linyan',
          name: '林砚',
          personality: '沉静克制、极少失态，面对盟友一向以沉默代替责难',
        },
      ],
      relationships: [
        {
          id: 'rel-lin-shen',
          label: '生死之交',
          description: '林砚与沈青曾共度沉船之劫，彼此高度信任',
        },
      ],
    },
    llmHandler: () =>
      JSON.stringify({
        summary: '发现 1 处人物言行 OOC 警告。',
        issues: [
          {
            category: 'ooc',
            severity: 'warning',
            title: '林砚情绪失控谩骂盟友违背人设',
            quote: oocQuote,
            paragraphIndex: 1,
            reason: '林砚人设为沉静克制，且与沈青为生死之交，无铺垫下破口大骂明显 OOC。',
            evidenceRef: {
              sourceType: 'character',
              sourceId: 'char-linyan',
              label: '林砚人物卡',
            },
            suggestion: '改为林砚压低嗓音冷冷指出计划漏洞，以克制语气传达不满。',
          },
        ],
      }),
  });
  t.after(() => f.bus.onModuleDestroy());

  const reviewDraft = (await f.reviewService.review('p1', { chapterId: 'ch1', sceneId: 'sc1' })) as Row;
  const payload = reviewDraft.payload as WritingReviewDraftPayload;
  assert.equal(payload.issues.length, 1);
  const issue = payload.issues[0];
  assert.equal(issue.category, 'ooc');
  assert.equal(issue.severity, 'warning');
  assert.equal(sceneContent.slice(issue.startOffset!, issue.endOffset!), oocQuote);
  assert.deepEqual(issue.evidenceRef, {
    sourceType: 'character',
    sourceId: 'char-linyan',
    label: '林砚人物卡',
  });

  // Transition open -> ignored -> resolved -> open while keeping isStale === false
  for (const nextStatus of ['ignored', 'resolved', 'open'] as const) {
    const updated = await f.drafts.updateWritingReviewItemStatus('p1', reviewDraft.id, issue.id, {
      status: nextStatus,
    });
    assert.equal(updated.isStale, false);
    assert.equal((updated.generationMetadata as WritingReviewDraftMetadata).itemStatuses[issue.id], nextStatus);
  }
});
