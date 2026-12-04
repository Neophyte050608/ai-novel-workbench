import { HttpException, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { lockProject } from '../../infrastructure/prisma/row-lock';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { LlmProviderService } from '../llm-provider/llm-provider.service';
import { PromptsService } from '../prompts/prompts.service';
import { ProjectsService } from '../projects/projects.service';
import { projectProfileUserTemplates, type ProjectProfileIntent } from '../prompts/project-profile.prompts';
import { generationRequestHash } from './generation-input';

type ProfileExecution = {
  context: Awaited<ReturnType<ContextBuilderService['preview']>> | null;
  payload: Prisma.InputJsonObject;
  intent: ProjectProfileIntent;
  messages: [{ role: 'system'; content: string }, { role: 'user'; content: string }];
  providerId?: string;
  model?: string;
  temperature: number;
  maxTokens: number;
  parse: (text: string) => { payload: Prisma.InputJsonObject; textPreview: string; metadata?: Prisma.InputJsonObject };
};

@Injectable()
export class ProjectProfileExecutionService {
  private readonly logger = new Logger(ProjectProfileExecutionService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextBuilderService,
    private readonly drafts: AiDraftsService,
    private readonly providers: LlmProviderService,
    private readonly prompts: PromptsService,
    private readonly projects: ProjectsService = new ProjectsService(prisma),
  ) {}

  async execute(input: ProfileExecution) {
    const projectId = input.context?.projectId ?? null;
    const task = await this.prisma.generationTask.create({
      data: { projectId, type: 'generateProjectProfile', input: { intent: input.intent } },
    });
    let attemptId: string | undefined;
    let rawOutputText: string | undefined;
    let usage: Prisma.InputJsonObject | undefined;
    let failureCode = 'input_preparation_failed';
    try {
      const prepared = await this.providers.prepareTextGeneration(projectId, {
        providerId: input.providerId, model: input.model, temperature: input.temperature,
        maxTokens: input.maxTokens, messages: input.messages, metadata: { purpose: 'generate_project_profile' },
      });
      const requestHash = generationRequestHash({ messages: input.messages, config: prepared.config, context: input.payload });
      const attempt = await this.prisma.$transaction(async (tx) => {
        await this.requireProject(tx, projectId);
        const prompt = await this.prompts.getProfileVersion(input.intent, input.messages[0].content, projectProfileUserTemplates[input.intent], tx);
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
            promptVersionId: prompt.id, contextSnapshotId: snapshot.id, effectiveConfig: prepared.config,
            model: prepared.config.model, temperature: input.temperature,
          },
        });
        return tx.generationTaskAttempt.create({ data: { projectId, taskId: task.id, attemptNo: 1, requestHash, status: 'running', startedAt } });
      });
      attemptId = attempt.id;
      failureCode = 'provider_failed';
      const result = await prepared.execute(task.id);
      rawOutputText = result.text;
      if (result.tokenUsage) usage = { ...result.tokenUsage };
      failureCode = 'parse_error';
      const output = input.parse(rawOutputText);
      failureCode = 'publish_failed';
      return await this.prisma.$transaction(async (tx) => {
        await this.requireProject(tx, projectId);
        const draft = await this.drafts.createProfileGenerationOutput(tx, task.id, attempt.id, projectId, output);
        const finishedAt = new Date();
        await tx.generationTaskAttempt.update({
          where: { id: attempt.id },
          data: { status: 'succeeded', rawOutputText, outputPayload: output, endedAt: finishedAt, tokenUsage: usage },
        });
        await tx.generationTask.update({
          where: { id: task.id }, data: { status: 'succeeded', finishedAt, tokenUsage: usage },
        });
        return draft;
      });
    } catch (error) {
      const failure = { code: failureCode, message: 'Project profile generation did not complete' };
      const finishedAt = new Date();
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.generationTask.update({ where: { id: task.id }, data: { status: 'failed', error: failure, finishedAt } });
          if (attemptId) {
            await tx.generationTaskAttempt.update({
              where: { id: attemptId }, data: { status: 'failed', error: failure, rawOutputText, tokenUsage: usage, endedAt: finishedAt },
            });
          }
        });
      } catch {
        this.logger.error(`Could not record the failure of project profile task ${task.id}`);
      }
      if (error instanceof HttpException) {
        const response = error.getResponse();
        throw new HttpException({
          ...(typeof response === 'string' ? { message: response } : response),
          error: typeof response === 'object' && 'error' in response ? response.error : error.name,
          details: { taskId: task.id },
        }, error.getStatus());
      }
      this.logger.error(`Project profile task ${task.id} failed during ${failureCode}`);
      throw new InternalServerErrorException({
        error: 'InternalServerError', message: 'Internal server error', details: { taskId: task.id },
      });
    }
  }

  private async requireProject(tx: Prisma.TransactionClient, projectId: string | null) {
    if (projectId === null) return;
    await lockProject(tx, projectId);
    const project = await this.projects.getActiveProject(projectId, tx);
    if (!project) throw new NotFoundException('Project unavailable');
  }
}
