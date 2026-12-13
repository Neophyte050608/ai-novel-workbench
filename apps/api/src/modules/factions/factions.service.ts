import { getActive, normalizeAliases, ensureActiveProject, listScoped, writeScoped, validateEntityWrite, ensureRelation, normalizeEntityData, createChild, updateChild, ensureParent, createRecord, updateRecord } from '../../common/entity-crud/entity-crud.helpers';
import { CreateFactionDto, UpdateFactionDto, ListFactionsQueryDto, CreateFactionStateDto, UpdateFactionStateDto, CreateFactionMembershipDto, UpdateFactionMembershipDto, CreateFactionRelationDto, UpdateFactionRelationDto, CreateFactionRuleDto, UpdateFactionRuleDto } from './factions.dto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Faction } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { confirmedAssets } from '../../common/queries/confirmed-assets';
import { lockHierarchy } from '../../infrastructure/prisma/row-lock';

const factionOrderBy = [{ importance: 'desc' as const }, { orderIndex: 'asc' as const }, { updatedAt: 'desc' as const }];
const stateOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];
const latestStateOrderBy = [{ orderIndex: 'desc' as const }, { createdAt: 'desc' as const }];
const membershipOrderBy = [{ createdAt: 'asc' as const }];
const relationOrderBy = [{ createdAt: 'asc' as const }];
const ruleOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];
const locationOrderBy = [{ createdAt: 'asc' as const }];

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const allowedCanonStatuses = new Set(['draft', 'confirmed', 'archived']);

function readQueryString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new BadRequestException(`${field} must be a string`);
  }
  return value.trim() || undefined;
}

function parsePositiveInteger(value: unknown, fallback: number, field: string) {
  if (value === undefined || value === '') return fallback;
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new BadRequestException(`${field} must be a positive integer`);
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new BadRequestException(`${field} must be a positive integer`);
  }
  return parsed;
}

@Injectable()
export class FactionsService {
  constructor(private readonly prisma: PrismaService) { }

  listForContext(projectId: string, take: number) {
    return listScoped(this.prisma.faction, confirmedAssets(projectId, take));
  }

  async listNameDirectoryForContext(projectId: string): Promise<{ id: string; name: string; aliases: string[] }[]> {
    await this.ensureProject(projectId);
    return this.prisma.faction.findMany({
      where: { projectId, deletedAt: null },
      orderBy: { id: 'asc' },
      select: { id: true, name: true, aliases: true },
    });
  }

  async listSelectedForContext(projectId: string, ids: readonly string[]): Promise<Faction[]> {
    const selectedIds = [...new Set(ids)];
    if (!selectedIds.length) return [];
    await this.ensureProject(projectId);
    const rows = await this.prisma.faction.findMany({
      where: { projectId, deletedAt: null, id: { in: selectedIds } },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return selectedIds.map((id) => {
      const row = byId.get(id);
      if (!row) throw new NotFoundException(`Faction ${id} not found in project ${projectId}`);
      return row;
    });
  }

  async listFactions(projectId: string, query: ListFactionsQueryDto = {}) {
    await this.ensureProject(projectId);
    const { page, pageSize, skip, take } = this.parsePagination(query);
    const where = this.buildFactionListWhere(projectId, query);
    const [items, total] = await Promise.all([
      this.prisma.faction.findMany({
        where,
        orderBy: factionOrderBy,
        skip,
        take,
      }),
      this.prisma.faction.count({ where }),
    ]);
    return { items, page, pageSize, total };
  }

  async getFaction(projectId: string, factionId: string) {
    return getActive(this.prisma.faction, { id: factionId, projectId, deletedAt: null }, `Faction ${factionId} not found in project ${projectId}`, () => this.ensureProject(projectId));
  }

  async createFaction(projectId: string, dto: CreateFactionDto) {
    if (dto?.parentId !== undefined && dto.parentId !== null) {
      return this.prisma.$transaction(async (tx) => {
        await lockHierarchy(tx, projectId, 'faction');
        return new FactionsService(tx as unknown as PrismaService).createFactionRecord(projectId, dto);
      });
    }
    return this.createFactionRecord(projectId, dto);
  }

  private async createFactionRecord(projectId: string, dto: CreateFactionDto) {
    validateEntityWrite(dto, 'faction', false, 'name', ['importance', 'orderIndex']);
    return createRecord(this.prisma.faction, dto, { projectId }, 'faction', [
      () => this.ensureProject(projectId),
      () => this.ensureParentFactionBoundary(projectId, dto.parentId),
    ], () => ({
      aliases: normalizeAliases(dto.aliases),
    }));
  }

  async updateFaction(projectId: string, factionId: string, dto: UpdateFactionDto) {
    if (Object.prototype.hasOwnProperty.call(dto ?? {}, 'parentId')) {
      return this.prisma.$transaction(async (tx) => {
        await lockHierarchy(tx, projectId, 'faction');
        return new FactionsService(tx as unknown as PrismaService).updateFactionRecord(projectId, factionId, dto);
      });
    }
    return this.updateFactionRecord(projectId, factionId, dto);
  }

  private async updateFactionRecord(projectId: string, factionId: string, dto: UpdateFactionDto) {
    validateEntityWrite(dto, 'faction', true, 'name', ['importance', 'orderIndex']);
    return updateRecord(this.prisma.faction, factionId, dto, 'faction', [
      () => this.getFaction(projectId, factionId),
      () => this.ensureParentFactionBoundary(projectId, dto.parentId ?? undefined, factionId),
    ], () => ({
      aliases: dto.aliases === undefined ? undefined : normalizeAliases(dto.aliases),
    }));
  }

  async deleteFaction(projectId: string, factionId: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockHierarchy(tx, projectId, 'faction');
      await new FactionsService(tx as unknown as PrismaService).getFaction(projectId, factionId);
      await tx.faction.updateMany({ where: { projectId, parentId: factionId, deletedAt: null }, data: { parentId: null } });
      return tx.faction.update({ where: { id: factionId }, data: { deletedAt: new Date() } });
    });
  }

  async confirmFaction(projectId: string, factionId: string) {
    return writeScoped(() => this.getFaction(projectId, factionId), () => this.prisma.faction.update({ where: { id: factionId }, data: { canonStatus: 'confirmed' } }));
  }

  async archiveFaction(projectId: string, factionId: string) {
    return writeScoped(() => this.getFaction(projectId, factionId), () => this.prisma.faction.update({ where: { id: factionId }, data: { canonStatus: 'archived' } }));
  }

  async getProfile(projectId: string, factionId: string) {
    const faction = await this.getFaction(projectId, factionId);
    const [latestState, memberships, relations, rules, locations] = await Promise.all([
      this.prisma.factionState.findFirst({ where: { projectId, factionId }, orderBy: latestStateOrderBy }),
      this.prisma.factionMembership.findMany({ where: { projectId, factionId, deletedAt: null, character: { deletedAt: null } }, orderBy: membershipOrderBy }),
      this.prisma.factionRelation.findMany({
        where: { projectId, deletedAt: null, sourceFaction: { deletedAt: null }, targetFaction: { deletedAt: null }, OR: [{ sourceFactionId: factionId }, { targetFactionId: factionId }] },
        orderBy: relationOrderBy,
      }),
      this.prisma.factionRule.findMany({ where: { projectId, factionId, worldRule: { deletedAt: null } }, orderBy: ruleOrderBy }),
      this.prisma.locationFaction.findMany({ where: { projectId, factionId, deletedAt: null, location: { deletedAt: null } }, orderBy: locationOrderBy }),
    ]);
    return { faction, latestState, memberships, relations, rules, locations };
  }

  async listStates(projectId: string, factionId: string) {
    return listScoped(this.prisma.factionState, { where: { projectId, factionId }, orderBy: stateOrderBy }, () => this.getFaction(projectId, factionId));
  }

  async getState(projectId: string, factionId: string, stateId: string) {
    return getActive(this.prisma.factionState, { id: stateId, projectId, factionId }, `FactionState ${stateId} not found in faction ${factionId}`, () => this.getFaction(projectId, factionId));
  }

  async createState(projectId: string, factionId: string, dto: CreateFactionStateDto) {
    return createChild(this.prisma.factionState, dto, { projectId, factionId }, 'factionState', [
      () => this.getFaction(projectId, factionId),
      () => ensureRelation(this.prisma.chapter, projectId, dto.chapterId, 'chapterId'),
    ]);
  }

  async updateState(projectId: string, factionId: string, stateId: string, dto: UpdateFactionStateDto) {
    return updateChild(this.prisma.factionState, stateId, dto, 'factionState', [
      () => this.getState(projectId, factionId, stateId),
      () => ensureRelation(this.prisma.chapter, projectId, dto.chapterId ?? undefined, 'chapterId'),
    ]);
  }

  async deleteState(projectId: string, factionId: string, stateId: string) {
    return writeScoped(() => this.getState(projectId, factionId, stateId), () => this.prisma.factionState.delete({ where: { id: stateId } }));
  }

  async listMemberships(projectId: string, factionId: string) {
    return listScoped(this.prisma.factionMembership, { where: { projectId, factionId, deletedAt: null, character: { deletedAt: null } }, orderBy: membershipOrderBy }, () => this.getFaction(projectId, factionId));
  }

  async getMembership(projectId: string, factionId: string, membershipId: string) {
    return getActive(this.prisma.factionMembership, { id: membershipId, projectId, factionId, deletedAt: null }, `FactionMembership ${membershipId} not found in faction ${factionId}`, () => this.getFaction(projectId, factionId));
  }

  async createMembership(projectId: string, factionId: string, dto: CreateFactionMembershipDto) {
    validateEntityWrite(dto, 'factionMembership', false, 'characterId', []);
    return createRecord(this.prisma.factionMembership, dto, { projectId, factionId }, 'factionMembership', [
      () => this.getFaction(projectId, factionId),
      () => ensureRelation(this.prisma.character, projectId, dto.characterId, 'characterId'),
    ], () => ({
      characterId: dto.characterId.trim(),
      isCurrent: dto.isCurrent ?? true,
      isPublic: dto.isPublic ?? true,
    }));
  }

  async updateMembership(projectId: string, factionId: string, membershipId: string, dto: UpdateFactionMembershipDto) {
    validateEntityWrite(dto, 'factionMembership', true, 'characterId', []);
    return writeScoped(async () => {
      await this.getMembership(projectId, factionId, membershipId);
      await ensureRelation(this.prisma.character, projectId, dto.characterId, 'characterId');
    }, () => this.prisma.factionMembership.update({ where: { id: membershipId }, data: normalizeEntityData(dto, 'factionMembership') }));
  }

  async deleteMembership(projectId: string, factionId: string, membershipId: string) {
    return writeScoped(() => this.getMembership(projectId, factionId, membershipId), () => this.prisma.factionMembership.update({ where: { id: membershipId }, data: { deletedAt: new Date() } }));
  }

  async listRelations(projectId: string, factionId: string) {
    return listScoped(this.prisma.factionRelation, { where: { projectId, sourceFactionId: factionId, deletedAt: null, targetFaction: { deletedAt: null } }, orderBy: relationOrderBy }, () => this.getFaction(projectId, factionId));
  }

  async getRelation(projectId: string, factionId: string, relationId: string) {
    return getActive(this.prisma.factionRelation, { id: relationId, projectId, sourceFactionId: factionId, deletedAt: null }, `FactionRelation ${relationId} not found in faction ${factionId}`, () => this.getFaction(projectId, factionId));
  }

  async createRelation(projectId: string, factionId: string, dto: CreateFactionRelationDto) {
    validateEntityWrite(dto, 'factionRelation', false, 'targetFactionId', []);
    await this.getFaction(projectId, factionId);
    if (dto.targetFactionId.trim() === factionId) {
      throw new BadRequestException('targetFactionId cannot be the source faction itself');
    }
    await ensureRelation(this.prisma.faction, projectId, dto.targetFactionId, 'targetFactionId');
    return this.prisma.factionRelation.create({
      data: {
        ...normalizeEntityData(dto, 'factionRelation'),
        targetFactionId: dto.targetFactionId.trim(),
        sourceFactionId: factionId,
        projectId,
        isCurrent: dto.isCurrent ?? true,
        canonStatus: 'draft',
      },
    });
  }

  async updateRelation(projectId: string, factionId: string, relationId: string, dto: UpdateFactionRelationDto) {
    validateEntityWrite(dto, 'factionRelation', true, 'targetFactionId', []);
    await this.getRelation(projectId, factionId, relationId);
    if (dto.targetFactionId !== undefined && dto.targetFactionId.trim() === factionId) {
      throw new BadRequestException('targetFactionId cannot be the source faction itself');
    }
    await ensureRelation(this.prisma.faction, projectId, dto.targetFactionId, 'targetFactionId');
    return this.prisma.factionRelation.update({ where: { id: relationId }, data: normalizeEntityData(dto, 'factionRelation') });
  }

  async deleteRelation(projectId: string, factionId: string, relationId: string) {
    return writeScoped(() => this.getRelation(projectId, factionId, relationId), () => this.prisma.factionRelation.update({ where: { id: relationId }, data: { deletedAt: new Date() } }));
  }

  async listRules(projectId: string, factionId: string) {
    return listScoped(this.prisma.factionRule, { where: { projectId, factionId, worldRule: { deletedAt: null } }, orderBy: ruleOrderBy }, () => this.getFaction(projectId, factionId));
  }

  async getRule(projectId: string, factionId: string, factionRuleId: string) {
    return getActive(this.prisma.factionRule, { id: factionRuleId, projectId, factionId }, `FactionRule ${factionRuleId} not found in faction ${factionId}`, () => this.getFaction(projectId, factionId));
  }

  async createRule(projectId: string, factionId: string, dto: CreateFactionRuleDto) {
    return createChild(this.prisma.factionRule, dto, { projectId, factionId }, 'rule', [
      () => this.getFaction(projectId, factionId),
      () => ensureRelation(this.prisma.worldRule, projectId, dto.worldRuleId, 'worldRuleId'),
    ]);
  }

  async updateRule(projectId: string, factionId: string, factionRuleId: string, dto: UpdateFactionRuleDto) {
    return updateChild(this.prisma.factionRule, factionRuleId, dto, 'rule', [
      () => this.getRule(projectId, factionId, factionRuleId),
      () => ensureRelation(this.prisma.worldRule, projectId, dto.worldRuleId, 'worldRuleId'),
    ]);
  }

  async deleteRule(projectId: string, factionId: string, factionRuleId: string) {
    return writeScoped(() => this.getRule(projectId, factionId, factionRuleId), () => this.prisma.factionRule.delete({ where: { id: factionRuleId } }));
  }

  private buildFactionListWhere(projectId: string, query: ListFactionsQueryDto) {
    const where: Record<string, unknown> = { projectId, deletedAt: null };
    const canonStatus = readQueryString(query.canonStatus, 'canonStatus');
    if (canonStatus) {
      if (!allowedCanonStatuses.has(canonStatus)) {
        throw new BadRequestException('canonStatus must be draft, confirmed, or archived');
      }
      where.canonStatus = canonStatus;
    }
    const status = readQueryString(query.status, 'status');
    if (status) where.status = status;
    const factionType = readQueryString(query.factionType, 'factionType');
    if (factionType) where.factionType = factionType;
    const narrativeRole = readQueryString(query.narrativeRole, 'narrativeRole');
    if (narrativeRole) where.narrativeRole = narrativeRole;
    const parentId = readQueryString(query.parentId, 'parentId');
    if (parentId) {
      where.parentId = parentId === 'null' ? null : parentId;
    }
    const keyword = readQueryString(query.keyword, 'keyword');
    if (keyword) {
      where.OR = [
        { name: { contains: keyword, mode: 'insensitive' } },
        { summary: { contains: keyword, mode: 'insensitive' } },
        { description: { contains: keyword, mode: 'insensitive' } },
        { ideology: { contains: keyword, mode: 'insensitive' } },
        { goal: { contains: keyword, mode: 'insensitive' } },
      ];
    }
    return where;
  }

  private parsePagination(query: ListFactionsQueryDto) {
    const page = parsePositiveInteger(query.page, DEFAULT_PAGE, 'page');
    const requestedPageSize = parsePositiveInteger(query.pageSize, DEFAULT_PAGE_SIZE, 'pageSize');
    const pageSize = Math.min(requestedPageSize, MAX_PAGE_SIZE);
    return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
  }

  private async ensureProject(projectId: string) {
    await ensureActiveProject(this.prisma.project, projectId);
  }

  private async ensureParentFactionBoundary(projectId: string, parentId?: string | null, selfId?: string) {
    await ensureParent(this.prisma.faction, projectId, parentId, 'faction', selfId);
  }



}
