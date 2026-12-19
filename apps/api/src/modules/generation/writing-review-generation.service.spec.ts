import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException, ConflictException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { standardGenerationTaskTypes } from '../generation-references/generation.contracts';
import { PromptsService } from '../prompts/prompts.service';
import { writingReviewPromptVersions } from '../prompts/writing-review.prompts';
import { GenerationProgressBus } from './generation-progress-bus';
import { GenerationProgressService, type GenerationProgress } from './generation-progress.service';
import {
  GenerationProgressController,
  WritingReviewGenerationController,
} from './generation.controller';
import { GenerationModule } from './generation.module';
import { GenerationTraceService } from './generation-trace.service';
import {
  GENERATION_OUTPUT_RULES,
  GENERATION_TASK_TYPES,
  generationDraftRecords,
} from './generation.types';
import { TracedGenerationExecutionService } from './traced-generation-execution.service';
import {
  GenerateWritingReviewDto,
  WritingReviewGenerationService,
} from './writing-review-generation.service';

type Row = Record<string, any>;

const SCENE_CONTENT = [
  '林砚深吸一口气，低声念出暗影契约的禁咒。',
  '他心里很清楚船长是他的亲生父亲，于是故意隐瞒了灯塔的真相。',
].join('\n\n');

const CHAPTER_CONTENT = [
  '夜雨砸在港口石阶上，林砚推开了旧船舱的门。',
  '他深吸一口气，没有提及任何多余的秘密，只在桌上放下那枚铜钥。',
].join('\n\n');

const SCENE_LLM_RAW = JSON.stringify({
  summary: '发现 1 处视角泄密硬伤，另存在 AI 套话与禁词问题。',
  issues: [
    {
      category: 'pov_leak',
      severity: 'blocker',
      title: 'POV 提前知晓未知秘密',
      quote: '他心里很清楚船长是他的亲生父亲',
      paragraphIndex: 1,
      reason: '船长身份处于 POV 未知秘密护栏中，林砚当前视角不应知晓。',
      evidenceRef: {
        sourceType: 'memory_record',
        sourceId: 'mem-secret-1',
        label: '船长真实身份',
      },
      suggestion: '删除内心确认父子关系的表述，改为只通过外在细节产生模糊怀疑。',
    },
    {
      category: 'world_rule',
      severity: 'warning',
      title: '禁咒代价未体现',
      quote: '低声念出暗影契约的禁咒',
      paragraphIndex: 0,
      reason: '依据世界铁律，施展禁咒必须付出记忆或体力代价。',
      evidenceRef: {
        sourceType: 'world_rule',
        sourceId: 'rule-1',
        label: '禁咒代价律',
      },
      suggestion: '补充施咒后林砚出现短暂失忆或反噬眩晕的细节。',
    },
  ],
});

const CHAPTER_LLM_RAW = JSON.stringify({
  summary: '章节整体连续性稳定，仅有一处轻微节奏建议。',
  issues: [
    {
      category: 'beat_drift',
      severity: 'suggestion',
      title: '章纲伏笔落点偏轻',
      quote: '只在桌上放下那枚铜钥。',
      paragraphIndex: 1,
      reason: '章纲要求铜钥交接引发对方警觉。',
      evidenceRef: {
        sourceType: 'scene_plan',
        sourceId: 'plan-ch-1',
        label: '第1章章纲',
      },
      suggestion: '增加对方看见铜钥后的神态停顿或追问动作。',
    },
  ],
});

function createFixture(options: {
  rawText?: string;
  targetKind?: 'scene' | 'chapter';
  content?: string;
  scopeMismatch?: boolean;
} = {}) {
  const targetKind = options.targetKind ?? 'scene';
  let rawText = options.rawText ?? (targetKind === 'scene' ? SCENE_LLM_RAW : CHAPTER_LLM_RAW);
  const content = options.content ?? (targetKind === 'scene' ? SCENE_CONTENT : CHAPTER_CONTENT);

  const tables: Record<string, Row[]> = {};
  const locks: Array<{ sql: string; values: unknown[] }> = [];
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
        if (table === 'generationTask' && data.requestKey != null) {
          assert.ok(
            !rows.some((row) => row.projectId === data.projectId && row.requestKey === data.requestKey),
            'unique persisted request key',
          );
        }
        if (table === 'generatedDraft' && data.sourceAttemptId != null) {
          assert.ok(
            !rows.some(
              (row) => row.sourceAttemptId === data.sourceAttemptId && row.outputIndex === data.outputIndex,
            ),
            'unique output index',
          );
        }
        const definedData = Object.fromEntries(
          Object.entries(structuredClone(data)).filter(([, value]) => value !== undefined),
        );
        const now = new Date(1000 + ++nextId);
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
        const found = find({ ...args, take: 1 })[0];
        return found ? structuredClone(found) : null;
      },
      async findUnique(args: Row) {
        const found = find({ ...args, take: 1 })[0];
        return found ? structuredClone(found) : null;
      },
      async findUniqueOrThrow(args: Row) {
        const found = find({ ...args, take: 1 })[0];
        assert.ok(found, `${table}.findUniqueOrThrow target exists`);
        return structuredClone(found);
      },
      async findMany(args: Row = {}) {
        return structuredClone(find(args));
      },
      async count({ where = {} }: Row = {}) {
        return find({ where }).length;
      },
      async update({ where, data }: Row) {
        const row = rows.find((item) => matches(item, where));
        assert.ok(row, `${table}.update target exists`);
        Object.assign(row, structuredClone(data), {
          updatedAt: data.updatedAt ?? new Date(row.updatedAt.getTime() + 1000),
        });
        return structuredClone(row);
      },
      async updateMany({ where = {}, data }: Row) {
        const matched = rows.filter((item) => matches(item, where));
        for (const row of matched) {
          Object.assign(row, structuredClone(data), {
            updatedAt: data.updatedAt ?? new Date(row.updatedAt.getTime() + 1000),
          });
        }
        return { count: matched.length };
      },
      async upsert({ where, create, update }: Row) {
        const existing = rows.find((item) => matches(item, where));
        if (existing) {
          Object.assign(existing, structuredClone(update));
          return structuredClone(existing);
        }
        return prisma[table].create({ data: create });
      },
    };
  }

  tables.project.push({ id: 'p1', deletedAt: null, title: '雾港纪事' });
  tables.chapter.push({
    id: 'ch1',
    projectId: 'p1',
    title: '第一章 雾港旧船',
    orderIndex: 1,
    status: 'draft',
    deletedAt: null,
  });
  tables.scene.push({
    id: 'sc1',
    projectId: 'p1',
    chapterId: 'ch1',
    title: '审讯旧船舱',
    orderIndex: 1,
    canonStatus: 'draft',
    deletedAt: null,
  });

  prisma.$queryRaw = async (query: any, ...values: unknown[]) => {
    const sql = Array.isArray(query) ? query.join('?') : query.sql;
    const bound = Array.isArray(query) ? values : query.values;
    locks.push({ sql: String(sql), values: bound });
    if (/pg_advisory_xact_lock/.test(String(sql))) {
      return [{ pg_advisory_xact_lock: '' }];
    }
    return [{ id: bound?.[0] ?? 'locked' }];
  };
  prisma.$transaction = async (fn: (tx: Row) => Promise<unknown>) => {
    const snap = structuredClone(tables);
    try {
      return await fn(prisma);
    } catch (error) {
      for (const [key, rows] of Object.entries(snap)) {
        tables[key].splice(0, tables[key].length, ...rows);
      }
      throw error;
    }
  };

  const contextCalls: Row[] = [];
  const contextBuilder = {
    async preview(projectId: string, dto: Row) {
      contextCalls.push({ projectId, ...structuredClone(dto) });
      const effectiveKind = options.scopeMismatch ? (dto.sceneId ? 'chapter' : 'scene') : dto.sceneId ? 'scene' : 'chapter';
      const payload: Row = {
        targetKind: effectiveKind,
        chapterId: dto.chapterId,
        sceneId: effectiveKind === 'scene' ? (dto.sceneId ?? 'sc1') : null,
        chapterOrder: 1,
        baseVersionId: effectiveKind === 'scene' ? 'sv-1' : 'cv-1',
        project: { id: projectId, title: '雾港纪事', writingStyle: '冷峻悬疑', tone: '压抑', pov: '第三人称限知' },
        chapter: { id: dto.chapterId, title: '第一章 雾港旧船', orderIndex: 1 },
        ...(effectiveKind === 'scene'
          ? {
              scene: { id: dto.sceneId, title: '审讯旧船舱', orderIndex: 1 },
              related: { povCharacter: { id: 'char-1', name: '林砚' } },
            }
          : {
              chapterPlan: { id: 'plan-ch-1', title: '第1章章纲', goal: '以铜钥试探船员' },
            }),
        writingCraft: {
          antiAiClicheEnabled: true,
          forbiddenPhrases: ['暗影契约'],
        },
        worldRules: [
          { id: 'rule-1', title: '禁咒代价律', isHardRule: true, content: '施展禁咒必须付出代价' },
        ],
        memory: {
          facts: [{ id: 'mem-fact-1', title: '旧港封锁', content: '港口午夜封锁' }],
          threads: [],
          secrets: {
            povKnown: [],
            povAware: [],
            povUnawareGuard: [
              { id: 'mem-secret-1', title: '船长真实身份', content: '船长是林砚的亲生父亲' },
            ],
          },
        },
        manuscript: {
          versionId: effectiveKind === 'scene' ? 'sv-1' : 'cv-1',
          content,
        },
        ...(dto.userGuidance ? { userGuidance: dto.userGuidance } : {}),
        ...(dto.userInput ? { userInput: dto.userInput } : {}),
      };
      return {
        projectId,
        purpose: 'review_writing',
        targetType: effectiveKind,
        targetId: effectiveKind === 'scene' ? dto.sceneId : dto.chapterId,
        chapterId: dto.chapterId,
        sceneId: effectiveKind === 'scene' ? dto.sceneId : undefined,
        payload,
        sourceRefs: [
          { type: effectiveKind === 'scene' ? 'scene_version' : 'chapter_version', id: effectiveKind === 'scene' ? 'sv-1' : 'cv-1' },
          { type: 'world_rule', id: 'rule-1' },
          { type: 'memory_record', id: 'mem-secret-1' },
        ],
        tokenEstimate: 300,
        metadata: {},
        builderVersion: 'context-builder-p1',
      };
    },
    async saveSnapshot(snapshot: Row, client: Row = prisma) {
      return client.contextSnapshot.create({ data: snapshot });
    },
    async getTraceSnapshot(projectId: string | null, id: string) {
      return prisma.contextSnapshot.findFirst({ where: { id, projectId } });
    },
  };

  let hook: () => Promise<void> = async () => {};
  const providerCalls: Row[] = [];
  const provider = {
    async prepareTextGeneration(projectId: string, input: Row) {
      providerCalls.push({ projectId, ...structuredClone(input) });
      return {
        providerId: 'mock-provider',
        config: { model: input.model ?? 'mock-critic', temperature: input.temperature, maxTokens: input.maxTokens },
        async execute() {
          await hook();
          return { text: rawText, finishReason: 'stop', tokenUsage: { totalTokens: 42 } };
        },
        async *stream() {
          await hook();
          yield { type: 'delta', text: rawText.slice(0, 24) };
          yield { type: 'delta', text: rawText.slice(24) };
          yield { type: 'usage', tokenUsage: { totalTokens: 42 } };
          yield { type: 'done', finishReason: 'stop' };
        },
      };
    },
  };

  const drafts = new AiDraftsService(prisma as any);
  const prompts = new PromptsService(prisma as any);
  const bus = new GenerationProgressBus<GenerationProgress>();
  const progress = new GenerationProgressService(prisma as any, undefined, drafts, bus);
  const execution = new TracedGenerationExecutionService(
    prisma as any,
    contextBuilder as any,
    drafts,
    provider as any,
    prompts,
    undefined,
    progress,
  );
  const service = new WritingReviewGenerationService(contextBuilder as any, drafts, execution);
  const trace = new GenerationTraceService(prisma as any, undefined, drafts, prompts, contextBuilder as any);

  const seedDraft = (id: string, extra: Row = {}) =>
    prisma.generatedDraft.create({
      data: {
        id,
        projectId: 'p1',
        targetType: 'writing_review',
        targetId: targetKind === 'scene' ? 'sc1' : 'ch1',
        draftType: 'reviewWriting',
        payload: {
          targetKind,
          chapterId: 'ch1',
          sceneId: targetKind === 'scene' ? 'sc1' : null,
          baseVersionId: targetKind === 'scene' ? 'sv-0' : 'cv-0',
          summary: '旧审稿报告',
          issues: [],
        },
        ...extra,
      },
    });

  const awaitTerminal = async (taskId: string) => {
    const stream = await progress.stream('p1', taskId);
    return new Promise<GenerationProgress>((resolve, reject) =>
      stream.subscribe({
        next(state) {
          if (['succeeded', 'failed', 'canceled'].includes(state.status)) resolve(state);
        },
        error: reject,
      }),
    );
  };

  return {
    tables,
    locks,
    prisma,
    contextBuilder,
    contextCalls,
    providerCalls,
    drafts,
    prompts,
    progress,
    bus,
    execution,
    service,
    trace,
    seedDraft,
    awaitTerminal,
    setRawText(value: string) {
      rawText = value;
    },
    setHook(fn: () => Promise<void>) {
      hook = fn;
    },
  };
}

test('CRIT-2.1 activates reviewWriting across shared task registry, output rules, controller routes, and module wiring', () => {
  assert.equal(GENERATION_TASK_TYPES.length, 15);
  assert.equal(standardGenerationTaskTypes.length, 15);
  assert.ok(GENERATION_TASK_TYPES.includes('reviewWriting'));
  assert.ok(standardGenerationTaskTypes.includes('reviewWriting'));
  assert.deepEqual([...standardGenerationTaskTypes].sort(), [...GENERATION_TASK_TYPES].sort());

  const sceneRecord = generationDraftRecords(
    'reviewWriting',
    { projectId: 'p1', chapterId: 'ch1', sceneId: 'sc1', taskId: 't1', sourceDraftId: 'old-sc' },
    { payload: { summary: 'ok', issues: [] }, textPreview: 'ok' },
  )[0];
  assert.deepEqual(sceneRecord, {
    targetType: 'writing_review',
    targetId: 'sc1',
    draftType: 'reviewWriting',
    payload: { summary: 'ok', issues: [] },
    textPreview: 'ok',
    previousDraftId: 'old-sc',
    metadata: undefined,
  });

  const chapterRecord = generationDraftRecords(
    'reviewWriting',
    { projectId: 'p1', chapterId: 'ch1', taskId: 't2', sourceDraftId: 'old-ch' },
    { payload: { summary: 'ok', issues: [] }, textPreview: 'ok' },
  )[0];
  assert.equal(chapterRecord.targetType, 'writing_review');
  assert.equal(chapterRecord.targetId, 'ch1');
  assert.equal(chapterRecord.draftType, 'reviewWriting');
  assert.equal(chapterRecord.previousDraftId, 'old-ch');

  assert.equal(
    Reflect.getMetadata(PATH_METADATA, WritingReviewGenerationController),
    'projects/:projectId/ai-drafts/generation',
  );
  assert.equal(
    Reflect.getMetadata(PATH_METADATA, WritingReviewGenerationController.prototype.review),
    'writing-review',
  );
  assert.equal(
    Reflect.getMetadata(METHOD_METADATA, WritingReviewGenerationController.prototype.review),
    RequestMethod.POST,
  );
  assert.equal(
    Reflect.getMetadata(PATH_METADATA, WritingReviewGenerationController.prototype.stream),
    'writing-review/stream',
  );
  assert.equal(
    Reflect.getMetadata(METHOD_METADATA, WritingReviewGenerationController.prototype.stream),
    RequestMethod.POST,
  );
  assert.equal(
    Reflect.getMetadata(PATH_METADATA, WritingReviewGenerationController.prototype.preview),
    'writing-review/context',
  );
  assert.equal(
    Reflect.getMetadata(METHOD_METADATA, WritingReviewGenerationController.prototype.preview),
    RequestMethod.POST,
  );

  const controllers = Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, GenerationModule) as unknown[];
  const providers = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, GenerationModule) as unknown[];
  assert.ok(controllers.includes(WritingReviewGenerationController));
  assert.ok(providers.includes(WritingReviewGenerationService));

  const calls: Array<{ method: string; args: unknown[] }> = [];
  const controller = new WritingReviewGenerationController({
    review: (...args: unknown[]) => {
      calls.push({ method: 'review', args });
      return 'review-res';
    },
    preview: (...args: unknown[]) => {
      calls.push({ method: 'preview', args });
      return 'preview-res';
    },
  } as unknown as WritingReviewGenerationService);
  const dto: GenerateWritingReviewDto = { chapterId: 'ch1', sceneId: 'sc1' };
  assert.equal(controller.review('p1', dto), 'review-res');
  assert.equal(controller.stream('p1', dto), 'review-res');
  assert.equal(controller.preview('p1', dto), 'preview-res');
  assert.deepEqual(calls, [
    { method: 'review', args: ['p1', dto] },
    { method: 'review', args: ['p1', dto, true] },
    { method: 'preview', args: ['p1', dto] },
  ]);
});

for (const streaming of [false, true] as const) {
  test(
    `CRIT-2.1 scene-level ${streaming ? 'stream' : 'sync'} review merges deterministic+LLM issues, supersedes pending reports, and preserves clean trace`,
    { timeout: 5000 },
    async (t) => {
      const f = createFixture({ targetKind: 'scene' });
      t.after(() => f.bus.onModuleDestroy());

      await f.seedDraft('old-1');
      await f.seedDraft('old-2');
      await f.seedDraft('other-chapter-review', { targetId: 'ch1' });
      await f.seedDraft('applied-review', { status: 'applied' });
      await f.seedDraft('discarded-review', { status: 'discarded' });
      await f.seedDraft('foreign-review', { projectId: 'other-project' });
      await f.seedDraft('other-target-type', { targetType: 'scene_version', draftType: 'generateScene' });
      await f.seedDraft('deleted-review', { deletedAt: new Date() });

      const dto: GenerateWritingReviewDto = {
        chapterId: ' ch1 ',
        sceneId: ' sc1 ',
        excludedMemoryIds: [' mem-b ', 'mem-a', 'mem-b'],
        targetWordCount: 500,
        instruction: '重点检查 POV 泄密与禁咒代价',
        feedback: '上次漏看了台词',
        selectedDraftIds: [' draft-ref-1 '],
        requestKey: 'review-scene-1',
      };
      const snapshotDto = structuredClone(dto);

      let taskId: string;
      if (streaming) {
        const started = await f.service.review('p1', dto, true);
        assert.equal(started.created, true);
        taskId = started.taskId;

        const terminal = await f.awaitTerminal(taskId);
        assert.equal(terminal.status, 'succeeded', terminal.error);
        assert.equal(terminal.text, SCENE_LLM_RAW);
        assert.equal(terminal.drafts?.length, 1);

        const events = new GenerationProgressController(f.progress).projectEvents('p1', taskId);
        await new Promise<void>((resolve, reject) =>
          events.subscribe({
            next(event) {
              assert.equal(event.type, 'progress');
              assert.equal((event.data as any).taskId, taskId);
            },
            complete: resolve,
            error: reject,
          }),
        );

        const previewCountBeforeReplay = f.contextCalls.length;
        assert.deepEqual(await f.service.review('p1', dto, true), { taskId, created: false });
        assert.equal(f.contextCalls.length, previewCountBeforeReplay);

        for (const mutation of [
          { sceneId: undefined },
          { chapterId: 'ch2' },
          { excludedMemoryIds: ['mem-a'] },
          { targetWordCount: 800 },
          { temperature: 0.4 },
          { instruction: 'changed' },
          { feedback: 'changed' },
          { selectedDraftIds: ['other'] },
          { providerId: 'p-other' },
          { model: 'other-model' },
        ]) {
          await assert.rejects(f.service.review('p1', { ...dto, ...mutation }, true), BadRequestException);
        }
      } else {
        const published = (await f.service.review('p1', dto)) as Row;
        taskId = published.sourceTaskId;
      }

      assert.deepEqual(dto, snapshotDto, 'caller DTO must remain immutable');
      assert.equal(f.providerCalls.length, 1);
      assert.equal(f.providerCalls[0].temperature, 0.25);
      assert.equal(f.providerCalls[0].maxTokens, 4000);
      assert.deepEqual(f.contextCalls[0], {
        projectId: 'p1',
        purpose: 'review_writing',
        chapterId: 'ch1',
        sceneId: 'sc1',
        userGuidance: '重点检查 POV 泄密与禁咒代价',
        userInput: '上次漏看了台词',
        selectedDraftIds: ['draft-ref-1'],
        excludedMemoryIds: ['mem-a', 'mem-b'],
      });

      const draft = f.tables.generatedDraft.find((row) => row.sourceTaskId === taskId)!;
      assert.ok(draft, 'published writing_review draft exists');
      assert.deepEqual(
        [draft.targetType, draft.targetId, draft.draftType, draft.status, draft.outputIndex],
        ['writing_review', 'sc1', 'reviewWriting', 'pending', 0],
      );
      assert.ok(draft.previousDraftId === 'old-1' || draft.previousDraftId === 'old-2');
      assert.equal(draft.payload.targetKind, 'scene');
      assert.equal(draft.payload.chapterId, 'ch1');
      assert.equal(draft.payload.sceneId, 'sc1');
      assert.equal(draft.payload.baseVersionId, 'sv-1');

      const issues = draft.payload.issues as Array<Record<string, any>>;
      assert.ok(issues.some((item) => item.origin === 'deterministic' && item.title.includes('暗影契约')));
      assert.ok(issues.some((item) => item.origin === 'deterministic' && item.title.includes('深吸一口气')));
      assert.ok(issues.some((item) => item.origin === 'deterministic' && item.id === 'det_word_count'));
      const povIssue = issues.find((item) => item.category === 'pov_leak');
      assert.ok(povIssue);
      assert.equal(povIssue.severity, 'blocker');
      assert.equal(povIssue.paragraphIndex, 1);
      assert.equal(
        SCENE_CONTENT.slice(povIssue.startOffset, povIssue.endOffset),
        '他心里很清楚船长是他的亲生父亲',
      );
      assert.deepEqual(povIssue.evidenceRef, {
        sourceType: 'memory_record',
        sourceId: 'mem-secret-1',
        label: '船长真实身份',
      });

      assert.equal(draft.generationMetadata.intent, 'review_writing');
      assert.equal(draft.generationMetadata.schemaVersion, 1);
      assert.equal(draft.generationMetadata.deterministicCount, 3);
      assert.equal(draft.generationMetadata.llmCount, 2);
      assert.equal(draft.generationMetadata.totalCount, 5);
      assert.equal(Object.keys(draft.generationMetadata.itemStatuses).length, 5);
      assert.ok(Object.values(draft.generationMetadata.itemStatuses).every((status) => status === 'open'));
      assert.equal(draft.generationMetadata.sourceRefs.length, 3);

      // Supersession scope: only pending writing_review drafts for sc1 are superseded
      assert.equal(f.tables.generatedDraft.find((row) => row.id === 'old-1')!.status, 'superseded');
      assert.equal(f.tables.generatedDraft.find((row) => row.id === 'old-2')!.status, 'superseded');
      assert.equal(f.tables.generatedDraft.find((row) => row.id === 'other-chapter-review')!.status, 'pending');
      assert.equal(f.tables.generatedDraft.find((row) => row.id === 'applied-review')!.status, 'applied');
      assert.equal(f.tables.generatedDraft.find((row) => row.id === 'discarded-review')!.status, 'discarded');
      assert.equal(f.tables.generatedDraft.find((row) => row.id === 'foreign-review')!.status, 'pending');
      assert.equal(f.tables.generatedDraft.find((row) => row.id === 'other-target-type')!.status, 'pending');
      assert.equal(f.tables.generatedDraft.find((row) => row.id === 'deleted-review')!.status, 'pending');

      // Immutable prompt identity
      assert.equal(f.tables.promptTemplate[0].id, 'builtin:writing-review:review_writing');
      assert.equal(f.tables.promptTemplate[0].name, 'writing-review');
      assert.equal(f.tables.promptTemplate[0].task, 'reviewWriting');
      assert.equal(f.tables.promptVersion[0].version, writingReviewPromptVersions.review_writing);

      // Clean trace and reference audit
      const traceResult = await f.trace.getTrace('p1', taskId, true);
      assert.equal(traceResult.task.status, 'succeeded');
      assert.deepEqual(traceResult.warnings, []);
      assert.deepEqual(await f.trace.auditReferences('p1'), []);

      // Writer-Critic isolation: writing_review draft cannot be applied via AiDraftsService
      await assert.rejects(
        f.drafts.applyDraft('p1', draft.id, {}),
        (error: unknown) =>
          error instanceof BadRequestException
          && error.message.includes('Applying targetType writing_review is not supported'),
      );
      assert.equal(f.tables.sceneVersion.length, 0);
      assert.equal(f.tables.chapterVersion.length, 0);
    },
  );
}

test('CRIT-2.1 chapter-level review binds targetId to chapterId and isolates scene-level pending reports', async (t) => {
  const f = createFixture({ targetKind: 'chapter' });
  t.after(() => f.bus.onModuleDestroy());

  await f.seedDraft('old-ch-review', { targetId: 'ch1' });
  await f.seedDraft('scene-review-untouched', { targetId: 'sc1' });

  const published = (await f.service.review('p1', { chapterId: 'ch1', temperature: 0.15 })) as Row;
  assert.equal(f.providerCalls[0].temperature, 0.15);
  assert.equal(published.targetType, 'writing_review');
  assert.equal(published.targetId, 'ch1');
  assert.equal(published.draftType, 'reviewWriting');
  assert.equal(published.previousDraftId, 'old-ch-review');
  assert.equal(published.payload.targetKind, 'chapter');
  assert.equal(published.payload.chapterId, 'ch1');
  assert.equal(published.payload.sceneId, null);
  assert.equal(published.generationMetadata.sceneId, null);
  assert.equal(f.tables.generatedDraft.find((row) => row.id === 'old-ch-review')!.status, 'superseded');
  assert.equal(f.tables.generatedDraft.find((row) => row.id === 'scene-review-untouched')!.status, 'pending');

  const traceResult = await f.trace.getTrace('p1', published.sourceTaskId, true);
  assert.equal(traceResult.task.sceneId, null);
  assert.deepEqual(traceResult.warnings, []);
  assert.deepEqual(await f.trace.auditReferences('p1'), []);
});

test('CRIT-2.1 preview builds review_writing context without invoking LLM or creating tasks', async (t) => {
  const f = createFixture({ targetKind: 'scene' });
  t.after(() => f.bus.onModuleDestroy());

  const context = await f.service.preview('p1', {
    chapterId: 'ch1',
    sceneId: 'sc1',
    excludedMemoryIds: ['mem-2', 'mem-1'],
    instruction: '检查人物语气',
  });
  assert.ok(context);
  assert.equal(context.purpose, 'review_writing');
  assert.equal(context.targetId, 'sc1');
  assert.equal(f.providerCalls.length, 0);
  assert.equal(f.tables.generationTask.length, 0);
  assert.equal(f.tables.generatedDraft.length, 0);
});

test('CRIT-2.1 rolls back cleanly on parse error and concurrent source modification', async (t) => {
  const f = createFixture({ targetKind: 'scene' });
  t.after(() => f.bus.onModuleDestroy());

  const existing = await f.seedDraft('old-pending');
  f.setRawText('not valid json');
  await assert.rejects(
    f.service.review('p1', { chapterId: 'ch1', sceneId: 'sc1' }),
    (error: any) => error.getStatus?.() === 400,
  );
  assert.equal(f.tables.generatedDraft.find((row) => row.id === existing.id)!.status, 'pending');
  assert.equal(f.tables.generatedDraft.length, 1);

  f.setRawText(SCENE_LLM_RAW);
  f.setHook(async () => {
    await f.prisma.generatedDraft.update({
      where: { id: existing.id },
      data: { textPreview: 'concurrently-edited' },
    });
  });
  await assert.rejects(
    f.service.review('p1', { chapterId: 'ch1', sceneId: 'sc1' }),
    (error: any) => error instanceof ConflictException || error.getStatus?.() === 409,
  );
  assert.equal(f.tables.generatedDraft.find((row) => row.id === existing.id)!.status, 'pending');
  assert.equal(f.tables.generatedDraft.length, 1);
});

test('CRIT-2.1 rejects invalid DTO inputs, empty manuscripts, and mismatched context scopes', async (t) => {
  const f = createFixture({ targetKind: 'scene' });
  t.after(() => f.bus.onModuleDestroy());

  const invalidInputs: Array<Record<string, unknown>> = [
    {},
    { chapterId: '   ' },
    { chapterId: 'ch1', sceneId: '   ' },
    { chapterId: 'ch1', requestKey: '   ' },
    { chapterId: 'ch1', requestKey: 'k'.repeat(201) },
    { chapterId: 'ch1', selectedDraftIds: [''] },
    { chapterId: 'ch1', excludedMemoryIds: [''] },
    { chapterId: 'ch1', targetWordCount: 0 },
    { chapterId: 'ch1', targetWordCount: -10 },
    { chapterId: 'ch1', targetWordCount: 120.5 },
    { chapterId: 'ch1', temperature: 2.5 },
    { chapterId: 'ch1', unexpectedField: true },
  ];
  for (const input of invalidInputs) {
    await assert.rejects(
      f.service.preview('p1', input as unknown as GenerateWritingReviewDto),
      BadRequestException,
      `expected BadRequestException for ${JSON.stringify(input)}`,
    );
  }

  const emptyFixture = createFixture({ targetKind: 'scene', content: '   \n\t  ' });
  t.after(() => emptyFixture.bus.onModuleDestroy());
  await assert.rejects(
    emptyFixture.service.preview('p1', { chapterId: 'ch1', sceneId: 'sc1' }),
    /non-empty active manuscript content/,
  );

  const mismatchFixture = createFixture({ targetKind: 'scene', scopeMismatch: true });
  t.after(() => mismatchFixture.bus.onModuleDestroy());
  await assert.rejects(
    mismatchFixture.service.preview('p1', { chapterId: 'ch1', sceneId: 'sc1' }),
    /writing review context scope does not match target/,
  );
});
