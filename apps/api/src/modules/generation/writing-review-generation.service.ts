import { BadRequestException, Injectable } from '@nestjs/common';
import type { WritingCraftConfig } from '@ai-novel/shared-types';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { normalizeExcludedMemoryIds } from '../context-builder/dto/build-context.dto';
import { writingReviewMessages } from '../prompts/writing-review.prompts';
import { GenerateWritingReviewDto } from './dto/generate-writing-review.dto';
import {
  extractNarrativeAnchor,
  generationFingerprint,
  prepareGenerationExecution,
  runGenerationPipeline,
  trimGenerationText,
  validateCommonGenerationInput,
} from './generation-pipeline.helper';
import { TracedGenerationExecutionService } from './traced-generation-execution.service';
import { parseWritingReviewOutput } from './writing-review-output';
import { runDeterministicWritingPrecheck } from './writing-review-precheck';

export { GenerateWritingReviewDto } from './dto/generate-writing-review.dto';

const DEFAULT_WRITING_REVIEW_TEMPERATURE = 0.25;
const DEFAULT_WRITING_REVIEW_MAX_TOKENS = 4000;

type PendingReviewDraft = Awaited<ReturnType<AiDraftsService['listDrafts']>>[number];

@Injectable()
export class WritingReviewGenerationService {
  constructor(
    private readonly contextBuilder: ContextBuilderService,
    private readonly drafts: AiDraftsService,
    private readonly execution: TracedGenerationExecutionService,
  ) {}

  review(projectId: string, dto: GenerateWritingReviewDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  review(projectId: string, dto: GenerateWritingReviewDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  review(
    projectId: string,
    dto: GenerateWritingReviewDto,
    streaming: boolean,
  ): ReturnType<TracedGenerationExecutionService['execute']> | ReturnType<TracedGenerationExecutionService['start']>;
  async review(projectId: string, raw: GenerateWritingReviewDto, streaming = false) {
    const dto = this.normalize(raw);
    return runGenerationPipeline(
      this.execution,
      projectId,
      'reviewWriting',
      dto,
      streaming,
      this.fingerprint(dto),
      () => this.prepare(projectId, dto),
    );
  }

  async preview(projectId: string, raw: GenerateWritingReviewDto) {
    const dto = this.normalize(raw);
    return runGenerationPipeline(
      this.execution,
      projectId,
      'reviewWriting',
      dto,
      'preview',
      this.fingerprint(dto),
      () => this.prepare(projectId, dto),
    );
  }

  private normalize(raw: GenerateWritingReviewDto): GenerateWritingReviewDto {
    validateCommonGenerationInput(raw, {
      chapterId: 'nonNullString',
      sceneId: 'nonNullString',
      excludedMemoryIds: 'strings',
      targetWordCount: 'integer',
    });
    const chapterId = trimGenerationText(raw.chapterId);
    if (!chapterId) throw new BadRequestException('chapterId is required');
    for (const key of ['sceneId', 'requestKey'] as const) {
      if (raw[key] !== undefined && !trimGenerationText(raw[key])) {
        throw new BadRequestException(`${key} must be a non-empty string`);
      }
    }
    if (raw.requestKey !== undefined && raw.requestKey.length > 200) {
      throw new BadRequestException('requestKey must be at most 200 characters');
    }
    if (raw.selectedDraftIds?.some((id) => !id.trim())) {
      throw new BadRequestException('selectedDraftIds must contain non-empty IDs');
    }
    if (raw.targetWordCount !== undefined && raw.targetWordCount <= 0) {
      throw new BadRequestException('targetWordCount must be a positive integer');
    }
    const excludedMemoryIds = normalizeExcludedMemoryIds(raw.excludedMemoryIds);
    return {
      ...raw,
      chapterId,
      sceneId: trimGenerationText(raw.sceneId),
      excludedMemoryIds: excludedMemoryIds.length ? excludedMemoryIds : undefined,
      selectedDraftIds: raw.selectedDraftIds
        ? [...new Set(raw.selectedDraftIds.map((id) => id.trim()))]
        : undefined,
    };
  }

  private fingerprint(dto: GenerateWritingReviewDto) {
    return generationFingerprint(
      dto,
      {
        chapterId: dto.chapterId,
        sceneId: dto.sceneId ?? null,
        excludedMemoryIds: dto.excludedMemoryIds ?? [],
        targetWordCount: dto.targetWordCount ?? null,
        temperature: dto.temperature ?? DEFAULT_WRITING_REVIEW_TEMPERATURE,
      },
      true,
    );
  }

  private isPendingTarget(row: PendingReviewDraft, projectId: string, targetId: string) {
    return (
      row.projectId === projectId
      && row.deletedAt === null
      && row.status === 'pending'
      && row.targetType === 'writing_review'
      && row.targetId === targetId
      && row.draftType === 'reviewWriting'
    );
  }

  private buildContext(projectId: string, dto: GenerateWritingReviewDto) {
    return this.contextBuilder.preview(projectId, {
      purpose: 'review_writing',
      chapterId: dto.chapterId,
      ...(dto.sceneId ? { sceneId: dto.sceneId } : {}),
      userGuidance: trimGenerationText(dto.instruction),
      userInput: trimGenerationText(dto.feedback),
      ...(dto.selectedDraftIds?.length ? { selectedDraftIds: dto.selectedDraftIds } : {}),
      ...(dto.excludedMemoryIds?.length ? { excludedMemoryIds: dto.excludedMemoryIds } : {}),
    });
  }

  private async prepare(projectId: string, dto: GenerateWritingReviewDto) {
    const context = await this.buildContext(projectId, dto);
    const expectedTargetKind = dto.sceneId ? 'scene' : 'chapter';
    if (
      context.projectId !== projectId
      || context.payload.targetKind !== expectedTargetKind
      || context.payload.chapterId !== dto.chapterId
      || (context.payload.sceneId ?? null) !== (dto.sceneId ?? null)
    ) {
      throw new BadRequestException('writing review context scope does not match target');
    }

    const manuscript = context.payload.manuscript as Record<string, unknown> | undefined;
    if (!manuscript || typeof manuscript.content !== 'string' || !manuscript.content.trim()) {
      throw new BadRequestException('review_writing requires non-empty active manuscript content');
    }

    const writingCraft = context.payload.writingCraft as Partial<WritingCraftConfig> | undefined;
    const deterministicIssues = runDeterministicWritingPrecheck({
      content: manuscript.content,
      writingCraft,
      targetWordCount: dto.targetWordCount,
    });

    const targetId = dto.sceneId ?? dto.chapterId;
    const existing = await this.drafts.listDrafts(projectId, {
      targetType: 'writing_review',
      targetId,
      status: 'pending',
    });
    const pending = existing.filter((row) => this.isPendingTarget(row, projectId, targetId));

    const payload: Record<string, unknown> = {
      ...context.payload,
      request: {
        targetKind: expectedTargetKind,
        chapterId: dto.chapterId,
        sceneId: dto.sceneId ?? null,
        excludedMemoryIds: dto.excludedMemoryIds ?? [],
        targetWordCount: dto.targetWordCount ?? null,
        sourceDraftIds: pending.map((row) => row.id),
      },
    };

    return prepareGenerationExecution(
      dto,
      context,
      payload,
      {
        taskType: 'reviewWriting',
        intent: 'review_writing',
        chapterId: dto.chapterId,
        sceneId: dto.sceneId,
        maxTokens: DEFAULT_WRITING_REVIEW_MAX_TOKENS,
        messages: writingReviewMessages(payload),
        parse: (text) => parseWritingReviewOutput(text, payload, deterministicIssues),
        toolExecution: {
          profileKey: 'writing.review',
          ...extractNarrativeAnchor(context.payload),
        },
      },
      DEFAULT_WRITING_REVIEW_TEMPERATURE,
      pending.map((row) => ({
        id: row.id,
        updatedAt: row.updatedAt,
        targetType: row.targetType,
        supersede: true,
      })),
      pending[0] ?? null,
    );
  }
}
