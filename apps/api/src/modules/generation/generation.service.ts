import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { lockDraft, lockGenerationRequest, lockGenerationTask } from '../../infrastructure/prisma/row-lock';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { PromptsService } from '../prompts/prompts.service';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { GenerationReferencesService } from '../generation-references/generation-references.service';
import { generationRequestHash, stableJson } from './generation-input';
import { sceneTaskTargets, type CompleteGenerationAttempt, type CreateSceneTaskInput, type FreezeGenerationInput } from '../generation-references/generation.contracts';
import { GenerationTraceService } from './generation-trace.service';
import { fields, validateWrite } from '../../common/validation/write-input';

type Tx = Prisma.TransactionClient;
const json = (value: unknown) => value as Prisma.InputJsonValue;

@Injectable()
export class GenerationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly references: GenerationReferencesService,
    private readonly drafts: AiDraftsService,
    private readonly prompts: PromptsService = new PromptsService(prisma),
    private readonly context: ContextBuilderService = new ContextBuilderService(prisma),
    private readonly trace: GenerationTraceService = new GenerationTraceService(prisma),
  ) {}

  async createSceneTask(projectId: string, input: CreateSceneTaskInput) {
    validateWrite(input, fields('chapterId sceneId type previousTaskId sourceDraftId', { requestKey: 'nonNullString', input: 'object' }));
    if (!(input.type in sceneTaskTargets)) throw new BadRequestException('unsupported scene generation type');
    for (const id of [projectId, input.chapterId, input.sceneId]) if (typeof id !== 'string' || !id.trim()) throw new BadRequestException('project/chapter/scene IDs are required');
    if (input.requestKey !== undefined && (!input.requestKey.trim() || input.requestKey.length > 200)) {
      throw new BadRequestException('requestKey must be a non-empty string of at most 200 characters');
    }
    const intent = { ...input, input: input.input ?? {} };
    generationRequestHash(intent);
    return this.prisma.$transaction(async (tx) => {
      const refs = this.references.withClient(tx);
      await refs.target(projectId, input.chapterId, input.sceneId, true);
      if (input.requestKey) {
        await lockGenerationRequest(tx, projectId, input.requestKey);
        const existing = await tx.generationTask.findFirst({ where: { projectId, requestKey: input.requestKey } });
        if (existing) {
          if (existing.sceneId !== input.sceneId || existing.chapterId !== input.chapterId || existing.type !== input.type || existing.sourceDraftId !== (input.sourceDraftId ?? null) || existing.previousTaskId !== (input.previousTaskId ?? null)) {
            throw new ConflictException('requestKey already used for different input');
          }
          const stored = existing.input && typeof existing.input === 'object' && !Array.isArray(existing.input)
            ? existing.input as Record<string, unknown>
            : null;
          const original = existing.sourceDraftId ? stored?.request : stored;
          if (original === undefined || original === null || stableJson(original) !== stableJson(input.input ?? {})) {
            throw new ConflictException('requestKey already used for different input');
          }
          return existing;
        }
      }
      if (input.previousTaskId) {
        const previous = await refs.task(projectId, input.previousTaskId);
        if (previous.sceneId !== input.sceneId || previous.type !== input.type) throw new BadRequestException('previous task target mismatch');
      }
      let sourceDraftUpdatedAt: Date | undefined;
      let taskInput: Prisma.InputJsonObject = input.input ?? {};
      if (input.sourceDraftId) {
        await lockDraft(tx, projectId, input.sourceDraftId);
        const source = await tx.generatedDraft.findFirst({ where: { id: input.sourceDraftId, projectId, deletedAt: null, status: 'pending' } });
        if (!source || source.targetType !== sceneTaskTargets[input.type] || source.targetId !== input.sceneId) throw new BadRequestException('feedback source draft target/state mismatch');
        if (input.previousTaskId && source.sourceTaskId !== input.previousTaskId) throw new BadRequestException('feedback previous task mismatch');
        sourceDraftUpdatedAt = source.updatedAt;
        taskInput = { request: input.input ?? {}, sourceDraftSnapshot: { id: source.id, payload: source.payload, textPreview: source.textPreview, feedback: source.feedback } };
      }
      return tx.generationTask.create({ data: { projectId, chapterId: input.chapterId, sceneId: input.sceneId, type: input.type, input: json(taskInput), requestKey: input.requestKey, previousTaskId: input.previousTaskId, sourceDraftId: input.sourceDraftId, sourceDraftUpdatedAt } });
    });
  }

  private async locked(tx: Tx, projectId: string, taskId: string, requireTarget = true) {
    const refs = this.references.withClient(tx);
    const first = await refs.task(projectId, taskId);
    if (!first.sceneId || !first.chapterId || !(first.type in sceneTaskTargets)) throw new BadRequestException('standard scene task required');
    let targetAvailable = true;
    try { await refs.target(projectId, first.chapterId, first.sceneId, true); }
    catch (error) {
      if (!(error instanceof BadRequestException) && (error as { getStatus?: () => number }).getStatus?.() !== 404) throw error;
      if (requireTarget) throw error;
      targetAvailable = false;
    }
    await lockGenerationTask(tx, projectId, taskId);
    const task = await refs.task(projectId, taskId);
    return { task, refs, targetAvailable };
  }

  async freezeInput(projectId: string, taskId: string, input: FreezeGenerationInput) {
    validateWrite(input, fields('contextSnapshotId promptVersionId providerId renderedSystem renderedUser', { variables: 'object', effectiveConfig: 'object' }));
    validateWrite(input.effectiveConfig, fields('model providerType baseUrl', { temperature: 'number', maxTokens: 'integer', topP: 'number', responseFormat: 'json' }));
    if (typeof input.renderedSystem !== 'string' || typeof input.renderedUser !== 'string' || !input.effectiveConfig?.model?.trim()) throw new BadRequestException('rendered input and model are required');
    generationRequestHash(input.effectiveConfig);
    generationRequestHash(input.variables);
    return this.prisma.$transaction(async (tx) => {
      const { task } = await this.locked(tx, projectId, taskId);
      const prompts = this.prompts.withClient(tx);
      const snapshot = await this.context.getSnapshot(projectId, input.contextSnapshotId, tx);
      const purpose = task.type === 'generateScenePlan' ? 'generate_scene_plan' : 'generate_scene';
      if (snapshot.purpose !== purpose || snapshot.targetType !== 'scene' || snapshot.targetId !== task.sceneId || snapshot.sceneId !== task.sceneId || snapshot.chapterId !== task.chapterId) throw new BadRequestException('context snapshot target/purpose mismatch');
      const provider = await this.references.withClient(tx).provider(projectId, input.providerId);
      if (provider.model !== input.effectiveConfig.model || input.effectiveConfig.providerType && input.effectiveConfig.providerType !== provider.type || input.effectiveConfig.baseUrl !== undefined && input.effectiveConfig.baseUrl !== provider.baseUrl) throw new BadRequestException('effective provider configuration mismatch');
      const config = { ...input.effectiveConfig, providerType: provider.type, baseUrl: provider.baseUrl };
      const hash = generationRequestHash({ messages: [{ role: 'system', content: input.renderedSystem }, { role: 'user', content: input.renderedUser }], config, context: snapshot.payload });
      if (task.inputFrozenAt) {
        const render = await prompts.getRender(task.id);
        if (!render || render.renderedHash !== hash || task.contextSnapshotId !== input.contextSnapshotId || task.promptVersionId !== input.promptVersionId || task.providerId !== input.providerId || stableJson(render.variables) !== stableJson(input.variables)) throw new ConflictException('generation input is frozen');
        return task;
      }
      if (task.status !== 'pending') throw new ConflictException('only pending tasks can freeze input');
      await prompts.getVersionForProject(projectId, input.promptVersionId);
      await prompts.recordRender({ generationTaskId: task.id, promptVersionId: input.promptVersionId, renderedSystem: input.renderedSystem, renderedUser: input.renderedUser, variables: json(input.variables), renderedHash: hash });
      return tx.generationTask.update({ where: { id: task.id }, data: { inputFrozenAt: new Date(), contextSnapshotId: input.contextSnapshotId, promptVersionId: input.promptVersionId, providerId: input.providerId, model: config.model, temperature: config.temperature, effectiveConfig: json(config) } });
    });
  }

  async beginAttempt(projectId: string, taskId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { task } = await this.locked(tx, projectId, taskId);
      if (task.status === 'succeeded') {
        const completed = await tx.generationTaskAttempt.findFirst({ where: { taskId, projectId, status: 'succeeded' }, orderBy: { attemptNo: 'desc' } });
        if (!completed) throw new ConflictException('successful task has no successful attempt');
        return completed;
      }
      if (!task.inputFrozenAt || !['pending', 'failed'].includes(task.status)) throw new ConflictException('task must be frozen and pending/failed to begin an attempt');
      const provider = await this.references.withClient(tx).provider(projectId, task.providerId!);
      const config = task.effectiveConfig as Record<string, unknown>;
      if (provider.type !== config.providerType && config.providerType || provider.baseUrl !== config.baseUrl && config.baseUrl !== undefined || provider.model !== config.model) throw new ConflictException('provider changed; create a new task');
      const render = await this.prompts.withClient(tx).getRender(task.id);
      const snapshot = await this.context.getSnapshot(projectId, task.contextSnapshotId!, tx);
      if (snapshot.sceneId !== task.sceneId || snapshot.chapterId !== task.chapterId || snapshot.purpose !== (task.type === 'generateScenePlan' ? 'generate_scene_plan' : 'generate_scene')) throw new ConflictException('frozen context snapshot mismatch');
      await this.prompts.withClient(tx).getVersionForProject(projectId, task.promptVersionId!);
      if (!render || render.promptVersionId !== task.promptVersionId || render.renderedHash !== generationRequestHash({ messages: [{ role: 'system', content: render.renderedSystem }, { role: 'user', content: render.renderedUser }], config, context: snapshot.payload })) throw new ConflictException('frozen input integrity mismatch');
      const previous = await tx.generationTaskAttempt.findFirst({ where: { taskId }, orderBy: { attemptNo: 'desc' } });
      const attempt = await tx.generationTaskAttempt.create({ data: { projectId, taskId, attemptNo: (previous?.attemptNo ?? 0) + 1, requestHash: render.renderedHash, status: 'running', startedAt: new Date() } });
      await tx.generationTask.update({ where: { id: taskId }, data: { status: 'running', startedAt: task.startedAt ?? new Date(), finishedAt: null, error: Prisma.DbNull } });
      return attempt;
    });
  }

  async failAttempt(projectId: string, taskId: string, attemptId: string, error: { code: string; message: string }, rawOutputText?: string) {
    return this.prisma.$transaction(async (tx) => {
      const { task } = await this.locked(tx, projectId, taskId, false);
      const attempt = await tx.generationTaskAttempt.findFirst({ where: { id: attemptId, taskId, projectId } });
      if (!attempt) throw new BadRequestException('attempt unavailable in task/project');
      const current = await tx.generationTaskAttempt.findFirst({ where: { taskId }, orderBy: { attemptNo: 'desc' } });
      if (attempt.status !== 'running' || task.status !== 'running' || current?.id !== attempt.id) {
        if (attempt.rawOutputText == null && rawOutputText !== undefined) {
          await tx.generationTaskAttempt.update({ where: { id: attempt.id }, data: { rawOutputText, diagnostic: { reason: 'late_response', error } } });
        }
        return task;
      }
      await tx.generationTaskAttempt.update({ where: { id: attempt.id }, data: { status: 'failed', endedAt: new Date(), error: json(error), rawOutputText } });
      return tx.generationTask.update({ where: { id: task.id }, data: { status: 'failed', error: json(error), finishedAt: new Date() } });
    });
  }

  private async currentAttempt(tx: Tx, taskId: string, projectId: string, attemptId: string) {
    const attempt = await tx.generationTaskAttempt.findFirst({ where: { taskId, projectId }, orderBy: { attemptNo: 'desc' } });
    if (!attempt || attempt.id !== attemptId) throw new ConflictException('attempt is not the current execution');
    return attempt;
  }

  async completeAttempt(projectId: string, taskId: string, attemptId: string, input: CompleteGenerationAttempt) {
    if (typeof input.rawOutputText !== 'string' || !Array.isArray(input.outputs) || input.outputs.length === 0) throw new BadRequestException('raw output and parsed outputs are required');
    stableJson(input.outputs);
    return this.prisma.$transaction(async (tx) => {
      const { task, targetAvailable } = await this.locked(tx, projectId, taskId, false);
      const attempt = await tx.generationTaskAttempt.findFirst({ where: { id: attemptId, taskId, projectId } });
      if (!attempt || attempt.requestHash !== input.requestHash) throw new BadRequestException('attempt/input hash mismatch');
      const existing = await tx.generatedDraft.findMany({ where: { sourceAttemptId: attemptId }, orderBy: { outputIndex: 'asc' } });
      if (existing.some((draft) => draft.projectId !== projectId || draft.sourceTaskId !== taskId)) throw new BadRequestException('output project/task boundary mismatch');
      if (attempt.status === 'succeeded') {
        if (attempt.rawOutputText !== input.rawOutputText || stableJson(attempt.outputPayload) !== stableJson(input.outputs)) throw new ConflictException('duplicate completion payload mismatch');
        return { status: task.status, drafts: existing };
      }
      const current = await tx.generationTaskAttempt.findFirst({ where: { taskId }, orderBy: { attemptNo: 'desc' } });
      if (task.status !== 'running' || attempt.status !== 'running' || current?.id !== attemptId) {
        if (attempt.rawOutputText == null) await tx.generationTaskAttempt.update({ where: { id: attempt.id }, data: { rawOutputText: input.rawOutputText, diagnostic: { reason: 'late_response' } } });
        return { status: task.status, drafts: [] };
      }
      if (!targetAvailable) {
        const error = { code: 'target_unavailable', message: 'target deleted or archived during generation' };
        await tx.generationTaskAttempt.update({ where: { id: attempt.id }, data: { status: 'failed', rawOutputText: input.rawOutputText, outputPayload: json(input.outputs), tokenUsage: input.tokenUsage, error, endedAt: new Date() } });
        await tx.generationTask.update({ where: { id: task.id }, data: { status: 'failed', error, finishedAt: new Date() } });
        return { status: 'failed' as const, drafts: [] };
      }
      const results = await this.drafts.createGenerationOutputs(tx, task, attempt, input.outputs);
      await tx.generationTaskAttempt.update({ where: { id: attempt.id }, data: { status: 'succeeded', rawOutputText: input.rawOutputText, outputPayload: json(input.outputs), tokenUsage: input.tokenUsage, endedAt: new Date() } });
      await tx.generationTask.update({ where: { id: task.id }, data: { status: 'succeeded', tokenUsage: input.tokenUsage, finishedAt: new Date(), error: Prisma.DbNull } });
      return { status: 'succeeded' as const, drafts: results };
    });
  }

  async cancelTask(projectId: string, taskId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { task } = await this.locked(tx, projectId, taskId, false);
      if (['succeeded', 'canceled'].includes(task.status)) return task;
      await tx.generationTaskAttempt.updateMany({ where: { taskId, status: 'running' }, data: { status: 'canceled', endedAt: new Date() } });
      return tx.generationTask.update({ where: { id: task.id }, data: { status: 'canceled', finishedAt: new Date() } });
    });
  }

  getTrace(projectId: string, taskId: string, expand = false) { return this.trace.getTrace(projectId, taskId, expand); }
  auditReferences(projectId: string) { return this.trace.auditReferences(projectId); }
}
