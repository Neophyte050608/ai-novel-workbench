import { getActive, normalizeAliases, ensureActiveProject, listScoped, writeScoped, validateEntityWrite, ensureRelation, normalizeEntityData, createChild, updateChild, ensureParent, editedFieldStatus, createRecord } from '../../common/entity-crud/entity-crud.helpers';
import { CreateLocationDto, UpdateLocationDto, CreateLocationStateDto, UpdateLocationStateDto, CreateLocationRuleDto, UpdateLocationRuleDto, CreateLocationFactionDto, UpdateLocationFactionDto } from './locations.dto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { confirmedAssets } from '../../common/queries/confirmed-assets';
import { toPrismaNullableJson } from '../../common/validation/write-input';
import { lockHierarchy } from '../../infrastructure/prisma/row-lock';
import { storyLocationFields } from '@ai-novel/shared-types';
import { assertAvailableStoryIdentity, storyCompletionData, storyDossierData } from '../../common/validation/story-dossier';

const locationOrderBy = [{ importance: 'desc' as const }, { orderIndex: 'asc' as const }, { updatedAt: 'desc' as const }];
const stateOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];
const latestStateOrderBy = [{ orderIndex: 'desc' as const }, { createdAt: 'desc' as const }];
const ruleOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];
const factionOrderBy = [{ createdAt: 'asc' as const }];


@Injectable()
export class LocationsService {
  constructor(private readonly prisma: PrismaService) { }

  listForContext(projectId: string, take: number) {
    return listScoped(this.prisma.location, confirmedAssets(projectId, take));
  }

  listNameDirectoryForContext(projectId: string) {
    return this.prisma.location.findMany({
      where: { projectId, deletedAt: null, canonStatus: 'confirmed' }, select: { id: true, name: true, aliases: true },
    });
  }

  findConfirmedForContext(projectId: string, id: string) {
    return this.prisma.location.findFirst({ where: { id, projectId, deletedAt: null, canonStatus: 'confirmed' } });
  }

  async createFromStoryDraft(client: Prisma.TransactionClient, projectId: string, draftId: string, payload: Record<string, unknown>, schemaVersion: unknown) {
    const data = storyDossierData(payload, storyLocationFields, schemaVersion);
    await this.ensureStoryIdentity(client, projectId, data);
    return client.location.create({
      data: { ...data, projectId, canonStatus: 'confirmed', sourceType: 'generated_draft', sourceId: draftId },
    });
  }

  async completeFromStoryDraft(client: Prisma.TransactionClient, projectId: string, id: string, payload: Record<string, unknown>, metadata: Record<string, unknown>) {
    await client.$queryRaw`SELECT "id" FROM "Location" WHERE "id" = ${id} AND "projectId" = ${projectId} FOR UPDATE`;
    const entity = await client.location.findFirst({ where: { id, projectId, deletedAt: null } });
    if (!entity || entity.canonStatus === 'archived') throw new BadRequestException('补全目标不可用');
    const data = storyCompletionData(entity, payload, metadata, storyLocationFields) as Prisma.LocationUpdateInput;
    if ('name' in payload || 'aliases' in payload) {
      await this.ensureStoryIdentity(client, projectId, {
        name: typeof data.name === 'string' ? data.name : entity.name,
        aliases: Array.isArray(data.aliases) ? data.aliases : entity.aliases,
      }, id);
    }
    return client.location.update({ where: { id }, data });
  }

  private async ensureStoryIdentity(client: Prisma.TransactionClient, projectId: string, identity: { name: string; aliases: string[] }, excludeId?: string) {
    const records = await client.location.findMany({ where: { projectId, deletedAt: null }, select: { id: true, name: true, aliases: true } });
    assertAvailableStoryIdentity(identity, records, excludeId);
  }

  async listLocations(projectId: string) {
    return listScoped(this.prisma.location, { where: { projectId, deletedAt: null }, orderBy: locationOrderBy }, () => this.ensureProject(projectId));
  }

  async getLocation(projectId: string, locationId: string) {
    return getActive(this.prisma.location, { id: locationId, projectId, deletedAt: null }, `Location ${locationId} not found in project ${projectId}`, () => this.ensureProject(projectId));
  }

  async listSelectedForContext(projectId: string, ids: readonly string[]) {
    if (!ids.length) return [];
    await this.ensureProject(projectId);
    const rows = await this.prisma.location.findMany({ where: { projectId, id: { in: [...ids] }, deletedAt: null } });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.map((id) => {
      const row = byId.get(id);
      if (!row) throw new NotFoundException(`Location ${id} not found in project ${projectId}`);
      return row;
    });
  }

  async createLocation(projectId: string, dto: CreateLocationDto) {
    if (dto?.parentId !== undefined && dto.parentId !== null) {
      return this.prisma.$transaction(async (tx) => {
        await lockHierarchy(tx, projectId, 'location');
        return new LocationsService(tx as unknown as PrismaService).createLocationRecord(projectId, dto);
      });
    }
    return this.createLocationRecord(projectId, dto);
  }

  private async createLocationRecord(projectId: string, dto: CreateLocationDto) {
    validateEntityWrite(dto, 'location', false, 'name', ['importance', 'orderIndex']);
    return createRecord(this.prisma.location, dto, { projectId }, 'location', [
      () => this.ensureProject(projectId),
      () => this.ensureParentLocationBoundary(projectId, dto.parentId),
    ], () => ({
      aliases: normalizeAliases(dto.aliases),
    }));
  }

  async updateLocation(projectId: string, locationId: string, dto: UpdateLocationDto) {
    return this.prisma.$transaction(async (tx) => {
      if (Object.prototype.hasOwnProperty.call(dto ?? {}, 'parentId')) await lockHierarchy(tx, projectId, 'location');
      await tx.$queryRaw`SELECT "id" FROM "Location" WHERE "id" = ${locationId} AND "projectId" = ${projectId} FOR UPDATE`;
      return new LocationsService(tx as unknown as PrismaService).updateLocationRecord(projectId, locationId, dto);
    });
  }

  private async updateLocationRecord(projectId: string, locationId: string, dto: UpdateLocationDto) {
    validateEntityWrite(dto, 'location', true, 'name', ['importance', 'orderIndex']);
    const existing = await this.getLocation(projectId, locationId);
    await this.ensureParentLocationBoundary(projectId, dto.parentId ?? undefined, locationId);
    const fieldStatus = editedFieldStatus(existing.fieldStatus, dto);

    return this.prisma.location.update({
      where: { id: locationId },
      data: {
        ...normalizeEntityData(dto, 'location'),
        fieldStatus: dto.fieldStatus === undefined ? (fieldStatus as Prisma.InputJsonObject) : toPrismaNullableJson(dto.fieldStatus),
        aliases: dto.aliases === undefined ? undefined : normalizeAliases(dto.aliases),
      },
    });
  }

  async deleteLocation(projectId: string, locationId: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockHierarchy(tx, projectId, 'location');
      await new LocationsService(tx as unknown as PrismaService).getLocation(projectId, locationId);
      await tx.location.updateMany({ where: { projectId, parentId: locationId, deletedAt: null }, data: { parentId: null } });
      return tx.location.update({ where: { id: locationId }, data: { deletedAt: new Date() } });
    });
  }

  async confirmLocation(projectId: string, locationId: string) {
    return writeScoped(() => this.getLocation(projectId, locationId), () => this.prisma.location.update({ where: { id: locationId }, data: { canonStatus: 'confirmed' } }));
  }

  async archiveLocation(projectId: string, locationId: string) {
    return writeScoped(() => this.getLocation(projectId, locationId), () => this.prisma.location.update({ where: { id: locationId }, data: { canonStatus: 'archived' } }));
  }

  async getProfile(projectId: string, locationId: string) {
    const location = await this.getLocation(projectId, locationId);
    const [latestState, rules, factions] = await Promise.all([
      this.prisma.locationState.findFirst({ where: { projectId, locationId }, orderBy: latestStateOrderBy }),
      this.prisma.locationRule.findMany({ where: { projectId, locationId, worldRule: { deletedAt: null } }, orderBy: ruleOrderBy }),
      this.prisma.locationFaction.findMany({ where: { projectId, locationId, deletedAt: null, isCurrent: true, faction: { deletedAt: null } }, orderBy: factionOrderBy }),
    ]);
    return { location, latestState, rules, factions };
  }

  async listStates(projectId: string, locationId: string) {
    return listScoped(this.prisma.locationState, { where: { projectId, locationId }, orderBy: stateOrderBy }, () => this.getLocation(projectId, locationId));
  }

  async getState(projectId: string, locationId: string, stateId: string) {
    return getActive(this.prisma.locationState, { id: stateId, projectId, locationId }, `LocationState ${stateId} not found in location ${locationId}`, () => this.getLocation(projectId, locationId));
  }

  async createState(projectId: string, locationId: string, dto: CreateLocationStateDto) {
    return createChild(this.prisma.locationState, dto, { projectId, locationId }, 'locationState', [
      () => this.getLocation(projectId, locationId),
      () => ensureRelation(this.prisma.chapter, projectId, dto.chapterId, 'chapterId'),
    ]);
  }

  async updateState(projectId: string, locationId: string, stateId: string, dto: UpdateLocationStateDto) {
    return updateChild(this.prisma.locationState, stateId, dto, 'locationState', [
      () => this.getState(projectId, locationId, stateId),
      () => ensureRelation(this.prisma.chapter, projectId, dto.chapterId ?? undefined, 'chapterId'),
    ]);
  }

  async deleteState(projectId: string, locationId: string, stateId: string) {
    return writeScoped(() => this.getState(projectId, locationId, stateId), () => this.prisma.locationState.delete({ where: { id: stateId } }));
  }

  async listRules(projectId: string, locationId: string) {
    return listScoped(this.prisma.locationRule, { where: { projectId, locationId, worldRule: { deletedAt: null } }, orderBy: ruleOrderBy }, () => this.getLocation(projectId, locationId));
  }

  async getRule(projectId: string, locationId: string, locationRuleId: string) {
    return getActive(this.prisma.locationRule, { id: locationRuleId, projectId, locationId }, `LocationRule ${locationRuleId} not found in location ${locationId}`, () => this.getLocation(projectId, locationId));
  }

  async createRule(projectId: string, locationId: string, dto: CreateLocationRuleDto) {
    return createChild(this.prisma.locationRule, dto, { projectId, locationId }, 'rule', [
      () => this.getLocation(projectId, locationId),
      () => ensureRelation(this.prisma.worldRule, projectId, dto.worldRuleId, 'worldRuleId'),
    ]);
  }

  async updateRule(projectId: string, locationId: string, locationRuleId: string, dto: UpdateLocationRuleDto) {
    return updateChild(this.prisma.locationRule, locationRuleId, dto, 'rule', [
      () => this.getRule(projectId, locationId, locationRuleId),
      () => ensureRelation(this.prisma.worldRule, projectId, dto.worldRuleId, 'worldRuleId'),
    ]);
  }

  async deleteRule(projectId: string, locationId: string, locationRuleId: string) {
    return writeScoped(() => this.getRule(projectId, locationId, locationRuleId), () => this.prisma.locationRule.delete({ where: { id: locationRuleId } }));
  }

  async listFactions(projectId: string, locationId: string) {
    await this.getLocation(projectId, locationId);
    return this.prisma.locationFaction.findMany({ where: { projectId, locationId, deletedAt: null, faction: { deletedAt: null } }, orderBy: factionOrderBy });
  }

  async getFaction(projectId: string, locationId: string, locationFactionId: string) {
    return getActive(this.prisma.locationFaction, { id: locationFactionId, projectId, locationId, deletedAt: null }, `LocationFaction ${locationFactionId} not found in location ${locationId}`, () => this.getLocation(projectId, locationId));
  }

  async createFaction(projectId: string, locationId: string, dto: CreateLocationFactionDto) {
    validateEntityWrite(dto, 'locationFaction', false, 'factionId', []);
    return createRecord(this.prisma.locationFaction, dto, { projectId, locationId }, 'locationFaction', [
      () => this.getLocation(projectId, locationId),
      () => ensureRelation(this.prisma.faction, projectId, dto.factionId, 'factionId'),
    ], () => ({
      factionId: dto.factionId.trim(),
      isCurrent: dto.isCurrent ?? true,
    }));
  }

  async updateFaction(projectId: string, locationId: string, locationFactionId: string, dto: UpdateLocationFactionDto) {
    validateEntityWrite(dto, 'locationFaction', true, 'factionId', []);
    return writeScoped(async () => {
      await this.getFaction(projectId, locationId, locationFactionId);
      await ensureRelation(this.prisma.faction, projectId, dto.factionId, 'factionId');
    }, () => this.prisma.locationFaction.update({ where: { id: locationFactionId }, data: normalizeEntityData(dto, 'locationFaction') }));
  }

  async deleteFaction(projectId: string, locationId: string, locationFactionId: string) {
    return writeScoped(() => this.getFaction(projectId, locationId, locationFactionId), () => this.prisma.locationFaction.update({ where: { id: locationFactionId }, data: { deletedAt: new Date() } }));
  }

  private async ensureProject(projectId: string) {
    await ensureActiveProject(this.prisma.project, projectId);
  }

  private async ensureParentLocationBoundary(projectId: string, parentId?: string | null, selfId?: string) {
    await ensureParent(this.prisma.location, projectId, parentId, 'location', selfId);
  }



}
