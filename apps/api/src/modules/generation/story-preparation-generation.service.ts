import { BadRequestException, Injectable } from '@nestjs/common';
import { storyEntityKinds, storyEntityRegistry } from '@ai-novel/shared-types';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { storyEntityMessages } from '../prompts/story-entity.prompts';
import { TracedGenerationExecutionService, type TracedExecution } from './traced-generation-execution.service';
import { parseStoryPreparationOutput } from './story-preparation-output';
import { GenerateStoryEntitiesDto } from './generation.types';
import { extractNarrativeAnchor, storyPreparationFingerprint, prepareGenerationExecution, runGenerationPipeline, trimGenerationText as trim, validateCommonGenerationInput } from './generation-pipeline.helper';
export { GenerateStoryEntitiesDto, type StoryEntityKind } from './generation.types';

@Injectable()
export class StoryPreparationGenerationService {
  constructor(
    private readonly contextBuilder: ContextBuilderService,
    private readonly execution: TracedGenerationExecutionService,
  ) {}

  async generate(projectId: string, dto: GenerateStoryEntitiesDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generate(projectId: string, dto: GenerateStoryEntitiesDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generate(projectId: string, dto: GenerateStoryEntitiesDto, streaming = false) {
    return this.runStoryPreparationTask(projectId, dto, streaming);
  }

  preview(projectId: string, dto: GenerateStoryEntitiesDto) {
    return this.runStoryPreparationTask(projectId, dto, 'preview');
  }

  private runStoryPreparationTask(projectId: string, dto: GenerateStoryEntitiesDto, streaming: 'preview'): Promise<TracedExecution['context']>;
  private runStoryPreparationTask(projectId: string, dto: GenerateStoryEntitiesDto, streaming: boolean): ReturnType<TracedGenerationExecutionService['execute']> | ReturnType<TracedGenerationExecutionService['start']>;
  private runStoryPreparationTask(projectId: string, dto: GenerateStoryEntitiesDto, streaming: boolean | 'preview') {
    validateCommonGenerationInput(dto, {
      mode: 'string', castDraftId: 'string', chapterId: 'string', sceneId: 'string', sourceType: 'string',
      kind: 'nonNullString', count: 'integer', newCount: 'integer',
      selectedCastKeys: 'strings', targetIds: 'strings', selectedDraftIds: 'strings', sourceDraftIds: 'strings',
      selectedCharacterIds: 'strings', selectedLocationIds: 'strings', temperature: 'number',
    }, { temperature: false });
    if (!storyEntityKinds.includes(dto.kind)) throw new BadRequestException('invalid story entity kind');
    const fingerprint = storyPreparationFingerprint(dto);
    const prepare = () => this.prepareInput(projectId, dto);
    if (streaming === 'preview') return runGenerationPipeline(this.execution, projectId, 'generateStoryEntities', dto, streaming, fingerprint, prepare);
    return runGenerationPipeline(this.execution, projectId, 'generateStoryEntities', dto, streaming, fingerprint, prepare);
  }

  private async prepareInput(projectId: string, dto: GenerateStoryEntitiesDto) {
    const kind = dto.kind;
    if (!storyEntityKinds.includes(kind)) throw new BadRequestException('invalid story entity kind');
    const spec = storyEntityRegistry[kind];
    const mode = dto.mode ?? 'add';
    if (!['cast', 'prepare', 'add', 'complete', 'classify', 'extract'].includes(mode)) throw new BadRequestException('invalid story preparation mode');
    if (['cast', 'prepare', 'classify'].includes(mode) && kind !== 'characters') throw new BadRequestException('该动作仅适用于人物');
    if (['complete', 'classify'].includes(mode) && (!dto.targetIds?.length || dto.targetIds.length > 10 || new Set(dto.targetIds).size !== dto.targetIds.length)) throw new BadRequestException('请选择 1 到 10 项不同资料');
    if (dto.newCount !== undefined && (!Number.isInteger(dto.newCount) || dto.newCount < 0 || dto.newCount > 10)) throw new BadRequestException('额外新增数量须为 0 到 10');
    if (dto.sourceDraftIds?.length && !['add', 'complete', 'classify'].includes(mode)) throw new BadRequestException('该动作不支持调整已有建议');
    const sources = await this.contextBuilder.getStoryFeedbackSources(projectId, dto.sourceDraftIds ?? [], kind);
    if (sources.length && !trim(dto.feedback)) throw new BadRequestException('feedback is required when adjusting suggestions');
    const relationshipFeedback = mode === 'add' && kind === 'characters' && sources.length > 0
      && sources.every((source) => source.targetType === 'story_relationship');
    const details = await this.contextBuilder.storyPreparationDetails(projectId, { ...dto, mode });
    const count = mode === 'prepare' ? (details.requiredCharacters?.length ?? 0) + (dto.newCount ?? 0) : dto.count ?? 1;
    if (!Number.isInteger(count) || count < (relationshipFeedback ? 0 : 1) || count > 10) throw new BadRequestException('count must be an integer between 1 and 10');
    if (dto.temperature !== undefined && (dto.temperature < 0 || dto.temperature > 2)) throw new BadRequestException('temperature must be between 0 and 2');
    const context = await this.contextBuilder.preview(projectId, {
      purpose: spec.purpose,
      userGuidance: trim(dto.instruction),
      count,
      selectedDraftIds: [...new Set([...(dto.selectedDraftIds ?? []), ...(dto.sourceDraftIds ?? [])])],
      selectedCharacterIds: dto.selectedCharacterIds,
      selectedLocationIds: dto.selectedLocationIds,
    });
    if (sources.some((source) => Boolean(source.targetId) !== ['complete', 'classify'].includes(mode)
      || (!source.targetId && source.targetType !== spec.targetType && !(kind === 'characters' && source.targetType === 'story_relationship'))
      || (kind !== 'characters' && (source.generationMetadata as Record<string, unknown> | null)?.mode !== mode)
      || (source.targetId && (!dto.targetIds?.includes(source.targetId)
        || (source.generationMetadata as Record<string, unknown> | null)?.mode !== mode
        || source.targetType !== (mode === 'classify' ? 'story_relationship' : spec.targetType))))) {
      throw new BadRequestException('调整建议与本轮修订目标不一致');
    }
    const identityRequirements = sources.filter((source) => source.targetType === 'story_character').flatMap((source) => {
      const metadata = source.generationMetadata as Record<string, unknown> | null;
      const payload = source.payload as Record<string, unknown>;
      const identity = metadata?.requiredIdentity ?? (metadata?.mode === 'prepare' && payload.castKey ? {
        name: payload.name, aliases: payload.aliases, roleType: payload.roleType, castKey: payload.castKey,
      } : undefined);
      return identity && typeof identity === 'object' ? [{ key: payload.key, ...identity }] : [];
    });
    const sourceRefs = [
      ...context.sourceRefs,
      ...(details.catalogSource ? [{ type: 'generated_draft', id: details.catalogSource.id }] : []),
      ...(details.sourceMaterial ? [{ type: details.sourceMaterial.type, id: details.sourceMaterial.id }] : []),
      ...(details.completionTargets ?? []).map((target: { targetId: string }) => ({ type: spec.kind === 'story_items' ? 'story_item' : spec.targetType.slice('story_'.length), id: target.targetId })),
      ...(details.relationshipTargets ?? []).map((target: { targetId: string }) => ({ type: 'relationship', id: target.targetId })),
    ];
    const payload = {
      ...context.payload,
      ...details,
      identityRequirements,
      request: { ...(context.payload.request as Record<string, unknown>), kind, mode, count, newCount: dto.newCount ?? 0, feedback: trim(dto.feedback) ?? null },
      adjustmentSources: sources.map((source) => ({ id: source.id, payload: source.payload, candidate: true })),
      selectedDrafts: (context.payload.selectedDrafts as Record<string, unknown>[] ?? []).map((draft) => {
        const source = sources.find((item) => item.id === draft.id);
        return source ? { ...draft, payload: source.payload } : draft;
      }),
    };
    const itemCount = ['complete', 'classify'].includes(mode) ? dto.targetIds!.length : count;
    return prepareGenerationExecution(dto, { ...context, sourceRefs }, payload, {
      taskType: 'generateStoryEntities', intent: 'story_entities',
      maxTokens: Math.min(12000, Math.max(6000, itemCount * 1600)),
      messages: storyEntityMessages(payload),
      parse: (text) => parseStoryPreparationOutput(text, payload),
      toolExecution: {
        profileKey: mode === 'extract' ? 'story_entities.extract' : 'story_entities.build',
        ...extractNarrativeAnchor(payload),
      },
    }, 0.8, [
      ...sources.map((source) => ({ id: source.id, updatedAt: source.updatedAt })),
      ...(details.catalogSource ? [{ id: details.catalogSource.id, updatedAt: new Date(details.catalogSource.updatedAt), supersede: false }] : []),
    ], null);
  }
}
