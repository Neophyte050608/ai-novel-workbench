import { getActive, ensureActiveProject, listScoped, writeScoped, normalizeStrings, validateEntityWrite } from '../../common/entity-crud/entity-crud.helpers';
import { CreateWorldRuleDto, UpdateWorldRuleDto } from './world-rules.dto';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { confirmedAssets } from '../../common/queries/confirmed-assets';

const worldRuleOrderBy = [{ importance: 'desc' as const }, { updatedAt: 'desc' as const }];
const relationOrderBy = [{ isPrimary: 'desc' as const }, { orderIndex: 'asc' as const }, { updatedAt: 'desc' as const }];

type WorldRuleData = Omit<UpdateWorldRuleDto, never>;

@Injectable()
export class WorldRulesService {
  constructor(private readonly prisma: PrismaService) { }

  listForContext(projectId: string, take: number) {
    return listScoped(this.prisma.worldRule, confirmedAssets(projectId, take));
  }

  async listWorldRules(projectId: string) {
    return listScoped(this.prisma.worldRule, { where: { projectId, deletedAt: null }, orderBy: worldRuleOrderBy }, () => this.ensureProject(projectId));
  }

  async getWorldRule(projectId: string, worldRuleId: string) {
    return getActive(this.prisma.worldRule, { id: worldRuleId, projectId, deletedAt: null }, `WorldRule ${worldRuleId} not found in project ${projectId}`, () => this.ensureProject(projectId));
  }

  async getProfile(projectId: string, worldRuleId: string) {
    const worldRule = await this.getWorldRule(projectId, worldRuleId);
    const [locations, factions, species] = await Promise.all([
      this.prisma.locationRule.findMany({ where: { projectId, worldRuleId }, orderBy: relationOrderBy }),
      this.prisma.factionRule.findMany({ where: { projectId, worldRuleId }, orderBy: relationOrderBy }),
      this.prisma.speciesRule.findMany({ where: { projectId, worldRuleId }, orderBy: relationOrderBy }),
    ]);
    return { worldRule, rule: worldRule, locations, factions, species };
  }

  async createWorldRule(projectId: string, dto: CreateWorldRuleDto) {
    validateEntityWrite(dto, 'worldRule', false, 'title', ['importance']);
    return writeScoped(() => this.ensureProject(projectId), () => this.prisma.worldRule.create({
      data: {
        ...this.normalizeWorldRuleData(dto),
        title: dto.title.trim(),
        projectId,
        canonStatus: 'draft',
        status: dto.status?.trim() || 'active',
        priority: dto.priority?.trim() || 'medium',
      },
    }));
  }

  async updateWorldRule(projectId: string, worldRuleId: string, dto: UpdateWorldRuleDto) {
    validateEntityWrite(dto, 'worldRule', true, 'title', ['importance']);
    return writeScoped(() => this.getWorldRule(projectId, worldRuleId), () => this.prisma.worldRule.update({
      where: { id: worldRuleId },
      data: this.normalizeWorldRuleData(dto),
    }));
  }

  async deleteWorldRule(projectId: string, worldRuleId: string) {
    return writeScoped(() => this.getWorldRule(projectId, worldRuleId), () => this.prisma.worldRule.update({ where: { id: worldRuleId }, data: { deletedAt: new Date() } }));
  }

  async confirmWorldRule(projectId: string, worldRuleId: string) {
    return writeScoped(() => this.getWorldRule(projectId, worldRuleId), () => this.prisma.worldRule.update({ where: { id: worldRuleId }, data: { canonStatus: 'confirmed' }, }));
  }

  async archiveWorldRule(projectId: string, worldRuleId: string) {
    return writeScoped(() => this.getWorldRule(projectId, worldRuleId), () => this.prisma.worldRule.update({ where: { id: worldRuleId }, data: { canonStatus: 'archived' }, }));
  }

  private async ensureProject(projectId: string) {
    await ensureActiveProject(this.prisma.project, projectId);
  }

  private normalizeWorldRuleData(data: WorldRuleData) {
    return normalizeStrings(data, [
      'title', 'summary', 'content', 'ruleType', 'category', 'priority', 'status', 'condition', 'effect', 'cost',
      'exception', 'violationConsequence', 'visibility', 'sourceType', 'sourceId',
    ]);
  }
}
