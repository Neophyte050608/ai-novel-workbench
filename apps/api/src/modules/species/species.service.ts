import { getActive, normalizeAliases, ensureActiveProject, listScoped, writeScoped, validateEntityWrite, ensureRelation, normalizeEntityData, createChild, updateChild, ensureParent, createRecord, updateRecord } from '../../common/entity-crud/entity-crud.helpers';
import { CreateSpeciesDto, UpdateSpeciesDto, CreateSpeciesTraitDto, UpdateSpeciesTraitDto, CreateSpeciesAbilityDto, UpdateSpeciesAbilityDto, CreateSpeciesRuleDto, UpdateSpeciesRuleDto } from './species.dto';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { Species } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { confirmedAssets } from '../../common/queries/confirmed-assets';
import { lockHierarchy } from '../../infrastructure/prisma/row-lock';

const speciesOrderBy = [{ importance: 'desc' as const }, { orderIndex: 'asc' as const }, { updatedAt: 'desc' as const }];
const traitOrderBy = [{ importance: 'desc' as const }, { updatedAt: 'desc' as const }];
const abilityOrderBy = [{ importance: 'desc' as const }, { updatedAt: 'desc' as const }];
const ruleOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];


@Injectable()
export class SpeciesService {
  constructor(private readonly prisma: PrismaService) { }

  listForContext(projectId: string, take: number) {
    return listScoped(this.prisma.species, confirmedAssets(projectId, take));
  }

  async listNameDirectoryForContext(projectId: string): Promise<{ id: string; name: string; aliases: string[] }[]> {
    await this.ensureProject(projectId);
    return this.prisma.species.findMany({
      where: { projectId, deletedAt: null },
      orderBy: { id: 'asc' },
      select: { id: true, name: true, aliases: true },
    });
  }

  async listSelectedForContext(projectId: string, ids: readonly string[]): Promise<Species[]> {
    const selectedIds = [...new Set(ids)];
    if (!selectedIds.length) return [];
    await this.ensureProject(projectId);
    const rows = await this.prisma.species.findMany({
      where: { projectId, deletedAt: null, id: { in: selectedIds } },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return selectedIds.map((id) => {
      const row = byId.get(id);
      if (!row) throw new NotFoundException(`Species ${id} not found in project ${projectId}`);
      return row;
    });
  }

  async listSpecies(projectId: string) {
    return listScoped(this.prisma.species, { where: { projectId, deletedAt: null }, orderBy: speciesOrderBy }, () => this.ensureProject(projectId));
  }

  async getSpecies(projectId: string, speciesId: string) {
    return getActive(this.prisma.species, { id: speciesId, projectId, deletedAt: null }, `Species ${speciesId} not found in project ${projectId}`, () => this.ensureProject(projectId));
  }

  async createSpecies(projectId: string, dto: CreateSpeciesDto) {
    if (dto?.parentId !== undefined && dto.parentId !== null) {
      return this.prisma.$transaction(async (tx) => {
        await lockHierarchy(tx, projectId, 'species');
        return new SpeciesService(tx as unknown as PrismaService).createSpeciesRecord(projectId, dto);
      });
    }
    return this.createSpeciesRecord(projectId, dto);
  }

  private async createSpeciesRecord(projectId: string, dto: CreateSpeciesDto) {
    validateEntityWrite(dto, 'species', false, 'name', ['importance', 'orderIndex']);
    return createRecord(this.prisma.species, dto, { projectId }, 'species', [
      () => this.ensureProject(projectId),
      () => this.ensureParentSpeciesBoundary(projectId, dto.parentId),
    ], () => ({
      aliases: normalizeAliases(dto.aliases),
    }));
  }

  async updateSpecies(projectId: string, speciesId: string, dto: UpdateSpeciesDto) {
    if (Object.prototype.hasOwnProperty.call(dto ?? {}, 'parentId')) {
      return this.prisma.$transaction(async (tx) => {
        await lockHierarchy(tx, projectId, 'species');
        return new SpeciesService(tx as unknown as PrismaService).updateSpeciesRecord(projectId, speciesId, dto);
      });
    }
    return this.updateSpeciesRecord(projectId, speciesId, dto);
  }

  private async updateSpeciesRecord(projectId: string, speciesId: string, dto: UpdateSpeciesDto) {
    validateEntityWrite(dto, 'species', true, 'name', ['importance', 'orderIndex']);
    return updateRecord(this.prisma.species, speciesId, dto, 'species', [
      () => this.getSpecies(projectId, speciesId),
      () => this.ensureParentSpeciesBoundary(projectId, dto.parentId ?? undefined, speciesId),
    ], () => ({
      aliases: dto.aliases === undefined ? undefined : normalizeAliases(dto.aliases),
    }));
  }

  async deleteSpecies(projectId: string, speciesId: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockHierarchy(tx, projectId, 'species');
      await new SpeciesService(tx as unknown as PrismaService).getSpecies(projectId, speciesId);
      await tx.species.updateMany({ where: { projectId, parentId: speciesId, deletedAt: null }, data: { parentId: null } });
      return tx.species.update({ where: { id: speciesId }, data: { deletedAt: new Date() } });
    });
  }

  async confirmSpecies(projectId: string, speciesId: string) {
    return writeScoped(() => this.getSpecies(projectId, speciesId), () => this.prisma.species.update({ where: { id: speciesId }, data: { canonStatus: 'confirmed' } }));
  }

  async archiveSpecies(projectId: string, speciesId: string) {
    return writeScoped(() => this.getSpecies(projectId, speciesId), () => this.prisma.species.update({ where: { id: speciesId }, data: { canonStatus: 'archived' } }));
  }

  async getProfile(projectId: string, speciesId: string) {
    const species = await this.getSpecies(projectId, speciesId);
    const [traits, abilities, rules] = await Promise.all([
      this.prisma.speciesTrait.findMany({ where: { projectId, speciesId, deletedAt: null }, orderBy: traitOrderBy }),
      this.prisma.speciesAbility.findMany({ where: { projectId, speciesId, deletedAt: null }, orderBy: abilityOrderBy }),
      this.prisma.speciesRule.findMany({ where: { projectId, speciesId, worldRule: { deletedAt: null } }, orderBy: ruleOrderBy }),
    ]);
    return { species, traits, abilities, rules };
  }

  async listTraits(projectId: string, speciesId: string) {
    return listScoped(this.prisma.speciesTrait, { where: { projectId, speciesId, deletedAt: null }, orderBy: traitOrderBy }, () => this.getSpecies(projectId, speciesId));
  }

  async getTrait(projectId: string, speciesId: string, traitId: string) {
    return getActive(this.prisma.speciesTrait, { id: traitId, projectId, speciesId, deletedAt: null }, `SpeciesTrait ${traitId} not found in species ${speciesId}`, () => this.getSpecies(projectId, speciesId));
  }

  async createTrait(projectId: string, speciesId: string, dto: CreateSpeciesTraitDto) {
    validateEntityWrite(dto, 'speciesTrait', false, 'name', ['importance']);
    return createRecord(this.prisma.speciesTrait, dto, { projectId, speciesId }, 'speciesTrait', [
      () => this.getSpecies(projectId, speciesId),
    ], () => ({}));
  }

  async updateTrait(projectId: string, speciesId: string, traitId: string, dto: UpdateSpeciesTraitDto) {
    validateEntityWrite(dto, 'speciesTrait', true, 'name', ['importance']);
    return writeScoped(() => this.getTrait(projectId, speciesId, traitId), () => this.prisma.speciesTrait.update({ where: { id: traitId }, data: normalizeEntityData(dto, 'speciesTrait') }));
  }

  async deleteTrait(projectId: string, speciesId: string, traitId: string) {
    return writeScoped(() => this.getTrait(projectId, speciesId, traitId), () => this.prisma.speciesTrait.update({ where: { id: traitId }, data: { deletedAt: new Date() } }));
  }

  async listAbilities(projectId: string, speciesId: string) {
    return listScoped(this.prisma.speciesAbility, { where: { projectId, speciesId, deletedAt: null }, orderBy: abilityOrderBy }, () => this.getSpecies(projectId, speciesId));
  }

  async getAbility(projectId: string, speciesId: string, abilityId: string) {
    return getActive(this.prisma.speciesAbility, { id: abilityId, projectId, speciesId, deletedAt: null }, `SpeciesAbility ${abilityId} not found in species ${speciesId}`, () => this.getSpecies(projectId, speciesId));
  }

  async createAbility(projectId: string, speciesId: string, dto: CreateSpeciesAbilityDto) {
    validateEntityWrite(dto, 'speciesAbility', false, 'name', ['importance']);
    return createRecord(this.prisma.speciesAbility, dto, { projectId, speciesId }, 'speciesAbility', [
      () => this.getSpecies(projectId, speciesId),
    ], () => ({
      aliases: normalizeAliases(dto.aliases),
    }));
  }

  async updateAbility(projectId: string, speciesId: string, abilityId: string, dto: UpdateSpeciesAbilityDto) {
    validateEntityWrite(dto, 'speciesAbility', true, 'name', ['importance']);
    return updateRecord(this.prisma.speciesAbility, abilityId, dto, 'speciesAbility', [
      () => this.getAbility(projectId, speciesId, abilityId),
    ], () => ({
      aliases: dto.aliases === undefined ? undefined : normalizeAliases(dto.aliases),
    }));
  }

  async deleteAbility(projectId: string, speciesId: string, abilityId: string) {
    return writeScoped(() => this.getAbility(projectId, speciesId, abilityId), () => this.prisma.speciesAbility.update({ where: { id: abilityId }, data: { deletedAt: new Date() } }));
  }

  async listRules(projectId: string, speciesId: string) {
    return listScoped(this.prisma.speciesRule, { where: { projectId, speciesId, worldRule: { deletedAt: null } }, orderBy: ruleOrderBy }, () => this.getSpecies(projectId, speciesId));
  }

  async getRule(projectId: string, speciesId: string, speciesRuleId: string) {
    return getActive(this.prisma.speciesRule, { id: speciesRuleId, projectId, speciesId }, `SpeciesRule ${speciesRuleId} not found in species ${speciesId}`, () => this.getSpecies(projectId, speciesId));
  }

  async createRule(projectId: string, speciesId: string, dto: CreateSpeciesRuleDto) {
    return createChild(this.prisma.speciesRule, dto, { projectId, speciesId }, 'rule', [
      () => this.getSpecies(projectId, speciesId),
      () => ensureRelation(this.prisma.worldRule, projectId, dto.worldRuleId, 'worldRuleId'),
    ]);
  }

  async updateRule(projectId: string, speciesId: string, speciesRuleId: string, dto: UpdateSpeciesRuleDto) {
    return updateChild(this.prisma.speciesRule, speciesRuleId, dto, 'rule', [
      () => this.getRule(projectId, speciesId, speciesRuleId),
      () => ensureRelation(this.prisma.worldRule, projectId, dto.worldRuleId, 'worldRuleId'),
    ]);
  }

  async deleteRule(projectId: string, speciesId: string, speciesRuleId: string) {
    return writeScoped(() => this.getRule(projectId, speciesId, speciesRuleId), () => this.prisma.speciesRule.delete({ where: { id: speciesRuleId } }));
  }

  private async ensureProject(projectId: string) {
    await ensureActiveProject(this.prisma.project, projectId);
  }

  private async ensureParentSpeciesBoundary(projectId: string, parentId?: string | null, selfId?: string) {
    await ensureParent(this.prisma.species, projectId, parentId, 'species', selfId);
  }



}
