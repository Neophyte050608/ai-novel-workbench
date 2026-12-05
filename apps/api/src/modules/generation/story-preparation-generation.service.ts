import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { storyEntityMessages } from '../prompts/story-entity.prompts';
import { TracedGenerationExecutionService } from './traced-generation-execution.service';
import { fields, validateWrite } from '../../common/validation/write-input';
import { parseStoryPreparationOutput } from './story-preparation-output';
import { generationRequestHash } from './generation-input';

export type StoryEntityKind = 'characters' | 'locations';

const maxTokens = 3200;
export class GenerateStoryEntitiesDto {
  kind!: 'characters' | 'locations';
  mode?: 'cast' | 'prepare' | 'add' | 'complete' | 'classify' | 'extract';
  castDraftId?: string;
  selectedCastKeys?: string[];
  newCount?: number;
  targetIds?: string[];
  chapterId?: string;
  sceneId?: string;
  sourceType?: 'planning' | 'manuscript';
  count?: number;
  instruction?: string;
  selectedDraftIds?: string[];
  providerId?: string;
  model?: string;
  temperature?: number;
  feedback?: string;
  sourceDraftIds?: string[];
  selectedCharacterIds?: string[];
  selectedLocationIds?: string[];
  requestKey?: string;
}

@Injectable()
export class StoryPreparationGenerationService {
  constructor(
    private readonly contextBuilder: ContextBuilderService,
    private readonly execution: TracedGenerationExecutionService,
  ) {}

  async generate(projectId: string, dto: GenerateStoryEntitiesDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generate(projectId: string, dto: GenerateStoryEntitiesDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generate(projectId: string, dto: GenerateStoryEntitiesDto, streaming = false) {
    this.validateInput(dto);
    if (!streaming) return this.execution.execute(await this.prepareInput(projectId, dto));
    if (dto.requestKey === undefined) return this.execution.start(await this.prepareInput(projectId, dto));
    const fingerprint = this.requestFingerprint(dto);
    const existing = await this.execution.findStoryReplay(projectId, dto.requestKey, fingerprint);
    if (existing) return existing;
    let input: Awaited<ReturnType<StoryPreparationGenerationService['prepareInput']>>;
    try {
      input = await this.prepareInput(projectId, dto);
    } catch (error) {
      // A concurrent start can finish and supersede selected sources during preparation.
      const replay = await this.execution.findStoryReplay(projectId, dto.requestKey, fingerprint);
      if (replay) return replay;
      throw error;
    }
    return this.execution.start(input, dto.requestKey, fingerprint);
  }

  async preview(projectId: string, dto: GenerateStoryEntitiesDto) {
    this.validateInput(dto);
    return (await this.prepareInput(projectId, dto)).context;
  }

  private validateInput(dto: GenerateStoryEntitiesDto) {
    validateWrite(dto, fields('mode castDraftId chapterId sceneId sourceType instruction providerId model feedback', {
      kind: 'nonNullString', requestKey: 'nonNullString', count: 'integer', newCount: 'integer',
      selectedCastKeys: 'strings', targetIds: 'strings', selectedDraftIds: 'strings', sourceDraftIds: 'strings',
      selectedCharacterIds: 'strings', selectedLocationIds: 'strings', temperature: 'number',
    }));
  }

  private requestFingerprint(dto: GenerateStoryEntitiesDto) {
    return generationRequestHash({
      kind: dto.kind,
      mode: dto.mode ?? 'add',
      count: dto.count ?? 1,
      newCount: dto.newCount ?? 0,
      temperature: dto.temperature ?? 0.8,
      castDraftId: dto.castDraftId ?? null,
      chapterId: dto.chapterId ?? null,
      sceneId: dto.sceneId ?? null,
      sourceType: dto.sourceType ?? null,
      instruction: this.trim(dto.instruction) ?? null,
      feedback: this.trim(dto.feedback) ?? null,
      providerId: this.trim(dto.providerId) ?? null,
      model: this.trim(dto.model) ?? null,
      selectedDraftIds: dto.selectedDraftIds ?? [],
      selectedCharacterIds: dto.selectedCharacterIds ?? [],
      selectedLocationIds: dto.selectedLocationIds ?? [],
      selectedCastKeys: dto.selectedCastKeys ?? [],
      sourceDraftIds: dto.sourceDraftIds ?? [],
      targetIds: dto.targetIds ?? [],
    });
  }

  private async prepareInput(projectId: string, dto: GenerateStoryEntitiesDto) {
    const kind = this.normalizeKind(dto.kind);
    const mode = dto.mode ?? 'add';
    if (!['cast', 'prepare', 'add', 'complete', 'classify', 'extract'].includes(mode)) throw new BadRequestException('invalid story preparation mode');
    if (['cast', 'prepare', 'classify'].includes(mode) && kind !== 'characters') throw new BadRequestException('该动作仅适用于人物');
    if (['complete', 'classify'].includes(mode) && (!dto.targetIds?.length || dto.targetIds.length > 10 || new Set(dto.targetIds).size !== dto.targetIds.length)) throw new BadRequestException('请选择 1 到 10 项不同资料');
    if (dto.newCount !== undefined && (!Number.isInteger(dto.newCount) || dto.newCount < 0 || dto.newCount > 10)) throw new BadRequestException('额外新增数量须为 0 到 10');
    if (dto.sourceDraftIds?.length && !['add', 'complete', 'classify'].includes(mode)) throw new BadRequestException('该动作不支持调整已有建议');
    const sources = await this.contextBuilder.getStoryFeedbackSources(projectId, dto.sourceDraftIds ?? [], kind);
    if (sources.length && !this.trim(dto.feedback)) throw new BadRequestException('feedback is required when adjusting suggestions');
    const relationshipFeedback = mode === 'add' && kind === 'characters' && sources.length > 0
      && sources.every((source) => source.targetType === 'story_relationship');
    const details = await this.contextBuilder.storyPreparationDetails(projectId, { ...dto, mode });
    const count = mode === 'prepare' ? (details.requiredCharacters?.length ?? 0) + (dto.newCount ?? 0) : dto.count ?? 1;
    if (!Number.isInteger(count) || count < (relationshipFeedback ? 0 : 1) || count > 10) throw new BadRequestException('count must be an integer between 1 and 10');
    const instruction = this.trim(dto.instruction);
    if (dto.temperature !== undefined && (dto.temperature < 0 || dto.temperature > 2)) throw new BadRequestException('temperature must be between 0 and 2');
    const context = await this.contextBuilder.preview(projectId, {
      purpose: kind === 'characters' ? 'generate_characters' : 'generate_locations',
      userGuidance: instruction,
      count,
      selectedDraftIds: [...new Set([...(dto.selectedDraftIds ?? []), ...(dto.sourceDraftIds ?? [])])],
      selectedCharacterIds: dto.selectedCharacterIds,
      selectedLocationIds: dto.selectedLocationIds,
    });
    if (sources.some((source) => Boolean(source.targetId) !== ['complete', 'classify'].includes(mode)
      || (source.targetId && (!dto.targetIds?.includes(source.targetId)
        || (source.generationMetadata as Record<string, unknown> | null)?.mode !== mode
        || source.targetType !== (mode === 'classify' ? 'story_relationship' : kind === 'characters' ? 'story_character' : 'story_location'))))) {
      throw new BadRequestException('调整建议与本轮修订目标不一致');
    }
    const identityRequirements = sources.filter((source) => source.targetType === 'story_character').flatMap((source) => {
      const metadata = source.generationMetadata as Record<string, any> | null;
      const payload = source.payload as Record<string, unknown>;
      const identity = metadata?.requiredIdentity ?? (metadata?.mode === 'prepare' && payload.castKey ? {
        name: payload.name, aliases: payload.aliases, roleType: payload.roleType, castKey: payload.castKey,
      } : undefined);
      return identity ? [{ key: payload.key, ...identity }] : [];
    });
    const sourceRefs = [...context.sourceRefs];
    if (details.catalogSource) sourceRefs.push({ type: 'generated_draft', id: details.catalogSource.id });
    if (details.sourceMaterial) sourceRefs.push({ type: details.sourceMaterial.type, id: details.sourceMaterial.id });
    for (const target of details.completionTargets ?? []) sourceRefs.push({ type: kind === 'characters' ? 'character' : 'location', id: target.targetId });
    for (const target of details.relationshipTargets ?? []) sourceRefs.push({ type: 'relationship', id: target.targetId });
    const payload = {
      ...context.payload,
      ...details,
      identityRequirements,
      request: { ...(context.payload.request as Record<string, unknown>), kind, mode, count, newCount: dto.newCount ?? 0, feedback: this.trim(dto.feedback) ?? null },
      adjustmentSources: sources.map((source) => ({ id: source.id, payload: source.payload, candidate: true })),
      selectedDrafts: (context.payload.selectedDrafts as Record<string, unknown>[] ?? []).map((draft) => {
        const source = sources.find((item) => item.id === draft.id);
        return source ? { ...draft, payload: source.payload } : draft;
      }),
    };
    const input = {
      taskType: 'generateStoryEntities' as const,
      payload: payload as Prisma.InputJsonObject,
      context: { ...context, payload, sourceRefs, tokenEstimate: Math.ceil(JSON.stringify(payload).length / 4) },
      intent: 'story_entities' as const,
      providerId: this.trim(dto.providerId),
      model: this.trim(dto.model),
      temperature: typeof dto.temperature === 'number' ? dto.temperature : 0.8,
      maxTokens: Math.max(maxTokens, (['complete', 'classify'].includes(mode) ? dto.targetIds!.length : count) * 1300),
      messages: storyEntityMessages(payload),
      sourceDrafts: [...sources.map((source) => ({ id: source.id, updatedAt: source.updatedAt })),
        ...(details.catalogSource ? [{ id: details.catalogSource.id, updatedAt: new Date(details.catalogSource.updatedAt), supersede: false }] : [])],
      parse: (text: string) => parseStoryPreparationOutput(text, payload).map((output) => ({
        ...output, metadata: { ...output.metadata, sourceRefs: sourceRefs as unknown as Prisma.InputJsonArray },
      })),
    };
    return input;
  }

  private normalizeKind(value: unknown) {
    if (value === 'characters' || value === 'locations') return value;
    throw new BadRequestException('kind must be characters or locations');
  }

  private trim(value: unknown) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
  }
}
