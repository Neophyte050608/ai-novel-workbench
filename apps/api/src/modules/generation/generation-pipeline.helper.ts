import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { fields, validateWrite } from '../../common/validation/write-input';
import { generationRequestHash } from './generation-input';
import type { BaseGenerationInputDto, GenerateStoryEntitiesDto, GenerationDraftOutput, GenerationTaskType } from './generation.types';
import type { TracedExecution, TracedGenerationExecutionService } from './traced-generation-execution.service';

export const trimGenerationText = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined;

export function validateCommonGenerationInput(
  dto: BaseGenerationInputDto,
  extra: Parameters<typeof fields>[1] = {},
  options: { strict?: boolean; previous?: boolean; feedbackSource?: boolean; temperature?: boolean } = {},
) {
  validateWrite(dto, fields('instruction feedback providerId model', {
    selectedDraftIds: 'strings', temperature: 'number', requestKey: 'nonNullString', ...extra,
  }), options.strict ?? true);
  if (options.temperature !== false && dto.temperature !== undefined && (dto.temperature < 0 || dto.temperature > 2)) {
    throw new BadRequestException('temperature must be between 0 and 2');
  }
  const input = dto as BaseGenerationInputDto & { previousChapterCount?: number; sourceDraftId?: string };
  if (options.previous && input.previousChapterCount !== undefined && (input.previousChapterCount < 0 || input.previousChapterCount > 5)) {
    throw new BadRequestException('previousChapterCount must be between 0 and 5');
  }
  if (options.feedbackSource && trimGenerationText(dto.feedback) && !trimGenerationText(input.sourceDraftId)) {
    throw new BadRequestException('feedback requires sourceDraftId');
  }
}

export function generationFingerprint(dto: BaseGenerationInputDto, extra: Record<string, unknown>, normalizeSelected = false) {
  return generationRequestHash({
    instruction: trimGenerationText(dto.instruction) ?? null,
    feedback: trimGenerationText(dto.feedback) ?? null,
    providerId: trimGenerationText(dto.providerId) ?? null,
    model: trimGenerationText(dto.model) ?? null,
    selectedDraftIds: normalizeSelected
      ? [...new Set((dto.selectedDraftIds ?? []).map((id) => id.trim()).filter(Boolean))].sort()
      : dto.selectedDraftIds ?? [],
    temperature: dto.temperature ?? null,
    ...extra,
  });
}

export function storyPreparationFingerprint(dto: GenerateStoryEntitiesDto) {
  return generationFingerprint(dto, {
    kind: dto.kind, mode: dto.mode ?? 'add', count: dto.count ?? 1, newCount: dto.newCount ?? 0,
    temperature: dto.temperature ?? 0.8, castDraftId: dto.castDraftId ?? null,
    chapterId: dto.chapterId ?? null, sceneId: dto.sceneId ?? null, sourceType: dto.sourceType ?? null,
    selectedCharacterIds: dto.selectedCharacterIds ?? [], selectedLocationIds: dto.selectedLocationIds ?? [],
    selectedCastKeys: dto.selectedCastKeys ?? [], sourceDraftIds: dto.sourceDraftIds ?? [], targetIds: dto.targetIds ?? [],
  });
}

export async function resolveSourceDraftsBatch(
  drafts: AiDraftsService, projectId: string, rawIds: string[],
  target: { types: readonly string[]; id: string; planning?: boolean },
) {
  const ids = [...new Set(rawIds.map(trimGenerationText).filter((id): id is string => Boolean(id)))];
  if (!ids.length) return [];
  const rows = await drafts.getSourceDraftsBatch(projectId, ids);
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => {
    const draft = byId.get(id);
    if (!draft || draft.projectId !== projectId || draft.deletedAt) throw new NotFoundException(`GeneratedDraft ${id} not found in project ${projectId}`);
    if (draft.status !== 'pending') throw new ConflictException(target.planning
      ? '来源草案已不再处于待审状态，请刷新后重试' : '只能基于待审阅的草案按反馈重新生成');
    if (!target.types.includes(draft.targetType) || draft.targetId !== target.id) {
      throw new BadRequestException(target.planning ? 'sourceDraftId 与当前规划目标不匹配' : '所选来源草案与当前生成目标不匹配');
    }
    return draft;
  });
}

export function runGenerationPipeline(
  execution: TracedGenerationExecutionService, projectId: string,
  taskType: Exclude<GenerationTaskType, 'generateProjectProfile'>, dto: BaseGenerationInputDto,
  mode: 'preview', fingerprint: string, prepare: () => Promise<TracedExecution>,
): Promise<TracedExecution['context']>;
export function runGenerationPipeline(
  execution: TracedGenerationExecutionService, projectId: string,
  taskType: Exclude<GenerationTaskType, 'generateProjectProfile'>, dto: BaseGenerationInputDto,
  mode: boolean, fingerprint: string, prepare: () => Promise<TracedExecution>,
): ReturnType<TracedGenerationExecutionService['execute']> | ReturnType<TracedGenerationExecutionService['start']>;
export async function runGenerationPipeline(
  execution: TracedGenerationExecutionService, projectId: string,
  taskType: Exclude<GenerationTaskType, 'generateProjectProfile'>, dto: BaseGenerationInputDto,
  mode: boolean | 'preview', fingerprint: string, prepare: () => Promise<TracedExecution>,
) {
  if (mode === 'preview') return (await prepare()).context;
  if (!mode) return execution.execute(await prepare());
  if (dto.requestKey === undefined) return execution.start(await prepare());
  const replay = () => taskType === 'generateStoryEntities'
    ? execution.findStoryReplay(projectId, dto.requestKey!, fingerprint)
    : execution.findReplay(projectId, taskType, dto.requestKey!, fingerprint);
  const existing = await replay();
  if (existing) return existing;
  let input: TracedExecution;
  try {
    input = await prepare();
  } catch (error) {
    const existing = await replay();
    if (existing) return existing;
    throw error;
  }
  return execution.start(input, dto.requestKey, fingerprint);
}

export function prepareGenerationExecution(
  dto: BaseGenerationInputDto,
  context: NonNullable<TracedExecution['context']>,
  payload: Record<string, unknown>,
  spec: Pick<TracedExecution, 'taskType' | 'intent' | 'maxTokens' | 'messages' | 'parse'> & Partial<Pick<TracedExecution, 'chapterId' | 'sceneId' | 'volumeId' | 'planId'>>,
  temperature: number,
  sources: { id: string; updatedAt: Date; targetType?: string; supersede?: boolean }[],
  primarySource: { id: string; updatedAt: Date } | null = sources[0],
): TracedExecution {
  const withRefs = (output: GenerationDraftOutput): GenerationDraftOutput => ({
    ...output, metadata: { ...output.metadata, sourceRefs: context.sourceRefs as unknown as Prisma.InputJsonArray },
  });
  return {
    ...spec, payload: payload as Prisma.InputJsonObject,
    context: { ...context, payload, tokenEstimate: Math.ceil(JSON.stringify(payload).length / 4) },
    sourceDraftId: primarySource?.id, sourceDraftUpdatedAt: primarySource?.updatedAt,
    providerId: trimGenerationText(dto.providerId), model: trimGenerationText(dto.model),
    temperature: dto.temperature ?? temperature, sourceDrafts: sources,
    parse: (text) => {
      const output = spec.parse(text);
      return Array.isArray(output) ? output.map(withRefs) : withRefs(output);
    },
  };
}
