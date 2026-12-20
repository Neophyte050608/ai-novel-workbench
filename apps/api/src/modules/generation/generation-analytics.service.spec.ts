import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { GenerationTraceController } from './generation.controller';
import {
  GenerationAnalyticsService,
  extractTokenUsage,
  parseAnalyticsDays,
} from './generation-analytics.service';

type TaskRow = {
  id: string;
  projectId: string;
  type: string;
  status: 'pending' | 'running' | 'succeeded' | 'failed' | 'canceled';
  providerId: string | null;
  model: string | null;
  chapterId: string | null;
  tokenUsage: unknown;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  attempts: Array<{
    id: string;
    attemptNo: number;
    status: 'running' | 'succeeded' | 'failed';
    tokenUsage: unknown;
    startedAt: Date | null;
    endedAt: Date | null;
  }>;
};

type ProviderRow = {
  id: string;
  name: string;
  type: string;
  deletedAt: Date | null;
};

type ChapterRow = {
  id: string;
  projectId: string;
  title: string;
  orderIndex: number;
  deletedAt: Date | null;
};

function createAnalyticsFixture(seed?: {
  projects?: Array<{ id: string; deletedAt: Date | null }>;
  tasks?: TaskRow[];
  providers?: ProviderRow[];
  chapters?: ChapterRow[];
}) {
  const projects = seed?.projects ?? [{ id: 'proj-1', deletedAt: null }];
  const tasks = seed?.tasks ?? [];
  const providers = seed?.providers ?? [];
  const chapters = seed?.chapters ?? [];

  const calls = {
    taskWhere: [] as Array<Record<string, unknown>>,
    providerWhere: [] as Array<Record<string, unknown>>,
    chapterWhere: [] as Array<Record<string, unknown>>,
  };

  const prisma = {
    project: {
      async findFirst(args: { where: { id: string; deletedAt: null } }) {
        const found = projects.find(
          (project) => project.id === args.where.id && project.deletedAt === null,
        );
        return found ? { id: found.id } : null;
      },
    },
    generationTask: {
      async findMany(args: { where: { projectId: string; createdAt?: { gte?: Date } } }) {
        calls.taskWhere.push(args.where);
        return tasks.filter((task) => {
          if (task.projectId !== args.where.projectId) return false;
          if (args.where.createdAt?.gte && task.createdAt < args.where.createdAt.gte) return false;
          return true;
        });
      },
    },
    lLMProvider: {
      async findMany(args: { where: { id: { in: string[] }; deletedAt?: null } }) {
        calls.providerWhere.push(args.where);
        return providers
          .filter((provider) => {
            if (!args.where.id.in.includes(provider.id)) return false;
            if ('deletedAt' in args.where && args.where.deletedAt === null && provider.deletedAt !== null) {
              return false;
            }
            return true;
          })
          .map(({ id, name, type }) => ({ id, name, type }));
      },
    },
    chapter: {
      async findMany(args: { where: { id: { in: string[] }; projectId: string } }) {
        calls.chapterWhere.push(args.where);
        return chapters
          .filter(
            (chapter) =>
              chapter.projectId === args.where.projectId && args.where.id.in.includes(chapter.id),
          )
          .map(({ id, title, orderIndex }) => ({ id, title, orderIndex }));
      },
    },
  } as unknown as PrismaService;

  const service = new GenerationAnalyticsService(prisma);
  return { service, calls };
}

test('extractTokenUsage handles camelCase, snake_case, fallback total, and malformed input', () => {
  assert.deepEqual(extractTokenUsage(null), { promptTokens: 0, completionTokens: 0, totalTokens: 0 });
  assert.deepEqual(extractTokenUsage('invalid'), { promptTokens: 0, completionTokens: 0, totalTokens: 0 });
  assert.deepEqual(extractTokenUsage([]), { promptTokens: 0, completionTokens: 0, totalTokens: 0 });
  assert.deepEqual(
    extractTokenUsage({ promptTokens: 120, completionTokens: 80, totalTokens: 200 }),
    { promptTokens: 120, completionTokens: 80, totalTokens: 200 },
  );
  assert.deepEqual(
    extractTokenUsage({ prompt_tokens: 45, completion_tokens: 55 }),
    { promptTokens: 45, completionTokens: 55, totalTokens: 100 },
  );
  assert.deepEqual(
    extractTokenUsage({ promptTokens: 40, completionTokens: 60, totalTokens: 0 }),
    { promptTokens: 40, completionTokens: 60, totalTokens: 100 },
  );
  assert.deepEqual(
    extractTokenUsage({ totalTokens: 75 }),
    { promptTokens: 0, completionTokens: 0, totalTokens: 75 },
  );
  assert.deepEqual(
    extractTokenUsage({ promptTokens: -10, completionTokens: Number.NaN, totalTokens: Number.POSITIVE_INFINITY }),
    { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  );
});

test('empty project returns zeroed summary and null rates/duration without provider/chapter lookups', async () => {
  const now = new Date('2026-12-20T12:00:00.000Z');
  const { service, calls } = createAnalyticsFixture();

  const result = await service.getProjectAnalytics('proj-1', { now });

  assert.equal(result.projectId, 'proj-1');
  assert.deepEqual(result.range, {
    days: 30,
    from: '2026-11-20T12:00:00.000Z',
    to: '2026-12-20T12:00:00.000Z',
  });
  assert.deepEqual(result.summary, {
    totalTasks: 0,
    completedTasks: 0,
    failedTasks: 0,
    cancelledTasks: 0,
    runningTasks: 0,
    pendingTasks: 0,
    totalAttempts: 0,
    retryAttempts: 0,
    successRate: null,
    avgDurationMs: null,
    tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  });
  assert.deepEqual(result.byTaskType, []);
  assert.deepEqual(result.byModel, []);
  assert.deepEqual(result.byDay, []);
  assert.deepEqual(result.topChapters, []);
  assert.equal(calls.providerWhere.length, 0);
  assert.equal(calls.chapterWhere.length, 0);
});

test('prevents double-counting on retried attempts and falls back to task.tokenUsage when attempts are empty', async () => {
  const now = new Date('2026-12-20T12:00:00.000Z');
  const { service } = createAnalyticsFixture({
    providers: [
      { id: 'prov-1', name: 'Local Magpie', type: 'magpie', deletedAt: null },
    ],
    chapters: [
      { id: 'ch-1', projectId: 'proj-1', title: '第一章 雨夜', orderIndex: 0, deletedAt: null },
    ],
    tasks: [
      {
        // 2 attempts: failed attempt (100 tokens) + succeeded attempt (250 tokens)
        // task.tokenUsage ALSO mirrors 250 tokens -> must NOT be added again!
        id: 'task-retry',
        projectId: 'proj-1',
        type: 'generateScene',
        status: 'succeeded',
        providerId: 'prov-1',
        model: 'gpt-4o-mini',
        chapterId: 'ch-1',
        tokenUsage: { promptTokens: 150, completionTokens: 100, totalTokens: 250 },
        createdAt: new Date('2026-12-19T10:00:00.000Z'),
        startedAt: new Date('2026-12-19T10:00:00.000Z'),
        finishedAt: new Date('2026-12-19T10:00:03.000Z'), // 3000ms
        attempts: [
          {
            id: 'att-1',
            attemptNo: 1,
            status: 'failed',
            tokenUsage: { prompt_tokens: 80, completion_tokens: 20 }, // total auto-computed = 100
            startedAt: new Date('2026-12-19T10:00:00.000Z'),
            endedAt: new Date('2026-12-19T10:00:01.000Z'),
          },
          {
            id: 'att-2',
            attemptNo: 2,
            status: 'succeeded',
            tokenUsage: { promptTokens: 150, completionTokens: 100, totalTokens: 250 },
            startedAt: new Date('2026-12-19T10:00:01.000Z'),
            endedAt: new Date('2026-12-19T10:00:03.000Z'),
          },
        ],
      },
      {
        // Legacy task with 0 attempts -> falls back to task.tokenUsage
        id: 'task-legacy',
        projectId: 'proj-1',
        type: 'summarizeChapter',
        status: 'failed',
        providerId: 'prov-1',
        model: 'gpt-4o-mini',
        chapterId: 'ch-1',
        tokenUsage: { promptTokens: 60, completionTokens: 40, totalTokens: 100 },
        createdAt: new Date('2026-12-18T08:00:00.000Z'),
        startedAt: new Date('2026-12-18T08:00:00.000Z'),
        finishedAt: new Date('2026-12-18T08:00:01.000Z'), // 1000ms
        attempts: [],
      },
      {
        // Canceled task with invalid inverted timestamps (excluded from avgDurationMs and successRate denominator)
        id: 'task-canceled',
        projectId: 'proj-1',
        type: 'generateScene',
        status: 'canceled',
        providerId: 'prov-1',
        model: 'gpt-4o-mini',
        chapterId: null,
        tokenUsage: { totalTokens: 999 }, // ignored because attempts.length === 1
        createdAt: new Date('2026-12-20T01:00:00.000Z'),
        startedAt: new Date('2026-12-20T01:00:05.000Z'),
        finishedAt: new Date('2026-12-20T01:00:02.000Z'),
        attempts: [
          {
            id: 'att-3',
            attemptNo: 1,
            status: 'failed',
            tokenUsage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
            startedAt: new Date('2026-12-20T01:00:00.000Z'),
            endedAt: new Date('2026-12-20T01:00:01.000Z'),
          },
        ],
      },
    ],
  });

  const result = await service.getProjectAnalytics('proj-1', { days: 30, now });

  assert.deepEqual(result.summary, {
    totalTasks: 3,
    completedTasks: 1,
    failedTasks: 1,
    cancelledTasks: 1,
    runningTasks: 0,
    pendingTasks: 0,
    totalAttempts: 3, // 2 + 0 + 1
    retryAttempts: 1, // (2-1) + 0 + (1-1)
    successRate: 0.5, // 1 / (1 + 1)
    avgDurationMs: 2000, // (3000 + 1000) / 2
    tokenUsage: {
      promptTokens: 300, // (80 + 150) + 60 + 10
      completionTokens: 165, // (20 + 100) + 40 + 5
      totalTokens: 465, // 350 + 100 + 15
    },
  });
});

test('aggregates byTaskType, byModel (preserving deleted provider), byDay ascending, and topChapters capped at 10', async () => {
  const now = new Date('2026-12-20T12:00:00.000Z');
  const chapters: ChapterRow[] = Array.from({ length: 12 }, (_, idx) => ({
    id: `ch-${idx + 1}`,
    projectId: 'proj-1',
    title: idx === 11 ? '   ' : `第${idx + 1}章`,
    orderIndex: idx,
    deletedAt: null,
  }));

  const chapterTasks: TaskRow[] = Array.from({ length: 12 }, (_, idx) => ({
    id: `task-ch-${idx + 1}`,
    projectId: 'proj-1',
    type: idx % 2 === 0 ? 'generateScene' : 'reviewWriting',
    status: idx % 3 === 0 ? 'failed' : 'succeeded',
    providerId: idx < 6 ? 'prov-deleted' : null,
    model: idx < 6 ? 'claude-sonnet' : idx < 9 ? '' : 'gpt-4o',
    chapterId: `ch-${idx + 1}`,
    tokenUsage: null,
    createdAt: new Date(Date.UTC(2026, 11, 10 + (idx % 3), 6, 0, 0)), // Dec 10, 11, 12
    startedAt: new Date(Date.UTC(2026, 11, 10 + (idx % 3), 6, 0, 0)),
    finishedAt: new Date(Date.UTC(2026, 11, 10 + (idx % 3), 6, 0, 2)), // 2000ms
    attempts: [
      {
        id: `att-ch-${idx + 1}`,
        attemptNo: 1,
        status: idx % 3 === 0 ? 'failed' : 'succeeded',
        // ch-12 gets highest tokens (1200), ch-1 gets lowest (100)
        tokenUsage: {
          promptTokens: (idx + 1) * 60,
          completionTokens: (idx + 1) * 40,
          totalTokens: (idx + 1) * 100,
        },
        startedAt: null,
        endedAt: null,
      },
    ],
  }));

  // Add one task referencing a missing chapter id (not in chapter table) to verify fallback title/orderIndex
  chapterTasks.push({
    id: 'task-orphan-ch',
    projectId: 'proj-1',
    type: 'generateChapter',
    status: 'running',
    providerId: 'prov-active',
    model: 'gemini-pro',
    chapterId: 'ch-missing',
    tokenUsage: { promptTokens: 500, completionTokens: 500, totalTokens: 1000 },
    createdAt: new Date('2026-12-09T23:00:00.000Z'),
    startedAt: null,
    finishedAt: null,
    attempts: [],
  });

  const { service, calls } = createAnalyticsFixture({
    providers: [
      { id: 'prov-deleted', name: 'Legacy Gateway', type: 'magpie', deletedAt: new Date('2026-12-15T00:00:00.000Z') },
      { id: 'prov-active', name: 'Active Direct', type: 'mock', deletedAt: null },
    ],
    chapters,
    tasks: chapterTasks,
  });

  const result = await service.getProjectAnalytics('proj-1', { days: 30, now });

  // Verify deletedAt filter was NOT applied when loading providers
  assert.equal(calls.providerWhere.length, 1);
  assert.equal('deletedAt' in calls.providerWhere[0], false);

  // byTaskType sorted by totalTokens desc
  assert.deepEqual(
    result.byTaskType.map((item) => item.type),
    ['reviewWriting', 'generateScene', 'generateChapter'],
  );
  // reviewWriting: indices 1,3,5,7,9,11 -> (2+4+6+8+10+12)*100 = 4200
  assert.equal(result.byTaskType[0].tokenUsage.totalTokens, 4200);
  // generateScene: indices 0,2,4,6,8,10 -> (1+3+5+7+9+11)*100 = 3600
  assert.equal(result.byTaskType[1].tokenUsage.totalTokens, 3600);
  // generateChapter: 1000, running with no finishedAt -> avgDurationMs null
  assert.equal(result.byTaskType[2].tokenUsage.totalTokens, 1000);
  assert.equal(result.byTaskType[2].avgDurationMs, null);

  // byModel preserves deleted provider name/type and normalizes empty model to 'unknown'
  const deletedProviderRow = result.byModel.find((item) => item.providerId === 'prov-deleted');
  assert.ok(deletedProviderRow);
  assert.equal(deletedProviderRow.providerName, 'Legacy Gateway');
  assert.equal(deletedProviderRow.providerType, 'magpie');
  assert.equal(deletedProviderRow.model, 'claude-sonnet');
  assert.equal(deletedProviderRow.tokenUsage.totalTokens, 2100); // (1+2+3+4+5+6)*100

  const unknownModelRow = result.byModel.find((item) => item.providerId === null && item.model === 'unknown');
  assert.ok(unknownModelRow);
  assert.equal(unknownModelRow.providerName, null);
  assert.equal(unknownModelRow.providerType, null);
  assert.equal(unknownModelRow.taskCount, 3);
  assert.equal(unknownModelRow.tokenUsage.totalTokens, 2400); // (7+8+9)*100

  const gpt4oRow = result.byModel.find((item) => item.providerId === null && item.model === 'gpt-4o');
  assert.ok(gpt4oRow);
  assert.equal(gpt4oRow.tokenUsage.totalTokens, 3300); // (10+11+12)*100
  assert.equal(result.byModel[0].model, 'gpt-4o'); // highest tokens first

  // byDay sorted ascending by UTC YYYY-MM-DD
  assert.deepEqual(
    result.byDay.map((item) => item.date),
    ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'],
  );

  // topChapters truncated to 10, sorted by totalTokens desc, blank/missing titles fall back to '未命名章节'
  assert.equal(result.topChapters.length, 10);
  assert.equal(result.topChapters[0].chapterId, 'ch-12');
  assert.equal(result.topChapters[0].chapterTitle, '未命名章节');
  assert.equal(result.topChapters[0].orderIndex, 11);
  assert.equal(result.topChapters[0].tokenUsage.totalTokens, 1200);

  const orphanChapter = result.topChapters.find((item) => item.chapterId === 'ch-missing');
  assert.ok(orphanChapter);
  assert.equal(orphanChapter.chapterTitle, '未命名章节');
  assert.equal(orphanChapter.orderIndex, 0);
  assert.equal(orphanChapter.tokenUsage.totalTokens, 1000);

  // Lowest chapters (ch-1: 100, ch-2: 200, ch-3: 300) were truncated out of top 10
  assert.equal(result.topChapters.some((item) => item.chapterId === 'ch-1'), false);
  assert.equal(result.topChapters.some((item) => item.chapterId === 'ch-2'), false);
  assert.equal(result.topChapters.some((item) => item.chapterId === 'ch-3'), false);
});

test('days query validation, all-history range, and project 404 handling', async () => {
  const now = new Date('2026-12-20T12:00:00.000Z');
  const oldTask: TaskRow = {
    id: 'task-old',
    projectId: 'proj-1',
    type: 'generateVolumes',
    status: 'succeeded',
    providerId: null,
    model: 'gpt-4o',
    chapterId: null,
    tokenUsage: { totalTokens: 50 },
    createdAt: new Date('2025-01-01T00:00:00.000Z'),
    startedAt: null,
    finishedAt: null,
    attempts: [],
  };

  const { service, calls } = createAnalyticsFixture({
    projects: [
      { id: 'proj-1', deletedAt: null },
      { id: 'proj-deleted', deletedAt: new Date('2026-12-01T00:00:00.000Z') },
    ],
    tasks: [oldTask],
  });

  // parseAnalyticsDays valid cases
  assert.equal(parseAnalyticsDays(undefined), 30);
  assert.equal(parseAnalyticsDays('all'), null);
  assert.equal(parseAnalyticsDays(' 1 '), 1);
  assert.equal(parseAnalyticsDays('365'), 365);

  // parseAnalyticsDays invalid cases
  for (const bad of ['', ' ', '0', '366', '-7', '7.5', 'abc', '07', 'ALL']) {
    assert.throws(() => parseAnalyticsDays(bad), BadRequestException, `expected 400 for days="${bad}"`);
  }

  // Controller delegates days parsing properly
  const controller = new GenerationTraceController(
    {} as never,
    {} as never,
    service,
  );
  assert.throws(() => controller.getAnalytics('proj-1', '0'), BadRequestException);
  assert.throws(() => controller.getAnalytics('proj-1', '366'), BadRequestException);
  assert.throws(() => controller.getAnalytics('proj-1', 'invalid'), BadRequestException);

  // 30-day window excludes 2025 task
  const recent = await service.getProjectAnalytics('proj-1', { days: 30, now });
  assert.equal(recent.summary.totalTasks, 0);

  // 'all' (days: null) includes 2025 task and omits createdAt filter
  const allHistory = await controller.getAnalytics('proj-1', 'all');
  assert.equal(allHistory.range.days, null);
  assert.equal(allHistory.range.from, null);
  assert.equal(allHistory.summary.totalTasks, 1);
  assert.equal(allHistory.summary.tokenUsage.totalTokens, 50);
  assert.equal('createdAt' in calls.taskWhere[calls.taskWhere.length - 1], false);

  // Service-level invalid numeric days
  await assert.rejects(
    () => service.getProjectAnalytics('proj-1', { days: 0 }),
    BadRequestException,
  );
  await assert.rejects(
    () => service.getProjectAnalytics('proj-1', { days: 366 }),
    BadRequestException,
  );
  await assert.rejects(
    () => service.getProjectAnalytics('proj-1', { days: 12.5 }),
    BadRequestException,
  );

  // Missing or soft-deleted project throws NotFoundException
  await assert.rejects(
    () => service.getProjectAnalytics('proj-missing', { now }),
    NotFoundException,
  );
  await assert.rejects(
    () => service.getProjectAnalytics('proj-deleted', { now }),
    NotFoundException,
  );
});
