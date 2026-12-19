import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { GeneratedDraftStatus, Prisma, type GenerationTask, type GenerationTaskAttempt, type Faction, type Species, type WorldRule, type Ability, type StoryItem } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ChaptersService } from '../chapters/chapters.service';
import { ScenesService } from '../scenes/scenes.service';
import { ApplyAiDraftDto } from './dto/apply-ai-draft.dto';
import { CreateAiDraftDto } from './dto/create-ai-draft.dto';
import { RegenerateAiDraftDto } from './dto/regenerate-ai-draft.dto';
import { UpdateAiDraftDto } from './dto/update-ai-draft.dto';
import { UpdateWritingReviewItemStatusDto } from './dto/update-writing-review-item-status.dto';
import { buildProjectProfileProjectUpdatePayload, sanitizeProjectProfilePayload } from './project-profile-payload';
import { fields, validateWrite, writeSchemas } from '../../common/validation/write-input';
import { lockChapter, lockChapterOrder, lockChapterPlan, lockDraft, lockProject, lockScene } from '../../infrastructure/prisma/row-lock';
import { GenerationReferencesService } from '../generation-references/generation-references.service';
import { sceneTaskTargets, standardGenerationTaskTypes, type GenerationOutput, type SceneTaskType } from '../generation-references/generation.contracts';
import { ProjectsService } from '../projects/projects.service';
import { CreateProjectDto } from '../projects/dto/create-project.dto';
import {
  characterRoleOptions,
  isDerivedRecordStale,
  storyEntitySpecByTargetType,
  storyFieldIssues,
  WRITING_REVIEW_ITEM_STATUSES,
  type WritingReviewItemStatus,
} from '@ai-novel/shared-types';
import { CharactersService } from '../characters/characters.service';
import { LocationsService } from '../locations/locations.service';
import { RelationshipsService } from '../relationships/relationships.service';
import { PlanningService } from '../planning/planning.service';
import { storyAliases } from '../../common/validation/story-dossier';
import { NovelMemoryService } from '../novel-memory/novel-memory.service';
import type { CreateMemoryEntryDto } from '../novel-memory/dto/create-memory-entry.dto';

type DraftListQuery = { targetType?: string; targetId?: string; status?: string };
type JsonRecord = Record<string, unknown>;
type TxClient = Prisma.TransactionClient;
type DraftWithDerivedFields<T extends { targetType: string }> = T & { isStale?: boolean };
type ChangePendingDraftOptions = {
  replayPartialApply?: boolean;
  requiredTargetType?: string;
  nonPendingConflict?: boolean;
};

export type DraftOutputRecordInput = {
  targetType: string;
  targetId: string | null;
  draftType: string;
  payload: Prisma.InputJsonObject;
  textPreview?: string;
  previousDraftId?: string | null;
  metadata?: Prisma.InputJsonObject;
};

const draftStatuses = new Set<string>(Object.values(GeneratedDraftStatus));
const storyWorldTargets = {
  story_faction: { delegate: 'faction', table: 'Faction' },
  story_species: { delegate: 'species', table: 'Species' },
  story_world_rule: { delegate: 'worldRule', table: 'WorldRule' },
  story_ability: { delegate: 'ability', table: 'Ability' },
  story_item: { delegate: 'storyItem', table: 'StoryItem' },
} as const;
type StoryWorldTarget = keyof typeof storyWorldTargets;
type StoryWorldEntity = Faction | Species | WorldRule | Ability | StoryItem;
type StoryWorldCreate = Prisma.FactionUncheckedCreateInput | Prisma.SpeciesUncheckedCreateInput | Prisma.WorldRuleUncheckedCreateInput | Prisma.AbilityUncheckedCreateInput | Prisma.StoryItemUncheckedCreateInput;
// Only this common scalar surface is used; the fixed mapping and registry determine
// the model-specific identity and writable fields before Prisma receives data.
type StoryWorldDelegate = {
  findFirst(args: { where: { id: string; projectId: string; deletedAt: null } }): Promise<StoryWorldEntity | null>;
  create(args: { data: StoryWorldCreate }): Promise<{ id: string }>;
  update(args: { where: { id: string; projectId: string; deletedAt: null }; data: Record<string, string | string[] | number | null> }): Promise<{ id: string }>;
};
function isStoryWorldTarget(target: string): target is StoryWorldTarget {
  return Object.prototype.hasOwnProperty.call(storyWorldTargets, target);
}
const supportedApplyTargets = new Set(['memory_proposal', 'volumes', 'chapter_plans', 'chapter_plan', 'chapter_version', 'chapter_scenes', 'scene_version', 'scene_plan', 'scene_summary', 'scene_handoff', 'chapter_summary', 'project_profile', 'story_character', 'story_location', 'story_relationship', ...Object.keys(storyWorldTargets)]);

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

function jsonObjectSafe(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : {};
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
    private readonly novelMemoryService: NovelMemoryService = new NovelMemoryService(prisma),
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
    const drafts = await this.prisma.generatedDraft.findMany({
      where: {
        projectId,
        deletedAt: null,
        targetType: query.targetType?.trim() || undefined,
        targetId: query.targetId?.trim() || undefined,
        status,
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
    });
    return this.attachWritingReviewDerivedFieldsBatch(projectId, drafts);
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
      if (task.sceneId || task.inputFrozenAt || (standardGenerationTaskTypes as readonly string[]).includes(task.type)) throw new BadRequestException('standard generated drafts must be created by generation completion');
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

  private async getDraftRow(projectId: string, draftId: string) {
    await this.ensureProject(projectId);
    const draft = await this.prisma.generatedDraft.findFirst({ where: { id: draftId.trim(), projectId, deletedAt: null } });
    if (!draft || draft.projectId !== projectId || draft.projectId === null) throw new NotFoundException(`GeneratedDraft ${draftId} not found in project ${projectId}`);
    return { ...draft, projectId: draft.projectId };
  }

  async getDraft(projectId: string, draftId: string) {
    const draft = await this.getDraftRow(projectId, draftId);
    return this.attachWritingReviewDerivedFields(projectId, draft);
  }

  async getSourceDraftsBatch(projectId: string, ids: string[]) {
    if (!ids.length) return [];
    await this.ensureProject(projectId);
    return this.prisma.generatedDraft.findMany({ where: { projectId, id: { in: ids }, deletedAt: null } });
  }

  /** Read once through the draft owner; callers validate explicitly requested sources. */
  async getPendingMemoryProposals(projectId: string, chapterId: string, sourceIds: string[] = []) {
    await this.ensureProject(projectId);
    return this.prisma.generatedDraft.findMany({
      where: {
        projectId, deletedAt: null,
        OR: [
          { targetType: 'memory_proposal', targetId: chapterId, draftType: 'extractFacts', status: 'pending' },
          ...(sourceIds.length ? [{ id: { in: sourceIds } }] : []),
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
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
        if (!['story_cast', 'story_character', 'story_location', 'story_relationship'].includes(draft.targetType) && !isStoryWorldTarget(draft.targetType)) throw new BadRequestException('review is only supported for story preparation');
        validateWrite(dto.review, fields('', { selected: 'boolean', endpointMap: 'object' }));
        if (typeof dto.review.selected !== 'boolean') throw new BadRequestException('review.selected must be a boolean');
        const endpointMap = jsonObject(dto.review.endpointMap);
        if (Object.values(endpointMap).some((value) => typeof value !== 'string')) throw new BadRequestException('review endpoint mappings must be strings');
        data.generationMetadata = { ...jsonObject(draft.generationMetadata ?? {}), review: dto.review } as Prisma.InputJsonObject;
      }
      return client.generatedDraft.update({ where: { id: draft.id }, data });
    });
  }

  async updateWritingReviewItemStatus(projectId: string, draftId: string, issueId: string, dto: UpdateWritingReviewItemStatusDto) {
    validateWrite(dto, writeSchemas.writingReviewItemStatus);
    assertNonEmptyBody(dto);
    const status = requiredTrimmed(dto.status, 'status');
    if (!(WRITING_REVIEW_ITEM_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException(`status must be one of: ${WRITING_REVIEW_ITEM_STATUSES.join(', ')}`);
    }
    const normalizedIssueId = requiredTrimmed(issueId, 'issueId');
    return this.changePendingDraft(projectId, draftId, async (client, draft) => {
      const payload = jsonObjectSafe(draft.payload);
      const issueIds = this.extractWritingReviewIssueIds(payload);
      if (!issueIds.includes(normalizedIssueId)) {
        throw new NotFoundException(`WritingReview issue ${normalizedIssueId} not found in draft ${draft.id}`);
      }
      const metadata = jsonObjectSafe(draft.generationMetadata);
      const itemStatuses = this.normalizeWritingReviewItemStatuses(payload, metadata);
      itemStatuses[normalizedIssueId] = status as WritingReviewItemStatus;
      const updated = await client.generatedDraft.update({
        where: { id: draft.id },
        data: { generationMetadata: { ...metadata, itemStatuses } as Prisma.InputJsonObject },
      });
      return this.attachWritingReviewDerivedFields(projectId, { ...updated, projectId }, client);
    }, { requiredTargetType: 'writing_review', nonPendingConflict: true });
  }

  async discardDraft(projectId: string, draftId: string) {
    return this.changePendingDraft(projectId, draftId, (client, draft) => client.generatedDraft.update({
      where: { id: draft.id },
      data: { status: GeneratedDraftStatus.discarded, discardedAt: new Date() },
    }));
  }

  async applyDraft(projectId: string, draftId: string, dto: ApplyAiDraftDto = {}) {
    validateWrite(dto, fields('existingCharacterId', { activate: 'boolean', endpointMap: 'object', selectedIndexes: 'json', allowPinnedOverride: 'boolean' }));
    return this.changePendingDraft(projectId, draftId, async (client, draft) => {
      if (draft.targetType === 'writing_review') {
        throw new BadRequestException('Applying targetType writing_review is not supported: 审稿报告仅用于诊断，请基于建议编辑或局部改写正文');
      }
      // Memory replay returns the stored result even if the original target was later withdrawn.
      if (draft.targetType === 'memory_proposal' && draft.status === 'applied') return draft;
      if (draft.targetType === 'memory_proposal' && !draft.sourceAttemptId) {
        await this.generationReferences.withClient(client).validateDraftSource(projectId, draft);
      }
      if (draft.sourceAttemptId) {
        const references = this.generationReferences.withClient(client);
        await references.validateDraftSource(projectId, draft);
        if (['memory_proposal', 'chapter_scenes', 'chapter_version', 'chapter_summary'].includes(draft.targetType)) {
          const task = await references.task(projectId, draft.sourceTaskId!);
          await references.chapterTarget(projectId, task.chapterId!);
        } else if (draft.targetType === 'volumes') {
          await references.ensureProject(projectId);
        } else if (draft.targetType === 'chapter_plans') {
          if (draft.targetId && draft.targetId !== projectId) {
            await references.planningVolumeTarget(projectId, draft.targetId);
          } else {
            await references.ensureProject(projectId);
          }
        } else if (draft.targetType === 'chapter_plan') {
          await references.planningChapterPlanTarget(projectId, draft.targetId!);
        } else if (draft.targetType !== 'project_profile' && !draft.targetType.startsWith('story_')) {
          const task = await references.task(projectId, draft.sourceTaskId!);
          await references.target(projectId, task.chapterId!, task.sceneId!);
        }
      }
      if (draft.status === 'applied') return draft;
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
    }, true);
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

  private async changePendingDraft<T>(
    projectId: string,
    draftId: string,
    change: (client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraftRow']>>) => Promise<T>,
    options: boolean | ChangePendingDraftOptions = false,
  ): Promise<T> {
    const resolved: ChangePendingDraftOptions = typeof options === 'boolean' ? { replayPartialApply: options } : options;
    const normalizedId = requiredTrimmed(draftId, 'draftId');
    return this.prisma.$transaction(async (tx) => {
      const scoped = new AiDraftsService(tx as unknown as PrismaService);
      const first = await scoped.getDraftRow(projectId, normalizedId);
      // Memory owners and chapter reorder take chapter-order before project/row locks.
      // Only this target joins that protocol; existing draft targets retain their lock order.
      if (first.targetType === 'memory_proposal') await lockChapterOrder(tx, projectId);
      await lockProject(tx, projectId, first.targetType === 'project_profile' || first.targetType.startsWith('story_') || first.targetType === 'volumes' || first.targetType === 'chapter_plans');
      if (first.targetId && ['scene_plan', 'scene_version', 'scene_summary', 'scene_handoff'].includes(first.targetType)) {
        const scene = await this.scenesService.withClient(tx).getHistoricalScene(projectId, first.targetId);
        if (scene) {
          await lockChapter(tx, projectId, scene.chapterId);
          await lockScene(tx, projectId, scene.id);
        }
      } else if (first.targetId && ['memory_proposal', 'chapter_version', 'chapter_summary', 'chapter_scenes'].includes(first.targetType)) {
        await lockChapter(tx, projectId, first.targetId, true);
      } else if (first.targetId && first.targetType === 'chapter_plan') {
        await lockChapterPlan(tx, projectId, first.targetId);
      }
      await lockDraft(tx, projectId, normalizedId);
      const draft = await scoped.getDraftRow(projectId, normalizedId);
      if (first.targetType === 'memory_proposal' && (draft.targetType !== first.targetType || draft.targetId !== first.targetId)) {
        throw new ConflictException('memory proposal target changed while acquiring locks');
      }
      if (resolved.requiredTargetType && draft.targetType !== resolved.requiredTargetType) {
        throw new BadRequestException(`GeneratedDraft ${normalizedId} is ${draft.targetType}; only ${resolved.requiredTargetType} drafts support this operation`);
      }
      if (draft.status !== 'pending' && !(resolved.replayPartialApply && draft.status === 'applied'
        && ((draft.targetType === 'memory_proposal' && draft.appliedTargetId)
          || (draft.targetType === 'scene_version' && draft.appliedTargetId && jsonObject(draft.payload).partialEdit === true)))) {
        const message = `GeneratedDraft ${normalizedId} is ${draft.status}; only pending drafts can be changed`;
        throw resolved.nonPendingConflict ? new ConflictException(message) : new BadRequestException(message);
      }
      return change(tx, draft);
    });
  }

  private extractWritingReviewIssueIds(payload: JsonRecord): string[] {
    if (!Array.isArray(payload.issues)) return [];
    const ids: string[] = [];
    for (const raw of payload.issues) {
      const issue = jsonObjectSafe(raw);
      const id = optionalStringFromPayload(issue, 'id');
      if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
  }

  private normalizeWritingReviewItemStatuses(payload: JsonRecord, metadata: JsonRecord): Record<string, WritingReviewItemStatus> {
    const existing = jsonObjectSafe(metadata.itemStatuses);
    const statuses: Record<string, WritingReviewItemStatus> = {};
    for (const id of this.extractWritingReviewIssueIds(payload)) {
      const raw = existing[id];
      statuses[id] = typeof raw === 'string' && (WRITING_REVIEW_ITEM_STATUSES as readonly string[]).includes(raw)
        ? (raw as WritingReviewItemStatus)
        : 'open';
    }
    return statuses;
  }

  private resolveWritingReviewTarget(draft: { targetId?: string | null; payload: unknown; generationMetadata?: unknown }) {
    const metadata = jsonObjectSafe(draft.generationMetadata);
    const payload = jsonObjectSafe(draft.payload);
    const baseVersionId = optionalStringFromPayload(metadata, 'baseVersionId')
      ?? optionalStringFromPayload(payload, 'baseVersionId')
      ?? null;
    const rawKind = optionalStringFromPayload(metadata, 'targetKind')
      ?? optionalStringFromPayload(payload, 'targetKind')
      ?? null;
    const rawSceneId = optionalStringFromPayload(metadata, 'sceneId')
      ?? optionalStringFromPayload(payload, 'sceneId')
      ?? null;
    const rawChapterId = optionalStringFromPayload(metadata, 'chapterId')
      ?? optionalStringFromPayload(payload, 'chapterId')
      ?? null;
    const targetKind: 'scene' | 'chapter' | null = rawKind === 'scene' || rawKind === 'chapter'
      ? rawKind
      : rawSceneId ? 'scene' : rawChapterId ? 'chapter' : null;
    const fallbackTargetId = typeof draft.targetId === 'string' && draft.targetId.trim() ? draft.targetId.trim() : null;
    const sceneId = targetKind === 'scene' ? (rawSceneId ?? fallbackTargetId) : null;
    const chapterId = targetKind === 'chapter' ? (rawChapterId ?? fallbackTargetId) : rawChapterId;
    return { metadata, payload, targetKind, sceneId, chapterId, baseVersionId };
  }

  private async attachWritingReviewDerivedFields<
    T extends { targetType: string; targetId?: string | null; payload: unknown; generationMetadata?: unknown; updatedAt: Date },
  >(projectId: string, draft: T, client?: TxClient): Promise<DraftWithDerivedFields<T>> {
    const [enriched] = await this.attachWritingReviewDerivedFieldsBatch(projectId, [draft], client);
    return enriched;
  }

  private async attachWritingReviewDerivedFieldsBatch<
    T extends { targetType: string; targetId?: string | null; payload: unknown; generationMetadata?: unknown; updatedAt: Date },
  >(projectId: string, drafts: T[], client?: TxClient): Promise<Array<DraftWithDerivedFields<T>>> {
    if (!drafts.some((draft) => draft.targetType === 'writing_review')) return drafts;

    const resolvedByIndex = new Map<number, ReturnType<AiDraftsService['resolveWritingReviewTarget']>>();
    const sceneIds: string[] = [];
    const chapterIds: string[] = [];

    drafts.forEach((draft, index) => {
      if (draft.targetType !== 'writing_review') return;
      const resolved = this.resolveWritingReviewTarget(draft);
      resolvedByIndex.set(index, resolved);
      if (resolved.targetKind === 'scene' && resolved.sceneId) sceneIds.push(resolved.sceneId);
      else if (resolved.targetKind === 'chapter' && resolved.chapterId) chapterIds.push(resolved.chapterId);
    });

    const scenesReader = client && typeof this.scenesService.withClient === 'function'
      ? this.scenesService.withClient(client)
      : this.scenesService;
    const chaptersReader = client && typeof this.chaptersService.withClient === 'function'
      ? this.chaptersService.withClient(client)
      : this.chaptersService;

    const [sceneVersions, chapterVersions] = await Promise.all([
      sceneIds.length ? scenesReader.findCurrentVersionIdsForDrafts(projectId, sceneIds) : Promise.resolve(new Map<string, string | null>()),
      chapterIds.length ? chaptersReader.findCurrentVersionIdsForDrafts(projectId, chapterIds) : Promise.resolve(new Map<string, string | null>()),
    ]);

    return drafts.map((draft, index) => {
      const resolved = resolvedByIndex.get(index);
      if (!resolved) return draft;
      let isStale = true;
      if (resolved.targetKind === 'scene' && resolved.sceneId && sceneVersions.has(resolved.sceneId)) {
        const currentVersionId = sceneVersions.get(resolved.sceneId) ?? null;
        isStale = currentVersionId
          ? isDerivedRecordStale({ versionId: resolved.baseVersionId, updatedAt: draft.updatedAt }, { id: currentVersionId })
          : Boolean(resolved.baseVersionId);
      } else if (resolved.targetKind === 'chapter' && resolved.chapterId && chapterVersions.has(resolved.chapterId)) {
        const currentVersionId = chapterVersions.get(resolved.chapterId) ?? null;
        isStale = currentVersionId
          ? isDerivedRecordStale({ versionId: resolved.baseVersionId, updatedAt: draft.updatedAt }, { id: currentVersionId })
          : Boolean(resolved.baseVersionId);
      }
      const itemStatuses = this.normalizeWritingReviewItemStatuses(resolved.payload, resolved.metadata);
      const generationMetadata = { ...resolved.metadata, itemStatuses };
      return { ...draft, generationMetadata, isStale };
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
    return this.publishGenerationOutputs(client, { projectId, taskId: task.id, attemptId: attempt.id }, outputs.map((output) => ({
      ...output, targetType: sceneTaskTargets[type], targetId: task.sceneId,
      draftType: type, previousDraftId: task.sourceDraftId, metadata: { supersession },
    })), (record) => {
      if (!record.payload || typeof record.payload !== 'object' || Array.isArray(record.payload)) throw new BadRequestException('generated payload must be an object');
      if (type === 'generateScene' && (typeof record.payload.content !== 'string' || !record.payload.content.trim())) throw new BadRequestException('scene body requires content');
    });
  }

  async publishGenerationOutputs(
    client: Prisma.TransactionClient,
    meta: { projectId: string | null; taskId: string; attemptId: string },
    records: DraftOutputRecordInput[],
    validateRecord?: (record: DraftOutputRecordInput) => void,
  ) {
    const results = [];
    for (const [outputIndex, record] of records.entries()) {
      const source = {
        sourceTaskId: meta.taskId, sourceAttemptId: meta.attemptId, outputIndex,
        targetType: record.targetType, targetId: record.targetId,
      };
      await this.generationReferences.withClient(client).validateDraftSource(meta.projectId, source, true);
      validateRecord?.(record);
      results.push(await client.generatedDraft.create({
        data: {
          projectId: meta.projectId, ...source, draftType: record.draftType,
          payload: record.payload, textPreview: record.textPreview,
          previousDraftId: record.previousDraftId ?? null,
          generationMetadata: record.metadata, status: 'pending',
        },
      }));
    }
    return results;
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
    if (draft.targetType === 'memory_proposal') return this.applyMemoryProposal(client, draft, dto);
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
    if (isStoryWorldTarget(draft.targetType)) return this.applyStoryWorldEntity(client, draft);
    throw new BadRequestException(`Applying targetType ${draft.targetType} is not supported in AI Draft P1`);
  }

  private async applyMemoryProposal(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>, dto: ApplyAiDraftDto) {
    const projectId = draft.projectId!;
    const payload = jsonObject(draft.payload);
    validateWrite(payload, fields('chapterId sceneId sourceVersionId', { chapterOrder: 'integer', operations: 'json' }));
    if (draft.draftType !== 'extractFacts') throw new BadRequestException('memory proposal requires extractFacts draftType');
    const chapter = await this.ensureChapterBoundary(client, projectId, draft.targetId, 'chapterId');
    if (payload.chapterId !== chapter.id || payload.chapterOrder !== chapter.orderIndex) {
      throw new BadRequestException('memory proposal chapterId/chapterOrder must match the current target chapter');
    }
    const sceneId = payload.sceneId == null ? null : requiredTrimmed(payload.sceneId, 'sceneId');
    if (sceneId) {
      await lockScene(client, projectId, sceneId);
      const scene = await this.ensureSceneBoundary(client, projectId, sceneId, 'sceneId');
      if (scene.chapterId !== chapter.id) throw new BadRequestException('sceneId must belong to the target chapter');
    }
    if (draft.sourceTaskId) {
      const references = this.generationReferences.withClient(client);
      const task = await references.task(projectId, draft.sourceTaskId);
      if (task.type !== 'extractFacts' || task.status !== 'succeeded' || !task.inputFrozenAt
        || task.chapterId !== chapter.id || (task.sceneId ?? null) !== sceneId) {
        throw new BadRequestException('memory source must be a frozen succeeded extractFacts task matching chapter/scene');
      }
      // References owns the task/attempt/output triplet; memory never uses its legacy fallback.
      await references.validateDraftSource(projectId, draft);
      const metadata = jsonObject(draft.generationMetadata, 'generationMetadata');
      const source = jsonObject(metadata.extractionSource, 'extractionSource');
      const sourceId = requiredTrimmed(source.id, 'extractionSource.id');
      const isVersion = source.sourceType === 'chapter_version' || source.sourceType === 'scene_version';
      if (!Object.prototype.hasOwnProperty.call(metadata, 'sceneId')
        || !Object.prototype.hasOwnProperty.call(metadata, 'sourceVersionId')
        || !Object.prototype.hasOwnProperty.call(payload, 'sceneId')
        || !Object.prototype.hasOwnProperty.call(payload, 'sourceVersionId')
        || metadata.sceneId !== sceneId || (payload.sourceVersionId ?? null) !== metadata.sourceVersionId
        || metadata.sourceVersionId !== (isVersion ? sourceId : null)) {
        throw new BadRequestException('memory proposal scene/sourceVersion must match immutable extraction source');
      }
      const chapters = this.chaptersService.withClient(client);
      const scenes = this.scenesService.withClient(client);
      // Lock only the immutable source row after chapter/draft/scene locks, then read via its owner.
      // contentHash remains generation evidence; this verifies source identity and withdrawal.
      if (source.sourceType === 'chapter_version' && sceneId === null) {
        const version = await chapters.getVersion(projectId, sourceId, true);
        if (version.chapterId !== chapter.id || !version.content.trim()) throw new BadRequestException('chapter version extraction source unavailable');
      } else if (source.sourceType === 'scene_version' && sceneId !== null) {
        const version = await scenes.getVersion(projectId, sourceId, true);
        if (version.chapterId !== chapter.id || version.sceneId !== sceneId || !version.content.trim()) throw new BadRequestException('scene version extraction source unavailable');
      } else if (source.sourceType === 'chapter_summary' && sceneId === null) {
        const summary = await chapters.getSummary(projectId, sourceId, true);
        if (summary.chapterId !== chapter.id || summary.canonStatus !== 'confirmed' || !summary.summary.trim()) throw new BadRequestException('chapter summary extraction source unavailable');
      } else if (source.sourceType === 'scene_summary' && sceneId !== null) {
        const summary = await scenes.getSummary(projectId, sourceId, true);
        if (summary.chapterId !== chapter.id || summary.sceneId !== sceneId || summary.canonStatus !== 'confirmed' || !summary.summary.trim()) throw new BadRequestException('scene summary extraction source unavailable');
      } else throw new BadRequestException('memory extraction source type does not match chapter/scene');
    } else if (payload.sourceVersionId != null) {
      const versionId = requiredTrimmed(payload.sourceVersionId, 'sourceVersionId');
      if (sceneId) {
        const version = await this.scenesService.withClient(client).getVersion(projectId, versionId);
        if (version.sceneId !== sceneId || version.chapterId !== chapter.id) throw new BadRequestException('sourceVersionId must belong to the proposal scene/chapter');
      } else {
        const version = await this.chaptersService.withClient(client).getVersion(projectId, versionId);
        if (version.chapterId !== chapter.id) throw new BadRequestException('sourceVersionId must belong to the proposal chapter');
      }
    }
    if (!Array.isArray(payload.operations)) throw new BadRequestException('operations must be an array');
    const operations = payload.operations.map(value => {
      const operation = jsonObject(value, 'operation');
      validateWrite(operation, fields('targetMemoryId evidenceSummary conflictReason', {
        action: 'nonNullString', type: 'nonNullString', title: 'nonNullString', content: 'nonNullString',
        importance: 'integer', readerKnows: 'json', payoffHintChapterOrder: 'nullableInteger',
        entityLinks: 'json', touchesPinned: 'boolean',
      }));
      if (!['create', 'update', 'close', 'supersede', 'conflict'].includes(String(operation.action))) throw new BadRequestException('operation action is invalid');
      if (!['fact', 'thread', 'secret'].includes(String(operation.type))) throw new BadRequestException('operation type is invalid');
      requiredTrimmed(operation.title, 'title');
      requiredTrimmed(operation.content, 'content');
      if (operation.action === 'create') {
        if (operation.targetMemoryId != null) throw new BadRequestException('create cannot target existing memory');
      } else requiredTrimmed(operation.targetMemoryId, 'targetMemoryId');
      if (operation.importance !== undefined && (Number(operation.importance) < 1 || Number(operation.importance) > 5)) throw new BadRequestException('importance must be between 1 and 5');
      if (operation.readerKnows != null && (operation.type !== 'secret' || typeof operation.readerKnows !== 'boolean')) throw new BadRequestException('readerKnows is only valid for secret');
      if (operation.payoffHintChapterOrder != null && (operation.type !== 'thread' || Number(operation.payoffHintChapterOrder) < 0)) throw new BadRequestException('payoffHintChapterOrder is only valid for thread');
      if (operation.entityLinks !== undefined) {
        if (!Array.isArray(operation.entityLinks)) throw new BadRequestException('entityLinks must be an array');
        for (const value of operation.entityLinks) {
          const link = jsonObject(value, 'entityLink');
          validateWrite(link, fields('', { entityType: 'nonNullString', entityId: 'nonNullString', role: 'nonNullString' }));
          requiredTrimmed(link.entityId, 'entityId');
          if (!['character', 'location', 'faction', 'species', 'world_rule', 'ability', 'story_item'].includes(String(link.entityType))
            || !['about', 'knows'].includes(String(link.role))
            || (link.role === 'knows' && operation.type !== 'secret')) throw new BadRequestException('entityLink type/role is invalid');
        }
      }
      return operation;
    });
    const selectedIndexes = this.resolveSelectedIndexes(operations.length, dto.selectedIndexes)
      .filter(index => dto.selectedIndexes !== undefined || operations[index].action !== 'conflict');
    const memory = this.novelMemoryService.withClient(client);
    const appliedMemoryIds: string[] = [];
    for (const index of selectedIndexes) {
      const operation = operations[index];
      if (operation.action === 'conflict') continue;
      const data = Object.fromEntries(['type', 'title', 'content', 'importance', 'readerKnows', 'payoffHintChapterOrder', 'evidenceSummary', 'entityLinks']
        .filter(key => operation[key] !== undefined).map(key => [key, operation[key]])) as unknown as CreateMemoryEntryDto;
      const generated = {
        ...data, status: 'active', trustState: 'confirmed', sourceType: 'generated_draft', sourceId: draft.id,
        originChapterId: chapter.id, originChapterOrder: chapter.orderIndex, originSceneId: sceneId,
      };
      let result;
      if (operation.action === 'create') result = await memory.createEntry(projectId, generated);
      else {
        const targetId = requiredTrimmed(operation.targetMemoryId, 'targetMemoryId');
        const target = await memory.getEntry(projectId, targetId);
        if (target.supersededById) throw new ConflictException('Memory has already been superseded');
        if (operation.action === 'update') result = await memory.updateEntry(projectId, targetId, { ...data, allowPinnedOverride: dto.allowPinnedOverride });
        else if (operation.action === 'close') result = await memory.closeEntry(projectId, targetId, { allowPinnedOverride: dto.allowPinnedOverride });
        else result = await memory.supersedeEntry(projectId, targetId, { ...generated, allowPinnedOverride: dto.allowPinnedOverride });
      }
      appliedMemoryIds.push(result.id);
    }
    await memory.clearChapterEntriesReview(projectId, chapter.id);
    return { type: 'memory_proposal', id: chapter.id, metadata: {
      selectedIndexes, selectedCount: selectedIndexes.length, appliedCount: appliedMemoryIds.length,
      conflictCount: operations.filter(operation => operation.action === 'conflict').length, appliedMemoryIds,
    } };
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
    const volumes = payload.volumes;
    const indexes = this.resolveSelectedIndexes(volumes.length, dto.selectedIndexes);
    const service = this.planningService.withClient(client);
    const inputs = indexes.map((index) => {
      const item = jsonObject(volumes[index], `payload.volumes[${index}]`);
      const title = requiredTrimmed(item.title, `payload.volumes[${index}].title`);
      const goal = nullableStringFromPayload(item, 'goal') ?? undefined;
      const summary = nullableStringFromPayload(item, 'summary') ?? undefined;
      return { title, goal, summary };
    });
    const createdVolumeIds = (await service.createGeneratedVolumes(draft.projectId, inputs)).map((volume) => volume.id);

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
    const scenes = payload.scenes;
    const indexes = this.resolveSelectedIndexes(scenes.length, dto.selectedIndexes);

    const service = this.scenesService.withClient(client);
    const inputs = indexes.map((index) => {
      const item = jsonObject(scenes[index], `payload.scenes[${index}]`);
      const title = requiredTrimmed(item.title, `payload.scenes[${index}].title`);
      const goal = nullableStringFromPayload(item, 'goal') ?? undefined;
      const storyTimeLabel = nullableStringFromPayload(item, 'storyTimeLabel') ?? undefined;
      const povCharacterId = nullableStringFromPayload(item, 'povCharacterId') ?? undefined;
      const primaryLocationId = nullableStringFromPayload(item, 'primaryLocationId') ?? undefined;
      const outline = nullableStringFromPayload(item, 'outline') ?? undefined;
      const conflict = nullableStringFromPayload(item, 'conflict') ?? undefined;
      const choice = nullableStringFromPayload(item, 'choice') ?? undefined;
      const consequence = nullableStringFromPayload(item, 'consequence') ?? undefined;
      const readerPromise = nullableStringFromPayload(item, 'readerPromise') ?? undefined;
      const readerPayoff = nullableStringFromPayload(item, 'readerPayoff') ?? undefined;
      const nextHook = nullableStringFromPayload(item, 'nextHook') ?? undefined;
      const plan = goal || outline || conflict || choice || consequence || readerPromise || readerPayoff || nextHook
        ? {
          title: `${title} · 初始计划`,
          goal,
          outline,
          conflict,
          choice,
          consequence,
          readerPromise,
          readerPayoff,
          nextHook,
        } : undefined;
      return { scene: { title, goal, storyTimeLabel, povCharacterId, primaryLocationId }, plan };
    });
    const created = await service.createGeneratedScenesWithPlans(draft.projectId, chapter.id, draft.id, inputs);

    return {
      type: 'chapter_scenes',
      id: chapter.id,
      metadata: {
        appliedIndexes: indexes,
        appliedSceneIds: created.scenes.map((scene) => scene.id),
        appliedPlanIds: created.plans.map((plan) => plan.id),
      },
    };
  }

  private async applyStoryWorldEntity(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>) {
    if (!isStoryWorldTarget(draft.targetType)) throw new BadRequestException('unsupported story world target');
    const mapping = storyWorldTargets[draft.targetType];
    const spec = storyEntitySpecByTargetType(draft.targetType)!;
    const delegate = client[mapping.delegate] as unknown as StoryWorldDelegate;
    const payload = jsonObject(draft.payload);
    const metadata = jsonObject(draft.generationMetadata ?? {});
    const provided: JsonRecord = {};
    for (const field of spec.fields) {
      if (!Object.prototype.hasOwnProperty.call(payload, field.key) || payload[field.key] === undefined) continue;
      const value = payload[field.key];
      provided[field.key] = field.list ? storyAliases(value)
        : typeof value === 'string' ? value.trim() : value;
    }
    // Validate scalars before they can be interpreted as Prisma update operations.
    const scalarSchema = Object.fromEntries(spec.fields.map((field) =>
      [field.key, field.list ? 'strings' as const : field.numeric ? 'integer' as const : 'string' as const]));
    validateWrite(provided, scalarSchema);
    const reviewed = { ...provided, ...(payload.fieldStatus !== undefined ? { fieldStatus: payload.fieldStatus } : {}) };
    const issues = storyFieldIssues(reviewed, spec.fields, !draft.targetId);
    if (issues.length) throw new BadRequestException(issues.join('；'));
    const data = provided as Record<string, string | string[] | number | null>;
    if (!draft.targetId) {
      const identity = { [spec.nameField]: requiredTrimmed(data[spec.nameField], `payload.${spec.nameField}`) };
      const created = await delegate.create({
        data: { ...data, ...identity, projectId: draft.projectId, canonStatus: 'draft', sourceType: 'generated_draft', sourceId: draft.id } as StoryWorldCreate,
      });
      return { type: draft.targetType, id: created.id };
    }
    const where = { id: draft.targetId, projectId: draft.projectId, deletedAt: null };
    // Table identifiers come only from the fixed mapping; IDs remain bound values.
    // The row lock covers the following baseline read and write, including writers
    // that do not take the project's application lock.
    await client.$queryRaw(Prisma.sql`SELECT id FROM ${Prisma.raw(`"${mapping.table}"`)} WHERE id = ${draft.targetId} AND "projectId" = ${draft.projectId} FOR UPDATE`);
    const entity = await delegate.findFirst({ where });
    if (!entity || entity.canonStatus === 'archived') throw new BadRequestException('补全目标不可用');
    if (Object.prototype.hasOwnProperty.call(metadata, 'baselineUpdatedAt')) {
      const baseline = metadata.baselineUpdatedAt;
      if (typeof baseline !== 'string' || !Number.isFinite(Date.parse(baseline))
        || new Date(baseline).toISOString() !== baseline || entity.updatedAt.toISOString() !== baseline) {
        throw new ConflictException('资料已修改或补全基线无效，请重新生成补全建议');
      }
    }
    if (Object.prototype.hasOwnProperty.call(metadata, 'fieldKeys')) {
      const keys = metadata.fieldKeys;
      if (!Array.isArray(keys) || !keys.length || keys.some((key) => typeof key !== 'string' || !spec.fields.some((field) => field.key === key))) {
        throw new BadRequestException('补全字段范围无效');
      }
      if (Object.keys(data).some((key) => !keys.includes(key))) throw new BadRequestException('补全不能修改范围之外的字段');
    }
    if (!Object.keys(data).length) throw new BadRequestException('补全必须提供可写字段');
    if (entity.canonStatus === 'confirmed') {
      const current = entity as unknown as JsonRecord;
      if (Object.entries(data).some(([key, value]) => (value === null || (Array.isArray(value) && !value.length))
        && current[key] !== null && current[key] !== undefined && current[key] !== '' && (!Array.isArray(current[key]) || current[key].length))) {
        throw new BadRequestException('补全不能清空已确认内容');
      }
    }
    const updated = await delegate.update({ where, data });
    return { type: draft.targetType, id: updated.id };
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
    if (['partialEdit', 'baseVersionId', 'startOffset', 'endOffset', 'originalText', 'replacementText'].some((key) => Object.prototype.hasOwnProperty.call(payload, key))) {
      return this.applyScenePartialEdit(client, draft, dto, payload, scene.id);
    }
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

  private async applyScenePartialEdit(client: TxClient, draft: Awaited<ReturnType<AiDraftsService['getDraft']>>, dto: ApplyAiDraftDto, payload: JsonRecord, sceneId: string) {
    validateWrite(payload, fields('', {
      partialEdit: 'boolean', mode: 'nonNullString', baseVersionId: 'nonNullString',
      startOffset: 'number', endOffset: 'number', originalText: 'nonNullString',
      replacementText: 'nonNullString', changeSummary: 'nonNullString', wordCount: 'number',
    }));
    const { mode, baseVersionId, startOffset, endOffset, originalText, replacementText, changeSummary, wordCount } = payload;
    if (payload.partialEdit !== true || typeof mode !== 'string'
      || !['continue', 'rewrite_selection', 'expand_selection', 'condense_selection'].includes(mode)
      || typeof baseVersionId !== 'string' || !baseVersionId.trim()
      || typeof startOffset !== 'number' || typeof endOffset !== 'number'
      || !Number.isSafeInteger(startOffset) || !Number.isSafeInteger(endOffset)
      || startOffset < 0 || startOffset > endOffset
      || typeof originalText !== 'string' || typeof replacementText !== 'string' || !replacementText.trim()
      || typeof changeSummary !== 'string' || typeof wordCount !== 'number' || !Number.isSafeInteger(wordCount) || wordCount < 0
      || (mode === 'continue' ? startOffset !== endOffset || originalText !== '' : startOffset === endOffset || originalText.length === 0)) {
      throw new BadRequestException('payload must contain a valid partial edit anchor and replacement');
    }
    if (this.countWords(replacementText) < (mode === 'condense_selection' ? 5 : 20)) {
      throw new BadRequestException('partial edit replacement is too short');
    }
    const service = this.scenesService.withClient(client);
    const scene = await service.getScene(draft.projectId, sceneId);
    const conflict = () => new ConflictException('当前正文已变更，请基于最新正文重新选区');
    if (scene.currentVersionId !== baseVersionId.trim()) throw conflict();
    let base;
    try {
      base = await service.getVersion(draft.projectId, baseVersionId.trim());
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof BadRequestException) throw conflict();
      throw error;
    }
    if (base.sceneId !== scene.id || base.chapterId !== scene.chapterId || base.projectId !== draft.projectId
      || endOffset > base.content.length || base.content.slice(startOffset, endOffset) !== originalText) throw conflict();
    const content = base.content.slice(0, startOffset) + replacementText + base.content.slice(endOffset);
    const version = await service.createGeneratedVersion(draft.projectId, scene.id, {
      content, wordCount: this.countWords(content), basedOnVersionId: base.id,
      source: 'ai', sourceType: 'generated_draft', sourceId: draft.id, changeSummary,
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
      const chapter = await this.chaptersService.withClient(client).getChapter(projectId, id);
      if (chapter.status === 'archived') throw new BadRequestException('target_unavailable');
      return chapter;
    } catch (error) {
      if (error instanceof NotFoundException) throw new BadRequestException(`${label} ${id} does not belong to project ${projectId}`);
      throw error;
    }
  }

  private async ensureSceneBoundary(client: TxClient, projectId: string, sceneId: string | null, label: string) {
    const id = requiredTrimmed(sceneId, label);
    const scene = await this.scenesService.withClient(client).getHistoricalScene(projectId, id);
    if (!scene || scene.deletedAt) throw new BadRequestException(`${label} ${id} does not belong to project ${projectId}`);
    if (scene.canonStatus === 'archived') throw new BadRequestException('target_unavailable');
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
