import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { Prisma } from '@prisma/client';
import { BuildContextDto, contextPurposes, ContextPurpose } from './dto/build-context.dto';
import { validateWrite, writeSchemas } from '../../common/validation/write-input';
import { ProjectsService } from '../projects/projects.service';
import { PlanningService } from '../planning/planning.service';
import { ChaptersService } from '../chapters/chapters.service';
import { ScenesService } from '../scenes/scenes.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { CharactersService } from '../characters/characters.service';
import { LocationsService } from '../locations/locations.service';
import { FactionsService } from '../factions/factions.service';
import { SpeciesService } from '../species/species.service';
import { WorldRulesService } from '../world-rules/world-rules.service';
import { WorldItemsService } from '../world-items/world-items.service';
import { StoryItemsService } from '../story-items/story-items.service';
import { AbilitiesService } from '../abilities/abilities.service';
import { RelationshipsService } from '../relationships/relationships.service';
import { characterRoleOptions, missingStoryFields, storyCharacterFields, storyLocationFields } from '@ai-novel/shared-types';

type SourceRef = { type: string; id: string; label?: string };
type JsonRecord = Record<string, any>;
type AnyRecord = Record<string, any>;

type BuiltContext = {
  projectId: string;
  purpose: ContextPurpose;
  targetType: 'project' | 'volume' | 'chapter_plan' | 'chapter' | 'scene';
  targetId: string;
  chapterId?: string;
  sceneId?: string;
  payload: JsonRecord;
  sourceRefs: SourceRef[];
  tokenEstimate: number;
  metadata: JsonRecord;
  builderVersion: string;
};

const builderVersion = 'context-builder-p1';
const knownPurposes = new Set<ContextPurpose>(contextPurposes);
const topAssetLimit = 12;

function jsonStringChars(value: string) {
  let chars = value.length + 2;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code === 34 || code === 92 || [8, 9, 10, 12, 13].includes(code)) chars++;
    else if (code < 32) chars += 5;
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) index++;
      else chars += 5;
    } else if (code >= 0xdc00 && code <= 0xdfff) chars += 5;
  }
  return chars;
}

function estimateJsonChars(value: unknown): number {
  if (value == null) return 4;
  if (typeof value === 'string') return jsonStringChars(value);
  if (typeof value === 'number') return Number.isFinite(value) ? String(value).length : 4;
  if (typeof value === 'boolean') return value ? 4 : 5;
  if (value instanceof Date) return jsonStringChars(value.toISOString());
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + (estimateJsonChars(item) || 4), 2) + Math.max(0, value.length - 1);
  if (typeof value === 'object') {
    let chars = 2, count = 0;
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue;
      chars += jsonStringChars(key) + 1 + estimateJsonChars(item) + (count++ ? 1 : 0);
    }
    return chars;
  }
  return 0;
}

function trimId(value: string | null | undefined) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function positiveCount(value: number | undefined, fallback: number, max: number) {
  if (value === undefined || value === null) return fallback;
  if (!Number.isInteger(value) || value < 0) throw new BadRequestException('previousChapterCount must be a non-negative integer');
  return Math.min(value, max);
}

function addSourceRef(refs: SourceRef[], type: string, id: string | null | undefined, label?: string | null) {
  if (!id) return;
  if (refs.some((ref) => ref.type === type && ref.id === id)) return;
  refs.push({ type, id, ...(label ? { label } : {}) });
}

function compactRecord<T extends JsonRecord>(record: T): T {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined && value !== null && value !== '')) as T;
}

function pickFields(record: AnyRecord, fields: readonly string[]) {
  return compactRecord(Object.fromEntries(fields.map((field) => [field, record[field]])));
}

function pickProject(project: AnyRecord) {
  return pickFields(project, [
    'id', 'title', 'subtitle', 'logline', 'premise', 'coreIdea', 'mainPlot', 'storySeed',
    'eraBackground', 'summary', 'worldview', 'writingStyle', 'tone', 'pov',
    'targetLength', 'estimatedChapters', 'wordsPerChapter', 'language', 'protagonist',
  ]);
}

function pickChapter(chapter: AnyRecord) {
  return pickFields(chapter, ['id', 'volumeId', 'title', 'plannedTitle', 'goal', 'orderIndex', 'summary', 'status']);
}

function pickVolume(volume: AnyRecord | null) {
  if (!volume) return null;
  return compactRecord({ id: volume.id, title: volume.title, orderIndex: volume.orderIndex, summary: volume.summary, goal: volume.goal, status: volume.status });
}

function pickChapterPlan(plan: AnyRecord | null) {
  if (!plan) return null;
  return compactRecord({ id: plan.id, volumeId: plan.volumeId, chapterId: plan.chapterId, orderIndex: plan.orderIndex, title: plan.title, goal: plan.goal, outline: plan.outline, pov: plan.pov, constraints: plan.constraints, status: plan.status, canonStatus: plan.canonStatus });
}

function pickChapterVersion(version: AnyRecord | null) {
  if (!version) return null;
  const content = typeof version.content === 'string' ? version.content : '';
  return compactRecord({
    id: version.id,
    chapterId: version.chapterId,
    source: version.source,
    changeSummary: version.changeSummary,
    content,
    wordCount: content.replace(/\s+/g, '').length,
  });
}

function pickSceneVersionSummary(version: AnyRecord | null) {
  if (!version) return null;
  const content = typeof version.content === 'string' ? version.content : '';
  return compactRecord({
    id: version.id,
    sceneId: version.sceneId,
    source: version.source,
    changeSummary: version.changeSummary,
    content,
    wordCount: typeof version.wordCount === 'number' ? version.wordCount : content.replace(/\s+/g, '').length,
  });
}

function pickChapterSummary(summary: AnyRecord) {
  return compactRecord({ id: summary.id, chapterId: summary.chapterId, summary: summary.summary, keyEvents: summary.keyEvents, characterChanges: summary.characterChanges, newFacts: summary.newFacts, canonStatus: summary.canonStatus });
}

function pickScene(scene: AnyRecord) {
  return pickFields(scene, [
    'id', 'chapterId', 'title', 'goal', 'orderIndex', 'status', 'storyTimeLabel',
    'povCharacterId', 'primaryLocationId', 'currentPlanId', 'canonStatus',
  ]);
}

function pickScenePlan(plan: AnyRecord | null) {
  if (!plan) return null;
  return pickFields(plan, [
    'id', 'chapterId', 'sceneId', 'chapterPlanId', 'title', 'goal', 'outline',
    'conflict', 'choice', 'consequence', 'readerPromise', 'readerPayoff',
    'nextHook', 'constraints', 'canonStatus',
  ]);
}

function pickSceneSummary(summary: AnyRecord) {
  return pickFields(summary, [
    'id', 'chapterId', 'sceneId', 'summary', 'keyEvents', 'characterChanges',
    'locationChanges', 'factionChanges', 'worldRuleChanges', 'newFacts', 'readerVisibleInfo', 'canonStatus',
  ]);
}

function pickSceneHandoff(handoff: AnyRecord) {
  return pickFields(handoff, [
    'id', 'chapterId', 'sceneId', 'nextSceneId', 'readerKnows', 'actualChanges',
    'openQuestions', 'promisesOpened', 'promisesClosed', 'nextSceneMust', 'riskNotes', 'canonStatus',
  ]);
}

function pickNamedAsset(asset: AnyRecord) {
  const fields = [
    'id', 'name', 'title', 'type', 'role', 'summary', 'description', 'content', 'importance',
    'canonStatus', 'personality', 'motivation', 'background', 'appearance', 'voiceStyle',
    'arc', 'lifeStatus', 'currentState', 'relationshipMap', 'environment', 'atmosphere',
    'accessRule', 'dangerLevel', 'ideology', 'goal', 'structure', 'resources', 'lifespan',
    'reproduction', 'socialStructure', 'origin', 'function', 'effect', 'cost', 'limitation',
    'condition', 'exception', 'violationConsequence', 'isHardRule', 'isRevealed',
    'owner', 'location', 'progression', 'masteryNotes', 'countermeasure', 'visibility',
  ];
  return compactRecord({
    ...Object.fromEntries(fields.map((field) => [field, asset[field]])),
    type: asset.type ?? asset.locationType ?? asset.factionType ?? asset.speciesType ?? asset.itemType ?? asset.abilityType ?? asset.ruleType,
    role: asset.role ?? asset.narrativeRole,
  });
}

function pickDraft(draft: AnyRecord) {
  return compactRecord({ id: draft.id, targetType: draft.targetType, targetId: draft.targetId, draftType: draft.draftType, textPreview: draft.textPreview, payload: draft.payload, status: draft.status });
}

function pickStoryCharacter(character: AnyRecord) {
  return pickFields(character, [
    'id', 'name', 'aliases', 'roleType', 'kind', 'role', 'lifeStatus', 'personality',
    'motivation', 'background', 'appearance', 'voiceStyle', 'arc', 'importance', 'currentState',
  ]);
}

function pickStoryLocation(location: AnyRecord) {
  return pickFields(location, [
    'id', 'name', 'aliases', 'locationType', 'narrativeRole', 'summary', 'description',
    'environment', 'atmosphere', 'terrain', 'climate', 'lifecycleStatus', 'visibility',
    'accessRule', 'dangerLevel', 'importance',
  ]);
}

function pickGenre(projectGenre: AnyRecord) {
  const genre = projectGenre.genre ?? projectGenre;
  return compactRecord({ id: genre.id ?? projectGenre.genreId, name: genre.name, slug: genre.slug, isPrimary: projectGenre.isPrimary });
}

function pickTag(projectTag: AnyRecord) {
  const tag = projectTag.tag ?? projectTag;
  return compactRecord({ id: tag.id ?? projectTag.tagId, name: tag.name, slug: tag.slug });
}

@Injectable()
export class ContextBuilderService {
  private readonly previewCache = new Map<string, { built: BuiltContext; expiresAt: number }>();
  private readonly purposeBuilders: Partial<Record<ContextPurpose, (project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>) => Promise<BuiltContext>>> = {
    generate_project_profile: (project, dto) => this.buildGenerateProjectProfile(project, dto),
    generate_volume: (project, dto) => this.buildGenerateVolume(project, dto),
    generate_chapter_plan: (project, dto) => this.buildGenerateChapterPlan(project, dto),
    generate_chapter: (project, dto) => this.buildGenerateChapter(project, dto),
    summarize_chapter: (project, dto) => this.buildSummarizeChapter(project, dto),
    generate_chapter_scenes: (project, dto) => this.buildGenerateChapterScenes(project, dto),
    generate_scene_plan: (project, dto) => this.buildGenerateScene(project, dto),
    generate_scene: (project, dto) => this.buildGenerateScene(project, dto),
    summarize_scene: (project, dto) => this.buildSummarizeScene(project, dto),
    generate_characters: (project, dto) => this.buildGenerateStoryEntities(project, dto, 'characters'),
    generate_locations: (project, dto) => this.buildGenerateStoryEntities(project, dto, 'locations'),
  };

  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService = new ProjectsService(prisma),
    private readonly planning: PlanningService = new PlanningService(prisma),
    private readonly chapters: ChaptersService = new ChaptersService(prisma),
    private readonly scenes: ScenesService = new ScenesService(prisma),
    private readonly drafts: AiDraftsService = new AiDraftsService(prisma),
    private readonly characters: CharactersService = new CharactersService(prisma),
    private readonly locations: LocationsService = new LocationsService(prisma),
    private readonly factions: FactionsService = new FactionsService(prisma),
    private readonly species: SpeciesService = new SpeciesService(prisma),
    private readonly worldRules: WorldRulesService = new WorldRulesService(prisma),
    private readonly worldItems: WorldItemsService = new WorldItemsService(prisma),
    private readonly storyItems: StoryItemsService = new StoryItemsService(prisma),
    private readonly abilities: AbilitiesService = new AbilitiesService(prisma),
    private readonly relationships: RelationshipsService = new RelationshipsService(prisma),
  ) {}

  async preview(projectId: string, dto: BuildContextDto): Promise<BuiltContext> {
    const normalized = this.normalizeDto(dto);
    const buildContext = this.purposeBuilders[normalized.purpose];
    if (!buildContext) throw new BadRequestException(`Context purpose ${normalized.purpose} is not implemented in P1`);
    const key = JSON.stringify([projectId, normalized]);
    const cached = this.previewCache.get(key);
    this.previewCache.delete(key);
    const project = await this.ensureProject(projectId);
    if (cached && cached.expiresAt > Date.now() && await this.canReusePreview(project, normalized, cached.built)) {
      return cached.built;
    }
    const built = await buildContext(project, normalized);
    for (const [entryKey, entry] of this.previewCache) if (entry.expiresAt <= Date.now()) this.previewCache.delete(entryKey);
    this.previewCache.set(key, { built: structuredClone(built), expiresAt: Date.now() + 10_000 });
    if (this.previewCache.size > 50) this.previewCache.delete(this.previewCache.keys().next().value!);
    return built;
  }

  private async canReusePreview(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>, built: BuiltContext) {
    if (JSON.stringify(pickProject(project)) !== JSON.stringify(built.payload.project)) return false;
    if (built.chapterId) {
      const chapter = await this.ensureChapter(project.id, built.chapterId);
      if (JSON.stringify(pickChapter(chapter)) !== JSON.stringify(built.payload.chapter)) return false;
      if ((chapter.currentVersionId ?? null) !== (built.payload.currentVersion?.id ?? null)
        && built.targetType === 'chapter' && dto.purpose !== 'generate_chapter_scenes') return false;
    }
    if (built.sceneId) {
      const scene = await this.scenes.getScene(project.id, built.sceneId);
      if (scene.canonStatus === 'archived') throw new NotFoundException(`Scene ${scene.id} not found in project ${project.id}`);
      if (dto.chapterId && dto.chapterId !== scene.chapterId) throw new BadRequestException('scene does not belong to the supplied chapterId');
      if (JSON.stringify(pickScene(scene)) !== JSON.stringify(built.payload.scene)) return false;
      if (dto.purpose !== 'generate_scene_plan' && (scene.currentVersionId ?? null) !== (built.payload.currentVersion?.id ?? null)) return false;
    }
    if (dto.volumeId && !await this.planning.findActiveVolume(project.id, dto.volumeId)) throw new NotFoundException(`Volume ${dto.volumeId} not found in project ${project.id}`);
    if (dto.planId) {
      const plan = await this.planning.findActiveChapterPlan(project.id, dto.planId);
      if (!plan) throw new NotFoundException(`ChapterPlan ${dto.planId} not found in project ${project.id}`);
      if (plan.status === 'archived' || plan.canonStatus === 'archived') throw new BadRequestException('已归档的章节计划不能补写');
      if (JSON.stringify(pickChapterPlan(plan)) !== JSON.stringify(built.payload.targetPlan)) return false;
    }
    if (dto.purpose === 'generate_characters' || dto.purpose === 'generate_locations') {
      const [characters, locations] = await Promise.all([
        this.characters.listSelectedForContext(project.id, dto.selectedCharacterIds ?? []),
        this.locations.listSelectedForContext(project.id, dto.selectedLocationIds ?? []),
      ]);
      if ([...characters, ...locations].some((row) => row.canonStatus === 'archived')) throw new BadRequestException('archived story entities cannot be selected as preparation context');
      if (JSON.stringify(characters.map(pickStoryCharacter)) !== JSON.stringify((built.payload.selectedCharacters ?? []).map(pickStoryCharacter))
        || JSON.stringify(locations.map(pickStoryLocation)) !== JSON.stringify((built.payload.selectedLocations ?? []).map(pickStoryLocation))) return false;
    }
    const drafts = await this.findSelectedDrafts(project.id, dto, built.targetId);
    return JSON.stringify(drafts.map(pickDraft)) === JSON.stringify((built.payload.selectedDrafts ?? []).map(pickDraft));
  }

  async getStoryFeedbackSources(projectId: string, ids: string[], kind: 'characters' | 'locations') {
    if (!ids.length) return [];
    const sources = await this.drafts.listForContext(projectId, ids);
    const allowed = kind === 'characters' ? ['story_character', 'story_relationship'] : ['story_location'];
    if (sources.length !== new Set(ids).size || sources.some((source) => !allowed.includes(source.targetType))) throw new BadRequestException('feedback sources must be pending suggestions of the selected kind in this project');
    const applied = await this.drafts.listAppliedStoryCharacters(projectId, [...new Set(sources.map((source) => source.sourceTaskId).filter((id): id is string => Boolean(id)))]);
    return sources.map((source) => {
      if (source.targetType !== 'story_relationship') return source;
      const payload = source.payload as Record<string, unknown>;
      const endpoint = (key: unknown) => {
        const matching = applied.find((draft) => draft.sourceTaskId === source.sourceTaskId && (draft.payload as Record<string, unknown>).key === key);
        return matching?.appliedTargetId ?? key;
      };
      return { ...source, payload: { ...payload, sourceKey: endpoint(payload.sourceKey), targetKey: endpoint(payload.targetKey) } };
    });
  }

  async storyPreparationDetails(projectId: string, input: {
    mode?: string; kind: 'characters' | 'locations'; castDraftId?: string; selectedCastKeys?: string[];
    targetIds?: string[]; chapterId?: string; sceneId?: string; sourceType?: 'planning' | 'manuscript';
  }) {
    await this.ensureProject(projectId);
    const details: JsonRecord = {};
    if (input.mode === 'prepare') {
      if (!input.castDraftId) throw new BadRequestException('请先识别并审阅故事角色');
      const catalog = await this.drafts.getDraft(projectId, input.castDraftId);
      if (catalog.targetType !== 'story_cast' || catalog.status !== 'pending') throw new BadRequestException('角色目录不可用');
      const cast = (catalog.payload as JsonRecord).cast;
      if (!Array.isArray(cast)) throw new BadRequestException('角色目录格式无效');
      const keys = new Set(input.selectedCastKeys ?? []);
      const selected = cast.filter((member: JsonRecord) => keys.has(member.key));
      if (selected.length !== keys.size) throw new BadRequestException('所选角色不在目录内');
      if (selected.some((member: JsonRecord) => typeof member.name !== 'string' || !member.name.trim()
        || !Array.isArray(member.aliases) || member.aliases.some((alias: unknown) => typeof alias !== 'string')
        || !characterRoleOptions.some((option) => option.value === member.roleType))) throw new BadRequestException('目录身份格式无效');
      const [directory, pending] = await Promise.all([
        this.characters.listNameDirectoryForContext(projectId), this.drafts.listDrafts(projectId, { status: 'pending' }),
      ]);
      if (selected.some((member: JsonRecord) => {
        const names = [member.name, ...(member.aliases ?? [])];
        return directory.some((item) => [item.name, ...(item.aliases ?? [])].some((name) => names.includes(name)))
          || pending.some((item) => item.targetType === 'story_character' && !item.targetId
            && [((item.payload as JsonRecord).name), ...((item.payload as JsonRecord).aliases ?? [])].some((name) => names.includes(name)));
      })) throw new BadRequestException('所选角色已有档案或待审建议，请刷新目录');
      details.requiredCharacters = selected;
      details.catalogSource = { id: catalog.id, updatedAt: catalog.updatedAt.toISOString() };
    }
    if (input.mode === 'complete') {
      const fields = input.kind === 'characters' ? storyCharacterFields : storyLocationFields;
      const targets = await (input.kind === 'characters'
        ? this.characters.listSelectedForContext(projectId, input.targetIds ?? [])
        : this.locations.listSelectedForContext(projectId, input.targetIds ?? []));
      if (targets.some((item) => item.canonStatus === 'archived')) throw new BadRequestException('已归档资料不能补全');
      details.completionTargets = targets.map((item) => ({
        targetId: item.id, current: item, baselineUpdatedAt: item.updatedAt.toISOString(),
        missingFields: missingStoryFields(item, fields).map((field) => field.key),
      })).filter((item) => item.missingFields.length);
      if (!details.completionTargets.length) throw new BadRequestException('所选资料没有缺失字段');
    }
    if (input.mode === 'classify') {
      const targets = await this.relationships.listSelectedForContext(projectId, input.targetIds ?? []);
      if (targets.some((item) => item.sourceType !== 'character' || item.targetType !== 'character' || item.canonStatus === 'archived')) {
        throw new BadRequestException('仅可整理未归档的人物关系');
      }
      details.relationshipTargets = targets.map((item) => ({ ...item, targetId: item.id, endpointTargetId: item.targetId, baselineUpdatedAt: item.updatedAt.toISOString() }));
    }
    if (input.mode === 'extract') {
      if (!input.chapterId && !input.sceneId) throw new BadRequestException('请选择创作材料所在章节或场景');
      if (!['planning', 'manuscript'].includes(input.sourceType ?? '')) throw new BadRequestException('请选择规划或正文材料');
      if (input.sceneId) {
        const profile = await this.scenes.getProfile(projectId, input.sceneId);
        const chapter = await this.ensureChapter(projectId, profile.scene.chapterId);
        if (profile.scene.canonStatus === 'archived' || (input.chapterId && profile.scene.chapterId !== input.chapterId)) throw new BadRequestException('场景来源不可用');
        const source = input.sourceType === 'planning' ? profile.currentPlan : profile.currentVersion;
        if (!source || ('canonStatus' in source && source.canonStatus === 'archived')) throw new BadRequestException('该场景尚无可用的所选材料');
        details.sourceMaterial = { type: input.sourceType === 'planning' ? 'scene_plan' : 'scene_version', id: source.id, updatedAt: source.updatedAt.toISOString(), chapterId: chapter.id, sceneId: profile.scene.id, content: source };
      } else {
        const profile = await this.chapters.getProfile(projectId, input.chapterId!);
        if (profile.chapter.status === 'archived') throw new BadRequestException('章节来源不可用');
        const source = input.sourceType === 'planning'
          ? await this.planning.findChapterPlanForContext(projectId, profile.chapter.id) : profile.currentVersion;
        if (!source) throw new BadRequestException('该章节尚无所选材料');
        details.sourceMaterial = { type: input.sourceType === 'planning' ? 'chapter_plan' : 'chapter_version', id: source.id, updatedAt: source.updatedAt.toISOString(), chapterId: profile.chapter.id, content: source };
      }
    }
    return details;
  }

  async createSnapshot(projectId: string, dto: BuildContextDto) {
    const built = await this.preview(projectId, dto);
    this.previewCache.delete(JSON.stringify([projectId, this.normalizeDto(dto)]));
    return this.saveSnapshot(built);
  }

  saveNewProjectSnapshot(payload: Prisma.InputJsonObject, client: Prisma.TransactionClient) {
    return client.contextSnapshot.create({
      data: {
        projectId: null,
        purpose: 'generate_project_profile',
        targetType: 'new_project',
        builderVersion,
        tokenEstimate: Math.ceil(estimateJsonChars(payload) / 4),
        sourceRefs: [],
        payload,
      },
    });
  }

  saveSnapshot(built: BuiltContext, client: Prisma.TransactionClient = this.prisma) {
    return client.contextSnapshot.create({
      data: {
        projectId: built.projectId,
        purpose: built.purpose,
        targetType: built.targetType,
        targetId: built.targetId,
        chapterId: built.chapterId ?? null,
        sceneId: built.sceneId ?? null,
        builderVersion: built.builderVersion,
        tokenEstimate: built.tokenEstimate,
        metadata: built.metadata as any,
        sourceRefs: built.sourceRefs as any,
        payload: built.payload as any,
      },
    });
  }

  async listSnapshots(projectId: string) {
    await this.ensureProject(projectId);
    return this.prisma.contextSnapshot.findMany({ where: { projectId }, orderBy: [{ createdAt: 'desc' }] });
  }

  async getSnapshot(projectId: string, snapshotId: string, client: Prisma.TransactionClient = this.prisma) {
    await this.ensureProject(projectId, client);
    const id = trimId(snapshotId);
    if (!id) throw new BadRequestException('snapshotId is required');
    const snapshot = await client.contextSnapshot.findFirst({ where: { id, projectId } });
    if (!snapshot) throw new NotFoundException(`ContextSnapshot ${snapshotId} not found in project ${projectId}`);
    return snapshot;
  }

  async getTraceSnapshot(projectId: string | null, snapshotId: string) {
    const snapshot = await this.prisma.contextSnapshot.findUnique({ where: { id: snapshotId } });
    if (snapshot && snapshot.projectId !== projectId) throw new BadRequestException('context snapshot project boundary mismatch');
    return snapshot;
  }

  private normalizeDto(dto: BuildContextDto): Required<Pick<BuildContextDto, 'purpose' | 'includeDrafts' | 'selectedDraftIds' | 'previousChapterCount'>> & Pick<BuildContextDto, 'volumeId' | 'planId' | 'chapterId' | 'sceneId' | 'userInput' | 'userGuidance' | 'count' | 'selectedCharacterIds' | 'selectedLocationIds'> {
    validateWrite(dto, writeSchemas.context);
    if (!dto || typeof dto !== 'object') throw new BadRequestException('request body is required');
    const purpose = dto.purpose;
    if (!knownPurposes.has(purpose)) throw new BadRequestException(`purpose must be one of: ${contextPurposes.join(', ')}`);
    const selectedDraftIds = Array.isArray(dto.selectedDraftIds) ? [...new Set(dto.selectedDraftIds.map((id) => trimId(id)).filter(Boolean) as string[])] : [];
    const count = dto.count === undefined ? undefined : positiveCount(dto.count, 1, 12);
    return {
      purpose,
      volumeId: trimId(dto.volumeId),
      planId: trimId(dto.planId),
      chapterId: trimId(dto.chapterId),
      sceneId: trimId(dto.sceneId),
      includeDrafts: dto.includeDrafts === true,
      selectedDraftIds,
      previousChapterCount: positiveCount(dto.previousChapterCount, 3, 3),
      userInput: typeof dto.userInput === 'string' && dto.userInput.trim().length > 0 ? dto.userInput.trim() : undefined,
      userGuidance: typeof dto.userGuidance === 'string' && dto.userGuidance.trim().length > 0 ? dto.userGuidance.trim() : undefined,
      count,
      selectedCharacterIds: [...new Set(dto.selectedCharacterIds ?? [])],
      selectedLocationIds: [...new Set(dto.selectedLocationIds ?? [])],
    };
  }

  private async buildGenerateStoryEntities(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>, kind: 'characters' | 'locations') {
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);

    const [{ genres, tags }, selectedDrafts, characters, locations, relationships, factions, worldRules] = await Promise.all([
      this.projects.getContextTaxonomy(project.id),
      this.findSelectedDrafts(project.id, dto, project.id),
      this.characters.listForContext(project.id, topAssetLimit),
      this.locations.listForContext(project.id, topAssetLimit),
      this.relationships.listConfirmedForContext(project.id, topAssetLimit),
      this.factions.listForContext(project.id, topAssetLimit),
      this.worldRules.listForContext(project.id, topAssetLimit),
    ]);

    genres.forEach((item: AnyRecord) => addSourceRef(refs, 'genre', item.genreId ?? item.genre?.id, item.genre?.name));
    tags.forEach((item: AnyRecord) => addSourceRef(refs, 'tag', item.tagId ?? item.tag?.id, item.tag?.name));
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));
    characters.forEach((item) => addSourceRef(refs, 'character', item.id, item.name));
    locations.forEach((item) => addSourceRef(refs, 'location', item.id, item.name));
    relationships.forEach((item) => addSourceRef(refs, 'relationship', item.id, item.relationType));
    factions.forEach((item) => addSourceRef(refs, 'faction', item.id, item.name));
    worldRules.forEach((item) => addSourceRef(refs, 'world_rule', item.id, item.title));
    const [selectedCharacters, selectedLocations, characterDirectory, locationDirectory] = await Promise.all([
      this.characters.listSelectedForContext(project.id, dto.selectedCharacterIds ?? []),
      this.locations.listSelectedForContext(project.id, dto.selectedLocationIds ?? []),
      this.characters.listNameDirectoryForContext(project.id),
      this.locations.listNameDirectoryForContext(project.id),
    ]);
    if ([...selectedCharacters, ...selectedLocations].some((item) => item.canonStatus === 'archived')) throw new BadRequestException('archived story entities cannot be selected as preparation context');
    selectedCharacters.forEach((item) => addSourceRef(refs, 'character_candidate', item.id, item.name));
    selectedLocations.forEach((item) => addSourceRef(refs, 'location_candidate', item.id, item.name));

    const payload = compactRecord({
      project: pickProject(project),
      genres: genres.map(pickGenre),
      tags: tags.map(pickTag),
      request: { kind, count: dto.count, instruction: dto.userGuidance ?? dto.userInput ?? null },
      confirmed: {
        characters: characters.map(pickStoryCharacter),
        locations: locations.map(pickStoryLocation),
        relationships: relationships.map((item: AnyRecord) => compactRecord({ id: item.id, sourceType: item.sourceType, sourceId: item.sourceId, targetType: item.targetType, targetId: item.targetId, relationType: item.relationType, label: item.label, description: item.description })),
        factions: factions.map(pickNamedAsset),
        worldRules: worldRules.map(pickNamedAsset),
      },
      selectedDrafts: selectedDrafts.map((draft) => ({ ...pickDraft(draft), candidate: true, roundId: draft.sourceTaskId })),
      selectedCharacters: selectedCharacters.map((item) => ({ ...pickStoryCharacter(item), candidate: true })),
      selectedLocations: selectedLocations.map((item) => ({ ...pickStoryLocation(item), candidate: true })),
      existingNames: { characters: characterDirectory, locations: locationDirectory },
    });
    const pending = await this.drafts.listDrafts(project.id, { status: 'pending' });
    const pendingIdentity = (draft: AnyRecord) => ({ id: draft.id, payload: { name: draft.payload?.name, aliases: draft.payload?.aliases ?? [] } });
    const pendingCharacters = pending.filter((draft) => draft.targetType === 'story_character' && !draft.targetId).map(pendingIdentity);
    const pendingEntities = pending.filter((draft) => draft.targetType === (kind === 'characters' ? 'story_character' : 'story_location')
      && !draft.targetId && !dto.selectedDraftIds.includes(draft.id)).map(pendingIdentity);

    return this.completeBuild(project.id, dto.purpose, 'project', project.id, undefined, undefined, { ...payload, pendingCharacters, pendingEntities }, refs, dto);
  }

  private async buildGenerateProjectProfile(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);

    const [{ genres, tags }, selectedDrafts] = await Promise.all([
      this.projects.getContextTaxonomy(project.id),
      this.findSelectedDrafts(project.id, dto, project.id),
    ]);

    genres.forEach((item: AnyRecord) => addSourceRef(refs, 'genre', item.genreId ?? item.genre?.id, item.genre?.name));
    tags.forEach((item: AnyRecord) => addSourceRef(refs, 'tag', item.tagId ?? item.tag?.id, item.tag?.name));
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));

    const payload = compactRecord({
      project: pickProject(project),
      genres: genres.map(pickGenre),
      tags: tags.map(pickTag),
      userInput: dto.userInput,
      userGuidance: dto.userGuidance,
      selectedDrafts: selectedDrafts.map(pickDraft),
    });

    return this.completeBuild(project.id, dto.purpose, 'project', project.id, undefined, undefined, payload, refs, dto);
  }

  private async buildGenerateVolume(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);

    const [{ genres, tags }, volumes, plans, previousChapterSummaries, assets, selectedDrafts] = await Promise.all([
      this.projects.getContextTaxonomy(project.id),
      this.planning.listVolumesForContext(project.id),
      this.planning.listChapterPlansForContext(project.id, { limit: 40 }),
      this.chapters.listRecentConfirmedSummaries(project.id, dto.previousChapterCount),
      this.findTopAssets(project.id),
      this.findSelectedDrafts(project.id, dto, project.id),
    ]);

    genres.forEach((item: AnyRecord) => addSourceRef(refs, 'genre', item.genreId ?? item.genre?.id, item.genre?.name));
    tags.forEach((item: AnyRecord) => addSourceRef(refs, 'tag', item.tagId ?? item.tag?.id, item.tag?.name));
    volumes.forEach((volume) => addSourceRef(refs, 'volume', volume.id, volume.title));
    plans.forEach((plan) => addSourceRef(refs, 'chapter_plan', plan.id, plan.title));
    previousChapterSummaries.forEach((summary) => addSourceRef(refs, 'chapter_summary', summary.id));
    this.addAssetRefs(refs, assets);
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));

    const payload = compactRecord({
      project: pickProject(project),
      genres: genres.map(pickGenre),
      tags: tags.map(pickTag),
      request: compactRecord({
        count: dto.count ?? 3,
        userGuidance: dto.userGuidance ?? dto.userInput ?? null,
      }),
      existingVolumes: volumes.map((volume) => pickVolume(volume)),
      existingChapterPlans: plans.map((plan) => compactRecord({
        id: plan.id,
        volumeId: plan.volumeId,
        orderIndex: plan.orderIndex,
        title: plan.title,
        goal: plan.goal,
        status: plan.status,
        canonStatus: plan.canonStatus,
      })),
      previousChapterSummaries: previousChapterSummaries.map(pickChapterSummary),
      assets: this.pickAssets(assets),
      selectedDrafts: selectedDrafts.map((draft) => ({ ...pickDraft(draft), candidate: true })),
    });

    return this.completeBuild(project.id, dto.purpose, 'project', project.id, undefined, undefined, payload, refs, dto);
  }

  private async buildGenerateChapterPlan(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);

    if (dto.planId) {
      const targetPlan = await this.planning.findActiveChapterPlan(project.id, dto.planId);
      if (!targetPlan) throw new NotFoundException(`ChapterPlan ${dto.planId} not found in project ${project.id}`);
      if (targetPlan.status === 'archived' || targetPlan.canonStatus === 'archived') {
        throw new BadRequestException('已归档的章节计划不能补写');
      }
      addSourceRef(refs, 'chapter_plan', targetPlan.id, targetPlan.title);

      const [{ genres, tags }, allVolumes, siblingPlans, previousChapterSummaries, assets, characterDirectory, locationDirectory, selectedDrafts] = await Promise.all([
        this.projects.getContextTaxonomy(project.id),
        this.planning.listVolumesForContext(project.id),
        this.planning.listChapterPlansForContext(project.id, targetPlan.volumeId ? { volumeId: targetPlan.volumeId } : { unassignedOnly: true }),
        this.chapters.listRecentConfirmedSummaries(project.id, dto.previousChapterCount, targetPlan.volumeId ?? undefined),
        this.findTopAssets(project.id),
        this.characters.listNameDirectoryForContext(project.id),
        this.locations.listNameDirectoryForContext(project.id),
        this.findSelectedDrafts(project.id, dto, targetPlan.id),
      ]);

      const volume = targetPlan.volumeId ? allVolumes.find((item) => item.id === targetPlan.volumeId) ?? null : null;
      const linkedChapter = targetPlan.chapterId ? await this.chapters.getChapter(project.id, targetPlan.chapterId).catch(() => null) : null;

      genres.forEach((item: AnyRecord) => addSourceRef(refs, 'genre', item.genreId ?? item.genre?.id, item.genre?.name));
      tags.forEach((item: AnyRecord) => addSourceRef(refs, 'tag', item.tagId ?? item.tag?.id, item.tag?.name));
      if (volume) addSourceRef(refs, 'volume', volume.id, volume.title);
      if (linkedChapter) addSourceRef(refs, 'chapter', linkedChapter.id, linkedChapter.title);
      siblingPlans.forEach((plan) => addSourceRef(refs, 'chapter_plan', plan.id, plan.title));
      previousChapterSummaries.forEach((summary) => addSourceRef(refs, 'chapter_summary', summary.id));
      this.addAssetRefs(refs, assets);
      selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));

      const payload = compactRecord({
        project: pickProject(project),
        genres: genres.map(pickGenre),
        tags: tags.map(pickTag),
        request: compactRecord({
          planId: targetPlan.id,
          volumeId: targetPlan.volumeId ?? null,
          userGuidance: dto.userGuidance ?? dto.userInput ?? null,
        }),
        volume: pickVolume(volume),
        allVolumes: allVolumes.map((item) => compactRecord({ id: item.id, orderIndex: item.orderIndex, title: item.title, goal: item.goal })),
        targetPlan: pickChapterPlan(targetPlan),
        linkedChapter: linkedChapter ? pickChapter(linkedChapter) : null,
        siblingPlans: siblingPlans.map((plan) => compactRecord({
          id: plan.id,
          orderIndex: plan.orderIndex,
          title: plan.title,
          goal: plan.goal,
          pov: plan.pov,
          status: plan.status,
          isTarget: plan.id === targetPlan.id,
        })),
        previousChapterSummaries: previousChapterSummaries.map(pickChapterSummary),
        assets: this.pickAssets(assets),
        characterDirectory,
        locationDirectory,
        selectedDrafts: selectedDrafts.map((draft) => ({ ...pickDraft(draft), candidate: true })),
      });

      return this.completeBuild(project.id, dto.purpose, 'chapter_plan', targetPlan.id, linkedChapter?.id, undefined, payload, refs, dto);
    }

    let volume: AnyRecord | null = null;
    if (dto.volumeId) {
      volume = await this.planning.findActiveVolume(project.id, dto.volumeId);
      if (!volume) throw new NotFoundException(`Volume ${dto.volumeId} not found in project ${project.id}`);
      addSourceRef(refs, 'volume', volume.id, volume.title);
    }

    const targetId = volume?.id ?? project.id;
    const [{ genres, tags }, allVolumes, existingPlans, allPlans, previousChapterSummaries, assets, characterDirectory, locationDirectory, selectedDrafts] = await Promise.all([
      this.projects.getContextTaxonomy(project.id),
      this.planning.listVolumesForContext(project.id),
      this.planning.listChapterPlansForContext(project.id, volume ? { volumeId: volume.id } : { unassignedOnly: true }),
      this.planning.listChapterPlansForContext(project.id, { limit: 60 }),
      this.chapters.listRecentConfirmedSummaries(project.id, dto.previousChapterCount, volume ? volume.id : undefined),
      this.findTopAssets(project.id),
      this.characters.listNameDirectoryForContext(project.id),
      this.locations.listNameDirectoryForContext(project.id),
      this.findSelectedDrafts(project.id, dto, targetId),
    ]);

    genres.forEach((item: AnyRecord) => addSourceRef(refs, 'genre', item.genreId ?? item.genre?.id, item.genre?.name));
    tags.forEach((item: AnyRecord) => addSourceRef(refs, 'tag', item.tagId ?? item.tag?.id, item.tag?.name));
    allVolumes.forEach((item) => addSourceRef(refs, 'volume', item.id, item.title));
    existingPlans.forEach((plan) => addSourceRef(refs, 'chapter_plan', plan.id, plan.title));
    previousChapterSummaries.forEach((summary) => addSourceRef(refs, 'chapter_summary', summary.id));
    this.addAssetRefs(refs, assets);
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));

    const otherVolumePlans = allPlans
      .filter((plan) => (volume ? plan.volumeId !== volume.id : plan.volumeId !== null))
      .slice(0, 24)
      .map((plan) => compactRecord({ id: plan.id, volumeId: plan.volumeId, orderIndex: plan.orderIndex, title: plan.title, goal: plan.goal }));

    const payload = compactRecord({
      project: pickProject(project),
      genres: genres.map(pickGenre),
      tags: tags.map(pickTag),
      request: compactRecord({
        volumeId: volume?.id ?? null,
        count: dto.count ?? 5,
        userGuidance: dto.userGuidance ?? dto.userInput ?? null,
      }),
      volume: pickVolume(volume),
      allVolumes: allVolumes.map((item) => compactRecord({ id: item.id, orderIndex: item.orderIndex, title: item.title, goal: item.goal, summary: item.summary })),
      existingPlans: existingPlans.map((plan) => pickChapterPlan(plan)),
      otherVolumePlans,
      previousChapterSummaries: previousChapterSummaries.map(pickChapterSummary),
      assets: this.pickAssets(assets),
      characterDirectory,
      locationDirectory,
      selectedDrafts: selectedDrafts.map((draft) => ({ ...pickDraft(draft), candidate: true })),
    });

    return this.completeBuild(project.id, dto.purpose, volume ? 'volume' : 'project', targetId, undefined, undefined, payload, refs, dto);
  }

  private async buildGenerateChapter(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    return this.buildChapterContext(project, dto);
  }

  private async buildSummarizeChapter(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    return this.buildChapterContext(project, dto);
  }

  private async loadChapterBaseContext(project: AnyRecord, chapter: Awaited<ReturnType<ChaptersService['getChapter']>>, dto: ReturnType<ContextBuilderService['normalizeDto']>, refs: SourceRef[]) {
    const [volume, chapterPlan, currentVersion, previousChapterSummaries, currentChapterSummary, scenes, assets, selectedDrafts] = await Promise.all([
      chapter.volumeId ? this.planning.findActiveVolume(project.id, chapter.volumeId) : null,
      this.planning.findChapterPlanForContext(project.id, chapter.id),
      this.chapters.findCurrentVersionForContext(project.id, chapter),
      this.chapters.listPreviousConfirmedSummaries(project.id, chapter, dto.previousChapterCount),
      this.chapters.findConfirmedSummary(project.id, chapter.id),
      this.scenes.listChapterScenes(project.id, chapter.id),
      this.findTopAssets(project.id),
      this.findSelectedDrafts(project.id, dto, chapter.id),
    ]);
    if (volume) addSourceRef(refs, 'volume', volume.id, volume.title);
    if (chapterPlan) addSourceRef(refs, 'chapter_plan', chapterPlan.id, chapterPlan.title);
    if (currentVersion) addSourceRef(refs, 'chapter_version', currentVersion.id, currentVersion.changeSummary);
    previousChapterSummaries.forEach((summary) => addSourceRef(refs, 'chapter_summary', summary.id));
    if (currentChapterSummary) addSourceRef(refs, 'chapter_summary', currentChapterSummary.id);
    return { volume, chapterPlan, currentVersion, previousChapterSummaries, currentChapterSummary, scenes, assets, selectedDrafts };
  }

  private async buildChapterSceneContexts(projectId: string, chapterId: string, scenes: Awaited<ReturnType<ScenesService['listChapterScenes']>>, includeVersion: boolean, refs: SourceRef[]) {
    const activeScenes = scenes.filter((scene) => scene.canonStatus !== 'archived');
    const sceneIds = activeScenes.map((scene) => scene.id);
    const [plans, versions, summaries, handoffs] = sceneIds.length ? await Promise.all([
      this.scenes.listPlansForContext(projectId, chapterId, activeScenes),
      includeVersion ? this.scenes.listCurrentVersionsForContext(projectId, chapterId, activeScenes) : new Map(),
      this.scenes.listConfirmedSummaries(projectId, chapterId, sceneIds),
      this.scenes.listConfirmedHandoffs(projectId, chapterId, sceneIds),
    ]) : [new Map(), new Map(), [], []];
    const summaryMap = new Map(this.latestPerScene(summaries).map((row) => [row.sceneId, row]));
    const handoffMap = new Map(this.latestPerScene(handoffs).map((row) => [row.sceneId, row]));
    const sceneContexts = activeScenes.map((scene) => {
      const plan = plans.get(scene.id), version = versions.get(scene.id);
      const summary = summaryMap.get(scene.id), handoff = handoffMap.get(scene.id);
      addSourceRef(refs, 'scene', scene.id, scene.title);
      if (plan) addSourceRef(refs, 'scene_plan', plan.id, plan.title);
      if (version) addSourceRef(refs, 'scene_version', version.id, version.changeSummary);
      if (summary) addSourceRef(refs, 'scene_summary', summary.id);
      if (handoff) addSourceRef(refs, 'scene_handoff', handoff.id);
      return compactRecord({
        scene: pickScene(scene), currentPlan: pickScenePlan(plan ?? null),
        ...(includeVersion ? { currentVersion: pickSceneVersionSummary(version ?? null) } : {}),
        confirmedSummary: summary ? pickSceneSummary(summary) : null,
        confirmedHandoff: handoff ? pickSceneHandoff(handoff) : null,
      });
    });
    return { sceneContexts, confirmedSceneSummaryCount: summaryMap.size };
  }

  private async buildChapterContext(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    if (!dto.chapterId) throw new BadRequestException(`chapterId is required for ${dto.purpose}`);
    const chapter = await this.ensureChapter(project.id, dto.chapterId);
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);
    addSourceRef(refs, 'chapter', chapter.id, chapter.title);

    const { volume, chapterPlan, currentVersion, previousChapterSummaries, currentChapterSummary, scenes, assets, selectedDrafts } =
      await this.loadChapterBaseContext(project, chapter, dto, refs);
    const summarizing = dto.purpose === 'summarize_chapter';
    const { sceneContexts, confirmedSceneSummaryCount } = await this.buildChapterSceneContexts(project.id, chapter.id, scenes, !summarizing, refs);
    const hasCurrentBody = Boolean(currentVersion && typeof currentVersion.content === 'string' && currentVersion.content.trim().length > 0);
    if (summarizing && !hasCurrentBody && confirmedSceneSummaryCount === 0) {
      throw new BadRequestException('当前章节还没有已激活的章节正文，也没有已确认的场景摘要；请先装配或保存章节正文，或至少确认一份场景摘要后再提炼。');
    }

    this.addAssetRefs(refs, assets);
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));

    const payload = compactRecord({
      project: pickProject(project),
      volume: pickVolume(volume),
      chapter: pickChapter(chapter),
      chapterPlan: pickChapterPlan(chapterPlan),
      currentVersion: pickChapterVersion(currentVersion),
      previousChapterSummaries: previousChapterSummaries.map(pickChapterSummary),
      currentChapterSummary: currentChapterSummary ? pickChapterSummary(currentChapterSummary) : null,
      scenes: sceneContexts,
      assets: this.pickAssets(assets),
      selectedDrafts: selectedDrafts.map((draft) => summarizing ? { ...pickDraft(draft), candidate: true } : pickDraft(draft)),
    });

    return this.completeBuild(project.id, dto.purpose, 'chapter', chapter.id, chapter.id, undefined, payload, refs, dto);
  }

  private async buildGenerateChapterScenes(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    if (!dto.chapterId) throw new BadRequestException('chapterId is required for generate_chapter_scenes');
    const chapter = await this.ensureChapter(project.id, dto.chapterId);
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);
    addSourceRef(refs, 'chapter', chapter.id, chapter.title);

    const [{ genres, tags }, volume, chapterPlan, previousChapterSummaries, scenes, assets, characterDirectory, locationDirectory, selectedDrafts] = await Promise.all([
      this.projects.getContextTaxonomy(project.id),
      chapter.volumeId ? this.planning.findActiveVolume(project.id, chapter.volumeId) : null,
      this.planning.findChapterPlanForContext(project.id, chapter.id),
      this.chapters.listPreviousConfirmedSummaries(project.id, chapter, dto.previousChapterCount),
      this.scenes.listChapterScenes(project.id, chapter.id),
      this.findTopAssets(project.id),
      this.characters.listNameDirectoryForContext(project.id),
      this.locations.listNameDirectoryForContext(project.id),
      this.findSelectedDrafts(project.id, dto, chapter.id),
    ]);

    genres.forEach((item: AnyRecord) => addSourceRef(refs, 'genre', item.genreId ?? item.genre?.id, item.genre?.name));
    tags.forEach((item: AnyRecord) => addSourceRef(refs, 'tag', item.tagId ?? item.tag?.id, item.tag?.name));
    if (volume) addSourceRef(refs, 'volume', volume.id, volume.title);
    if (chapterPlan) addSourceRef(refs, 'chapter_plan', chapterPlan.id, chapterPlan.title);
    previousChapterSummaries.forEach((summary) => addSourceRef(refs, 'chapter_summary', summary.id));

    const { sceneContexts: existingScenes } = await this.buildChapterSceneContexts(project.id, chapter.id, scenes, false, refs);

    this.addAssetRefs(refs, assets);
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));

    const payload = compactRecord({
      project: pickProject(project),
      genres: genres.map(pickGenre),
      tags: tags.map(pickTag),
      volume: pickVolume(volume),
      chapter: pickChapter(chapter),
      chapterPlan: pickChapterPlan(chapterPlan),
      previousChapterSummaries: previousChapterSummaries.map(pickChapterSummary),
      existingScenes,
      assets: this.pickAssets(assets),
      characterDirectory,
      locationDirectory,
      selectedDrafts: selectedDrafts.map((draft) => ({ ...pickDraft(draft), candidate: true })),
    });

    return this.completeBuild(project.id, dto.purpose, 'chapter', chapter.id, chapter.id, undefined, payload, refs, dto);
  }

  private async buildGenerateScene(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    return this.buildSceneContext(project, dto, false);
  }

  private async buildSummarizeScene(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    return this.buildSceneContext(project, dto, true);
  }

  private async buildSceneContext(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>, summarizing: boolean): Promise<BuiltContext> {
    if (!dto.sceneId) throw new BadRequestException(`sceneId is required for ${dto.purpose}`);
    const scene = await this.scenes.getScene(project.id, dto.sceneId);
    if (scene.canonStatus === 'archived') throw new NotFoundException(`Scene ${scene.id} not found in project ${project.id}`);
    if (dto.chapterId && dto.chapterId !== scene.chapterId) throw new BadRequestException('scene does not belong to the supplied chapterId');
    const chapter = await this.ensureChapter(project.id, scene.chapterId);
    const recapVersion = summarizing ? await this.scenes.findCurrentVersionForContext(project.id, scene) : null;
    if (summarizing && (!recapVersion || !recapVersion.content.trim())) {
      throw new BadRequestException('当前场景尚未激活正文版本，请先起草或设为当前正文后再提炼摘要与交接');
    }
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);
    addSourceRef(refs, 'chapter', chapter.id, chapter.title);
    addSourceRef(refs, 'scene', scene.id, scene.title);
    if (recapVersion) addSourceRef(refs, 'scene_version', recapVersion.id, recapVersion.changeSummary ?? undefined);

    const [chapterPlan, scenePlan, currentVersion, previousScenes, previousChapterSummaries, assets, povCharacter, primaryLocation, selectedDrafts, nextScene] = await Promise.all([
      summarizing ? null : this.planning.findChapterPlanForContext(project.id, chapter.id),
      this.scenes.findPlanForContext(project.id, scene),
      summarizing ? recapVersion : dto.purpose === 'generate_scene' ? this.scenes.findCurrentVersionForContext(project.id, scene) : null,
      this.scenes.listChapterScenes(project.id, chapter.id),
      summarizing ? [] : this.chapters.listPreviousConfirmedSummaries(project.id, chapter, dto.previousChapterCount),
      summarizing ? null : this.findTopAssets(project.id),
      scene.povCharacterId ? this.characters.findConfirmedForContext(project.id, scene.povCharacterId) : null,
      scene.primaryLocationId ? this.locations.findConfirmedForContext(project.id, scene.primaryLocationId) : null,
      this.findSelectedDrafts(project.id, dto, scene.id),
      summarizing ? this.scenes.findNextSceneInChapter(project.id, scene) : null,
    ]);

    const nextScenePlan = nextScene ? await this.scenes.findPlanForContext(project.id, nextScene) : null;
    if (chapterPlan) addSourceRef(refs, 'chapter_plan', chapterPlan.id, chapterPlan.title);
    if (scenePlan) addSourceRef(refs, 'scene_plan', scenePlan.id, scenePlan.title);
    if (currentVersion && !summarizing) addSourceRef(refs, 'scene_version', currentVersion.id, currentVersion.changeSummary ?? undefined);
    if (nextScene) addSourceRef(refs, 'scene', nextScene.id, nextScene.title);
    if (nextScenePlan) addSourceRef(refs, 'scene_plan', nextScenePlan.id, nextScenePlan.title);
    if (povCharacter) addSourceRef(refs, 'character', povCharacter.id, povCharacter.name);
    if (primaryLocation) addSourceRef(refs, 'location', primaryLocation.id, primaryLocation.name);
    previousChapterSummaries.forEach((summary) => addSourceRef(refs, 'chapter_summary', summary.id));

    const activeChapterScenes = previousScenes.filter((item: AnyRecord) => item.canonStatus !== 'archived');
    const priorScenes = activeChapterScenes.filter((item: AnyRecord) => item.orderIndex < scene.orderIndex);
    const priorSceneOrder = new Map(priorScenes.map((item: AnyRecord, index: number) => [item.id, index]));
    const priorIds = priorScenes.map((item) => item.id);
    const [previousSceneSummariesRaw, previousSceneHandoffsRaw] = priorIds.length ? await Promise.all([
      summarizing ? [] : this.scenes.listConfirmedSummaries(project.id, chapter.id, priorIds),
      this.scenes.listConfirmedHandoffs(project.id, chapter.id, priorIds),
    ]) : [[], []];
    const previousSceneSummaries = this.latestPerScene(previousSceneSummariesRaw).sort((a, b) => (priorSceneOrder.get(a.sceneId) ?? 0) - (priorSceneOrder.get(b.sceneId) ?? 0));
    const previousSceneHandoffs = this.latestPerScene(previousSceneHandoffsRaw);
    if (!summarizing) previousSceneHandoffs.sort((a, b) => (priorSceneOrder.get(a.sceneId) ?? 0) - (priorSceneOrder.get(b.sceneId) ?? 0));
    const previousHandoff = previousSceneHandoffs[previousSceneHandoffs.length - 1] ?? null;

    previousSceneSummaries.forEach((summary) => addSourceRef(refs, 'scene_summary', summary.id));
    (summarizing ? previousHandoff ? [previousHandoff] : [] : previousSceneHandoffs).forEach((handoff) => addSourceRef(refs, 'scene_handoff', handoff.id));
    if (assets) this.addAssetRefs(refs, assets);
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));

    const payload = compactRecord({
      project: pickProject(project),
      chapter: pickChapter(chapter),
      ...(!summarizing ? {
        chapterPlan: pickChapterPlan(chapterPlan),
        previousChapterSummaries: previousChapterSummaries.map(pickChapterSummary),
        chapterScenes: activeChapterScenes.map((item) => pickFields(item, ['id', 'orderIndex', 'title', 'goal', 'status'])),
      } : {}),
      scene: pickScene(scene),
      scenePlan: pickScenePlan(scenePlan),
      currentVersion: currentVersion
        ? compactRecord({
            id: currentVersion.id,
            content: currentVersion.content,
            wordCount: currentVersion.wordCount,
            source: currentVersion.source,
            changeSummary: currentVersion.changeSummary,
          })
        : null,
      ...(summarizing ? {
        nextScene: nextScene ? pickFields(nextScene, ['id', 'orderIndex', 'title', 'goal']) : null,
        nextScenePlan: pickScenePlan(nextScenePlan),
      } : {
        previousSceneSummaries: previousSceneSummaries.map(pickSceneSummary),
        previousSceneHandoffs: previousSceneHandoffs.map(pickSceneHandoff),
      }),
      previousHandoff: previousHandoff ? pickSceneHandoff(previousHandoff) : null,
      related: compactRecord({ povCharacter: povCharacter ? pickNamedAsset(povCharacter) : null, primaryLocation: primaryLocation ? pickNamedAsset(primaryLocation) : null }),
      ...(assets ? { assets: this.pickAssets(assets) } : {}),
      selectedDrafts: selectedDrafts.map(pickDraft),
    });

    return this.completeBuild(project.id, dto.purpose, 'scene', scene.id, chapter.id, scene.id, payload, refs, dto);
  }

  private completeBuild(projectId: string, purpose: ContextPurpose, targetType: 'project' | 'volume' | 'chapter_plan' | 'chapter' | 'scene', targetId: string, chapterId: string | undefined, sceneId: string | undefined, payload: JsonRecord, sourceRefs: SourceRef[], dto: ReturnType<ContextBuilderService['normalizeDto']>): BuiltContext {
    if (dto.userInput) payload.userInput = dto.userInput;
    if (dto.userGuidance) payload.userGuidance = dto.userGuidance;
    const tokenEstimate = Math.ceil(estimateJsonChars(payload) / 4);
    return {
      projectId,
      purpose,
      targetType,
      targetId,
      chapterId,
      sceneId,
      payload,
      sourceRefs,
      tokenEstimate,
      metadata: {
        includeDrafts: dto.includeDrafts,
        selectedDraftIds: dto.selectedDraftIds,
        previousChapterCount: dto.previousChapterCount,
        sourceRefCount: sourceRefs.length,
      },
      builderVersion,
    };
  }

  private async ensureProject(projectId: string, client: Prisma.TransactionClient = this.prisma) {
    const id = trimId(projectId);
    if (!id) throw new BadRequestException('projectId is required');
    const project = await this.projects.getActiveProject(id, client);
    if (!project) throw new NotFoundException(`Project ${projectId} not found`);
    return project;
  }

  private async ensureChapter(projectId: string, chapterId: string) {
    const chapter = await this.chapters.getChapter(projectId, chapterId);
    if (chapter.status === 'archived') throw new NotFoundException(`Chapter ${chapterId} not found in project ${projectId}`);
    return chapter;
  }

  private latestPerScene(rows: AnyRecord[]) {
    const byScene = new Map<string, AnyRecord>();
    for (const row of rows) {
      if (!byScene.has(row.sceneId)) byScene.set(row.sceneId, row);
    }
    return Array.from(byScene.values());
  }

  private async findTopAssets(projectId: string) {
    const [characters, locations, factions, species, worldRules, worldItems, storyItems, abilities] = await Promise.all([
      this.characters.listForContext(projectId, topAssetLimit),
      this.locations.listForContext(projectId, topAssetLimit),
      this.factions.listForContext(projectId, topAssetLimit),
      this.species.listForContext(projectId, topAssetLimit),
      this.worldRules.listForContext(projectId, topAssetLimit),
      this.worldItems.listForContext(projectId, topAssetLimit),
      this.storyItems.listForContext(projectId, topAssetLimit),
      this.abilities.listForContext(projectId, topAssetLimit),
    ]);
    return { characters, locations, factions, species, worldRules, worldItems, storyItems, abilities };
  }

  private findSelectedDrafts(projectId: string, dto: ReturnType<ContextBuilderService['normalizeDto']>, targetId: string) {
    return this.drafts.listForContext(projectId, dto.selectedDraftIds, dto.includeDrafts ? targetId : undefined);
  }

  private pickAssets(assets: Awaited<ReturnType<ContextBuilderService['findTopAssets']>>) {
    return {
      characters: assets.characters.map(pickNamedAsset),
      locations: assets.locations.map(pickNamedAsset),
      factions: assets.factions.map(pickNamedAsset),
      species: assets.species.map(pickNamedAsset),
      worldRules: assets.worldRules.map(pickNamedAsset),
      worldItems: assets.worldItems.map(pickNamedAsset),
      storyItems: assets.storyItems.map(pickNamedAsset),
      abilities: assets.abilities.map(pickNamedAsset),
    };
  }

  private addAssetRefs(refs: SourceRef[], assets: Awaited<ReturnType<ContextBuilderService['findTopAssets']>>) {
    assets.characters.forEach((asset) => addSourceRef(refs, 'character', asset.id, asset.name));
    assets.locations.forEach((asset) => addSourceRef(refs, 'location', asset.id, asset.name));
    assets.factions.forEach((asset) => addSourceRef(refs, 'faction', asset.id, asset.name));
    assets.species.forEach((asset) => addSourceRef(refs, 'species', asset.id, asset.name));
    assets.worldRules.forEach((asset) => addSourceRef(refs, 'world_rule', asset.id, asset.title));
    assets.worldItems.forEach((asset) => addSourceRef(refs, 'world_item', asset.id, asset.name));
    assets.storyItems.forEach((asset) => addSourceRef(refs, 'story_item', asset.id, asset.name));
    assets.abilities.forEach((asset) => addSourceRef(refs, 'ability', asset.id, asset.name));
  }
}
