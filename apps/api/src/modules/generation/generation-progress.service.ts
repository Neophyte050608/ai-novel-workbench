import { BadRequestException, Injectable, InternalServerErrorException, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { GENERATION_TASK_TYPES, type AiToolActivityEvent, type GeneratedDraft, type GenerationProgress as SharedGenerationProgress, type JsonValue } from '@ai-novel/shared-types';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { lockGenerationRequest, lockProject } from '../../infrastructure/prisma/row-lock';
import { stableJson } from './generation-input';
import { ProjectsService } from '../projects/projects.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { GenerationProgressBus } from './generation-progress-bus';
import type { GenerationTaskType as StreamingTaskType } from './generation.types';

export type CreateProgressTaskScope = {
  chapterId?: string;
  sceneId?: string;
  sourceDraftId?: string;
  sourceDraftUpdatedAt?: Date;
};

/** Stored JSON and internal Date drafts remain unknown until the caller narrows them. */
export type GenerationProgress<TDraft = unknown> = SharedGenerationProgress<TDraft>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isProgress(value: unknown): value is GenerationProgress {
  return isRecord(value) && typeof value.taskId === 'string'
    && typeof value.sequence === 'number' && Number.isFinite(value.sequence)
    && typeof value.status === 'string'
    && ['pending', 'running', 'saving', 'succeeded', 'failed', 'canceled'].includes(value.status)
    && typeof value.text === 'string' && typeof value.startedAt === 'string'
    && (value.error === undefined || typeof value.error === 'string')
    && (value.drafts === undefined || Array.isArray(value.drafts))
    && (value.input === undefined || isRecord(value.input));
}

function isJson(value: unknown): value is JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  return Array.isArray(value) ? value.every(isJson) : isRecord(value) && Object.values(value).every(isJson);
}

function rejectUndefinedArray(value: unknown, path = 'payload'): void {
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index++) {
      const entryPath = `${path}[${index}]`;
      if (value[index] === undefined) throw new Prisma.PrismaClientValidationError(
        `Invalid value for argument \`${entryPath}\`: Can not use \`undefined\` value within array. Use \`null\` or filter out \`undefined\` values`,
        { clientVersion: Prisma.prismaVersion.client },
      );
      rejectUndefinedArray(value[index], entryPath);
    }
  } else if (isRecord(value)) {
    for (const [key, entry] of Object.entries(value)) rejectUndefinedArray(entry, `${path}.${key}`);
  }
}

function progressJson(progress: GenerationProgress): Prisma.InputJsonObject {
  // Match the existing Prisma/Nest JSON boundary without mutating internal Date drafts.
  rejectUndefinedArray(progress);
  const value: unknown = JSON.parse(JSON.stringify(progress));
  if (!isRecord(value) || !isJson(value)) throw new InternalServerErrorException('Invalid generation progress JSON');
  return value;
}

@Injectable()
export class GenerationProgressService implements OnModuleInit {
  private readonly controllers = new Map<string, AbortController>();
  private readonly finalizing = new Map<string, number>();
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService = new ProjectsService(prisma),
    private readonly drafts: AiDraftsService = new AiDraftsService(prisma),
    private readonly bus: GenerationProgressBus<GenerationProgress> = new GenerationProgressBus(),
  ) {}

  async onModuleInit() {
    const interrupted = await this.prisma.generationTask.findMany({
      where: { status: { in: ['pending', 'running'] }, events: { some: { type: 'streaming_progress' } } },
    });
    for (const task of interrupted) {
      const next = await this.prisma.$transaction(async (tx) => {
        await this.lock(tx, task.id);
        const state = await this.read(task.id, tx);
        if (['succeeded', 'failed', 'canceled'].includes(state.status)) return;
        const error = '生成服务已重启，本次生成中断。可以重新生成。';
        await tx.generationTask.update({ where: { id: task.id }, data: { status: 'failed', finishedAt: new Date(), error: { code: 'server_restarted', message: error } } });
        await tx.generationTaskAttempt.updateMany({ where: { taskId: task.id, status: 'running' }, data: { status: 'failed', endedAt: new Date(), rawOutputText: state.text, error: { code: 'server_restarted', message: error } } });
        return this.write(tx, { ...state, status: 'failed', error });
      });
      if (next) await this.publish(next, task.projectId);
    }
  }

  async findReplay(projectId: string, type: StreamingTaskType, requestKey: string, requestFingerprint: string) {
    this.validateRequestKey(requestKey);
    if (!await this.projects.getActiveProject(projectId)) throw new NotFoundException('Project unavailable');
    const task = await this.prisma.generationTask.findFirst({ where: { projectId, requestKey } });
    if (!task) return undefined;
    if (task.type !== type) throw new BadRequestException('requestKey already used with different generation input');
    const stored = task.input as Prisma.JsonObject | null;
    if (typeof stored?.requestFingerprint !== 'string') return undefined;
    if (stored.requestFingerprint !== requestFingerprint) throw new BadRequestException('requestKey already used with different generation input');
    return { taskId: task.id, created: false };
  }

  async create(
    projectId: string | null,
    type: StreamingTaskType,
    input: Prisma.InputJsonObject,
    requestKey?: string,
    requestFingerprint?: string,
    scope?: CreateProgressTaskScope,
  ) {
    if (requestKey !== undefined) this.validateRequestKey(requestKey);
    const result = await this.prisma.$transaction(async (tx) => {
      if (projectId) {
        await lockProject(tx, projectId);
        if (!await this.projects.getActiveProject(projectId, tx)) throw new NotFoundException('Project unavailable');
      }
      if (requestKey) {
        await lockGenerationRequest(tx, projectId, requestKey);
        const existing = await tx.generationTask.findFirst({ where: { projectId, requestKey } });
        if (existing) {
          const stored = existing.input as Prisma.JsonObject | null;
          const matches = typeof stored?.requestFingerprint === 'string'
            ? stored.requestFingerprint === requestFingerprint
            : stableJson(stored) === stableJson(input);
          if (existing.type !== type || !matches) throw new BadRequestException('requestKey already used with different generation input');
          return { taskId: existing.id, created: false };
        }
      }
      const task = await tx.generationTask.create({
        data: {
          projectId,
          type,
          chapterId: scope?.chapterId,
          sceneId: scope?.sceneId,
          sourceDraftId: scope?.sourceDraftId,
          sourceDraftUpdatedAt: scope?.sourceDraftUpdatedAt,
          requestKey,
          input: requestFingerprint ? { ...input, requestFingerprint } : input,
        },
      });
      const progress = await this.write(tx, { taskId: task.id, sequence: 0, status: 'pending', text: '', startedAt: task.createdAt.toISOString(), input });
      return { taskId: task.id, created: true, progress };
    });
    if ('progress' in result && result.progress) await this.publish(result.progress, projectId);
    return { taskId: result.taskId, created: result.created };
  }

  private validateRequestKey(requestKey: string) {
    if (typeof requestKey !== 'string' || !requestKey.trim() || requestKey.length > 200) throw new BadRequestException('requestKey must be a non-empty string of at most 200 characters');
  }

  register(taskId: string) {
    const controller = new AbortController();
    this.controllers.set(taskId, controller);
    return controller;
  }

  release(taskId: string) { this.controllers.delete(taskId); }

  async lock(tx: Prisma.TransactionClient, taskId: string) {
    await tx.$queryRaw`SELECT id FROM "GenerationTask" WHERE id = ${taskId} FOR UPDATE`;
  }

  async read(taskId: string, client: Prisma.TransactionClient = this.prisma): Promise<GenerationProgress> {
    const event = await client.generationEvent.findUnique({ where: { id: `stream:${taskId}` } });
    if (!event) throw new NotFoundException('Streaming generation not found');
    const state: unknown = event.payload;
    if (!isProgress(state)) throw new InternalServerErrorException('Invalid stored generation progress');
    const memory = this.bus.get(taskId);
    return memory && memory.sequence > state.sequence && !['succeeded', 'failed', 'canceled'].includes(state.status)
      ? { ...state, text: memory.text, sequence: memory.sequence }
      : state;
  }

  async write<TDraft>(tx: Prisma.TransactionClient, progress: GenerationProgress<TDraft>) {
    const memory = this.bus.get(progress.taskId);
    const text = memory && memory.sequence > progress.sequence && ['canceled', 'failed'].includes(progress.status)
      ? memory.text : progress.text;
    const next = { ...progress, text, sequence: Math.max(progress.sequence, memory?.sequence ?? 0) + 1 };
    const payload = progressJson(next);
    await tx.generationEvent.upsert({
      where: { id: `stream:${progress.taskId}` },
      create: { id: `stream:${progress.taskId}`, taskId: progress.taskId, type: 'streaming_progress', payload },
      update: { payload },
    });
    return next;
  }

  async update(taskId: string, patch: Partial<GenerationProgress>) {
    return this.finalize(taskId, async () => {
      const next = await this.prisma.$transaction(async (tx) => {
        await this.lock(tx, taskId);
        const current = await this.read(taskId, tx);
        if (['succeeded', 'failed', 'canceled'].includes(current.status)) return current;
        return this.write(tx, { ...current, ...patch });
      });
      await this.publish(next);
      return next;
    });
  }

  async finalize<T>(taskId: string, work: () => Promise<T>): Promise<T> {
    this.finalizing.set(taskId, (this.finalizing.get(taskId) ?? 0) + 1);
    try {
      return await work();
    } finally {
      const remaining = this.finalizing.get(taskId)! - 1;
      if (remaining) this.finalizing.set(taskId, remaining);
      else this.finalizing.delete(taskId);
    }
  }

  emitDelta(taskId: string, text: string): void {
    const current = this.bus.get(taskId);
    if (!current || this.finalizing.has(taskId) || ['saving', 'succeeded', 'failed', 'canceled'].includes(current.status)) return;
    this.bus.publish({ ...current, status: 'running', sequence: current.sequence + 1, text });
  }

  emitToolActivity(taskId: string, toolActivity: AiToolActivityEvent, toolCallCount: number): void {
    const current = this.bus.get(taskId);
    if (!current || this.finalizing.has(taskId) || ['saving', 'succeeded', 'failed', 'canceled'].includes(current.status)) return;
    this.bus.publish({
      ...current,
      status: 'running',
      sequence: current.sequence + 1,
      toolActivity,
      toolCallCount,
    });
  }

  // Call only after the transaction that wrote this state has committed.
  async publish(state: GenerationProgress, projectId?: string | null) {
    if (state.status === 'succeeded' && state.drafts === undefined) {
      const scope = projectId === undefined
        ? (await this.prisma.generationTask.findUniqueOrThrow({ where: { id: state.taskId }, select: { projectId: true } })).projectId
        : projectId;
      state = { ...state, drafts: await this.drafts.listTaskDrafts(scope, state.taskId, { activeOnly: true }) };
    }
    const current = this.bus.get(state.taskId);
    if (current && current.sequence >= state.sequence && !['succeeded', 'failed', 'canceled'].includes(current.status)
      && (current.status !== state.status || ['succeeded', 'failed', 'canceled'].includes(state.status))) {
      state = { ...state, sequence: current.sequence + 1 };
    }
    this.bus.publish(state);
  }

  async stream(projectId: string | null, taskId: string) {
    const initial = await this.get(projectId, taskId);
    return this.bus.subscribe(taskId, initial);
  }

  async get(projectId: string | null, taskId: string) {
    await this.requireTask(projectId, taskId);
    const cached = this.bus.get(taskId);
    const state = !cached || cached.status === 'saving' ? await this.read(taskId) : cached;
    if (state.status !== 'succeeded') return state;
    const drafts = await this.drafts.listTaskDrafts(projectId, taskId, { activeOnly: true });
    const result: GenerationProgress<GeneratedDraft<Date>> = { ...state, drafts };
    if (cached?.status === 'saving') this.bus.publish(result);
    return result;
  }

  async cancel(projectId: string | null, taskId: string) {
    await this.requireTask(projectId, taskId);
    return this.finalize(taskId, async () => {
      const next = await this.prisma.$transaction(async (tx) => {
        await this.lock(tx, taskId);
        const state = await this.read(taskId, tx);
        if (['succeeded', 'failed', 'canceled'].includes(state.status)) return;
        await tx.generationTask.update({ where: { id: taskId }, data: { status: 'canceled', finishedAt: new Date() } });
        const next = await this.write(tx, { ...state, status: 'canceled' });
        await tx.generationTaskAttempt.updateMany({ where: { taskId, status: 'running' }, data: { status: 'canceled', endedAt: new Date(), rawOutputText: next.text } });
        return next;
      });
      if (next) await this.publish(next, projectId);
      this.controllers.get(taskId)?.abort();
      return this.get(projectId, taskId);
    });
  }

  private async requireTask(projectId: string | null, taskId: string) {
    if (projectId && !await this.projects.getActiveProject(projectId)) throw new NotFoundException('Project unavailable');
    const task = await this.prisma.generationTask.findFirst({
      where: {
        id: taskId,
        projectId,
        type: projectId
          ? {
              in: [...GENERATION_TASK_TYPES],
            }
          : 'generateProjectProfile',
      },
    });
    if (!task) throw new NotFoundException('Generation task unavailable');
  }
}
