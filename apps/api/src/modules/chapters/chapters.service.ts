import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ChapterStatus, ChapterVersionSource, Prisma } from '@prisma/client';
import type { Chapter, ChapterSummary, ChapterVersion } from '@prisma/client';
import type { ChapterProgressItem } from '@ai-novel/shared-types';
import { isDerivedRecordStale } from '@ai-novel/shared-types';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AssembleChapterFromScenesDto } from './dto/assemble-chapter-from-scenes.dto';
import { CreateChapterDto } from './dto/create-chapter.dto';
import { CreateChapterSummaryDto } from './dto/create-chapter-summary.dto';
import { CreateChapterVersionDto } from './dto/create-chapter-version.dto';
import { ReorderChaptersDto } from './dto/reorder-chapters.dto';
import { UpdateChapterDto } from './dto/update-chapter.dto';
import { UpdateChapterSummaryDto } from './dto/update-chapter-summary.dto';
import { UpdateChapterVersionDto } from './dto/update-chapter-version.dto';
import { fields, normalizeNullableJsonFields, validateWrite, writeSchemas } from '../../common/validation/write-input';
import { lockChapter, lockChapterOrder, lockProject } from '../../infrastructure/prisma/row-lock';
import { ProjectsService } from '../projects/projects.service';
import { PlanningService } from '../planning/planning.service';
import { ScenesService } from '../scenes/scenes.service';
import { NovelMemoryService } from '../novel-memory/novel-memory.service';

const chapterOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }, { id: 'asc' as const }];
const latestVersionOrderBy = [{ createdAt: 'desc' as const }];
const latestSummaryOrderBy = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
type ChapterProgressRow = {
  id: string;
  currentVersion: { id: string; createdAt: string | Date } | null;
  latestConfirmedSummary: { versionId: string | null; updatedAt: string | Date } | null;
};
const chapterStatuses = new Set<string>(Object.values(ChapterStatus));
const chapterVersionSources = new Set<string>(Object.values(ChapterVersionSource));
type ChapterData = CreateChapterDto | UpdateChapterDto;
type ChapterVersionData = CreateChapterVersionDto | UpdateChapterVersionDto;
type ChapterSummaryData = CreateChapterSummaryDto | UpdateChapterSummaryDto;
type ContextDates<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K] };
type ChapterContextRow = {
  chapter: ContextDates<Chapter>;
  currentVersion: ContextDates<ChapterVersion> | null;
  currentChapterSummary: ContextDates<ChapterSummary> | null;
  previousChapterSummaries: ContextDates<ChapterSummary>[];
};

function restoreContextDates<T extends { createdAt: Date; updatedAt: Date }>(row: ContextDates<T>): T {
  const date = (value: unknown) => {
    const text = String(value);
    return new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(text) ? text : `${text}Z`);
  };
  const restored = { ...row, createdAt: date(row.createdAt), updatedAt: date(row.updatedAt) };
  if ('deletedAt' in row) Object.assign(restored, { deletedAt: row.deletedAt ? date(row.deletedAt) : null });
  return restored as T;
}

type ChapterBoundary = { id: string; projectId: string; currentVersionId: string | null; deletedAt: Date | null };

type SceneForAssembly = {
  id: string;
  title: string | null;
  orderIndex: number;
  currentVersionId: string | null;
};

function assertNonEmptyBody(dto: object | undefined) {
  if (!dto || Object.keys(dto).length === 0) throw new BadRequestException('request body cannot be empty');
}

function assertWritableData(data: Record<string, unknown>) {
  if (Object.keys(data).length === 0) {
    throw new BadRequestException('request body must include at least one writable field');
  }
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
  if (typeof value !== 'string' || value.trim().length === 0) throw new BadRequestException(`${field} cannot be empty`);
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

@Injectable()
export class ChaptersService {
  private readonly logger = new Logger(ChaptersService.name);
  private summaryConfirmedCallback?: (projectId: string, chapterId: string) => void | Promise<void>;
  private verifiedContextProjects = new WeakMap<object, { id: string; client: unknown }>();
  private transactionBound = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly scenes: ScenesService = new ScenesService(prisma),
    private readonly projects: ProjectsService = new ProjectsService(prisma),
    private readonly planning: PlanningService = new PlanningService(prisma),
    private readonly novelMemory: NovelMemoryService = new NovelMemoryService(prisma),
  ) {}

  withClient(client: unknown) {
    const scoped = new ChaptersService(client as PrismaService, this.scenes.withClient(client), this.projects, this.planning,
      this.novelMemory.withClient(client as Prisma.TransactionClient));
    scoped.verifiedContextProjects = this.verifiedContextProjects;
    scoped.transactionBound = true;
    return scoped;
  }

  private memoryTransaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.transactionBound ? operation(this.prisma) : this.prisma.$transaction(operation);
  }

  async verifyProjectForChapterContext(projectId: string, client: Prisma.TransactionClient = this.prisma, selection?: Prisma.Project$generatedDraftsArgs) {
    const project = selection ? await this.projects.getActiveProjectForContext(projectId, selection, client) : await this.projects.getActiveProject(projectId, client);
    if (project) this.verifiedContextProjects.set(project, { id: projectId, client });
    return project;
  }

  async findChapterContextProfile(
    projectId: string,
    chapterId: string,
    previousChapterCount: number,
    verifiedProject: { id: string; deletedAt: Date | null },
  ): Promise<{ chapter: Chapter; currentVersion: ChapterVersion | null; currentChapterSummary: ChapterSummary | null; previousChapterSummaries: ChapterSummary[] } | null> {
    const scope = verifiedProject && this.verifiedContextProjects.get(verifiedProject);
    if (!scope || scope.id !== projectId || scope.client !== this.prisma || verifiedProject.id !== projectId || verifiedProject.deletedAt !== null) return null;
    assertNonNegativeInteger(previousChapterCount, 'previousChapterCount');
    if (previousChapterCount == null) throw new BadRequestException('previousChapterCount is required');
    // A scope is the actual result of one permission read, usable once.
    this.verifiedContextProjects.delete(verifiedProject);
    const rows = await this.prisma.$queryRaw<ChapterContextRow[]>(Prisma.sql`
      SELECT to_jsonb(c) AS chapter,
        (SELECT to_jsonb(v) FROM "ChapterVersion" v
          WHERE v.id = c."currentVersionId" AND v."chapterId" = c.id) AS "currentVersion",
        (SELECT to_jsonb(s) FROM "ChapterSummary" s
          WHERE s."projectId" = ${projectId} AND s."chapterId" = c.id
            AND s."canonStatus" = 'confirmed' AND s."deletedAt" IS NULL
          ORDER BY s."createdAt" DESC LIMIT 1) AS "currentChapterSummary",
        COALESCE((
          SELECT jsonb_agg(previous."confirmedSummary" ORDER BY previous."orderIndex", previous."createdAt", previous.id)
          FROM (
            SELECT p.*, (
              SELECT to_jsonb(s) FROM "ChapterSummary" s
              WHERE s."projectId" = ${projectId} AND s."chapterId" = p.id
                AND s."canonStatus" = 'confirmed' AND s."deletedAt" IS NULL
              ORDER BY s."createdAt" DESC LIMIT 1
            ) AS "confirmedSummary"
            FROM (
              SELECT p.* FROM "Chapter" p
              WHERE p."projectId" = ${projectId} AND p."deletedAt" IS NULL AND p.status <> 'archived'
                AND (p."orderIndex", p."createdAt", p.id) < (c."orderIndex", c."createdAt", c.id)
              ORDER BY p."orderIndex" DESC, p."createdAt" DESC, p.id DESC
              LIMIT ${Math.min(previousChapterCount, 3)}
            ) p
          ) previous WHERE previous."confirmedSummary" IS NOT NULL
        ), '[]'::jsonb) AS "previousChapterSummaries"
      FROM "Chapter" c
      WHERE c.id = ${chapterId} AND c."projectId" = ${projectId} AND c."deletedAt" IS NULL
    `);
    const row = rows[0];
    return row ? {
      chapter: restoreContextDates<Chapter>(row.chapter),
      currentVersion: row.currentVersion ? restoreContextDates<ChapterVersion>(row.currentVersion) : null,
      currentChapterSummary: row.currentChapterSummary ? restoreContextDates<ChapterSummary>(row.currentChapterSummary) : null,
      previousChapterSummaries: row.previousChapterSummaries.map(summary => restoreContextDates<ChapterSummary>(summary)),
    } : null;
  }

  async listChapters(projectId: string) {
    await this.ensureProject(projectId);
    return this.prisma.chapter.findMany({ where: { projectId, deletedAt: null }, orderBy: chapterOrderBy });
  }

  async listChaptersProgress(projectId: string): Promise<{ items: ChapterProgressItem[] }> {
    await this.ensureProject(projectId);
    const [chapters, scenes, sceneSummaries, sceneHandoffs] = await Promise.all([
      // Scalar subqueries keep chapter pointers and the latest confirmed summary
      // in one read; scene data remains owned by ScenesService.
      this.prisma.$queryRaw<ChapterProgressRow[]>(Prisma.sql`
        SELECT c.id,
          (SELECT jsonb_build_object('id', v.id, 'createdAt', v."createdAt" AT TIME ZONE 'UTC')
            FROM "ChapterVersion" v WHERE v.id = c."currentVersionId" AND v."chapterId" = c.id) AS "currentVersion",
          (SELECT jsonb_build_object('versionId', s."chapterVersionId", 'updatedAt', s."updatedAt" AT TIME ZONE 'UTC')
            FROM "ChapterSummary" s WHERE s."projectId" = ${projectId} AND s."chapterId" = c.id
              AND s."canonStatus" = 'confirmed' AND s."deletedAt" IS NULL
            ORDER BY s."createdAt" DESC, s.id DESC LIMIT 1) AS "latestConfirmedSummary"
        FROM "Chapter" c WHERE c."projectId" = ${projectId} AND c."deletedAt" IS NULL
        ORDER BY c."orderIndex" ASC, c."createdAt" ASC, c.id ASC
      `),
      this.scenes.listProjectScenesForProgress(projectId),
      this.scenes.listConfirmedSummarySceneIds(projectId),
      this.scenes.listConfirmedHandoffSceneIds(projectId),
    ]);
    const versionIds = scenes.flatMap(scene => scene.currentVersionId ? [scene.currentVersionId] : []);
    const versions = versionIds.length ? await this.scenes.listActiveVersionPointers(projectId, versionIds) : [];
    const validVersions = new Map(versions.map(version => [`${version.chapterId}:${version.sceneId}:${version.id}`, version]));
    const sceneSummaryIds = new Set(sceneSummaries.map(summary => summary.sceneId));
    const sceneHandoffIds = new Set(sceneHandoffs.map(handoff => handoff.sceneId));
    const summariesByScene = new Map(sceneSummaries.map(summary => [`${summary.chapterId}:${summary.sceneId}`, summary]));
    const handoffsByScene = new Map(sceneHandoffs.map(handoff => [`${handoff.chapterId}:${handoff.sceneId}`, handoff]));
    const scenesByChapter = new Map<string, typeof scenes>();
    for (const scene of scenes) {
      const group = scenesByChapter.get(scene.chapterId) ?? [];
      group.push(scene);
      scenesByChapter.set(scene.chapterId, group);
    }
    return {
      items: chapters.map(chapter => {
        const sceneItems = (scenesByChapter.get(chapter.id) ?? []).map(scene => {
          const currentVersion = scene.currentVersionId ? validVersions.get(`${chapter.id}:${scene.id}:${scene.currentVersionId}`) : null;
          const summary = summariesByScene.get(`${chapter.id}:${scene.id}`);
          const handoff = handoffsByScene.get(`${chapter.id}:${scene.id}`);
          return {
            id: scene.id, orderIndex: scene.orderIndex, title: scene.title, currentVersionId: scene.currentVersionId,
            hasValidCurrentVersion: Boolean(currentVersion),
            hasConfirmedSummary: sceneSummaryIds.has(scene.id),
            hasConfirmedHandoff: sceneHandoffIds.has(scene.id),
            isSummaryStale: isDerivedRecordStale(summary ? { versionId: summary.sceneVersionId, updatedAt: summary.updatedAt } : null, currentVersion),
            isHandoffStale: isDerivedRecordStale(handoff ? { versionId: handoff.sceneVersionId, updatedAt: handoff.updatedAt } : null, currentVersion),
          };
        });
        return {
          chapterId: chapter.id, hasConfirmedSummary: Boolean(chapter.latestConfirmedSummary), sceneCount: sceneItems.length,
          isSummaryStale: isDerivedRecordStale(chapter.latestConfirmedSummary, chapter.currentVersion),
          currentVersionCount: sceneItems.filter(scene => scene.hasValidCurrentVersion).length,
          confirmedSummaryCount: sceneItems.filter(scene => scene.hasConfirmedSummary).length,
          confirmedHandoffCount: sceneItems.filter(scene => scene.hasConfirmedHandoff).length,
          scenes: sceneItems,
        };
      }),
    };
  }

  async createChapter(projectId: string, dto: CreateChapterDto) {
    this.validateCreateChapter(dto);
    return this.prisma.$transaction(async (tx) => {
      await lockChapterOrder(tx, projectId);
      await lockProject(tx, projectId);
      const scoped = this.withClient(tx);
      await scoped.ensureProject(projectId);
      await scoped.ensureVolumeBoundary(projectId, dto.volumeId);
      if (dto.orderIndex != null) await scoped.ensureChapterOrderAvailable(projectId, dto.orderIndex);
      const latest = dto.orderIndex == null ? await tx.chapter.findFirst({
        where: { projectId, deletedAt: null }, orderBy: { orderIndex: 'desc' }, select: { orderIndex: true },
      }) : null;
      return tx.chapter.create({
        data: {
          ...this.normalizeChapterData(dto),
          projectId,
          title: dto.title!.trim(),
          orderIndex: dto.orderIndex ?? (latest?.orderIndex ?? -1) + 1,
          status: this.normalizeStatus(dto.status) ?? ChapterStatus.draft,
        },
      });
    });
  }

  async getChapter(projectId: string, chapterId: string) {
    await this.ensureProject(projectId);
    const chapter = await this.prisma.chapter.findFirst({ where: { id: chapterId, projectId, deletedAt: null } });
    if (!chapter) throw new NotFoundException(`Chapter ${chapterId} not found in project ${projectId}`);
    return chapter;
  }

  getHistoricalChapter(projectId: string, chapterId: string) {
    return this.prisma.chapter.findFirst({ where: { id: chapterId, projectId }, select: { status: true, deletedAt: true } });
  }

  findConfirmedSummary(projectId: string, chapterId: string) {
    return this.prisma.chapterSummary.findFirst({
      where: { projectId, chapterId, canonStatus: 'confirmed', deletedAt: null }, orderBy: latestVersionOrderBy,
    });
  }

  async findConfirmedSummaries(projectId: string, chapterIds: string[]) {
    if (chapterIds.length === 0) return [];
    const summaries = await this.prisma.chapterSummary.findMany({
      where: { projectId, chapterId: { in: chapterIds }, canonStatus: 'confirmed', deletedAt: null },
      orderBy: latestVersionOrderBy,
    });
    const latest = new Map<string, typeof summaries[number]>();
    for (const summary of summaries) if (!latest.has(summary.chapterId)) latest.set(summary.chapterId, summary);
    return chapterIds.flatMap(id => {
      const summary = latest.get(id);
      return summary ? [summary] : [];
    });
  }

  async findCurrentVersionForContext(projectId: string, chapter: { id: string; currentVersionId?: string | null }) {
    if (!chapter.currentVersionId) return null;
    await this.ensureProject(projectId);
    return this.prisma.chapterVersion.findFirst({
      where: { id: chapter.currentVersionId, chapterId: chapter.id,
        chapter: { is: { projectId, deletedAt: null, status: { not: 'archived' } } } },
    });
  }

  async findPreviousChapterForContext(projectId: string, current: { orderIndex: number; createdAt: Date; id: string }) {
    if (typeof projectId !== 'string' || !projectId.trim() || !current
      || typeof current.id !== 'string' || !current.id.trim()
      || !Number.isSafeInteger(current.orderIndex) || current.orderIndex < 0
      || !(current.createdAt instanceof Date) || !Number.isFinite(current.createdAt.getTime())) {
      throw new BadRequestException('A valid project and current chapter ordering boundary are required');
    }
    const rows = await this.prisma.chapter.findMany({
      where: {
        projectId, deletedAt: null, status: { not: 'archived' },
        OR: [
          { orderIndex: { lt: current.orderIndex } },
          { orderIndex: current.orderIndex, createdAt: { lt: current.createdAt } },
          { orderIndex: current.orderIndex, createdAt: current.createdAt, id: { lt: current.id } },
        ],
      },
      orderBy: [{ orderIndex: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], take: 1,
    });
    return rows[0] ?? null;
  }

  async listCurrentVersionsForContext(projectId: string, chapterIds: string[]) {
    const ids = [...new Set(chapterIds)];
    if (!ids.length) return new Map<string, { id: string; createdAt: Date }>();
    const rows = await this.prisma.$queryRaw<Array<{ chapterId: string; id: string; createdAt: Date }>>(Prisma.sql`
      SELECT c.id AS "chapterId", v.id, v."createdAt"
      FROM "Chapter" c JOIN "ChapterVersion" v
        ON v.id = c."currentVersionId" AND v."chapterId" = c.id
      WHERE c."projectId" = ${projectId} AND c."deletedAt" IS NULL AND c.status <> 'archived'
        AND c.id IN (${Prisma.join(ids)})
    `);
    return new Map(rows.map(({ chapterId, id, createdAt }) => [chapterId, { id, createdAt }]));
  }

  async findCurrentVersionIdsForDrafts(projectId: string, chapterIds: string[]) {
    const ids = [...new Set(chapterIds.map((id) => id.trim()).filter(Boolean))];
    if (!ids.length) return new Map<string, string | null>();
    const rows = await this.prisma.chapter.findMany({
      where: { projectId, id: { in: ids }, deletedAt: null, status: { not: ChapterStatus.archived } },
      select: { id: true, currentVersionId: true },
    });
    return new Map(rows.map((row) => [row.id, row.currentVersionId ?? null]));
  }

  async listPreviousConfirmedSummaries(projectId: string, current: { orderIndex: number; createdAt: Date; id: string }, take: number) {
    if (take === 0) return [];
    const chapters = await this.prisma.chapter.findMany({
      where: {
        projectId, deletedAt: null, status: { not: 'archived' },
        OR: [
          { orderIndex: { lt: current.orderIndex } },
          { orderIndex: current.orderIndex, createdAt: { lt: current.createdAt } },
          { orderIndex: current.orderIndex, createdAt: current.createdAt, id: { lt: current.id } },
        ],
      },
      orderBy: [{ orderIndex: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], take,
    });
    return this.findConfirmedSummaries(projectId, chapters.reverse().map(chapter => chapter.id));
  }

  async listRecentConfirmedSummaries(projectId: string, take: number, volumeId?: string | null) {
    if (take <= 0) return [];
    const chapters = await this.prisma.chapter.findMany({
      where: {
        projectId,
        deletedAt: null,
        status: { not: 'archived' },
        ...(volumeId !== undefined ? { volumeId } : {}),
      },
      orderBy: [{ orderIndex: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: Math.min(take, 6),
    });
    return this.findConfirmedSummaries(projectId, chapters.reverse().map(chapter => chapter.id));
  }

  async updateChapter(projectId: string, chapterId: string, dto: UpdateChapterDto) {
    this.validateUpdateChapter(dto);
    const hasVolumeId = Object.prototype.hasOwnProperty.call(dto, 'volumeId');
    const data: Record<string, unknown> = {
      ...this.normalizeChapterData(dto),
      status: dto.status === undefined ? undefined : this.normalizeStatus(dto.status),
    };
    if (Object.values(data).every((value) => value === undefined)) {
      throw new BadRequestException('request body must include at least one writable field');
    }
    if (dto.status !== undefined || dto.orderIndex !== undefined || hasVolumeId) {
      return this.memoryTransaction(async (tx) => {
        if (dto.orderIndex !== undefined) await lockChapterOrder(tx, projectId);
        await lockProject(tx, projectId);
        await lockChapter(tx, projectId, chapterId, true);
        const scoped = this.withClient(tx);
        const existing = await scoped.getChapter(projectId, chapterId);
        const originalOrderIndex = existing.orderIndex;
        if (hasVolumeId) await scoped.ensureVolumeBoundary(projectId, dto.volumeId ?? undefined);
        if (dto.orderIndex != null && dto.orderIndex !== existing.orderIndex) await scoped.ensureChapterOrderAvailable(projectId, dto.orderIndex, chapterId);
        const updated = await tx.chapter.update({ where: { id: chapterId }, data });
        if (dto.orderIndex !== undefined && updated.orderIndex !== originalOrderIndex) {
          await scoped.novelMemory.syncOriginChapterOrders(projectId, [updated]);
        }
        if (hasVolumeId && updated.volumeId !== existing.volumeId) {
          await this.planning.syncLinkedChapterVolume(projectId, chapterId, updated.volumeId ?? null, tx);
        }
        return updated;
      });
    }
    await this.getChapter(projectId, chapterId);
    return this.prisma.chapter.update({ where: { id: chapterId }, data });
  }

  async deleteChapter(projectId: string, chapterId: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockChapterOrder(tx, projectId);
      await lockProject(tx, projectId);
      await lockChapter(tx, projectId, chapterId, true);
      await this.withClient(tx).getChapter(projectId, chapterId);
      await this.planning.unlinkDeletedChapter(projectId, chapterId, tx);
      await this.scenes.clearNextSceneReferencesForChapter(projectId, chapterId, tx);
      return tx.chapter.update({ where: { id: chapterId }, data: { deletedAt: new Date(), status: ChapterStatus.archived } });
    });
  }

  async reorderChapters(projectId: string, dto: ReorderChaptersDto) {
    if (!dto || !Array.isArray(dto.chapterIds) || dto.chapterIds.length === 0) throw new BadRequestException('chapterIds is required');
    const chapterIds = dto.chapterIds.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean);
    if (chapterIds.length !== dto.chapterIds.length) throw new BadRequestException('chapterIds cannot contain empty values');
    if (new Set(chapterIds).size !== chapterIds.length) throw new BadRequestException('chapterIds cannot contain duplicates');

    return this.memoryTransaction(async (tx) => {
      await lockChapterOrder(tx, projectId);
      await lockProject(tx, projectId);
      const scoped = this.withClient(tx);
      const chapters = await scoped.listChapters(projectId);
      if (chapters.length !== chapterIds.length) throw new BadRequestException('chapterIds must include every non-deleted chapter in the project');
      const projectChapterIds = new Set(chapters.map((chapter) => chapter.id));
      if (chapterIds.some((id) => !projectChapterIds.has(id))) throw new BadRequestException('all chapterIds must belong to the project and not be deleted');
      const ordered = await Promise.all(chapterIds.map((id, orderIndex) => tx.chapter.update({ where: { id }, data: { orderIndex } })));
      await scoped.novelMemory.syncOriginChapterOrders(projectId, ordered);
      return ordered;
    });
  }

  private async ensureChapterOrderAvailable(projectId: string, orderIndex: number, excludeId?: string) {
    const existing = await this.prisma.chapter.findFirst({
      where: { projectId, orderIndex, deletedAt: null, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (existing) throw new ConflictException('chapter orderIndex is already used in this project');
  }

  async listVersions(projectId: string, chapterId: string) {
    await this.getChapter(projectId, chapterId);
    return this.prisma.chapterVersion.findMany({ where: { chapterId }, orderBy: latestVersionOrderBy });
  }

  async createVersion(projectId: string, chapterId: string, dto: CreateChapterVersionDto) {
    this.validateVersionBody(dto, false);
    const chapter = await this.getChapter(projectId, chapterId);
    const content = dto.content.trim();
    return this.prisma.chapterVersion.create({
      data: {
        ...this.normalizeVersionData(dto),
        chapterId: chapter.id,
        source: this.normalizeVersionSource(dto.source) ?? ChapterVersionSource.user,
        content,
      },
    });
  }

  async getVersion(projectId: string, versionId: string, locking = false) {
    if (locking) {
      if (!this.transactionBound) throw new BadRequestException('source locking requires withClient transaction');
      await this.prisma.$queryRaw(Prisma.sql`
        SELECT version.id FROM "ChapterVersion" AS version
        JOIN "Chapter" AS chapter ON chapter.id = version."chapterId"
        WHERE version.id = ${versionId} AND chapter."projectId" = ${projectId}
        FOR SHARE OF version
      `);
    }
    const version = await this.prisma.chapterVersion.findFirst({ where: { id: versionId } });
    if (!version) throw new NotFoundException(`ChapterVersion ${versionId} not found`);
    await this.ensureChapterBoundary(projectId, version.chapterId);
    return version;
  }

  async updateVersion(projectId: string, versionId: string, dto: UpdateChapterVersionDto) {
    this.validateVersionBody(dto, true);
    const data: Record<string, unknown> = {
      ...this.normalizeVersionData(dto),
      source: dto.source === undefined ? undefined : this.normalizeVersionSource(dto.source),
    };
    assertWritableData(Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)));
    return this.memoryTransaction(async (tx) => {
      const scoped = this.withClient(tx);
      const initial = await scoped.getVersion(projectId, versionId);
      await lockProject(tx, projectId);
      await lockChapter(tx, projectId, initial.chapterId, true);
      const original = await scoped.getVersion(projectId, versionId);
      const revision = await tx.chapterVersion.create({
        data: {
          chapterId: original.chapterId,
          content: typeof data.content === 'string' ? data.content : original.content,
          source: (data.source as ChapterVersionSource | undefined) ?? original.source,
          changeSummary: typeof data.changeSummary === 'string' ? data.changeSummary : `revision of ${original.id}`,
        },
      });
      const switched = await tx.chapter.updateMany({
        where: { id: original.chapterId, currentVersionId: original.id, deletedAt: null },
        data: { currentVersionId: revision.id },
      });
      if (switched.count > 0) await scoped.novelMemory.markChapterEntriesForReview(projectId, original.chapterId, revision.id);
      return revision;
    });
  }

  async activateVersion(projectId: string, chapterId: string, versionId: string) {
    const normalizedVersionId = this.normalizeRequiredId(versionId, 'versionId');
    return this.memoryTransaction(async tx => {
      await lockProject(tx, projectId);
      await lockChapter(tx, projectId, chapterId, true);
      const scoped = this.withClient(tx);
      const chapter = await scoped.getChapter(projectId, chapterId);
      await scoped.ensureVersionBoundary(projectId, chapter.id, normalizedVersionId);
      return scoped.switchCurrentVersion(projectId, chapter, normalizedVersionId);
    });
  }

  private async switchCurrentVersion(projectId: string, chapter: Chapter, versionId: string) {
    if (chapter.currentVersionId === versionId) return chapter;
    const updated = await this.prisma.chapter.update({ where: { id: chapter.id }, data: { currentVersionId: versionId } });
    await this.novelMemory.markChapterEntriesForReview(projectId, chapter.id, versionId);
    return updated;
  }

  async assembleFromScenes(projectId: string, chapterId: string, dto: AssembleChapterFromScenesDto = {}) {
    validateWrite(dto, fields('changeSummary', { includeSceneTitles: 'boolean', activate: 'boolean' }), false);
    return this.memoryTransaction(async (tx) => {
      await lockProject(tx, projectId);
      await lockChapter(tx, projectId, chapterId, true);
      const scoped = this.withClient(tx);
      const chapter = await scoped.getChapter(projectId, chapterId);
      const scenes = (await scoped.scenes.listChapterScenes(projectId, chapter.id)).filter((scene) => scene.canonStatus !== 'archived');
      if (scenes.length === 0) throw new BadRequestException('cannot assemble chapter without scenes');

      const versionIds = scenes.flatMap(scene => scene.currentVersionId ? [scene.currentVersionId] : []);
      const versions = await scoped.scenes.listActiveVersionContents(projectId, chapter.id, versionIds);
      const versionsByScene = new Map(versions.map(version => [`${version.sceneId}:${version.id}`, version]));
      const parts: string[] = [];
      for (const scene of scenes) {
        if (!scene.currentVersionId) throw new BadRequestException(`Scene ${this.sceneLabel(scene)} is missing currentVersionId`);
        const version = versionsByScene.get(`${scene.id}:${scene.currentVersionId}`);
        if (!version) throw new BadRequestException(`Scene ${this.sceneLabel(scene)} currentVersionId does not point to an active SceneVersion`);
        const content = version.content.trim();
        const title = scene.title?.trim() || `场景 ${scene.orderIndex}`;
        parts.push(dto.includeSceneTitles ? [`## ${title}`, content].filter(Boolean).join('\n\n') : content);
      }

      const version = await tx.chapterVersion.create({
        data: {
          chapterId: chapter.id,
          source: ChapterVersionSource.user,
          content: parts.join('\n\n'),
          changeSummary: dto.changeSummary?.trim() || 'assembled from current scene versions',
        },
      });
      if (dto.activate === true) {
        await scoped.switchCurrentVersion(projectId, chapter, version.id);
      }
      return version;
    });
  }

  async listSummaries(projectId: string, chapterId: string) {
    await this.getChapter(projectId, chapterId);
    return this.prisma.chapterSummary.findMany({ where: { projectId, chapterId, deletedAt: null }, orderBy: latestVersionOrderBy });
  }

  async getSummary(projectId: string, summaryId: string, locking = false) {
    if (locking) {
      if (!this.transactionBound) throw new BadRequestException('source locking requires withClient transaction');
      await this.prisma.$queryRaw(Prisma.sql`SELECT id FROM "ChapterSummary" WHERE id = ${summaryId} AND "projectId" = ${projectId} FOR SHARE`);
    }
    const summary = await this.prisma.chapterSummary.findFirst({ where: { id: summaryId, projectId, deletedAt: null } });
    if (!summary) throw new NotFoundException(`ChapterSummary ${summaryId} not found in project ${projectId}`);
    await this.ensureChapterBoundary(projectId, summary.chapterId);
    return summary;
  }

  async createSummary(projectId: string, chapterId: string, dto: CreateChapterSummaryDto) {
    this.validateSummaryBody(dto, false);
    const chapter = await this.getChapter(projectId, chapterId);
    await this.ensureVersionBoundary(projectId, chapter.id, dto.chapterVersionId, false, 'chapterVersionId');
    return this.prisma.chapterSummary.create({
      data: {
        ...this.normalizeSummaryData(dto),
        projectId,
        chapterId: chapter.id,
        summary: dto.summary.trim(),
        canonStatus: 'draft',
        createdBy: dto.createdBy?.trim() || 'user',
      },
    });
  }

  async createGeneratedSummary(projectId: string, chapterId: string, dto: CreateChapterSummaryDto, draftId: string) {
    this.validateSummaryBody(dto, false);
    const chapter = await this.getChapter(projectId, chapterId);
    let chapterVersionId: string | null = null;
    const requestedVersionId = dto.chapterVersionId?.trim() || chapter.currentVersionId;
    if (requestedVersionId) {
      const existingVersion = await this.prisma.chapterVersion.findFirst({
        where: { id: requestedVersionId, chapterId: chapter.id },
        select: { id: true },
      });
      chapterVersionId = existingVersion?.id ?? null;
    }
    return this.prisma.chapterSummary.create({
      data: {
        ...this.normalizeSummaryData(dto),
        projectId,
        chapterId: chapter.id,
        chapterVersionId,
        summary: dto.summary.trim(),
        canonStatus: 'draft',
        createdBy: dto.createdBy?.trim() || 'ai_draft',
        sourceType: 'generated_draft',
        sourceId: draftId,
      },
    });
  }

  async updateSummary(projectId: string, summaryId: string, dto: UpdateChapterSummaryDto) {
    this.validateSummaryBody(dto, true);
    const summary = await this.getSummary(projectId, summaryId);
    await this.ensureVersionBoundary(projectId, summary.chapterId, dto.chapterVersionId ?? undefined, false, 'chapterVersionId');
    const data = this.normalizeSummaryData(dto);
    assertWritableData(data);
    return this.prisma.chapterSummary.update({ where: { id: summaryId }, data: { ...data, canonStatus: 'draft' } });
  }

  async deleteSummary(projectId: string, summaryId: string) {
    await this.getSummary(projectId, summaryId);
    return this.prisma.chapterSummary.update({ where: { id: summaryId }, data: { deletedAt: new Date() } });
  }

  registerSummaryConfirmedCallback(callback: (projectId: string, chapterId: string) => void | Promise<void>) {
    this.summaryConfirmedCallback = callback;
    return () => {
      if (this.summaryConfirmedCallback === callback) this.summaryConfirmedCallback = undefined;
    };
  }

  async confirmSummary(projectId: string, summaryId: string, options: { extractMemory?: boolean } = {}) {
    await this.getSummary(projectId, summaryId);
    const summary = await this.prisma.chapterSummary.update({ where: { id: summaryId }, data: { canonStatus: 'confirmed' } });
    const callback = this.summaryConfirmedCallback;
    if (options.extractMemory === true && callback) {
      queueMicrotask(() => {
        void Promise.resolve().then(() => callback(projectId, summary.chapterId))
          .catch(() => this.logger.warn(`Memory extraction notification failed for chapter ${summary.chapterId}`));
      });
    }
    return summary;
  }

  async archiveSummary(projectId: string, summaryId: string) {
    await this.getSummary(projectId, summaryId);
    return this.prisma.chapterSummary.update({ where: { id: summaryId }, data: { canonStatus: 'archived' } });
  }

  async restoreSummary(projectId: string, summaryId: string) {
    const summary = await this.prisma.chapterSummary.findFirst({ where: { id: summaryId, projectId } });
    if (!summary) throw new NotFoundException(`ChapterSummary ${summaryId} not found in project ${projectId}`);
    await this.ensureChapterBoundary(projectId, summary.chapterId);
    if (!summary.deletedAt && summary.canonStatus !== 'archived') return summary;
    return this.prisma.chapterSummary.update({ where: { id: summaryId }, data: { deletedAt: null, canonStatus: 'draft' } });
  }

  async rollupSummaryFromScenes(projectId: string, chapterId: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
      await lockChapter(tx, projectId, chapterId, true);
      const scoped = this.withClient(tx);
      const chapter = await scoped.getChapter(projectId, chapterId);
      const scenes = (await scoped.scenes.listChapterScenes(projectId, chapter.id)).filter((scene) => scene.canonStatus !== 'archived');
      if (scenes.length === 0) throw new BadRequestException('cannot roll up chapter summary without scenes');

      const parts: string[] = [];
      const keyEvents: Prisma.InputJsonValue[] = [];
      const characterChanges: Prisma.InputJsonValue[] = [];
      const newFacts: Prisma.InputJsonValue[] = [];
      const sourceSummaryIds: string[] = [];
      const summaries = await scoped.scenes.listConfirmedSummariesForScenes(projectId, chapter.id, scenes.map(scene => scene.id));
      const latest = new Map<string, typeof summaries[number]>();
      for (const summary of summaries) if (!latest.has(summary.sceneId)) latest.set(summary.sceneId, summary);

      for (const scene of scenes) {
        const summary = latest.get(scene.id);
        if (!summary) throw new BadRequestException(`Scene ${this.sceneLabel(scene)} has no confirmed SceneSummary; confirm a scene summary before rolling up`);
        sourceSummaryIds.push(summary.id);
        parts.push(`## ${scene.title?.trim() || `场景 ${scene.orderIndex}`}\n${summary.summary.trim()}`);
        this.appendJsonItems(keyEvents, summary.keyEvents, scene);
        this.appendJsonItems(characterChanges, summary.characterChanges, scene);
        this.appendJsonItems(newFacts, summary.newFacts, scene);
      }

      return tx.chapterSummary.create({
        data: {
          projectId,
          chapterId: chapter.id,
          chapterVersionId: chapter.currentVersionId,
          summary: parts.join('\n\n'),
          keyEvents,
          characterChanges,
          newFacts,
          canonStatus: 'draft',
          createdBy: 'system',
          sourceType: 'sceneSummaryRollup',
          sourceId: sourceSummaryIds.join(','),
        },
      });
    });
  }

  async getProfile(projectId: string, chapterId: string) {
    const chapter = await this.getChapter(projectId, chapterId);
    const [currentVersion, versions, scenes, summaries] = await Promise.all([
      chapter.currentVersionId ? this.prisma.chapterVersion.findFirst({ where: { id: chapter.currentVersionId, chapterId: chapter.id } }) : null,
      this.prisma.chapterVersion.findMany({ where: { chapterId: chapter.id }, orderBy: latestVersionOrderBy }),
      this.scenes.listChapterScenes(projectId, chapter.id),
      this.prisma.chapterSummary.findMany({ where: { projectId, chapterId: chapter.id, deletedAt: null }, orderBy: latestSummaryOrderBy }),
    ]);
    const activeScenes = scenes.filter((scene) => scene.canonStatus !== 'archived');
    const versionIds = activeScenes.flatMap((scene) => scene.currentVersionId ? [scene.currentVersionId] : []);
    const activeVersions = versionIds.length ? await this.scenes.listActiveVersionPointers(projectId, versionIds) : [];
    const validVersionKeys = new Set(activeVersions.map((version) => `${version.chapterId}:${version.sceneId}:${version.id}`));
    const latestSummary = summaries.find(summary => summary.canonStatus === 'confirmed') ?? null;
    const currentSummary = chapter.currentVersionId
      ? summaries.find(summary => summary.canonStatus === 'confirmed' && summary.chapterVersionId === chapter.currentVersionId) ?? null
      : null;

    return {
      chapter,
      currentVersion,
      versions,
      scenes,
      summaries,
      latestSummary,
      latestConfirmedSummary: latestSummary,
      summaryStale: isDerivedRecordStale(
        latestSummary ? { versionId: latestSummary.chapterVersionId, updatedAt: latestSummary.updatedAt } : null, currentVersion,
      ),
      currentSummary: currentSummary ?? latestSummary,
      stats: {
        currentWordCount: currentVersion ? this.countWords(currentVersion.content) : 0,
        versionCount: versions.length,
        sceneCount: scenes.length,
        summaryCount: summaries.length,
      },
      readiness: {
        hasCurrentVersion: Boolean(currentVersion),
        canAssembleFromScenes: activeScenes.length > 0 && activeScenes.every((scene) =>
          Boolean(scene.currentVersionId && validVersionKeys.has(`${chapter.id}:${scene.id}:${scene.currentVersionId}`))),
      },
    };
  }

  private async ensureProject(projectId: string) {
    const project = await this.projects.getActiveProject(projectId, this.prisma);
    if (!project) throw new NotFoundException(`Project ${projectId} not found`);
  }

  private async ensureChapterBoundary(projectId: string, chapterId?: string | null): Promise<ChapterBoundary> {
    assertStringField(chapterId, 'chapterId', true);
    await this.ensureProject(projectId);
    const chapter = await this.prisma.chapter.findFirst({ where: { id: chapterId!.trim(), projectId, deletedAt: null }, select: { id: true, projectId: true, currentVersionId: true, deletedAt: true } });
    if (!chapter) throw new BadRequestException('chapterId must belong to the project');
    return chapter;
  }

  private async ensureVolumeBoundary(projectId: string, volumeId?: string | null) {
    if (volumeId === undefined || volumeId === null) return;
    assertStringField(volumeId, 'volumeId');
    const volume = await this.planning.findActiveVolume(projectId, volumeId.trim(), this.prisma);
    if (!volume) throw new BadRequestException('volumeId must belong to the project');
  }

  private async ensureVersionBoundary(projectId: string, chapterId: string, versionId?: string | null, required = true, field = 'versionId') {
    if (versionId === undefined || versionId === null) {
      if (required) throw new BadRequestException(`${field} is required`);
      return;
    }
    assertStringField(versionId, field, true);
    await this.ensureChapterBoundary(projectId, chapterId);
    const version = await this.prisma.chapterVersion.findFirst({ where: { id: versionId.trim(), chapterId }, select: { id: true } });
    if (!version) throw new BadRequestException(`${field} must belong to the same project and chapter`);
  }

  private validateCreateChapter(dto: CreateChapterDto) {
    validateWrite(dto, writeSchemas.chapter, false);
    assertStringField(dto?.title, 'title', true);
    this.validateOptionalFields(dto);
  }

  private validateUpdateChapter(dto: UpdateChapterDto) {
    validateWrite(dto, writeSchemas.chapter, false);
    assertNonEmptyBody(dto);
    if (dto?.title === null) throw new BadRequestException('title cannot be null');
    assertStringField(dto.title, 'title');
    this.validateOptionalFields(dto);
  }

  private validateOptionalFields(dto: ChapterData) {
    assertStringField(dto?.plannedTitle, 'plannedTitle');
    assertStringField(dto?.goal, 'goal');
    assertStringField(dto?.volumeId, 'volumeId');
    assertNonNegativeInteger(dto?.orderIndex, 'orderIndex');
    if (dto?.status !== undefined) {
      assertStringField(dto.status, 'status');
      if (!chapterStatuses.has(dto.status.trim())) throw new BadRequestException(`status must be one of ${Object.values(ChapterStatus).join(', ')}`);
    }
  }

  private validateVersionBody(dto: ChapterVersionData, requireBody: boolean) {
    validateWrite(dto, writeSchemas.chapterVersion, false);
    if (dto?.content === null) throw new BadRequestException('content cannot be null');
    if (requireBody) assertNonEmptyBody(dto);
    assertStringField(dto?.content, 'content', !requireBody);
    assertStringField(dto?.changeSummary, 'changeSummary');
    if (dto?.source !== undefined) {
      assertStringField(dto.source, 'source');
      if (!chapterVersionSources.has(dto.source.trim())) throw new BadRequestException(`source must be one of ${Object.values(ChapterVersionSource).join(', ')}`);
    }
  }

  private normalizeStatus(status?: string | null): ChapterStatus | undefined {
    if (status === undefined || status === null) return undefined;
    return status.trim() as ChapterStatus;
  }

  private normalizeVersionSource(source?: string | null): ChapterVersionSource | undefined {
    if (source === undefined || source === null) return undefined;
    return source.trim() as ChapterVersionSource;
  }

  private normalizeChapterData(data: ChapterData) {
    return pickAllowedFields(
      data as Record<string, unknown>,
      ['title', 'plannedTitle', 'goal', 'orderIndex', 'volumeId'],
      ['title', 'plannedTitle', 'goal', 'volumeId'],
    );
  }

  private normalizeVersionData(data: ChapterVersionData) {
    return pickAllowedFields(
      data as Record<string, unknown>,
      ['source', 'content', 'changeSummary'],
      ['source', 'content', 'changeSummary'],
    );
  }

  private validateSummaryBody(dto: ChapterSummaryData, requireBody: boolean) {
    validateWrite(dto, writeSchemas.chapterSummary, false);
    if (requireBody) assertNonEmptyBody(dto);
    if (dto?.summary === null) throw new BadRequestException('summary cannot be null');
    assertStringField(dto?.summary, 'summary', !requireBody);
    assertStringField(dto?.chapterVersionId, 'chapterVersionId');
    assertStringField(dto?.createdBy, 'createdBy');
    assertStringField(dto?.sourceType, 'sourceType');
    assertStringField(dto?.sourceId, 'sourceId');
  }

  private normalizeSummaryData(data: ChapterSummaryData) {
    return normalizeNullableJsonFields(
      pickAllowedFields(
        data as Record<string, unknown>,
        ['chapterVersionId', 'summary', 'keyEvents', 'characterChanges', 'newFacts', 'createdBy', 'sourceType', 'sourceId'],
        ['chapterVersionId', 'summary', 'createdBy', 'sourceType', 'sourceId'],
      ),
      'chapterSummary',
    );
  }

  private appendJsonItems(target: Prisma.InputJsonValue[], value: unknown, scene: SceneForAssembly) {
    if (value === undefined || value === null) return;
    const source = { sceneId: scene.id, sceneTitle: scene.title, sceneOrderIndex: scene.orderIndex };
    if (Array.isArray(value)) {
      for (const item of value) target.push({ ...source, value: item as Prisma.InputJsonValue });
      return;
    }
    target.push({ ...source, value: value as Prisma.InputJsonValue });
  }

  private normalizeRequiredId(value: string, field: string) {
    assertStringField(value, field, true);
    return value.trim();
  }

  private sceneLabel(scene: SceneForAssembly) {
    return scene.title?.trim() ? `"${scene.title.trim()}" (${scene.id})` : scene.id;
  }

  private countWords(content: string) {
    const compact = content.replace(/\s+/g, '');
    return compact.length;
  }
}
