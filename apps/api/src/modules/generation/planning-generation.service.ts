import { BadRequestException, Injectable } from '@nestjs/common';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { chapterPlanMessages, chapterPlansMessages, volumesMessages } from '../prompts/planning.prompts';
import { TracedGenerationExecutionService, type TracedExecution } from './traced-generation-execution.service';
import { BaseGenerationInputDto } from './generation.types';
import {
  generationFingerprint, prepareGenerationExecution, resolveSourceDraftsBatch,
  runGenerationPipeline, trimGenerationText as trim, validateCommonGenerationInput,
} from './generation-pipeline.helper';
import { parseChapterPlanOutput, parseChapterPlansOutput, parseVolumesOutput } from './planning-output';

export class GenerateVolumesDto extends BaseGenerationInputDto {
  count?: number;
  sourceDraftId?: string;
  previousChapterCount?: number;
}
export class GenerateChapterPlansDto extends GenerateVolumesDto {
  volumeId?: string | null;
}
export class GenerateChapterPlanDto extends BaseGenerationInputDto {
  planId!: string;
  sourceDraftId?: string;
  previousChapterCount?: number;
}
type PlanningTask = 'volumes' | 'chapterPlans' | 'chapterPlan';
type PlanningInput = GenerateVolumesDto & { volumeId?: string | null; planId?: string };
const planningTasks = {
  volumes: {
    taskType: 'generateVolumes', intent: 'volumes', purpose: 'generate_volume', target: 'volumes',
    count: 3, limit: 6, temperature: 0.72, messages: volumesMessages, parse: parseVolumesOutput,
  },
  chapterPlans: {
    taskType: 'generateChapterPlans', intent: 'chapter_plans', purpose: 'generate_chapter_plan', target: 'chapter_plans',
    count: 5, limit: 12, temperature: 0.72, messages: chapterPlansMessages, parse: parseChapterPlansOutput,
  },
  chapterPlan: {
    taskType: 'generateChapterPlan', intent: 'chapter_plan', purpose: 'generate_chapter_plan', target: 'chapter_plan',
    count: 0, limit: 0, temperature: 0.65, messages: chapterPlanMessages, parse: parseChapterPlanOutput,
  },
} as const;

@Injectable()
export class PlanningGenerationService {
  constructor(
    private readonly contextBuilder: ContextBuilderService,
    private readonly drafts: AiDraftsService,
    private readonly execution: TracedGenerationExecutionService,
  ) {}

  async generateVolumes(projectId: string, dto: GenerateVolumesDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateVolumes(projectId: string, dto: GenerateVolumesDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateVolumes(projectId: string, dto: GenerateVolumesDto, streaming = false) {
    return this.runPlanningTask('volumes', projectId, dto, streaming);
  }
  previewVolumes(projectId: string, dto: GenerateVolumesDto) {
    return this.runPlanningTask('volumes', projectId, dto, 'preview');
  }
  async generateChapterPlans(projectId: string, dto: GenerateChapterPlansDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateChapterPlans(projectId: string, dto: GenerateChapterPlansDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateChapterPlans(projectId: string, dto: GenerateChapterPlansDto, streaming = false) {
    return this.runPlanningTask('chapterPlans', projectId, dto, streaming);
  }
  previewChapterPlans(projectId: string, dto: GenerateChapterPlansDto) {
    return this.runPlanningTask('chapterPlans', projectId, dto, 'preview');
  }
  async generateChapterPlan(projectId: string, dto: GenerateChapterPlanDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateChapterPlan(projectId: string, dto: GenerateChapterPlanDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateChapterPlan(projectId: string, dto: GenerateChapterPlanDto, streaming = false) {
    return this.runPlanningTask('chapterPlan', projectId, dto, streaming);
  }
  previewChapterPlan(projectId: string, dto: GenerateChapterPlanDto) {
    return this.runPlanningTask('chapterPlan', projectId, dto, 'preview');
  }

  private runPlanningTask(task: PlanningTask, projectId: string, dto: PlanningInput, streaming: 'preview'): Promise<TracedExecution['context']>;
  private runPlanningTask(task: PlanningTask, projectId: string, dto: PlanningInput, streaming: boolean): ReturnType<TracedGenerationExecutionService['execute']> | ReturnType<TracedGenerationExecutionService['start']>;
  private runPlanningTask(task: PlanningTask, projectId: string, dto: PlanningInput, streaming: boolean | 'preview') {
    const spec = planningTasks[task];
    validateCommonGenerationInput(dto, {
      sourceDraftId: 'string', previousChapterCount: 'integer', requestKey: 'string',
      ...(task === 'chapterPlan' ? { planId: 'string' } : { count: 'integer' }),
      ...(task === 'chapterPlans' ? { volumeId: 'string' } : {}),
    }, { strict: false, feedbackSource: true });
    if (task === 'chapterPlan' && !trim(dto.planId)) throw new BadRequestException('planId is required');
    const count = dto.count ?? spec.count;
    if (task !== 'chapterPlan' && (count < 1 || count > spec.limit)) throw new BadRequestException(`count must be between 1 and ${spec.limit}`);
    const fingerprint = generationFingerprint(dto, {
      intent: spec.intent, sourceDraftId: trim(dto.sourceDraftId) ?? null,
      previousChapterCount: dto.previousChapterCount ?? 3,
      ...(task === 'chapterPlan' ? { planId: trim(dto.planId) } : { count }),
      ...(task === 'chapterPlans' ? { volumeId: trim(dto.volumeId) ?? null } : {}),
    }, true);
    const prepare = () => this.prepareInput(task, projectId, dto);
    if (streaming === 'preview') return runGenerationPipeline(this.execution, projectId, spec.taskType, dto, streaming, fingerprint, prepare);
    return runGenerationPipeline(this.execution, projectId, spec.taskType, dto, streaming, fingerprint, prepare);
  }

  private async prepareInput(task: PlanningTask, projectId: string, dto: PlanningInput) {
    const spec = planningTasks[task];
    const volumeId = task === 'chapterPlans' ? trim(dto.volumeId) : undefined;
    const planId = task === 'chapterPlan' ? trim(dto.planId) : undefined;
    const count = dto.count ?? spec.count;
    const targetId = task === 'chapterPlan' ? planId! : volumeId ?? projectId;
    const sources = await resolveSourceDraftsBatch(this.drafts, projectId, dto.sourceDraftId ? [dto.sourceDraftId] : [], {
      types: [spec.target], id: targetId, planning: true,
    });
    const target = task === 'chapterPlan' ? { planId } : {
      count, ...(task === 'chapterPlans' ? { volumeId } : {}),
    };
    const context = await this.contextBuilder.preview(projectId, {
      purpose: spec.purpose, ...target,
      userGuidance: trim(dto.instruction), previousChapterCount: dto.previousChapterCount ?? 3,
      selectedDraftIds: [...new Set([...(dto.selectedDraftIds ?? []), ...sources.map((source) => source.id)])],
    });
    const payload = {
      ...context.payload,
      request: {
        ...(context.payload.request as Record<string, unknown>), ...target,
        ...(task === 'chapterPlans' ? { volumeId: volumeId ?? null } : {}),
        feedback: trim(dto.feedback) ?? null,
      },
      ...(sources[0] ? { adjustmentSource: { id: sources[0].id, payload: sources[0].payload, candidate: true } } : {}),
    };
    const tokenLimits = {
      volumes: 3600, chapterPlans: Math.min(6000, Math.max(3200, count * 520)), chapterPlan: 2800,
    };
    return prepareGenerationExecution(dto, context, payload, {
      taskType: spec.taskType, intent: spec.intent, volumeId, planId,
      maxTokens: tokenLimits[task], messages: spec.messages(payload),
      parse: (text) => spec.parse(text, payload),
    }, spec.temperature, sources.map((source) => ({ id: source.id, updatedAt: source.updatedAt, supersede: true })));
  }
}
