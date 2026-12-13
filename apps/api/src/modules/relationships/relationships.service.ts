import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CanonStatus, type Prisma, type Relationship } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateRelationshipDto } from './dto/create-relationship.dto';
import { ListRelationshipsQueryDto } from './dto/list-relationships-query.dto';
import { UpdateRelationshipDto } from './dto/update-relationship.dto';
import { validateWrite, writeSchemas } from '../../common/validation/write-input';
import { isCharacterRelationshipType } from '@ai-novel/shared-types';
import { CharactersService } from '../characters/characters.service';
import { lockProject } from '../../infrastructure/prisma/row-lock';
import { storyImportance } from '../../common/validation/story-dossier';

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const relationshipOrderBy = [{ importance: 'desc' as const }, { updatedAt: 'desc' as const }];
const allowedCanonStatuses = new Set(['draft', 'confirmed', 'archived']);
const allowedDirections = new Set(['directed', 'bidirectional']);

const entityModelByType = {
  character: 'character',
  location: 'location',
  faction: 'faction',
  species: 'species',
  story_item: 'storyItem',
  ability: 'ability',
  world_rule: 'worldRule',
  world_item: 'worldItem',
  chapter: 'chapter',
  chapter_plan: 'chapterPlan',
} as const;

type RelationshipEntityType = keyof typeof entityModelByType;
type RelationshipData = Omit<UpdateRelationshipDto, never>;

type RelationshipEndpoint = {
  sourceType: RelationshipEntityType;
  sourceId: string;
  targetType: RelationshipEntityType;
  targetId: string;
};

function assertNonEmptyBody(dto: object | undefined) {
  if (!dto || Object.keys(dto).length === 0) throw new BadRequestException('request body cannot be empty');
}

function assertNonNegativeInteger(value: number | null | undefined, field: string) {
  if (value !== undefined && value !== null && (!Number.isInteger(value) || value < 0)) throw new BadRequestException(`${field} must be a non-negative integer`);
}

function normalizeOptionalStrings<T extends Record<string, unknown>>(data: T, fields: string[]) {
  const normalized: Record<string, unknown> = { ...data };
  for (const field of fields) if (field in normalized && typeof normalized[field] === 'string') normalized[field] = (normalized[field] as string).trim();
  return normalized as T;
}

function parsePositiveInteger(value: string | number | undefined, fallback: number, field: string) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new BadRequestException(`${field} must be a positive integer`);
  return parsed;
}

function parseOptionalBoolean(value: string | boolean | undefined, field: string) {
  if (value === undefined || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new BadRequestException(`${field} must be true or false`);
}

@Injectable()
export class RelationshipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly characters: CharactersService = new CharactersService(prisma),
  ) {}

  async listConfirmedForContext(projectId: string, take: number) {
    const results: Relationship[] = [];
    const pageSize = Math.max(take, 25);
    let cursor: string | undefined;
    while (results.length < take) {
      const page: Relationship[] = await this.prisma.relationship.findMany({
        where: { projectId, deletedAt: null, canonStatus: 'confirmed', isCurrent: true },
        orderBy: [{ importance: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
        take: pageSize,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      const validByType = await this.validContextEndpoints(projectId, page);
      results.push(...page.filter((row) =>
        Boolean(validByType.get(row.sourceType)?.has(row.sourceId)) &&
        Boolean(validByType.get(row.targetType)?.has(row.targetId))));
      if (page.length < pageSize) break;
      cursor = page[page.length - 1].id;
    }
    return results.slice(0, take);
  }

  async listConfirmedForContextByEntities(projectId: string, entityIds: readonly string[], take = 16) {
    if (take <= 0) return [];
    const ids = [...new Set(entityIds)];
    const sourceHit = { sourceId: { in: ids } };
    const targetHit = { targetId: { in: ids } };
    // Separate buckets guarantee a low-importance two-endpoint hit is never
    // truncated behind high-importance single hits before endpoint validation.
    const buckets: Prisma.RelationshipWhereInput[] = ids.length
      ? [{ AND: [sourceHit, targetHit] }, { OR: [sourceHit, targetHit], NOT: { AND: [sourceHit, targetHit] } }]
      : [{}];
    const results: Array<Relationship & { sourceName?: string; targetName?: string }> = [];
    const pageSize = Math.max(take, 25);
    for (const bucket of buckets) {
      let cursor: string | undefined;
      while (results.length < take) {
        const page: Relationship[] = await this.prisma.relationship.findMany({
          where: { projectId, deletedAt: null, canonStatus: 'confirmed', isCurrent: true, ...bucket },
          orderBy: [...relationshipOrderBy, { id: 'asc' }],
          take: pageSize,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        const validByType = await this.validContextEndpoints(projectId, page, true);
        for (const row of page) {
          const source = validByType.get(row.sourceType), target = validByType.get(row.targetType);
          if (source?.has(row.sourceId) && target?.has(row.targetId)) {
            results.push({ ...row, sourceName: source.get(row.sourceId), targetName: target.get(row.targetId) });
            if (results.length === take) break;
          }
        }
        if (page.length < pageSize) break;
        cursor = page[page.length - 1].id;
      }
    }
    if (results.some((row) => row.sourceType === 'character' || row.targetType === 'character')) {
      const directory = await this.characters.listNameDirectoryForContext(projectId);
      const names = new Map(directory.map((row) => [row.id, row.name]));
      for (const row of results) {
        if (row.sourceType === 'character') row.sourceName = names.get(row.sourceId);
        if (row.targetType === 'character') row.targetName = names.get(row.targetId);
      }
    }
    return structuredClone(results);
  }

  private async validContextEndpoints(projectId: string, page: Relationship[], includeNames = false) {
    const idsByType = new Map<RelationshipEntityType, Set<string>>();
    for (const row of page) {
      if (row.sourceType in entityModelByType) {
        const type = row.sourceType as RelationshipEntityType;
        let set = idsByType.get(type);
        if (!set) { set = new Set(); idsByType.set(type, set); }
        set.add(row.sourceId);
      }
      if (row.targetType in entityModelByType) {
        const type = row.targetType as RelationshipEntityType;
        let set = idsByType.get(type);
        if (!set) { set = new Set(); idsByType.set(type, set); }
        set.add(row.targetId);
      }
    }
    const validByType = new Map<string, Map<string, string | undefined>>();
    await Promise.all([...idsByType.entries()].map(async ([type, idSet]) => {
      const ids = [...idSet];
      if (!ids.length) return;
      if (type === 'character') {
        const rows = await this.characters.listConfirmedIds(projectId, ids);
        validByType.set(type, new Map(rows.map((row) => [row.id, undefined])));
        return;
      }
      const modelName = entityModelByType[type];
      const delegate = (this.prisma as unknown as Record<string, { findMany(args: unknown): Promise<Array<{ id: string; name?: string; title?: string }>> }>)[modelName];
      if (!delegate?.findMany) {
        validByType.set(type, new Map());
        return;
      }
      const where = type === 'chapter'
        ? { projectId, id: { in: ids }, deletedAt: null, status: { not: 'archived' } }
        : { projectId, id: { in: ids }, deletedAt: null, canonStatus: 'confirmed', ...(type === 'chapter_plan' ? { status: { not: 'archived' } } : {}) };
      const title = type === 'world_rule' || type === 'chapter' || type === 'chapter_plan';
      const rows = await delegate.findMany({ where, select: { id: true, ...(includeNames ? { [title ? 'title' : 'name']: true } : {}) } });
      validByType.set(type, new Map(rows.map((row) => [row.id, title ? row.title : row.name])));
    }));
    return validByType;
  }

  async listRelationships(projectId: string, query: ListRelationshipsQueryDto = {}) {
    await this.ensureProject(projectId);
    const { page, pageSize, skip, take } = this.parsePagination(query);
    const where = this.buildListWhere(projectId, query);
    if (query.entityType !== undefined || query.entityId !== undefined) {
      await this.ensureEndpointBoundary(projectId, this.parseEntityType(query.entityType, 'entityType'), this.parseRequiredString(query.entityId, 'entityId'));
    }
    const [items, total] = await Promise.all([
      this.prisma.relationship.findMany({ where, orderBy: relationshipOrderBy, skip, take }),
      this.prisma.relationship.count({ where }),
    ]);
    return { items, page, pageSize, total };
  }

  async getRelationship(projectId: string, relationshipId: string) {
    await this.ensureProject(projectId);
    const relationship = await this.prisma.relationship.findFirst({ where: { id: relationshipId, projectId, deletedAt: null } });
    if (!relationship) throw new NotFoundException(`Relationship ${relationshipId} not found in project ${projectId}`);
    return relationship;
  }

  async listSelectedForContext(projectId: string, ids: readonly string[]) {
    if (!ids.length) return [];
    await this.ensureProject(projectId);
    const rows = await this.prisma.relationship.findMany({ where: { projectId, id: { in: [...ids] }, deletedAt: null } });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.map((id) => {
      const row = byId.get(id);
      if (!row) throw new NotFoundException(`Relationship ${id} not found in project ${projectId}`);
      return row;
    });
  }

  async createRelationship(projectId: string, dto: CreateRelationshipDto) {
    this.validateCreate(dto);
    const endpoints = this.getCreateEndpoints(dto);
    this.assertCharacterType(endpoints, dto.relationType);
    return this.prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId, true);
      const scoped = new RelationshipsService(tx as unknown as PrismaService, this.characters);
      await scoped.ensureProject(projectId);
      await scoped.ensureEndpointBoundary(projectId, endpoints.sourceType, endpoints.sourceId);
      await scoped.ensureEndpointBoundary(projectId, endpoints.targetType, endpoints.targetId);
      return scoped.createRelationshipRecord(projectId, endpoints, dto);
    });
  }

  private async createRelationshipRecord(projectId: string, endpoints: RelationshipEndpoint, dto: CreateRelationshipDto) {
    this.assertDifferentEndpoints(endpoints);
    const direction = this.parseDirection(dto.direction);
    await this.ensureNoDuplicate(projectId, endpoints, dto.relationType.trim(), direction, undefined, dto.isCurrent ?? true);
    return this.prisma.relationship.create({
      data: {
        ...this.normalizeRelationshipData(dto),
        ...endpoints,
        projectId,
        relationType: dto.relationType.trim(),
        direction,
        canonStatus: this.parseCanonStatus(dto.canonStatus ?? 'draft'),
        isCurrent: dto.isCurrent ?? true,
        importance: dto.importance ?? 0,
      },
    });
  }

  async updateRelationship(projectId: string, relationshipId: string, dto: UpdateRelationshipDto) {
    this.validateUpdate(dto);
    return this.prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId, true);
      return new RelationshipsService(tx as unknown as PrismaService, this.characters).updateRelationshipRecord(projectId, relationshipId, dto);
    });
  }

  private async updateRelationshipRecord(projectId: string, relationshipId: string, dto: UpdateRelationshipDto) {
    const existing = await this.getRelationship(projectId, relationshipId);
    const endpoints = this.getUpdateEndpoints(existing, dto);
    if (dto.relationType !== undefined || dto.sourceType !== undefined || dto.targetType !== undefined) this.assertCharacterType(endpoints, dto.relationType ?? existing.relationType);
    await this.ensureEndpointBoundary(projectId, endpoints.sourceType, endpoints.sourceId);
    await this.ensureEndpointBoundary(projectId, endpoints.targetType, endpoints.targetId);
    this.assertDifferentEndpoints(endpoints);
    const desiredIsCurrent = dto.isCurrent ?? existing.isCurrent;
    const direction = this.parseDirection(dto.direction ?? existing.direction ?? undefined);
    await this.ensureNoDuplicate(projectId, endpoints, (dto.relationType ?? existing.relationType).trim(), direction, relationshipId, desiredIsCurrent);

    const data = this.normalizeRelationshipData(dto);
    return this.prisma.relationship.update({
      where: { id: relationshipId },
      data: {
        ...data,
        sourceType: endpoints.sourceType,
        sourceId: endpoints.sourceId,
        targetType: endpoints.targetType,
        targetId: endpoints.targetId,
        relationType: dto.relationType === undefined ? undefined : dto.relationType.trim(),
        direction: dto.direction === undefined ? undefined : direction,
        canonStatus: dto.canonStatus === undefined ? undefined : this.parseCanonStatus(dto.canonStatus),
      },
    });
  }

  async createFromStoryDraft(client: Prisma.TransactionClient, projectId: string, sourceId: string, targetId: string,
    payload: Record<string, unknown>, schemaVersion: unknown) {
    const relationType = this.storyText(payload.relationType, 'payload.relationType');
    const endpoints = { sourceType: 'character', targetType: 'character', sourceId, targetId } as const;
    this.assertDifferentEndpoints(endpoints);
    if (schemaVersion === 2) this.assertCharacterType(endpoints, relationType);
    const label = schemaVersion === 2 ? this.storyText(payload.label, 'payload.label') : this.optionalStoryText(payload.label);
    const description = schemaVersion === 2 ? this.storyText(payload.description, 'payload.description') : this.optionalStoryText(payload.description);
    for (const id of [sourceId, targetId].sort()) {
      const character = await this.characters.findStoryRelationshipEndpoint(projectId, id, client);
      if (character?.canonStatus !== 'confirmed') throw new BadRequestException('relationship endpoints must be confirmed characters in this project');
    }
    const scoped = new RelationshipsService(client as PrismaService, this.characters);
    return scoped.createRelationshipRecord(projectId, endpoints, {
      ...endpoints, relationType, label, description, direction: this.optionalStoryText(payload.direction),
      importance: storyImportance(payload.importance), canonStatus: 'confirmed',
    });
  }

  async classifyFromStoryDraft(client: Prisma.TransactionClient, projectId: string, id: string,
    payload: Record<string, unknown>, metadata: Record<string, unknown>) {
    if (metadata.mode !== 'classify') throw new BadRequestException('关系修订模式无效');
    await client.$queryRaw`SELECT "id" FROM "Relationship" WHERE "id" = ${id} AND "projectId" = ${projectId} FOR UPDATE`;
    const relationship = await client.relationship.findFirst({ where: { id, projectId, deletedAt: null } });
    if (!relationship || relationship.canonStatus === 'archived' || relationship.sourceType !== 'character' || relationship.targetType !== 'character') {
      throw new BadRequestException('关系目标不可用');
    }
    if (relationship.updatedAt.toISOString() !== metadata.baselineUpdatedAt) throw new ConflictException('关系资料已修改，请重新分类');
    if (payload.sourceKey !== relationship.sourceId || payload.targetKey !== relationship.targetId) throw new BadRequestException('分类不能修改关系端点');
    const endpoints = this.getUpdateEndpoints(relationship, {});
    const relationType = this.storyText(payload.relationType, 'relationType');
    this.assertCharacterType(endpoints, relationType);
    for (const endpointId of [relationship.sourceId, relationship.targetId].sort()) {
      const character = await this.characters.findStoryRelationshipEndpoint(projectId, endpointId, client);
      if (!character || character.canonStatus === 'archived') throw new BadRequestException('关系端点人物不可用');
    }
    const scoped = new RelationshipsService(client as PrismaService, this.characters);
    await scoped.ensureNoDuplicate(projectId, endpoints, relationType, relationship.direction ?? 'directed', id, relationship.isCurrent);
    return client.relationship.update({ where: { id }, data: { relationType, label: this.storyText(payload.label, 'label') } });
  }

  private storyText(value: unknown, field: string) {
    const text = this.optionalStoryText(value);
    if (!text) throw new BadRequestException(`${field} is required`);
    return text;
  }

  private optionalStoryText(value: unknown) {
    return typeof value === 'string' ? value.trim() || undefined : undefined;
  }

  async deleteRelationship(projectId: string, relationshipId: string) {
    await this.getRelationship(projectId, relationshipId);
    return this.prisma.relationship.update({ where: { id: relationshipId }, data: { deletedAt: new Date() } });
  }

  async confirmRelationship(projectId: string, relationshipId: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId, true);
      const scoped = new RelationshipsService(tx as unknown as PrismaService, this.characters);
      const relationship = await scoped.getRelationship(projectId, relationshipId);
      await scoped.ensureEndpointBoundary(projectId, scoped.parseEntityType(relationship.sourceType, 'sourceType'), relationship.sourceId);
      await scoped.ensureEndpointBoundary(projectId, scoped.parseEntityType(relationship.targetType, 'targetType'), relationship.targetId);
      return tx.relationship.update({ where: { id: relationshipId }, data: { canonStatus: 'confirmed' } });
    });
  }

  async archiveRelationship(projectId: string, relationshipId: string) {
    await this.getRelationship(projectId, relationshipId);
    return this.prisma.relationship.update({ where: { id: relationshipId }, data: { canonStatus: 'archived' } });
  }

  private async ensureProject(projectId: string) {
    const project = await this.prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true } });
    if (!project) throw new NotFoundException(`Project ${projectId} not found`);
  }

  private async ensureEndpointBoundary(projectId: string, type: RelationshipEntityType, id: string) {
    const modelName = entityModelByType[type];
    const entity = await (this.prisma as unknown as Record<string, { findFirst(args: unknown): Promise<unknown> }>)[modelName].findFirst({
      where: { id, projectId, deletedAt: null },
      select: { id: true },
    });
    if (!entity) throw new BadRequestException(`${type}:${id} must belong to the project and not be deleted`);
  }

  private async ensureNoDuplicate(projectId: string, endpoints: RelationshipEndpoint, relationType: string, direction: string, excludeId?: string, desiredIsCurrent = true) {
    if (!desiredIsCurrent) return;
    const duplicate = await this.prisma.relationship.findFirst({
      where: {
        projectId,
        relationType,
        isCurrent: true,
        deletedAt: null,
        ...(excludeId ? { id: { not: excludeId } } : {}),
        OR: [
          endpoints,
          {
            sourceType: endpoints.targetType, sourceId: endpoints.targetId,
            targetType: endpoints.sourceType, targetId: endpoints.sourceId,
            ...(direction === 'bidirectional' ? {} : { direction: 'bidirectional' }),
          },
        ],
      },
    });
    if (duplicate) throw new ConflictException('active relationship already exists for this source/target/relationType');
  }

  private buildListWhere(projectId: string, query: ListRelationshipsQueryDto) {
    const where: Record<string, unknown> = { projectId, deletedAt: null };
    if (query.sourceType !== undefined) where.sourceType = this.parseEntityType(query.sourceType, 'sourceType');
    if (query.sourceId !== undefined) where.sourceId = this.parseRequiredString(query.sourceId, 'sourceId');
    if (query.targetType !== undefined) where.targetType = this.parseEntityType(query.targetType, 'targetType');
    if (query.targetId !== undefined) where.targetId = this.parseRequiredString(query.targetId, 'targetId');
    if (query.relationType !== undefined) where.relationType = this.parseRequiredString(query.relationType, 'relationType');
    if (query.canonStatus !== undefined) where.canonStatus = this.parseCanonStatus(query.canonStatus);
    const isCurrent = parseOptionalBoolean(query.isCurrent, 'isCurrent');
    if (isCurrent !== undefined) where.isCurrent = isCurrent;
    if (query.entityType !== undefined || query.entityId !== undefined) {
      const entityType = this.parseEntityType(query.entityType, 'entityType');
      const entityId = this.parseRequiredString(query.entityId, 'entityId');
      where.OR = [
        { sourceType: entityType, sourceId: entityId },
        { targetType: entityType, targetId: entityId },
      ];
    }
    return where;
  }

  private parsePagination(query: ListRelationshipsQueryDto) {
    const page = parsePositiveInteger(query.page, DEFAULT_PAGE, 'page');
    const pageSize = Math.min(parsePositiveInteger(query.pageSize, DEFAULT_PAGE_SIZE, 'pageSize'), MAX_PAGE_SIZE);
    return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
  }

  private validateCreate(dto: CreateRelationshipDto) {
    validateWrite(dto, writeSchemas.relationship);
    if (!dto) throw new BadRequestException('request body cannot be empty');
    this.parseEntityType(dto.sourceType, 'sourceType');
    this.parseRequiredString(dto.sourceId, 'sourceId');
    this.parseEntityType(dto.targetType, 'targetType');
    this.parseRequiredString(dto.targetId, 'targetId');
    this.parseRequiredString(dto.relationType, 'relationType');
    this.parseDirection(dto.direction);
    this.parseCanonStatus(dto.canonStatus ?? 'draft');
    assertNonNegativeInteger(dto.importance, 'importance');
    assertNonNegativeInteger(dto.strength, 'strength');
  }

  private validateUpdate(dto: UpdateRelationshipDto) {
    validateWrite(dto, writeSchemas.relationship);
    assertNonEmptyBody(dto);
    if (dto.sourceType !== undefined) this.parseEntityType(dto.sourceType, 'sourceType');
    if (dto.sourceId !== undefined) this.parseRequiredString(dto.sourceId, 'sourceId');
    if (dto.targetType !== undefined) this.parseEntityType(dto.targetType, 'targetType');
    if (dto.targetId !== undefined) this.parseRequiredString(dto.targetId, 'targetId');
    if (dto.relationType !== undefined) this.parseRequiredString(dto.relationType, 'relationType');
    this.parseDirection(dto.direction);
    if (dto.canonStatus !== undefined) this.parseCanonStatus(dto.canonStatus);
    assertNonNegativeInteger(dto.importance, 'importance');
    assertNonNegativeInteger(dto.strength, 'strength');
  }

  private getCreateEndpoints(dto: CreateRelationshipDto): RelationshipEndpoint {
    return {
      sourceType: this.parseEntityType(dto.sourceType, 'sourceType'),
      sourceId: dto.sourceId.trim(),
      targetType: this.parseEntityType(dto.targetType, 'targetType'),
      targetId: dto.targetId.trim(),
    };
  }

  private getUpdateEndpoints(existing: { sourceType: string; sourceId: string; targetType: string; targetId: string }, dto: UpdateRelationshipDto): RelationshipEndpoint {
    return {
      sourceType: dto.sourceType === undefined ? this.parseEntityType(existing.sourceType, 'sourceType') : this.parseEntityType(dto.sourceType, 'sourceType'),
      sourceId: dto.sourceId === undefined ? existing.sourceId : dto.sourceId.trim(),
      targetType: dto.targetType === undefined ? this.parseEntityType(existing.targetType, 'targetType') : this.parseEntityType(dto.targetType, 'targetType'),
      targetId: dto.targetId === undefined ? existing.targetId : dto.targetId.trim(),
    };
  }

  private assertDifferentEndpoints(endpoints: RelationshipEndpoint) {
    if (endpoints.sourceType === endpoints.targetType && endpoints.sourceId === endpoints.targetId) {
      throw new BadRequestException('source and target cannot be the same entity');
    }
  }

  private parseEntityType(type: string | undefined, field: string): RelationshipEntityType {
    if (typeof type !== 'string' || !type.trim()) throw new BadRequestException(`${field} is required`);
    const normalized = type.trim() as RelationshipEntityType;
    if (!(normalized in entityModelByType)) throw new BadRequestException(`${field} is not supported`);
    return normalized;
  }

  private parseRequiredString(value: string | undefined, field: string) {
    if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(`${field} is required`);
    return value.trim();
  }

  private parseDirection(direction: string | undefined) {
    if (direction === undefined || direction === '') return 'directed';
    const normalized = direction.trim();
    if (!allowedDirections.has(normalized)) throw new BadRequestException('direction must be directed or bidirectional');
    return normalized;
  }

  private parseCanonStatus(canonStatus: string): CanonStatus {
    const normalized = canonStatus.trim() as CanonStatus;
    if (!allowedCanonStatuses.has(normalized)) throw new BadRequestException('canonStatus must be draft, confirmed, or archived');
    return normalized;
  }

  private normalizeRelationshipData(data: RelationshipData) {
    return normalizeOptionalStrings(data, ['sourceType', 'sourceId', 'targetType', 'targetId', 'relationType', 'label', 'description', 'direction', 'startsAt', 'endsAt', 'canonStatus', 'evidenceType', 'evidenceId']);
  }

  private assertCharacterType(endpoints: RelationshipEndpoint, relationType: string) {
    if (endpoints.sourceType === 'character' && endpoints.targetType === 'character' && !isCharacterRelationshipType(relationType.trim())) {
      throw new BadRequestException('人物关系请选择标准类型，具体称呼填写 label');
    }
  }
}
