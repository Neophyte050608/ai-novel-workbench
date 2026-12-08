import { getActive, ensureActiveProject, listScoped, writeScoped, validateEntityWrite, ensureRelation, normalizeEntityData, createChild, updateChild } from '../../common/entity-crud/entity-crud.helpers';
import { CreateAbilityDto, UpdateAbilityDto, CreateAbilityRuleDto, UpdateAbilityRuleDto } from './abilities.dto';
import { Injectable } from '@nestjs/common';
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

  async listAbilities(projectId: string) {
    return listScoped(this.prisma.ability, { where: { projectId, deletedAt: null }, orderBy: abilityOrderBy }, () => this.ensureProject(projectId));
  }
  async getAbility(projectId: string, abilityId: string) {
    return getActive(this.prisma.ability, { id: abilityId, projectId, deletedAt: null }, `Ability ${abilityId} not found in project ${projectId}`, () => this.ensureProject(projectId));
  }
  async createAbility(projectId: string, dto: CreateAbilityDto) {
    validateEntityWrite(dto, 'ability', false, 'name', ['importance', 'orderIndex']);
    return writeScoped(() => this.ensureProject(projectId), () => this.prisma.ability.create({ data: { ...normalizeEntityData(dto, 'ability'), name: dto.name.trim(), aliases: this.normalizeAliases(dto.aliases), projectId, canonStatus: 'draft' } }));
  }
  async updateAbility(projectId: string, abilityId: string, dto: UpdateAbilityDto) {
    validateEntityWrite(dto, 'ability', true, 'name', ['importance', 'orderIndex']);
    return writeScoped(() => this.getAbility(projectId, abilityId), () => this.prisma.ability.update({ where: { id: abilityId }, data: { ...normalizeEntityData(dto, 'ability'), aliases: dto.aliases === undefined ? undefined : this.normalizeAliases(dto.aliases) } }));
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
    const rules = await this.prisma.abilityRule.findMany({ where: { projectId, abilityId }, orderBy: ruleOrderBy });
    return { ability, rules };
  }

  async listRules(projectId: string, abilityId: string) {
    return listScoped(this.prisma.abilityRule, { where: { projectId, abilityId }, orderBy: ruleOrderBy }, () => this.getAbility(projectId, abilityId));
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



  private normalizeAliases(aliases: string[] | undefined) {
    return aliases?.map((alias) => alias.trim()).filter((alias) => alias.length > 0) ?? [];
  }
}
