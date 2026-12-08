import { BadRequestException, ConflictException, HttpException, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { lockDraft, lockProject } from '../../infrastructure/prisma/row-lock';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { LlmProviderService } from '../llm-provider/llm-provider.service';
import { PromptsService } from '../prompts/prompts.service';
import { ProjectsService } from '../projects/projects.service';
import { projectProfileUserTemplates, type ProjectProfileIntent } from '../prompts/project-profile.prompts';
import { generationRequestHash } from './generation-input';
import { storyEntityUserTemplate } from '../prompts/story-entity.prompts';
import { sceneWritingUserTemplates, type SceneWritingPromptIntent } from '../prompts/scene-writing.prompts';
import { planningUserTemplates, type PlanningPromptIntent } from '../prompts/planning.prompts';
import { GenerationProgressService, type GenerationProgress } from './generation-progress.service';
import { GenerationReferencesService } from '../generation-references/generation-references.service';

type TracedTaskType =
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

type TracedExecution = {
  context: Awaited<ReturnType<ContextBuilderService['preview']>> | null;
  payload: Prisma.InputJsonObject;
  taskType: TracedTaskType;
  intent: ProjectProfileIntent | 'story_entities' | SceneWritingPromptIntent | PlanningPromptIntent;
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
  parse: (text: string) => StoryEntityOutput | StoryEntityOutput[];
  sourceDrafts?: { id: string; updatedAt: Date; supersede?: boolean }[];
};

type StoryEntityOutput = { payload: Prisma.InputJsonObject; textPreview: string; metadata?: Prisma.InputJsonObject };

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
  ) {}

  findReplay(projectId: string, type: Exclude<TracedTaskType, 'generateProjectProfile'>, requestKey: string, requestFingerprint: string) {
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
    let failureCode = 'input_preparation_failed';
    const controller = streamingTaskId ? this.progress.register(task.id) : undefined;
    try {
      const prepared = await this.providers.prepareTextGeneration(projectId, {
        providerId: input.providerId, model: input.model, temperature: input.temperature,
        maxTokens: input.maxTokens, messages: input.messages, metadata: { purpose: input.context?.purpose ?? 'generate_project_profile' },
      });
      const effectiveConfig = { ...prepared.config, stream: Boolean(streamingTaskId) };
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
        const prompt = input.taskType === 'generateProjectProfile'
          ? await this.prompts.getProfileVersion(input.intent as ProjectProfileIntent, input.messages[0].content, projectProfileUserTemplates[input.intent as ProjectProfileIntent], tx)
          : input.taskType === 'generateStoryEntities'
            ? await this.prompts.getStoryEntityVersion(input.messages[0].content, storyEntityUserTemplate, tx)
            : input.taskType === 'generateVolumes' || input.taskType === 'generateChapterPlans' || input.taskType === 'generateChapterPlan'
              ? await this.prompts.getPlanningVersion(input.intent as PlanningPromptIntent, input.messages[0].content, planningUserTemplates[input.intent as PlanningPromptIntent], tx)
              : await this.prompts.getSceneWritingVersion(input.intent as SceneWritingPromptIntent, input.messages[0].content, sceneWritingUserTemplates[input.intent as SceneWritingPromptIntent], tx);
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
      const result = streamingTaskId
        ? await this.consumeStream(prepared, task.id, controller!, (text) => { streamedText = text; rawOutputText = text; }, (tokenUsage) => { usage = { ...tokenUsage }; })
        : await prepared.execute(task.id);
      rawOutputText = result.text;
      if (result.tokenUsage) usage = { ...result.tokenUsage };
      if (result.finishReason === 'length') {
        failureCode = 'output_truncated';
        throw new BadRequestException({
          error: 'OUTPUT_TRUNCATED',
          message: '模型输出达到长度上限，方案未完整生成。请重试或缩小本次生成范围。',
        });
      }
      failureCode = 'parse_error';
      const output = input.parse(rawOutputText);
      failureCode = 'publish_failed';
      if (streamingTaskId) await this.progress.update(task.id, { status: 'saving', text: streamedText });
      let completedProgress: GenerationProgress | undefined;
      const savedDrafts = await this.prisma.$transaction(async (tx) => {
        await this.requireTarget(tx, input, projectId);
        if (streamingTaskId) {
          await this.progress.lock(tx, task.id);
          const state = await this.progress.read(task.id, tx);
          if (state.status !== 'saving') return [];
        }
        for (const source of input.sourceDrafts ?? []) {
          await lockDraft(tx, projectId!, source.id);
          const current = await tx.generatedDraft.findFirst({ where: { id: source.id, projectId, status: 'pending', deletedAt: null } });
          if (!current || current.updatedAt.getTime() !== source.updatedAt.getTime()) throw new ConflictException('Source suggestions changed during generation. Generate again using the latest edits.');
        }
        if (projectId === null && input.taskType !== 'generateProjectProfile') throw new BadRequestException(`${input.taskType} requires a project`);
        const draft = input.taskType === 'generateProjectProfile'
          ? await this.drafts.createProfileGenerationOutput(tx, task.id, attempt.id, projectId, output as StoryEntityOutput)
          : input.taskType === 'generateStoryEntities'
            ? await this.drafts.createStoryEntityGenerationOutputs(tx, task.id, attempt.id, projectId!, output as StoryEntityOutput[])
            : input.taskType === 'generateVolumes'
              ? await this.drafts.createVolumesGenerationOutput(tx, task.id, attempt.id, projectId!, output as StoryEntityOutput, input.sourceDraftId)
              : input.taskType === 'generateChapterPlans'
                ? await this.drafts.createChapterPlansGenerationOutput(tx, task.id, attempt.id, projectId!, input.volumeId ?? projectId!, output as StoryEntityOutput, input.sourceDraftId)
                : input.taskType === 'generateChapterPlan'
                  ? await this.drafts.createChapterPlanGenerationOutput(tx, task.id, attempt.id, projectId!, input.planId!, output as StoryEntityOutput, input.sourceDraftId)
                  : input.taskType === 'generateChapterScenes'
                    ? await this.drafts.createChapterScenesGenerationOutput(tx, task.id, attempt.id, projectId!, input.chapterId!, output as StoryEntityOutput, input.sourceDraftId)
                    : input.taskType === 'generateChapter' || input.taskType === 'polishChapter' || input.taskType === 'rewriteChapter'
                      ? await this.drafts.createChapterVersionGenerationOutput(tx, task.id, attempt.id, projectId!, input.chapterId!, input.taskType, output as StoryEntityOutput, input.sourceDraftId)
                      : input.taskType === 'summarizeChapter'
                        ? await this.drafts.createChapterSummaryGenerationOutput(tx, task.id, attempt.id, projectId!, input.chapterId!, output as StoryEntityOutput, input.sourceDraftId)
                        : input.taskType === 'generateScenePlan'
                          ? await this.drafts.createScenePlanGenerationOutput(tx, task.id, attempt.id, projectId!, input.sceneId!, output as StoryEntityOutput, input.sourceDraftId)
                          : input.taskType === 'generateScene'
                            ? await this.drafts.createSceneVersionGenerationOutput(tx, task.id, attempt.id, projectId!, input.sceneId!, output as StoryEntityOutput, input.sourceDraftId)
                            : await this.drafts.createSceneRecapGenerationOutputs(tx, task.id, attempt.id, projectId!, input.sceneId!, output as StoryEntityOutput[], input.sourceDraftId);
        if (input.sourceDrafts?.some((source) => source.supersede !== false)) {
          await tx.generatedDraft.updateMany({
            where: { id: { in: input.sourceDrafts.filter((source) => source.supersede !== false).map((source) => source.id) }, projectId, status: 'pending' },
            data: { status: 'superseded', supersededAt: new Date() },
          });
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
          completedProgress = await this.progress.write(tx, { ...state, status: 'succeeded', text: rawOutputText! });
        }
        return draft;
      });
      if (completedProgress) {
        const drafts = (Array.isArray(savedDrafts) ? savedDrafts : [savedDrafts])
          .filter((draft) => draft.deletedAt === null)
          .sort((a, b) => (a.outputIndex ?? Infinity) - (b.outputIndex ?? Infinity));
        await this.progress.publish({ ...completedProgress, drafts }, projectId);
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
            await tx.generationTask.update({ where: { id: task.id }, data: { status: 'failed', error: failure, finishedAt } });
            if (attemptId) {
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

  private async requireTarget(tx: Prisma.TransactionClient, input: TracedExecution, projectId: string | null) {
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

  private async requireProject(tx: Prisma.TransactionClient, projectId: string | null) {
    if (projectId === null) return;
    await lockProject(tx, projectId);
    const project = await this.projects.getActiveProject(projectId, tx);
    if (!project) throw new NotFoundException('Project unavailable');
  }
}
