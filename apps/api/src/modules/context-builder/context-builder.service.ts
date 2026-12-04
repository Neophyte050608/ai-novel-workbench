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

type SourceRef = { type: string; id: string; label?: string };
type JsonRecord = Record<string, any>;
type AnyRecord = Record<string, any>;

type BuiltContext = {
  projectId: string;
  purpose: ContextPurpose;
  targetType: 'project' | 'chapter' | 'scene';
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

function pickProject(project: AnyRecord) {
  return compactRecord({
    id: project.id,
    title: project.title,
    subtitle: project.subtitle,
    logline: project.logline,
    premise: project.premise,
    coreIdea: project.coreIdea,
    mainPlot: project.mainPlot,
    storySeed: project.storySeed,
    eraBackground: project.eraBackground,
    summary: project.summary,
    worldview: project.worldview,
    writingStyle: project.writingStyle,
    tone: project.tone,
    pov: project.pov,
    targetLength: project.targetLength,
    estimatedChapters: project.estimatedChapters,
    wordsPerChapter: project.wordsPerChapter,
    language: project.language,
    protagonist: project.protagonist,
  });
}

function pickChapter(chapter: AnyRecord) {
  return compactRecord({
    id: chapter.id,
    volumeId: chapter.volumeId,
    title: chapter.title,
    plannedTitle: chapter.plannedTitle,
    goal: chapter.goal,
    orderIndex: chapter.orderIndex,
    summary: chapter.summary,
    status: chapter.status,
  });
}

function pickVolume(volume: AnyRecord | null) {
  if (!volume) return null;
  return compactRecord({ id: volume.id, title: volume.title, orderIndex: volume.orderIndex, summary: volume.summary, goal: volume.goal, status: volume.status });
}

function pickChapterPlan(plan: AnyRecord | null) {
  if (!plan) return null;
  return compactRecord({ id: plan.id, volumeId: plan.volumeId, chapterId: plan.chapterId, title: plan.title, goal: plan.goal, outline: plan.outline, pov: plan.pov, constraints: plan.constraints, canonStatus: plan.canonStatus });
}

function pickChapterSummary(summary: AnyRecord) {
  return compactRecord({ id: summary.id, chapterId: summary.chapterId, summary: summary.summary, keyEvents: summary.keyEvents, characterChanges: summary.characterChanges, newFacts: summary.newFacts, canonStatus: summary.canonStatus });
}

function pickScene(scene: AnyRecord) {
  return compactRecord({
    id: scene.id,
    chapterId: scene.chapterId,
    title: scene.title,
    goal: scene.goal,
    orderIndex: scene.orderIndex,
    status: scene.status,
    storyTimeLabel: scene.storyTimeLabel,
    povCharacterId: scene.povCharacterId,
    primaryLocationId: scene.primaryLocationId,
    currentPlanId: scene.currentPlanId,
    canonStatus: scene.canonStatus,
  });
}

function pickScenePlan(plan: AnyRecord | null) {
  if (!plan) return null;
  return compactRecord({
    id: plan.id,
    chapterId: plan.chapterId,
    sceneId: plan.sceneId,
    chapterPlanId: plan.chapterPlanId,
    title: plan.title,
    goal: plan.goal,
    outline: plan.outline,
    conflict: plan.conflict,
    choice: plan.choice,
    consequence: plan.consequence,
    readerPromise: plan.readerPromise,
    readerPayoff: plan.readerPayoff,
    nextHook: plan.nextHook,
    constraints: plan.constraints,
    canonStatus: plan.canonStatus,
  });
}

function pickSceneSummary(summary: AnyRecord) {
  return compactRecord({
    id: summary.id,
    chapterId: summary.chapterId,
    sceneId: summary.sceneId,
    summary: summary.summary,
    keyEvents: summary.keyEvents,
    characterChanges: summary.characterChanges,
    locationChanges: summary.locationChanges,
    factionChanges: summary.factionChanges,
    worldRuleChanges: summary.worldRuleChanges,
    newFacts: summary.newFacts,
    readerVisibleInfo: summary.readerVisibleInfo,
    canonStatus: summary.canonStatus,
  });
}

function pickSceneHandoff(handoff: AnyRecord) {
  return compactRecord({
    id: handoff.id,
    chapterId: handoff.chapterId,
    sceneId: handoff.sceneId,
    nextSceneId: handoff.nextSceneId,
    readerKnows: handoff.readerKnows,
    actualChanges: handoff.actualChanges,
    openQuestions: handoff.openQuestions,
    promisesOpened: handoff.promisesOpened,
    promisesClosed: handoff.promisesClosed,
    nextSceneMust: handoff.nextSceneMust,
    riskNotes: handoff.riskNotes,
    canonStatus: handoff.canonStatus,
  });
}

function pickNamedAsset(asset: AnyRecord) {
  return compactRecord({
    id: asset.id,
    name: asset.name,
    title: asset.title,
    type: asset.type ?? asset.locationType ?? asset.factionType ?? asset.speciesType ?? asset.itemType ?? asset.abilityType ?? asset.ruleType,
    role: asset.role ?? asset.narrativeRole,
    summary: asset.summary,
    description: asset.description,
    content: asset.content,
    importance: asset.importance,
    canonStatus: asset.canonStatus,
    personality: asset.personality,
    motivation: asset.motivation,
    background: asset.background,
    appearance: asset.appearance,
    voiceStyle: asset.voiceStyle,
    arc: asset.arc,
    lifeStatus: asset.lifeStatus,
    currentState: asset.currentState,
    relationshipMap: asset.relationshipMap,
    environment: asset.environment,
    atmosphere: asset.atmosphere,
    accessRule: asset.accessRule,
    dangerLevel: asset.dangerLevel,
    ideology: asset.ideology,
    goal: asset.goal,
    structure: asset.structure,
    resources: asset.resources,
    lifespan: asset.lifespan,
    reproduction: asset.reproduction,
    socialStructure: asset.socialStructure,
    origin: asset.origin,
    function: asset.function,
    effect: asset.effect,
    cost: asset.cost,
    limitation: asset.limitation,
    condition: asset.condition,
    exception: asset.exception,
    violationConsequence: asset.violationConsequence,
    isHardRule: asset.isHardRule,
    isRevealed: asset.isRevealed,
    owner: asset.owner,
    location: asset.location,
    progression: asset.progression,
    masteryNotes: asset.masteryNotes,
    countermeasure: asset.countermeasure,
    visibility: asset.visibility,
  });
}

function pickDraft(draft: AnyRecord) {
  return compactRecord({ id: draft.id, targetType: draft.targetType, targetId: draft.targetId, draftType: draft.draftType, textPreview: draft.textPreview, payload: draft.payload, status: draft.status });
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
  private readonly purposeBuilders: Partial<Record<ContextPurpose, (project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>) => Promise<BuiltContext>>> = {
    generate_project_profile: (project, dto) => this.buildGenerateProjectProfile(project, dto),
    generate_chapter: (project, dto) => this.buildGenerateChapter(project, dto),
    generate_scene_plan: (project, dto) => this.buildGenerateScene(project, dto),
    generate_scene: (project, dto) => this.buildGenerateScene(project, dto),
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
  ) {}

  async preview(projectId: string, dto: BuildContextDto): Promise<BuiltContext> {
    const normalized = this.normalizeDto(dto);
    const buildContext = this.purposeBuilders[normalized.purpose];
    if (!buildContext) throw new BadRequestException(`Context purpose ${normalized.purpose} is not implemented in P1`);
    const project = await this.ensureProject(projectId);
    return buildContext(project, normalized);
  }

  async createSnapshot(projectId: string, dto: BuildContextDto) {
    const built = await this.preview(projectId, dto);
    return this.saveSnapshot(built);
  }

  saveNewProjectSnapshot(payload: Prisma.InputJsonObject, client: Prisma.TransactionClient) {
    return client.contextSnapshot.create({
      data: {
        projectId: null,
        purpose: 'generate_project_profile',
        targetType: 'new_project',
        builderVersion,
        tokenEstimate: Math.ceil(JSON.stringify(payload).length / 4),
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

  private normalizeDto(dto: BuildContextDto): Required<Pick<BuildContextDto, 'purpose' | 'includeDrafts' | 'selectedDraftIds' | 'previousChapterCount'>> & Pick<BuildContextDto, 'chapterId' | 'sceneId' | 'userInput' | 'userGuidance'> {
    validateWrite(dto, writeSchemas.context);
    if (!dto || typeof dto !== 'object') throw new BadRequestException('request body is required');
    const purpose = dto.purpose;
    if (!knownPurposes.has(purpose)) throw new BadRequestException(`purpose must be one of: ${contextPurposes.join(', ')}`);
    const selectedDraftIds = Array.isArray(dto.selectedDraftIds) ? [...new Set(dto.selectedDraftIds.map((id) => trimId(id)).filter(Boolean) as string[])] : [];
    return {
      purpose,
      chapterId: trimId(dto.chapterId),
      sceneId: trimId(dto.sceneId),
      includeDrafts: dto.includeDrafts === true,
      selectedDraftIds,
      previousChapterCount: positiveCount(dto.previousChapterCount, 3, 3),
      userInput: typeof dto.userInput === 'string' && dto.userInput.trim().length > 0 ? dto.userInput.trim() : undefined,
      userGuidance: typeof dto.userGuidance === 'string' && dto.userGuidance.trim().length > 0 ? dto.userGuidance.trim() : undefined,
    };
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

  private async buildGenerateChapter(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    if (!dto.chapterId) throw new BadRequestException('chapterId is required for generate_chapter');
    const chapter = await this.ensureChapter(project.id, dto.chapterId);
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);
    addSourceRef(refs, 'chapter', chapter.id, chapter.title);

    const [volume, chapterPlan, previousChapterSummaries, currentChapterSummary, scenes, assets, selectedDrafts] = await Promise.all([
      chapter.volumeId ? this.planning.findActiveVolume(project.id, chapter.volumeId) : null,
      this.planning.findChapterPlanForContext(project.id, chapter.id),
      this.chapters.listPreviousConfirmedSummaries(project.id, chapter.orderIndex, dto.previousChapterCount),
      this.chapters.findConfirmedSummary(project.id, chapter.id),
      this.scenes.listChapterScenes(project.id, chapter.id),
      this.findTopAssets(project.id),
      this.findSelectedDrafts(project.id, dto, chapter.id),
    ]);

    if (volume) addSourceRef(refs, 'volume', volume.id, volume.title);
    if (chapterPlan) addSourceRef(refs, 'chapter_plan', chapterPlan.id, chapterPlan.title);
    previousChapterSummaries.forEach((summary) => addSourceRef(refs, 'chapter_summary', summary.id));
    if (currentChapterSummary) addSourceRef(refs, 'chapter_summary', currentChapterSummary.id);

    const sceneContexts = [];
    for (const scene of scenes.filter((item) => item.canonStatus !== 'archived')) {
      addSourceRef(refs, 'scene', scene.id, scene.title);
      const [scenePlan, summary, handoff] = await Promise.all([
        this.scenes.findPlanForContext(project.id, scene),
        this.scenes.findConfirmedSummary(project.id, chapter.id, scene.id),
        this.scenes.findConfirmedHandoff(project.id, chapter.id, scene.id),
      ]);
      if (scenePlan) addSourceRef(refs, 'scene_plan', scenePlan.id, scenePlan.title);
      if (summary) addSourceRef(refs, 'scene_summary', summary.id);
      if (handoff) addSourceRef(refs, 'scene_handoff', handoff.id);
      sceneContexts.push(compactRecord({ scene: pickScene(scene), currentPlan: pickScenePlan(scenePlan), confirmedSummary: summary ? pickSceneSummary(summary) : null, confirmedHandoff: handoff ? pickSceneHandoff(handoff) : null }));
    }

    this.addAssetRefs(refs, assets);
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));

    const payload = compactRecord({
      project: pickProject(project),
      volume: pickVolume(volume),
      chapter: pickChapter(chapter),
      chapterPlan: pickChapterPlan(chapterPlan),
      previousChapterSummaries: previousChapterSummaries.map(pickChapterSummary),
      currentChapterSummary: currentChapterSummary ? pickChapterSummary(currentChapterSummary) : null,
      scenes: sceneContexts,
      assets: this.pickAssets(assets),
      selectedDrafts: selectedDrafts.map(pickDraft),
    });

    return this.completeBuild(project.id, dto.purpose, 'chapter', chapter.id, chapter.id, undefined, payload, refs, dto);
  }

  private async buildGenerateScene(project: AnyRecord, dto: ReturnType<ContextBuilderService['normalizeDto']>): Promise<BuiltContext> {
    if (!dto.sceneId) throw new BadRequestException(`sceneId is required for ${dto.purpose}`);
    const scene = await this.scenes.getScene(project.id, dto.sceneId);
    if (scene.canonStatus === 'archived') throw new NotFoundException(`Scene ${scene.id} not found in project ${project.id}`);
    if (dto.chapterId && dto.chapterId !== scene.chapterId) throw new BadRequestException('scene does not belong to the supplied chapterId');
    const chapter = await this.ensureChapter(project.id, scene.chapterId);
    const refs: SourceRef[] = [];
    addSourceRef(refs, 'project', project.id, project.title);
    addSourceRef(refs, 'chapter', chapter.id, chapter.title);
    addSourceRef(refs, 'scene', scene.id, scene.title);

    const [chapterPlan, scenePlan, previousScenes, assets, povCharacter, primaryLocation, selectedDrafts] = await Promise.all([
      this.planning.findChapterPlanForContext(project.id, chapter.id),
      this.scenes.findPlanForContext(project.id, scene),
      this.scenes.listChapterScenes(project.id, chapter.id),
      this.findTopAssets(project.id),
      scene.povCharacterId ? this.characters.findConfirmedForContext(project.id, scene.povCharacterId) : null,
      scene.primaryLocationId ? this.locations.findConfirmedForContext(project.id, scene.primaryLocationId) : null,
      this.findSelectedDrafts(project.id, dto, scene.id),
    ]);

    if (chapterPlan) addSourceRef(refs, 'chapter_plan', chapterPlan.id, chapterPlan.title);
    if (scenePlan) addSourceRef(refs, 'scene_plan', scenePlan.id, scenePlan.title);
    if (povCharacter) addSourceRef(refs, 'character', povCharacter.id, povCharacter.name);
    if (primaryLocation) addSourceRef(refs, 'location', primaryLocation.id, primaryLocation.name);

    const priorScenes = previousScenes.filter((item: AnyRecord) => item.orderIndex < scene.orderIndex && item.canonStatus !== 'archived');
    const priorSceneOrder = new Map(priorScenes.map((item: AnyRecord, index: number) => [item.id, index]));
    const priorIds = priorScenes.map((item) => item.id);
    const [previousSceneSummariesRaw, previousSceneHandoffsRaw] = priorIds.length ? await Promise.all([
      this.scenes.listConfirmedSummaries(project.id, chapter.id, priorIds),
      this.scenes.listConfirmedHandoffs(project.id, chapter.id, priorIds),
    ]) : [[], []];
    const previousSceneSummaries = this.latestPerScene(previousSceneSummariesRaw).sort((a, b) => (priorSceneOrder.get(a.sceneId) ?? 0) - (priorSceneOrder.get(b.sceneId) ?? 0));
    const previousSceneHandoffs = this.latestPerScene(previousSceneHandoffsRaw).sort((a, b) => (priorSceneOrder.get(a.sceneId) ?? 0) - (priorSceneOrder.get(b.sceneId) ?? 0));
    const previousHandoff = previousSceneHandoffs[previousSceneHandoffs.length - 1] ?? null;

    previousSceneSummaries.forEach((summary) => addSourceRef(refs, 'scene_summary', summary.id));
    previousSceneHandoffs.forEach((handoff) => addSourceRef(refs, 'scene_handoff', handoff.id));
    this.addAssetRefs(refs, assets);
    selectedDrafts.forEach((draft) => addSourceRef(refs, 'generated_draft', draft.id, draft.textPreview));

    const payload = compactRecord({
      project: pickProject(project),
      chapter: pickChapter(chapter),
      chapterPlan: pickChapterPlan(chapterPlan),
      scene: pickScene(scene),
      scenePlan: pickScenePlan(scenePlan),
      previousSceneSummaries: previousSceneSummaries.map(pickSceneSummary),
      previousSceneHandoffs: previousSceneHandoffs.map(pickSceneHandoff),
      previousHandoff: previousHandoff ? pickSceneHandoff(previousHandoff) : null,
      related: compactRecord({ povCharacter: povCharacter ? pickNamedAsset(povCharacter) : null, primaryLocation: primaryLocation ? pickNamedAsset(primaryLocation) : null }),
      assets: this.pickAssets(assets),
      selectedDrafts: selectedDrafts.map(pickDraft),
    });

    return this.completeBuild(project.id, dto.purpose, 'scene', scene.id, chapter.id, scene.id, payload, refs, dto);
  }

  private completeBuild(projectId: string, purpose: ContextPurpose, targetType: 'project' | 'chapter' | 'scene', targetId: string, chapterId: string | undefined, sceneId: string | undefined, payload: JsonRecord, sourceRefs: SourceRef[], dto: ReturnType<ContextBuilderService['normalizeDto']>): BuiltContext {
    if (dto.userInput) payload.userInput = dto.userInput;
    if (dto.userGuidance) payload.userGuidance = dto.userGuidance;
    const tokenEstimate = Math.ceil(JSON.stringify(payload).length / 4);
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
