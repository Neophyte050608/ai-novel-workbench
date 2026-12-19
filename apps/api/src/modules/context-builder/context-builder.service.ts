import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { Prisma, GeneratedDraft } from '@prisma/client';
import { BuildContextDto, contextPurposes, ContextPurpose, normalizeExcludedMemoryIds } from './dto/build-context.dto';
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
import { MemoryRetrievalService, type RetrievedMemoryBundle } from '../novel-memory/memory-retrieval.service';
import { NovelMemoryService } from '../novel-memory/novel-memory.service';
import { normalizeWritingCraftConfig } from '@ai-novel/shared-types';
import { matchMentionedEntities, type EntityDirectoryEntry } from '../../common/context/entity-mention-matcher';
import { splitReviewParagraphs } from '../../common/context/writing-review-text';
import { characterRelationshipOptions, characterRoleOptions, isDerivedRecordStale, missingStoryFields, storyCharacterFields, storyLocationFields, storyEntityKinds, storyEntityRegistry, storyEntityDisplayName, type StoryEntityKind } from '@ai-novel/shared-types';

type SourceRef = { type: string; id: string; label?: string; stale?: boolean };
type JsonRecord = Record<string, any>;
type AnyRecord = Record<string, any>;
type ContextProject = NonNullable<Awaited<ReturnType<ProjectsService['getActiveProject']>>>;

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
const writingAssetCaps = { characters: 8, locations: 5, worldRules: 8, factions: 4, storyItems: 6, abilities: 6, species: 3, worldItems: 4 } as const;
const reviewAssetCaps = { characters: 12, locations: 8, worldRules: 12 } as const;
const writingAssetTypes = { characters: 'character', locations: 'location', factions: 'faction', species: 'species',
  worldRules: 'world_rule', storyItems: 'story_item', abilities: 'ability' } as const;
const relationshipPurposes = new Set<ContextPurpose>([
  'generate_chapter_plan', 'generate_chapter_scenes', 'generate_scene_plan', 'generate_scene', 'generate_chapter',
]);
type WorldEntityKind = Exclude<StoryEntityKind, 'characters' | 'locations'>;
const worldEntityKinds = storyEntityKinds.filter((kind): kind is WorldEntityKind => kind !== 'characters' && kind !== 'locations');
const worldKindForPurpose = (purpose: ContextPurpose) => worldEntityKinds.find((kind) => storyEntityRegistry[kind].purpose === purpose);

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

function addSourceRef(refs: SourceRef[], type: string, id: string | null | undefined, label?: string | null, stale?: boolean) {
  if (!id) return;
  if (refs.some((ref) => ref.type === type && ref.id === id)) return;
  refs.push({ type, id, ...(label ? { label } : {}), ...(stale === true ? { stale: true } : {}) });
}

function markDerivedRecord(record: AnyRecord, versionKey: string, currentVersion: { id: string; createdAt?: Date | string | null } | null | undefined): AnyRecord {
  const { stale: _stale, ...raw } = record;
  return { ...raw, ...(isDerivedRecordStale({ versionId: record[versionKey], updatedAt: record.updatedAt }, currentVersion) ? { stale: true } : {}) };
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

function pickWritingCraft(project: AnyRecord) {
  const config = normalizeWritingCraftConfig(project.metadata?.writingCraft);
  return config.antiAiClicheEnabled || config.styleExemplars.length || config.forbiddenPhrases.length
    || config.narrativeDirectives || config.stylePreset !== 'none' ? config : undefined;
}

function pickChapter(chapter: AnyRecord) {
  return pickFields(chapter, ['id', 'volumeId', 'title', 'plannedTitle', 'goal', 'orderIndex', 'summary', 'status']);
}

function pickVolume(volume: AnyRecord | null) {
  if (!volume) return null;
  return pickFields(volume, ['id', 'title', 'orderIndex', 'summary', 'goal', 'status']);
}

function pickChapterPlan(plan: AnyRecord | null) {
  if (!plan) return null;
  return pickFields(plan, ['id', 'volumeId', 'chapterId', 'orderIndex', 'title', 'goal', 'outline', 'pov', 'constraints', 'status', 'canonStatus']);
}

function pickTextVersion(version: AnyRecord | null, parentKey: 'chapterId' | 'sceneId', useStoredCount: boolean) {
  if (!version) return null;
  const content = typeof version.content === 'string' ? version.content : '';
  return compactRecord({
    ...pickFields(version, ['id', parentKey, 'source', 'changeSummary']),
    content,
    wordCount: useStoredCount && typeof version.wordCount === 'number' ? version.wordCount : content.replace(/\s+/g, '').length,
  });
}

function pickChapterSummary(summary: AnyRecord) {
  return compactRecord({ id: summary.id, chapterId: summary.chapterId, summary: summary.summary, keyEvents: summary.keyEvents, characterChanges: summary.characterChanges, newFacts: summary.newFacts, canonStatus: summary.canonStatus, ...(summary.stale === true ? { stale: true } : {}) });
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
    'locationChanges', 'factionChanges', 'worldRuleChanges', 'newFacts', 'readerVisibleInfo', 'canonStatus', 'stale',
  ]);
}

function pickSceneHandoff(handoff: AnyRecord) {
  return pickFields(handoff, [
    'id', 'chapterId', 'sceneId', 'nextSceneId', 'readerKnows', 'actualChanges',
    'openQuestions', 'promisesOpened', 'promisesClosed', 'nextSceneMust', 'riskNotes', 'canonStatus', 'stale',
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
  private readonly writingPreviewBuilds = new WeakMap<object, BuiltContext>();
  private readonly writingDirectories = new WeakMap<object, Promise<{
    directory: EntityDirectoryEntry[]; characters: AnyRecord[]; locations: AnyRecord[];
  }>>();
  private readonly writingEntityIds = new WeakMap<object, string[]>();
  private readonly writingSelectedAssets = new WeakMap<object, Map<string, AnyRecord>>();
  private readonly relationshipReads = new WeakMap<object, Map<string, Promise<AnyRecord[]>>>();
  private readonly previewDrafts = new WeakMap<object, GeneratedDraft[]>();
  private readonly chapterProfiles = new WeakMap<object, NonNullable<Awaited<ReturnType<ChaptersService['findChapterContextProfile']>>>>();
  private readonly previewCache = new Map<string, { built: BuiltContext; expiresAt: number }>();
  private readonly worldPreviewBuilds = new WeakMap<object, BuiltContext>();
  // Permission reads return a fresh project object. These values only live for one preview,
  // so cache verification and a subsequent rebuild share reads without retaining old pointers.
  private readonly recapReads = new WeakMap<object, {
    chapterVersions?: Awaited<ReturnType<ChaptersService['listCurrentVersionsForContext']>>;
    summaries: Map<string, AnyRecord[]>;
    scenes?: Awaited<ReturnType<ScenesService['listChapterSceneProfilesForContext']>>;
  }>();
  private readonly purposeBuilders: Partial<Record<ContextPurpose, (project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>) => Promise<BuiltContext>>> = {
    generate_project_profile: (project, dto) => this.buildGenerateProjectProfile(project, dto),
    generate_volume: (project, dto) => this.buildGenerateVolume(project, dto),
    generate_chapter_plan: (project, dto) => this.buildGenerateChapterPlan(project, dto),
    generate_chapter: (project, dto) => this.buildChapterContext(project, dto),
    summarize_chapter: (project, dto) => this.buildChapterContext(project, dto),
    generate_chapter_scenes: (project, dto) => this.buildChapterContext(project, dto),
    generate_scene_plan: (project, dto) => this.buildSceneContext(project, dto, false),
    generate_scene: (project, dto) => this.buildSceneContext(project, dto, false),
    summarize_scene: (project, dto) => this.buildSceneContext(project, dto, true),
    extract_memory: (project, dto) => this.buildExtractMemory(project, dto),
    review_writing: (project, dto) => this.buildReviewWriting(project, dto),
    generate_characters: (project, dto) => this.buildGenerateStoryEntities(project, dto, 'characters'),
    generate_locations: (project, dto) => this.buildGenerateStoryEntities(project, dto, 'locations'),
    ...Object.fromEntries(worldEntityKinds.map((kind) => [storyEntityRegistry[kind].purpose,
      (project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>) => this.buildGenerateWorldEntities(project, dto, kind)])),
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
    private readonly memoryRetrieval: MemoryRetrievalService = new MemoryRetrievalService(prisma),
    private readonly novelMemory: NovelMemoryService = new NovelMemoryService(prisma),
  ) {}

  async preview(projectId: string, dto: BuildContextDto): Promise<BuiltContext> {
    const normalized = this.normalizeDto(dto);
    const buildContext = this.purposeBuilders[normalized.purpose];
    if (!buildContext) throw new BadRequestException(`Context purpose ${normalized.purpose} is not implemented in P1`);
    const key = JSON.stringify([projectId, normalized]);
    const cached = this.previewCache.get(key);
    this.previewCache.delete(key);
    const selection = ['generate_chapter', 'summarize_chapter'].includes(normalized.purpose) && (normalized.selectedDraftIds.length || normalized.includeDrafts)
      ? this.drafts.contextSelection(trimId(projectId) ?? projectId, normalized.selectedDraftIds, normalized.includeDrafts ? normalized.chapterId : undefined) : undefined;
    const project = await this.ensureProject(projectId, this.prisma, selection);
    this.recapReads.set(project, { summaries: new Map() });
    this.relationshipReads.set(project, new Map());
    this.writingSelectedAssets.set(project, new Map());
    if ('generatedDrafts' in project) {
      this.previewDrafts.set(project, project.generatedDrafts as GeneratedDraft[]);
      delete project.generatedDrafts;
    }
    try {
      if (cached && cached.expiresAt > Date.now() && await this.canReusePreview(project, normalized, cached.built)) {
        if (relationshipPurposes.has(normalized.purpose)) this.previewCache.set(key, cached);
        return structuredClone(cached.built);
      }
      const built = this.writingPreviewBuilds.get(project) ?? await buildContext(project, normalized);
      if (relationshipPurposes.has(normalized.purpose)) {
        const writingCraft = pickWritingCraft(project);
        if (writingCraft) built.payload.writingCraft = writingCraft;
        built.tokenEstimate = Math.ceil(estimateJsonChars(built.payload) / 4);
      }
      for (const [entryKey, entry] of this.previewCache) if (entry.expiresAt <= Date.now()) this.previewCache.delete(entryKey);
      // Extraction and writing review freeze full active text and confirmed rules/memory.
      // Rebuild these purposes on every request, including snapshot creation,
      // so same-ID edits cannot reuse stale inputs.
      if (normalized.purpose !== 'extract_memory' && normalized.purpose !== 'review_writing') {
        this.previewCache.set(key, { built: structuredClone(built), expiresAt: Date.now() + 10_000 });
      }
      if (this.previewCache.size > 50) this.previewCache.delete(this.previewCache.keys().next().value!);
      return built;
    } finally {
      this.previewDrafts.delete(project);
      this.chapterProfiles.delete(project);
      this.recapReads.delete(project);
      this.worldPreviewBuilds.delete(project);
      this.relationshipReads.delete(project);
      this.writingPreviewBuilds.delete(project);
      this.writingDirectories.delete(project);
      this.writingEntityIds.delete(project);
      this.writingSelectedAssets.delete(project);
    }
  }

  private async markChapterSummaries(project: ContextProject, summaries: AnyRecord[]) {
    const reads = this.recapReads.get(project)!;
    if (!reads.chapterVersions) reads.chapterVersions = await this.chapters.listCurrentVersionsForContext(project.id, summaries.map((row) => row.chapterId));
    return summaries.map((row) => markDerivedRecord(row, 'chapterVersionId', reads.chapterVersions!.get(row.chapterId)));
  }

  private async recentSummaries(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>, volumeId?: string) {
    const reads = this.recapReads.get(project)!;
    const key = `recent:${volumeId ?? ''}`;
    if (!reads.summaries.has(key)) reads.summaries.set(key, await this.markChapterSummaries(project,
      await this.chapters.listRecentConfirmedSummaries(project.id, dto.previousChapterCount, volumeId)));
    return reads.summaries.get(key)!;
  }

  private async previousSummaries(project: ContextProject, chapter: AnyRecord, count: number) {
    const reads = this.recapReads.get(project)!;
    const key = `previous:${chapter.id}`;
    if (!reads.summaries.has(key)) reads.summaries.set(key, await this.markChapterSummaries(project,
      await this.chapters.listPreviousConfirmedSummaries(project.id, chapter as any, count)));
    return reads.summaries.get(key)!;
  }

  private async sceneProfilesForRecaps(project: ContextProject, chapterId: string, omitVersionSceneId?: string) {
    const reads = this.recapReads.get(project)!;
    return reads.scenes ??= await this.scenes.listChapterSceneProfilesForContext(project.id, chapterId, true, omitVersionSceneId);
  }

  private async canReusePreview(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>, built: BuiltContext) {
    if (dto.purpose === 'extract_memory' || dto.purpose === 'review_writing') return false;
    if (relationshipPurposes.has(dto.purpose)) {
      // Full owner reads validate directory identities/lifecycle, ranking, details and scan
      // sources together. A miss consumes this same request build, never a second batch.
      const current = await this.purposeBuilders[dto.purpose]!(project, dto);
      const craft = pickWritingCraft(project);
      if (craft) current.payload.writingCraft = craft;
      current.tokenEstimate = Math.ceil(estimateJsonChars(current.payload) / 4);
      this.writingPreviewBuilds.set(project, current);
      return JSON.stringify(current) === JSON.stringify(built);
    }
    const worldKind = worldKindForPurpose(dto.purpose);
    if (worldKind) {
      const current = await this.buildGenerateWorldEntities(project, dto, worldKind);
      return JSON.stringify(current.payload) === JSON.stringify(built.payload)
        && JSON.stringify(current.sourceRefs) === JSON.stringify(built.sourceRefs);
    }
    if (JSON.stringify(pickProject(project)) !== JSON.stringify(built.payload.project)) return false;
    if (relationshipPurposes.has(dto.purpose)
      && JSON.stringify(pickWritingCraft(project)) !== JSON.stringify(built.payload.writingCraft)) return false;
    let chapterForScene: AnyRecord | undefined;
    if (dto.purpose === 'generate_volume' || dto.purpose === 'generate_chapter_plan') {
      const plan = dto.planId ? await this.planning.findActiveChapterPlan(project.id, dto.planId) : null;
      if (dto.planId && !plan) return false;
      const volumeId = dto.purpose === 'generate_volume' ? undefined : dto.planId ? plan?.volumeId ?? undefined : dto.volumeId;
      const summaries = await this.recentSummaries(project, dto, volumeId);
      if (JSON.stringify(summaries.map(pickChapterSummary)) !== JSON.stringify(built.payload.previousChapterSummaries)) return false;
    }
    if (built.chapterId) {
      const profile = built.targetType === 'chapter' ? await this.loadVerifiedChapterProfile(project, dto) : null;
      const chapter = profile?.chapter ?? await this.ensureChapter(project.id, built.chapterId);
      chapterForScene = chapter;
      const cachedChapter = built.targetType === 'chapter_plan' ? built.payload.linkedChapter : built.payload.chapter;
      if (JSON.stringify(pickChapter(chapter)) !== JSON.stringify(cachedChapter)) return false;
      if (profile && JSON.stringify(profile.previousChapterSummaries.map(pickChapterSummary)) !== JSON.stringify(built.payload.previousChapterSummaries)) return false;
      if (profile && dto.purpose !== 'generate_chapter_scenes' && JSON.stringify([pickTextVersion(profile.currentVersion, 'chapterId', false), profile.previousChapterSummaries.map(pickChapterSummary), profile.currentChapterSummary && pickChapterSummary(profile.currentChapterSummary)])
        !== JSON.stringify([built.payload.currentVersion ?? null, built.payload.previousChapterSummaries, built.payload.currentChapterSummary ?? null])) return false;
      if ((chapter.currentVersionId ?? null) !== (built.payload.currentVersion?.id ?? null)
        && built.targetType === 'chapter' && dto.purpose !== 'generate_chapter_scenes') return false;
      if (built.targetType === 'chapter') {
        const planning = await this.planning.findChapterPlanningProfile(project.id, chapter.id, chapter.volumeId);
        if (JSON.stringify([pickVolume(planning.volume), pickChapterPlan(planning.chapterPlan)]) !== JSON.stringify([built.payload.volume ?? null, built.payload.chapterPlan ?? null])) return false;
        const profile = await this.sceneProfilesForRecaps(project, built.chapterId);
        const contexts: AnyRecord[] = built.payload.scenes ?? built.payload.existingScenes ?? [];
        const current = this.buildChapterSceneContexts(profile, dto.purpose === 'generate_chapter', []);
        if (JSON.stringify(current.sceneContexts) !== JSON.stringify(contexts)) return false;
      }
    }
    if (built.sceneId) {
      const scene = await this.scenes.getScene(project.id, built.sceneId);
      if (scene.canonStatus === 'archived') throw new NotFoundException(`Scene ${scene.id} not found in project ${project.id}`);
      if (dto.chapterId && dto.chapterId !== scene.chapterId) throw new BadRequestException('scene does not belong to the supplied chapterId');
      if (JSON.stringify(pickScene(scene)) !== JSON.stringify(built.payload.scene)) return false;
      if (dto.purpose !== 'generate_scene_plan' && (scene.currentVersionId ?? null) !== (built.payload.currentVersion?.id ?? null)) return false;
      const plan = await this.scenes.findPlanForContext(project.id, scene);
      if (JSON.stringify(pickScenePlan(plan)) !== JSON.stringify(built.payload.scenePlan ?? null)) return false;
      const version = dto.purpose === 'generate_scene_plan' ? null : await this.scenes.findCurrentVersionForContext(project.id, scene);
      if (JSON.stringify(version && pickFields(version, ['id', 'content', 'wordCount', 'source', 'changeSummary'])) !== JSON.stringify(built.payload.currentVersion ?? null)) return false;
      const previous = dto.purpose === 'summarize_scene' ? [] : await this.previousSummaries(project, chapterForScene!, dto.previousChapterCount);
      if (dto.purpose !== 'summarize_scene' && JSON.stringify(previous.map(pickChapterSummary)) !== JSON.stringify(built.payload.previousChapterSummaries)) return false;
      const prior = this.priorSceneRecaps(await this.sceneProfilesForRecaps(project, scene.chapterId), scene, dto.purpose === 'summarize_scene');
      if (dto.purpose !== 'summarize_scene' && JSON.stringify(prior.activeChapterScenes.map((item) => pickFields(item, ['id', 'orderIndex', 'title', 'goal', 'status'])))
        !== JSON.stringify(built.payload.chapterScenes)) return false;
      if (JSON.stringify(prior.previousHandoff ? pickSceneHandoff(prior.previousHandoff) : null) !== JSON.stringify(built.payload.previousHandoff ?? null)) return false;
      if (dto.purpose !== 'summarize_scene' && JSON.stringify([prior.previousSceneSummaries.map(pickSceneSummary), prior.previousSceneHandoffs.map(pickSceneHandoff)])
        !== JSON.stringify([built.payload.previousSceneSummaries, built.payload.previousSceneHandoffs])) return false;
    }
    if (dto.volumeId) {
      const volume = await this.planning.findActiveVolume(project.id, dto.volumeId);
      if (!volume) throw new NotFoundException(`Volume ${dto.volumeId} not found in project ${project.id}`);
      if (JSON.stringify(pickVolume(volume)) !== JSON.stringify(built.payload.volume ?? null)) return false;
    }
    if (dto.planId) {
      const plan = await this.planning.findActiveChapterPlan(project.id, dto.planId);
      if (!plan) throw new NotFoundException(`ChapterPlan ${dto.planId} not found in project ${project.id}`);
      if (plan.status === 'archived' || plan.canonStatus === 'archived') throw new BadRequestException('已归档的章节计划不能补写');
      if (JSON.stringify(pickChapterPlan(plan)) !== JSON.stringify(built.payload.targetPlan)) return false;
      if (built.chapterId && plan.chapterId !== built.chapterId) return false;
      if (!built.chapterId && plan.chapterId) {
        const linked = await this.chapters.getChapter(project.id, plan.chapterId).catch(() => null);
        if (linked && linked.status !== 'archived') return false;
      }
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
    if (relationshipPurposes.has(dto.purpose)) {
      const relationships = await this.findWritingRelationships(project, built.payload);
      if (JSON.stringify(relationships) !== JSON.stringify(built.payload.relationships)) return false;
      const refs: SourceRef[] = [];
      this.addRelationshipRefs(refs, relationships);
      if (JSON.stringify(refs) !== JSON.stringify(built.sourceRefs.filter((ref) => ref.type === 'relationship'))) return false;
    }
    const drafts = await this.findSelectedDrafts(project, dto, built.targetId);
    return JSON.stringify(drafts.map(pickDraft)) === JSON.stringify((built.payload.selectedDrafts ?? []).map(pickDraft));
  }

  async getStoryFeedbackSources(projectId: string, ids: string[], kind: StoryEntityKind) {
    if (!ids.length) return [];
    const spec = storyEntityRegistry[kind];
    if (!spec) throw new BadRequestException('invalid story entity kind');
    if (worldEntityKinds.includes(kind as WorldEntityKind)) projectId = (await this.ensureProject(projectId)).id;
    const sources = await this.drafts.listForContext(projectId, ids);
    const allowed = kind === 'characters' ? [spec.targetType, 'story_relationship'] : [spec.targetType];
    if (sources.length !== new Set(ids).size || sources.some((source) => !allowed.includes(source.targetType))) throw new BadRequestException('feedback sources must be pending suggestions of the selected kind in this project');
    if (kind !== 'characters') return sources;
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
    mode?: string; kind: StoryEntityKind; castDraftId?: string; selectedCastKeys?: string[];
    targetIds?: string[]; chapterId?: string; sceneId?: string; sourceType?: 'planning' | 'manuscript';
  }) {
    projectId = (await this.ensureProject(projectId)).id;
    const spec = storyEntityRegistry[input.kind];
    if (!spec) throw new BadRequestException('invalid story entity kind');
    if (['cast', 'prepare', 'classify'].includes(input.mode ?? '') && input.kind !== 'characters') throw new BadRequestException('该动作仅适用于人物');
    const worldKind = worldEntityKinds.includes(input.kind as WorldEntityKind) ? input.kind as WorldEntityKind : undefined;
    if (worldKind && !['add', 'complete', 'extract'].includes(input.mode ?? 'add')) throw new BadRequestException('invalid story preparation mode');
    const details: JsonRecord = {};
    if (worldKind) details.existingNames = { [spec.payloadKey]: await this.worldEntityOwner(worldKind).listNameDirectoryForContext(projectId) };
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
          || pending.some((item) => {
            if (item.targetType !== 'story_character' || item.targetId) return false;
            const pendingPayload = item.payload && typeof item.payload === 'object' && !Array.isArray(item.payload) ? item.payload as JsonRecord : null;
            if (!pendingPayload) return false;
            const pendingAliases = Array.isArray(pendingPayload.aliases) ? pendingPayload.aliases.filter((alias): alias is string => typeof alias === 'string') : [];
            const pendingNames = [typeof pendingPayload.name === 'string' ? pendingPayload.name : undefined, ...pendingAliases].filter((name): name is string => Boolean(name));
            return pendingNames.some((name) => names.includes(name));
          });
      })) throw new BadRequestException('所选角色已有档案或待审建议，请刷新目录');
      details.requiredCharacters = selected;
      details.catalogSource = { id: catalog.id, updatedAt: catalog.updatedAt.toISOString() };
    }
    if (input.mode === 'complete') {
      const fields = worldKind ? spec.fields : input.kind === 'characters' ? storyCharacterFields : storyLocationFields;
      const targets = await (worldKind ? this.worldEntityOwner(worldKind).listSelectedForContext(projectId, input.targetIds ?? []) : input.kind === 'characters'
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

  private normalizeDto(dto: BuildContextDto): Required<Pick<BuildContextDto, 'purpose' | 'includeDrafts' | 'selectedDraftIds' | 'previousChapterCount' | 'excludedMemoryIds'>> & Pick<BuildContextDto, 'volumeId' | 'planId' | 'chapterId' | 'sceneId' | 'userInput' | 'userGuidance' | 'count' | 'selectedCharacterIds' | 'selectedLocationIds'> {
    validateWrite(dto, writeSchemas.context);
    if (!dto || typeof dto !== 'object') throw new BadRequestException('request body is required');
    const purpose = dto.purpose;
    if (!knownPurposes.has(purpose)) throw new BadRequestException(`purpose must be one of: ${contextPurposes.join(', ')}`);
    if ((purpose === 'extract_memory' || purpose === 'review_writing') && !trimId(dto.chapterId)) {
      throw new BadRequestException(`chapterId is required for ${purpose}`);
    }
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
      userInput: typeof dto.userInput === 'string' && dto.userInput.trim().length > 0
        ? purpose === 'extract_memory' ? dto.userInput : dto.userInput.trim() : undefined,
      userGuidance: typeof dto.userGuidance === 'string' && dto.userGuidance.trim().length > 0
        ? purpose === 'extract_memory' ? dto.userGuidance : dto.userGuidance.trim() : undefined,
      count,
      selectedCharacterIds: [...new Set(dto.selectedCharacterIds ?? [])],
      selectedLocationIds: [...new Set(dto.selectedLocationIds ?? [])],
      excludedMemoryIds: normalizeExcludedMemoryIds(dto.excludedMemoryIds),
    };
  }

  private async buildGenerateStoryEntities(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>, kind: 'characters' | 'locations') {
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);

    const [
      { genres, tags }, selectedDrafts, characters, locations, relationships, factions, worldRules,
      selectedCharacters, selectedLocations, characterDirectory, locationDirectory,
    ] = await Promise.all([
      this.projects.getContextTaxonomy(project.id),
      this.findSelectedDrafts(project, dto, project.id),
      this.characters.listForContext(project.id, topAssetLimit),
      this.locations.listForContext(project.id, topAssetLimit),
      this.relationships.listConfirmedForContext(project.id, topAssetLimit),
      this.factions.listForContext(project.id, topAssetLimit),
      this.worldRules.listForContext(project.id, topAssetLimit),
      this.characters.listSelectedForContext(project.id, dto.selectedCharacterIds ?? []),
      this.locations.listSelectedForContext(project.id, dto.selectedLocationIds ?? []),
      this.characters.listNameDirectoryForContext(project.id),
      this.locations.listNameDirectoryForContext(project.id),
    ]);
    if ([...selectedCharacters, ...selectedLocations].some((item) => item.canonStatus === 'archived')) throw new BadRequestException('archived story entities cannot be selected as preparation context');

    const entityNames = new Map<string, string>();
    characterDirectory.forEach((item) => entityNames.set(`character:${item.id}`, item.name));
    locationDirectory.forEach((item) => entityNames.set(`location:${item.id}`, item.name));
    characters.forEach((item) => entityNames.set(`character:${item.id}`, item.name));
    locations.forEach((item) => entityNames.set(`location:${item.id}`, item.name));
    factions.forEach((item) => entityNames.set(`faction:${item.id}`, item.name));
    const relationTypeLabels = new Map<string, string>(
      characterRelationshipOptions.map((option) => [option.value, option.label]),
    );
    const formatRelationshipRefLabel = (item: AnyRecord) => {
      const sourceName = entityNames.get(`${item.sourceType}:${item.sourceId}`);
      const targetName = entityNames.get(`${item.targetType}:${item.targetId}`);
      const customLabel = typeof item.label === 'string' ? item.label.trim() : '';
      const rawType = typeof item.relationType === 'string' ? item.relationType.trim() : '';
      const typeLabel = relationTypeLabels.get(rawType) ?? rawType;
      const tag = customLabel && typeLabel && customLabel !== typeLabel && typeLabel !== '其他 / 未分类'
        ? `${customLabel}（${typeLabel}）`
        : customLabel || typeLabel;
      if (sourceName && targetName) return tag ? `${sourceName} ↔ ${targetName} · ${tag}` : `${sourceName} ↔ ${targetName}`;
      return tag || undefined;
    };

    this.addTaxonomyRefs(refs, { genres, tags });
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));
    characters.forEach((item) => addSourceRef(refs, 'character', item.id, item.name));
    locations.forEach((item) => addSourceRef(refs, 'location', item.id, item.name));
    relationships.forEach((item) => addSourceRef(refs, 'relationship', item.id, formatRelationshipRefLabel(item)));
    factions.forEach((item) => addSourceRef(refs, 'faction', item.id, item.name));
    worldRules.forEach((item) => addSourceRef(refs, 'world_rule', item.id, item.title));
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

  private worldEntityOwner(kind: WorldEntityKind) {
    return {
      factions: this.factions, species: this.species, world_rules: this.worldRules,
      abilities: this.abilities, story_items: this.storyItems,
    }[kind];
  }

  private async buildGenerateWorldEntities(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>, kind: WorldEntityKind): Promise<BuiltContext> {
    const alreadyBuilt = this.worldPreviewBuilds.get(project);
    if (alreadyBuilt) return alreadyBuilt;
    const spec = storyEntityRegistry[kind];
    const owner = this.worldEntityOwner(kind);
    const [{ genres, tags }, characters, locations, entities, directory, selectedDrafts] = await Promise.all([
      this.projects.getContextTaxonomy(project.id),
      this.characters.listForContext(project.id, topAssetLimit),
      this.locations.listForContext(project.id, topAssetLimit),
      owner.listForContext(project.id, topAssetLimit),
      owner.listNameDirectoryForContext(project.id),
      this.drafts.listForContext(project.id, dto.selectedDraftIds),
    ]);
    if (selectedDrafts.length !== dto.selectedDraftIds.length || selectedDrafts.some((draft) => draft.targetType !== spec.targetType)) {
      throw new BadRequestException('selected drafts must be pending suggestions of the selected kind in this project');
    }
    const targets = await owner.listSelectedForContext(project.id, selectedDrafts.flatMap((draft) => draft.targetId ? [draft.targetId] : []));
    if (targets.some((target) => target.canonStatus === 'archived')) throw new BadRequestException('archived story entities cannot be selected as preparation context');
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);
    this.addTaxonomyRefs(refs, { genres, tags });
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id,
      draft.textPreview || storyEntityDisplayName(draft.payload as JsonRecord, kind)));
    characters.forEach((item) => addSourceRef(refs, 'character', item.id, item.name));
    locations.forEach((item) => addSourceRef(refs, 'location', item.id, item.name));
    const sourceType = kind === 'story_items' ? 'story_item' : spec.targetType.replace(/^story_/, '');
    entities.forEach((item) => addSourceRef(refs, sourceType, item.id, storyEntityDisplayName(item, kind)));
    const payload = {
      project: pickProject(project), genres: genres.map(pickGenre), tags: tags.map(pickTag),
      request: { kind, count: dto.count, instruction: dto.userGuidance ?? dto.userInput ?? null },
      confirmed: {
        characters: characters.map((item) => pickFields(item, ['id', 'name', 'role', 'summary', 'importance'])),
        locations: locations.map((item) => pickFields(item, ['id', 'name', 'locationType', 'narrativeRole', 'summary', 'importance'])),
        [spec.payloadKey]: entities.map((item) => pickFields(item, ['id', ...spec.fields.map((field) => field.key), 'canonStatus'])),
      },
      selectedDrafts: selectedDrafts.map((draft) => ({ ...pickDraft(draft), candidate: true, roundId: draft.sourceTaskId })),
      existingNames: { [spec.payloadKey]: directory },
    };
    const built = this.completeBuild(project.id, dto.purpose, 'project', project.id, undefined, undefined, payload, refs, dto);
    this.worldPreviewBuilds.set(project, built);
    return built;
  }

  private async buildGenerateProjectProfile(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);

    const [{ genres, tags }, selectedDrafts] = await Promise.all([
      this.projects.getContextTaxonomy(project.id),
      this.findSelectedDrafts(project, dto, project.id),
    ]);

    this.addTaxonomyRefs(refs, { genres, tags });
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

  private async buildGenerateVolume(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);

    const [{ genres, tags }, volumes, plans, previousChapterSummaries, assets, selectedDrafts] = await Promise.all([
      this.projects.getContextTaxonomy(project.id),
      this.planning.listVolumesForContext(project.id),
      this.planning.listChapterPlansForContext(project.id, { limit: 40 }),
      this.recentSummaries(project, dto),
      this.findTopAssets(project.id),
      this.findSelectedDrafts(project, dto, project.id),
    ]);

    this.addTaxonomyRefs(refs, { genres, tags });
    volumes.forEach((volume) => addSourceRef(refs, 'volume', volume.id, volume.title));
    plans.forEach((plan) => addSourceRef(refs, 'chapter_plan', plan.id, plan.title));
    previousChapterSummaries.forEach((summary) => addSourceRef(refs, 'chapter_summary', summary.id, undefined, (summary as AnyRecord).stale));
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
      existingChapterPlans: plans.map((plan) => pickFields(plan, ['id', 'volumeId', 'orderIndex', 'title', 'goal', 'status', 'canonStatus'])),
      previousChapterSummaries: previousChapterSummaries.map(pickChapterSummary),
      assets: this.pickAssets(assets),
      selectedDrafts: selectedDrafts.map((draft) => ({ ...pickDraft(draft), candidate: true })),
    });

    return this.completeBuild(project.id, dto.purpose, 'project', project.id, undefined, undefined, payload, refs, dto);
  }

  private async buildGenerateChapterPlan(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);

    const targetPlan = dto.planId ? await this.planning.findActiveChapterPlan(project.id, dto.planId) : null;
    if (dto.planId) {
      if (!targetPlan) throw new NotFoundException(`ChapterPlan ${dto.planId} not found in project ${project.id}`);
      if (targetPlan.status === 'archived' || targetPlan.canonStatus === 'archived') {
        throw new BadRequestException('已归档的章节计划不能补写');
      }
      addSourceRef(refs, 'chapter_plan', targetPlan.id, targetPlan.title);
    }

    let volume: AnyRecord | null = null;
    if (!targetPlan && dto.volumeId) {
      volume = await this.planning.findActiveVolume(project.id, dto.volumeId);
      if (!volume) throw new NotFoundException(`Volume ${dto.volumeId} not found in project ${project.id}`);
      if (volume.status === 'archived') throw new BadRequestException('已归档的分卷不能生成章节计划');
      addSourceRef(refs, 'volume', volume.id, volume.title);
    }

    const volumeId = targetPlan?.volumeId ?? volume?.id;
    const targetId = targetPlan?.id ?? volume?.id ?? project.id;
    const [{ genres, tags }, allVolumes, existingPlans, allPlans, previousChapterSummaries, characterDirectory, locationDirectory, selectedDrafts] = await Promise.all([
      this.projects.getContextTaxonomy(project.id),
      this.planning.listVolumesForContext(project.id),
      this.planning.listChapterPlansForContext(project.id, volumeId ? { volumeId } : { unassignedOnly: true }),
      targetPlan ? [] : this.planning.listChapterPlansForContext(project.id, { limit: 60 }),
      this.recentSummaries(project, dto, volumeId ?? undefined),
      this.findWritingDirectory(project).then((rows) => rows.characters),
      this.findWritingDirectory(project).then((rows) => rows.locations),
      this.findSelectedDrafts(project, dto, targetId),
    ]);

    if (targetPlan) volume = allVolumes.find((item) => item.id === targetPlan.volumeId
      && item.projectId === project.id && !item.deletedAt && item.status !== 'archived') ?? null;
    const rawLinkedChapter = targetPlan?.chapterId ? await this.chapters.getChapter(project.id, targetPlan.chapterId).catch(() => null) : null;
    const linkedChapter = rawLinkedChapter && rawLinkedChapter.projectId === project.id
      && !rawLinkedChapter.deletedAt && rawLinkedChapter.status !== 'archived' ? rawLinkedChapter : null;
    this.addTaxonomyRefs(refs, { genres, tags });
    if (targetPlan) {
      if (volume) addSourceRef(refs, 'volume', volume.id, volume.title);
      if (linkedChapter) addSourceRef(refs, 'chapter', linkedChapter.id, linkedChapter.title);
    } else allVolumes.forEach((item) => addSourceRef(refs, 'volume', item.id, item.title));
    existingPlans.forEach((plan) => addSourceRef(refs, 'chapter_plan', plan.id, plan.title));
    previousChapterSummaries.forEach((summary) => addSourceRef(refs, 'chapter_summary', summary.id, undefined, summary.stale));
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));

    const otherVolumePlans = allPlans
      .filter((plan) => (volume ? plan.volumeId !== volume.id : plan.volumeId !== null))
      .slice(0, 24)
      .map((plan) => compactRecord({ id: plan.id, volumeId: plan.volumeId, orderIndex: plan.orderIndex, title: plan.title, goal: plan.goal }));

    const currentVolumeOrder = volume && volume.projectId === project.id && !volume.deletedAt
      && volume.status !== 'archived' && Number.isSafeInteger(volume.orderIndex) && volume.orderIndex >= 0
      ? volume.orderIndex as number : null;
    const volumeDirectory = allVolumes.map((item) => {
      // Keep the legacy whole-book directory when no current boundary is known.
      const includeSummary = !targetPlan && (currentVolumeOrder === null
        || (item.projectId === project.id && !item.deletedAt && item.status !== 'archived'
          && Number.isSafeInteger(item.orderIndex) && item.orderIndex >= 0 && item.orderIndex <= currentVolumeOrder));
      return pickFields(item, ['id', 'orderIndex', 'title', 'goal', ...(includeSummary ? ['summary'] : [])]);
    });

    const payload: JsonRecord = compactRecord({
      project: pickProject(project),
      genres: genres.map(pickGenre),
      tags: tags.map(pickTag),
      request: compactRecord({
        ...(targetPlan ? { planId: targetPlan.id, volumeId: targetPlan.volumeId ?? null } : { volumeId: volume?.id ?? null, count: dto.count ?? 5 }),
        userGuidance: dto.userGuidance ?? dto.userInput ?? null,
      }),
      volume: pickVolume(volume),
      allVolumes: volumeDirectory,
      ...(targetPlan ? {
        targetPlan: pickChapterPlan(targetPlan),
        linkedChapter: linkedChapter ? pickChapter(linkedChapter) : null,
        siblingPlans: existingPlans.map((plan) => compactRecord({
          ...pickFields(plan, ['id', 'orderIndex', 'title', 'goal', 'pov', 'status']),
          isTarget: plan.id === targetPlan.id,
        })),
      } : { existingPlans: existingPlans.map(pickChapterPlan), otherVolumePlans }),
      previousChapterSummaries: previousChapterSummaries.map(pickChapterSummary),
      assets: {},
      characterDirectory,
      locationDirectory,
      selectedDrafts: selectedDrafts.map((draft) => ({ ...pickDraft(draft), candidate: true })),
    });

    await this.attachFocusedWritingAssets(project, dto, payload, refs);
    await this.attachWritingContinuity(project, payload, refs, linkedChapter, volume);
    await this.attachWritingMemory(project, dto, payload, refs, linkedChapter);
    payload.relationships = await this.findWritingRelationships(project, payload);
    this.addRelationshipRefs(refs, payload.relationships);
    return this.completeBuild(project.id, dto.purpose, targetPlan ? 'chapter_plan' : volume ? 'volume' : 'project', targetId, linkedChapter?.id, undefined, payload, refs, dto);
  }

  private async loadVerifiedChapterProfile(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>) {
    if (!dto.chapterId) throw new BadRequestException(`chapterId is required for ${dto.purpose}`);
    const profile = this.chapterProfiles.get(project) ?? await this.chapters.findChapterContextProfile(project.id, dto.chapterId, dto.previousChapterCount, project);
    if (!profile || profile.chapter.status === 'archived') throw new NotFoundException(`Chapter ${dto.chapterId} not found in project ${project.id}`);
    if (!this.chapterProfiles.has(project)) {
      const previousChapterSummaries = await this.markChapterSummaries(project, profile.previousChapterSummaries);
      const marked = {
        ...profile, previousChapterSummaries,
        currentChapterSummary: profile.currentChapterSummary ? markDerivedRecord(profile.currentChapterSummary, 'chapterVersionId', profile.currentVersion) : null,
      };
      this.chapterProfiles.set(project, marked as typeof profile);
      return marked as typeof profile;
    }
    return profile;
  }

  private async loadChapterBaseContext(project: ContextProject, profile: NonNullable<Awaited<ReturnType<ChaptersService['findChapterContextProfile']>>>, dto: ReturnType<ContextBuilderService['normalizeDto']>, refs: SourceRef[]) {
    const { chapter, previousChapterSummaries } = profile;
    const splitting = dto.purpose === 'generate_chapter_scenes';
    const currentVersion = splitting ? null : profile.currentVersion;
    const currentChapterSummary = splitting ? null : profile.currentChapterSummary;
    const [planning, sceneProfiles, assets, selectedDrafts, taxonomy, characterDirectory, locationDirectory] = await Promise.all([
      this.planning.findChapterPlanningProfile(project.id, chapter.id, chapter.volumeId),
      this.sceneProfilesForRecaps(project, chapter.id),
      dto.purpose === 'summarize_chapter' ? this.findTopAssets(project.id) : null,
      this.findSelectedDrafts(project, dto, chapter.id),
      splitting ? this.projects.getContextTaxonomy(project.id) : null,
      splitting ? this.findWritingDirectory(project).then((rows) => rows.characters) : [],
      splitting ? this.findWritingDirectory(project).then((rows) => rows.locations) : [],
    ]);
    const { volume, chapterPlan } = planning;
    if (taxonomy) this.addTaxonomyRefs(refs, taxonomy);
    if (volume) addSourceRef(refs, 'volume', volume.id, volume.title);
    if (chapterPlan) addSourceRef(refs, 'chapter_plan', chapterPlan.id, chapterPlan.title);
    if (currentVersion) addSourceRef(refs, 'chapter_version', currentVersion.id, currentVersion.changeSummary);
    previousChapterSummaries.forEach((summary) => addSourceRef(refs, 'chapter_summary', summary.id, undefined, (summary as AnyRecord).stale));
    if (currentChapterSummary) addSourceRef(refs, 'chapter_summary', currentChapterSummary.id, undefined, (currentChapterSummary as AnyRecord).stale);
    return { volume, chapterPlan, currentVersion, previousChapterSummaries, currentChapterSummary, sceneProfiles, assets, selectedDrafts, taxonomy, characterDirectory, locationDirectory };
  }

  private buildChapterSceneContexts({ scenes, plans, versions, summaries, handoffs }: Awaited<ReturnType<ScenesService['listChapterSceneProfilesForContext']>>, includeVersion: boolean, refs: SourceRef[]) {
    const summaryMap = new Map(this.latestPerScene(summaries).map((row) => [row.sceneId, row]));
    const handoffMap = new Map(this.latestPerScene(handoffs).map((row) => [row.sceneId, row]));
    const sceneContexts = scenes.map((scene) => {
      const plan = plans.get(scene.id), version = versions.get(scene.id);
      const summaryRow = summaryMap.get(scene.id), handoffRow = handoffMap.get(scene.id);
      const summary = summaryRow ? markDerivedRecord(summaryRow, 'sceneVersionId', version) : null;
      const handoff = handoffRow ? markDerivedRecord(handoffRow, 'sceneVersionId', version) : null;
      addSourceRef(refs, 'scene', scene.id, scene.title);
      if (plan) addSourceRef(refs, 'scene_plan', plan.id, plan.title);
      if (includeVersion && version) addSourceRef(refs, 'scene_version', version.id, version.changeSummary);
      if (summary) addSourceRef(refs, 'scene_summary', summary.id, undefined, summary.stale);
      if (handoff) addSourceRef(refs, 'scene_handoff', handoff.id, undefined, handoff.stale);
      return compactRecord({
        scene: pickScene(scene), currentPlan: pickScenePlan(plan ?? null),
        ...(includeVersion ? { currentVersion: pickTextVersion(version ?? null, 'sceneId', true) } : {}),
        confirmedSummary: summary ? pickSceneSummary(summary) : null,
        confirmedHandoff: handoff ? pickSceneHandoff(handoff) : null,
      });
    });
    return { sceneContexts, confirmedSceneSummaryCount: summaryMap.size };
  }

  private async buildChapterContext(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    const profile = await this.loadVerifiedChapterProfile(project, dto);
    const { chapter } = profile;
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);
    addSourceRef(refs, 'chapter', chapter.id, chapter.title);

    const { volume, chapterPlan, currentVersion, previousChapterSummaries, currentChapterSummary, sceneProfiles, assets, selectedDrafts, taxonomy, characterDirectory, locationDirectory } =
      await this.loadChapterBaseContext(project, profile, dto, refs);
    const splitting = dto.purpose === 'generate_chapter_scenes';
    const summarizing = dto.purpose === 'summarize_chapter';
    const { sceneContexts, confirmedSceneSummaryCount } = this.buildChapterSceneContexts(sceneProfiles, !summarizing && !splitting, refs);
    const hasCurrentBody = Boolean(currentVersion && typeof currentVersion.content === 'string' && currentVersion.content.trim().length > 0);
    if (summarizing && !hasCurrentBody && confirmedSceneSummaryCount === 0) {
      throw new BadRequestException('当前章节还没有已激活的章节正文，也没有已确认的场景摘要；请先装配或保存章节正文，或至少确认一份场景摘要后再提炼。');
    }

    if (assets) this.addAssetRefs(refs, assets);
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));

    const payload: JsonRecord = compactRecord({
      project: pickProject(project),
      ...(taxonomy ? { genres: taxonomy.genres.map(pickGenre), tags: taxonomy.tags.map(pickTag) } : {}),
      volume: pickVolume(volume),
      chapter: pickChapter(chapter),
      chapterPlan: pickChapterPlan(chapterPlan),
      ...(!splitting ? { currentVersion: pickTextVersion(currentVersion, 'chapterId', false) } : {}),
      previousChapterSummaries: previousChapterSummaries.map(pickChapterSummary),
      ...(splitting ? { existingScenes: sceneContexts } : {
        currentChapterSummary: currentChapterSummary ? pickChapterSummary(currentChapterSummary) : null,
        scenes: sceneContexts,
      }),
      assets: assets ? this.pickAssets(assets) : {},
      ...(splitting ? { characterDirectory, locationDirectory } : {}),
      selectedDrafts: selectedDrafts.map((draft) => summarizing || splitting ? { ...pickDraft(draft), candidate: true } : pickDraft(draft)),
    });

    if (!summarizing) {
      await this.attachFocusedWritingAssets(project, dto, payload, refs);
      await this.attachWritingContinuity(project, payload, refs, chapter, volume);
      await this.attachPreviousTail(project, payload, refs, chapter);
      await this.attachWritingMemory(project, dto, payload, refs, chapter);
      payload.relationships = await this.findWritingRelationships(project, payload);
      this.addRelationshipRefs(refs, payload.relationships);
    }
    return this.completeBuild(project.id, dto.purpose, 'chapter', chapter.id, chapter.id, undefined, payload, refs, dto);
  }

  private async buildSceneContext(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>, summarizing: boolean): Promise<BuiltContext> {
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

    const [chapterPlan, scenePlan, currentVersion, previousScenes, previousChapterSummaries, povCharacter, primaryLocation, selectedDrafts, nextScene, volume] = await Promise.all([
      summarizing ? null : this.planning.findChapterPlanForContext(project.id, chapter.id),
      this.scenes.findPlanForContext(project.id, scene),
      summarizing ? recapVersion : dto.purpose === 'generate_scene' ? this.scenes.findCurrentVersionForContext(project.id, scene) : null,
      this.sceneProfilesForRecaps(project, chapter.id, dto.purpose === 'generate_scene_plan' ? scene.id : undefined),
      summarizing ? [] : this.previousSummaries(project, chapter, dto.previousChapterCount),
      scene.povCharacterId ? this.characters.findConfirmedForContext(project.id, scene.povCharacterId) : null,
      scene.primaryLocationId ? this.locations.findConfirmedForContext(project.id, scene.primaryLocationId) : null,
      this.findSelectedDrafts(project, dto, scene.id),
      summarizing ? this.scenes.findNextSceneInChapter(project.id, scene) : null,
      !summarizing && chapter.volumeId ? this.planning.findActiveVolume(project.id, chapter.volumeId) : null,
    ]);

    const nextScenePlan = nextScene ? await this.scenes.findPlanForContext(project.id, nextScene) : null;
    if (chapterPlan) addSourceRef(refs, 'chapter_plan', chapterPlan.id, chapterPlan.title);
    if (scenePlan) addSourceRef(refs, 'scene_plan', scenePlan.id, scenePlan.title);
    if (currentVersion && !summarizing) addSourceRef(refs, 'scene_version', currentVersion.id, currentVersion.changeSummary ?? undefined);
    if (nextScene) addSourceRef(refs, 'scene', nextScene.id, nextScene.title);
    if (nextScenePlan) addSourceRef(refs, 'scene_plan', nextScenePlan.id, nextScenePlan.title);
    if (povCharacter) addSourceRef(refs, 'character', povCharacter.id, povCharacter.name);
    if (primaryLocation) addSourceRef(refs, 'location', primaryLocation.id, primaryLocation.name);
    previousChapterSummaries.forEach((summary) => addSourceRef(refs, 'chapter_summary', summary.id, undefined, summary.stale));

    const { activeChapterScenes, previousSceneSummaries, previousSceneHandoffs, previousHandoff } = this.priorSceneRecaps(previousScenes, scene, summarizing);

    previousSceneSummaries.forEach((summary) => addSourceRef(refs, 'scene_summary', summary.id, undefined, summary.stale));
    (summarizing ? previousHandoff ? [previousHandoff] : [] : previousSceneHandoffs).forEach((handoff) => addSourceRef(refs, 'scene_handoff', handoff.id, undefined, handoff.stale));
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));

    const payload: JsonRecord = compactRecord({
      project: pickProject(project),
      chapter: pickChapter(chapter),
      ...(!summarizing ? {
        chapterPlan: pickChapterPlan(chapterPlan),
        previousChapterSummaries: previousChapterSummaries.map(pickChapterSummary),
        chapterScenes: activeChapterScenes.map((item) => pickFields(item, ['id', 'orderIndex', 'title', 'goal', 'status'])),
      } : {}),
      scene: pickScene(scene),
      scenePlan: pickScenePlan(scenePlan),
      currentVersion: currentVersion ? pickFields(currentVersion, ['id', 'content', 'wordCount', 'source', 'changeSummary']) : null,
      ...(summarizing ? {
        nextScene: nextScene ? pickFields(nextScene, ['id', 'orderIndex', 'title', 'goal']) : null,
        nextScenePlan: pickScenePlan(nextScenePlan),
      } : {
        previousSceneSummaries: previousSceneSummaries.map(pickSceneSummary),
        previousSceneHandoffs: previousSceneHandoffs.map(pickSceneHandoff),
      }),
      previousHandoff: previousHandoff ? pickSceneHandoff(previousHandoff) : null,
      related: compactRecord({ povCharacter: povCharacter ? pickNamedAsset(povCharacter) : null, primaryLocation: primaryLocation ? pickNamedAsset(primaryLocation) : null }),
      ...(!summarizing ? { assets: {} } : {}),
      selectedDrafts: selectedDrafts.map(pickDraft),
    });

    if (!summarizing) {
      await this.attachFocusedWritingAssets(project, dto, payload, refs);
      await this.attachWritingContinuity(project, payload, refs, chapter, volume);
      await this.attachPreviousTail(project, payload, refs, chapter, scene, previousScenes);
      await this.attachWritingMemory(project, dto, payload, refs, chapter, scene);
      payload.relationships = await this.findWritingRelationships(project, payload);
      this.addRelationshipRefs(refs, payload.relationships);
    }
    return this.completeBuild(project.id, dto.purpose, 'scene', scene.id, chapter.id, scene.id, payload, refs, dto);
  }

  private async buildExtractMemory(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    const chapter = await this.ensureChapter(project.id, dto.chapterId!);
    if (!Number.isSafeInteger(chapter.orderIndex) || chapter.orderIndex < 0 || chapter.orderIndex > 2147483647) {
      throw new BadRequestException('extract_memory requires a valid non-negative chapter order');
    }
    const scene = dto.sceneId ? await this.scenes.getScene(project.id, dto.sceneId) : null;
    if (scene && (scene.canonStatus === 'archived' || scene.status === 'archived')) {
      throw new NotFoundException(`Scene ${scene.id} not found in project ${project.id}`);
    }
    if (scene && scene.chapterId !== chapter.id) throw new BadRequestException('scene does not belong to the supplied chapterId');
    const [version, summaries] = await Promise.all([
      scene ? this.scenes.findCurrentVersionForContext(project.id, scene)
        : this.chapters.findCurrentVersionForContext(project.id, chapter),
      scene ? this.scenes.listSummaries(project.id, scene.id)
        : this.chapters.listSummaries(project.id, chapter.id),
    ]);
    const hasText = (record: AnyRecord | null, field: string) =>
      typeof record?.[field] === 'string' && record[field].trim().length > 0;
    const currentVersion = hasText(version, 'content') ? version : null;
    // Extraction needs the latest usable confirmed summary, including when
    // persisted blank rows are newer. Read only this target through its owner;
    // keep the writing-purpose summary selection unchanged.
    const confirmedSummary = summaries.filter(row => row.projectId === project.id
      && row.chapterId === chapter.id && (!scene || 'sceneId' in row && row.sceneId === scene.id)
      && row.deletedAt === null && row.canonStatus === 'confirmed' && hasText(row, 'summary'))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))[0] ?? null;
    if (!currentVersion && !confirmedSummary) {
      throw new BadRequestException('目标章/场尚无非空激活正文或确认摘要，无法提炼记忆');
    }
    const sourceType = currentVersion ? scene ? 'scene_version' : 'chapter_version'
      : scene ? 'scene_summary' : 'chapter_summary';
    const source = currentVersion ?? confirmedSummary!;
    const [existingMemories, entityDirectory] = await Promise.all([
      this.novelMemory.listForExtractionContext(project.id, chapter.orderIndex),
      this.findExtractionDirectory(project),
    ]);
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);
    addSourceRef(refs, 'chapter', chapter.id, chapter.title);
    if (scene) addSourceRef(refs, 'scene', scene.id, scene.title);
    addSourceRef(refs, sourceType, source.id);
    if (confirmedSummary) addSourceRef(refs, scene ? 'scene_summary' : 'chapter_summary', confirmedSummary.id);
    existingMemories.forEach(memory => addSourceRef(refs, 'memory_record', memory.id, memory.title));
    // All directory rows are supplied to the model and recorded, without writing caps.
    entityDirectory.forEach(entity => addSourceRef(refs, entity.entityType, entity.id, entity.name));
    const payload: JsonRecord = {
      project: pickProject(project),
      chapterId: chapter.id, chapterOrder: chapter.orderIndex,
      sceneId: scene?.id ?? null, sourceVersionId: currentVersion?.id ?? null,
      chapter: pickFields(chapter, ['id', 'title', 'orderIndex', 'status']),
      scene: scene ? pickScene(scene) : null,
      source: { sourceType, id: source.id, content: currentVersion ? currentVersion.content : confirmedSummary!.summary },
      currentVersion: currentVersion ? pickFields(currentVersion, ['id', 'content', 'wordCount', 'source', 'changeSummary']) : null,
      confirmedSummary: confirmedSummary ? scene ? pickSceneSummary(confirmedSummary) : pickChapterSummary(confirmedSummary) : null,
      existingMemories, entityDirectory,
    };
    return this.completeBuild(project.id, dto.purpose, scene ? 'scene' : 'chapter', scene?.id ?? chapter.id,
      chapter.id, scene?.id, payload, refs, dto);
  }

  private async buildReviewWriting(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    const chapter = await this.ensureChapter(project.id, dto.chapterId!);
    if (!Number.isSafeInteger(chapter.orderIndex) || chapter.orderIndex < 0 || chapter.orderIndex > 2147483647) {
      throw new BadRequestException('review_writing requires a valid non-negative chapter order');
    }
    const scene = dto.sceneId ? await this.scenes.getScene(project.id, dto.sceneId) : null;
    if (scene && (scene.canonStatus === 'archived' || scene.status === 'archived')) {
      throw new NotFoundException(`Scene ${scene.id} not found in project ${project.id}`);
    }
    if (scene && scene.chapterId !== chapter.id) {
      throw new BadRequestException('scene does not belong to the supplied chapterId');
    }
    const version = scene
      ? await this.scenes.findCurrentVersionForContext(project.id, scene)
      : await this.chapters.findCurrentVersionForContext(project.id, chapter);
    if (!version || typeof version.content !== 'string' || version.content.trim().length === 0) {
      throw new BadRequestException('目标章/场尚无非空激活正文，无法进行审稿');
    }

    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);
    addSourceRef(refs, 'chapter', chapter.id, chapter.title);

    const [
      { directory },
      sceneProfiles,
      scenePlan,
      povCharacter,
      primaryLocation,
      chapterPlanning,
    ] = await Promise.all([
      this.findWritingDirectory(project),
      this.sceneProfilesForRecaps(project, chapter.id),
      scene ? this.scenes.findPlanForContext(project.id, scene) : Promise.resolve(null),
      scene?.povCharacterId ? this.characters.findConfirmedForContext(project.id, scene.povCharacterId) : Promise.resolve(null),
      scene?.primaryLocationId ? this.locations.findConfirmedForContext(project.id, scene.primaryLocationId) : Promise.resolve(null),
      scene ? Promise.resolve(null) : this.planning.findChapterPlanningProfile(project.id, chapter.id, chapter.volumeId),
    ]);

    const content = version.content;
    const paragraphs = splitReviewParagraphs(content);
    const rawWordCount = 'wordCount' in version ? version.wordCount : null;
    const wordCount = typeof rawWordCount === 'number' && Number.isFinite(rawWordCount) && rawWordCount > 0
      ? rawWordCount
      : Array.from(content.replace(/\s/g, '')).length;
    const manuscript = {
      versionId: version.id,
      wordCount,
      content,
      numberedParagraphs: paragraphs.map((paragraph) => ({
        index: paragraph.index,
        label: `[P${paragraph.index + 1}]`,
        text: paragraph.text,
      })),
    };

    const previousHandoff = scene ? this.priorSceneRecaps(sceneProfiles, scene, false).previousHandoff : null;
    const chapterPlan = chapterPlanning?.chapterPlan ?? null;
    let chapterScenes: AnyRecord[] = [];

    if (scene) {
      addSourceRef(refs, 'scene', scene.id, scene.title);
      addSourceRef(refs, 'scene_version', version.id, version.changeSummary ?? undefined);
      if (scenePlan) addSourceRef(refs, 'scene_plan', scenePlan.id, scenePlan.title);
      if (previousHandoff) addSourceRef(refs, 'scene_handoff', previousHandoff.id, undefined, previousHandoff.stale);
      if (povCharacter) addSourceRef(refs, 'character', povCharacter.id, povCharacter.name);
      if (primaryLocation) addSourceRef(refs, 'location', primaryLocation.id, primaryLocation.name);
    } else {
      addSourceRef(refs, 'chapter_version', version.id, version.changeSummary ?? undefined);
      if (chapterPlan) addSourceRef(refs, 'chapter_plan', chapterPlan.id, chapterPlan.title);
      chapterScenes = this.buildChapterSceneContexts(sceneProfiles, false, refs).sceneContexts;
    }

    const scanTexts: string[] = [];
    const collect = (value: unknown) => {
      if (typeof value === 'string') {
        if (value.trim()) scanTexts.push(value);
      } else if (Array.isArray(value)) {
        value.forEach(collect);
      } else if (value && typeof value === 'object') {
        Object.values(value).forEach(collect);
      }
    };
    collect(content);
    collect(pickChapter(chapter));
    if (scene) {
      collect(pickScene(scene));
      if (scenePlan) collect(pickScenePlan(scenePlan));
      if (previousHandoff) collect(pickSceneHandoff(previousHandoff));
    } else {
      if (chapterPlan) collect(pickChapterPlan(chapterPlan));
      collect(chapterScenes);
    }
    collect(dto.userInput);
    collect(dto.userGuidance);

    const confirmedId = (entityType: EntityDirectoryEntry['entityType'], id: unknown) =>
      typeof id === 'string' && directory.some((entry) => entry.entityType === entityType && entry.id === id) ? id : undefined;

    const explicitRefs: Array<{ entityType: EntityDirectoryEntry['entityType']; id: string }> = [];
    const addExplicit = (entityType: EntityDirectoryEntry['entityType'], id: unknown) => {
      const validId = confirmedId(entityType, id);
      if (!validId) return;
      if (!explicitRefs.some((ref) => ref.entityType === entityType && ref.id === validId)) {
        explicitRefs.push({ entityType, id: validId });
      }
      const entry = directory.find((item) => item.entityType === entityType && item.id === validId);
      if (entry) scanTexts.push(entry.name);
    };
    const targetScenes = scene ? [scene] : sceneProfiles.scenes;
    for (const item of targetScenes) {
      addExplicit('character', item.povCharacterId);
      addExplicit('location', item.primaryLocationId);
    }

    const hits = matchMentionedEntities({ texts: scanTexts, directory, explicitRefs });
    const selected = this.writingSelectedAssets.get(project)!;
    const isConfirmedRow = (row: AnyRecord | undefined) =>
      Boolean(row && row.canonStatus === 'confirmed' && row.projectId === project.id && !row.deletedAt);

    const charHits = hits.filter((hit) => hit.entityType === 'character');
    const locHits = hits.filter((hit) => hit.entityType === 'location');
    const worldRuleHits = hits.filter((hit) => hit.entityType === 'world_rule');
    const allWorldRuleIds = directory.filter((entry) => entry.entityType === 'world_rule').map((entry) => entry.id);

    const otherKinds = ['factions', 'species', 'storyItems', 'abilities'] as const;
    const owners = this.writingAssetOwners();

    const [
      selectedCharacters,
      topCharacters,
      selectedLocations,
      topLocations,
      allWorldRules,
      topWorldRules,
      ...otherSelectedBatches
    ] = await Promise.all([
      this.characters.listSelectedForContext(project.id, charHits.map((hit) => hit.id)),
      this.characters.listForContext(project.id, reviewAssetCaps.characters),
      this.locations.listSelectedForContext(project.id, locHits.map((hit) => hit.id)),
      this.locations.listForContext(project.id, reviewAssetCaps.locations),
      this.worldRules.listSelectedForContext(project.id, allWorldRuleIds),
      this.worldRules.listForContext(project.id, reviewAssetCaps.worldRules),
      ...otherKinds.map((kind) => {
        const entityType = writingAssetTypes[kind];
        const hitIds = hits.filter((hit) => hit.entityType === entityType).map((hit) => hit.id);
        return hitIds.length ? owners[kind].listSelectedForContext(project.id, hitIds) : Promise.resolve([]);
      }),
    ]);

    selectedCharacters.forEach((row) => selected.set(`character:${row.id}`, row));
    topCharacters.forEach((row) => selected.set(`character:${row.id}`, row));
    selectedLocations.forEach((row) => selected.set(`location:${row.id}`, row));
    topLocations.forEach((row) => selected.set(`location:${row.id}`, row));
    allWorldRules.forEach((row) => selected.set(`world_rule:${row.id}`, row));
    topWorldRules.forEach((row) => selected.set(`world_rule:${row.id}`, row));
    otherKinds.forEach((kind, index) => {
      const entityType = writingAssetTypes[kind];
      otherSelectedBatches[index].forEach((row: AnyRecord) => selected.set(`${entityType}:${row.id}`, row));
    });

    const pickConfirmedRanked = (
      selectedRows: AnyRecord[],
      topRows: AnyRecord[],
      kindHits: typeof hits,
      cap: number,
    ) => {
      const confirmedSelected = selectedRows.filter(isConfirmedRow);
      const byId = new Map(confirmedSelected.map((row) => [row.id, row]));
      const prioritized = kindHits.flatMap((hit) => byId.has(hit.id) ? [byId.get(hit.id)!] : []);
      const seen = new Set<string>();
      return [...prioritized, ...topRows].filter((row) => {
        if (!isConfirmedRow(row) || seen.has(row.id)) return false;
        seen.add(row.id);
        return true;
      }).slice(0, cap);
    };

    const characters = pickConfirmedRanked(selectedCharacters, topCharacters, charHits, reviewAssetCaps.characters);
    const locations = pickConfirmedRanked(selectedLocations, topLocations, locHits, reviewAssetCaps.locations);

    const worldRuleHitSet = new Set(worldRuleHits.map((hit) => hit.id));
    const seenWorldRules = new Set<string>();
    const confirmedWorldRules = [...allWorldRules, ...topWorldRules].filter((row) => {
      if (!isConfirmedRow(row) || seenWorldRules.has(row.id)) return false;
      seenWorldRules.add(row.id);
      return true;
    });
    const worldRuleRank = (row: AnyRecord) => {
      const mentioned = worldRuleHitSet.has(row.id);
      if (row.isHardRule && mentioned) return 0;
      if (row.isHardRule) return 1;
      if (mentioned) return 2;
      return 3;
    };
    const timestamp = (value: unknown) => (value ? new Date(value as string | number | Date).getTime() || 0 : 0);
    confirmedWorldRules.sort((a, b) =>
      worldRuleRank(a) - worldRuleRank(b)
      || Number(b.importance ?? 0) - Number(a.importance ?? 0)
      || timestamp(b.updatedAt) - timestamp(a.updatedAt)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const worldRules = confirmedWorldRules.slice(0, reviewAssetCaps.worldRules);

    const confirmedEntityDirectory = directory.filter((entry) => {
      if (entry.entityType === 'character' || entry.entityType === 'location') return true;
      return isConfirmedRow(selected.get(`${entry.entityType}:${entry.id}`));
    });

    const confirmedOtherHitIds = otherKinds.flatMap((kind, index) =>
      otherSelectedBatches[index].filter(isConfirmedRow).map((row: AnyRecord) => row.id));
    const relationshipEntityIds = [...new Set([
      ...characters.map((row) => row.id),
      ...locations.map((row) => row.id),
      ...worldRules.map((row) => row.id),
      ...confirmedOtherHitIds,
    ])].sort();

    const [characterStates, relationships, memory] = await Promise.all([
      characters.length
        ? this.characters.listLatestStatesAsOfChapterForContext(project.id, characters.map((row) => row.id), chapter.orderIndex)
        : Promise.resolve([]),
      this.findRelationshipsForWritingEntities(project, relationshipEntityIds),
      this.memoryRetrieval.retrieveForWriting({
        projectId: project.id,
        currentChapterOrder: chapter.orderIndex,
        povCharacterId: scene ? confirmedId('character', scene.povCharacterId) ?? null : null,
        primaryLocationId: scene ? confirmedId('location', scene.primaryLocationId) ?? null : null,
        scanTexts,
        entityDirectory: confirmedEntityDirectory,
        excludedMemoryIds: dto.excludedMemoryIds,
      }),
    ]);

    const statesByCharacter = new Map(characterStates.map((state) => [state.characterId, state]));
    const pickedCharacters = characters.map((row) => {
      const picked = pickNamedAsset(row);
      const state = statesByCharacter.get(row.id);
      return state ? { ...picked, stateAsOfChapter: state } : picked;
    });
    const pickedLocations = locations.map(pickNamedAsset);
    const pickedWorldRules = worldRules.map(pickNamedAsset);

    characters.forEach((row) => addSourceRef(refs, 'character', row.id, row.name));
    locations.forEach((row) => addSourceRef(refs, 'location', row.id, row.name));
    worldRules.forEach((row) => addSourceRef(refs, 'world_rule', row.id, row.title));
    this.addRelationshipRefs(refs, relationships);
    memory.sourceRefs.forEach((ref) => addSourceRef(refs, ref.type, ref.id, ref.label));

    const writingCraft = pickWritingCraft(project);
    const relatedPovCharacter = povCharacter ? (() => {
      const picked = pickNamedAsset(povCharacter);
      const state = statesByCharacter.get(povCharacter.id);
      return state ? { ...picked, stateAsOfChapter: state } : picked;
    })() : null;
    const relatedPrimaryLocation = primaryLocation ? pickNamedAsset(primaryLocation) : null;

    const payload: JsonRecord = {
      targetKind: scene ? 'scene' : 'chapter',
      chapterId: chapter.id,
      chapterOrder: chapter.orderIndex,
      sceneId: scene?.id ?? null,
      baseVersionId: version.id,
      project: pickProject(project),
      ...(writingCraft ? { writingCraft } : {}),
      chapter: pickChapter(chapter),
      manuscript,
      ...(scene
        ? {
            scene: pickScene(scene),
            scenePlan: pickScenePlan(scenePlan),
            previousHandoff: previousHandoff ? pickSceneHandoff(previousHandoff) : null,
            ...(relatedPovCharacter || relatedPrimaryLocation
              ? {
                  related: compactRecord({
                    povCharacter: relatedPovCharacter,
                    primaryLocation: relatedPrimaryLocation,
                  }),
                }
              : {}),
          }
        : {
            chapterPlan: pickChapterPlan(chapterPlan),
            scenes: chapterScenes,
          }),
      characters: pickedCharacters,
      locations: pickedLocations,
      worldRules: pickedWorldRules,
      relationships,
      memory,
    };

    return this.completeBuild(
      project.id,
      dto.purpose,
      scene ? 'scene' : 'chapter',
      scene?.id ?? chapter.id,
      chapter.id,
      scene?.id,
      payload,
      refs,
      dto,
    );
  }

  private async findExtractionDirectory(project: ContextProject) {
    const { directory } = await this.findWritingDirectory(project);
    const selected = this.writingSelectedAssets.get(project)!;
    await Promise.all(Object.entries(this.writingAssetOwners()).map(async ([kind, owner]) => {
      const entityType = writingAssetTypes[kind as keyof typeof writingAssetTypes];
      if (entityType === 'character' || entityType === 'location') return;
      const ids = directory.filter(entry => entry.entityType === entityType
        && !selected.has(`${entityType}:${entry.id}`)).map(entry => entry.id);
      if (!ids.length) return;
      const rows = await owner.listSelectedForContext(project.id, ids);
      rows.forEach(row => selected.set(`${entityType}:${row.id}`, row));
    }));
    return directory.filter(entry => {
      if (entry.entityType === 'character' || entry.entityType === 'location') return true;
      const row = selected.get(`${entry.entityType}:${entry.id}`);
      return row?.canonStatus === 'confirmed' && row.projectId === project.id && !row.deletedAt;
    });
  }

  private async findWritingRelationships(project: ContextProject, payload: JsonRecord) {
    const focusedIds = this.writingEntityIds.get(project);
    if (focusedIds) return this.findRelationshipsForWritingEntities(project, focusedIds);
    const scenes: AnyRecord[] = payload.scene ? [payload.scene]
      : (payload.scenes ?? payload.existingScenes ?? []).map((context: AnyRecord) => context.scene);
    if (payload.linkedChapter) scenes.push(...(await this.sceneProfilesForRecaps(project, payload.linkedChapter.id)).scenes);
    const ids = [...new Set(scenes.flatMap((scene) => [scene.povCharacterId, scene.primaryLocationId])
      .filter((id): id is string => typeof id === 'string' && id.length > 0))].sort();
    return this.findRelationshipsForWritingEntities(project, ids);
  }

  // Q2-2 can pass its expanded explicit/mention ID set through this same owner query.
  private findRelationshipsForWritingEntities(project: ContextProject, entityIds: readonly string[]) {
    const reads = this.relationshipReads.get(project)!;
    const key = JSON.stringify([...new Set(entityIds)].sort());
    let rows = reads.get(key);
    if (!rows) {
      rows = this.relationships.listConfirmedForContextByEntities(project.id, entityIds, 16)
        .then((relationships) => relationships.map((row) => pickFields(row, [
          'id', 'sourceType', 'sourceId', 'sourceName', 'targetType', 'targetId', 'targetName',
          'relationType', 'label', 'description', 'direction', 'strength', 'importance', 'startsAt', 'endsAt',
        ])));
      reads.set(key, rows);
    }
    return rows;
  }

  private addRelationshipRefs(refs: SourceRef[], relationships: AnyRecord[]) {
    relationships.forEach((row) => addSourceRef(refs, 'relationship', row.id,
      `${row.sourceName ?? `${row.sourceType}:${row.sourceId}`} — ${row.label ?? row.relationType} — ${row.targetName ?? `${row.targetType}:${row.targetId}`}`));
  }

  private priorSceneRecaps(profile: Awaited<ReturnType<ScenesService['listChapterSceneProfilesForContext']>>, scene: AnyRecord, summarizing: boolean) {
    const activeChapterScenes = profile.scenes;
    const priorScenes = activeChapterScenes.filter((item) => item.orderIndex < scene.orderIndex);
    const priorSceneOrder = new Map(priorScenes.map((item, index) => [item.id, index]));
    const mark = (rows: AnyRecord[]) => this.latestPerScene(rows.filter((row) => priorSceneOrder.has(row.sceneId)))
      .map((row) => markDerivedRecord(row, 'sceneVersionId', profile.versions.get(row.sceneId)));
    const previousSceneSummaries = summarizing ? [] : mark(profile.summaries)
      .sort((a, b) => priorSceneOrder.get(a.sceneId)! - priorSceneOrder.get(b.sceneId)!);
    const previousSceneHandoffs = mark(profile.handoffs)
      .sort((a, b) => priorSceneOrder.get(a.sceneId)! - priorSceneOrder.get(b.sceneId)!);
    const previousHandoff = previousSceneHandoffs[previousSceneHandoffs.length - 1] ?? null;
    return { activeChapterScenes, previousSceneSummaries, previousSceneHandoffs, previousHandoff };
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

  private async ensureProject(projectId: string, client: Prisma.TransactionClient = this.prisma, selection?: Prisma.Project$generatedDraftsArgs) {
    const id = trimId(projectId);
    if (!id) throw new BadRequestException('projectId is required');
    const project = await this.chapters.verifyProjectForChapterContext(id, client, selection);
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

  private writingAssetOwners() {
    return { characters: this.characters, locations: this.locations, factions: this.factions,
      species: this.species, worldRules: this.worldRules, storyItems: this.storyItems, abilities: this.abilities };
  }

  private async attachWritingMemory(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>,
    payload: JsonRecord, refs: SourceRef[], chapter: AnyRecord | null, scene?: AnyRecord) {
    if (!relationshipPurposes.has(dto.purpose)) return;
    // A volume or an unlinked plan proves no writing-time chapter boundary.
    // Chapter-wide generation intentionally has no implicit POV or primary location:
    // its several scenes may have different viewpoints, so secrets stay unknown.
    const hasChapterOrder = chapter && chapter.projectId === project.id && !chapter.deletedAt
      && chapter.status !== 'archived' && Number.isSafeInteger(chapter.orderIndex)
      && chapter.orderIndex >= 0 && chapter.orderIndex <= 2147483647;
    let memory: RetrievedMemoryBundle = {
      matchedEntities: [], facts: [], threads: [], secrets: { povKnown: [], povUnawareGuard: [] }, sourceRefs: [],
    };
    if (hasChapterOrder) {
      const { directory } = await this.findWritingDirectory(project);
      const scanTexts: string[] = [];
      const collect = (value: unknown) => {
        if (typeof value === 'string') scanTexts.push(value);
        else if (Array.isArray(value)) value.forEach(collect);
        else if (value && typeof value === 'object') Object.values(value).forEach(collect);
      };
      // Scan material actually loaded for this request, never the fallback top-asset
      // names or entire directory (which would turn unrelated entities into hits).
      ['chapter', 'linkedChapter', 'targetPlan', 'chapterPlan', 'scene', 'scenePlan', 'scenes',
        'existingScenes', 'chapterScenes', 'existingPlans', 'currentVersion', 'previousHandoff',
        'previousSceneHandoffs', 'previousSceneSummaries', 'previousChapterSummaries',
        'currentChapterSummary', 'continuity', 'selectedDrafts', 'request'].forEach(key => collect(payload[key]));
      collect(dto.userInput);
      collect(dto.userGuidance);
      const actualScenes: AnyRecord[] = scene ? [scene]
        : (payload.scenes ?? payload.existingScenes ?? []).map((context: AnyRecord) => context.scene);
      if (payload.linkedChapter) {
        const linked = await this.sceneProfilesForRecaps(project, payload.linkedChapter.id);
        actualScenes.push(...linked.scenes);
        linked.scenes.forEach(actual => { collect(actual.title); collect(actual.goal); });
        for (const plan of linked.plans.values()) {
          const scanned = pickScenePlan(plan)!;
          ['title', 'goal', 'outline', 'conflict', 'choice', 'consequence'].forEach(field => collect(scanned[field]));
          collect(scanned.constraints?.beats);
        }
        this.latestPerScene(linked.handoffs).map(pickSceneHandoff).forEach(handoff =>
          ['readerKnows', 'actualChanges', 'openQuestions', 'promisesOpened', 'promisesClosed',
            'nextSceneMust', 'riskNotes'].forEach(field => collect(handoff[field])));
      }
      for (const actual of actualScenes) {
        for (const [entityType, id] of [['character', actual.povCharacterId], ['location', actual.primaryLocationId]]) {
          const entry = directory.find(item => item.entityType === entityType && item.id === id);
          if (entry) scanTexts.push(entry.name);
        }
      }
      const confirmedId = (entityType: EntityDirectoryEntry['entityType'], id: unknown) =>
        typeof id === 'string' && directory.some(entry => entry.entityType === entityType && entry.id === id) ? id : undefined;
      // Track C name directories deliberately include unconfirmed candidates. Verify
      // every actual memory hit through its owner, including hits below asset caps.
      // The Q2 selected batch is reused; continuity-only hits need one batch per type.
      const hits = matchMentionedEntities({ texts: scanTexts, directory });
      const selected = this.writingSelectedAssets.get(project)!;
      await Promise.all(Object.entries(this.writingAssetOwners()).map(async ([kind, owner]) => {
        const entityType = writingAssetTypes[kind as keyof typeof writingAssetTypes];
        if (entityType === 'character' || entityType === 'location') return;
        const ids = hits.filter(hit => hit.entityType === entityType
          && !selected.has(`${entityType}:${hit.id}`)).map(hit => hit.id);
        if (!ids.length) return;
        const rows = await owner.listSelectedForContext(project.id, ids);
        rows.forEach(row => selected.set(`${entityType}:${row.id}`, row));
      }));
      const entityDirectory = directory.filter(entry => {
        // These two directories already require confirmed, project scoped rows.
        if (entry.entityType === 'character' || entry.entityType === 'location') return true;
        const row = selected.get(`${entry.entityType}:${entry.id}`);
        return row?.canonStatus === 'confirmed' && row.projectId === project.id && !row.deletedAt;
      });
      memory = await this.memoryRetrieval.retrieveForWriting({
        projectId: project.id, currentChapterOrder: chapter.orderIndex,
        povCharacterId: confirmedId('character', scene?.povCharacterId),
        primaryLocationId: confirmedId('location', scene?.primaryLocationId),
        scanTexts, entityDirectory, excludedMemoryIds: dto.excludedMemoryIds,
      });
    }
    payload.memory = memory;
    memory.sourceRefs.forEach(ref => addSourceRef(refs, ref.type, ref.id, ref.label));
  }

  private findWritingDirectory(project: ContextProject) {
    let read = this.writingDirectories.get(project);
    if (!read) {
      read = Promise.all(Object.entries(this.writingAssetOwners()).map(async ([kind, owner]) =>
        [kind, await owner.listNameDirectoryForContext(project.id)] as const)).then((entries) => {
        const rows = Object.fromEntries(entries);
        return {
          characters: rows.characters, locations: rows.locations,
          directory: entries.flatMap(([kind, items]) => items.map((item) => ({
            entityType: writingAssetTypes[kind as keyof typeof writingAssetTypes],
            id: item.id, name: item.name, aliases: item.aliases ?? [],
          }))),
        };
      });
      this.writingDirectories.set(project, read);
    }
    return read;
  }

  private async attachFocusedWritingAssets(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>, payload: JsonRecord, refs: SourceRef[]) {
    const scenes: AnyRecord[] = payload.scene ? [payload.scene]
      : (payload.scenes ?? payload.existingScenes ?? []).map((context: AnyRecord) => context.scene);
    const plans: AnyRecord[] = [payload.scenePlan, payload.chapterPlan, payload.targetPlan,
      ...(payload.scenes ?? payload.existingScenes ?? []).map((context: AnyRecord) => context.currentPlan),
      ...(payload.existingPlans ?? [])].filter(Boolean);
    const handoffs = [payload.previousHandoff, ...(payload.previousSceneHandoffs ?? []),
      ...(payload.scenes ?? payload.existingScenes ?? []).map((context: AnyRecord) => context.confirmedHandoff)].filter(Boolean);
    if (payload.linkedChapter) {
      const linked = await this.sceneProfilesForRecaps(project, payload.linkedChapter.id);
      scenes.push(...linked.scenes);
      plans.push(...linked.plans.values());
      handoffs.push(...this.latestPerScene(linked.handoffs).map(pickSceneHandoff));
    }
    const texts: string[] = [];
    const collect = (value: unknown) => {
      if (typeof value === 'string') texts.push(value);
      else if (Array.isArray(value)) value.forEach(collect);
      else if (value && typeof value === 'object') Object.values(value).forEach(collect);
    };
    plans.forEach((plan) => {
      ['title', 'goal', 'outline', 'conflict', 'choice', 'consequence'].forEach((field) => collect(plan[field]));
      collect(plan.constraints?.beats);
    });
    handoffs.forEach((handoff) => ['readerKnows', 'actualChanges', 'openQuestions', 'promisesOpened',
      'promisesClosed', 'nextSceneMust', 'riskNotes'].forEach((field) => collect(handoff[field])));
    scenes.forEach((scene) => { collect(scene.title); collect(scene.goal); });
    collect(dto.userInput);
    collect(dto.userGuidance);
    const explicitRefs: Array<{ entityType: EntityDirectoryEntry['entityType']; id: string }> = scenes.flatMap((scene) => [
      ...(scene.povCharacterId ? [{ entityType: 'character' as const, id: scene.povCharacterId }] : []),
      ...(scene.primaryLocationId ? [{ entityType: 'location' as const, id: scene.primaryLocationId }] : []),
    ]);
    const assets = await this.findFocusedAssetsForWriting(project, texts, explicitRefs);
    payload.assets = this.pickAssets(assets as Awaited<ReturnType<ContextBuilderService['findTopAssets']>>);
    const assetRefs: SourceRef[] = [];
    this.addAssetRefs(assetRefs, assets as Awaited<ReturnType<ContextBuilderService['findTopAssets']>>);
    const firstDraft = refs.findIndex((ref) => ref.type === 'generated_draft');
    const newRefs = assetRefs.filter((ref) => !refs.some((existing) => existing.type === ref.type && existing.id === ref.id));
    refs.splice(firstDraft < 0 ? refs.length : firstDraft, 0, ...newRefs);
  }

  private async attachWritingContinuity(project: ContextProject, payload: JsonRecord, refs: SourceRef[],
    chapter: AnyRecord | null, volume: AnyRecord | null) {
    const currentVolumeOrder = volume && volume.projectId === project.id && !volume.deletedAt
      && volume.status !== 'archived' && Number.isSafeInteger(volume.orderIndex) && volume.orderIndex >= 0
      ? volume.orderIndex as number : undefined;
    const characters: AnyRecord[] = [...(payload.assets?.characters ?? []),
      ...(payload.related?.povCharacter ? [payload.related.povCharacter] : [])];
    const hasChapterOrder = chapter && chapter.projectId === project.id && !chapter.deletedAt
      && chapter.status !== 'archived' && Number.isSafeInteger(chapter.orderIndex) && chapter.orderIndex >= 0;
    const [earlierVolumeSummaries, states] = await Promise.all([
      this.planning.listEarlierVolumeSummariesForContext(project.id, currentVolumeOrder),
      hasChapterOrder ? this.characters.listLatestStatesAsOfChapterForContext(project.id,
        [...new Set(characters.map((character) => character.id))], chapter.orderIndex) : [],
    ]);
    payload.continuity = { ...payload.continuity, earlierVolumeSummaries };
    earlierVolumeSummaries.forEach((summary) => addSourceRef(refs, 'volume', summary.id, summary.title));
    const byCharacter = new Map(states.map((state) => [state.characterId, state]));
    for (const character of characters) {
      const state = byCharacter.get(character.id);
      if (state) character.stateAsOfChapter = state;
    }
  }

  private async attachPreviousTail(project: ContextProject, payload: JsonRecord, refs: SourceRef[], chapter: AnyRecord,
    scene?: AnyRecord, profile?: Awaited<ReturnType<ScenesService['listChapterSceneProfilesForContext']>>) {
    const continuity: JsonRecord = { ...payload.continuity };
    delete continuity.previousSceneTailText;
    delete continuity.previousSceneTailSource;
    delete continuity.previousSceneTailMissing;
    delete continuity.crossChapterHandoff;
    payload.continuity = continuity;
    if (scene && profile) {
      const position = profile.scenes.findIndex((item) => item.id === scene.id);
      if (position > 0) {
        const previous = profile.scenes[position - 1];
        const version = profile.versions.get(previous.id);
        const tail = this.scenes.tailTextForContext(version?.content);
        if (tail !== null && version) {
          continuity.previousSceneTailText = tail;
          continuity.previousSceneTailSource = { chapterId: chapter.id, sceneId: previous.id, sceneVersionId: version.id, crossChapter: false };
          addSourceRef(refs, 'scene_version', version.id, version.changeSummary ?? `上一场 ${previous.title ?? previous.id} 正文`);
        } else continuity.previousSceneTailMissing = true;
        return;
      }
      if (position < 0) {
        continuity.previousSceneTailMissing = true;
        return;
      }
    }
    continuity.crossChapterHandoff = [];
    const validBoundary = chapter.projectId === project.id && chapter.deletedAt === null && chapter.status !== 'archived'
      && typeof chapter.id === 'string' && chapter.id.trim() && Number.isSafeInteger(chapter.orderIndex) && chapter.orderIndex >= 0
      && chapter.createdAt instanceof Date && Number.isFinite(chapter.createdAt.getTime());
    const previous = validBoundary ? await this.chapters.findPreviousChapterForContext(project.id, chapter as any) : null;
    if (!previous) {
      continuity.previousSceneTailMissing = true;
      return;
    }
    const last = await this.scenes.findLastSceneTailForContext(project.id, previous.id);
    if (last?.tailText !== null && last?.tailText !== undefined && last.sceneVersionId) {
      continuity.previousSceneTailText = last.tailText;
      continuity.previousSceneTailSource = { chapterId: previous.id, sceneId: last.sceneId, sceneVersionId: last.sceneVersionId, crossChapter: true };
      addSourceRef(refs, 'scene_version', last.sceneVersionId, `上一章末场 ${last.sceneId} 正文`);
    } else {
      const version = await this.chapters.findCurrentVersionForContext(project.id, previous);
      const tail = this.scenes.tailTextForContext(version?.content);
      if (tail !== null && version) {
        continuity.previousSceneTailText = tail;
        continuity.previousSceneTailSource = { chapterId: previous.id, chapterVersionId: version.id, crossChapter: true };
        addSourceRef(refs, 'chapter_version', version.id, version.changeSummary ?? `上一章 ${previous.title ?? previous.id} 正文`);
      } else continuity.previousSceneTailMissing = true;
    }
    if (last?.handoff) {
      continuity.crossChapterHandoff = [pickSceneHandoff(last.handoff)];
      addSourceRef(refs, 'scene_handoff', last.handoff.id, `上一章末场 ${last.sceneId} 交接`, last.handoff.stale);
    }
  }

  private async findFocusedAssetsForWriting(project: ContextProject, scanTexts: string[], explicitRefs: Array<{ entityType: EntityDirectoryEntry['entityType']; id: string }>) {
    const { directory } = await this.findWritingDirectory(project);
    const hits = matchMentionedEntities({ texts: scanTexts, directory, explicitRefs });
    const relationshipIds: string[] = [];
    const entries = await Promise.all(Object.entries(this.writingAssetOwners()).map(async ([kind, owner]) => {
      const key = kind as keyof typeof writingAssetTypes;
      const cap = writingAssetCaps[key];
      const kindHits = hits.filter((hit) => hit.entityType === writingAssetTypes[key]);
      const [selected, top] = await Promise.all([
        owner.listSelectedForContext(project.id, kindHits.map((hit) => hit.id)),
        owner.listForContext(project.id, cap),
      ]);
      selected.forEach(row => this.writingSelectedAssets.get(project)!.set(`${writingAssetTypes[key]}:${row.id}`, row));
      top.forEach(row => this.writingSelectedAssets.get(project)!.set(`${writingAssetTypes[key]}:${row.id}`, row));
      // Track C selected batches include draft/archived rows. All owners enforce
      // project/deletedAt scope; confirmation is an additional writing-only gate.
      const confirmed = selected.filter((row) => row.canonStatus === 'confirmed');
      const byId = new Map(confirmed.map((row) => [row.id, row]));
      const prioritized = kindHits.flatMap((hit) => byId.has(hit.id) ? [byId.get(hit.id)!] : []);
      const seen = new Set<string>();
      const candidates = [...prioritized, ...top].filter((row) => {
        if (row.canonStatus !== 'confirmed' || seen.has(row.id)) return false;
        seen.add(row.id);
        return true;
      });
      if (key === 'worldRules') {
        // Explicit, matched hard, other matched, hard top, other top.
        const rank = (row: AnyRecord) => {
          const hit = kindHits.find((item) => item.id === row.id);
          return hit?.matchedBy === 'explicit' ? 0 : hit ? row.isHardRule ? 1 : 2 : row.isHardRule ? 3 : 4;
        };
        candidates.sort((a, b) => rank(a) - rank(b));
      }
      const rows = candidates.slice(0, cap);
      const included = new Set(rows.map((row) => row.id));
      relationshipIds.push(...kindHits.filter((hit) => included.has(hit.id)).map((hit) => hit.id));
      return [kind, rows] as const;
    }));
    const worldItemIds = new Set<string>();
    const worldItems = (await this.worldItems.listForContext(project.id, writingAssetCaps.worldItems)).filter((row) => {
      if (row.canonStatus !== 'confirmed' || worldItemIds.has(row.id)) return false;
      worldItemIds.add(row.id);
      return true;
    }).slice(0, writingAssetCaps.worldItems);
    this.writingEntityIds.set(project, [...new Set(relationshipIds)].sort());
    const rows = Object.fromEntries(entries);
    return { characters: rows.characters, locations: rows.locations, factions: rows.factions, species: rows.species,
      worldRules: rows.worldRules, worldItems, storyItems: rows.storyItems, abilities: rows.abilities };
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

  private findSelectedDrafts(project: ContextProject, dto: ReturnType<ContextBuilderService['normalizeDto']>, targetId: string) {
    return this.previewDrafts.get(project) ?? this.drafts.listForContext(project.id, dto.selectedDraftIds, dto.includeDrafts ? targetId : undefined);
  }

  private pickAssets(assets: Awaited<ReturnType<ContextBuilderService['findTopAssets']>>) {
    return Object.fromEntries(Object.entries(assets).map(([key, rows]) => [key, rows.map(pickNamedAsset)]));
  }

  private addAssetRefs(refs: SourceRef[], assets: Awaited<ReturnType<ContextBuilderService['findTopAssets']>>) {
    const types: Record<keyof typeof assets, string> = {
      characters: 'character', locations: 'location', factions: 'faction', species: 'species',
      worldRules: 'world_rule', worldItems: 'world_item', storyItems: 'story_item', abilities: 'ability',
    };
    for (const key of Object.keys(types) as Array<keyof typeof assets>) {
      assets[key].forEach((asset) => addSourceRef(refs, types[key], asset.id, key === 'worldRules' && 'title' in asset ? asset.title : 'name' in asset ? asset.name : undefined));
    }
  }

  private addTaxonomyRefs(refs: SourceRef[], { genres, tags }: Awaited<ReturnType<ProjectsService['getContextTaxonomy']>>) {
    genres.forEach((item) => addSourceRef(refs, 'genre', item.genreId ?? item.genre?.id, item.genre?.name));
    tags.forEach((item) => addSourceRef(refs, 'tag', item.tagId ?? item.tag?.id, item.tag?.name));
  }
}
