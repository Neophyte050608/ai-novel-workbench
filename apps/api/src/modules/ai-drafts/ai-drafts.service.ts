import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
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
import { lockChapter, lockChapterPlan, lockDraft, lockProject, lockScene } from '../../infrastructure/prisma/row-lock';
import { GenerationReferencesService } from '../generation-references/generation-references.service';
import { sceneTaskTargets, type GenerationOutput, type SceneTaskType } from '../generation-references/generation.contracts';
import { ProjectsService } from '../projects/projects.service';
import { CreateProjectDto } from '../projects/dto/create-project.dto';
import { characterRoleOptions } from '@ai-novel/shared-types';
import { CharactersService } from '../characters/characters.service';
import { LocationsService } from '../locations/locations.service';
import { RelationshipsService } from '../relationships/relationships.service';
import { PlanningService } from '../planning/planning.service';
import { storyAliases } from '../../common/validation/story-dossier';

type DraftListQuery = { targetType?: string; targetId?: string; status?: string };
type JsonRecord = Record<string, unknown>;
type TxClient = Prisma.TransactionClient;

const draftStatuses = new Set<string>(Object.values(GeneratedDraftStatus));
const supportedApplyTargets = new Set(['volumes', 'chapter_plans', 'chapter_plan', 'chapter_version', 'chapter_scenes', 'scene_version', 'scene_plan', 'scene_summary', 'scene_handoff', 'chapter_summary', 'project_profile', 'story_character', 'story_location', 'story_relationship']);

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
    private readonly projects: ProjectsService = new ProjectsService(prisma),
    private readonly characters: CharactersService = new CharactersService(prisma),
    private readonly locations: LocationsService = new LocationsService(prisma),
    private readonly relationships: RelationshipsService = new RelationshipsService(prisma),
    private readonly planningService: PlanningService = new PlanningService(prisma),
  ) {}

  listTaskDrafts(projectId: string | null, taskId: string, options: { activeOnly?: boolean } = {}) {
    return this.prisma.generatedDraft.findMany({
      where: { projectId, sourceTaskId: taskId, ...(options.activeOnly ? { deletedAt: null } : {}) },
      orderBy: options.activeOnly ? { outputIndex: 'asc' } : [{ createdAt: 'asc' }, { outputIndex: 'asc' }],
    });
  }

  listAppliedStoryCharacters(projectId: string, taskIds: string[]) {
    return this.prisma.generatedDraft.findMany({
      where: { projectId, sourceTaskId: { in: taskIds }, targetType: 'story_character', status: 'applied', deletedAt: null },
    });
  }

  listStoryCatalogs(projectId: string) {
    return this.prisma.generatedDraft.findMany({ where: { projectId, targetType: 'story_cast', deletedAt: null, status: 'pending' }, orderBy: { createdAt: 'desc' } });
  }

  findNewProjectSource(projectId: string) {
    return this.prisma.generatedDraft.findFirst({
      where: { projectId: null, targetType: 'project_profile', draftType: 'create', status: 'applied', appliedTargetType: 'project_profile', appliedTargetId: projectId, deletedAt: null },
      select: { sourceTaskId: true },
    });
  }

  auditPage(projectId: string, after?: string) {
    return this.prisma.generatedDraft.findMany({ where: { projectId, ...(after ? { id: { gt: after } } : {}) }, orderBy: { id: 'asc' }, take: 100 });
  }

  listForContext(projectId: string, selectedIds: string[], targetId?: string) {
    if (!selectedIds.length && !targetId) return [];
    return this.prisma.generatedDraft.findMany(this.contextSelection(projectId, selectedIds, targetId));
  }

  contextSelection(projectId: string, selectedIds: string[], targetId?: string) {
    return {
      where: {
        projectId, status: 'pending' as const, deletedAt: null,
        ...(selectedIds.length && targetId
          ? { OR: [{ id: { in: selectedIds } }, { targetId }] }
          : targetId ? { targetId } : { id: { in: selectedIds } }),
      },
      orderBy: [{ updatedAt: 'desc' as const }, { createdAt: 'desc' as const }],
    };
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
    const sourceTaskId = trimOptional(dto.sourceTaskId);
    if (sourceTaskId) {
      const task = await this.generationReferences.findTask(projectId, sourceTaskId);
      if (!task) throw new BadRequestException(`sourceTaskId ${sourceTaskId} does not belong to project ${projectId}`);
      if (task.sceneId || task.inputFrozenAt || task.type === 'generateProjectProfile') throw new BadRequestException('standard generated drafts must be created by generation completion');
    }

    return this.prisma.generatedDraft.create({
      data: {
        projectId,
        targetType: requiredTrimmed(dto.targetType, 'targetType'),
        targetId: trimOptional(dto.targetId),
        draftType: requiredTrimmed(dto.draftType, 'draftType'),
        payload: jsonObject(dto.payload) as Prisma.InputJsonValue,
        textPreview: trimOptional(dto.textPreview),
        sourceTaskId,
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
    if (!draft || draft.projectId !== projectId || draft.projectId === null) throw new NotFoundException(`GeneratedDraft ${draftId} not found in project ${projectId}`);
    return { ...draft, projectId: draft.projectId };
  }

  async updateDraft(projectId: string, draftId: string, dto: UpdateAiDraftDto) {
    validateWrite(dto, writeSchemas.draftUpdate, false);
    assertNonEmptyBody(dto);
    const data: Prisma.GeneratedDraftUpdateInput = {};
    if (Object.prototype.hasOwnProperty.call(dto, 'payload')) data.payload = jsonObject(dto.payload) as Prisma.InputJsonValue;
    if (Object.prototype.hasOwnProperty.call(dto, 'textPreview')) data.textPreview = trimOptional(dto.textPreview);
    if (Object.prototype.hasOwnProperty.call(dto, 'feedback')) data.feedback = trimOptional(dto.feedback);
    if (Object.keys(data).length === 0 && dto.review === undefined) throw new BadRequestException('request body must include at least one writable field');
    return this.changePendingDraft(projectId, draftId, (client, draft) => {
      if (dto.payload !== undefined) this.assertProfileRevisionScope(draft, dto.payload);
      if (dto.payload !== undefined && draft.targetType === 'story_cast') {
        const payload = jsonObject(dto.payload);
        if (!Array.isArray(payload.cast) || !payload.cast.length) throw new BadRequestException('角色目录不能为空');
        const keys = new Set<string>();
        const names = new Set<string>();
        for (const raw of payload.cast) {
          const member = jsonObject(raw);
          const key = requiredTrimmed(member.key, '角色 key');
          const identities = [requiredTrimmed(member.name, '角色姓名'), ...storyAliases(member.aliases)];
          if (keys.has(key) || identities.some((name) => names.has(name))) throw new BadRequestException('角色目录身份重复');
          if (!Array.isArray(member.aliases) || !characterRoleOptions.some((option) => option.value === member.roleType)) throw new BadRequestException('角色目录定位或别名无效');
          requiredTrimmed(member.evidence, '角色来源证据');
          keys.add(key);
          identities.forEach((name) => names.add(name));
        }
      }
      if (dto.payload !== undefined && draft.targetType === 'chapter_scenes') {
        const payload = jsonObject(dto.payload);
        if (!Array.isArray(payload.scenes) || !payload.scenes.length) throw new BadRequestException('章节场景列表不能为空');
        for (const raw of payload.scenes) {
          const item = jsonObject(raw, '场景项');
          requiredTrimmed(item.title, '场景标题');
        }
      }
      if (dto.review !== undefined) {
        if (!['story_cast', 'story_character', 'story_location', 'story_relationship'].includes(draft.targetType)) throw new BadRequestException('review is only supported for story preparation');
        validateWrite(dto.review, fields('', { selected: 'boolean', endpointMap: 'object' }));
        if (typeof dto.review.selected !== 'boolean') throw new BadRequestException('review.selected must be a boolean');
        const endpointMap = jsonObject(dto.review.endpointMap);
        if (Object.values(endpointMap).some((value) => typeof value !== 'string')) throw new BadRequestException('review endpoint mappings must be strings');
        data.generationMetadata = { ...jsonObject(draft.generationMetadata ?? {}), review: dto.review } as Prisma.InputJsonObject;
      }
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
    validateWrite(dto, fields('existingCharacterId', { activate: 'boolean', endpointMap: 'object', selectedIndexes: 'json' }));
    return this.changePendingDraft(projectId, draftId, async (client, draft) => {
      if (draft.sourceAttemptId) {
        const references = this.generationReferences.withClient(client);
        await references.validateDraftSource(projectId, draft);
        if (draft.targetType === 'chapter_scenes') {
          const task = await references.task(projectId, draft.sourceTaskId!);
          await references.chapterTarget(projectId, task.chapterId!);
        } else if (draft.targetType !== 'project_profile' && !draft.targetType.startsWith('story_')) {
          const task = await references.task(projectId, draft.sourceTaskId!);
          await references.target(projectId, task.chapterId!, task.sceneId!);
        }
      }
      if (!supportedApplyTargets.has(draft.targetType)) throw new BadRequestException(`Applying targetType ${draft.targetType} is not supported in AI Draft P1`);
      const metadata = jsonObject(draft.generationMetadata ?? {});
      if (metadata.mode === 'extract') await this.generationReferences.withClient(client).validateStoryMaterial(projectId, jsonObject(metadata.sourceMaterial));
      const applied = await this.applyToTarget(client, draft, dto);
      return client.generatedDraft.update({
        where: { id: draft.id },
        data: {
          status: GeneratedDraftStatus.applied,
          appliedTargetType: applied.type,
          appliedTargetId: applied.id,
          appliedAt: new Date(),
          ...(applied.metadata ? { generationMetadata: { ...metadata, ...applied.metadata } as Prisma.InputJsonObject } : {}),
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
      const scoped = new AiDraftsService(tx as unknown as PrismaService);
      const first = await scoped.getDraft(projectId, normalizedId);
      await lockProject(tx, projectId, first.targetType === 'project_profile' || first.targetType.startsWith('story_') || first.targetType === 'volumes' || first.targetType === 'chapter_plans');
      if (first.targetId && ['scene_plan', 'scene_version', 'scene_summary', 'scene_handoff'].includes(first.targetType)) {
        const scene = await this.scenesService.withClient(tx).getHistoricalScene(projectId, first.targetId);
        if (scene) {
          await lockChapter(tx, projectId, scene.chapterId);
          await lockScene(tx, projectId, scene.id);
        }
      } else if (first.targetId && ['chapter_version', 'chapter_summary', 'chapter_scenes'].includes(first.targetType)) {
        await lockChapter(tx, projectId, first.targetId, true);
      } else if (first.targetId && first.targetType === 'chapter_plan') {
        await lockChapterPlan(tx, projectId, first.targetId);
      }
      await lockDraft(tx, projectId, normalizedId);
      const draft = await scoped.getPendingDraft(projectId, normalizedId);
      return change(tx, draft);
    });
  }

  /** Called only inside the Task-locked completion transaction; no HTTP DTO accepts these source fields. */
  async createGenerationOutputs(client: Prisma.TransactionClient, task: GenerationTask, attempt: GenerationTaskAttempt, outputs: GenerationOutput[]) {
    const type = task.type as SceneTaskType;
    const projectId = task.projectId;
    if (!projectId) throw new BadRequestException('scene generation requires a project');
    let supersession = 'none';
    if (task.sourceDraftId) {
      await lockDraft(client, projectId, task.sourceDraftId);
      const source = await client.generatedDraft.findFirst({ where: { id: task.sourceDraftId, projectId: task.projectId } });
      if (source && !source.deletedAt && source.status === 'pending' && source.updatedAt.getTime() === task.sourceDraftUpdatedAt?.getTime()) {
        await client.generatedDraft.update({ where: { id: source.id }, data: { status: 'superseded', supersededAt: new Date() } });
        supersession = 'superseded';
      } else supersession = 'source_changed';
    }
    const results = [];
    for (const [outputIndex, output] of outputs.entries()) {
      const source = { sourceTaskId: task.id, sourceAttemptId: attempt.id, outputIndex, targetType: sceneTaskTargets[type], targetId: task.sceneId };
      await this.generationReferences.withClient(client).validateDraftSource(projectId, source, true);
      if (!output.payload || typeof output.payload !== 'object' || Array.isArray(output.payload)) throw new BadRequestException('generated payload must be an object');
      if (type === 'generateScene' && (typeof output.payload.content !== 'string' || !output.payload.content.trim())) throw new BadRequestException('scene body requires content');
      results.push(await client.generatedDraft.create({ data: {
        projectId: task.projectId, ...source, draftType: type, payload: output.payload, textPreview: output.textPreview,
        previousDraftId: task.sourceDraftId, generationMetadata: { supersession }, status: 'pending',
      } }));
    }
    return results;
  }

  async createProfileGenerationOutput(
    client: Prisma.TransactionClient,
    taskId: string,
    attemptId: string,
    projectId: string | null,
    output: { payload: Prisma.InputJsonObject; textPreview: string; metadata?: Prisma.InputJsonObject },
  ) {
    const source = { targetType: 'project_profile', targetId: projectId, sourceTaskId: taskId, sourceAttemptId: attemptId, outputIndex: 0 };
    await this.generationReferences.withClient(client).validateDraftSource(projectId, source, true);
    return client.generatedDraft.create({
      data: {
        ...source, projectId, draftType: projectId === null ? 'create' : 'update',
        payload: output.payload, textPreview: output.textPreview, generationMetadata: output.metadata,
      },
    });
  }

  async createStoryEntityGenerationOutputs(
    client: Prisma.TransactionClient,
    taskId: string,
    attemptId: string,
    projectId: string,
    outputs: { payload: Prisma.InputJsonObject; textPreview: string; metadata?: Prisma.InputJsonObject }[],
  ) {
    const results = [];
    for (const [outputIndex, output] of outputs.entries()) {
      const kind = output.metadata?.kind;
      const targetType = kind === 'characters' ? 'story_character' : kind === 'locations' ? 'story_location' : kind === 'cast' ? 'story_cast' : 'story_relationship';
      const targetId = typeof output.metadata?.targetId === 'string' ? output.metadata.targetId : null;
      const source = { sourceTaskId: taskId, sourceAttemptId: attemptId, outputIndex, targetType, targetId };
      await this.generationReferences.withClient(client).validateDraftSource(projectId, source, true);
      results.push(await client.generatedDraft.create({ data: {
        projectId, ...source, draftType: 'story_entities', payload: output.payload, textPreview: output.textPreview, generationMetadata: { ...output.metadata, roundId: taskId }, status: 'pending',
      } }));
    }
    return results;
  }

  async createChapterScenesGenerationOutput(
    client: Prisma.TransactionClient,
    taskId: string,
    attemptId: string,
    projectId: string,
    chapterId: string,
    output: { payload: Prisma.InputJsonObject; textPreview: string; metadata?: Prisma.InputJsonObject },
    previousDraftId?: string,
  ) {
    const source = { targetType: 'chapter_scenes', targetId: chapterId, sourceTaskId: taskId, sourceAttemptId: attemptId, outputIndex: 0 };
    await this.generationReferences.withClient(client).validateDraftSource(projectId, source, true);
    return client.generatedDraft.create({
      data: {
        ...source,
        projectId,
        draftType: 'generateChapterScenes',
        payload: output.payload,
        textPreview: output.textPreview,
        previousDraftId: previousDraftId ?? null,
        generationMetadata: output.metadata,
        status: 'pending',
      },
    });
  }

  async createScenePlanGenerationOutput(
    client: Prisma.TransactionClient,
    taskId: string,
    attemptId: string,
    projectId: string,
    sceneId: string,
    output: { payload: Prisma.InputJsonObject; textPreview: string; metadata?: Prisma.InputJsonObject },
    previousDraftId?: string,
  ) {
    const source = { targetType: 'scene_plan', targetId: sceneId, sourceTaskId: taskId, sourceAttemptId: attemptId, outputIndex: 0 };
    await this.generationReferences.withClient(client).validateDraftSource(projectId, source, true);
    return client.generatedDraft.create({
      data: {
        ...source,
        projectId,
        draftType: 'generateScenePlan',
        payload: output.payload,
        textPreview: output.textPreview,
        previousDraftId: previousDraftId ?? null,
        generationMetadata: output.metadata,
        status: 'pending',
      },
    });
  }

  async createSceneVersionGenerationOutput(
    client: Prisma.TransactionClient,
    taskId: string,
    attemptId: string,
    projectId: string,
    sceneId: string,
    output: { payload: Prisma.InputJsonObject; textPreview: string; metadata?: Prisma.InputJsonObject },
    previousDraftId?: string,
  ) {
    const source = { targetType: 'scene_version', targetId: sceneId, sourceTaskId: taskId, sourceAttemptId: attemptId, outputIndex: 0 };
    await this.generationReferences.withClient(client).validateDraftSource(projectId, source, true);
    return client.generatedDraft.create({
      data: {
        ...source,
        projectId,
        draftType: 'generateScene',
        payload: output.payload,
        textPreview: output.textPreview,
        previousDraftId: previousDraftId ?? null,
        generationMetadata: output.metadata,
        status: 'pending',
      },
    });
  }

  async createSceneRecapGenerationOutputs(
    client: Prisma.TransactionClient,
    taskId: string,
    attemptId: string,
    projectId: string,
    sceneId: string,
    outputs: { payload: Prisma.InputJsonObject; textPreview: string; metadata?: Prisma.InputJsonObject }[],
    previousDraftId?: string,
  ) {
    const results = [];
    for (const [outputIndex, output] of outputs.entries()) {
      const targetType = output.metadata?.kind === 'scene_handoff' ? 'scene_handoff' : 'scene_summary';
      const source = { targetType, targetId: sceneId, sourceTaskId: taskId, sourceAttemptId: attemptId, outputIndex };
      await this.generationReferences.withClient(client).validateDraftSource(projectId, source, true);
      results.push(await client.generatedDraft.create({
        data: {
          ...source,
          projectId,
          draftType: 'summarizeScene',
          payload: output.payload,
          textPreview: output.textPreview,
          previousDraftId: previousDraftId ?? null,
          generationMetadata: { ...output.metadata, roundId: taskId },
          status: 'pending',
        },
      }));
    }
    return results;
  }

  async createChapterVersionGenerationOutput(
    client: Prisma.TransactionClient,
    taskId: string,
    attemptId: string,
    projectId: string,
    chapterId: string,
    draftType: 'generateChapter' | 'polishChapter' | 'rewriteChapter',
    output: { payload: Prisma.InputJsonObject; textPreview: string; metadata?: Prisma.InputJsonObject },
    previousDraftId?: string,
  ) {
    const source = { targetType: 'chapter_version', targetId: chapterId, sourceTaskId: taskId, sourceAttemptId: attemptId, outputIndex: 0 };
    await this.generationReferences.withClient(client).validateDraftSource(projectId, source, true);
    return client.generatedDraft.create({
      data: {
        ...source,
        projectId,
        draftType,
        payload: output.payload,
        textPreview: output.textPreview,
        previousDraftId: previousDraftId ?? null,
        generationMetadata: output.metadata,
        status: 'pending',
      },
    });
  }

  async createChapterSummaryGenerationOutput(
    client: Prisma.TransactionClient,
    taskId: string,
    attemptId: string,
    projectId: string,
    chapterId: string,
    output: { payload: Prisma.InputJsonObject; textPreview: string; metadata?: Prisma.InputJsonObject },
    previousDraftId?: string,
  ) {
    const source = { targetType: 'chapter_summary', targetId: chapterId, sourceTaskId: taskId, sourceAttemptId: attemptId, outputIndex: 0 };
    await this.generationReferences.withClient(client).validateDraftSource(projectId, source, true);
    return client.generatedDraft.create({
      data: {
        ...source,
        projectId,
        draftType: 'summarizeChapter',
        payload: output.payload,
        textPreview: output.textPreview,
        previousDraftId: previousDraftId ?? null,
        generationMetadata: output.metadata,
        status: 'pending',
      },
    });
  }

  async createVolumesGenerationOutput(
    client: Prisma.TransactionClient,
    taskId: string,
    attemptId: string,
    projectId: string,
    output: { payload: Prisma.InputJsonObject; textPreview: string; metadata?: Prisma.InputJsonObject },
    previousDraftId?: string,
  ) {
    const source = { targetType: 'volumes', targetId: projectId, sourceTaskId: taskId, sourceAttemptId: attemptId, outputIndex: 0 };
    await this.generationReferences.withClient(client).validateDraftSource(projectId, source, true);
    return client.generatedDraft.create({
      data: {
        ...source,
        projectId,
        draftType: 'generateVolumes',
        payload: output.payload,
        textPreview: output.textPreview,
        previousDraftId: previousDraftId ?? null,
        generationMetadata: output.metadata,
        status: 'pending',
      },
    });
  }

  async createChapterPlansGenerationOutput(
    client: Prisma.TransactionClient,
    taskId: string,
    attemptId: string,
    projectId: string,
    targetId: string,
    output: { payload: Prisma.InputJsonObject; textPreview: string; metadata?: Prisma.InputJsonObject },
    previousDraftId?: string,
  ) {
    const source = { targetType: 'chapter_plans', targetId, sourceTaskId: taskId, sourceAttemptId: attemptId, outputIndex: 0 };
    await this.generationReferences.withClient(client).validateDraftSource(projectId, source, true);
    return client.generatedDraft.create({
      data: {
        ...source,
        projectId,
        draftType: 'generateChapterPlans',
        payload: output.payload,
        textPreview: output.textPreview,
        previousDraftId: previousDraftId ?? null,
        generationMetadata: output.metadata,
        status: 'pending',
      },
    });
  }

  async createChapterPlanGenerationOutput(
    client: Prisma.TransactionClient,
    taskId: string,
    attemptId: string,
    projectId: string,
    planId: string,
    output: { payload: Prisma.InputJsonObject; textPreview: string; metadata?: Prisma.InputJsonObject },
    previousDraftId?: string,
  ) {
    const source = { targetType: 'chapter_plan', targetId: planId, sourceTaskId: taskId, sourceAttemptId: attemptId, outputIndex: 0 };
    await this.generationReferences.withClient(client).validateDraftSource(projectId, source, true);
    return client.generatedDraft.create({
      data: {
        ...source,
        projectId,
        draftType: 'generateChapterPlan',
        payload: output.payload,
        textPreview: output.textPreview,
        previousDraftId: previousDraftId ?? null,
        generationMetadata: output.metadata,
        status: 'pending',
      },
    });
  }

  async createProjectFromCandidate(draftId: string, input: CreateProjectDto) {
    return this.prisma.$transaction(async (tx) => {
      await lockDraft(tx, null, draftId);
      const draft = await tx.generatedDraft.findFirst({
        where: { id: draftId, projectId: null, targetType: 'project_profile', targetId: null, draftType: 'create', deletedAt: null },
      });
      if (!draft) throw new NotFoundException('New project candidate not found');
      await this.generationReferences.withClient(tx).validateDraftSource(null, draft);
      if (draft.status === 'applied' && draft.appliedTargetId) {
        return this.projects.get(draft.appliedTargetId, tx);
      }
      if (draft.status !== 'pending') throw new ConflictException('Only a pending candidate can create a project');
      const project = await this.projects.create(input, tx);
      await tx.generatedDraft.update({
        where: { id: draft.id },
        data: { status: 'applied', appliedTargetType: 'project_profile', appliedTargetId: project.id, appliedAt: new Date() },
      });
      return project;
    });
  }

  private async applyToTarget(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>, dto: ApplyAiDraftDto): Promise<{ type: string; id: string; metadata?: Record<string, unknown> }> {
    if (draft.targetType === 'volumes') return this.applyVolumes(client, draft, dto);
    if (draft.targetType === 'chapter_plans') return this.applyChapterPlans(client, draft, dto);
    if (draft.targetType === 'chapter_plan') return this.applyChapterPlan(client, draft);
    if (draft.targetType === 'chapter_version') return this.applyChapterVersion(client, draft, dto);
    if (draft.targetType === 'chapter_scenes') return this.applyChapterScenes(client, draft, dto);
    if (draft.targetType === 'scene_version') return this.applySceneVersion(client, draft, dto);
    if (draft.targetType === 'scene_plan') return this.applyScenePlan(client, draft, dto);
    if (draft.targetType === 'scene_summary') return this.applySceneSummary(client, draft);
    if (draft.targetType === 'scene_handoff') return this.applySceneHandoff(client, draft);
    if (draft.targetType === 'chapter_summary') return this.applyChapterSummary(client, draft);
    if (draft.targetType === 'project_profile') return this.applyProjectProfile(client, draft);
    if (draft.targetType === 'story_character') return this.applyStoryCharacter(client, draft, dto);
    if (draft.targetType === 'story_location') return this.applyStoryLocation(client, draft);
    if (draft.targetType === 'story_relationship') return this.applyStoryRelationship(client, draft, dto);
    throw new BadRequestException(`Applying targetType ${draft.targetType} is not supported in AI Draft P1`);
  }

  private resolveSelectedIndexes(total: number, selectedIndexes?: number[]): number[] {
    if (selectedIndexes === undefined) return Array.from({ length: total }, (_, index) => index);
    if (!Array.isArray(selectedIndexes) || selectedIndexes.length === 0) {
      throw new BadRequestException('selectedIndexes must be a non-empty integer array');
    }
    const unique = new Set<number>();
    for (const index of selectedIndexes) {
      if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= total) {
        throw new BadRequestException('selectedIndexes contains an out-of-range index');
      }
      unique.add(index);
    }
    return [...unique].sort((a, b) => a - b);
  }

  private normalizePlanConstraints(value: unknown): Prisma.InputJsonValue | null | undefined {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (Array.isArray(value)) {
      const items = value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
      return items.length > 0 ? (items as Prisma.InputJsonValue) : null;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed ? trimmed : null;
    }
    if (typeof value === 'object') return value as Prisma.InputJsonValue;
    return undefined;
  }

  private async applyVolumes(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>, dto: ApplyAiDraftDto) {
    const payload = jsonObject(draft.payload);
    if (!Array.isArray(payload.volumes) || payload.volumes.length === 0) {
      throw new BadRequestException('payload.volumes must be a non-empty array');
    }
    const indexes = this.resolveSelectedIndexes(payload.volumes.length, dto.selectedIndexes);
    const service = this.planningService.withClient(client);
    let nextOrderIndex = await service.getNextVolumeOrderIndex(draft.projectId);
    const createdVolumeIds: string[] = [];

    for (const index of indexes) {
      const item = jsonObject(payload.volumes[index], `payload.volumes[${index}]`);
      const title = requiredTrimmed(item.title, `payload.volumes[${index}].title`);
      const goal = nullableStringFromPayload(item, 'goal') ?? undefined;
      const summary = nullableStringFromPayload(item, 'summary') ?? undefined;
      const volume = await service.createGeneratedVolume(draft.projectId, {
        title,
        goal,
        summary,
        orderIndex: nextOrderIndex++,
      });
      createdVolumeIds.push(volume.id);
    }

    return {
      type: 'volumes',
      id: createdVolumeIds[0],
      metadata: {
        appliedIndexes: indexes,
        appliedVolumeIds: createdVolumeIds,
      },
    };
  }

  private async applyChapterPlans(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>, dto: ApplyAiDraftDto) {
    const payload = jsonObject(draft.payload);
    if (!Array.isArray(payload.plans) || payload.plans.length === 0) {
      throw new BadRequestException('payload.plans must be a non-empty array');
    }
    const indexes = this.resolveSelectedIndexes(payload.plans.length, dto.selectedIndexes);
    const service = this.planningService.withClient(client);

    const payloadVolumeId = nullableStringFromPayload(payload, 'volumeId') ?? null;
    const targetVolumeId = draft.targetId && draft.targetId !== draft.projectId ? draft.targetId : null;
    const volumeId = targetVolumeId ?? payloadVolumeId;
    if (volumeId) {
      const volume = await service.findActiveVolume(draft.projectId, volumeId);
      if (!volume) throw new NotFoundException(`Volume ${volumeId} not found in project ${draft.projectId}`);
    }

    let nextOrderIndex = await service.getNextChapterPlanOrderIndex(draft.projectId, volumeId);
    const createdPlanIds: string[] = [];

    for (const index of indexes) {
      const item = jsonObject(payload.plans[index], `payload.plans[${index}]`);
      const title = requiredTrimmed(item.title, `payload.plans[${index}].title`);
      const goal = nullableStringFromPayload(item, 'goal') ?? undefined;
      const outline = nullableStringFromPayload(item, 'outline') ?? undefined;
      const pov = nullableStringFromPayload(item, 'pov') ?? undefined;
      const constraints = this.normalizePlanConstraints(item.constraints);
      const plan = await service.createGeneratedChapterPlan(draft.projectId, {
        volumeId: volumeId ?? undefined,
        title,
        goal,
        outline,
        pov,
        ...(constraints !== undefined && constraints !== null ? { constraints } : {}),
        orderIndex: nextOrderIndex++,
      }, draft.id);
      createdPlanIds.push(plan.id);
    }

    return {
      type: 'chapter_plans',
      id: createdPlanIds[0],
      metadata: {
        appliedIndexes: indexes,
        appliedPlanIds: createdPlanIds,
        volumeId,
      },
    };
  }

  private async applyChapterPlan(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>) {
    const planId = requiredTrimmed(draft.targetId, 'chapter_plan targetId');
    const payload = jsonObject(draft.payload);
    const service = this.planningService.withClient(client);
    const title = nullableStringFromPayload(payload, 'title');
    const goal = nullableStringFromPayload(payload, 'goal');
    const outline = nullableStringFromPayload(payload, 'outline');
    const pov = nullableStringFromPayload(payload, 'pov');
    const constraints = this.normalizePlanConstraints(payload.constraints);
    const updateInput: Record<string, unknown> = {};
    if (title !== undefined) updateInput.title = title;
    if (goal !== undefined) updateInput.goal = goal;
    if (outline !== undefined) updateInput.outline = outline;
    if (pov !== undefined) updateInput.pov = pov;
    if (constraints !== undefined) updateInput.constraints = constraints;
    if (Object.keys(updateInput).length === 0) {
      throw new BadRequestException('payload must contain at least one chapter plan field');
    }
    const updated = await service.applyGeneratedChapterPlanUpdate(draft.projectId, planId, updateInput, draft.id);
    return { type: 'chapter_plan', id: updated.id };
  }

  private async applyChapterScenes(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>, dto: ApplyAiDraftDto) {
    const chapter = await this.ensureChapterBoundary(client, draft.projectId, draft.targetId, 'chapter_scenes targetId');
    const payload = jsonObject(draft.payload);
    if (!Array.isArray(payload.scenes) || payload.scenes.length === 0) {
      throw new BadRequestException('payload.scenes must be a non-empty array');
    }
    let indexes: number[];
    if (dto.selectedIndexes !== undefined) {
      if (!Array.isArray(dto.selectedIndexes) || dto.selectedIndexes.length === 0) {
        throw new BadRequestException('selectedIndexes must be a non-empty integer array');
      }
      const unique = new Set<number>();
      for (const index of dto.selectedIndexes) {
        if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= payload.scenes.length) {
          throw new BadRequestException('selectedIndexes contains an out-of-range index');
        }
        unique.add(index);
      }
      indexes = [...unique].sort((a, b) => a - b);
    } else {
      indexes = payload.scenes.map((_, index) => index);
    }

    const service = this.scenesService.withClient(client);
    let nextOrderIndex = await service.getNextSceneOrderIndex(draft.projectId, chapter.id);
    const createdSceneIds: string[] = [];
    const createdPlanIds: string[] = [];

    for (const index of indexes) {
      const item = jsonObject(payload.scenes[index], `payload.scenes[${index}]`);
      const title = requiredTrimmed(item.title, `payload.scenes[${index}].title`);
      const goal = nullableStringFromPayload(item, 'goal') ?? undefined;
      const storyTimeLabel = nullableStringFromPayload(item, 'storyTimeLabel') ?? undefined;
      const povCharacterId = nullableStringFromPayload(item, 'povCharacterId') ?? undefined;
      const primaryLocationId = nullableStringFromPayload(item, 'primaryLocationId') ?? undefined;
      const scene = await service.createGeneratedScene(draft.projectId, chapter.id, {
        title,
        goal,
        storyTimeLabel,
        povCharacterId,
        primaryLocationId,
        orderIndex: nextOrderIndex++,
      }, draft.id);
      createdSceneIds.push(scene.id);

      const outline = nullableStringFromPayload(item, 'outline') ?? undefined;
      const conflict = nullableStringFromPayload(item, 'conflict') ?? undefined;
      const choice = nullableStringFromPayload(item, 'choice') ?? undefined;
      const consequence = nullableStringFromPayload(item, 'consequence') ?? undefined;
      const readerPromise = nullableStringFromPayload(item, 'readerPromise') ?? undefined;
      const readerPayoff = nullableStringFromPayload(item, 'readerPayoff') ?? undefined;
      const nextHook = nullableStringFromPayload(item, 'nextHook') ?? undefined;
      if (goal || outline || conflict || choice || consequence || readerPromise || readerPayoff || nextHook) {
        const plan = await service.createGeneratedPlan(draft.projectId, scene.id, {
          title: `${title} · 初始计划`,
          goal,
          outline,
          conflict,
          choice,
          consequence,
          readerPromise,
          readerPayoff,
          nextHook,
          sourceType: 'generated_draft',
          sourceId: draft.id,
        }, draft.id);
        await service.activatePlan(draft.projectId, scene.id, plan.id);
        createdPlanIds.push(plan.id);
      }
    }

    return {
      type: 'chapter_scenes',
      id: chapter.id,
      metadata: {
        appliedIndexes: indexes,
        appliedSceneIds: createdSceneIds,
        appliedPlanIds: createdPlanIds,
      },
    };
  }

  private async applyStoryCharacter(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>, dto: ApplyAiDraftDto) {
    const payload = jsonObject(draft.payload);
    const metadata = jsonObject(draft.generationMetadata ?? {});
    if (draft.targetId) {
      const entity = await this.characters.completeFromStoryDraft(client, draft.projectId, draft.targetId, payload, metadata);
      return { type: 'story_character', id: entity.id };
    }
    if (dto.existingCharacterId) {
      const character = await this.characters.findStoryRelationshipEndpoint(draft.projectId, dto.existingCharacterId, client);
      if (character?.canonStatus !== 'confirmed') throw new BadRequestException('existing character must be confirmed in this project');
      return { type: 'story_character', id: character.id };
    }
    const identity = metadata.requiredIdentity ? jsonObject(metadata.requiredIdentity) : undefined;
    const created = await this.characters.createFromStoryDraft(client, draft.projectId, draft.id, payload, metadata.schemaVersion, identity);
    return { type: 'story_character', id: created.id };
  }

  private async applyStoryLocation(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>) {
    const payload = jsonObject(draft.payload);
    const metadata = jsonObject(draft.generationMetadata ?? {});
    const entity = draft.targetId
      ? await this.locations.completeFromStoryDraft(client, draft.projectId, draft.targetId, payload, metadata)
      : await this.locations.createFromStoryDraft(client, draft.projectId, draft.id, payload, metadata.schemaVersion);
    return { type: 'story_location', id: entity.id };
  }

  private async applyStoryRelationship(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>, dto: ApplyAiDraftDto) {
    const payload = jsonObject(draft.payload);
    const metadata = jsonObject(draft.generationMetadata ?? {});
    if (draft.targetId) {
      const relationship = await this.relationships.classifyFromStoryDraft(client, draft.projectId, draft.targetId, payload, metadata);
      return { type: 'story_relationship', id: relationship.id };
    }
    const sourceId = this.storyRelationshipEndpoint(payload.sourceKey, dto.endpointMap);
    const targetId = this.storyRelationshipEndpoint(payload.targetKey, dto.endpointMap);
    const created = await this.relationships.createFromStoryDraft(client, draft.projectId, sourceId, targetId, payload, metadata.schemaVersion);
    return { type: 'story_relationship', id: created.id };
  }

  private storyRelationshipEndpoint(key: unknown, map: ApplyAiDraftDto['endpointMap']) {
    const normalized = requiredTrimmed(key, 'relationship endpoint key');
    const mapped = map?.[normalized];
    if (!mapped) throw new BadRequestException(`relationship endpoint ${normalized} is not mapped to an existing character`);
    return requiredTrimmed(mapped, `relationship endpoint ${normalized}`);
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

  private async applySceneSummary(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>) {
    const scene = await this.ensureSceneBoundary(client, draft.projectId, draft.targetId, 'scene_summary targetId');
    const payload = jsonObject(draft.payload);
    const summary = requiredTrimmed(payload.summary, 'payload.summary');
    const row = await this.scenesService.withClient(client).createGeneratedSummary(draft.projectId, scene.id, {
      sceneVersionId: nullableStringFromPayload(payload, 'sceneVersionId') ?? undefined,
      summary,
      keyEvents: payload.keyEvents as Prisma.InputJsonValue | undefined,
      characterChanges: payload.characterChanges as Prisma.InputJsonValue | undefined,
      locationChanges: payload.locationChanges as Prisma.InputJsonValue | undefined,
      factionChanges: payload.factionChanges as Prisma.InputJsonValue | undefined,
      worldRuleChanges: payload.worldRuleChanges as Prisma.InputJsonValue | undefined,
      newFacts: payload.newFacts as Prisma.InputJsonValue | undefined,
      readerVisibleInfo: payload.readerVisibleInfo as Prisma.InputJsonValue | undefined,
      createdBy: 'ai',
    }, draft.id);
    return { type: 'scene_summary', id: row.id };
  }

  private async applySceneHandoff(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>) {
    const scene = await this.ensureSceneBoundary(client, draft.projectId, draft.targetId, 'scene_handoff targetId');
    const payload = jsonObject(draft.payload);
    const handoffFields = ['readerKnows', 'actualChanges', 'openQuestions', 'promisesOpened', 'promisesClosed', 'nextSceneMust', 'riskNotes'] as const;
    const hasContent = handoffFields.some((field) => {
      const value = payload[field];
      if (typeof value === 'string') return value.trim().length > 0;
      if (Array.isArray(value)) return value.length > 0;
      return Boolean(value && typeof value === 'object' && Object.keys(value).length > 0);
    });
    if (!hasContent) throw new BadRequestException('payload must contain at least one non-empty handoff field');
    const row = await this.scenesService.withClient(client).createGeneratedHandoff(draft.projectId, scene.id, {
      sceneVersionId: nullableStringFromPayload(payload, 'sceneVersionId') ?? undefined,
      nextSceneId: nullableStringFromPayload(payload, 'nextSceneId') ?? undefined,
      readerKnows: payload.readerKnows as Prisma.InputJsonValue | undefined,
      actualChanges: payload.actualChanges as Prisma.InputJsonValue | undefined,
      openQuestions: payload.openQuestions as Prisma.InputJsonValue | undefined,
      promisesOpened: payload.promisesOpened as Prisma.InputJsonValue | undefined,
      promisesClosed: payload.promisesClosed as Prisma.InputJsonValue | undefined,
      nextSceneMust: payload.nextSceneMust as Prisma.InputJsonValue | undefined,
      riskNotes: payload.riskNotes as Prisma.InputJsonValue | undefined,
      createdBy: 'ai',
    }, draft.id);
    return { type: 'scene_handoff', id: row.id };
  }

  private async applyChapterSummary(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>) {
    const chapter = await this.ensureChapterBoundary(client, draft.projectId, draft.targetId, 'chapter_summary targetId');
    const payload = jsonObject(draft.payload);
    const summary = requiredTrimmed(payload.summary, 'payload.summary');
    const row = await this.chaptersService.withClient(client).createGeneratedSummary(draft.projectId, chapter.id, {
      chapterVersionId: nullableStringFromPayload(payload, 'chapterVersionId') ?? undefined,
      summary,
      keyEvents: payload.keyEvents as Prisma.InputJsonValue | undefined,
      characterChanges: payload.characterChanges as Prisma.InputJsonValue | undefined,
      newFacts: payload.newFacts as Prisma.InputJsonValue | undefined,
      createdBy: 'ai_draft',
    }, draft.id);
    return { type: 'chapter_summary', id: row.id };
  }

  private async applyProjectProfile(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>) {
    if (draft.targetId && draft.targetId !== draft.projectId) {
      throw new BadRequestException('project_profile targetId must match projectId');
    }
    const revision = this.assertProfileRevisionScope(draft, draft.payload);
    const data = buildProjectProfileProjectUpdatePayload(sanitizeProjectProfilePayload(jsonObject(draft.payload), { requireWritableField: true }));
    if (Object.keys(data).length === 0) throw new BadRequestException('payload must include at least one writable project profile field');
    const project = await this.projects.getActiveProject(draft.projectId, client);
    if (!project) throw new NotFoundException(`Project ${draft.projectId} not found`);
    const baseline = revision?.currentValues;
    if (baseline && typeof baseline === 'object' && !Array.isArray(baseline)) {
      const current: Record<string, unknown> = project;
      const staleFields = Object.keys(data).filter((key) =>
        Object.hasOwn(baseline, key) && (current[key] === '' ? null : current[key]) !== baseline[key],
      );
      if (staleFields.length) {
        throw new ConflictException(`项目资料已更新（${staleFields.join(', ')}），请基于当前资料重新生成建议。`);
      }
    }
    await this.projects.updateProfile(draft.projectId, data, client);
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
      const clearing = value === null || (typeof value === 'string' && !value.trim());
      if (clearing && (key === 'title' || !Array.isArray(metadata.clearFieldKeys) || !metadata.clearFieldKeys.includes(key))) throw new BadRequestException('profile field clear was not requested');
      if (value !== null && (key === 'estimatedChapters' || key === 'wordsPerChapter'
        ? typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > 2147483647
        : typeof value !== 'string')) throw new BadRequestException(`profile revision field ${key} has invalid type`);
    }
    return metadata;
  }

  private async getPendingDraft(projectId: string, draftId: string) {
    const draft = await this.getDraft(projectId, draftId);
    if (draft.status !== GeneratedDraftStatus.pending) throw new BadRequestException(`GeneratedDraft ${draftId} is ${draft.status}; only pending drafts can be changed`);
    return draft;
  }

  private async ensureProject(projectId: string) {
    const project = await this.projects.getActiveProject(projectId, this.prisma);
    if (!project) throw new NotFoundException(`Project ${projectId} not found`);
    return project;
  }

  private async ensurePreviousDraftBoundary(projectId: string, previousDraftId?: string | null) {
    const normalized = trimOptional(previousDraftId);
    if (!normalized) return;
    await this.getDraft(projectId, normalized);
  }

  private async ensureChapterBoundary(client: TxClient, projectId: string, chapterId: string | null, label: string) {
    const id = requiredTrimmed(chapterId, label);
    try {
      return await this.chaptersService.withClient(client).getChapter(projectId, id);
    } catch (error) {
      if (error instanceof NotFoundException) throw new BadRequestException(`${label} ${id} does not belong to project ${projectId}`);
      throw error;
    }
  }

  private async ensureSceneBoundary(client: TxClient, projectId: string, sceneId: string | null, label: string) {
    const id = requiredTrimmed(sceneId, label);
    const scene = await this.scenesService.withClient(client).getHistoricalScene(projectId, id);
    if (!scene || scene.deletedAt) throw new BadRequestException(`${label} ${id} does not belong to project ${projectId}`);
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
