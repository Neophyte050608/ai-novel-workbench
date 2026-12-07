import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { lockGenerationRequest, lockProject } from '../../infrastructure/prisma/row-lock';
import { stableJson } from './generation-input';
import { ProjectsService } from '../projects/projects.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';

type StreamingTaskType =
  | 'generateProjectProfile'
  | 'generateStoryEntities'
  | 'generateVolumes'
  | 'generateChapterPlans'
  | 'generateChapterPlan'
  | 'generateChapterScenes'
  | 'generateScenePlan'
  | 'generateScene'
  | 'summarizeScene'
  | 'generateChapter'
  | 'polishChapter'
  | 'rewriteChapter'
  | 'summarizeChapter';

export type CreateProgressTaskScope = {
  chapterId?: string;
  sceneId?: string;
  sourceDraftId?: string;
  sourceDraftUpdatedAt?: Date;
};

export type GenerationProgress = {
  taskId: string;
  sequence: number;
  status: 'pending' | 'running' | 'saving' | 'succeeded' | 'failed' | 'canceled';
  text: string;
  startedAt: string;
  error?: string;
  drafts?: unknown[];
  input?: Record<string, unknown>;
};

@Injectable()
export class GenerationProgressService implements OnModuleInit {
  private readonly controllers = new Map<string, AbortController>();
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService = new ProjectsService(prisma),
    private readonly drafts: AiDraftsService = new AiDraftsService(prisma),
  ) {}

  async onModuleInit() {
    const interrupted = await this.prisma.generationTask.findMany({
      where: { status: { in: ['pending', 'running'] }, events: { some: { type: 'streaming_progress' } } },
    });
    for (const task of interrupted) {
      await this.prisma.$transaction(async (tx) => {
        await this.lock(tx, task.id);
        const state = await this.read(task.id, tx);
        if (['succeeded', 'failed', 'canceled'].includes(state.status)) return;
        const error = '生成服务已重启，本次生成中断。可以重新生成。';
        await tx.generationTask.update({ where: { id: task.id }, data: { status: 'failed', finishedAt: new Date(), error: { code: 'server_restarted', message: error } } });
        await tx.generationTaskAttempt.updateMany({ where: { taskId: task.id, status: 'running' }, data: { status: 'failed', endedAt: new Date(), rawOutputText: state.text, error: { code: 'server_restarted', message: error } } });
        await this.write(tx, { ...state, status: 'failed', error });
      });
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
    return this.prisma.$transaction(async (tx) => {
      if (projectId) {
        await lockProject(tx, projectId);
        if (!await this.projects.getActiveProject(projectId, tx)) throw new NotFoundException('Project unavailable');
      }
      if (requestKey) {
        await lockGenerationRequest(tx, projectId ?? 'global', requestKey);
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
      await this.write(tx, { taskId: task.id, sequence: 0, status: 'pending', text: '', startedAt: task.createdAt.toISOString(), input });
      return { taskId: task.id, created: true };
    });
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
    return event.payload as unknown as GenerationProgress;
  }

  async write(tx: Prisma.TransactionClient, progress: GenerationProgress) {
    const next = { ...progress, sequence: progress.sequence + 1 };
    await tx.generationEvent.upsert({
      where: { id: `stream:${progress.taskId}` },
      create: { id: `stream:${progress.taskId}`, taskId: progress.taskId, type: 'streaming_progress', payload: next as unknown as Prisma.InputJsonObject },
      update: { payload: next as unknown as Prisma.InputJsonObject },
    });
    return next;
  }

  async update(taskId: string, patch: Partial<GenerationProgress>) {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, taskId);
      const current = await this.read(taskId, tx);
      if (['succeeded', 'failed', 'canceled'].includes(current.status)) return current;
      return this.write(tx, { ...current, ...patch });
    });
  }

  async get(projectId: string | null, taskId: string) {
    await this.requireTask(projectId, taskId);
    const state = await this.read(taskId);
    if (state.status !== 'succeeded') return state;
    const drafts = await this.drafts.listTaskDrafts(projectId, taskId, { activeOnly: true });
    return { ...state, drafts };
  }

  async cancel(projectId: string | null, taskId: string) {
    await this.requireTask(projectId, taskId);
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, taskId);
      const state = await this.read(taskId, tx);
      if (['succeeded', 'failed', 'canceled'].includes(state.status)) return;
      await tx.generationTask.update({ where: { id: taskId }, data: { status: 'canceled', finishedAt: new Date() } });
      await tx.generationTaskAttempt.updateMany({ where: { taskId, status: 'running' }, data: { status: 'canceled', endedAt: new Date(), rawOutputText: state.text } });
      await this.write(tx, { ...state, status: 'canceled' });
    });
    this.controllers.get(taskId)?.abort();
    return this.get(projectId, taskId);
  }

  private async requireTask(projectId: string | null, taskId: string) {
    if (projectId && !await this.projects.getActiveProject(projectId)) throw new NotFoundException('Project unavailable');
    const task = await this.prisma.generationTask.findFirst({
      where: {
        id: taskId,
        projectId,
        type: projectId
          ? {
              in: [
                'generateProjectProfile',
                'generateStoryEntities',
                'generateVolumes',
                'generateChapterPlans',
                'generateChapterPlan',
                'generateChapterScenes',
                'generateScenePlan',
                'generateScene',
                'summarizeScene',
                'generateChapter',
                'polishChapter',
                'rewriteChapter',
                'summarizeChapter',
              ],
            }
          : 'generateProjectProfile',
      },
    });
    if (!task) throw new NotFoundException('Generation task unavailable');
  }
}
