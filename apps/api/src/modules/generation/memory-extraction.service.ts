import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { ChaptersService } from '../chapters/chapters.service';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { extractMemoryMessages } from '../prompts/memory.prompts';
import { generationRequestHash } from './generation-input';
import { extractNarrativeAnchor, generationFingerprint, prepareGenerationExecution, runGenerationPipeline, trimGenerationText, validateCommonGenerationInput } from './generation-pipeline.helper';
import { BaseGenerationInputDto } from './generation.types';
import { parseMemoryExtractionOutput } from './memory-extraction-output';
import { TracedGenerationExecutionService, type TracedExecution } from './traced-generation-execution.service';

export class MemoryExtractionDto extends BaseGenerationInputDto {
  chapterId!: string;
  sceneId?: string;
  sourceDraftId?: string;
}

type MemoryContext = NonNullable<TracedExecution['context']>;
type Proposal = Awaited<ReturnType<AiDraftsService['getPendingMemoryProposals']>>[number];
type ExtractionSource = { sourceType: string; id: string; contentHash: string };

@Injectable()
export class MemoryExtractionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MemoryExtractionService.name);
  private readonly inflight = new Set<string>();
  private unregister?: () => void;
  private destroyed = false;

  constructor(
    private readonly contextBuilder: ContextBuilderService,
    private readonly drafts: AiDraftsService,
    private readonly execution: TracedGenerationExecutionService,
    private readonly prisma: PrismaService,
    private readonly chapters: ChaptersService,
  ) {}

  onModuleInit() {
    this.destroyed = false;
    this.unregister = this.chapters.registerSummaryConfirmedCallback((projectId, chapterId) => this.triggerIfIdle(projectId, chapterId));
  }

  onModuleDestroy() {
    this.destroyed = true;
    this.unregister?.();
    this.unregister = undefined;
    this.inflight.clear();
  }

  extract(projectId: string, dto: MemoryExtractionDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  extract(projectId: string, dto: MemoryExtractionDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  extract(projectId: string, dto: MemoryExtractionDto, streaming: boolean): ReturnType<TracedGenerationExecutionService['execute']> | ReturnType<TracedGenerationExecutionService['start']>;
  async extract(projectId: string, raw: MemoryExtractionDto, streaming = false) {
    const dto = this.normalize(raw);
    return runGenerationPipeline(this.execution, projectId, 'extractFacts', dto, streaming, this.fingerprint(dto),
      () => this.prepare(projectId, dto));
  }

  async preview(projectId: string, raw: MemoryExtractionDto) {
    const dto = this.normalize(raw);
    return runGenerationPipeline(this.execution, projectId, 'extractFacts', dto, 'preview', this.fingerprint(dto),
      () => this.prepare(projectId, dto));
  }

  /** Persistent request-key locking is authoritative; this set only coalesces local preparation. */
  async triggerIfIdle(projectId: string, chapterId: string): Promise<void> {
    const localKey = JSON.stringify([projectId, chapterId]);
    if (this.destroyed || this.inflight.has(localKey)) return;
    this.inflight.add(localKey);
    try {
      const dto = this.normalize({ chapterId });
      const active = await this.prisma.generationTask.findFirst({
        // Saving is a progress phase; its persisted GenerationTask stays running.
        where: { projectId, chapterId: dto.chapterId, type: 'extractFacts', status: { in: ['pending', 'running'] } },
      });
      if (active) return;
      const context = await this.buildContext(projectId, dto);
      const source = this.extractionSource(context);
      const pending = await this.drafts.getPendingMemoryProposals(projectId, dto.chapterId);
      if (pending.some(row => {
        if (!this.isPendingTarget(row, projectId, dto.chapterId)) return false;
        const stored = (row.generationMetadata as Record<string, unknown> | null)?.extractionSource;
        if (stored) return generationRequestHash(stored) === generationRequestHash(source);
        const payload = row.payload as Record<string, unknown> | null;
        return source.sourceType === 'chapter_version' && payload?.chapterId === dto.chapterId
          && payload.sceneId == null && payload.sourceVersionId === source.id;
      })) return;
      // Content hashing also distinguishes edits to the same summary/version ID.
      // A completed task is replayed even after its proposal is discarded; manual
      // extraction remains available, while a new source produces a new key.
      const requestKey = `memory-extraction:${generationRequestHash({ projectId, chapterId: dto.chapterId, source })}`;
      const fingerprint = generationFingerprint(dto, { chapterId: dto.chapterId, sceneId: null, sourceDraftId: null, source, temperature: 0.25 });
      const replay = await this.execution.findReplay(projectId, 'extractFacts', requestKey, fingerprint);
      if (replay || this.destroyed) return;
      const input = await this.prepare(projectId, dto, context, pending);
      if (!this.destroyed) await this.execution.start(input, requestKey, fingerprint);
    } catch (error) {
      this.logger.warn(`Memory extraction could not start for chapter ${chapterId}: ${error instanceof Error ? error.message : 'unknown error'}`);
    } finally {
      this.inflight.delete(localKey);
    }
  }

  private normalize(raw: MemoryExtractionDto): MemoryExtractionDto {
    validateCommonGenerationInput(raw, { chapterId: 'nonNullString', sceneId: 'nonNullString', sourceDraftId: 'nonNullString' });
    const chapterId = trimGenerationText(raw.chapterId);
    if (!chapterId) throw new BadRequestException('chapterId is required');
    for (const key of ['sceneId', 'sourceDraftId', 'requestKey'] as const) {
      if (raw[key] !== undefined && !trimGenerationText(raw[key])) throw new BadRequestException(`${key} must be a non-empty string`);
    }
    if (raw.requestKey !== undefined && raw.requestKey.length > 200) throw new BadRequestException('requestKey must be at most 200 characters');
    if (raw.selectedDraftIds?.some(id => !id.trim())) throw new BadRequestException('selectedDraftIds must contain non-empty IDs');
    return {
      ...raw, chapterId, sceneId: trimGenerationText(raw.sceneId), sourceDraftId: trimGenerationText(raw.sourceDraftId),
      selectedDraftIds: raw.selectedDraftIds ? [...new Set(raw.selectedDraftIds.map(id => id.trim()))] : undefined,
    };
  }

  private fingerprint(dto: MemoryExtractionDto) {
    return generationFingerprint(dto, {
      chapterId: dto.chapterId, sceneId: dto.sceneId ?? null, sourceDraftId: dto.sourceDraftId ?? null, temperature: dto.temperature ?? 0.25,
    });
  }

  private isPendingTarget(row: Proposal, projectId: string, chapterId: string) {
    return row.projectId === projectId && row.deletedAt === null && row.status === 'pending'
      && row.targetType === 'memory_proposal' && row.targetId === chapterId && row.draftType === 'extractFacts';
  }

  private buildContext(projectId: string, dto: MemoryExtractionDto) {
    return this.contextBuilder.preview(projectId, {
      purpose: 'extract_memory', chapterId: dto.chapterId, ...(dto.sceneId ? { sceneId: dto.sceneId } : {}),
      userGuidance: trimGenerationText(dto.instruction),
      selectedDraftIds: [...new Set([...(dto.selectedDraftIds ?? []), ...(dto.sourceDraftId ? [dto.sourceDraftId] : [])])],
    });
  }

  private extractionSource(context: MemoryContext): ExtractionSource {
    const source = context.payload.source as Record<string, unknown> | undefined;
    if (!source || typeof source.id !== 'string' || !source.id.trim()
      || typeof source.sourceType !== 'string' || typeof source.content !== 'string' || !source.content.trim()) {
      throw new BadRequestException('extract_memory requires current source text or confirmed summary');
    }
    return { sourceType: source.sourceType, id: source.id, contentHash: generationRequestHash(source.content) };
  }

  private async prepare(projectId: string, dto: MemoryExtractionDto, built?: MemoryContext, rows?: Proposal[]) {
    const proposals = rows ?? await this.drafts.getPendingMemoryProposals(projectId, dto.chapterId, dto.sourceDraftId ? [dto.sourceDraftId] : []);
    const explicit = dto.sourceDraftId ? proposals.find(row => row.id === dto.sourceDraftId) : undefined;
    if (dto.sourceDraftId) {
      if (!explicit || explicit.projectId !== projectId || explicit.deletedAt) throw new NotFoundException('sourceDraftId not found in project');
      if (explicit.status !== 'pending') throw new ConflictException('sourceDraftId must be pending');
      if (!this.isPendingTarget(explicit, projectId, dto.chapterId)) throw new BadRequestException('sourceDraftId does not match memory extraction chapter');
    }
    const pending = proposals.filter(row => this.isPendingTarget(row, projectId, dto.chapterId));
    const sources = explicit ? [explicit, ...pending.filter(row => row.id !== explicit.id)] : pending;
    const context = built ?? await this.buildContext(projectId, dto);
    if (context.projectId !== projectId || context.payload.chapterId !== dto.chapterId
      || (context.payload.sceneId ?? null) !== (dto.sceneId ?? null)) throw new BadRequestException('memory extraction context scope does not match target');
    const source = this.extractionSource(context);
    const payload = {
      ...context.payload, request: {
        ...(context.payload.request as Record<string, unknown>), feedback: trimGenerationText(dto.feedback) ?? null,
        sourceDraftIds: sources.map(row => row.id),
      },
      ...(explicit ? { adjustmentSource: { id: explicit.id, payload: explicit.payload, candidate: true } } : {}),
    };
    return prepareGenerationExecution(dto, context, payload, {
      taskType: 'extractFacts', intent: 'extract_memory', chapterId: dto.chapterId, sceneId: dto.sceneId,
      maxTokens: 4500, messages: extractMemoryMessages(payload),
      toolExecution: {
        profileKey: 'memory.extract',
        ...extractNarrativeAnchor(context.payload),
      },
      parse: text => {
        const output = parseMemoryExtractionOutput(text, payload);
        return { ...output, metadata: {
          ...output.metadata, extractionSource: source, sourceVersionId: context.payload.sourceVersionId ?? null,
          sceneId: dto.sceneId ?? null, sourceDraftIds: sources.map(row => row.id),
        } };
      },
    }, 0.25, sources.map(row => ({ id: row.id, updatedAt: row.updatedAt, targetType: row.targetType, supersede: true })),
    explicit ?? sources[0] ?? null);
  }
}
