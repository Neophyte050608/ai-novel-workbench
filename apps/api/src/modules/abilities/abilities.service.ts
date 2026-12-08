import { getActive, ensureActiveProject, listScoped, writeScoped, normalizeStrings, validateEntityWrite, ensureRelation } from '../../common/entity-crud/entity-crud.helpers';
import { CreateAbilityDto, UpdateAbilityDto, CreateAbilityRuleDto, UpdateAbilityRuleDto } from './abilities.dto';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { confirmedAssets } from '../../common/queries/confirmed-assets';

const abilityOrderBy = [{ importance: 'desc' as const }, { orderIndex: 'asc' as const }, { updatedAt: 'desc' as const }];
const ruleOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];
type AbilityData = Omit<UpdateAbilityDto, never>;
type RuleData = Omit<UpdateAbilityRuleDto, never>;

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
    return writeScoped(() => this.ensureProject(projectId), () => this.prisma.ability.create({ data: { ...this.normalizeAbilityData(dto), name: dto.name.trim(), aliases: this.normalizeAliases(dto.aliases), projectId, canonStatus: 'draft' } }));
  }
  async updateAbility(projectId: string, abilityId: string, dto: UpdateAbilityDto) {
    validateEntityWrite(dto, 'ability', true, 'name', ['importance', 'orderIndex']);
    return writeScoped(() => this.getAbility(projectId, abilityId), () => this.prisma.ability.update({ where: { id: abilityId }, data: { ...this.normalizeAbilityData(dto), aliases: dto.aliases === undefined ? undefined : this.normalizeAliases(dto.aliases) } }));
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
    validateEntityWrite(dto, 'rule', false, 'worldRuleId', ['orderIndex']);
    return writeScoped(async () => {
      await this.getAbility(projectId, abilityId);
      await this.ensureWorldRuleBoundary(projectId, dto.worldRuleId);
    }, () => this.prisma.abilityRule.create({ data: { ...this.normalizeRuleData(dto), worldRuleId: dto.worldRuleId.trim(), projectId, abilityId } }));
  }
  async updateRule(projectId: string, abilityId: string, abilityRuleId: string, dto: UpdateAbilityRuleDto) {
    validateEntityWrite(dto, 'rule', true, 'worldRuleId', ['orderIndex']);
    return writeScoped(async () => {
      await this.getRule(projectId, abilityId, abilityRuleId);
      await this.ensureWorldRuleBoundary(projectId, dto.worldRuleId);
    }, () => this.prisma.abilityRule.update({ where: { id: abilityRuleId }, data: this.normalizeRuleData(dto) }));
  }
  async deleteRule(projectId: string, abilityId: string, abilityRuleId: string) {
    return writeScoped(() => this.getRule(projectId, abilityId, abilityRuleId), () => this.prisma.abilityRule.delete({ where: { id: abilityRuleId } }));
  }

  private async ensureProject(projectId: string) {
    await ensureActiveProject(this.prisma.project, projectId);
  }
  private async ensureWorldRuleBoundary(projectId: string, worldRuleId?: string | null) {
    await ensureRelation(this.prisma.worldRule, projectId, worldRuleId, 'worldRuleId');
  }
  private normalizeAbilityData(data: AbilityData) {
    return normalizeStrings(data, [
      'name', 'abilityType', 'narrativeRole', 'summary', 'description', 'effect', 'cost', 'limitation', 'condition',
      'source', 'progression', 'masteryNotes', 'countermeasure', 'visibility', 'sourceType', 'sourceId',
    ]);
  }
  private normalizeRuleData(data: RuleData) {
    return normalizeStrings(data, ['worldRuleId', 'relationType', 'enforcementLevel', 'notes']);
  }
  private normalizeAliases(aliases: string[] | undefined) {
    return aliases?.map((alias) => alias.trim()).filter((alias) => alias.length > 0) ?? [];
  }
}
