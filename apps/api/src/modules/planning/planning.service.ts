import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CanonStatus, ChapterStatus, Prisma, type Volume, type ChapterPlan } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateChapterPlanDto } from './dto/create-chapter-plan.dto';
import { CreateVolumeDto } from './dto/create-volume.dto';
import { ReorderVolumesDto } from './dto/reorder-volumes.dto';
import { UpdateChapterPlanDto } from './dto/update-chapter-plan.dto';
import { UpdateVolumeDto } from './dto/update-volume.dto';
import { normalizeNullableJsonFields, validateWrite, writeSchemas } from '../../common/validation/write-input';
import { lockChapterOrder, lockChapterPlan, lockProject, lockVolumeOrder } from '../../infrastructure/prisma/row-lock';

const orderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];
const planStatuses = new Set(['planned', 'confirmed', 'archived']);
type VolumeData = CreateVolumeDto | UpdateVolumeDto;
type ChapterPlanData = CreateChapterPlanDto | UpdateChapterPlanDto;
type BoundaryChapter = { id: string; projectId: string; volumeId: string | null; orderIndex: number };

type ChapterPlanBoundary = {
  id: string;
  projectId: string;
  volumeId: string | null;
  chapterId: string | null;
  title: string | null;
  goal: string | null;
  outline: string | null;
  pov: string | null;
  orderIndex: number;
  status: string;
  canonStatus: CanonStatus;
};

function assertNonEmptyBody(dto: object | undefined) {
  if (!dto || Object.keys(dto).length === 0) throw new BadRequestException('request body cannot be empty');
}

function assertWritableData(data: Record<string, unknown>) {
  if (Object.keys(data).length === 0) throw new BadRequestException('request body must include at least one writable field');
}

function assertNoControlledFields(data: Record<string, unknown>, fields: string[]) {
  const controlled = fields.filter((field) => Object.prototype.hasOwnProperty.call(data, field));
  if (controlled.length > 0) throw new BadRequestException(`controlled fields are not writable: ${controlled.join(', ')}`);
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
export class PlanningService {
  constructor(private readonly prisma: PrismaService) {}

  withClient(client: unknown) {
    return new PlanningService(client as PrismaService);
  }

  findActiveVolume(projectId: string, volumeId: string, client: Prisma.TransactionClient = this.prisma) {
    return client.volume.findFirst({ where: { id: volumeId, projectId, deletedAt: null } });
  }

  findActiveChapterPlan(projectId: string, planId: string, client: Prisma.TransactionClient = this.prisma) {
    return client.chapterPlan.findFirst({ where: { id: planId, projectId, deletedAt: null } });
  }

  unlinkDeletedChapter(projectId: string, chapterId: string, client: Prisma.TransactionClient = this.prisma) {
    return client.chapterPlan.updateMany({ where: { projectId, chapterId, deletedAt: null }, data: { chapterId: null } });
  }

  syncLinkedChapterVolume(projectId: string, chapterId: string, volumeId: string | null, client: Prisma.TransactionClient = this.prisma) {
    return client.chapterPlan.updateMany({ where: { projectId, chapterId, deletedAt: null }, data: { volumeId } });
  }

  async findChapterPlanningProfile(projectId: string, chapterId: string, volumeId: string | null) {
    const [row] = await this.prisma.$queryRaw<Array<{ volume: Volume | null; chapterPlan: ChapterPlan | null }>>(Prisma.sql`
      SELECT
        (SELECT to_jsonb(v) FROM "Volume" v WHERE v.id = ${volumeId} AND v."projectId" = ${projectId} AND v."deletedAt" IS NULL) AS volume,
        (SELECT to_jsonb(p) FROM "ChapterPlan" p
         WHERE p."projectId" = ${projectId} AND p."chapterId" = ${chapterId} AND p."deletedAt" IS NULL
           AND p.status <> 'archived' AND p."canonStatus" IN ('confirmed', 'draft')
         ORDER BY CASE WHEN p."canonStatus" = 'confirmed' THEN 0 ELSE 1 END, p."createdAt" DESC LIMIT 1) AS "chapterPlan"
    `);
    for (const record of [row.volume, row.chapterPlan]) {
      if (record) {
        for (const key of ['createdAt', 'updatedAt', 'deletedAt'] as const) {
          const value = record[key];
          if (value) record[key] = new Date(typeof value === 'string' ? `${value}Z` : value);
        }
      }
    }
    return row;
  }

  listVolumesForContext(projectId: string) {
    return this.prisma.volume.findMany({ where: { projectId, deletedAt: null }, orderBy });
  }

  async listEarlierVolumeSummariesForContext(projectId: string, currentVolumeOrderIndex?: number | null) {
    // Without a current volume boundary no volume can be proven to be earlier.
    if (currentVolumeOrderIndex == null) return [];
    if (!Number.isSafeInteger(currentVolumeOrderIndex) || currentVolumeOrderIndex < 0) {
      throw new BadRequestException('currentVolumeOrderIndex must be a non-negative safe integer');
    }
    if (currentVolumeOrderIndex === 0) return [];
    const rows = await this.prisma.volume.findMany({
      where: {
        projectId, deletedAt: null, orderIndex: { lt: currentVolumeOrderIndex },
        OR: [{ status: null }, { status: { not: 'archived' } }],
        summary: { not: null },
      },
      select: { id: true, orderIndex: true, title: true, summary: true },
      orderBy: [{ orderIndex: 'asc' }, { id: 'asc' }],
    });
    return rows.filter((row) => typeof row.summary === 'string' && row.summary.trim().length > 0);
  }

  listChapterPlansForContext(
    projectId: string,
    options: { volumeId?: string | null; unassignedOnly?: boolean; limit?: number } = {},
  ) {
    const where: Prisma.ChapterPlanWhereInput = {
      projectId,
      deletedAt: null,
      status: { not: 'archived' },
      canonStatus: { not: CanonStatus.archived },
      ...(options.unassignedOnly
        ? { volumeId: null }
        : options.volumeId !== undefined
          ? { volumeId: options.volumeId }
          : {}),
    };
    return this.prisma.chapterPlan.findMany({
      where,
      orderBy,
      ...(options.limit ? { take: options.limit } : {}),
    });
  }

  async getNextVolumeOrderIndex(projectId: string) {
    const latest = await this.prisma.volume.findFirst({
      where: { projectId, deletedAt: null },
      orderBy: [{ orderIndex: 'desc' }, { createdAt: 'desc' }],
      select: { orderIndex: true },
    });
    return (latest?.orderIndex ?? -1) + 1;
  }

  async getNextChapterPlanOrderIndex(projectId: string, volumeId: string | null) {
    const latest = await this.prisma.chapterPlan.findFirst({
      where: { projectId, volumeId, deletedAt: null },
      orderBy: [{ orderIndex: 'desc' }, { createdAt: 'desc' }],
      select: { orderIndex: true },
    });
    return (latest?.orderIndex ?? -1) + 1;
  }

  async createGeneratedVolume(projectId: string, dto: CreateVolumeDto) {
    this.validateVolumeBody(dto, false);
    await this.ensureProject(projectId);
    const orderIndex = dto.orderIndex ?? (await this.getNextVolumeOrderIndex(projectId));
    return this.prisma.volume.create({
      data: {
        ...this.normalizeVolumeData(dto),
        projectId,
        title: dto.title!.trim(),
        orderIndex,
      },
    });
  }

  async createGeneratedVolumes(projectId: string, inputs: CreateVolumeDto[]) {
    for (const input of inputs) this.validateVolumeBody(input, false);
    await this.ensureProject(projectId);
    const existing = await this.listVolumesForContext(projectId);
    let nextOrderIndex = existing.reduce((next, volume) => Math.max(next, volume.orderIndex + 1), 0);
    const results = [];
    for (const input of inputs) {
      results.push(await this.prisma.volume.create({
        data: {
          ...this.normalizeVolumeData(input), projectId, title: input.title!.trim(),
          orderIndex: input.orderIndex ?? nextOrderIndex++,
        },
      }));
    }
    return results;
  }

  async createGeneratedChapterPlan(projectId: string, dto: CreateChapterPlanDto, draftId: string) {
    this.validatePlanBody(dto, false);
    await this.ensureProject(projectId);
    const volumeId = this.normalizeNullableId(dto.volumeId);
    await this.ensureVolumeBoundary(projectId, volumeId);
    const orderIndex = dto.orderIndex ?? (await this.getNextChapterPlanOrderIndex(projectId, volumeId));
    return this.prisma.chapterPlan.create({
      data: {
        ...this.normalizePlanData(dto),
        projectId,
        volumeId,
        chapterId: null,
        orderIndex,
        status: 'planned',
        canonStatus: CanonStatus.draft,
        sourceType: 'generated_draft',
        sourceId: draftId,
      },
    });
  }

  async applyGeneratedChapterPlanUpdate(
    projectId: string,
    planId: string,
    dto: Pick<UpdateChapterPlanDto, 'title' | 'goal' | 'outline' | 'pov' | 'constraints'>,
    draftId: string,
  ) {
    this.validatePlanBody(dto, true);
    const plan = await this.getPlanBoundary(projectId, planId, false);
    if (plan.status === 'archived' || plan.canonStatus === CanonStatus.archived) {
      throw new BadRequestException('archived chapter plan cannot be updated by AI draft');
    }
    const allowed = normalizeNullableJsonFields(
      pickAllowedFields(
        dto as Record<string, unknown>,
        ['title', 'goal', 'outline', 'pov', 'constraints'],
        ['title', 'goal', 'outline', 'pov'],
      ),
      'chapterPlan',
    );
    assertWritableData(allowed);
    return this.prisma.chapterPlan.update({
      where: { id: planId },
      data: {
        ...allowed,
        sourceType: 'generated_draft',
        sourceId: draftId,
      },
    });
  }

  async findChapterPlanForContext(projectId: string, chapterId: string) {
    const where = { projectId, chapterId, deletedAt: null, status: { not: 'archived' } } as const;
    const orderBy = { createdAt: 'desc' } as const;
    const confirmed = await this.prisma.chapterPlan.findFirst({ where: { ...where, canonStatus: 'confirmed' }, orderBy });
    if (confirmed) return confirmed;
    return this.prisma.chapterPlan.findFirst({ where: { ...where, canonStatus: 'draft' }, orderBy });
  }

  async listVolumes(projectId: string) {
    await this.ensureProject(projectId);
    return this.prisma.volume.findMany({ where: { projectId, deletedAt: null }, orderBy });
  }

  async createVolume(projectId: string, dto: CreateVolumeDto) {
    this.validateVolumeBody(dto, false);
    return this.prisma.$transaction(async (tx) => {
      await lockVolumeOrder(tx, projectId);
      await lockProject(tx, projectId);
      const scoped = this.withClient(tx);
      await scoped.ensureProject(projectId);
      const orderIndex = dto.orderIndex ?? (await scoped.getNextVolumeOrderIndex(projectId));
      return tx.volume.create({ data: { ...this.normalizeVolumeData(dto), projectId, title: dto.title!.trim(), orderIndex } });
    });
  }

  async getVolume(projectId: string, volumeId: string) {
    await this.ensureProject(projectId);
    const volume = await this.prisma.volume.findFirst({ where: { id: volumeId, projectId, deletedAt: null } });
    if (!volume) throw new NotFoundException(`Volume ${volumeId} not found in project ${projectId}`);
    return volume;
  }

  async updateVolume(projectId: string, volumeId: string, dto: UpdateVolumeDto) {
    assertNoControlledFields(dto as Record<string, unknown>, ['id', 'projectId', 'createdAt', 'updatedAt', 'deletedAt', 'chapterPlans', 'chapters']);
    this.validateVolumeBody(dto, true);
    await this.getVolume(projectId, volumeId);
    const data = this.normalizeVolumeData(dto);
    assertWritableData(data);
    return this.prisma.volume.update({ where: { id: volumeId }, data });
  }

  async deleteVolume(projectId: string, volumeId: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockVolumeOrder(tx, projectId);
      await lockProject(tx, projectId);
      await this.withClient(tx).getVolume(projectId, volumeId);
      await tx.chapter.updateMany({ where: { projectId, volumeId, deletedAt: null }, data: { volumeId: null } });
      await tx.chapterPlan.updateMany({ where: { projectId, volumeId, deletedAt: null }, data: { volumeId: null } });
      return tx.volume.update({ where: { id: volumeId }, data: { deletedAt: new Date(), status: 'archived' } });
    });
  }

  async reorderVolumes(projectId: string, dto: ReorderVolumesDto) {
    const volumeIds = this.normalizeIds(dto?.volumeIds, 'volumeIds');
    return this.prisma.$transaction(async (tx) => {
      await lockVolumeOrder(tx, projectId);
      await lockProject(tx, projectId);
      const scoped = this.withClient(tx);
      await scoped.ensureProject(projectId);
      const volumes = await tx.volume.findMany({ where: { projectId, deletedAt: null }, select: { id: true } });
      if (volumes.length !== volumeIds.length) throw new BadRequestException('volumeIds must include every non-deleted volume in the project');
      const projectVolumeIds = new Set(volumes.map((volume) => volume.id));
      if (volumeIds.some((id) => !projectVolumeIds.has(id))) throw new BadRequestException('all volumeIds must belong to the project and not be deleted');
      await Promise.all(volumeIds.map((id, index) => tx.volume.update({ where: { id }, data: { orderIndex: index } })));
      return scoped.listVolumes(projectId);
    });
  }

  async listChapterPlans(projectId: string, query: { volumeId?: string; status?: string; includeArchived?: string; unassigned?: string } = {}) {
    await this.ensureProject(projectId);
    const where: Record<string, unknown> = { projectId, deletedAt: null };
    if (query.unassigned === 'true') {
      where.volumeId = null;
    } else if (query.volumeId) {
      assertStringField(query.volumeId, 'volumeId');
      await this.ensureVolumeBoundary(projectId, query.volumeId);
      where.volumeId = query.volumeId.trim();
    }
    if (query.status) {
      assertStringField(query.status, 'status');
      const status = query.status.trim();
      if (!planStatuses.has(status)) throw new BadRequestException('status must be one of planned, confirmed, archived');
      where.status = status;
    } else if (query.includeArchived !== 'true') {
      where.status = { not: 'archived' };
    }
    return this.prisma.chapterPlan.findMany({ where, orderBy });
  }

  async createChapterPlan(projectId: string, dto: CreateChapterPlanDto) {
    this.validatePlanBody(dto, false);
    const status = dto.status?.trim() ?? 'planned';
    if (status === 'confirmed') throw new BadRequestException('chapter plan must be confirmed via confirm endpoint');
    await this.ensureProject(projectId);
    const volumeId = this.normalizeNullableId(dto.volumeId);
    const chapterId = this.normalizeNullableId(dto.chapterId);
    await this.ensurePlanningBoundary(projectId, volumeId, chapterId);
    const orderIndex = dto.orderIndex ?? (await this.getNextChapterPlanOrderIndex(projectId, volumeId));
    return this.prisma.chapterPlan.create({
      data: {
        ...this.normalizePlanData(dto),
        projectId,
        volumeId,
        chapterId,
        orderIndex,
        status,
        canonStatus: status === 'archived' ? CanonStatus.archived : CanonStatus.draft,
      },
    });
  }

  async getChapterPlan(projectId: string, planId: string) {
    await this.ensureProject(projectId);
    const plan = await this.prisma.chapterPlan.findFirst({ where: { id: planId, projectId, deletedAt: null } });
    if (!plan) throw new NotFoundException(`ChapterPlan ${planId} not found in project ${projectId}`);
    return plan;
  }

  async updateChapterPlan(projectId: string, planId: string, dto: UpdateChapterPlanDto) {
    assertNoControlledFields(dto as Record<string, unknown>, ['id', 'projectId', 'chapterId', 'canonStatus', 'createdAt', 'updatedAt', 'deletedAt', 'project', 'volume', 'chapter', 'scenePlans']);
    this.validatePlanBody(dto, true);
    if (dto.status?.trim() === 'confirmed') throw new BadRequestException('chapter plan must be confirmed via confirm endpoint');
    const plan = await this.getPlanBoundary(projectId, planId, false);
    const nextVolumeId = Object.prototype.hasOwnProperty.call(dto, 'volumeId') ? this.normalizeNullableId(dto.volumeId) : plan.volumeId;
    await this.ensurePlanningBoundary(projectId, nextVolumeId, plan.chapterId);
    const data = this.normalizePlanData(dto);
    if (dto.status?.trim() === 'archived') data.canonStatus = CanonStatus.archived;
    else if (dto.status !== undefined) data.canonStatus = CanonStatus.draft;
    if (Object.prototype.hasOwnProperty.call(dto, 'volumeId')) data.volumeId = nextVolumeId;
    assertWritableData(data);
    return this.prisma.chapterPlan.update({ where: { id: planId }, data });
  }

  async deleteChapterPlan(projectId: string, planId: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockChapterPlan(tx, projectId, planId);
      await this.withClient(tx).getChapterPlan(projectId, planId);
      await tx.scenePlan.updateMany({ where: { projectId, chapterPlanId: planId, deletedAt: null }, data: { chapterPlanId: null } });
      return tx.chapterPlan.update({ where: { id: planId }, data: { deletedAt: new Date(), status: 'archived', canonStatus: CanonStatus.archived } });
    });
  }

  async confirmChapterPlan(projectId: string, planId: string) {
    await this.getChapterPlan(projectId, planId);
    return this.prisma.chapterPlan.update({ where: { id: planId }, data: { status: 'confirmed', canonStatus: CanonStatus.confirmed } });
  }

  async archiveChapterPlan(projectId: string, planId: string) {
    await this.getChapterPlan(projectId, planId);
    return this.prisma.chapterPlan.update({ where: { id: planId }, data: { status: 'archived', canonStatus: CanonStatus.archived } });
  }

  async restoreChapterPlan(projectId: string, planId: string) {
    await this.ensureProject(projectId);
    const plan = await this.prisma.chapterPlan.findFirst({ where: { id: planId, projectId } });
    if (!plan) throw new NotFoundException(`ChapterPlan ${planId} not found in project ${projectId}`);
    await this.ensurePlanningBoundary(projectId, plan.volumeId, plan.chapterId);
    if (!plan.deletedAt && plan.status !== 'archived' && plan.canonStatus !== CanonStatus.archived) return plan;
    return this.prisma.chapterPlan.update({ where: { id: planId }, data: { deletedAt: null, status: 'planned', canonStatus: CanonStatus.draft } });
  }

  async createChapterFromPlan(projectId: string, planId: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockChapterOrder(tx, projectId);
      await lockProject(tx, projectId);
      await lockChapterPlan(tx, projectId, planId);
      const scoped = new PlanningService(tx as unknown as PrismaService);
      const plan = await scoped.getPlanBoundary(projectId, planId, false);
      if (plan.status === 'archived' || plan.canonStatus === CanonStatus.archived) throw new BadRequestException('archived chapter plan cannot create a chapter');
      if (plan.chapterId) throw new BadRequestException('chapter plan is already linked to a chapter');
      await scoped.ensurePlanningBoundary(projectId, plan.volumeId, null);
      const nextOrderIndex = await scoped.nextChapterOrderIndex(projectId);
      const title = plan.title?.trim() || `章节计划 #${plan.orderIndex}`;
      const chapter = await tx.chapter.create({
        data: {
          projectId,
          volumeId: plan.volumeId,
          title,
          plannedTitle: plan.title,
          goal: plan.goal,
          summary: plan.outline,
          orderIndex: nextOrderIndex,
          status: ChapterStatus.draft,
        },
      });
      await tx.chapterPlan.update({ where: { id: planId }, data: { chapterId: chapter.id, status: 'confirmed', canonStatus: CanonStatus.confirmed } });
      return chapter;
    });
  }

  private async ensureProject(projectId: string) {
    const project = await this.prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true } });
    if (!project) throw new NotFoundException(`Project ${projectId} not found`);
  }

  private async ensureVolumeBoundary(projectId: string, volumeId?: string | null) {
    if (volumeId === undefined || volumeId === null) return;
    assertStringField(volumeId, 'volumeId');
    const volume = await this.prisma.volume.findFirst({ where: { id: volumeId.trim(), projectId, deletedAt: null }, select: { id: true } });
    if (!volume) throw new BadRequestException('volumeId must belong to the project');
  }

  private async ensureChapterBoundary(projectId: string, chapterId?: string | null): Promise<BoundaryChapter | null> {
    if (chapterId === undefined || chapterId === null) return null;
    assertStringField(chapterId, 'chapterId');
    const chapter = await this.prisma.chapter.findFirst({ where: { id: chapterId.trim(), projectId, deletedAt: null }, select: { id: true, projectId: true, volumeId: true, orderIndex: true } });
    if (!chapter) throw new BadRequestException('chapterId must belong to the project');
    return chapter;
  }

  private async ensurePlanningBoundary(projectId: string, volumeId?: string | null, chapterId?: string | null) {
    await this.ensureVolumeBoundary(projectId, volumeId);
    const chapter = await this.ensureChapterBoundary(projectId, chapterId);
    if (chapter && volumeId !== undefined && volumeId !== null && chapter.volumeId !== volumeId) {
      throw new BadRequestException('volumeId must match the linked chapter volume');
    }
  }

  private async getPlanBoundary(projectId: string, planId: string, includeDeleted: boolean): Promise<ChapterPlanBoundary> {
    await this.ensureProject(projectId);
    const plan = await this.prisma.chapterPlan.findFirst({
      where: { id: planId, projectId, ...(includeDeleted ? {} : { deletedAt: null }) },
      select: { id: true, projectId: true, volumeId: true, chapterId: true, title: true, goal: true, outline: true, pov: true, orderIndex: true, status: true, canonStatus: true },
    });
    if (!plan) throw new NotFoundException(`ChapterPlan ${planId} not found in project ${projectId}`);
    return plan;
  }

  private async nextChapterOrderIndex(projectId: string) {
    const latest = await this.prisma.chapter.findFirst({
      where: { projectId, deletedAt: null },
      orderBy: [{ orderIndex: 'desc' }, { createdAt: 'desc' }],
      select: { orderIndex: true },
    });
    return (latest?.orderIndex ?? -1) + 1;
  }

  private normalizeIds(ids: string[] | undefined, field: string) {
    if (!Array.isArray(ids) || ids.length === 0) throw new BadRequestException(`${field} is required`);
    const normalized = ids.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean);
    if (normalized.length !== ids.length) throw new BadRequestException(`${field} cannot contain empty values`);
    if (new Set(normalized).size !== normalized.length) throw new BadRequestException(`${field} cannot contain duplicates`);
    return normalized;
  }

  private validateVolumeBody(dto: VolumeData, requireBody: boolean) {
    validateWrite(dto, writeSchemas.volume);
    if (requireBody) assertNonEmptyBody(dto);
    if (dto?.title === null) throw new BadRequestException('title cannot be null');
    assertStringField(dto?.title, 'title', !requireBody);
    assertStringField(dto?.summary, 'summary');
    assertStringField(dto?.goal, 'goal');
    assertStringField(dto?.status, 'status');
    assertNonNegativeInteger(dto?.orderIndex, 'orderIndex');
  }

  private validatePlanBody(dto: ChapterPlanData, requireBody: boolean) {
    validateWrite(dto, writeSchemas.chapterPlan);
    if (requireBody) assertNonEmptyBody(dto);
    assertStringField(dto?.volumeId, 'volumeId');
    if ('chapterId' in dto) assertStringField((dto as CreateChapterPlanDto).chapterId, 'chapterId');
    assertStringField(dto?.title, 'title');
    assertStringField(dto?.goal, 'goal');
    assertStringField(dto?.outline, 'outline');
    assertStringField(dto?.pov, 'pov');
    assertStringField(dto?.sourceType, 'sourceType');
    assertStringField(dto?.sourceId, 'sourceId');
    assertNonNegativeInteger(dto?.orderIndex, 'orderIndex');
    if (dto?.status !== undefined) {
      assertStringField(dto.status, 'status');
      if (!planStatuses.has(dto.status.trim())) throw new BadRequestException('status must be one of planned, confirmed, archived');
    }
  }

  private normalizeVolumeData(data: VolumeData) {
    return pickAllowedFields(data as Record<string, unknown>, ['title', 'summary', 'goal', 'status', 'orderIndex'], ['title', 'summary', 'goal', 'status']);
  }

  private normalizePlanData(data: ChapterPlanData) {
    const output = pickAllowedFields(
      data as Record<string, unknown>,
      ['title', 'goal', 'outline', 'pov', 'constraints', 'orderIndex', 'status', 'sourceType', 'sourceId'],
      ['title', 'goal', 'outline', 'pov', 'status', 'sourceType', 'sourceId'],
    );
    return normalizeNullableJsonFields(output, 'chapterPlan');
  }

  private normalizeNullableId(value: string | null | undefined) {
    if (value === undefined || value === null) return null;
    return value.trim();
  }
}
