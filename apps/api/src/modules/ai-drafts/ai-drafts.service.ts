import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { GeneratedDraftStatus, Prisma, type GenerationTask, type GenerationTaskAttempt } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ChaptersService } from '../chapters/chapters.service';
import { ScenesService } from '../scenes/scenes.service';
import { ApplyAiDraftDto } from './dto/apply-ai-draft.dto';
import { CreateAiDraftDto } from './dto/create-ai-draft.dto';
import { RegenerateAiDraftDto } from './dto/regenerate-ai-draft.dto';
import { UpdateAiDraftDto } from './dto/update-ai-draft.dto';
import { buildProjectProfileProjectUpdatePayload, sanitizeProjectProfilePayload } from './project-profile-payload';
import { fields, validateWrite, writeSchemas } from '../../common/validation/write-input';
import { lockChapter, lockDraft, lockProject, lockScene } from '../../infrastructure/prisma/row-lock';
import { GenerationReferencesService, sceneTaskTargets, type SceneTaskType } from '../generation/generation-references.service';
import type { GenerationOutput } from '../generation/generation.contracts';

type DraftListQuery = { targetType?: string; targetId?: string; status?: string };
type JsonRecord = Record<string, unknown>;
type TxClient = Omit<PrismaService, '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'>;

const draftStatuses = new Set<string>(Object.values(GeneratedDraftStatus));
const supportedApplyTargets = new Set(['chapter_version', 'scene_version', 'scene_plan', 'chapter_summary', 'project_profile']);

function assertNonEmptyBody(dto: object | undefined) {
  if (!dto || Object.keys(dto).length === 0) throw new BadRequestException('request body cannot be empty');
}

function trimOptional(value: string | null | undefined) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function requiredTrimmed(value: unknown, field: string) {
  if (typeof value !== 'string' || value.trim().length === 0) throw new BadRequestException(`${field} is required`);
  return value.trim();
}

function jsonObject(value: unknown, field = 'payload'): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException(`${field} must be an object`);
  return value as JsonRecord;
}

function optionalStringFromPayload(payload: JsonRecord, field: string) {
  const value = payload[field];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function nullableStringFromPayload(payload: JsonRecord, field: string) {
  const value = payload[field];
  return typeof value === 'string' ? value.trim() || null : undefined;
}

@Injectable()
export class AiDraftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chaptersService: ChaptersService = new ChaptersService(prisma),
    private readonly scenesService: ScenesService = new ScenesService(prisma),
    private readonly generationReferences: GenerationReferencesService = new GenerationReferencesService(prisma),
  ) {}

  listTaskDrafts(projectId: string, taskId: string) {
    return this.prisma.generatedDraft.findMany({ where: { projectId, sourceTaskId: taskId }, orderBy: [{ createdAt: 'asc' }, { outputIndex: 'asc' }] });
  }

  auditPage(projectId: string, after?: string) {
    return this.prisma.generatedDraft.findMany({ where: { projectId, ...(after ? { id: { gt: after } } : {}) }, orderBy: { id: 'asc' }, take: 100 });
  }

  async getHistoricalDraft(projectId: string, id: string) {
    const draft = await this.prisma.generatedDraft.findFirst({ where: { id, projectId } });
    if (!draft) throw new NotFoundException('historical draft not found in project');
    return draft;
  }

  async listDrafts(projectId: string, query: DraftListQuery = {}) {
    await this.ensureProject(projectId);
    const status = query.status ? this.normalizeStatus(query.status) : undefined;
    return this.prisma.generatedDraft.findMany({
      where: {
        projectId,
        deletedAt: null,
        targetType: query.targetType?.trim() || undefined,
        targetId: query.targetId?.trim() || undefined,
        status,
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async createDraft(projectId: string, dto: CreateAiDraftDto, generationMetadata?: Prisma.InputJsonObject) {
    validateWrite(dto, writeSchemas.draft);
    assertNonEmptyBody(dto);
    await this.ensureProject(projectId);
    await this.ensurePreviousDraftBoundary(projectId, dto.previousDraftId);
    await this.ensureSourceTaskBoundary(projectId, dto.sourceTaskId);
    if (dto.sourceTaskId) {
      const task = await this.generationReferences.task(projectId, dto.sourceTaskId);
      if (task.sceneId || task.inputFrozenAt) throw new BadRequestException('standard generated drafts must be created by generation completion');
    }

    return this.prisma.generatedDraft.create({
      data: {
        projectId,
        targetType: requiredTrimmed(dto.targetType, 'targetType'),
        targetId: trimOptional(dto.targetId),
        draftType: requiredTrimmed(dto.draftType, 'draftType'),
        payload: jsonObject(dto.payload) as Prisma.InputJsonValue,
        textPreview: trimOptional(dto.textPreview),
        sourceTaskId: trimOptional(dto.sourceTaskId),
        feedback: trimOptional(dto.feedback),
        previousDraftId: trimOptional(dto.previousDraftId),
        status: GeneratedDraftStatus.pending,
        generationMetadata,
      },
    });
  }

  async getDraft(projectId: string, draftId: string) {
    await this.ensureProject(projectId);
    const draft = await this.prisma.generatedDraft.findFirst({ where: { id: draftId.trim(), projectId, deletedAt: null } });
    if (!draft) throw new NotFoundException(`GeneratedDraft ${draftId} not found in project ${projectId}`);
    return draft;
  }

  async updateDraft(projectId: string, draftId: string, dto: UpdateAiDraftDto) {
    validateWrite(dto, writeSchemas.draftUpdate, false);
    assertNonEmptyBody(dto);
    const data: Prisma.GeneratedDraftUpdateInput = {};
    if (Object.prototype.hasOwnProperty.call(dto, 'payload')) data.payload = jsonObject(dto.payload) as Prisma.InputJsonValue;
    if (Object.prototype.hasOwnProperty.call(dto, 'textPreview')) data.textPreview = trimOptional(dto.textPreview);
    if (Object.prototype.hasOwnProperty.call(dto, 'feedback')) data.feedback = trimOptional(dto.feedback);
    if (Object.keys(data).length === 0) throw new BadRequestException('request body must include at least one writable field');
    return this.changePendingDraft(projectId, draftId, (client, draft) => {
      if (dto.payload !== undefined) this.assertProfileRevisionScope(draft, dto.payload);
      return client.generatedDraft.update({ where: { id: draft.id }, data });
    });
  }

  async discardDraft(projectId: string, draftId: string) {
    return this.changePendingDraft(projectId, draftId, (client, draft) => client.generatedDraft.update({
      where: { id: draft.id },
      data: { status: GeneratedDraftStatus.discarded, discardedAt: new Date() },
    }));
  }

  async applyDraft(projectId: string, draftId: string, dto: ApplyAiDraftDto = {}) {
    validateWrite(dto, fields('', { activate: 'boolean' }));
    return this.changePendingDraft(projectId, draftId, async (client, draft) => {
      if (draft.sourceAttemptId) {
        const references = this.generationReferences.withClient(client);
        await references.validateDraftSource(projectId, draft);
        const task = await references.task(projectId, draft.sourceTaskId!);
        await references.target(projectId, task.chapterId!, task.sceneId!);
      }
      if (!supportedApplyTargets.has(draft.targetType)) throw new BadRequestException(`Applying targetType ${draft.targetType} is not supported in AI Draft P1`);
      const applied = await this.applyToTarget(client, draft, dto);
      return client.generatedDraft.update({
        where: { id: draft.id },
        data: {
          status: GeneratedDraftStatus.applied,
          appliedTargetType: applied.type,
          appliedTargetId: applied.id,
          appliedAt: new Date(),
        },
      });
    });
  }

  async regenerateDraft(projectId: string, draftId: string, dto: RegenerateAiDraftDto = {}) {
    validateWrite(dto, fields('feedback'));
    return this.changePendingDraft(projectId, draftId, async (client, draft) => {
      if (draft.sourceAttemptId) throw new BadRequestException('standard generation feedback requires a new generation task');
      const metadata = draft.generationMetadata;
      if (draft.targetType === 'project_profile' && metadata && typeof metadata === 'object' && !Array.isArray(metadata) && ['revise', 'reimagine'].includes(String(metadata.intent))) {
        throw new BadRequestException('profile revision feedback requires the scoped revision endpoint');
      }
      const feedback = dto.feedback?.trim() || draft.feedback?.trim() || null;
      if (!feedback) throw new BadRequestException('feedback is required to create a regenerated mock draft');
      await client.generatedDraft.update({
        where: { id: draft.id },
        data: { status: GeneratedDraftStatus.superseded, supersededAt: new Date(), feedback },
      });
      return client.generatedDraft.create({
        data: {
          projectId,
          targetType: draft.targetType,
          targetId: draft.targetId,
          draftType: draft.draftType,
          payload: draft.payload as Prisma.InputJsonValue,
          textPreview: `基于反馈创建新草稿（P1 mock，未调用 AI）：${feedback}`,
          sourceTaskId: draft.sourceTaskId,
          feedback,
          previousDraftId: draft.id,
          status: GeneratedDraftStatus.pending,
        },
      });
    });
  }

  private async changePendingDraft<T>(projectId: string, draftId: string, change: (client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>) => Promise<T>): Promise<T> {
    const normalizedId = requiredTrimmed(draftId, 'draftId');
    return this.prisma.$transaction(async (tx) => {
      const first = await this.getDraft(projectId, normalizedId);
      await lockProject(tx, projectId, first.targetType === 'project_profile');
      if (first.targetId && ['scene_plan', 'scene_version'].includes(first.targetType)) {
        const scene = await this.scenesService.withClient(tx).getHistoricalScene(projectId, first.targetId);
        if (scene) {
          await lockChapter(tx, projectId, scene.chapterId);
          await lockScene(tx, projectId, scene.id);
        }
      } else if (first.targetId && ['chapter_version', 'chapter_summary'].includes(first.targetType)) {
        await lockChapter(tx, projectId, first.targetId, true);
      }
      await lockDraft(tx, projectId, normalizedId);
      const scoped = new AiDraftsService(tx as unknown as PrismaService);
      const draft = await scoped.getPendingDraft(projectId, normalizedId);
      return change(tx as unknown as TxClient, draft);
    });
  }

  /** Called only inside the Task-locked completion transaction; no HTTP DTO accepts these source fields. */
  async createGenerationOutputs(client: Prisma.TransactionClient, task: GenerationTask, attempt: GenerationTaskAttempt, outputs: GenerationOutput[]) {
    const type = task.type as SceneTaskType;
    let supersession = 'none';
    if (task.sourceDraftId) {
      await lockDraft(client, task.projectId, task.sourceDraftId);
      const source = await client.generatedDraft.findFirst({ where: { id: task.sourceDraftId, projectId: task.projectId } });
      if (source && !source.deletedAt && source.status === 'pending' && source.updatedAt.getTime() === task.sourceDraftUpdatedAt?.getTime()) {
        await client.generatedDraft.update({ where: { id: source.id }, data: { status: 'superseded', supersededAt: new Date() } });
        supersession = 'superseded';
      } else supersession = 'source_changed';
    }
    const results = [];
    for (const [outputIndex, output] of outputs.entries()) {
      const source = { sourceTaskId: task.id, sourceAttemptId: attempt.id, outputIndex, targetType: sceneTaskTargets[type], targetId: task.sceneId };
      await this.generationReferences.withClient(client).validateDraftSource(task.projectId, source, true);
      if (!output.payload || typeof output.payload !== 'object' || Array.isArray(output.payload)) throw new BadRequestException('generated payload must be an object');
      if (type === 'generateScene' && (typeof output.payload.content !== 'string' || !output.payload.content.trim())) throw new BadRequestException('scene body requires content');
      results.push(await client.generatedDraft.create({ data: {
        projectId: task.projectId, ...source, draftType: type, payload: output.payload, textPreview: output.textPreview,
        previousDraftId: task.sourceDraftId, generationMetadata: { supersession }, status: 'pending',
      } }));
    }
    return results;
  }

  private async applyToTarget(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>, dto: ApplyAiDraftDto) {
    if (draft.targetType === 'chapter_version') return this.applyChapterVersion(client, draft, dto);
    if (draft.targetType === 'scene_version') return this.applySceneVersion(client, draft, dto);
    if (draft.targetType === 'scene_plan') return this.applyScenePlan(client, draft, dto);
    if (draft.targetType === 'chapter_summary') return this.applyChapterSummary(client, draft);
    if (draft.targetType === 'project_profile') return this.applyProjectProfile(client, draft);
    throw new BadRequestException(`Applying targetType ${draft.targetType} is not supported in AI Draft P1`);
  }

  private async applyChapterVersion(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>, dto: ApplyAiDraftDto) {
    const chapter = await this.ensureChapterBoundary(client, draft.projectId, draft.targetId, 'chapter_version targetId');
    const payload = jsonObject(draft.payload);
    const content = requiredTrimmed(payload.content, 'payload.content');
    const service = this.chaptersService.withClient(client);
    const version = await service.createVersion(draft.projectId, chapter.id, { content, source: 'ai', changeSummary: optionalStringFromPayload(payload, 'changeSummary') ?? draft.textPreview ?? 'applied from AI draft' });
    if (dto.activate === true) await service.activateVersion(draft.projectId, chapter.id, version.id);
    return { type: 'chapter_version', id: version.id };
  }

  private async applySceneVersion(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>, dto: ApplyAiDraftDto) {
    const scene = await this.ensureSceneBoundary(client, draft.projectId, draft.targetId, 'scene_version targetId');
    const payload = jsonObject(draft.payload);
    const content = requiredTrimmed(payload.content, 'payload.content');
    const service = this.scenesService.withClient(client);
    const version = await service.createGeneratedVersion(draft.projectId, scene.id, {
        content,
        source: 'ai',
        sourceType: 'generated_draft',
        sourceId: draft.id,
        wordCount: typeof payload.wordCount === 'number' ? payload.wordCount : this.countWords(content),
        changeSummary: optionalStringFromPayload(payload, 'changeSummary') ?? draft.textPreview ?? 'applied from AI draft',
        basedOnVersionId: nullableStringFromPayload(payload, 'basedOnVersionId') ?? undefined,
    }, draft.id);
    if (dto.activate === true) await service.activateVersion(draft.projectId, scene.id, version.id);
    return { type: 'scene_version', id: version.id };
  }

  private async applyScenePlan(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>, dto: ApplyAiDraftDto) {
    const scene = await this.ensureSceneBoundary(client, draft.projectId, draft.targetId, 'scene_plan targetId');
    const payload = jsonObject(draft.payload);
    const service = this.scenesService.withClient(client);
    const plan = await service.createGeneratedPlan(draft.projectId, scene.id, {
        chapterPlanId: nullableStringFromPayload(payload, 'chapterPlanId') ?? undefined,
        title: nullableStringFromPayload(payload, 'title') ?? undefined,
        goal: nullableStringFromPayload(payload, 'goal') ?? undefined,
        outline: nullableStringFromPayload(payload, 'outline') ?? undefined,
        conflict: nullableStringFromPayload(payload, 'conflict') ?? undefined,
        choice: nullableStringFromPayload(payload, 'choice') ?? undefined,
        consequence: nullableStringFromPayload(payload, 'consequence') ?? undefined,
        readerPromise: nullableStringFromPayload(payload, 'readerPromise') ?? undefined,
        readerPayoff: nullableStringFromPayload(payload, 'readerPayoff') ?? undefined,
        nextHook: nullableStringFromPayload(payload, 'nextHook') ?? undefined,
        constraints: (payload.constraints && typeof payload.constraints === 'object' ? payload.constraints : undefined) as Prisma.InputJsonValue | undefined,
        orderIndex: typeof payload.orderIndex === 'number' ? payload.orderIndex : undefined,
        sourceType: 'generated_draft',
        sourceId: draft.id,
    }, draft.id);
    if (dto.activate === true) await service.activatePlan(draft.projectId, scene.id, plan.id);
    return { type: 'scene_plan', id: plan.id };
  }

  private async applyChapterSummary(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>) {
    const chapter = await this.ensureChapterBoundary(client, draft.projectId, draft.targetId, 'chapter_summary targetId');
    const payload = jsonObject(draft.payload);
    const summary = requiredTrimmed(payload.summary, 'payload.summary');
    const row = await this.chaptersService.withClient(client).createSummary(draft.projectId, chapter.id, {
        chapterVersionId: nullableStringFromPayload(payload, 'chapterVersionId') ?? undefined,
        summary,
        keyEvents: payload.keyEvents as Prisma.InputJsonValue | undefined,
        characterChanges: payload.characterChanges as Prisma.InputJsonValue | undefined,
        newFacts: payload.newFacts as Prisma.InputJsonValue | undefined,
        createdBy: 'ai_draft',
        sourceType: 'generated_draft',
        sourceId: draft.id,
    });
    return { type: 'chapter_summary', id: row.id };
  }

  private async applyProjectProfile(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>) {
    if (draft.targetId && draft.targetId !== draft.projectId) {
      throw new BadRequestException('project_profile targetId must match projectId');
    }
    this.assertProfileRevisionScope(draft, draft.payload);
    const data = buildProjectProfileProjectUpdatePayload(sanitizeProjectProfilePayload(jsonObject(draft.payload), { requireWritableField: true }));
    if (Object.keys(data).length === 0) throw new BadRequestException('payload must include at least one writable project profile field');
    const project = await client.project.findFirst({ where: { id: draft.projectId, deletedAt: null } });
    if (!project) throw new NotFoundException(`Project ${draft.projectId} not found`);
    await client.project.update({ where: { id: draft.projectId }, data });
    return { type: 'project_profile', id: draft.projectId };
  }

  private assertProfileRevisionScope(draft: { targetType: string; generationMetadata: Prisma.JsonValue | null }, payload: unknown) {
    if (draft.targetType !== 'project_profile') return;
    const metadata = draft.generationMetadata;
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata) || !['revise', 'reimagine'].includes(String(metadata.intent))) return;
    const allowed = Array.isArray(metadata.fieldKeys) ? metadata.fieldKeys : [];
    const values = jsonObject(payload);
    if (Object.keys(values).some((key) => !allowed.includes(key))) throw new BadRequestException('profile revision contains unselected fields');
    for (const [key, value] of Object.entries(values)) {
      if (value === null && (!Array.isArray(metadata.clearFieldKeys) || !metadata.clearFieldKeys.includes(key))) throw new BadRequestException('profile field clear was not requested');
      if (value !== null && (key === 'estimatedChapters' || key === 'wordsPerChapter'
        ? typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0
        : typeof value !== 'string')) throw new BadRequestException(`profile revision field ${key} has invalid type`);
    }
  }

  private async getPendingDraft(projectId: string, draftId: string) {
    const draft = await this.getDraft(projectId, draftId);
    if (draft.status !== GeneratedDraftStatus.pending) throw new BadRequestException(`GeneratedDraft ${draftId} is ${draft.status}; only pending drafts can be changed`);
    return draft;
  }

  private async ensureProject(projectId: string) {
    const project = await this.prisma.project.findFirst({ where: { id: projectId, deletedAt: null } });
    if (!project) throw new NotFoundException(`Project ${projectId} not found`);
    return project;
  }

  private async ensurePreviousDraftBoundary(projectId: string, previousDraftId?: string | null) {
    const normalized = trimOptional(previousDraftId);
    if (!normalized) return;
    await this.getDraft(projectId, normalized);
  }

  private async ensureSourceTaskBoundary(projectId: string, sourceTaskId?: string | null) {
    const normalized = trimOptional(sourceTaskId);
    if (!normalized) return;
    const task = await this.prisma.generationTask.findFirst({ where: { id: normalized, projectId } });
    if (!task) throw new BadRequestException(`sourceTaskId ${normalized} does not belong to project ${projectId}`);
  }

  private async ensureChapterBoundary(client: TxClient, projectId: string, chapterId: string | null, label: string) {
    const id = requiredTrimmed(chapterId, label);
    const chapter = await client.chapter.findFirst({ where: { id, projectId, deletedAt: null } });
    if (!chapter) throw new BadRequestException(`${label} ${id} does not belong to project ${projectId}`);
    return chapter;
  }

  private async ensureSceneBoundary(client: TxClient, projectId: string, sceneId: string | null, label: string) {
    const id = requiredTrimmed(sceneId, label);
    const scene = await client.scene.findFirst({ where: { id, projectId, deletedAt: null } });
    if (!scene) throw new BadRequestException(`${label} ${id} does not belong to project ${projectId}`);
    await this.ensureChapterBoundary(client, projectId, scene.chapterId, `${label} chapterId`);
    return scene;
  }

  private normalizeStatus(status: string) {
    const normalized = status.trim();
    if (!draftStatuses.has(normalized)) throw new BadRequestException(`Unsupported draft status: ${status}`);
    return normalized as GeneratedDraftStatus;
  }

  private countWords(content: string) {
    const compact = content.replace(/\s+/g, '');
    return compact.length;
  }
}
