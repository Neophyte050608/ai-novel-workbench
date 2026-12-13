import { getActive, normalizeAliases, ensureActiveProject, listScoped, writeScoped, validateEntityWrite, ensureRelation, createChild, updateChild, createRecord, updateRecord } from '../../common/entity-crud/entity-crud.helpers';
import { CreateAbilityDto, UpdateAbilityDto, CreateAbilityRuleDto, UpdateAbilityRuleDto } from './abilities.dto';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { Ability } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { confirmedAssets } from '../../common/queries/confirmed-assets';

const abilityOrderBy = [{ importance: 'desc' as const }, { orderIndex: 'asc' as const }, { updatedAt: 'desc' as const }];
const ruleOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];

@Injectable()
export class AbilitiesService {
  constructor(private readonly prisma: PrismaService) { }

  listForContext(projectId: string, take: number) {
    return listScoped(this.prisma.ability, confirmedAssets(projectId, take));
  }

  async listNameDirectoryForContext(projectId: string): Promise<{ id: string; name: string; aliases: string[] }[]> {
    await this.ensureProject(projectId);
    return this.prisma.ability.findMany({
      where: { projectId, deletedAt: null },
      orderBy: { id: 'asc' },
      select: { id: true, name: true, aliases: true },
    });
  }

  async listSelectedForContext(projectId: string, ids: readonly string[]): Promise<Ability[]> {
    const selectedIds = [...new Set(ids)];
    if (!selectedIds.length) return [];
    await this.ensureProject(projectId);
    const rows = await this.prisma.ability.findMany({
      where: { projectId, deletedAt: null, id: { in: selectedIds } },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return selectedIds.map((id) => {
      const row = byId.get(id);
      if (!row) throw new NotFoundException(`Ability ${id} not found in project ${projectId}`);
      return row;
    });
  }

  async listAbilities(projectId: string) {
    return listScoped(this.prisma.ability, { where: { projectId, deletedAt: null }, orderBy: abilityOrderBy }, () => this.ensureProject(projectId));
  }
  async getAbility(projectId: string, abilityId: string) {
    return getActive(this.prisma.ability, { id: abilityId, projectId, deletedAt: null }, `Ability ${abilityId} not found in project ${projectId}`, () => this.ensureProject(projectId));
  }
  async createAbility(projectId: string, dto: CreateAbilityDto) {
    validateEntityWrite(dto, 'ability', false, 'name', ['importance', 'orderIndex']);
    return createRecord(this.prisma.ability, dto, { projectId }, 'ability', [
      () => this.ensureProject(projectId),
    ], () => ({
      aliases: normalizeAliases(dto.aliases),
    }));
  }
  async updateAbility(projectId: string, abilityId: string, dto: UpdateAbilityDto) {
    validateEntityWrite(dto, 'ability', true, 'name', ['importance', 'orderIndex']);
    return updateRecord(this.prisma.ability, abilityId, dto, 'ability', [
      () => this.getAbility(projectId, abilityId),
    ], () => ({
      aliases: dto.aliases === undefined ? undefined : normalizeAliases(dto.aliases),
    }));
  }
  async deleteAbility(projectId: string, abilityId: string) {
    return writeScoped(() => this.getAbility(projectId, abilityId), () => this.prisma.ability.update({ where: { id: abilityId }, data: { deletedAt: new Date() } }));
  }
  async confirmAbility(projectId: string, abilityId: string) {
    return writeScoped(() => this.getAbility(projectId, abilityId), () => this.prisma.ability.update({ where: { id: abilityId }, data: { canonStatus: 'confirmed' } }));
  }
  async archiveAbility(projectId: string, abilityId: string) {
    return writeScoped(() => this.getAbility(projectId, abilityId), () => this.prisma.ability.update({ where: { id: abilityId }, data: { canonStatus: 'archived' } }));
  }
  async getProfile(projectId: string, abilityId: string) {
    const ability = await this.getAbility(projectId, abilityId);
    const rules = await this.prisma.abilityRule.findMany({ where: { projectId, abilityId, worldRule: { deletedAt: null } }, orderBy: ruleOrderBy });
    return { ability, rules };
  }

  async listRules(projectId: string, abilityId: string) {
    return listScoped(this.prisma.abilityRule, { where: { projectId, abilityId, worldRule: { deletedAt: null } }, orderBy: ruleOrderBy }, () => this.getAbility(projectId, abilityId));
  }
  async getRule(projectId: string, abilityId: string, abilityRuleId: string) {
    return getActive(this.prisma.abilityRule, { id: abilityRuleId, projectId, abilityId }, `AbilityRule ${abilityRuleId} not found in ability ${abilityId}`, () => this.getAbility(projectId, abilityId));
  }
  async createRule(projectId: string, abilityId: string, dto: CreateAbilityRuleDto) {
    return createChild(this.prisma.abilityRule, dto, { projectId, abilityId }, 'rule', [
      () => this.getAbility(projectId, abilityId),
      () => ensureRelation(this.prisma.worldRule, projectId, dto.worldRuleId, 'worldRuleId'),
    ]);
  }
  async updateRule(projectId: string, abilityId: string, abilityRuleId: string, dto: UpdateAbilityRuleDto) {
    return updateChild(this.prisma.abilityRule, abilityRuleId, dto, 'rule', [
      () => this.getRule(projectId, abilityId, abilityRuleId),
      () => ensureRelation(this.prisma.worldRule, projectId, dto.worldRuleId, 'worldRuleId'),
    ]);
  }
  async deleteRule(projectId: string, abilityId: string, abilityRuleId: string) {
    return writeScoped(() => this.getRule(projectId, abilityId, abilityRuleId), () => this.prisma.abilityRule.delete({ where: { id: abilityRuleId } }));
  }

  private async ensureProject(projectId: string) {
    await ensureActiveProject(this.prisma.project, projectId);
  }




}
