import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Scene, type ScenePlan, type SceneVersion, type SceneSummary, type SceneHandoff } from '@prisma/client';
import { isDerivedRecordStale, normalizeSceneBeats, validateSceneBeats } from '@ai-novel/shared-types';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateSceneDto } from './dto/create-scene.dto';
import { UpdateSceneDto } from './dto/update-scene.dto';
import { ReorderScenesDto } from './dto/reorder-scenes.dto';
import { CreateScenePlanDto } from './dto/create-scene-plan.dto';
import { UpdateScenePlanDto } from './dto/update-scene-plan.dto';
import { CreateSceneVersionDto } from './dto/create-scene-version.dto';
import { UpdateSceneVersionDto } from './dto/update-scene-version.dto';
import { CreateSceneSummaryDto } from './dto/create-scene-summary.dto';
import { UpdateSceneSummaryDto } from './dto/update-scene-summary.dto';
import { CreateSceneHandoffDto } from './dto/create-scene-handoff.dto';
import { UpdateSceneHandoffDto } from './dto/update-scene-handoff.dto';
import { normalizeNullableJsonFields, validateWrite, writeSchemas } from '../../common/validation/write-input';
import { lockChapter, lockProject, lockScene } from '../../infrastructure/prisma/row-lock';

const sceneOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }, { id: 'asc' as const }];
const childOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];
const latestOrderBy = [{ createdAt: 'desc' as const }];
const latestDerivedOrderBy = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
const sceneStatuses = new Set(['planned', 'writing', 'reviewing', 'done']);

type SceneData = Omit<UpdateSceneDto, never>;
type PlanData = Omit<UpdateScenePlanDto, never>;
type VersionData = Omit<UpdateSceneVersionDto, never>;
type SummaryData = Omit<UpdateSceneSummaryDto, never>;
type HandoffData = Omit<UpdateSceneHandoffDto, never>;

type SceneBoundary = { id: string; projectId: string; chapterId: string; orderIndex: number; currentPlanId: string | null; currentVersionId: string | null };

type ReadinessItem = { key: string; ready: boolean; message: string };

export type LastSceneTailForContext = {
  chapterId: string;
  sceneId: string;
  sceneVersionId: string | null;
  tailText: string | null;
  handoff: (SceneHandoff & { stale: boolean }) | null;
};

function assertNonEmptyBody(dto: object | undefined) {
  if (!dto || Object.keys(dto).length === 0) {
    throw new BadRequestException('request body cannot be empty');
  }
}

function assertWritableData(data: Record<string, unknown>) {
  if (Object.keys(data).length === 0) {
    throw new BadRequestException('request body must include at least one writable field');
  }
}

function pickAllowedFields<T extends Record<string, unknown>>(data: T, fields: string[], stringFields: string[] = []) {
  const output: Record<string, unknown> = {};
  const stringFieldSet = new Set(stringFields);
  for (const field of fields) {
    if (!Object.prototype.hasOwnProperty.call(data, field)) continue;
    const value = data[field];
    output[field] = stringFieldSet.has(field) && typeof value === 'string' ? value.trim() : value;
  }
  return output;
}

function assertNonNegativeInteger(value: number | null | undefined, field: string) {
  if (value !== undefined && value !== null && (!Number.isInteger(value) || value < 0)) {
    throw new BadRequestException(`${field} must be a non-negative integer`);
  }
}

function assertStringField(value: string | null | undefined, field: string, required = false) {
  if (value === undefined || value === null) {
    if (required) throw new BadRequestException(`${field} is required`);
    return;
  }
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new BadRequestException(`${field} cannot be empty`);
  }
}

@Injectable()
export class ScenesService {
  constructor(private readonly prisma: PrismaService) {}

  private transactionClient = false;
  private generatedDraftSource?: string;

  withClient(client: unknown) {
    const service = new ScenesService(client as PrismaService);
    service.transactionClient = true;
    return service;
  }

  getHistoricalScene(projectId: string, sceneId: string) {
    return this.prisma.scene.findFirst({ where: { id: sceneId, projectId } });
  }

  async findCurrentVersionIdsForDrafts(projectId: string, sceneIds: string[]) {
    const ids = [...new Set(sceneIds.map((id) => id.trim()).filter(Boolean))];
    if (!ids.length) return new Map<string, string | null>();
    const rows = await this.prisma.scene.findMany({
      where: { projectId, id: { in: ids }, deletedAt: null, canonStatus: { not: 'archived' } },
      select: { id: true, currentVersionId: true },
    });
    return new Map(rows.map((row) => [row.id, row.currentVersionId ?? null]));
  }

  getHistoricalResult(projectId: string, type: 'scene_plan' | 'scene_version', id: string) {
    return type === 'scene_plan'
      ? this.prisma.scenePlan.findFirst({ where: { id, projectId } })
      : this.prisma.sceneVersion.findFirst({ where: { id, projectId } });
  }

  auditResultPage(projectId: string, type: 'scene_plan' | 'scene_version', after?: string) {
    const query = { where: { projectId, ...(after ? { id: { gt: after } } : {}) }, orderBy: { id: 'asc' as const }, take: 100 };
    return type === 'scene_plan' ? this.prisma.scenePlan.findMany(query) : this.prisma.sceneVersion.findMany(query);
  }

  private inTransaction<T>(work: (service: ScenesService) => Promise<T>): Promise<T> {
    return this.transactionClient ? work(this) : this.prisma.$transaction((tx) => work(this.withClient(tx)));
  }

  async listScenes(projectId: string, chapterId: string) {
    await this.ensureChapterBoundary(projectId, chapterId);
    return this.listChapterScenes(projectId, chapterId);
  }

  listChapterScenes(projectId: string, chapterId: string) {
    return this.prisma.scene.findMany({ where: { projectId, chapterId, deletedAt: null }, orderBy: sceneOrderBy });
  }

  tailTextForContext(content: string | null | undefined): string | null {
    if (typeof content !== 'string' || !content.trim()) return null;
    const characters = Array.from(content);
    if (characters.length <= 500) return content;
    const start = characters.length - 500;
    // Keep an already complete line; otherwise move forward within this window.
    if (characters[start - 1] === '\n') return characters.slice(start).join('');
    const boundary = characters.indexOf('\n', start);
    return characters.slice(boundary >= start && boundary < characters.length - 1 ? boundary + 1 : start).join('');
  }

  async findLastSceneTailForContext(projectId: string, chapterId: string): Promise<LastSceneTailForContext | null> {
    if (typeof projectId !== 'string' || !projectId.trim() || typeof chapterId !== 'string' || !chapterId.trim()) {
      throw new BadRequestException('projectId and chapterId are required for scene continuity');
    }
    const scenes = await this.prisma.scene.findMany({
      where: { projectId, chapterId, deletedAt: null, canonStatus: { not: 'archived' },
        chapter: { is: { id: chapterId, projectId, deletedAt: null, status: { not: 'archived' } } } },
      orderBy: [{ orderIndex: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: 1, select: { id: true, currentVersionId: true },
    });
    const scene = scenes[0];
    if (!scene) return null;
    const [version, handoffs] = await Promise.all([
      scene.currentVersionId ? this.prisma.sceneVersion.findFirst({
        where: { projectId, chapterId, sceneId: scene.id, id: scene.currentVersionId, deletedAt: null },
        select: { id: true, content: true, createdAt: true },
      }) : null,
      this.prisma.sceneHandoff.findMany({
        where: { projectId, chapterId, sceneId: scene.id, canonStatus: 'confirmed', deletedAt: null },
        orderBy: latestDerivedOrderBy, take: 1,
      }),
    ]);
    const handoff = handoffs[0];
    return {
      chapterId, sceneId: scene.id, sceneVersionId: version?.id ?? null,
      tailText: this.tailTextForContext(version?.content),
      // Raw handoff fields are retained for the Context owner's projection.
      handoff: handoff ? { ...handoff, stale: isDerivedRecordStale(
        { versionId: handoff.sceneVersionId, updatedAt: handoff.updatedAt }, version) } : null,
    };
  }

  async listChapterSceneProfilesForContext(projectId: string, chapterId: string, includeVersion: boolean, omitVersionSceneId?: string) {
    const versionScope = omitVersionSceneId ? Prisma.sql`AND s.id <> ${omitVersionSceneId}` : Prisma.empty;
    const version = includeVersion ? Prisma.sql`
      (SELECT to_jsonb(v) FROM "SceneVersion" v WHERE v.id = s."currentVersionId" AND v."sceneId" = s.id
       AND v."projectId" = ${projectId} AND v."chapterId" = ${chapterId} AND v."deletedAt" IS NULL ${versionScope})
    ` : Prisma.sql`NULL::jsonb`;
    const rows = await this.prisma.$queryRaw<Array<{ scene: Scene; plan: ScenePlan | null; version: SceneVersion | null; summary: SceneSummary | null; handoff: SceneHandoff | null }>>(Prisma.sql`
      SELECT to_jsonb(s) AS scene,
        (SELECT to_jsonb(p) FROM "ScenePlan" p WHERE p."sceneId" = s.id
         AND p."projectId" = ${projectId} AND p."chapterId" = ${chapterId} AND p."deletedAt" IS NULL AND p."canonStatus" <> 'archived'
         ORDER BY CASE WHEN p.id = s."currentPlanId" THEN 0 WHEN p."canonStatus" = 'confirmed' THEN 1 ELSE 2 END, p."createdAt" DESC LIMIT 1) AS plan,
        ${version} AS version,
        (SELECT to_jsonb(m) FROM "SceneSummary" m WHERE m."sceneId" = s.id
         AND m."projectId" = ${projectId} AND m."chapterId" = ${chapterId} AND m."deletedAt" IS NULL AND m."canonStatus" = 'confirmed'
         ORDER BY m."createdAt" DESC LIMIT 1) AS summary,
        (SELECT to_jsonb(h) FROM "SceneHandoff" h WHERE h."sceneId" = s.id
         AND h."projectId" = ${projectId} AND h."chapterId" = ${chapterId} AND h."deletedAt" IS NULL AND h."canonStatus" = 'confirmed'
         ORDER BY h."createdAt" DESC LIMIT 1) AS handoff
      FROM "Scene" s WHERE s."projectId" = ${projectId} AND s."chapterId" = ${chapterId} AND s."deletedAt" IS NULL AND s."canonStatus" <> 'archived'
      ORDER BY s."orderIndex" ASC, s."createdAt" ASC, s.id ASC
    `);
    const plans = new Map<string, ScenePlan>(), versions = new Map<string, NonNullable<Awaited<ReturnType<ScenesService['findCurrentVersionForContext']>>>>();
    const summaries: SceneSummary[] = [], handoffs: SceneHandoff[] = [];
    for (const row of rows) {
      for (const record of [row.scene, row.plan, row.version, row.summary, row.handoff]) {
        if (record) {
          for (const key of ['createdAt', 'updatedAt', 'deletedAt'] as const) {
            const value = record[key];
            if (value) record[key] = new Date(typeof value === 'string' ? `${value}Z` : value);
          }
        }
      }
      if (row.plan) plans.set(row.scene.id, row.plan);
      if (row.version) {
        const { id, content, wordCount, source, changeSummary, createdAt, updatedAt } = row.version;
        versions.set(row.scene.id, { id, content, wordCount, source, changeSummary, createdAt, updatedAt });
      }
      if (row.summary) summaries.push(row.summary);
      if (row.handoff) handoffs.push(row.handoff);
    }
    summaries.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    handoffs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return { scenes: rows.map((row) => row.scene), plans, versions, summaries, handoffs };
  }

  listProjectScenesForProgress(projectId: string) {
    return this.prisma.scene.findMany({
      where: { projectId, deletedAt: null },
      select: { id: true, chapterId: true, orderIndex: true, title: true, currentVersionId: true },
      orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async clearNextSceneReferencesForChapter(projectId: string, chapterId: string, client: Prisma.TransactionClient = this.prisma) {
    const scenes = await client.scene.findMany({ where: { projectId, chapterId }, select: { id: true } });
    if (!scenes.length) return;
    await client.sceneHandoff.updateMany({
      where: { projectId, nextSceneId: { in: scenes.map((scene) => scene.id) }, deletedAt: null },
      data: { nextSceneId: null },
    });
  }

  listConfirmedSummarySceneIds(projectId: string) {
    return this.prisma.sceneSummary.findMany({
      where: { projectId, canonStatus: 'confirmed', deletedAt: null },
      select: { chapterId: true, sceneId: true, sceneVersionId: true, updatedAt: true },
      orderBy: latestDerivedOrderBy,
      distinct: ['chapterId', 'sceneId'],
    });
  }

  listConfirmedHandoffSceneIds(projectId: string) {
    return this.prisma.sceneHandoff.findMany({
      where: { projectId, canonStatus: 'confirmed', deletedAt: null },
      select: { chapterId: true, sceneId: true, sceneVersionId: true, updatedAt: true },
      orderBy: latestDerivedOrderBy,
      distinct: ['chapterId', 'sceneId'],
    });
  }

  async listActiveVersionPointers(projectId: string, versionIds: string[]) {
    if (!versionIds.length) return [];
    return this.prisma.sceneVersion.findMany({
      where: { projectId, id: { in: versionIds }, deletedAt: null }, select: { id: true, sceneId: true, chapterId: true, createdAt: true },
    });
  }

  async listActiveVersionContents(projectId: string, chapterId: string, versionIds: string[]) {
    if (!versionIds.length) return [];
    return this.prisma.sceneVersion.findMany({
      where: { projectId, chapterId, id: { in: versionIds }, deletedAt: null }, select: { id: true, sceneId: true, content: true },
    });
  }

  async listConfirmedSummariesForScenes(projectId: string, chapterId: string, sceneIds: string[]) {
    if (!sceneIds.length) return [];
    return this.listConfirmedSummaries(projectId, chapterId, sceneIds);
  }

  async findPlanForContext(projectId: string, scene: Pick<SceneBoundary, 'chapterId' | 'id' | 'currentPlanId'>) {
    const where = { projectId, chapterId: scene.chapterId, sceneId: scene.id, deletedAt: null } as const;
    if (scene.currentPlanId) {
      const current = await this.prisma.scenePlan.findFirst({ where: { ...where, id: scene.currentPlanId } });
      if (current && current.canonStatus !== 'archived') return current;
    }
    const confirmed = await this.prisma.scenePlan.findFirst({ where: { ...where, canonStatus: 'confirmed' }, orderBy: latestOrderBy });
    return confirmed ?? this.prisma.scenePlan.findFirst({ where: { ...where, canonStatus: 'draft' }, orderBy: latestOrderBy });
  }

  findCurrentVersionForContext(projectId: string, scene: Pick<SceneBoundary, 'chapterId' | 'id' | 'currentVersionId'>) {
    if (!scene.currentVersionId) return null;
    return this.prisma.sceneVersion.findFirst({
      where: { projectId, chapterId: scene.chapterId, sceneId: scene.id, id: scene.currentVersionId, deletedAt: null },
      select: { id: true, content: true, wordCount: true, source: true, changeSummary: true, createdAt: true, updatedAt: true },
    });
  }

  findNextSceneInChapter(projectId: string, scene: Pick<SceneBoundary, 'chapterId' | 'id'> & { orderIndex: number; createdAt?: Date }) {
    const orderFilter = scene.createdAt
      ? {
          OR: [
            { orderIndex: { gt: scene.orderIndex } },
            { orderIndex: scene.orderIndex, createdAt: { gt: scene.createdAt } },
            { orderIndex: scene.orderIndex, createdAt: scene.createdAt, id: { gt: scene.id } },
          ],
        }
      : { orderIndex: { gt: scene.orderIndex } };
    return this.prisma.scene.findFirst({
      where: {
        projectId,
        chapterId: scene.chapterId,
        ...orderFilter,
        canonStatus: { not: 'archived' },
        deletedAt: null,
      },
      orderBy: sceneOrderBy,
    });
  }

  findConfirmedSummary(projectId: string, chapterId: string, sceneId: string) {
    return this.prisma.sceneSummary.findFirst({
      where: { projectId, chapterId, sceneId, canonStatus: 'confirmed', deletedAt: null },
      orderBy: latestOrderBy,
    });
  }

  findConfirmedHandoff(projectId: string, chapterId: string, sceneId: string) {
    return this.prisma.sceneHandoff.findFirst({
      where: { projectId, chapterId, sceneId, canonStatus: 'confirmed', deletedAt: null },
      orderBy: latestOrderBy,
    });
  }

  listConfirmedSummaries(projectId: string, chapterId: string, sceneIds: string[]) {
    return this.prisma.sceneSummary.findMany({
      where: { projectId, chapterId, sceneId: { in: sceneIds }, canonStatus: 'confirmed', deletedAt: null },
      orderBy: latestOrderBy,
    });
  }

  listConfirmedHandoffs(projectId: string, chapterId: string, sceneIds: string[]) {
    return this.prisma.sceneHandoff.findMany({
      where: { projectId, chapterId, sceneId: { in: sceneIds }, canonStatus: 'confirmed', deletedAt: null },
      orderBy: latestOrderBy,
    });
  }

  async getScene(projectId: string, sceneId: string) {
    const scene = await this.prisma.scene.findFirst({ where: { id: sceneId, projectId, deletedAt: null } });
    if (!scene) throw new NotFoundException(`Scene ${sceneId} not found in project ${projectId}`);
    await this.ensureChapterBoundary(projectId, scene.chapterId);
    return scene;
  }

  async createScene(projectId: string, chapterId: string, dto: CreateSceneDto) {
    this.validateSceneBody(dto, false);
    return this.inTransaction(async (service) => {
      await lockProject(service.prisma, projectId);
      await lockChapter(service.prisma, projectId, chapterId, true);
      await service.ensureChapterBoundary(projectId, chapterId);
      await service.ensureCharacterBoundary(projectId, dto.povCharacterId);
      await service.ensureLocationBoundary(projectId, dto.primaryLocationId);
      const orderIndex = dto.orderIndex ?? (await service.getNextSceneOrderIndex(projectId, chapterId));

      return service.prisma.scene.create({
        data: {
          ...service.normalizeSceneData(dto),
          projectId,
          chapterId,
          orderIndex,
          status: dto.status?.trim() ?? 'planned',
          canonStatus: 'draft',
        },
      });
    });
  }

  async updateScene(projectId: string, sceneId: string, dto: UpdateSceneDto) {
    this.validateSceneBody(dto, true);
    await this.getScene(projectId, sceneId);
    await this.ensureCharacterBoundary(projectId, dto.povCharacterId ?? undefined);
    await this.ensureLocationBoundary(projectId, dto.primaryLocationId ?? undefined);

    const data = this.normalizeSceneData(dto);
    assertWritableData(data);
    return this.prisma.scene.update({ where: { id: sceneId }, data });
  }

  async deleteScene(projectId: string, sceneId: string) {
    return this.changeSceneLifecycle(projectId, sceneId, { deletedAt: new Date() });
  }

  async confirmScene(projectId: string, sceneId: string) {
    await this.getScene(projectId, sceneId);
    return this.prisma.scene.update({ where: { id: sceneId }, data: { canonStatus: 'confirmed' } });
  }

  async archiveScene(projectId: string, sceneId: string) {
    return this.changeSceneLifecycle(projectId, sceneId, { canonStatus: 'archived' });
  }

  private changeSceneLifecycle(projectId: string, sceneId: string, data: { deletedAt?: Date; canonStatus?: string }) {
    return this.inTransaction(async (service) => {
      const first = await service.getScene(projectId, sceneId);
      await lockProject(service.prisma, projectId);
      await lockChapter(service.prisma, projectId, first.chapterId);
      await lockScene(service.prisma, projectId, sceneId);
      await service.getScene(projectId, sceneId);
      if (data.deletedAt) {
        await service.prisma.sceneHandoff.updateMany({ where: { projectId, nextSceneId: sceneId, deletedAt: null }, data: { nextSceneId: null } });
      }
      return service.prisma.scene.update({ where: { id: sceneId }, data: data as any });
    });
  }

  async restoreScene(projectId: string, sceneId: string) {
    const scene = await this.prisma.scene.findFirst({ where: { id: sceneId, projectId } });
    if (!scene) throw new NotFoundException(`Scene ${sceneId} not found in project ${projectId}`);
    await this.ensureChapterBoundary(projectId, scene.chapterId);
    if (!scene.deletedAt && scene.canonStatus !== 'archived') return scene;
    return this.prisma.scene.update({ where: { id: sceneId }, data: { deletedAt: null, canonStatus: 'draft' } });
  }

  async reorderScenes(projectId: string, chapterId: string, dto: ReorderScenesDto) {
    if (!dto || !Array.isArray(dto.sceneIds) || dto.sceneIds.length === 0) {
      throw new BadRequestException('sceneIds is required');
    }
    const sceneIds = dto.sceneIds.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean);
    if (sceneIds.length !== dto.sceneIds.length) throw new BadRequestException('sceneIds cannot contain empty values');
    if (new Set(sceneIds).size !== sceneIds.length) throw new BadRequestException('sceneIds cannot contain duplicates');

    return this.inTransaction(async (service) => {
      await lockProject(service.prisma, projectId);
      await lockChapter(service.prisma, projectId, chapterId, true);
      await service.ensureChapterBoundary(projectId, chapterId);
      const scenes = await service.prisma.scene.findMany({ where: { projectId, chapterId, deletedAt: null }, select: { id: true } });
      if (scenes.length !== sceneIds.length) throw new BadRequestException('sceneIds must include every non-deleted scene in the chapter');
      const chapterSceneIds = new Set(scenes.map((scene: { id: string }) => scene.id));
      if (sceneIds.some((id) => !chapterSceneIds.has(id))) throw new BadRequestException('all sceneIds must belong to the project chapter and not be deleted');

      await Promise.all(sceneIds.map((id, index) => service.prisma.scene.update({ where: { id }, data: { orderIndex: index } })));
      return service.listChapterScenes(projectId, chapterId);
    });
  }

  async getProfile(projectId: string, sceneId: string) {
    const scene = await this.getScene(projectId, sceneId);
    const previousWhere = scene.createdAt
      ? {
          OR: [
            { orderIndex: { lt: scene.orderIndex } },
            { orderIndex: scene.orderIndex, createdAt: { lt: scene.createdAt } },
            { orderIndex: scene.orderIndex, createdAt: scene.createdAt, id: { lt: scene.id } },
          ],
        }
      : { orderIndex: { lt: scene.orderIndex } };
    const [currentPlan, currentVersion, latestSummary, latestHandoff, povCharacter, primaryLocation, previousScene] = await Promise.all([
      scene.currentPlanId
        ? this.prisma.scenePlan.findFirst({ where: { id: scene.currentPlanId, projectId, chapterId: scene.chapterId, sceneId: scene.id, deletedAt: null } })
        : null,
      scene.currentVersionId
        ? this.prisma.sceneVersion.findFirst({ where: { id: scene.currentVersionId, projectId, chapterId: scene.chapterId, sceneId: scene.id, deletedAt: null } })
        : null,
      this.prisma.sceneSummary.findFirst({ where: { projectId, chapterId: scene.chapterId, sceneId: scene.id, canonStatus: 'confirmed', deletedAt: null }, orderBy: latestDerivedOrderBy }),
      this.prisma.sceneHandoff.findFirst({ where: { projectId, chapterId: scene.chapterId, sceneId: scene.id, canonStatus: 'confirmed', deletedAt: null }, orderBy: latestDerivedOrderBy }),
      scene.povCharacterId ? this.prisma.character.findFirst({ where: { id: scene.povCharacterId, projectId, deletedAt: null } }) : null,
      scene.primaryLocationId ? this.prisma.location.findFirst({ where: { id: scene.primaryLocationId, projectId, deletedAt: null } }) : null,
      this.prisma.scene.findFirst({
        where: { projectId, chapterId: scene.chapterId, ...previousWhere, canonStatus: { not: 'archived' }, deletedAt: null },
        orderBy: [{ orderIndex: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true },
      }),
    ]);

    const previousHandoff = previousScene
      ? await this.prisma.sceneHandoff.findFirst({ where: { projectId, sceneId: previousScene.id, canonStatus: 'confirmed', deletedAt: null }, orderBy: latestOrderBy })
      : null;

    const summaryStale = isDerivedRecordStale(
      latestSummary ? { versionId: latestSummary.sceneVersionId, updatedAt: latestSummary.updatedAt } : null, currentVersion,
    );
    const handoffStale = isDerivedRecordStale(
      latestHandoff ? { versionId: latestHandoff.sceneVersionId, updatedAt: latestHandoff.updatedAt } : null, currentVersion,
    );
    return {
      scene,
      currentPlan,
      currentVersion,
      latestSummary,
      latestHandoff,
      summaryStale,
      handoffStale,
      povCharacter,
      primaryLocation,
      readiness: this.buildReadiness(scene, currentPlan, latestSummary, latestHandoff, povCharacter, primaryLocation, previousScene, previousHandoff, summaryStale, handoffStale),
    };
  }

  async listPlans(projectId: string, sceneId: string) {
    await this.getScene(projectId, sceneId);
    return this.prisma.scenePlan.findMany({ where: { projectId, sceneId, deletedAt: null }, orderBy: childOrderBy });
  }

  async getPlan(projectId: string, planId: string) {
    const plan = await this.prisma.scenePlan.findFirst({ where: { id: planId, projectId, deletedAt: null } });
    if (!plan) throw new NotFoundException(`ScenePlan ${planId} not found in project ${projectId}`);
    await this.ensureSceneTriplet(projectId, plan.chapterId, plan.sceneId);
    return plan;
  }

  async createPlan(projectId: string, sceneId: string, dto: CreateScenePlanDto) {
    this.validatePlanBody(dto, false);
    this.assertGeneratedSource(dto);
    const scene = await this.getScene(projectId, sceneId);
    await this.ensureChapterPlanBoundary(projectId, scene.chapterId, dto.chapterPlanId);
    return this.prisma.scenePlan.create({
      data: { ...this.normalizePlanData(dto), projectId, chapterId: scene.chapterId, sceneId, canonStatus: 'draft' },
    });
  }

  async updatePlan(projectId: string, planId: string, dto: UpdateScenePlanDto) {
    this.validatePlanBody(dto, true);
    const plan = await this.getPlan(projectId, planId);
    if (dto.sourceType?.trim() === 'generated_draft' && plan.sourceType !== 'generated_draft') {
      throw new BadRequestException('generated provenance cannot be introduced by plan update');
    }
    if (plan.sourceType === 'generated_draft' && (
      dto.sourceId !== undefined && dto.sourceId !== plan.sourceId ||
      dto.sourceType !== undefined && dto.sourceType !== plan.sourceType
    )) throw new BadRequestException('generated plan provenance is immutable');
    await this.ensureChapterPlanBoundary(projectId, plan.chapterId, dto.chapterPlanId ?? undefined);
    const data = this.normalizePlanData(dto);
    if (this.hasPlanBeats(dto.constraints)) {
      const current = plan.constraints;
      data.constraints = {
        ...(current && typeof current === 'object' && !Array.isArray(current) ? current : {}),
        ...(data.constraints as Record<string, unknown>),
      };
    }
    assertWritableData(data);
    return this.prisma.scenePlan.update({ where: { id: planId }, data });
  }

  async deletePlan(projectId: string, planId: string) {
    return this.inTransaction(async (service) => {
      const existing = await service.getPlan(projectId, planId);
      const tx = service.prisma;
      await lockScene(tx, projectId, existing.sceneId);
      const plan = await tx.scenePlan.update({ where: { id: planId }, data: { deletedAt: new Date() } });
      await tx.scene.updateMany({ where: { projectId, currentPlanId: planId }, data: { currentPlanId: null } });
      return plan;
    });
  }

  async activatePlan(projectId: string, sceneId: string, planId: string) {
    return this.inTransaction(async (service) => {
      await lockScene(service.prisma, projectId, sceneId);
      const scene = await service.getScene(projectId, sceneId);
      const normalizedPlanId = planId.trim();
      await service.ensurePlanBoundary(projectId, scene.chapterId, sceneId, normalizedPlanId, true);
      return service.prisma.scene.update({ where: { id: sceneId }, data: { currentPlanId: normalizedPlanId } });
    });
  }

  async listVersions(projectId: string, sceneId: string) {
    await this.getScene(projectId, sceneId);
    return this.prisma.sceneVersion.findMany({ where: { projectId, sceneId, deletedAt: null }, orderBy: latestOrderBy });
  }

  async getVersion(projectId: string, versionId: string, locking = false) {
    if (locking) {
      if (!this.transactionClient) throw new BadRequestException('source locking requires withClient transaction');
      await this.prisma.$queryRaw(Prisma.sql`SELECT id FROM "SceneVersion" WHERE id = ${versionId} AND "projectId" = ${projectId} FOR SHARE`);
    }
    const version = await this.prisma.sceneVersion.findFirst({ where: { id: versionId, projectId, deletedAt: null } });
    if (!version) throw new NotFoundException(`SceneVersion ${versionId} not found in project ${projectId}`);
    await this.ensureSceneTriplet(projectId, version.chapterId, version.sceneId);
    return version;
  }

  async createVersion(projectId: string, sceneId: string, dto: CreateSceneVersionDto) {
    this.validateVersionBody(dto, false);
    this.assertGeneratedSource(dto);
    const content = this.transactionClient && this.generatedDraftSource && dto.sourceType === 'generated_draft'
      ? dto.content : dto.content.trim();
    const scene = await this.getScene(projectId, sceneId);
    await this.ensureVersionBoundary(projectId, scene.chapterId, sceneId, dto.basedOnVersionId, false, 'basedOnVersionId');
    return this.prisma.sceneVersion.create({
      data: {
        ...this.normalizeVersionData(dto),
        projectId,
        chapterId: scene.chapterId,
        sceneId,
        source: dto.source?.trim() ?? 'user',
        content,
        wordCount: dto.wordCount ?? this.countWords(content),
      },
    });
  }

  private assertGeneratedSource(dto: { sourceType?: string; sourceId?: string }) {
    if (dto.sourceType?.trim() === 'generated_draft' && (!this.transactionClient || dto.sourceId?.trim() !== this.generatedDraftSource)) {
      throw new BadRequestException('generated provenance requires transactional draft application');
    }
  }

  createGeneratedPlan(projectId: string, sceneId: string, dto: CreateScenePlanDto, draftId: string) {
    if (!this.transactionClient) throw new BadRequestException('draft application requires transaction');
    const service = this.withClient(this.prisma);
    service.generatedDraftSource = draftId;
    return service.createPlan(projectId, sceneId, { ...dto, sourceType: 'generated_draft', sourceId: draftId });
  }

  async getNextSceneOrderIndex(projectId: string, chapterId: string) {
    const last = await this.prisma.scene.findFirst({
      where: { projectId, chapterId, deletedAt: null },
      orderBy: [{ orderIndex: 'desc' }, { createdAt: 'desc' }],
      select: { orderIndex: true },
    });
    return (last?.orderIndex ?? -1) + 1;
  }

  async createGeneratedScene(projectId: string, chapterId: string, dto: CreateSceneDto, draftId: string) {
    if (!this.transactionClient) throw new BadRequestException('draft application requires transaction');
    const { povCharacterId: rawPov, primaryLocationId: rawLoc, ...rest } = dto;
    const povCharacterId = await this.resolveOptionalCharacterId(projectId, rawPov);
    const primaryLocationId = await this.resolveOptionalLocationId(projectId, rawLoc);
    return this.createScene(projectId, chapterId, {
      ...rest,
      ...(povCharacterId ? { povCharacterId } : {}),
      ...(primaryLocationId ? { primaryLocationId } : {}),
      sourceType: 'generated_draft',
      sourceId: draftId,
    });
  }

  async createGeneratedScenesWithPlans(
    projectId: string, chapterId: string, draftId: string,
    inputs: { scene: CreateSceneDto; plan?: Omit<CreateScenePlanDto, 'chapterPlanId'> }[],
  ) {
    if (!this.transactionClient) throw new BadRequestException('draft application requires transaction');
    await this.ensureChapterBoundary(projectId, chapterId);
    const existing = await this.listChapterScenes(projectId, chapterId);
    let orderIndex = existing.reduce((next, scene) => Math.max(next, scene.orderIndex + 1), 0);
    const ids = (field: 'povCharacterId' | 'primaryLocationId') => [...new Set(inputs
      .map((input) => input.scene[field]?.trim()).filter((id): id is string => Boolean(id)))];
    const characterIds = ids('povCharacterId'), locationIds = ids('primaryLocationId');
    const [characters, locations] = await Promise.all([
      characterIds.length ? this.prisma.character.findMany({ where: { projectId, id: { in: characterIds }, deletedAt: null }, select: { id: true } }) : [],
      locationIds.length ? this.prisma.location.findMany({ where: { projectId, id: { in: locationIds }, deletedAt: null }, select: { id: true } }) : [],
    ]);
    const knownCharacters = new Set(characters.map((character) => character.id));
    const knownLocations = new Set(locations.map((location) => location.id));
    const scenes = [], plans = [];
    for (const input of inputs) {
      const { povCharacterId, primaryLocationId, ...rest } = input.scene;
      const sceneInput = {
        ...rest, orderIndex: input.scene.orderIndex ?? orderIndex++,
        ...(knownCharacters.has(povCharacterId?.trim() ?? '') ? { povCharacterId: povCharacterId!.trim() } : {}),
        ...(knownLocations.has(primaryLocationId?.trim() ?? '') ? { primaryLocationId: primaryLocationId!.trim() } : {}),
        sourceType: 'generated_draft', sourceId: draftId,
      };
      this.validateSceneBody(sceneInput, false);
      const scene = await this.prisma.scene.create({
        data: { ...this.normalizeSceneData(sceneInput), projectId, chapterId, status: sceneInput.status?.trim() ?? 'planned', canonStatus: 'draft' },
      });
      scenes.push(scene);
      if (input.plan) {
        const planInput = { ...input.plan, sourceType: 'generated_draft', sourceId: draftId };
        this.validatePlanBody(planInput, false);
        const plan = await this.prisma.scenePlan.create({
          data: { ...this.normalizePlanData(planInput), projectId, chapterId, sceneId: scene.id, canonStatus: 'draft' },
        });
        await lockScene(this.prisma, projectId, scene.id);
        await this.prisma.scene.update({ where: { id: scene.id }, data: { currentPlanId: plan.id } });
        plans.push(plan);
      }
    }
    return { scenes, plans };
  }

  private async resolveOptionalCharacterId(projectId: string, characterId?: string | null) {
    if (typeof characterId !== 'string' || !characterId.trim()) return undefined;
    const found = await this.prisma.character.findFirst({ where: { id: characterId.trim(), projectId, deletedAt: null }, select: { id: true } });
    return found?.id;
  }

  private async resolveOptionalLocationId(projectId: string, locationId?: string | null) {
    if (typeof locationId !== 'string' || !locationId.trim()) return undefined;
    const found = await this.prisma.location.findFirst({ where: { id: locationId.trim(), projectId, deletedAt: null }, select: { id: true } });
    return found?.id;
  }

  createGeneratedVersion(projectId: string, sceneId: string, dto: CreateSceneVersionDto, draftId: string) {
    if (!this.transactionClient) throw new BadRequestException('draft application requires transaction');
    const service = this.withClient(this.prisma);
    service.generatedDraftSource = draftId;
    return service.createVersion(projectId, sceneId, { ...dto, sourceType: 'generated_draft', sourceId: draftId });
  }

  async updateVersion(projectId: string, versionId: string, dto: UpdateSceneVersionDto) {
    this.validateVersionBody(dto, true);
    const data = this.normalizeVersionData(dto);
    if (dto.content !== undefined && dto.wordCount === undefined) data.wordCount = this.countWords(dto.content);
    assertWritableData(data);
    return this.inTransaction(async (service) => {
      const initial = await service.getVersion(projectId, versionId);
      await lockProject(service.prisma, projectId);
      await lockChapter(service.prisma, projectId, initial.chapterId);
      await lockScene(service.prisma, projectId, initial.sceneId);
      const version = await service.getVersion(projectId, versionId);
      await service.ensureVersionBoundary(projectId, version.chapterId, version.sceneId, dto.basedOnVersionId ?? undefined, false, 'basedOnVersionId');
      const revision = await service.prisma.sceneVersion.create({
        data: {
          projectId, chapterId: version.chapterId, sceneId: version.sceneId,
          content: typeof data.content === 'string' ? data.content : version.content,
          source: typeof data.source === 'string' ? data.source : version.source,
          sourceType: 'scene_version', sourceId: version.id,
          wordCount: typeof data.wordCount === 'number' ? data.wordCount : service.countWords(typeof data.content === 'string' ? data.content : version.content),
          changeSummary: typeof data.changeSummary === 'string' ? data.changeSummary : `revision of ${version.id}`,
          basedOnVersionId: version.id,
        },
      });
      await service.prisma.scene.updateMany({ where: { id: version.sceneId, currentVersionId: version.id, deletedAt: null }, data: { currentVersionId: revision.id } });
      return revision;
    });
  }

  async deleteVersion(projectId: string, versionId: string) {
    return this.inTransaction(async (service) => {
      const existing = await service.getVersion(projectId, versionId);
      const tx = service.prisma;
      await lockScene(tx, projectId, existing.sceneId);
      const version = await tx.sceneVersion.update({ where: { id: versionId }, data: { deletedAt: new Date() } });
      await tx.scene.updateMany({ where: { projectId, currentVersionId: versionId }, data: { currentVersionId: null } });
      return version;
    });
  }

  async activateVersion(projectId: string, sceneId: string, versionId: string) {
    return this.inTransaction(async (service) => {
      await lockScene(service.prisma, projectId, sceneId);
      const scene = await service.getScene(projectId, sceneId);
      const normalizedVersionId = versionId.trim();
      await service.ensureVersionBoundary(projectId, scene.chapterId, sceneId, normalizedVersionId, true, 'versionId');
      return service.prisma.scene.update({ where: { id: sceneId }, data: { currentVersionId: normalizedVersionId } });
    });
  }

  async listSummaries(projectId: string, sceneId: string) {
    await this.getScene(projectId, sceneId);
    return this.prisma.sceneSummary.findMany({ where: { projectId, sceneId, deletedAt: null }, orderBy: latestOrderBy });
  }

  async getSummary(projectId: string, summaryId: string, locking = false) {
    if (locking) {
      if (!this.transactionClient) throw new BadRequestException('source locking requires withClient transaction');
      await this.prisma.$queryRaw(Prisma.sql`SELECT id FROM "SceneSummary" WHERE id = ${summaryId} AND "projectId" = ${projectId} FOR SHARE`);
    }
    const summary = await this.prisma.sceneSummary.findFirst({ where: { id: summaryId, projectId, deletedAt: null } });
    if (!summary) throw new NotFoundException(`SceneSummary ${summaryId} not found in project ${projectId}`);
    await this.ensureSceneTriplet(projectId, summary.chapterId, summary.sceneId);
    return summary;
  }

  async createSummary(projectId: string, sceneId: string, dto: CreateSceneSummaryDto) {
    this.validateSummaryBody(dto, false);
    this.assertGeneratedSource(dto);
    const scene = await this.getScene(projectId, sceneId);
    await this.ensureVersionBoundary(projectId, scene.chapterId, sceneId, dto.sceneVersionId, false, 'sceneVersionId');
    return this.prisma.sceneSummary.create({
      data: { ...this.normalizeSummaryData(dto), projectId, chapterId: scene.chapterId, sceneId, summary: dto.summary.trim(), canonStatus: 'draft' },
    });
  }

  async createGeneratedSummary(projectId: string, sceneId: string, dto: CreateSceneSummaryDto, draftId: string) {
    if (!this.transactionClient) throw new BadRequestException('draft application requires transaction');
    const scene = await this.getScene(projectId, sceneId);
    const sceneVersionId = await this.resolveOptionalSceneVersionId(projectId, scene.chapterId, sceneId, dto.sceneVersionId);
    const service = this.withClient(this.prisma);
    service.generatedDraftSource = draftId;
    return service.createSummary(projectId, sceneId, {
      ...dto,
      sceneVersionId,
      createdBy: dto.createdBy ?? 'ai',
      sourceType: 'generated_draft',
      sourceId: draftId,
    });
  }

  async updateSummary(projectId: string, summaryId: string, dto: UpdateSceneSummaryDto) {
    this.validateSummaryBody(dto, true);
    const summary = await this.getSummary(projectId, summaryId);
    await this.ensureVersionBoundary(projectId, summary.chapterId, summary.sceneId, dto.sceneVersionId ?? undefined, false, 'sceneVersionId');
    const data = this.normalizeSummaryData(dto);
    assertWritableData(data);
    return this.prisma.sceneSummary.update({ where: { id: summaryId }, data: { ...data, canonStatus: 'draft' } });
  }

  async deleteSummary(projectId: string, summaryId: string) {
    await this.getSummary(projectId, summaryId);
    return this.prisma.sceneSummary.update({ where: { id: summaryId }, data: { deletedAt: new Date() } });
  }

  async confirmSummary(projectId: string, summaryId: string) {
    await this.getSummary(projectId, summaryId);
    return this.prisma.sceneSummary.update({ where: { id: summaryId }, data: { canonStatus: 'confirmed' } });
  }

  async archiveSummary(projectId: string, summaryId: string) {
    await this.getSummary(projectId, summaryId);
    return this.prisma.sceneSummary.update({ where: { id: summaryId }, data: { canonStatus: 'archived' } });
  }

  async restoreSummary(projectId: string, summaryId: string) {
    const summary = await this.prisma.sceneSummary.findFirst({ where: { id: summaryId, projectId } });
    if (!summary) throw new NotFoundException(`SceneSummary ${summaryId} not found in project ${projectId}`);
    await this.ensureSceneTriplet(projectId, summary.chapterId, summary.sceneId);
    if (!summary.deletedAt && summary.canonStatus !== 'archived') return summary;
    return this.prisma.sceneSummary.update({ where: { id: summaryId }, data: { deletedAt: null, canonStatus: 'draft' } });
  }

  async listHandoffs(projectId: string, sceneId: string) {
    await this.getScene(projectId, sceneId);
    return this.prisma.sceneHandoff.findMany({ where: { projectId, sceneId, deletedAt: null }, orderBy: latestOrderBy });
  }

  async getHandoff(projectId: string, handoffId: string) {
    const handoff = await this.prisma.sceneHandoff.findFirst({ where: { id: handoffId, projectId, deletedAt: null } });
    if (!handoff) throw new NotFoundException(`SceneHandoff ${handoffId} not found in project ${projectId}`);
    await this.ensureSceneTriplet(projectId, handoff.chapterId, handoff.sceneId);
    return handoff;
  }

  async createHandoff(projectId: string, sceneId: string, dto: CreateSceneHandoffDto) {
    this.validateHandoffBody(dto, false);
    this.assertGeneratedSource(dto);
    const scene = await this.getScene(projectId, sceneId);
    await this.ensureVersionBoundary(projectId, scene.chapterId, sceneId, dto.sceneVersionId, false, 'sceneVersionId');
    await this.ensureNextSceneBoundary(projectId, dto.nextSceneId, sceneId);
    return this.prisma.sceneHandoff.create({
      data: { ...this.normalizeHandoffData(dto), projectId, chapterId: scene.chapterId, sceneId, canonStatus: 'draft' },
    });
  }

  async createGeneratedHandoff(projectId: string, sceneId: string, dto: CreateSceneHandoffDto, draftId: string) {
    if (!this.transactionClient) throw new BadRequestException('draft application requires transaction');
    const scene = await this.getScene(projectId, sceneId);
    const sceneVersionId = await this.resolveOptionalSceneVersionId(projectId, scene.chapterId, sceneId, dto.sceneVersionId);
    let nextSceneId = await this.resolveOptionalSceneId(projectId, dto.nextSceneId, sceneId);
    if (!nextSceneId) {
      const nextScene = await this.findNextSceneInChapter(projectId, scene);
      nextSceneId = nextScene?.id;
    }
    const service = this.withClient(this.prisma);
    service.generatedDraftSource = draftId;
    return service.createHandoff(projectId, sceneId, {
      ...dto,
      sceneVersionId,
      nextSceneId,
      createdBy: dto.createdBy ?? 'ai',
      sourceType: 'generated_draft',
      sourceId: draftId,
    });
  }

  private async resolveOptionalSceneVersionId(projectId: string, chapterId: string, sceneId: string, versionId?: string | null) {
    if (typeof versionId !== 'string' || !versionId.trim()) return undefined;
    const found = await this.prisma.sceneVersion.findFirst({
      where: { id: versionId.trim(), projectId, chapterId, sceneId, deletedAt: null },
      select: { id: true },
    });
    return found?.id;
  }

  private async resolveOptionalSceneId(projectId: string, sceneId?: string | null, currentSceneId?: string) {
    if (typeof sceneId !== 'string' || !sceneId.trim()) return undefined;
    const trimmed = sceneId.trim();
    if (currentSceneId && trimmed === currentSceneId) return undefined;
    const found = await this.prisma.scene.findFirst({
      where: { id: trimmed, projectId, deletedAt: null, canonStatus: { not: 'archived' } },
      select: { id: true, chapterId: true },
    });
    if (!found) return undefined;
    const chapter = await this.prisma.chapter.findFirst({
      where: { id: found.chapterId, projectId, deletedAt: null },
      select: { id: true },
    });
    return chapter ? found.id : undefined;
  }

  async updateHandoff(projectId: string, handoffId: string, dto: UpdateSceneHandoffDto) {
    this.validateHandoffBody(dto, true);
    const handoff = await this.getHandoff(projectId, handoffId);
    await this.ensureVersionBoundary(projectId, handoff.chapterId, handoff.sceneId, dto.sceneVersionId ?? undefined, false, 'sceneVersionId');
    await this.ensureNextSceneBoundary(projectId, dto.nextSceneId ?? undefined, handoff.sceneId);
    const data = this.normalizeHandoffData(dto);
    assertWritableData(data);
    return this.prisma.sceneHandoff.update({ where: { id: handoffId }, data: { ...data, canonStatus: 'draft' } });
  }

  async deleteHandoff(projectId: string, handoffId: string) {
    await this.getHandoff(projectId, handoffId);
    return this.prisma.sceneHandoff.update({ where: { id: handoffId }, data: { deletedAt: new Date() } });
  }

  async confirmHandoff(projectId: string, handoffId: string) {
    await this.getHandoff(projectId, handoffId);
    return this.prisma.sceneHandoff.update({ where: { id: handoffId }, data: { canonStatus: 'confirmed' } });
  }

  async archiveHandoff(projectId: string, handoffId: string) {
    await this.getHandoff(projectId, handoffId);
    return this.prisma.sceneHandoff.update({ where: { id: handoffId }, data: { canonStatus: 'archived' } });
  }

  async restoreHandoff(projectId: string, handoffId: string) {
    const handoff = await this.prisma.sceneHandoff.findFirst({ where: { id: handoffId, projectId } });
    if (!handoff) throw new NotFoundException(`SceneHandoff ${handoffId} not found in project ${projectId}`);
    await this.ensureSceneTriplet(projectId, handoff.chapterId, handoff.sceneId);
    if (!handoff.deletedAt && handoff.canonStatus !== 'archived') return handoff;
    return this.prisma.sceneHandoff.update({ where: { id: handoffId }, data: { deletedAt: null, canonStatus: 'draft' } });
  }

  private async ensureProject(projectId: string) {
    const project = await this.prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true } });
    if (!project) throw new NotFoundException(`Project ${projectId} not found`);
  }

  private async ensureChapterBoundary(projectId: string, chapterId?: string | null) {
    assertStringField(chapterId, 'chapterId', true);
    await this.ensureProject(projectId);
    const chapter = await this.prisma.chapter.findFirst({ where: { id: chapterId!.trim(), projectId, deletedAt: null }, select: { id: true } });
    if (!chapter) throw new BadRequestException('chapterId must belong to the project');
  }

  private async ensureSceneTriplet(projectId: string, chapterId: string, sceneId: string) {
    await this.ensureChapterBoundary(projectId, chapterId);
    const scene = await this.prisma.scene.findFirst({ where: { id: sceneId, projectId, chapterId, deletedAt: null }, select: { id: true } });
    if (!scene) throw new NotFoundException(`Scene ${sceneId} not found in project ${projectId} chapter ${chapterId}`);
  }

  private async ensureCharacterBoundary(projectId: string, characterId?: string | null) {
    if (characterId === undefined || characterId === null) return;
    assertStringField(characterId, 'povCharacterId');
    const character = await this.prisma.character.findFirst({ where: { id: characterId.trim(), projectId, deletedAt: null }, select: { id: true } });
    if (!character) throw new BadRequestException('povCharacterId must belong to the project');
  }

  private async ensureLocationBoundary(projectId: string, locationId?: string | null) {
    if (locationId === undefined || locationId === null) return;
    assertStringField(locationId, 'primaryLocationId');
    const location = await this.prisma.location.findFirst({ where: { id: locationId.trim(), projectId, deletedAt: null }, select: { id: true } });
    if (!location) throw new BadRequestException('primaryLocationId must belong to the project');
  }

  private async ensureChapterPlanBoundary(projectId: string, chapterId: string, chapterPlanId?: string | null) {
    if (chapterPlanId === undefined || chapterPlanId === null) return;
    assertStringField(chapterPlanId, 'chapterPlanId');
    const plan = await this.prisma.chapterPlan.findFirst({ where: { id: chapterPlanId.trim(), projectId, deletedAt: null }, select: { id: true, chapterId: true, status: true, canonStatus: true } });
    if (!plan) throw new BadRequestException('chapterPlanId must belong to the project');
    if (plan.status === 'archived' || plan.canonStatus === 'archived') throw new BadRequestException('chapterPlanId cannot reference an archived chapter plan');
    if (plan.chapterId && plan.chapterId !== chapterId) throw new BadRequestException('chapterPlanId must belong to the same chapter when chapterId is set');
  }

  private async ensurePlanBoundary(projectId: string, chapterId: string, sceneId: string, planId?: string | null, required = false) {
    if (planId === undefined || planId === null) {
      if (required) throw new BadRequestException('planId is required');
      return;
    }
    assertStringField(planId, 'planId');
    const plan = await this.prisma.scenePlan.findFirst({ where: { id: planId.trim(), projectId, chapterId, sceneId, deletedAt: null }, select: { id: true, canonStatus: true } });
    if (!plan) throw new BadRequestException('planId must belong to the same project, chapter and scene');
    if (plan.canonStatus === 'archived') throw new BadRequestException('planId cannot reference an archived scene plan');
  }

  private async ensureVersionBoundary(projectId: string, chapterId: string, sceneId: string, versionId: string | null | undefined, required: boolean, field: string) {
    if (versionId === undefined || versionId === null) {
      if (required) throw new BadRequestException(`${field} is required`);
      return;
    }
    assertStringField(versionId, field);
    const version = await this.prisma.sceneVersion.findFirst({ where: { id: versionId.trim(), projectId, chapterId, sceneId, deletedAt: null }, select: { id: true } });
    if (!version) throw new BadRequestException(`${field} must belong to the same project, chapter and scene`);
  }

  private async ensureNextSceneBoundary(projectId: string, nextSceneId?: string | null, currentSceneId?: string) {
    if (nextSceneId === undefined || nextSceneId === null) return;
    assertStringField(nextSceneId, 'nextSceneId');
    const trimmed = nextSceneId.trim();
    if (currentSceneId && trimmed === currentSceneId) throw new BadRequestException('nextSceneId cannot reference the same scene');
    const nextScene = await this.prisma.scene.findFirst({ where: { id: trimmed, projectId, deletedAt: null }, select: { id: true, canonStatus: true } });
    if (!nextScene) throw new BadRequestException('nextSceneId must belong to the same project');
    if (nextScene.canonStatus === 'archived') throw new BadRequestException('nextSceneId cannot reference an archived scene');
    await this.getScene(projectId, trimmed);
  }

  private validateSceneBody(dto: CreateSceneDto | UpdateSceneDto, requireBody: boolean) {
    validateWrite(dto, writeSchemas.scene, false);
    if (requireBody) assertNonEmptyBody(dto);
    assertNonNegativeInteger(dto?.orderIndex, 'orderIndex');
    if (dto?.status !== undefined) {
      assertStringField(dto.status, 'status');
      if (!sceneStatuses.has(dto.status.trim())) throw new BadRequestException('status must be one of planned, writing, reviewing, done');
    }
    assertStringField(dto?.povCharacterId, 'povCharacterId');
    assertStringField(dto?.primaryLocationId, 'primaryLocationId');
  }

  private validatePlanBody(dto: CreateScenePlanDto | UpdateScenePlanDto, requireBody: boolean) {
    validateWrite(dto, writeSchemas.scenePlan, false);
    if (requireBody) assertNonEmptyBody(dto);
    assertNonNegativeInteger(dto?.orderIndex, 'orderIndex');
    assertStringField(dto?.chapterPlanId, 'chapterPlanId');
    if (dto?.constraints && typeof dto.constraints === 'object'
      && Object.prototype.hasOwnProperty.call(dto.constraints, 'set')) {
      throw new BadRequestException('constraints must contain JSON values, not a set operation');
    }
    if (this.hasPlanBeats(dto?.constraints)) {
      const issues = validateSceneBeats(dto.constraints.beats);
      if (issues.length) throw new BadRequestException(issues.join('; '));
    }
  }

  private validateVersionBody(dto: CreateSceneVersionDto | UpdateSceneVersionDto, requireBody: boolean) {
    validateWrite(dto, writeSchemas.sceneVersion, false);
    if (dto?.content === null) throw new BadRequestException('content cannot be null');
    if (requireBody) assertNonEmptyBody(dto);
    assertStringField(dto?.content, 'content', !requireBody);
    assertStringField(dto?.basedOnVersionId, 'basedOnVersionId');
    assertNonNegativeInteger(dto?.wordCount, 'wordCount');
  }

  private validateSummaryBody(dto: CreateSceneSummaryDto | UpdateSceneSummaryDto, requireBody: boolean) {
    validateWrite(dto, writeSchemas.sceneSummary, false);
    if (dto?.summary === null) throw new BadRequestException('summary cannot be null');
    if (requireBody) assertNonEmptyBody(dto);
    assertStringField(dto?.summary, 'summary', !requireBody);
    assertStringField(dto?.sceneVersionId, 'sceneVersionId');
  }

  private validateHandoffBody(dto: CreateSceneHandoffDto | UpdateSceneHandoffDto, requireBody: boolean) {
    validateWrite(dto, writeSchemas.sceneHandoff, false);
    if (requireBody) assertNonEmptyBody(dto);
    assertStringField(dto?.sceneVersionId, 'sceneVersionId');
    assertStringField(dto?.nextSceneId, 'nextSceneId');
  }

  private normalizeSceneData(data: SceneData) {
    return pickAllowedFields(
      data,
      ['title', 'goal', 'orderIndex', 'status', 'storyTimeLabel', 'povCharacterId', 'primaryLocationId', 'sourceType', 'sourceId'],
      ['title', 'goal', 'status', 'storyTimeLabel', 'povCharacterId', 'primaryLocationId', 'sourceType', 'sourceId'],
    );
  }

  private normalizePlanData(data: PlanData) {
    if (this.hasPlanBeats(data.constraints)) {
      data = { ...data, constraints: {
        ...data.constraints,
        beats: normalizeSceneBeats(data.constraints.beats).map((beat) => ({ ...beat })),
      } };
    }
    return normalizeNullableJsonFields(
      pickAllowedFields(
        data,
        [
          'chapterPlanId',
          'title',
          'goal',
          'outline',
          'conflict',
          'choice',
          'consequence',
          'readerPromise',
          'readerPayoff',
          'nextHook',
          'constraints',
          'orderIndex',
          'sourceType',
          'sourceId',
        ],
        [
          'chapterPlanId',
          'title',
          'goal',
          'outline',
          'conflict',
          'choice',
          'consequence',
          'readerPromise',
          'readerPayoff',
          'nextHook',
          'sourceType',
          'sourceId',
        ],
      ),
      'scenePlan',
    );
  }

  private hasPlanBeats(value: unknown): value is Record<string, Prisma.InputJsonValue> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
      && Object.prototype.hasOwnProperty.call(value, 'beats');
  }

  private normalizeVersionData(data: VersionData) {
    return pickAllowedFields(
      data,
      ['source', 'sourceType', 'sourceId', 'content', 'wordCount', 'changeSummary', 'basedOnVersionId'],
      ['source', 'sourceType', 'sourceId', 'content', 'changeSummary', 'basedOnVersionId'],
    );
  }

  private normalizeSummaryData(data: SummaryData) {
    return normalizeNullableJsonFields(
      pickAllowedFields(
        data,
        [
          'sceneVersionId',
          'summary',
          'keyEvents',
          'characterChanges',
          'locationChanges',
          'factionChanges',
          'worldRuleChanges',
          'newFacts',
          'readerVisibleInfo',
          'createdBy',
          'sourceType',
          'sourceId',
        ],
        ['sceneVersionId', 'summary', 'createdBy', 'sourceType', 'sourceId'],
      ),
      'sceneSummary',
    );
  }

  private normalizeHandoffData(data: HandoffData) {
    return normalizeNullableJsonFields(
      pickAllowedFields(
        data,
        [
          'sceneVersionId',
          'nextSceneId',
          'readerKnows',
          'actualChanges',
          'openQuestions',
          'promisesOpened',
          'promisesClosed',
          'nextSceneMust',
          'riskNotes',
          'createdBy',
          'sourceType',
          'sourceId',
        ],
        ['sceneVersionId', 'nextSceneId', 'createdBy', 'sourceType', 'sourceId'],
      ),
      'sceneHandoff',
    );
  }

  private countWords(content: string) {
    const trimmed = content.trim();
    if (!trimmed) return 0;
    const cjk = trimmed.match(/[㐀-鿿]/g)?.length ?? 0;
    const nonCjkWords = trimmed.replace(/[㐀-鿿]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
    return cjk + nonCjkWords;
  }

  private buildReadiness(
    scene: SceneBoundary,
    currentPlan: { goal?: string | null; outline?: string | null; conflict?: string | null; choice?: string | null; consequence?: string | null; readerPayoff?: string | null } | null,
    latestSummary: unknown,
    latestHandoff: unknown,
    povCharacter: unknown,
    primaryLocation: unknown,
    previousScene: unknown,
    previousHandoff: unknown,
    summaryStale: boolean,
    handoffStale: boolean,
  ) {
    const items: ReadinessItem[] = [
      { key: 'povCharacter', ready: Boolean(povCharacter), message: 'Scene should have a valid POV character.' },
      { key: 'primaryLocation', ready: Boolean(primaryLocation), message: 'Scene should have a valid primary location.' },
      { key: 'currentPlan', ready: Boolean(currentPlan), message: 'Scene should have an active plan before writing.' },
      { key: 'goal', ready: Boolean(currentPlan?.goal?.trim()), message: 'Scene plan should state the character or scene goal.' },
      { key: 'outline', ready: Boolean(currentPlan?.outline?.trim()), message: 'Scene plan should outline the intended action.' },
      { key: 'conflict', ready: Boolean(currentPlan?.conflict?.trim()), message: 'Scene plan should include an obstacle or conflict.' },
      { key: 'choice', ready: Boolean(currentPlan?.choice?.trim()), message: 'Scene plan should include a meaningful choice.' },
      { key: 'consequence', ready: Boolean(currentPlan?.consequence?.trim()), message: 'Scene plan should include consequences.' },
      { key: 'readerPayoff', ready: Boolean(currentPlan?.readerPayoff?.trim()), message: 'Scene plan should include reader payoff.' },
      { key: 'previousHandoff', ready: !previousScene || Boolean(previousHandoff), message: 'Scene should acknowledge the previous scene handoff when there is a previous scene.' },
    ];
    const missing = items.filter((item) => !item.ready);
    const contextWarnings = [
      ...(latestSummary ? [] : ['Scene has no confirmed summary available for context.']),
      ...(latestHandoff ? [] : ['Scene has no confirmed handoff available for context.']),
      ...(summaryStale ? ['Scene confirmed summary is outdated for the current text version.'] : []),
      ...(handoffStale ? ['Scene confirmed handoff is outdated for the current text version.'] : []),
    ];
    return {
      ready: missing.length === 0,
      score: items.length - missing.length,
      total: items.length,
      items,
      warnings: [...missing.map((item) => item.message), ...contextWarnings],
    };
  }
}
