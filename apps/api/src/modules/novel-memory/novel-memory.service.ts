import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { MemoryEntryStatus, MemoryEntryType, MemoryTrustState, Prisma } from '@prisma/client';
import type { MemoryEntry } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { lockChapter, lockChapterOrder, lockProject } from '../../infrastructure/prisma/row-lock';
import { fields, toPrismaNullableJson, validateWrite, writeSchemas } from '../../common/validation/write-input';
import { CreateMemoryEntryDto, MemoryEntityLinkDto } from './dto/create-memory-entry.dto';
import { MemoryEntryActionDto, UpdateMemoryEntryDto } from './dto/update-memory-entry.dto';
import { ListMemoryEntriesDto } from './dto/list-memory-entries.dto';

const types = new Set<string>(Object.values(MemoryEntryType));
const statuses = new Set<string>(Object.values(MemoryEntryStatus));
const trusts = new Set<string>(Object.values(MemoryTrustState));
const entityModels = {
  character: 'character', location: 'location', faction: 'faction', species: 'species',
  world_rule: 'worldRule', story_item: 'storyItem', ability: 'ability',
} as const;
const entryInclude = { entityLinks: { orderBy: [{ entityType: 'asc' as const }, { entityId: 'asc' as const }, { role: 'asc' as const }] } };
const threadOrder: Prisma.MemoryEntryOrderByWithRelationInput[] = [
  { payoffHintChapterOrder: { sort: 'asc', nulls: 'last' } }, { importance: 'desc' }, { id: 'asc' },
];
const listOrder: Prisma.MemoryEntryOrderByWithRelationInput[] = [{ importance: 'desc' }, { id: 'asc' }];

function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(`${field} must be a non-empty string`);
  return value.trim();
}

function enumValue(value: unknown, allowed: Set<string>, field: string): void {
  if (typeof value !== 'string' || !allowed.has(value)) throw new BadRequestException(`${field} is invalid`);
}

function chapterOrder(value: unknown, field: string): void {
  if (value !== null && value !== undefined &&
      (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 2147483647)) {
    throw new BadRequestException(`${field} must be a non-negative integer or null`);
  }
}

function metadataObject(value: Prisma.JsonValue | null): Prisma.JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function assertJson(value: unknown, ancestors = new Set<object>()): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (typeof value !== 'object' || !value || ancestors.has(value) ||
      (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new BadRequestException('memory JSON must contain only JSON values');
  }
  ancestors.add(value);
  for (const item of Array.isArray(value) ? value : Object.values(value)) assertJson(item, ancestors);
  ancestors.delete(value);
}

@Injectable()
export class NovelMemoryService {
  private transactionBound = false;

  constructor(private readonly prisma: PrismaService) {}

  /** All validation, locks and writes use this client; a caller-owned transaction is never nested. */
  withClient(client: Prisma.TransactionClient): NovelMemoryService {
    const scoped = new NovelMemoryService(client as PrismaService);
    scoped.transactionBound = true;
    return scoped;
  }

  private transaction<T>(operation: (service: NovelMemoryService) => Promise<T>): Promise<T> {
    return this.transactionBound ? operation(this) : this.prisma.$transaction(client => operation(this.withClient(client)));
  }

  private async ensureProject(projectId: string) {
    requiredText(projectId, 'projectId');
    const project = await this.prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true } });
    if (!project) throw new NotFoundException(`Project ${projectId} not found`);
  }

  private async lockScope(projectId: string, entryId?: string) {
    // Share the project's deletion boundary, then lock the entry before inspecting pinned/state.
    await lockProject(this.prisma, projectId);
    await this.ensureProject(projectId);
    if (entryId !== undefined) {
      requiredText(entryId, 'entryId');
      await this.prisma.$queryRaw(Prisma.sql`
        SELECT id FROM "MemoryEntry" WHERE id = ${entryId} AND "projectId" = ${projectId} FOR UPDATE
      `);
    }
  }

  async getEntry(projectId: string, entryId: string) {
    await this.ensureProject(projectId);
    requiredText(entryId, 'entryId');
    const entry = await this.prisma.memoryEntry.findFirst({
      where: { id: entryId, projectId, deletedAt: null }, include: entryInclude,
    });
    if (!entry) throw new NotFoundException(`MemoryEntry ${entryId} not found in project ${projectId}`);
    return entry;
  }

  private validateInput(dto: CreateMemoryEntryDto | UpdateMemoryEntryDto, create: boolean) {
    if (dto?.metadata !== undefined) assertJson(dto.metadata);
    if (dto?.entityLinks !== undefined) assertJson(dto.entityLinks);
    validateWrite(dto, create ? writeSchemas.memoryEntry : writeSchemas.memoryEntryUpdate);
    if (create || dto.title !== undefined) requiredText(dto.title, 'title');
    if (create || dto.content !== undefined) requiredText(dto.content, 'content');
    if (create || dto.type !== undefined) enumValue(dto.type, types, 'type');
    if (dto.status !== undefined) enumValue(dto.status, statuses, 'status');
    if (dto.trustState !== undefined) enumValue(dto.trustState, trusts, 'trustState');
    if (dto.readerKnows !== undefined && dto.readerKnows !== null && typeof dto.readerKnows !== 'boolean') {
      throw new BadRequestException('readerKnows must be boolean or null');
    }
    if (dto.importance !== undefined && (dto.importance < 1 || dto.importance > 5)) throw new BadRequestException('importance must be between 1 and 5');
    chapterOrder(dto.originChapterOrder, 'originChapterOrder');
    chapterOrder(dto.payoffHintChapterOrder, 'payoffHintChapterOrder');
    for (const field of ['originChapterId', 'originSceneId', 'lastChapterId', 'sourceType', 'sourceId'] as const) {
      if (dto[field] !== undefined && dto[field] !== null) requiredText(dto[field], field);
    }
    if (dto.entityLinks !== undefined) {
      if (!Array.isArray(dto.entityLinks)) throw new BadRequestException('entityLinks must be an array');
      for (const link of dto.entityLinks) {
        validateWrite(link, fields('entityType entityId role', { entityType: 'nonNullString', entityId: 'nonNullString', role: 'nonNullString' }));
        requiredText(link.entityId, 'entityId');
        if (!Object.prototype.hasOwnProperty.call(entityModels, link.entityType)) throw new BadRequestException('entityType is invalid');
        if (link.role !== 'about' && link.role !== 'knows') throw new BadRequestException('entity role is invalid');
      }
    }
    if (!create && !Object.entries(dto).some(([key, value]) => key !== 'allowPinnedOverride' && value !== undefined)) {
      throw new BadRequestException('request body must include at least one writable field');
    }
  }

  private assertPinned(entry: MemoryEntry, dto: MemoryEntryActionDto) {
    if (entry.trustState === 'pinned' && dto.allowPinnedOverride !== true) {
      throw new ConflictException('Pinned memory requires allowPinnedOverride: true');
    }
  }

  private async chapter(projectId: string, chapterId: string) {
    const chapter = await this.prisma.chapter.findFirst({ where: { id: chapterId, projectId, deletedAt: null } });
    if (!chapter) throw new NotFoundException(`Chapter ${chapterId} not found in project ${projectId}`);
    return chapter;
  }

  private async normalizedData(projectId: string, dto: CreateMemoryEntryDto | UpdateMemoryEntryDto, existing?: MemoryEntry) {
    const data: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(dto)) {
      if (value === undefined || key === 'allowPinnedOverride' || key === 'entityLinks') continue;
      data[key] = typeof value === 'string' ? value.trim() : value;
    }
    const type = dto.type ?? existing!.type;
    if (type !== 'secret') data.readerKnows = null;
    if (type !== 'thread') data.payoffHintChapterOrder = null;
    const originChapterId = data.originChapterId === undefined ? existing?.originChapterId : data.originChapterId;
    const originSceneId = data.originSceneId === undefined ? existing?.originSceneId : data.originSceneId;
    if (originChapterId) {
      const chapter = await this.chapter(projectId, originChapterId as string);
      if (dto.originChapterOrder !== undefined && dto.originChapterOrder !== null && dto.originChapterOrder !== chapter.orderIndex) {
        throw new BadRequestException('originChapterOrder must equal the chapter orderIndex');
      }
      data.originChapterOrder = chapter.orderIndex;
    } else if (dto.originChapterId === null) {
      data.originChapterOrder = null;
    } else if (!originChapterId && dto.originChapterOrder != null) {
      throw new BadRequestException('originChapterOrder requires originChapterId');
    }
    if (originSceneId) {
      const scene = await this.prisma.scene.findFirst({ where: { id: originSceneId as string, projectId, deletedAt: null } });
      if (!scene) throw new NotFoundException(`Scene ${originSceneId} not found in project ${projectId}`);
      await this.chapter(projectId, scene.chapterId);
      if (!originChapterId || scene.chapterId !== originChapterId) {
        throw new BadRequestException('originSceneId requires its corresponding originChapterId');
      }
    }
    const lastChapterId = data.lastChapterId === undefined ? existing?.lastChapterId : data.lastChapterId;
    if (lastChapterId) await this.chapter(projectId, lastChapterId as string);
    if (dto.metadata !== undefined) {
      data.metadata = toPrismaNullableJson(dto.metadata === null ? null : { ...metadataObject(existing?.metadata ?? null), ...dto.metadata });
    }
    return data;
  }

  private async validatedLinks(projectId: string, type: string, links: MemoryEntityLinkDto[]) {
    const unique = new Map<string, MemoryEntityLinkDto>();
    for (const input of links) {
      const link = { ...input, entityId: input.entityId.trim() };
      if (link.role === 'knows' && type !== 'secret') throw new BadRequestException('knows is only valid for secret memories');
      unique.set(JSON.stringify([projectId, link.entityType, link.entityId, link.role]), link);
    }
    for (const [entityType, model] of Object.entries(entityModels)) {
      const ids = [...new Set([...unique.values()].filter(link => link.entityType === entityType).map(link => link.entityId))];
      if (!ids.length) continue;
      // These scope checks are local domain validation; no other business service is imported.
      const scope = { where: { projectId, deletedAt: null, id: { in: ids } }, select: { id: true } } as const;
      const found = model === 'character' ? await this.prisma.character.findMany(scope)
        : model === 'location' ? await this.prisma.location.findMany(scope)
        : model === 'faction' ? await this.prisma.faction.findMany(scope)
        : model === 'species' ? await this.prisma.species.findMany(scope)
        : model === 'worldRule' ? await this.prisma.worldRule.findMany(scope)
        : model === 'storyItem' ? await this.prisma.storyItem.findMany(scope)
        : await this.prisma.ability.findMany(scope);
      if (found.length !== ids.length) throw new NotFoundException(`Linked ${entityType} not found in project ${projectId}`);
    }
    return [...unique.values()];
  }

  private async writeLinks(projectId: string, memoryEntryId: string, links: MemoryEntityLinkDto[]) {
    if (!links.length) return;
    await this.prisma.memoryEntityLink.createMany({
      data: links.map(link => ({ projectId, memoryEntryId, entityType: link.entityType, entityId: link.entityId, role: link.role as 'about' | 'knows' })),
    });
  }

  async createEntry(projectId: string, dto: CreateMemoryEntryDto) {
    this.validateInput(dto, true);
    return this.transaction(async service => {
      await lockChapterOrder(service.prisma, projectId);
      await service.lockScope(projectId);
      const data = await service.normalizedData(projectId, dto);
      const links = await service.validatedLinks(projectId, dto.type, dto.entityLinks ?? []);
      const entry = await service.prisma.memoryEntry.create({
        data: {
          ...data, projectId, type: dto.type as MemoryEntryType, title: dto.title.trim(), content: dto.content.trim(),
          status: (dto.status ?? 'active') as MemoryEntryStatus, trustState: (dto.trustState ?? 'confirmed') as MemoryTrustState,
          importance: dto.importance ?? 3, sourceType: dto.sourceType === undefined ? 'manual' : dto.sourceType,
        },
      });
      await service.writeLinks(projectId, entry.id, links);
      return service.getEntry(projectId, entry.id);
    });
  }

  async updateEntry(projectId: string, entryId: string, dto: UpdateMemoryEntryDto) {
    this.validateInput(dto, false);
    return this.transaction(async service => {
      await lockChapterOrder(service.prisma, projectId);
      await service.lockScope(projectId, entryId);
      const existing = await service.getEntry(projectId, entryId);
      service.assertPinned(existing, dto);
      if (existing.supersededById && dto.status === 'active') throw new ConflictException('Superseded memory cannot be reopened');
      const data = await service.normalizedData(projectId, dto, existing);
      const links = dto.entityLinks === undefined ? undefined : await service.validatedLinks(projectId, dto.type ?? existing.type, dto.entityLinks);
      await service.prisma.memoryEntry.update({ where: { id: entryId }, data });
      if (links !== undefined) {
        await service.prisma.memoryEntityLink.deleteMany({ where: { projectId, memoryEntryId: entryId } });
        await service.writeLinks(projectId, entryId, links);
      } else if (dto.type !== undefined && dto.type !== 'secret') {
        await service.prisma.memoryEntityLink.deleteMany({ where: { projectId, memoryEntryId: entryId, role: 'knows' } });
      }
      return service.getEntry(projectId, entryId);
    });
  }

  private validateAction(dto: MemoryEntryActionDto) {
    validateWrite(dto, fields('', { allowPinnedOverride: 'boolean' }));
  }

  closeEntry(projectId: string, entryId: string, dto: MemoryEntryActionDto = {}) {
    this.validateAction(dto);
    return this.updateEntry(projectId, entryId, { status: 'closed', ...dto });
  }

  reopenEntry(projectId: string, entryId: string, dto: MemoryEntryActionDto = {}) {
    this.validateAction(dto);
    return this.transaction(async service => {
      await service.lockScope(projectId, entryId);
      const entry = await service.getEntry(projectId, entryId);
      if (entry.supersededById) throw new ConflictException('Superseded memory cannot be reopened');
      // Author's explicit reopen changes only lifecycle; pinned content/trust is preserved.
      await service.prisma.memoryEntry.update({ where: { id: entryId }, data: { status: 'active' } });
      return service.getEntry(projectId, entryId);
    });
  }

  pinEntry(projectId: string, entryId: string) {
    return this.transaction(async service => {
      await service.lockScope(projectId, entryId);
      await service.getEntry(projectId, entryId);
      await service.prisma.memoryEntry.update({ where: { id: entryId }, data: { trustState: 'pinned' } });
      return service.getEntry(projectId, entryId);
    });
  }

  deleteEntry(projectId: string, entryId: string, dto: MemoryEntryActionDto = {}) {
    this.validateAction(dto);
    return this.transaction(async service => {
      await service.lockScope(projectId, entryId);
      const entry = await service.getEntry(projectId, entryId);
      service.assertPinned(entry, dto);
      // Preserve links and the supersession history for audit.
      return service.prisma.memoryEntry.update({ where: { id: entryId }, data: { deletedAt: new Date() } });
    });
  }

  supersedeEntry(projectId: string, entryId: string, dto: CreateMemoryEntryDto) {
    this.validateInput(dto, true);
    return this.transaction(async service => {
      await lockChapterOrder(service.prisma, projectId);
      await service.lockScope(projectId, entryId);
      const old = await service.getEntry(projectId, entryId);
      service.assertPinned(old, dto);
      if (old.supersededById) throw new ConflictException('Memory has already been superseded');
      // The successor is always a newly generated ID in this transaction. Client-supplied
      // IDs/chain pointers are outside the whitelist, so self/cross-project/cyclic links cannot be introduced.
      const next = await service.createEntry(projectId, dto);
      await service.prisma.memoryEntry.update({ where: { id: old.id }, data: { status: 'closed', supersededById: next.id } });
      return next;
    });
  }

  private listQuery(dto: ListMemoryEntriesDto) {
    validateWrite(dto, fields('type status trustState entityType entityId originChapterId search'), false);
    const allowed = new Set(['type', 'status', 'trustState', 'entityType', 'entityId', 'originChapterId', 'needsReview', 'search', 'page', 'pageSize']);
    if (Object.keys(dto).some(key => !allowed.has(key))) throw new BadRequestException('unknown list filter');
    for (const [field, values] of [['type', types], ['status', statuses], ['trustState', trusts]] as const) {
      if (dto[field] !== undefined) enumValue(dto[field], values, field);
    }
    if ((dto.entityType !== undefined) !== (dto.entityId !== undefined)) throw new BadRequestException('entityType and entityId must be provided together');
    if (dto.entityType !== undefined && !Object.prototype.hasOwnProperty.call(entityModels, dto.entityType)) throw new BadRequestException('entityType is invalid');
    if (dto.entityId !== undefined) requiredText(dto.entityId, 'entityId');
    if (dto.originChapterId !== undefined) requiredText(dto.originChapterId, 'originChapterId');
    function pageNumber(value: unknown, fallback: number, max: number, field: string) {
      if (value === undefined) return fallback;
      if (typeof value !== 'number' && (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))) throw new BadRequestException(`${field} is invalid`);
      const number = Number(value);
      if (!Number.isSafeInteger(number) || number < 1 || number > max) throw new BadRequestException(`${field} is invalid`);
      return number;
    }
    const page = pageNumber(dto.page, 1, 1000000, 'page');
    const pageSize = pageNumber(dto.pageSize, 30, 100, 'pageSize');
    let needsReview: boolean | undefined;
    if (dto.needsReview !== undefined) {
      if (dto.needsReview !== true && dto.needsReview !== false && dto.needsReview !== 'true' && dto.needsReview !== 'false') {
        throw new BadRequestException('needsReview must be true or false');
      }
      needsReview = dto.needsReview === true || dto.needsReview === 'true';
    }
    const where: Prisma.MemoryEntryWhereInput = {
      deletedAt: null,
      ...(dto.type !== undefined ? { type: dto.type as MemoryEntryType } : {}),
      ...(dto.status !== undefined ? { status: dto.status as MemoryEntryStatus } : {}),
      ...(dto.trustState !== undefined ? { trustState: dto.trustState as MemoryTrustState } : {}),
      ...(dto.originChapterId !== undefined ? { originChapterId: dto.originChapterId.trim() } : {}),
      ...(dto.entityType !== undefined ? { entityLinks: { some: { entityType: dto.entityType, entityId: dto.entityId!.trim() } } } : {}),
      ...(needsReview === true ? { metadata: { path: ['needsReview'], equals: true } } : {}),
      ...(needsReview === false ? { OR: [
        { metadata: { equals: Prisma.DbNull } },
        { metadata: { path: ['needsReview'], equals: Prisma.AnyNull } },
        { metadata: { path: ['needsReview'], not: true } },
      ] } : {}),
      ...(dto.search?.trim() ? { AND: [{ OR: [
        { title: { contains: dto.search.trim(), mode: 'insensitive' } },
        { content: { contains: dto.search.trim(), mode: 'insensitive' } },
      ] }] } : {}),
    };
    return { where, page, pageSize };
  }

  async listEntries(projectId: string, dto: ListMemoryEntriesDto = {}) {
    const { where, page, pageSize } = this.listQuery(dto);
    await this.ensureProject(projectId);
    const scopedWhere = { ...where, projectId };
    const [items, total] = await Promise.all([
      this.prisma.memoryEntry.findMany({
        where: scopedWhere, include: entryInclude, orderBy: dto.type === 'thread' ? threadOrder : listOrder,
        skip: (page - 1) * pageSize, take: pageSize,
      }),
      this.prisma.memoryEntry.count({ where: scopedWhere }),
    ]);
    return { items, total, page, pageSize };
  }

  /** Extraction compares all trust states, but never sees future or inactive memory. */
  async listForExtractionContext(projectId: string, currentChapterOrder: number) {
    const id = requiredText(projectId, 'projectId');
    chapterOrder(currentChapterOrder, 'currentChapterOrder');
    if (currentChapterOrder == null) throw new BadRequestException('currentChapterOrder is required');
    await this.ensureProject(id);
    return this.prisma.memoryEntry.findMany({
      where: {
        projectId: id, deletedAt: null, status: 'active',
        OR: [{ originChapterOrder: null }, { originChapterOrder: { lte: currentChapterOrder } }],
      },
      take: 60,
      orderBy: listOrder,
      select: { id: true, type: true, title: true, content: true, trustState: true, payoffHintChapterOrder: true },
    });
  }

  async overview(projectId: string) {
    await this.ensureProject(projectId);
    const active: Prisma.MemoryEntryWhereInput = { projectId, deletedAt: null, status: 'active' };
    const [openThreads, secrets, activeFacts, openThreadCount, activeSecrets, pinnedCount, reviewChapters] = await Promise.all([
      this.prisma.memoryEntry.findMany({ where: { ...active, type: 'thread' }, include: entryInclude, orderBy: threadOrder, take: 100 }),
      this.prisma.memoryEntry.findMany({ where: { ...active, type: 'secret' }, include: entryInclude, orderBy: listOrder, take: 100 }),
      this.prisma.memoryEntry.count({ where: { ...active, type: 'fact' } }),
      this.prisma.memoryEntry.count({ where: { ...active, type: 'thread' } }),
      this.prisma.memoryEntry.count({ where: { ...active, type: 'secret' } }),
      this.prisma.memoryEntry.count({ where: { ...active, trustState: 'pinned' } }),
      this.prisma.memoryEntry.findMany({
        where: { projectId, deletedAt: null, originChapterId: { not: null }, metadata: { path: ['needsReview'], equals: true } },
        select: { originChapterId: true }, distinct: ['originChapterId'],
      }),
    ]);
    return { openThreads, secrets, counts: { activeFacts, openThreads: openThreadCount, activeSecrets, pinnedCount,
      needsReviewChapters: new Set(reviewChapters.map(row => row.originChapterId)).size } };
  }

  async syncOriginChapterOrders(projectId: string, orderedChapters: Array<{ id: string; orderIndex: number }>) {
    if (!Array.isArray(orderedChapters)) throw new BadRequestException('orderedChapters must be an array');
    const ids = new Set<string>();
    for (const row of orderedChapters) {
      requiredText(row?.id, 'chapterId');
      chapterOrder(row.orderIndex, 'orderIndex');
      if (row.orderIndex == null || ids.has(row.id)) throw new BadRequestException('chapter orders must be unique IDs with integer orders');
      ids.add(row.id);
    }
    return this.transaction(async service => {
      await lockChapterOrder(service.prisma, projectId);
      await service.lockScope(projectId);
      for (const row of orderedChapters) {
        const chapter = await service.chapter(projectId, row.id);
        if (chapter.orderIndex !== row.orderIndex) throw new BadRequestException('chapter order must match the persisted orderIndex');
        await service.prisma.memoryEntry.updateMany({
          where: { projectId, originChapterId: row.id, deletedAt: null }, data: { originChapterOrder: chapter.orderIndex },
        });
      }
    });
  }

  async clearChapterEntriesReview(projectId: string, chapterId: string) {
    requiredText(projectId, 'projectId');
    requiredText(chapterId, 'chapterId');
    return this.transaction(async service => {
      await lockChapterOrder(service.prisma, projectId);
      await service.lockScope(projectId);
      await lockChapter(service.prisma, projectId, chapterId, true);
      const chapter = await service.chapter(projectId, chapterId);
      if (chapter.status === 'archived') throw new BadRequestException('target_unavailable');
      await service.prisma.$queryRaw(Prisma.sql`
        SELECT id FROM "MemoryEntry"
        WHERE "projectId" = ${projectId} AND "originChapterId" = ${chapterId} AND "deletedAt" IS NULL
        ORDER BY id FOR UPDATE
      `);
      const entries = await service.prisma.memoryEntry.findMany({ where: { projectId, originChapterId: chapterId, deletedAt: null }, orderBy: { id: 'asc' } });
      for (const entry of entries) {
        const metadata = metadataObject(entry.metadata);
        if (metadata.needsReview === undefined || metadata.needsReview === false) continue;
        await service.prisma.memoryEntry.update({ where: { id: entry.id }, data: { metadata: { ...metadata, needsReview: false } } });
      }
    });
  }

  markChapterEntriesForReview(projectId: string, chapterId: string, versionId: string) {
    requiredText(versionId, 'versionId');
    return this.transaction(async service => {
      await service.lockScope(projectId);
      await service.chapter(projectId, chapterId);
      const version = await service.prisma.chapterVersion.findFirst({ where: { id: versionId, chapterId }, select: { id: true } });
      if (!version) throw new NotFoundException(`ChapterVersion ${versionId} not found in chapter ${chapterId}`);
      // Deterministic locks avoid lost metadata updates against a concurrent manual patch.
      await service.prisma.$queryRaw(Prisma.sql`
        SELECT id FROM "MemoryEntry"
        WHERE "projectId" = ${projectId} AND "originChapterId" = ${chapterId} AND "deletedAt" IS NULL
        ORDER BY id FOR UPDATE
      `);
      const entries = await service.prisma.memoryEntry.findMany({ where: { projectId, originChapterId: chapterId, deletedAt: null }, orderBy: { id: 'asc' } });
      for (const entry of entries) {
        await service.prisma.memoryEntry.update({
          where: { id: entry.id },
          data: { metadata: { ...metadataObject(entry.metadata), needsReview: true, reviewChapterVersionId: versionId } },
        });
      }
    });
  }
}
