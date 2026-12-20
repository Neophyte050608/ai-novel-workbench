import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  GenerationAnalyticsByChapterItem,
  GenerationAnalyticsByDayItem,
  GenerationAnalyticsByModelItem,
  GenerationAnalyticsByTaskTypeItem,
  GenerationTaskType,
  GenerationTokenUsageTotals,
  ProjectGenerationAnalyticsResponse,
} from '@ai-novel/shared-types';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

const DEFAULT_ANALYTICS_DAYS = 30;
const MIN_ANALYTICS_DAYS = 1;
const MAX_ANALYTICS_DAYS = 365;
const MS_PER_DAY = 86_400_000;
const TOP_CHAPTERS_LIMIT = 10;
const UNNAMED_CHAPTER_TITLE = '未命名章节';

export interface ProjectGenerationAnalyticsOptions {
  days?: number | null;
  now?: Date;
}

function emptyTokenUsage(): GenerationTokenUsageTotals {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
}

function addTokenUsage(target: GenerationTokenUsageTotals, delta: GenerationTokenUsageTotals): void {
  target.promptTokens += delta.promptTokens;
  target.completionTokens += delta.completionTokens;
  target.totalTokens += delta.totalTokens;
}

function readTokenField(record: Record<string, unknown>, primary: string, fallback: string): number {
  for (const key of [primary, fallback]) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      return Math.floor(value);
    }
  }
  return 0;
}

export function extractTokenUsage(raw: unknown): GenerationTokenUsageTotals {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return emptyTokenUsage();
  }
  const record = raw as Record<string, unknown>;
  const promptTokens = readTokenField(record, 'promptTokens', 'prompt_tokens');
  const completionTokens = readTokenField(record, 'completionTokens', 'completion_tokens');
  const rawTotal = readTokenField(record, 'totalTokens', 'total_tokens');
  const totalTokens = rawTotal > 0 ? rawTotal : promptTokens + completionTokens;
  return { promptTokens, completionTokens, totalTokens };
}

export function parseAnalyticsDays(value?: string): number | null {
  if (value === undefined) return DEFAULT_ANALYTICS_DAYS;
  const normalized = value.trim();
  if (normalized === 'all') return null;
  if (!/^[1-9]\d*$/.test(normalized)) {
    throw new BadRequestException(`days must be "all" or an integer between ${MIN_ANALYTICS_DAYS} and ${MAX_ANALYTICS_DAYS}`);
  }
  const parsed = Number(normalized);
  if (!Number.isInteger(parsed) || parsed < MIN_ANALYTICS_DAYS || parsed > MAX_ANALYTICS_DAYS) {
    throw new BadRequestException(`days must be "all" or an integer between ${MIN_ANALYTICS_DAYS} and ${MAX_ANALYTICS_DAYS}`);
  }
  return parsed;
}

function validateDaysOption(days?: number | null): number | null {
  if (days === undefined) return DEFAULT_ANALYTICS_DAYS;
  if (days === null) return null;
  if (typeof days !== 'number' || !Number.isInteger(days) || days < MIN_ANALYTICS_DAYS || days > MAX_ANALYTICS_DAYS) {
    throw new BadRequestException(`days must be null or an integer between ${MIN_ANALYTICS_DAYS} and ${MAX_ANALYTICS_DAYS}`);
  }
  return days;
}

function computeTaskDurationMs(startedAt: Date | null, finishedAt: Date | null): number | null {
  if (!startedAt || !finishedAt) return null;
  const delta = finishedAt.getTime() - startedAt.getTime();
  return Number.isFinite(delta) && delta >= 0 ? delta : null;
}

function computeTaskTokenUsage(task: {
  tokenUsage: unknown;
  attempts: ReadonlyArray<{ tokenUsage: unknown }>;
}): GenerationTokenUsageTotals {
  if (task.attempts.length > 0) {
    const totals = emptyTokenUsage();
    for (const attempt of task.attempts) {
      addTokenUsage(totals, extractTokenUsage(attempt.tokenUsage));
    }
    return totals;
  }
  return extractTokenUsage(task.tokenUsage);
}

type TaskTypeAccumulator = {
  type: GenerationTaskType;
  taskCount: number;
  completedCount: number;
  failedCount: number;
  cancelledCount: number;
  attemptCount: number;
  durationSum: number;
  durationCount: number;
  tokenUsage: GenerationTokenUsageTotals;
};

@Injectable()
export class GenerationAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async getProjectAnalytics(
    projectId: string,
    options?: ProjectGenerationAnalyticsOptions,
  ): Promise<ProjectGenerationAnalyticsResponse> {
    const days = validateDaysOption(options?.days);

    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true },
    });
    if (!project) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }

    const now = options?.now ?? new Date();
    const fromDate = days === null ? null : new Date(now.getTime() - days * MS_PER_DAY);

    const tasks = await this.prisma.generationTask.findMany({
      where: {
        projectId,
        ...(fromDate ? { createdAt: { gte: fromDate } } : {}),
      },
      select: {
        id: true,
        type: true,
        status: true,
        providerId: true,
        model: true,
        chapterId: true,
        tokenUsage: true,
        createdAt: true,
        startedAt: true,
        finishedAt: true,
        attempts: {
          select: {
            id: true,
            attemptNo: true,
            status: true,
            tokenUsage: true,
            startedAt: true,
            endedAt: true,
          },
        },
      },
    });

    const providerIds = [...new Set(tasks.map((task) => task.providerId).filter((id): id is string => Boolean(id)))];
    const chapterIds = [...new Set(tasks.map((task) => task.chapterId).filter((id): id is string => Boolean(id)))];

    const [providers, chapters] = await Promise.all([
      providerIds.length > 0
        ? this.prisma.lLMProvider.findMany({
            where: { id: { in: providerIds } },
            select: { id: true, name: true, type: true },
          })
        : Promise.resolve([]),
      chapterIds.length > 0
        ? this.prisma.chapter.findMany({
            where: { id: { in: chapterIds }, projectId },
            select: { id: true, title: true, orderIndex: true },
          })
        : Promise.resolve([]),
    ]);

    const providerById = new Map(providers.map((provider) => [provider.id, provider]));
    const chapterById = new Map(chapters.map((chapter) => [chapter.id, chapter]));

    let completedTasks = 0;
    let failedTasks = 0;
    let cancelledTasks = 0;
    let runningTasks = 0;
    let pendingTasks = 0;
    let totalAttempts = 0;
    let retryAttempts = 0;
    let durationSum = 0;
    let durationCount = 0;
    const summaryTokens = emptyTokenUsage();

    const byTaskTypeMap = new Map<string, TaskTypeAccumulator>();
    const byModelMap = new Map<string, GenerationAnalyticsByModelItem>();
    const byDayMap = new Map<string, GenerationAnalyticsByDayItem>();
    const byChapterMap = new Map<string, GenerationAnalyticsByChapterItem>();

    for (const task of tasks) {
      const attemptCount = task.attempts.length;
      const taskTokens = computeTaskTokenUsage(task);
      const durationMs = computeTaskDurationMs(task.startedAt, task.finishedAt);

      totalAttempts += attemptCount;
      retryAttempts += Math.max(0, attemptCount - 1);
      addTokenUsage(summaryTokens, taskTokens);

      const isCompleted = task.status === 'succeeded';
      const isFailed = task.status === 'failed';
      const isCancelled = task.status === 'canceled';

      if (isCompleted) completedTasks += 1;
      else if (isFailed) failedTasks += 1;
      else if (isCancelled) cancelledTasks += 1;
      else if (task.status === 'running') runningTasks += 1;
      else if (task.status === 'pending') pendingTasks += 1;

      if (durationMs !== null) {
        durationSum += durationMs;
        durationCount += 1;
      }

      // 1. Aggregate by task type
      const typeKey = task.type;
      let typeBucket = byTaskTypeMap.get(typeKey);
      if (!typeBucket) {
        typeBucket = {
          type: task.type as GenerationTaskType,
          taskCount: 0,
          completedCount: 0,
          failedCount: 0,
          cancelledCount: 0,
          attemptCount: 0,
          durationSum: 0,
          durationCount: 0,
          tokenUsage: emptyTokenUsage(),
        };
        byTaskTypeMap.set(typeKey, typeBucket);
      }
      typeBucket.taskCount += 1;
      if (isCompleted) typeBucket.completedCount += 1;
      if (isFailed) typeBucket.failedCount += 1;
      if (isCancelled) typeBucket.cancelledCount += 1;
      typeBucket.attemptCount += attemptCount;
      if (durationMs !== null) {
        typeBucket.durationSum += durationMs;
        typeBucket.durationCount += 1;
      }
      addTokenUsage(typeBucket.tokenUsage, taskTokens);

      // 2. Aggregate by (providerId, model)
      const normalizedModel = task.model?.trim() || 'unknown';
      const modelKey = `${task.providerId ?? '__none__'}\0${normalizedModel}`;
      let modelBucket = byModelMap.get(modelKey);
      if (!modelBucket) {
        const provider = task.providerId ? providerById.get(task.providerId) : undefined;
        modelBucket = {
          providerId: task.providerId ?? null,
          providerName: provider?.name ?? null,
          providerType: provider?.type ?? null,
          model: normalizedModel,
          taskCount: 0,
          attemptCount: 0,
          tokenUsage: emptyTokenUsage(),
        };
        byModelMap.set(modelKey, modelBucket);
      }
      modelBucket.taskCount += 1;
      modelBucket.attemptCount += attemptCount;
      addTokenUsage(modelBucket.tokenUsage, taskTokens);

      // 3. Aggregate by UTC day (YYYY-MM-DD)
      const dayKey = task.createdAt.toISOString().slice(0, 10);
      let dayBucket = byDayMap.get(dayKey);
      if (!dayBucket) {
        dayBucket = {
          date: dayKey,
          taskCount: 0,
          completedCount: 0,
          failedCount: 0,
          tokenUsage: emptyTokenUsage(),
        };
        byDayMap.set(dayKey, dayBucket);
      }
      dayBucket.taskCount += 1;
      if (isCompleted) dayBucket.completedCount += 1;
      if (isFailed) dayBucket.failedCount += 1;
      addTokenUsage(dayBucket.tokenUsage, taskTokens);

      // 4. Aggregate by chapter
      if (task.chapterId) {
        let chapterBucket = byChapterMap.get(task.chapterId);
        if (!chapterBucket) {
          const chapter = chapterById.get(task.chapterId);
          chapterBucket = {
            chapterId: task.chapterId,
            chapterTitle: chapter?.title?.trim() || UNNAMED_CHAPTER_TITLE,
            orderIndex: chapter?.orderIndex ?? 0,
            taskCount: 0,
            tokenUsage: emptyTokenUsage(),
          };
          byChapterMap.set(task.chapterId, chapterBucket);
        }
        chapterBucket.taskCount += 1;
        addTokenUsage(chapterBucket.tokenUsage, taskTokens);
      }
    }

    const terminalTotal = completedTasks + failedTasks;
    const successRate = terminalTotal > 0 ? Number((completedTasks / terminalTotal).toFixed(4)) : null;
    const avgDurationMs = durationCount > 0 ? Math.round(durationSum / durationCount) : null;

    const byTaskType: GenerationAnalyticsByTaskTypeItem[] = [...byTaskTypeMap.values()]
      .map((item) => ({
        type: item.type,
        taskCount: item.taskCount,
        completedCount: item.completedCount,
        failedCount: item.failedCount,
        cancelledCount: item.cancelledCount,
        attemptCount: item.attemptCount,
        avgDurationMs: item.durationCount > 0 ? Math.round(item.durationSum / item.durationCount) : null,
        tokenUsage: item.tokenUsage,
      }))
      .sort(
        (a, b) =>
          b.tokenUsage.totalTokens - a.tokenUsage.totalTokens
          || b.taskCount - a.taskCount
          || a.type.localeCompare(b.type),
      );

    const byModel: GenerationAnalyticsByModelItem[] = [...byModelMap.values()].sort(
      (a, b) =>
        b.tokenUsage.totalTokens - a.tokenUsage.totalTokens
        || b.taskCount - a.taskCount
        || a.model.localeCompare(b.model)
        || (a.providerId ?? '').localeCompare(b.providerId ?? ''),
    );

    const byDay: GenerationAnalyticsByDayItem[] = [...byDayMap.values()].sort((a, b) =>
      a.date.localeCompare(b.date),
    );

    const topChapters: GenerationAnalyticsByChapterItem[] = [...byChapterMap.values()]
      .sort(
        (a, b) =>
          b.tokenUsage.totalTokens - a.tokenUsage.totalTokens
          || b.taskCount - a.taskCount
          || a.orderIndex - b.orderIndex
          || a.chapterId.localeCompare(b.chapterId),
      )
      .slice(0, TOP_CHAPTERS_LIMIT);

    return {
      projectId,
      range: {
        days,
        from: fromDate ? fromDate.toISOString() : null,
        to: now.toISOString(),
      },
      summary: {
        totalTasks: tasks.length,
        completedTasks,
        failedTasks,
        cancelledTasks,
        runningTasks,
        pendingTasks,
        totalAttempts,
        retryAttempts,
        successRate,
        avgDurationMs,
        tokenUsage: summaryTokens,
      },
      byTaskType,
      byModel,
      byDay,
      topChapters,
    };
  }
}
