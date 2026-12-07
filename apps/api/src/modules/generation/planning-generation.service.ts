import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { chapterPlanMessages, chapterPlansMessages, volumesMessages } from '../prompts/planning.prompts';
import { TracedGenerationExecutionService } from './traced-generation-execution.service';
import { fields, validateWrite } from '../../common/validation/write-input';
import { generationRequestHash } from './generation-input';
import { parseChapterPlanOutput, parseChapterPlansOutput, parseVolumesOutput } from './planning-output';

export class GenerateVolumesDto {
  count?: number;
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  selectedDraftIds?: string[];
  previousChapterCount?: number;
  providerId?: string;
  model?: string;
  temperature?: number;
  requestKey?: string;
}

export class GenerateChapterPlansDto {
  volumeId?: string | null;
  count?: number;
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  selectedDraftIds?: string[];
  previousChapterCount?: number;
  providerId?: string;
  model?: string;
  temperature?: number;
  requestKey?: string;
}

export class GenerateChapterPlanDto {
  planId!: string;
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  selectedDraftIds?: string[];
  previousChapterCount?: number;
  providerId?: string;
  model?: string;
  temperature?: number;
  requestKey?: string;
}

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
    this.validateVolumesInput(dto);
    if (!streaming) return this.execution.execute(await this.prepareVolumesInput(projectId, dto));
    if (dto.requestKey === undefined) return this.execution.start(await this.prepareVolumesInput(projectId, dto));
    const fingerprint = this.volumesFingerprint(dto);
    const existing = await this.execution.findReplay(projectId, 'generateVolumes', dto.requestKey, fingerprint);
    if (existing) return existing;
    let input: Awaited<ReturnType<PlanningGenerationService['prepareVolumesInput']>>;
    try {
      input = await this.prepareVolumesInput(projectId, dto);
    } catch (error) {
      const replay = await this.execution.findReplay(projectId, 'generateVolumes', dto.requestKey, fingerprint);
      if (replay) return replay;
      throw error;
    }
    return this.execution.start(input, dto.requestKey, fingerprint);
  }

  async previewVolumes(projectId: string, dto: GenerateVolumesDto) {
    this.validateVolumesInput(dto);
    return (await this.prepareVolumesInput(projectId, dto)).context;
  }

  async generateChapterPlans(projectId: string, dto: GenerateChapterPlansDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateChapterPlans(projectId: string, dto: GenerateChapterPlansDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateChapterPlans(projectId: string, dto: GenerateChapterPlansDto, streaming = false) {
    this.validateChapterPlansInput(dto);
    if (!streaming) return this.execution.execute(await this.prepareChapterPlansInput(projectId, dto));
    if (dto.requestKey === undefined) return this.execution.start(await this.prepareChapterPlansInput(projectId, dto));
    const fingerprint = this.chapterPlansFingerprint(dto);
    const existing = await this.execution.findReplay(projectId, 'generateChapterPlans', dto.requestKey, fingerprint);
    if (existing) return existing;
    let input: Awaited<ReturnType<PlanningGenerationService['prepareChapterPlansInput']>>;
    try {
      input = await this.prepareChapterPlansInput(projectId, dto);
    } catch (error) {
      const replay = await this.execution.findReplay(projectId, 'generateChapterPlans', dto.requestKey, fingerprint);
      if (replay) return replay;
      throw error;
    }
    return this.execution.start(input, dto.requestKey, fingerprint);
  }

  async previewChapterPlans(projectId: string, dto: GenerateChapterPlansDto) {
    this.validateChapterPlansInput(dto);
    return (await this.prepareChapterPlansInput(projectId, dto)).context;
  }

  async generateChapterPlan(projectId: string, dto: GenerateChapterPlanDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateChapterPlan(projectId: string, dto: GenerateChapterPlanDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateChapterPlan(projectId: string, dto: GenerateChapterPlanDto, streaming = false) {
    this.validateChapterPlanInput(dto);
    if (!streaming) return this.execution.execute(await this.prepareChapterPlanInput(projectId, dto));
    if (dto.requestKey === undefined) return this.execution.start(await this.prepareChapterPlanInput(projectId, dto));
    const fingerprint = this.chapterPlanFingerprint(dto);
    const existing = await this.execution.findReplay(projectId, 'generateChapterPlan', dto.requestKey, fingerprint);
    if (existing) return existing;
    let input: Awaited<ReturnType<PlanningGenerationService['prepareChapterPlanInput']>>;
    try {
      input = await this.prepareChapterPlanInput(projectId, dto);
    } catch (error) {
      const replay = await this.execution.findReplay(projectId, 'generateChapterPlan', dto.requestKey, fingerprint);
      if (replay) return replay;
      throw error;
    }
    return this.execution.start(input, dto.requestKey, fingerprint);
  }

  async previewChapterPlan(projectId: string, dto: GenerateChapterPlanDto) {
    this.validateChapterPlanInput(dto);
    return (await this.prepareChapterPlanInput(projectId, dto)).context;
  }

  private validateVolumesInput(dto: GenerateVolumesDto) {
    validateWrite(dto, fields('instruction feedback sourceDraftId providerId model requestKey', {
      count: 'integer',
      selectedDraftIds: 'strings',
      previousChapterCount: 'integer',
      temperature: 'number',
    }), false);
    const count = dto.count ?? 3;
    if (count < 1 || count > 6) throw new BadRequestException('count must be between 1 and 6');
    this.validateCommon(dto);
  }

  private validateChapterPlansInput(dto: GenerateChapterPlansDto) {
    validateWrite(dto, fields('volumeId instruction feedback sourceDraftId providerId model requestKey', {
      count: 'integer',
      selectedDraftIds: 'strings',
      previousChapterCount: 'integer',
      temperature: 'number',
    }), false);
    const count = dto.count ?? 5;
    if (count < 1 || count > 12) throw new BadRequestException('count must be between 1 and 12');
    this.validateCommon(dto);
  }

  private validateChapterPlanInput(dto: GenerateChapterPlanDto) {
    validateWrite(dto, fields('planId instruction feedback sourceDraftId providerId model requestKey', {
      selectedDraftIds: 'strings',
      previousChapterCount: 'integer',
      temperature: 'number',
    }), false);
    if (!this.trim(dto.planId)) throw new BadRequestException('planId is required');
    this.validateCommon(dto);
  }

  private validateCommon(dto: { feedback?: string; sourceDraftId?: string; temperature?: number }) {
    if (dto.feedback !== undefined && this.trim(dto.feedback) && !this.trim(dto.sourceDraftId)) {
      throw new BadRequestException('feedback requires sourceDraftId');
    }
    if (dto.temperature !== undefined && (dto.temperature < 0 || dto.temperature > 2)) {
      throw new BadRequestException('temperature must be between 0 and 2');
    }
  }

  private volumesFingerprint(dto: GenerateVolumesDto) {
    return generationRequestHash({
      intent: 'volumes',
      count: dto.count ?? 3,
      instruction: this.trim(dto.instruction) ?? null,
      feedback: this.trim(dto.feedback) ?? null,
      sourceDraftId: this.trim(dto.sourceDraftId) ?? null,
      selectedDraftIds: [...new Set((dto.selectedDraftIds ?? []).map((id) => id.trim()).filter(Boolean))].sort(),
      previousChapterCount: dto.previousChapterCount ?? 3,
      providerId: this.trim(dto.providerId) ?? null,
      model: this.trim(dto.model) ?? null,
      temperature: dto.temperature ?? null,
    });
  }

  private chapterPlansFingerprint(dto: GenerateChapterPlansDto) {
    return generationRequestHash({
      intent: 'chapter_plans',
      volumeId: this.trim(dto.volumeId) ?? null,
      count: dto.count ?? 5,
      instruction: this.trim(dto.instruction) ?? null,
      feedback: this.trim(dto.feedback) ?? null,
      sourceDraftId: this.trim(dto.sourceDraftId) ?? null,
      selectedDraftIds: [...new Set((dto.selectedDraftIds ?? []).map((id) => id.trim()).filter(Boolean))].sort(),
      previousChapterCount: dto.previousChapterCount ?? 3,
      providerId: this.trim(dto.providerId) ?? null,
      model: this.trim(dto.model) ?? null,
      temperature: dto.temperature ?? null,
    });
  }

  private chapterPlanFingerprint(dto: GenerateChapterPlanDto) {
    return generationRequestHash({
      intent: 'chapter_plan',
      planId: this.trim(dto.planId),
      instruction: this.trim(dto.instruction) ?? null,
      feedback: this.trim(dto.feedback) ?? null,
      sourceDraftId: this.trim(dto.sourceDraftId) ?? null,
      selectedDraftIds: [...new Set((dto.selectedDraftIds ?? []).map((id) => id.trim()).filter(Boolean))].sort(),
      previousChapterCount: dto.previousChapterCount ?? 3,
      providerId: this.trim(dto.providerId) ?? null,
      model: this.trim(dto.model) ?? null,
      temperature: dto.temperature ?? null,
    });
  }

  private async resolveSourceDraft(projectId: string, sourceDraftId: string | undefined, expectedTargetType: string, expectedTargetId: string) {
    const id = this.trim(sourceDraftId);
    if (!id) return undefined;
    const draft = await this.drafts.getDraft(projectId, id);
    if (draft.status !== 'pending') {
      throw new ConflictException('来源草案已不再处于待审状态，请刷新后重试');
    }
    if (draft.targetType !== expectedTargetType || draft.targetId !== expectedTargetId) {
      throw new BadRequestException('sourceDraftId 与当前规划目标不匹配');
    }
    return draft;
  }

  private async prepareVolumesInput(projectId: string, dto: GenerateVolumesDto) {
    const count = dto.count ?? 3;
    const instruction = this.trim(dto.instruction);
    const feedback = this.trim(dto.feedback);
    const sourceDraft = await this.resolveSourceDraft(projectId, dto.sourceDraftId, 'volumes', projectId);
    const selectedDraftIds = [...new Set([...(dto.selectedDraftIds ?? []), ...(sourceDraft ? [sourceDraft.id] : [])])];

    const context = await this.contextBuilder.preview(projectId, {
      purpose: 'generate_volume',
      count,
      userGuidance: instruction,
      previousChapterCount: dto.previousChapterCount ?? 3,
      selectedDraftIds,
    });

    const sourceRefs = [...context.sourceRefs];
    const payload: Record<string, unknown> = {
      ...context.payload,
      request: {
        ...(context.payload.request as Record<string, unknown>),
        count,
        feedback: feedback ?? null,
      },
      ...(sourceDraft ? { adjustmentSource: { id: sourceDraft.id, payload: sourceDraft.payload, candidate: true } } : {}),
    };

    return {
      taskType: 'generateVolumes' as const,
      intent: 'volumes' as const,
      sourceDraftId: sourceDraft?.id,
      sourceDraftUpdatedAt: sourceDraft?.updatedAt,
      payload: payload as Prisma.InputJsonObject,
      context: { ...context, payload, sourceRefs, tokenEstimate: Math.ceil(JSON.stringify(payload).length / 4) },
      providerId: this.trim(dto.providerId),
      model: this.trim(dto.model),
      temperature: typeof dto.temperature === 'number' ? dto.temperature : 0.72,
      maxTokens: 3600,
      messages: volumesMessages(payload),
      sourceDrafts: sourceDraft ? [{ id: sourceDraft.id, updatedAt: sourceDraft.updatedAt, supersede: true }] : [],
      parse: (text: string) => {
        const parsed = parseVolumesOutput(text, payload);
        return {
          ...parsed,
          metadata: { ...parsed.metadata, sourceRefs: sourceRefs as unknown as Prisma.InputJsonArray },
        };
      },
    };
  }

  private async prepareChapterPlansInput(projectId: string, dto: GenerateChapterPlansDto) {
    const volumeId = this.trim(dto.volumeId);
    const targetId = volumeId ?? projectId;
    const count = dto.count ?? 5;
    const instruction = this.trim(dto.instruction);
    const feedback = this.trim(dto.feedback);
    const sourceDraft = await this.resolveSourceDraft(projectId, dto.sourceDraftId, 'chapter_plans', targetId);
    const selectedDraftIds = [...new Set([...(dto.selectedDraftIds ?? []), ...(sourceDraft ? [sourceDraft.id] : [])])];

    const context = await this.contextBuilder.preview(projectId, {
      purpose: 'generate_chapter_plan',
      volumeId,
      count,
      userGuidance: instruction,
      previousChapterCount: dto.previousChapterCount ?? 3,
      selectedDraftIds,
    });

    const sourceRefs = [...context.sourceRefs];
    const payload: Record<string, unknown> = {
      ...context.payload,
      request: {
        ...(context.payload.request as Record<string, unknown>),
        volumeId: volumeId ?? null,
        count,
        feedback: feedback ?? null,
      },
      ...(sourceDraft ? { adjustmentSource: { id: sourceDraft.id, payload: sourceDraft.payload, candidate: true } } : {}),
    };

    return {
      taskType: 'generateChapterPlans' as const,
      intent: 'chapter_plans' as const,
      volumeId,
      sourceDraftId: sourceDraft?.id,
      sourceDraftUpdatedAt: sourceDraft?.updatedAt,
      payload: payload as Prisma.InputJsonObject,
      context: { ...context, payload, sourceRefs, tokenEstimate: Math.ceil(JSON.stringify(payload).length / 4) },
      providerId: this.trim(dto.providerId),
      model: this.trim(dto.model),
      temperature: typeof dto.temperature === 'number' ? dto.temperature : 0.72,
      maxTokens: Math.min(6000, Math.max(3200, count * 520)),
      messages: chapterPlansMessages(payload),
      sourceDrafts: sourceDraft ? [{ id: sourceDraft.id, updatedAt: sourceDraft.updatedAt, supersede: true }] : [],
      parse: (text: string) => {
        const parsed = parseChapterPlansOutput(text, payload);
        return {
          ...parsed,
          metadata: { ...parsed.metadata, sourceRefs: sourceRefs as unknown as Prisma.InputJsonArray },
        };
      },
    };
  }

  private async prepareChapterPlanInput(projectId: string, dto: GenerateChapterPlanDto) {
    const planId = this.trim(dto.planId)!;
    const instruction = this.trim(dto.instruction);
    const feedback = this.trim(dto.feedback);
    const sourceDraft = await this.resolveSourceDraft(projectId, dto.sourceDraftId, 'chapter_plan', planId);
    const selectedDraftIds = [...new Set([...(dto.selectedDraftIds ?? []), ...(sourceDraft ? [sourceDraft.id] : [])])];

    const context = await this.contextBuilder.preview(projectId, {
      purpose: 'generate_chapter_plan',
      planId,
      userGuidance: instruction,
      previousChapterCount: dto.previousChapterCount ?? 3,
      selectedDraftIds,
    });

    const sourceRefs = [...context.sourceRefs];
    const payload: Record<string, unknown> = {
      ...context.payload,
      request: {
        ...(context.payload.request as Record<string, unknown>),
        planId,
        feedback: feedback ?? null,
      },
      ...(sourceDraft ? { adjustmentSource: { id: sourceDraft.id, payload: sourceDraft.payload, candidate: true } } : {}),
    };

    return {
      taskType: 'generateChapterPlan' as const,
      intent: 'chapter_plan' as const,
      planId,
      sourceDraftId: sourceDraft?.id,
      sourceDraftUpdatedAt: sourceDraft?.updatedAt,
      payload: payload as Prisma.InputJsonObject,
      context: { ...context, payload, sourceRefs, tokenEstimate: Math.ceil(JSON.stringify(payload).length / 4) },
      providerId: this.trim(dto.providerId),
      model: this.trim(dto.model),
      temperature: typeof dto.temperature === 'number' ? dto.temperature : 0.65,
      maxTokens: 2800,
      messages: chapterPlanMessages(payload),
      sourceDrafts: sourceDraft ? [{ id: sourceDraft.id, updatedAt: sourceDraft.updatedAt, supersede: true }] : [],
      parse: (text: string) => {
        const parsed = parseChapterPlanOutput(text, payload);
        return {
          ...parsed,
          metadata: { ...parsed.metadata, sourceRefs: sourceRefs as unknown as Prisma.InputJsonArray },
        };
      },
    };
  }

  private trim(value: unknown) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
  }
}
