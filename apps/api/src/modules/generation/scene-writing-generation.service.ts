import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import {
  chapterScenesMessages,
  chapterSummaryMessages,
  chapterVersionMessages,
  scenePlanMessages,
  sceneRecapMessages,
  sceneVersionMessages,
} from '../prompts/scene-writing.prompts';
import { TracedGenerationExecutionService } from './traced-generation-execution.service';
import { fields, validateWrite } from '../../common/validation/write-input';
import { generationRequestHash } from './generation-input';
import {
  parseChapterScenesOutput,
  parseChapterSummaryOutput,
  parseChapterVersionOutput,
  parseScenePlanOutput,
  parseSceneRecapOutput,
  parseSceneVersionOutput,
  type ChapterVersionGenerationMode,
  type SceneRecapScope,
} from './scene-writing-output';

export class GenerateChapterScenesDto {
  chapterId!: string;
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

export class GenerateScenePlanDto {
  chapterId?: string;
  sceneId!: string;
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

export type SceneVersionGenerationMode = 'draft' | 'polish' | 'rewrite';

export class GenerateSceneVersionDto {
  chapterId?: string;
  sceneId!: string;
  mode?: SceneVersionGenerationMode;
  targetWordCount?: number;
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

export class GenerateSceneRecapDto {
  chapterId?: string;
  sceneId!: string;
  scope?: SceneRecapScope;
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  sourceDraftIds?: string[];
  selectedDraftIds?: string[];
  providerId?: string;
  model?: string;
  temperature?: number;
  requestKey?: string;
}

export class GenerateChapterVersionDto {
  chapterId!: string;
  mode?: ChapterVersionGenerationMode;
  targetWordCount?: number;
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

export class GenerateChapterSummaryDto {
  chapterId!: string;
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
export class SceneWritingGenerationService {
  constructor(
    private readonly contextBuilder: ContextBuilderService,
    private readonly drafts: AiDraftsService,
    private readonly execution: TracedGenerationExecutionService,
  ) {}

  async generateChapterScenes(projectId: string, dto: GenerateChapterScenesDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateChapterScenes(projectId: string, dto: GenerateChapterScenesDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateChapterScenes(projectId: string, dto: GenerateChapterScenesDto, streaming = false) {
    this.validateChapterScenesInput(dto);
    if (!streaming) return this.execution.execute(await this.prepareChapterScenesInput(projectId, dto));
    if (dto.requestKey === undefined) return this.execution.start(await this.prepareChapterScenesInput(projectId, dto));
    const fingerprint = this.chapterScenesFingerprint(dto);
    const existing = await this.execution.findReplay(projectId, 'generateChapterScenes', dto.requestKey, fingerprint);
    if (existing) return existing;
    let input: Awaited<ReturnType<SceneWritingGenerationService['prepareChapterScenesInput']>>;
    try {
      input = await this.prepareChapterScenesInput(projectId, dto);
    } catch (error) {
      const replay = await this.execution.findReplay(projectId, 'generateChapterScenes', dto.requestKey, fingerprint);
      if (replay) return replay;
      throw error;
    }
    return this.execution.start(input, dto.requestKey, fingerprint);
  }

  async previewChapterScenes(projectId: string, dto: GenerateChapterScenesDto) {
    this.validateChapterScenesInput(dto);
    return (await this.prepareChapterScenesInput(projectId, dto)).context;
  }

  async generateScenePlan(projectId: string, dto: GenerateScenePlanDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateScenePlan(projectId: string, dto: GenerateScenePlanDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateScenePlan(projectId: string, dto: GenerateScenePlanDto, streaming = false) {
    this.validateScenePlanInput(dto);
    if (!streaming) return this.execution.execute(await this.prepareScenePlanInput(projectId, dto));
    if (dto.requestKey === undefined) return this.execution.start(await this.prepareScenePlanInput(projectId, dto));
    const fingerprint = this.scenePlanFingerprint(dto);
    const existing = await this.execution.findReplay(projectId, 'generateScenePlan', dto.requestKey, fingerprint);
    if (existing) return existing;
    let input: Awaited<ReturnType<SceneWritingGenerationService['prepareScenePlanInput']>>;
    try {
      input = await this.prepareScenePlanInput(projectId, dto);
    } catch (error) {
      const replay = await this.execution.findReplay(projectId, 'generateScenePlan', dto.requestKey, fingerprint);
      if (replay) return replay;
      throw error;
    }
    return this.execution.start(input, dto.requestKey, fingerprint);
  }

  async previewScenePlan(projectId: string, dto: GenerateScenePlanDto) {
    this.validateScenePlanInput(dto);
    return (await this.prepareScenePlanInput(projectId, dto)).context;
  }

  async generateSceneVersion(projectId: string, dto: GenerateSceneVersionDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateSceneVersion(projectId: string, dto: GenerateSceneVersionDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateSceneVersion(projectId: string, dto: GenerateSceneVersionDto, streaming = false) {
    this.validateSceneVersionInput(dto);
    if (!streaming) return this.execution.execute(await this.prepareSceneVersionInput(projectId, dto));
    if (dto.requestKey === undefined) return this.execution.start(await this.prepareSceneVersionInput(projectId, dto));
    const fingerprint = this.sceneVersionFingerprint(dto);
    const existing = await this.execution.findReplay(projectId, 'generateScene', dto.requestKey, fingerprint);
    if (existing) return existing;
    let input: Awaited<ReturnType<SceneWritingGenerationService['prepareSceneVersionInput']>>;
    try {
      input = await this.prepareSceneVersionInput(projectId, dto);
    } catch (error) {
      const replay = await this.execution.findReplay(projectId, 'generateScene', dto.requestKey, fingerprint);
      if (replay) return replay;
      throw error;
    }
    return this.execution.start(input, dto.requestKey, fingerprint);
  }

  async previewSceneVersion(projectId: string, dto: GenerateSceneVersionDto) {
    this.validateSceneVersionInput(dto);
    return (await this.prepareSceneVersionInput(projectId, dto)).context;
  }

  async generateSceneRecap(projectId: string, dto: GenerateSceneRecapDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateSceneRecap(projectId: string, dto: GenerateSceneRecapDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateSceneRecap(projectId: string, dto: GenerateSceneRecapDto, streaming = false) {
    this.validateSceneRecapInput(dto);
    if (!streaming) return this.execution.execute(await this.prepareSceneRecapInput(projectId, dto));
    if (dto.requestKey === undefined) return this.execution.start(await this.prepareSceneRecapInput(projectId, dto));
    const fingerprint = this.sceneRecapFingerprint(dto);
    const existing = await this.execution.findReplay(projectId, 'summarizeScene', dto.requestKey, fingerprint);
    if (existing) return existing;
    let input: Awaited<ReturnType<SceneWritingGenerationService['prepareSceneRecapInput']>>;
    try {
      input = await this.prepareSceneRecapInput(projectId, dto);
    } catch (error) {
      const replay = await this.execution.findReplay(projectId, 'summarizeScene', dto.requestKey, fingerprint);
      if (replay) return replay;
      throw error;
    }
    return this.execution.start(input, dto.requestKey, fingerprint);
  }

  async previewSceneRecap(projectId: string, dto: GenerateSceneRecapDto) {
    this.validateSceneRecapInput(dto);
    return (await this.prepareSceneRecapInput(projectId, dto)).context;
  }

  async generateChapterVersion(projectId: string, dto: GenerateChapterVersionDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateChapterVersion(projectId: string, dto: GenerateChapterVersionDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateChapterVersion(projectId: string, dto: GenerateChapterVersionDto, streaming = false) {
    this.validateChapterVersionInput(dto);
    if (!streaming) return this.execution.execute(await this.prepareChapterVersionInput(projectId, dto));
    if (dto.requestKey === undefined) return this.execution.start(await this.prepareChapterVersionInput(projectId, dto));
    const taskType = this.chapterVersionTaskType(dto.mode ?? 'transition');
    const fingerprint = this.chapterVersionFingerprint(dto);
    const existing = await this.execution.findReplay(projectId, taskType, dto.requestKey, fingerprint);
    if (existing) return existing;
    let input: Awaited<ReturnType<SceneWritingGenerationService['prepareChapterVersionInput']>>;
    try {
      input = await this.prepareChapterVersionInput(projectId, dto);
    } catch (error) {
      const replay = await this.execution.findReplay(projectId, taskType, dto.requestKey, fingerprint);
      if (replay) return replay;
      throw error;
    }
    return this.execution.start(input, dto.requestKey, fingerprint);
  }

  async previewChapterVersion(projectId: string, dto: GenerateChapterVersionDto) {
    this.validateChapterVersionInput(dto);
    return (await this.prepareChapterVersionInput(projectId, dto)).context;
  }

  async generateChapterSummary(projectId: string, dto: GenerateChapterSummaryDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateChapterSummary(projectId: string, dto: GenerateChapterSummaryDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateChapterSummary(projectId: string, dto: GenerateChapterSummaryDto, streaming = false) {
    this.validateChapterSummaryInput(dto);
    if (!streaming) return this.execution.execute(await this.prepareChapterSummaryInput(projectId, dto));
    if (dto.requestKey === undefined) return this.execution.start(await this.prepareChapterSummaryInput(projectId, dto));
    const fingerprint = this.chapterSummaryFingerprint(dto);
    const existing = await this.execution.findReplay(projectId, 'summarizeChapter', dto.requestKey, fingerprint);
    if (existing) return existing;
    let input: Awaited<ReturnType<SceneWritingGenerationService['prepareChapterSummaryInput']>>;
    try {
      input = await this.prepareChapterSummaryInput(projectId, dto);
    } catch (error) {
      const replay = await this.execution.findReplay(projectId, 'summarizeChapter', dto.requestKey, fingerprint);
      if (replay) return replay;
      throw error;
    }
    return this.execution.start(input, dto.requestKey, fingerprint);
  }

  async previewChapterSummary(projectId: string, dto: GenerateChapterSummaryDto) {
    this.validateChapterSummaryInput(dto);
    return (await this.prepareChapterSummaryInput(projectId, dto)).context;
  }

  private validateChapterScenesInput(dto: GenerateChapterScenesDto) {
    validateWrite(dto, fields('instruction feedback sourceDraftId providerId model', {
      chapterId: 'nonNullString',
      requestKey: 'nonNullString',
      count: 'integer',
      previousChapterCount: 'integer',
      selectedDraftIds: 'strings',
      temperature: 'number',
    }));
    if (!this.trim(dto.chapterId)) throw new BadRequestException('chapterId is required');
    const count = dto.count ?? 3;
    if (!Number.isInteger(count) || count < 1 || count > 6) {
      throw new BadRequestException('count must be an integer between 1 and 6');
    }
    this.validateSharedOptions(dto);
  }

  private validateScenePlanInput(dto: GenerateScenePlanDto) {
    validateWrite(dto, fields('chapterId instruction feedback sourceDraftId providerId model', {
      sceneId: 'nonNullString',
      requestKey: 'nonNullString',
      previousChapterCount: 'integer',
      selectedDraftIds: 'strings',
      temperature: 'number',
    }));
    if (!this.trim(dto.sceneId)) throw new BadRequestException('sceneId is required');
    this.validateSharedOptions(dto);
  }

  private validateSceneVersionInput(dto: GenerateSceneVersionDto) {
    validateWrite(dto, fields('chapterId mode instruction feedback sourceDraftId providerId model', {
      sceneId: 'nonNullString',
      requestKey: 'nonNullString',
      targetWordCount: 'integer',
      previousChapterCount: 'integer',
      selectedDraftIds: 'strings',
      temperature: 'number',
    }));
    if (!this.trim(dto.sceneId)) throw new BadRequestException('sceneId is required');
    const mode = dto.mode ?? 'draft';
    if (!['draft', 'polish', 'rewrite'].includes(mode)) {
      throw new BadRequestException('mode must be draft, polish, or rewrite');
    }
    if (dto.targetWordCount !== undefined && (!Number.isInteger(dto.targetWordCount) || dto.targetWordCount < 300 || dto.targetWordCount > 6000)) {
      throw new BadRequestException('targetWordCount must be an integer between 300 and 6000');
    }
    this.validateSharedOptions(dto);
  }

  private validateSceneRecapInput(dto: GenerateSceneRecapDto) {
    validateWrite(dto, fields('chapterId scope instruction feedback sourceDraftId providerId model', {
      sceneId: 'nonNullString',
      requestKey: 'nonNullString',
      sourceDraftIds: 'strings',
      selectedDraftIds: 'strings',
      temperature: 'number',
    }));
    if (!this.trim(dto.sceneId)) throw new BadRequestException('sceneId is required');
    const scope = dto.scope ?? 'both';
    if (!['both', 'summary', 'handoff'].includes(scope)) {
      throw new BadRequestException('scope must be both, summary, or handoff');
    }
    this.validateSharedOptions(dto);
  }

  private validateChapterVersionInput(dto: GenerateChapterVersionDto) {
    validateWrite(dto, fields('mode instruction feedback sourceDraftId providerId model', {
      chapterId: 'nonNullString',
      requestKey: 'nonNullString',
      targetWordCount: 'integer',
      previousChapterCount: 'integer',
      selectedDraftIds: 'strings',
      temperature: 'number',
    }));
    if (!this.trim(dto.chapterId)) throw new BadRequestException('chapterId is required');
    const mode = dto.mode ?? 'transition';
    if (!['transition', 'polish', 'rewrite', 'draft'].includes(mode)) {
      throw new BadRequestException('mode must be transition, polish, rewrite, or draft');
    }
    if (dto.targetWordCount !== undefined && (!Number.isInteger(dto.targetWordCount) || dto.targetWordCount < 500 || dto.targetWordCount > 12000)) {
      throw new BadRequestException('targetWordCount must be an integer between 500 and 12000');
    }
    this.validateSharedOptions(dto);
  }

  private validateChapterSummaryInput(dto: GenerateChapterSummaryDto) {
    validateWrite(dto, fields('instruction feedback sourceDraftId providerId model', {
      chapterId: 'nonNullString',
      requestKey: 'nonNullString',
      previousChapterCount: 'integer',
      selectedDraftIds: 'strings',
      temperature: 'number',
    }));
    if (!this.trim(dto.chapterId)) throw new BadRequestException('chapterId is required');
    this.validateSharedOptions(dto);
  }

  private validateSharedOptions(dto: { temperature?: number; previousChapterCount?: number }) {
    if (dto.temperature !== undefined && (dto.temperature < 0 || dto.temperature > 2)) {
      throw new BadRequestException('temperature must be between 0 and 2');
    }
    if (dto.previousChapterCount !== undefined && (dto.previousChapterCount < 0 || dto.previousChapterCount > 5)) {
      throw new BadRequestException('previousChapterCount must be between 0 and 5');
    }
  }

  private chapterScenesFingerprint(dto: GenerateChapterScenesDto) {
    return generationRequestHash({
      chapterId: this.trim(dto.chapterId) ?? null,
      count: dto.count ?? 3,
      instruction: this.trim(dto.instruction) ?? null,
      feedback: this.trim(dto.feedback) ?? null,
      sourceDraftId: this.trim(dto.sourceDraftId) ?? null,
      selectedDraftIds: dto.selectedDraftIds ?? [],
      previousChapterCount: dto.previousChapterCount ?? 2,
      providerId: this.trim(dto.providerId) ?? null,
      model: this.trim(dto.model) ?? null,
      temperature: dto.temperature ?? 0.7,
    });
  }

  private scenePlanFingerprint(dto: GenerateScenePlanDto) {
    return generationRequestHash({
      chapterId: this.trim(dto.chapterId) ?? null,
      sceneId: this.trim(dto.sceneId) ?? null,
      instruction: this.trim(dto.instruction) ?? null,
      feedback: this.trim(dto.feedback) ?? null,
      sourceDraftId: this.trim(dto.sourceDraftId) ?? null,
      selectedDraftIds: dto.selectedDraftIds ?? [],
      previousChapterCount: dto.previousChapterCount ?? 2,
      providerId: this.trim(dto.providerId) ?? null,
      model: this.trim(dto.model) ?? null,
      temperature: dto.temperature ?? 0.7,
    });
  }

  private sceneVersionFingerprint(dto: GenerateSceneVersionDto) {
    const mode = dto.mode ?? 'draft';
    return generationRequestHash({
      chapterId: this.trim(dto.chapterId) ?? null,
      sceneId: this.trim(dto.sceneId) ?? null,
      mode,
      targetWordCount: dto.targetWordCount ?? null,
      instruction: this.trim(dto.instruction) ?? null,
      feedback: this.trim(dto.feedback) ?? null,
      sourceDraftId: this.trim(dto.sourceDraftId) ?? null,
      selectedDraftIds: dto.selectedDraftIds ?? [],
      previousChapterCount: dto.previousChapterCount ?? 2,
      providerId: this.trim(dto.providerId) ?? null,
      model: this.trim(dto.model) ?? null,
      temperature: dto.temperature ?? (mode === 'polish' ? 0.55 : 0.78),
    });
  }

  private sceneRecapFingerprint(dto: GenerateSceneRecapDto) {
    return generationRequestHash({
      chapterId: this.trim(dto.chapterId) ?? null,
      sceneId: this.trim(dto.sceneId) ?? null,
      scope: dto.scope ?? 'both',
      instruction: this.trim(dto.instruction) ?? null,
      feedback: this.trim(dto.feedback) ?? null,
      sourceDraftId: this.trim(dto.sourceDraftId) ?? null,
      sourceDraftIds: dto.sourceDraftIds ?? [],
      selectedDraftIds: dto.selectedDraftIds ?? [],
      providerId: this.trim(dto.providerId) ?? null,
      model: this.trim(dto.model) ?? null,
      temperature: dto.temperature ?? 0.35,
    });
  }

  private chapterVersionTaskType(mode: ChapterVersionGenerationMode): 'generateChapter' | 'polishChapter' | 'rewriteChapter' {
    if (mode === 'draft') return 'generateChapter';
    if (mode === 'rewrite') return 'rewriteChapter';
    return 'polishChapter';
  }

  private chapterVersionFingerprint(dto: GenerateChapterVersionDto) {
    const mode: ChapterVersionGenerationMode = dto.mode ?? 'transition';
    return generationRequestHash({
      chapterId: this.trim(dto.chapterId) ?? null,
      mode,
      targetWordCount: dto.targetWordCount ?? null,
      instruction: this.trim(dto.instruction) ?? null,
      feedback: this.trim(dto.feedback) ?? null,
      sourceDraftId: this.trim(dto.sourceDraftId) ?? null,
      selectedDraftIds: dto.selectedDraftIds ?? [],
      previousChapterCount: dto.previousChapterCount ?? 2,
      providerId: this.trim(dto.providerId) ?? null,
      model: this.trim(dto.model) ?? null,
      temperature: dto.temperature ?? (mode === 'transition' ? 0.5 : mode === 'polish' ? 0.55 : 0.78),
    });
  }

  private chapterSummaryFingerprint(dto: GenerateChapterSummaryDto) {
    return generationRequestHash({
      chapterId: this.trim(dto.chapterId) ?? null,
      instruction: this.trim(dto.instruction) ?? null,
      feedback: this.trim(dto.feedback) ?? null,
      sourceDraftId: this.trim(dto.sourceDraftId) ?? null,
      selectedDraftIds: dto.selectedDraftIds ?? [],
      previousChapterCount: dto.previousChapterCount ?? 2,
      providerId: this.trim(dto.providerId) ?? null,
      model: this.trim(dto.model) ?? null,
      temperature: dto.temperature ?? 0.35,
    });
  }

  private async resolveSourceDraft(
    projectId: string,
    sourceDraftId: string | undefined,
    expectedTargetTypes: readonly ('chapter_scenes' | 'chapter_version' | 'chapter_summary' | 'scene_plan' | 'scene_version' | 'scene_summary' | 'scene_handoff')[],
    expectedTargetId: string,
  ) {
    const id = this.trim(sourceDraftId);
    if (!id) return undefined;
    const draft = await this.drafts.getDraft(projectId, id);
    if (draft.status !== 'pending') throw new ConflictException('只能基于待审阅的草案按反馈重新生成');
    if (!(expectedTargetTypes as readonly string[]).includes(draft.targetType) || draft.targetId !== expectedTargetId) {
      throw new BadRequestException('所选来源草案与当前生成目标不匹配');
    }
    return draft;
  }

  private async prepareChapterScenesInput(projectId: string, dto: GenerateChapterScenesDto) {
    const chapterId = this.trim(dto.chapterId)!;
    const count = dto.count ?? 3;
    const instruction = this.trim(dto.instruction);
    const feedback = this.trim(dto.feedback);
    const sourceDraft = await this.resolveSourceDraft(projectId, dto.sourceDraftId, ['chapter_scenes'], chapterId);
    const selectedDraftIds = [...new Set([...(dto.selectedDraftIds ?? []), ...(sourceDraft ? [sourceDraft.id] : [])])];

    const context = await this.contextBuilder.preview(projectId, {
      purpose: 'generate_chapter_scenes',
      chapterId,
      count,
      userGuidance: instruction,
      previousChapterCount: dto.previousChapterCount ?? 2,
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
      taskType: 'generateChapterScenes' as const,
      intent: 'chapter_scenes' as const,
      chapterId,
      sourceDraftId: sourceDraft?.id,
      sourceDraftUpdatedAt: sourceDraft?.updatedAt,
      payload: payload as Prisma.InputJsonObject,
      context: { ...context, payload, sourceRefs, tokenEstimate: Math.ceil(JSON.stringify(payload).length / 4) },
      providerId: this.trim(dto.providerId),
      model: this.trim(dto.model),
      temperature: typeof dto.temperature === 'number' ? dto.temperature : 0.7,
      maxTokens: Math.max(2800, count * 900),
      messages: chapterScenesMessages(payload),
      sourceDrafts: sourceDraft ? [{ id: sourceDraft.id, updatedAt: sourceDraft.updatedAt, supersede: true }] : [],
      parse: (text: string) => {
        const parsed = parseChapterScenesOutput(text, payload);
        return {
          ...parsed,
          metadata: { ...parsed.metadata, sourceRefs: sourceRefs as unknown as Prisma.InputJsonArray },
        };
      },
    };
  }

  private async prepareScenePlanInput(projectId: string, dto: GenerateScenePlanDto) {
    const sceneId = this.trim(dto.sceneId)!;
    const instruction = this.trim(dto.instruction);
    const feedback = this.trim(dto.feedback);
    const sourceDraft = await this.resolveSourceDraft(projectId, dto.sourceDraftId, ['scene_plan'], sceneId);
    const selectedDraftIds = [...new Set([...(dto.selectedDraftIds ?? []), ...(sourceDraft ? [sourceDraft.id] : [])])];

    const context = await this.contextBuilder.preview(projectId, {
      purpose: 'generate_scene_plan',
      chapterId: this.trim(dto.chapterId),
      sceneId,
      userGuidance: instruction,
      previousChapterCount: dto.previousChapterCount ?? 2,
      selectedDraftIds,
    });

    const sceneRecord = context.payload.scene as { chapterId?: string } | undefined;
    const chapterId = sceneRecord?.chapterId ?? this.trim(dto.chapterId);
    if (!chapterId) throw new BadRequestException('scene chapterId could not be resolved');

    const sourceRefs = [...context.sourceRefs];
    const payload: Record<string, unknown> = {
      ...context.payload,
      request: {
        ...(context.payload.request as Record<string, unknown>),
        feedback: feedback ?? null,
      },
      ...(sourceDraft ? { adjustmentSource: { id: sourceDraft.id, payload: sourceDraft.payload, candidate: true } } : {}),
    };

    return {
      taskType: 'generateScenePlan' as const,
      intent: 'scene_plan' as const,
      chapterId,
      sceneId,
      sourceDraftId: sourceDraft?.id,
      sourceDraftUpdatedAt: sourceDraft?.updatedAt,
      payload: payload as Prisma.InputJsonObject,
      context: { ...context, payload, sourceRefs, tokenEstimate: Math.ceil(JSON.stringify(payload).length / 4) },
      providerId: this.trim(dto.providerId),
      model: this.trim(dto.model),
      temperature: typeof dto.temperature === 'number' ? dto.temperature : 0.7,
      maxTokens: 2400,
      messages: scenePlanMessages(payload),
      sourceDrafts: sourceDraft ? [{ id: sourceDraft.id, updatedAt: sourceDraft.updatedAt, supersede: true }] : [],
      parse: (text: string) => {
        const parsed = parseScenePlanOutput(text, payload);
        return {
          ...parsed,
          metadata: { ...parsed.metadata, sourceRefs: sourceRefs as unknown as Prisma.InputJsonArray },
        };
      },
    };
  }

  private async prepareSceneVersionInput(projectId: string, dto: GenerateSceneVersionDto) {
    const sceneId = this.trim(dto.sceneId)!;
    const mode: SceneVersionGenerationMode = dto.mode ?? 'draft';
    const instruction = this.trim(dto.instruction);
    const feedback = this.trim(dto.feedback);
    const sourceDraft = await this.resolveSourceDraft(projectId, dto.sourceDraftId, ['scene_version'], sceneId);
    const selectedDraftIds = [...new Set([...(dto.selectedDraftIds ?? []), ...(sourceDraft ? [sourceDraft.id] : [])])];

    const context = await this.contextBuilder.preview(projectId, {
      purpose: 'generate_scene',
      chapterId: this.trim(dto.chapterId),
      sceneId,
      userGuidance: instruction,
      previousChapterCount: dto.previousChapterCount ?? 2,
      selectedDraftIds,
    });

    const sceneRecord = context.payload.scene as { chapterId?: string } | undefined;
    const chapterId = sceneRecord?.chapterId ?? this.trim(dto.chapterId);
    if (!chapterId) throw new BadRequestException('scene chapterId could not be resolved');

    const currentVersion = context.payload.currentVersion as { id?: string; content?: string } | null | undefined;
    if ((mode === 'polish' || mode === 'rewrite') && (!currentVersion || !currentVersion.content?.trim())) {
      throw new BadRequestException('当前场景尚未激活正文版本，无法润色或改写，请先使用「按计划起草」');
    }

    const projectRecord = context.payload.project as { wordsPerChapter?: number } | undefined;
    const chapterScenes = Array.isArray(context.payload.chapterScenes) ? context.payload.chapterScenes : [];
    const inferredWordCount = typeof projectRecord?.wordsPerChapter === 'number' && projectRecord.wordsPerChapter > 0
      ? Math.min(3000, Math.max(600, Math.round(projectRecord.wordsPerChapter / Math.max(chapterScenes.length, 1))))
      : 1500;
    const targetWordCount = dto.targetWordCount ?? inferredWordCount;

    const sourceRefs = [...context.sourceRefs];
    const payload: Record<string, unknown> = {
      ...context.payload,
      request: {
        ...(context.payload.request as Record<string, unknown>),
        mode,
        targetWordCount,
        feedback: feedback ?? null,
      },
      ...(sourceDraft ? { adjustmentSource: { id: sourceDraft.id, payload: sourceDraft.payload, candidate: true } } : {}),
    };

    const temperature = typeof dto.temperature === 'number' ? dto.temperature : mode === 'polish' ? 0.55 : 0.78;
    const maxTokens = Math.min(8192, Math.max(3200, Math.round(targetWordCount * 2.2)));

    return {
      taskType: 'generateScene' as const,
      intent: 'scene_version' as const,
      chapterId,
      sceneId,
      sourceDraftId: sourceDraft?.id,
      sourceDraftUpdatedAt: sourceDraft?.updatedAt,
      payload: payload as Prisma.InputJsonObject,
      context: { ...context, payload, sourceRefs, tokenEstimate: Math.ceil(JSON.stringify(payload).length / 4) },
      providerId: this.trim(dto.providerId),
      model: this.trim(dto.model),
      temperature,
      maxTokens,
      messages: sceneVersionMessages(payload),
      sourceDrafts: sourceDraft ? [{ id: sourceDraft.id, updatedAt: sourceDraft.updatedAt, supersede: true }] : [],
      parse: (text: string) => {
        const parsed = parseSceneVersionOutput(text, payload);
        return {
          ...parsed,
          metadata: { ...parsed.metadata, sourceRefs: sourceRefs as unknown as Prisma.InputJsonArray },
        };
      },
    };
  }

  private async prepareSceneRecapInput(projectId: string, dto: GenerateSceneRecapDto) {
    const sceneId = this.trim(dto.sceneId)!;
    const scope: SceneRecapScope = dto.scope ?? 'both';
    const instruction = this.trim(dto.instruction);
    const feedback = this.trim(dto.feedback);
    const expectedTypes: readonly ('scene_summary' | 'scene_handoff')[] = scope === 'summary'
      ? ['scene_summary']
      : scope === 'handoff'
        ? ['scene_handoff']
        : ['scene_summary', 'scene_handoff'];

    const rawSourceIds = [...new Set([
      ...(dto.sourceDraftId ? [dto.sourceDraftId] : []),
      ...(dto.sourceDraftIds ?? []),
    ])];
    const resolvedSourceDrafts = [];
    for (const rawId of rawSourceIds) {
      const draft = await this.resolveSourceDraft(projectId, rawId, expectedTypes, sceneId);
      if (draft) resolvedSourceDrafts.push(draft);
    }
    const primarySourceDraft = resolvedSourceDrafts[0];
    const selectedDraftIds = [...new Set([...(dto.selectedDraftIds ?? []), ...resolvedSourceDrafts.map((item) => item.id)])];

    const context = await this.contextBuilder.preview(projectId, {
      purpose: 'summarize_scene',
      chapterId: this.trim(dto.chapterId),
      sceneId,
      userGuidance: instruction,
      selectedDraftIds,
    });

    const sceneRecord = context.payload.scene as { chapterId?: string } | undefined;
    const chapterId = sceneRecord?.chapterId ?? this.trim(dto.chapterId);
    if (!chapterId) throw new BadRequestException('scene chapterId could not be resolved');

    const sourceRefs = [...context.sourceRefs];
    const payload: Record<string, unknown> = {
      ...context.payload,
      request: {
        ...(context.payload.request as Record<string, unknown>),
        scope,
        feedback: feedback ?? null,
      },
      ...(resolvedSourceDrafts.length > 0
        ? {
            adjustmentSource: resolvedSourceDrafts.map((draft) => ({
              id: draft.id,
              targetType: draft.targetType,
              payload: draft.payload,
              candidate: true,
            })),
          }
        : {}),
    };

    return {
      taskType: 'summarizeScene' as const,
      intent: 'scene_recap' as const,
      chapterId,
      sceneId,
      sourceDraftId: primarySourceDraft?.id,
      sourceDraftUpdatedAt: primarySourceDraft?.updatedAt,
      payload: payload as Prisma.InputJsonObject,
      context: { ...context, payload, sourceRefs, tokenEstimate: Math.ceil(JSON.stringify(payload).length / 4) },
      providerId: this.trim(dto.providerId),
      model: this.trim(dto.model),
      temperature: typeof dto.temperature === 'number' ? dto.temperature : 0.35,
      maxTokens: 2800,
      messages: sceneRecapMessages(payload),
      sourceDrafts: resolvedSourceDrafts.map((draft) => ({ id: draft.id, updatedAt: draft.updatedAt, supersede: true })),
      parse: (text: string) => {
        const parsedList = parseSceneRecapOutput(text, payload, scope);
        return parsedList.map((entry) => ({
          ...entry,
          metadata: { ...entry.metadata, sourceRefs: sourceRefs as unknown as Prisma.InputJsonArray },
        }));
      },
    };
  }

  private async prepareChapterVersionInput(projectId: string, dto: GenerateChapterVersionDto) {
    const chapterId = this.trim(dto.chapterId)!;
    const mode: ChapterVersionGenerationMode = dto.mode ?? 'transition';
    const instruction = this.trim(dto.instruction);
    const feedback = this.trim(dto.feedback);
    const sourceDraft = await this.resolveSourceDraft(projectId, dto.sourceDraftId, ['chapter_version'], chapterId);
    const selectedDraftIds = [...new Set([...(dto.selectedDraftIds ?? []), ...(sourceDraft ? [sourceDraft.id] : [])])];

    const context = await this.contextBuilder.preview(projectId, {
      purpose: 'generate_chapter',
      chapterId,
      userGuidance: instruction,
      previousChapterCount: dto.previousChapterCount ?? 2,
      selectedDraftIds,
    });

    const currentVersion = context.payload.currentVersion as { id?: string; content?: string; wordCount?: number } | null | undefined;
    if (mode !== 'draft' && (!currentVersion || !currentVersion.content?.trim())) {
      throw new BadRequestException('当前章节尚未激活正文版本，无法衔接、润色或改写。请先装配场景正文，或切换到「按章纲起草」');
    }

    const projectRecord = context.payload.project as { wordsPerChapter?: number } | undefined;
    const inferredWordCount = mode !== 'draft' && typeof currentVersion?.wordCount === 'number' && currentVersion.wordCount >= 500
      ? Math.min(12000, currentVersion.wordCount)
      : typeof projectRecord?.wordsPerChapter === 'number' && projectRecord.wordsPerChapter > 0
        ? Math.min(12000, Math.max(800, projectRecord.wordsPerChapter))
        : 3000;
    const targetWordCount = dto.targetWordCount ?? inferredWordCount;

    const sourceRefs = [...context.sourceRefs];
    const payload: Record<string, unknown> = {
      ...context.payload,
      request: {
        ...(context.payload.request as Record<string, unknown>),
        mode,
        targetWordCount,
        feedback: feedback ?? null,
      },
      ...(sourceDraft ? { adjustmentSource: { id: sourceDraft.id, payload: sourceDraft.payload, candidate: true } } : {}),
    };

    const taskType = this.chapterVersionTaskType(mode);
    const temperature = typeof dto.temperature === 'number' ? dto.temperature : mode === 'transition' ? 0.5 : mode === 'polish' ? 0.55 : 0.78;
    const maxTokens = Math.min(12000, Math.max(4000, Math.round(targetWordCount * 2.2)));

    return {
      taskType,
      intent: 'chapter_version' as const,
      chapterId,
      sourceDraftId: sourceDraft?.id,
      sourceDraftUpdatedAt: sourceDraft?.updatedAt,
      payload: payload as Prisma.InputJsonObject,
      context: { ...context, payload, sourceRefs, tokenEstimate: Math.ceil(JSON.stringify(payload).length / 4) },
      providerId: this.trim(dto.providerId),
      model: this.trim(dto.model),
      temperature,
      maxTokens,
      messages: chapterVersionMessages(payload),
      sourceDrafts: sourceDraft ? [{ id: sourceDraft.id, updatedAt: sourceDraft.updatedAt, supersede: true }] : [],
      parse: (text: string) => {
        const parsed = parseChapterVersionOutput(text, payload);
        return {
          ...parsed,
          metadata: { ...parsed.metadata, sourceRefs: sourceRefs as unknown as Prisma.InputJsonArray },
        };
      },
    };
  }

  private async prepareChapterSummaryInput(projectId: string, dto: GenerateChapterSummaryDto) {
    const chapterId = this.trim(dto.chapterId)!;
    const instruction = this.trim(dto.instruction);
    const feedback = this.trim(dto.feedback);
    const sourceDraft = await this.resolveSourceDraft(projectId, dto.sourceDraftId, ['chapter_summary'], chapterId);
    const selectedDraftIds = [...new Set([...(dto.selectedDraftIds ?? []), ...(sourceDraft ? [sourceDraft.id] : [])])];

    const context = await this.contextBuilder.preview(projectId, {
      purpose: 'summarize_chapter',
      chapterId,
      userGuidance: instruction,
      previousChapterCount: dto.previousChapterCount ?? 2,
      selectedDraftIds,
    });

    const sourceRefs = [...context.sourceRefs];
    const payload: Record<string, unknown> = {
      ...context.payload,
      request: {
        ...(context.payload.request as Record<string, unknown>),
        feedback: feedback ?? null,
      },
      ...(sourceDraft ? { adjustmentSource: { id: sourceDraft.id, payload: sourceDraft.payload, candidate: true } } : {}),
    };

    return {
      taskType: 'summarizeChapter' as const,
      intent: 'chapter_summary' as const,
      chapterId,
      sourceDraftId: sourceDraft?.id,
      sourceDraftUpdatedAt: sourceDraft?.updatedAt,
      payload: payload as Prisma.InputJsonObject,
      context: { ...context, payload, sourceRefs, tokenEstimate: Math.ceil(JSON.stringify(payload).length / 4) },
      providerId: this.trim(dto.providerId),
      model: this.trim(dto.model),
      temperature: typeof dto.temperature === 'number' ? dto.temperature : 0.35,
      maxTokens: 2400,
      messages: chapterSummaryMessages(payload),
      sourceDrafts: sourceDraft ? [{ id: sourceDraft.id, updatedAt: sourceDraft.updatedAt, supersede: true }] : [],
      parse: (text: string) => {
        const parsed = parseChapterSummaryOutput(text, payload);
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
