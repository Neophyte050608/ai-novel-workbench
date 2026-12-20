import { BadRequestException, ConflictException, HttpException, Injectable, InternalServerErrorException, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AiToolMode, GeneratedDraft } from '@ai-novel/shared-types';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { lockDraft, lockProject } from '../../infrastructure/prisma/row-lock';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { LlmProviderService } from '../llm-provider/llm-provider.service';
import type { LlmToolCall } from '../llm-provider/types/llm-provider.types';
import { PromptsService } from '../prompts/prompts.service';
import { ProjectsService } from '../projects/projects.service';
import { resolveEffectiveToolMode, resolveToolProfile } from '../ai-tools/tool-profiles';
import { ToolLoopRunnerService, type ToolLoopRunResult, type ToolLoopTurnRequest, type ToolLoopTurnResult } from '../ai-tools/tool-loop-runner.service';
import type { ToolProfileKey } from '../ai-tools/tool.types';
import { projectProfileUserTemplates, type ProjectProfileIntent } from '../prompts/project-profile.prompts';
import { generationRequestHash } from './generation-input';
import { storyEntityUserTemplate } from '../prompts/story-entity.prompts';
import { sceneWritingUserTemplates, type SceneWritingPromptIntent } from '../prompts/scene-writing.prompts';
import { planningUserTemplates, type PlanningPromptIntent } from '../prompts/planning.prompts';
import { memoryUserTemplates, type MemoryPromptIntent } from '../prompts/memory.prompts';
import { writingReviewUserTemplates, type WritingReviewPromptIntent } from '../prompts/writing-review.prompts';
import { GenerationProgressService, type GenerationProgress } from './generation-progress.service';
import { GenerationReferencesService } from '../generation-references/generation-references.service';
import { generationDraftRecords, GENERATION_OUTPUT_RULES, type GenerationDraftOutput, type GenerationTaskType } from './generation.types';

export type TracedToolExecutionOptions = {
  profileKey: ToolProfileKey;
  toolMode?: AiToolMode;
  asOfChapterOrder?: number;
  povCharacterId?: string;
};

export type TracedExecution = {
  context: Awaited<ReturnType<ContextBuilderService['preview']>> | null;
  payload: Prisma.InputJsonObject;
  taskType: GenerationTaskType;
  intent: ProjectProfileIntent | 'story_entities' | SceneWritingPromptIntent | PlanningPromptIntent | MemoryPromptIntent | WritingReviewPromptIntent;
  volumeId?: string;
  planId?: string;
  chapterId?: string;
  sceneId?: string;
  sourceDraftId?: string;
  sourceDraftUpdatedAt?: Date;
  messages: [{ role: 'system'; content: string }, { role: 'user'; content: string }];
  providerId?: string;
  model?: string;
  temperature: number;
  maxTokens: number;
  parse: (text: string) => GenerationDraftOutput | GenerationDraftOutput[];
  sourceDrafts?: { id: string; updatedAt: Date; targetType?: string; supersede?: boolean }[];
  toolExecution?: TracedToolExecutionOptions;
};

@Injectable()
export class TracedGenerationExecutionService {
  private readonly logger = new Logger(TracedGenerationExecutionService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextBuilderService,
    private readonly drafts: AiDraftsService,
    private readonly providers: LlmProviderService,
    private readonly prompts: PromptsService,
    private readonly projects: ProjectsService = new ProjectsService(prisma),
    private readonly progress: GenerationProgressService = new GenerationProgressService(prisma),
    private readonly references: GenerationReferencesService = new GenerationReferencesService(prisma),
    @Optional() private readonly toolLoop?: ToolLoopRunnerService,
  ) {}

  findReplay(projectId: string, type: GenerationTaskType, requestKey: string, requestFingerprint: string) {
    return this.progress.findReplay(projectId, type, requestKey, requestFingerprint);
  }

  findStoryReplay(projectId: string, requestKey: string, requestFingerprint: string) {
    return this.findReplay(projectId, 'generateStoryEntities', requestKey, requestFingerprint);
  }

  async start(input: TracedExecution, requestKey?: string, requestFingerprint?: string) {
    const taskInput = {
      ...input.payload,
      execution: {
        intent: input.intent, providerId: input.providerId ?? null, model: input.model ?? null,
        temperature: input.temperature, maxTokens: input.maxTokens,
        ...(input.toolExecution
          ? { toolProfile: input.toolExecution.profileKey, toolMode: input.toolExecution.toolMode ?? null }
          : {}),
      },
    };
    const result = await this.progress.create(
      input.context?.projectId ?? null,
      input.taskType,
      taskInput,
      requestKey,
      requestFingerprint,
      {
        chapterId: input.chapterId,
        sceneId: input.sceneId,
        sourceDraftId: input.sourceDraftId,
        sourceDraftUpdatedAt: input.sourceDraftUpdatedAt,
      },
    );
    if (result.created) void this.execute(input, result.taskId).catch(() => undefined);
    return result;
  }

  async execute(input: TracedExecution, streamingTaskId?: string) {
    const projectId = input.context?.projectId ?? null;
    const task = streamingTaskId ? { id: streamingTaskId } : await this.prisma.generationTask.create({
      data: {
        projectId,
        type: input.taskType,
        chapterId: input.chapterId,
        sceneId: input.sceneId,
        sourceDraftId: input.sourceDraftId,
        sourceDraftUpdatedAt: input.sourceDraftUpdatedAt,
        input: { intent: input.intent, request: input.payload.request ?? {} },
      },
    });
    let attemptId: string | undefined;
    let rawOutputText: string | undefined;
    let usage: Prisma.InputJsonObject | undefined;
    let toolRunResult: ToolLoopRunResult | undefined;
    let latestToolCallCount = 0;
    let failureCode = 'input_preparation_failed';
    const controller = streamingTaskId ? this.progress.register(task.id) : undefined;
    try {
      const prepared = await this.providers.prepareTextGeneration(projectId, {
        providerId: input.providerId, model: input.model, temperature: input.temperature,
        maxTokens: input.maxTokens, messages: input.messages, metadata: { purpose: input.context?.purpose ?? 'generate_project_profile' },
      });
      const toolProfile = input.toolExecution ? resolveToolProfile(input.toolExecution.profileKey) : undefined;
      const requestedToolMode = input.toolExecution?.toolMode;
      const resolvedToolMode = toolProfile && projectId && this.toolLoop
        ? resolveEffectiveToolMode(toolProfile, requestedToolMode)
        : undefined;
      const canRunToolLoop = Boolean(
        toolProfile
        && resolvedToolMode === 'auto'
        && projectId
        && this.toolLoop
        && (streamingTaskId ? typeof prepared.streamTurn === 'function' : typeof prepared.executeTurn === 'function'),
      );
      const effectiveConfig = {
        ...prepared.config,
        stream: Boolean(streamingTaskId),
        ...(toolProfile ? { toolProfile: toolProfile.key, toolMode: canRunToolLoop ? 'auto' : 'off' } : {}),
      };
      const requestHash = generationRequestHash({ messages: input.messages, config: effectiveConfig, context: input.payload });
      let startedProgress: GenerationProgress | undefined;
      const attempt = await this.prisma.$transaction(async (tx) => {
        await this.requireTarget(tx, input, projectId);
        if (streamingTaskId) {
          await this.progress.lock(tx, task.id);
          const state = await this.progress.read(task.id, tx);
          if (state.status !== 'pending' || controller?.signal.aborted) throw new ConflictException('Generation is no longer pending');
          startedProgress = await this.progress.write(tx, { ...state, status: 'running' });
        }
        const prompt = await this.promptVersion(input, tx);
        const snapshot = input.context ? await this.context.saveSnapshot(input.context, tx) : await this.context.saveNewProjectSnapshot(input.payload, tx);
        await this.prompts.withClient(tx).recordRender({
          generationTaskId: task.id, promptVersionId: prompt.id, renderedSystem: input.messages[0].content,
          renderedUser: input.messages[1].content, variables: { intent: input.intent, contextSnapshotId: snapshot.id }, renderedHash: requestHash,
        });
        const startedAt = new Date();
        await tx.generationTask.update({
          where: { id: task.id },
          data: {
            status: 'running', startedAt, inputFrozenAt: startedAt, providerId: prepared.providerId,
            promptVersionId: prompt.id, contextSnapshotId: snapshot.id, effectiveConfig,
            model: prepared.config.model, temperature: input.temperature,
          },
        });
        return tx.generationTaskAttempt.create({ data: { projectId, taskId: task.id, attemptNo: 1, requestHash, status: 'running', startedAt } });
      });
      attemptId = attempt.id;
      if (startedProgress) await this.progress.publish(startedProgress, projectId);
      failureCode = 'provider_failed';
      let streamedText = '';
      let result: { text: string; tokenUsage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number }; finishReason?: string };
      if (canRunToolLoop && toolProfile && this.toolLoop && projectId) {
        const loopResult = await this.toolLoop.run({
          profileKey: toolProfile.key,
          requestedMode: 'auto',
          context: {
            projectId,
            taskId: task.id,
            attemptId: attempt.id,
            taskType: input.taskType,
            volumeId: input.volumeId,
            chapterId: input.chapterId,
            sceneId: input.sceneId,
            asOfChapterOrder: input.toolExecution?.asOfChapterOrder,
            povCharacterId: input.toolExecution?.povCharacterId,
            alreadyPushedRefs: (input.context?.sourceRefs ?? []).map((ref) => `${ref.type}:${ref.id}`),
            abortSignal: controller?.signal,
          },
          baseMessages: input.messages,
          runTurn: async (turn) => {
            if (streamingTaskId) {
              return this.consumeStreamTurn(
                prepared,
                task.id,
                turn,
                controller!,
                (text) => { streamedText = text; rawOutputText = text; },
                (tokenUsage) => { usage = { ...tokenUsage }; },
              );
            }
            return prepared.executeTurn(task.id, {
              messages: turn.messages,
              tools: turn.tools,
              toolChoice: turn.toolChoice,
              abortSignal: turn.abortSignal,
            });
          },
          onActivity: (event, totalToolCalls) => {
            latestToolCallCount = totalToolCalls;
            if (streamingTaskId) {
              this.progress.emitToolActivity(task.id, event, totalToolCalls);
            }
          },
        });
        toolRunResult = loopResult;
        streamedText = loopResult.text;
        result = {
          text: loopResult.text,
          tokenUsage: loopResult.tokenUsage,
          finishReason: loopResult.finishReason,
        };
      } else {
        result = streamingTaskId
          ? await this.consumeStream(prepared, task.id, controller!, (text) => { streamedText = text; rawOutputText = text; }, (tokenUsage) => { usage = { ...tokenUsage }; })
          : await prepared.execute(task.id);
      }
      rawOutputText = result.text;
      if (result.tokenUsage) usage = { ...result.tokenUsage };
      if (result.finishReason === 'length') {
        failureCode = 'output_truncated';
        throw new BadRequestException({
          error: 'OUTPUT_TRUNCATED',
          message: '模型输出达到长度上限，方案未完整生成。请重试或缩小本次生成范围。',
          details: {
            maxTokens: input.maxTokens,
            ...(result.tokenUsage?.completionTokens !== undefined ? { completionTokens: result.tokenUsage.completionTokens } : {}),
          },
        });
      }
      failureCode = 'parse_error';
      const output = input.parse(rawOutputText);
      failureCode = 'publish_failed';
      if (streamingTaskId) {
        await this.progress.update(task.id, {
          status: 'saving',
          text: streamedText,
          ...(latestToolCallCount > 0 ? { toolCallCount: latestToolCallCount } : {}),
        });
      }
      let completedProgress: GenerationProgress | undefined;
      const savedDrafts = await this.prisma.$transaction(async (tx) => {
        await this.requireTarget(tx, input, projectId);
        if (streamingTaskId) {
          await this.progress.lock(tx, task.id);
          const state = await this.progress.read(task.id, tx);
          if (state.status !== 'saving') return [];
        }
        const sortedSourceDrafts = [...(input.sourceDrafts ?? [])].sort((a, b) => a.id.localeCompare(b.id));
        for (const source of sortedSourceDrafts) {
          await lockDraft(tx, projectId!, source.id);
          const current = await tx.generatedDraft.findFirst({ where: { id: source.id, projectId, status: 'pending', deletedAt: null } });
          if (!current || current.updatedAt.getTime() !== source.updatedAt.getTime()) throw new ConflictException('Source suggestions changed during generation. Generate again using the latest edits.');
        }
        if (projectId === null && input.taskType !== 'generateProjectProfile') throw new BadRequestException(`${input.taskType} requires a project`);
        const baseRecords = generationDraftRecords(input.taskType, { ...input, projectId, taskId: task.id }, output);
        const records = toolRunResult && toolRunResult.toolSourceRefs.length > 0
          ? baseRecords.map((record) => ({
              ...record,
              metadata: {
                ...(record.metadata ?? {}),
                toolSourceRefs: toolRunResult!.toolSourceRefs as unknown as Prisma.InputJsonArray,
              },
            }))
          : baseRecords;
        const drafts = await this.drafts.publishGenerationOutputs(tx, { projectId, taskId: task.id, attemptId: attempt.id }, records);
        const draft = GENERATION_OUTPUT_RULES[input.taskType].array ? drafts : drafts[0];
        if (input.sourceDrafts?.some((source) => source.supersede !== false)) {
          await tx.generatedDraft.updateMany({
            where: { id: { in: input.sourceDrafts.filter((source) => source.supersede !== false).map((source) => source.id) }, projectId, status: 'pending' },
            data: { status: 'superseded', supersededAt: new Date() },
          });
        }
        if (toolRunResult) {
          await this.recordToolTrace(tx, task.id, attempt.id, toolRunResult);
        }
        const finishedAt = new Date();
        await tx.generationTaskAttempt.update({
          where: { id: attempt.id },
          data: { status: 'succeeded', rawOutputText, outputPayload: output as unknown as Prisma.InputJsonObject, endedAt: finishedAt, tokenUsage: usage },
        });
        await tx.generationTask.update({
          where: { id: task.id }, data: {
            status: 'succeeded', finishedAt, tokenUsage: usage,
            output: Array.isArray(output)
              ? { count: output.length, expected: output[0]?.metadata?.count ?? 0, actual: output[0]?.metadata?.actualCount ?? 0 }
              : { count: 1 },
          },
        });
        if (streamingTaskId) {
          const state = await this.progress.read(task.id, tx);
          completedProgress = await this.progress.write(tx, {
            ...state,
            status: 'succeeded',
            text: rawOutputText!,
            ...(latestToolCallCount > 0 ? { toolCallCount: latestToolCallCount } : {}),
          });
        }
        return draft;
      });
      if (completedProgress) {
        const drafts = (Array.isArray(savedDrafts) ? savedDrafts : [savedDrafts])
          .filter((draft) => draft.deletedAt === null)
          .sort((a, b) => (a.outputIndex ?? Infinity) - (b.outputIndex ?? Infinity));
        const terminal: GenerationProgress<GeneratedDraft<Date>> = { ...completedProgress, drafts };
        await this.progress.publish(terminal, projectId);
      }
      return savedDrafts;
    } catch (error) {
      const response = error instanceof HttpException ? error.getResponse() : undefined;
      const errorBody = response && typeof response === 'object' ? response as Record<string, unknown> : {};
      const failure = {
        code: failureCode,
        stage: failureCode,
        ...(typeof errorBody.error === 'string' && /^[A-Z][A-Z_0-9]*$/.test(errorBody.error) ? { reason: errorBody.error } : {}),
        message: error instanceof HttpException ? error.message : 'Generation did not complete',
      };
      const finishedAt = new Date();
      try {
        let failedProgress: GenerationProgress | undefined;
        await this.progress.finalize(task.id, async () => {
          await this.prisma.$transaction(async (tx) => {
            if (streamingTaskId) {
              await this.progress.lock(tx, task.id);
              const state = await this.progress.read(task.id, tx);
              if (['succeeded', 'failed', 'canceled'].includes(state.status)) return;
              rawOutputText = rawOutputText ?? state.text;
              failedProgress = await this.progress.write(tx, { ...state, status: 'failed', text: rawOutputText, error: failure.message });
              rawOutputText = failedProgress.text;
            }
            await tx.generationTask.update({ where: { id: task.id }, data: { status: 'failed', error: failure, finishedAt, tokenUsage: usage } });
            if (attemptId) {
              if (toolRunResult) {
                await this.recordToolTrace(tx, task.id, attemptId, toolRunResult);
              }
              await tx.generationTaskAttempt.update({
                where: { id: attemptId }, data: { status: 'failed', error: failure, rawOutputText, tokenUsage: usage, endedAt: finishedAt },
              });
            }
          });
          if (failedProgress) await this.progress.publish(failedProgress, projectId);
        });
      } catch {
        this.logger.error(`Could not record the failure of project profile task ${task.id}`);
      }
      if (error instanceof HttpException) {
        const response = error.getResponse();
        throw new HttpException({
          ...(typeof response === 'string' ? { message: response } : response),
          error: typeof response === 'object' && 'error' in response ? response.error : error.name,
          details: {
            ...(typeof response === 'object' && 'details' in response && response.details && typeof response.details === 'object' ? response.details : {}),
            taskId: task.id,
          },
        }, error.getStatus());
      }
      this.logger.error(`Generation task ${task.id} failed during ${failureCode}`);
      throw new InternalServerErrorException({
        error: 'InternalServerError', message: 'Internal server error', details: { taskId: task.id },
      });
    } finally {
      if (streamingTaskId) this.progress.release(task.id);
    }
  }

  private async consumeStream(
    prepared: Awaited<ReturnType<LlmProviderService['prepareTextGeneration']>>,
    taskId: string,
    controller: AbortController,
    onText: (text: string) => void,
    onUsage: (usage: { promptTokens?: number; completionTokens?: number; totalTokens?: number }) => void,
  ) {
    let text = '';
    let tokenUsage: { promptTokens?: number; completionTokens?: number; totalTokens?: number } | undefined;
    let finishReason: string | undefined;
    for await (const event of prepared.stream(taskId, controller.signal)) {
      if (controller.signal.aborted) throw new ConflictException('Generation canceled');
      if (event.type === 'error') throw new HttpException({
        error: event.error.code,
        message: event.error.code === 'TIMEOUT'
          ? '模型生成超时，已收到的预览已保留。可以检查 Magpie 或增加请求超时时间后重新生成。'
          : event.error.message,
      }, event.error.code === 'TIMEOUT' ? 408 : 502);
      if (event.type === 'delta') {
        text += event.text;
        onText(text);
        this.progress.emitDelta(taskId, text);
      }
      if (event.type === 'usage') {
        tokenUsage = event.tokenUsage;
        onUsage(tokenUsage);
      }
      if (event.type === 'done') finishReason = event.finishReason ?? 'stop';
    }
    if (!finishReason) throw new BadRequestException('模型连接中断，输出未完整返回。请重新生成。');
    return { text, tokenUsage, finishReason };
  }

  private async consumeStreamTurn(
    prepared: Awaited<ReturnType<LlmProviderService['prepareTextGeneration']>>,
    taskId: string,
    turn: ToolLoopTurnRequest,
    controller: AbortController,
    onText: (text: string) => void,
    onUsage: (usage: { promptTokens?: number; completionTokens?: number; totalTokens?: number }) => void,
  ): Promise<ToolLoopTurnResult> {
    let text = '';
    let tokenUsage: { promptTokens?: number; completionTokens?: number; totalTokens?: number } | undefined;
    let finishReason: string | undefined;
    const toolCalls: LlmToolCall[] = [];
    for await (const event of prepared.streamTurn(taskId, {
      messages: turn.messages,
      tools: turn.tools,
      toolChoice: turn.toolChoice,
      abortSignal: turn.abortSignal ?? controller.signal,
    })) {
      if (controller.signal.aborted) throw new ConflictException('Generation canceled');
      if (event.type === 'error') {
        if (event.error.code === 'TOOLS_NOT_SUPPORTED') {
          throw event.error;
        }
        throw new HttpException({
          error: event.error.code,
          message: event.error.code === 'TIMEOUT'
            ? '模型生成超时，已收到的预览已保留。可以检查 Magpie 或增加请求超时时间后重新生成。'
            : event.error.message,
        }, event.error.code === 'TIMEOUT' ? 408 : 502);
      }
      if (event.type === 'delta') {
        text += event.text;
        onText(text);
        this.progress.emitDelta(taskId, text);
      }
      if (event.type === 'tool_call') {
        toolCalls.push(event.call);
      }
      if (event.type === 'usage') {
        tokenUsage = event.tokenUsage;
        onUsage(tokenUsage);
      }
      if (event.type === 'done') finishReason = event.finishReason ?? 'stop';
    }
    if (!finishReason) throw new BadRequestException('模型连接中断，输出未完整返回。请重新生成。');
    return {
      text,
      tokenUsage,
      finishReason,
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
    };
  }

  private async recordToolTrace(
    tx: Prisma.TransactionClient,
    taskId: string,
    attemptId: string,
    toolRun: ToolLoopRunResult,
  ): Promise<void> {
    if (typeof tx.generationEvent?.upsert !== 'function') {
      return;
    }
    const payload = JSON.parse(JSON.stringify({
      attemptId,
      profileKey: toolRun.profileKey,
      effectiveToolMode: toolRun.effectiveToolMode,
      roundsUsed: toolRun.roundsUsed,
      degraded: toolRun.degraded,
      ...(toolRun.degradedReason ? { degradedReason: toolRun.degradedReason } : {}),
      toolCalls: toolRun.toolCalls,
      toolSourceRefs: toolRun.toolSourceRefs,
    })) as Prisma.InputJsonObject;
    await tx.generationEvent.upsert({
      where: { id: `tool_trace:${attemptId}` },
      create: { id: `tool_trace:${attemptId}`, taskId, type: 'tool_trace', payload },
      update: { payload },
    });
  }

  private async requireTarget(tx: Prisma.TransactionClient, input: TracedExecution, projectId: string | null) {
    if (input.taskType === 'extractFacts') {
      if (!projectId || !input.chapterId) throw new BadRequestException('extractFacts requires a project and chapterId');
      const references = this.references.withClient(tx);
      if (input.sceneId) await references.target(projectId, input.chapterId, input.sceneId, true);
      else await references.chapterTarget(projectId, input.chapterId, true);
      return;
    }
    if (input.taskType === 'reviewWriting') {
      if (!projectId || !input.chapterId) throw new BadRequestException('reviewWriting requires a project and chapterId');
      const references = this.references.withClient(tx);
      if (input.sceneId) await references.target(projectId, input.chapterId, input.sceneId, true);
      else await references.chapterTarget(projectId, input.chapterId, true);
      return;
    }
    if (projectId && input.taskType === 'generateChapterPlans' && input.volumeId) {
      await this.references.withClient(tx).planningVolumeTarget(projectId, input.volumeId, true);
      return;
    }
    if (projectId && input.taskType === 'generateChapterPlan' && input.planId) {
      await this.references.withClient(tx).planningChapterPlanTarget(projectId, input.planId, true);
      return;
    }
    if (projectId && ['generateChapterScenes', 'generateChapter', 'polishChapter', 'rewriteChapter', 'summarizeChapter'].includes(input.taskType) && input.chapterId) {
      await this.references.withClient(tx).chapterTarget(projectId, input.chapterId, true);
      return;
    }
    if (projectId && ['generateScenePlan', 'generateScene', 'summarizeScene'].includes(input.taskType) && input.chapterId && input.sceneId) {
      await this.references.withClient(tx).target(projectId, input.chapterId, input.sceneId, true);
      return;
    }
    await this.requireProject(tx, projectId);
  }

  private promptVersion(input: TracedExecution, tx: Prisma.TransactionClient) {
    const system = input.messages[0].content;
    if (input.taskType === 'extractFacts') {
      return this.prompts.getMemoryVersion(input.intent as MemoryPromptIntent, system, memoryUserTemplates.extract_memory, tx);
    }
    if (input.taskType === 'reviewWriting') {
      return this.prompts.getWritingReviewVersion(
        input.intent as WritingReviewPromptIntent,
        system,
        writingReviewUserTemplates.review_writing,
        tx,
      );
    }
    if (input.taskType === 'generateProjectProfile') {
      const intent = input.intent as ProjectProfileIntent;
      return this.prompts.getProfileVersion(intent, system, projectProfileUserTemplates[intent], tx);
    }
    if (input.taskType === 'generateStoryEntities') return this.prompts.getStoryEntityVersion(system, storyEntityUserTemplate, tx);
    if (['generateVolumes', 'generateChapterPlans', 'generateChapterPlan'].includes(input.taskType)) {
      const intent = input.intent as PlanningPromptIntent;
      return this.prompts.getPlanningVersion(intent, system, planningUserTemplates[intent], tx);
    }
    const intent = input.intent as SceneWritingPromptIntent;
    return this.prompts.getSceneWritingVersion(intent, system, sceneWritingUserTemplates[intent], tx);
  }

  private async requireProject(tx: Prisma.TransactionClient, projectId: string | null) {
    if (projectId === null) return;
    await lockProject(tx, projectId);
    const project = await this.projects.getActiveProject(projectId, tx);
    if (!project) throw new NotFoundException('Project unavailable');
  }
}
