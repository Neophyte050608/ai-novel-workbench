import { getActive, ensureActiveProject, listScoped, writeScoped, validateEntityWrite, normalizeEntityData, createRecord } from '../../common/entity-crud/entity-crud.helpers';
import { CreateWorldRuleDto, UpdateWorldRuleDto } from './world-rules.dto';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { WorldRule } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { confirmedAssets } from '../../common/queries/confirmed-assets';

const worldRuleOrderBy = [{ importance: 'desc' as const }, { updatedAt: 'desc' as const }];
const relationOrderBy = [{ isPrimary: 'desc' as const }, { orderIndex: 'asc' as const }, { updatedAt: 'desc' as const }];


@Injectable()
export class WorldRulesService {
  constructor(private readonly prisma: PrismaService) { }

  listForContext(projectId: string, take: number) {
    return listScoped(this.prisma.worldRule, confirmedAssets(projectId, take));
  }

  async listNameDirectoryForContext(projectId: string): Promise<{ id: string; name: string; aliases: string[] }[]> {
    await this.ensureProject(projectId);
    const rows = await this.prisma.worldRule.findMany({
      where: { projectId, deletedAt: null },
      orderBy: { id: 'asc' },
      select: { id: true, title: true },
    });
    return rows.map((row) => ({ id: row.id, name: row.title, aliases: [] }));
  }

  async listSelectedForContext(projectId: string, ids: readonly string[]): Promise<WorldRule[]> {
    const selectedIds = [...new Set(ids)];
    if (!selectedIds.length) return [];
    await this.ensureProject(projectId);
    const rows = await this.prisma.worldRule.findMany({
      where: { projectId, deletedAt: null, id: { in: selectedIds } },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return selectedIds.map((id) => {
      const row = byId.get(id);
      if (!row) throw new NotFoundException(`WorldRule ${id} not found in project ${projectId}`);
      return row;
    });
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
      this.prisma.locationRule.findMany({ where: { projectId, worldRuleId, location: { deletedAt: null } }, orderBy: relationOrderBy }),
      this.prisma.factionRule.findMany({ where: { projectId, worldRuleId, faction: { deletedAt: null } }, orderBy: relationOrderBy }),
      this.prisma.speciesRule.findMany({ where: { projectId, worldRuleId, species: { deletedAt: null } }, orderBy: relationOrderBy }),
    ]);
    return { worldRule, rule: worldRule, locations, factions, species };
  }

  async createWorldRule(projectId: string, dto: CreateWorldRuleDto) {
    validateEntityWrite(dto, 'worldRule', false, 'title', ['importance']);
    return createRecord(this.prisma.worldRule, dto, { projectId }, 'worldRule', [
      () => this.ensureProject(projectId),
    ], () => ({
      title: dto.title.trim(),
      status: dto.status?.trim() || 'active',
      priority: dto.priority?.trim() || 'medium',
    }));
  }

  async updateWorldRule(projectId: string, worldRuleId: string, dto: UpdateWorldRuleDto) {
    validateEntityWrite(dto, 'worldRule', true, 'title', ['importance']);
    return writeScoped(() => this.getWorldRule(projectId, worldRuleId), () => this.prisma.worldRule.update({
      where: { id: worldRuleId },
      data: normalizeEntityData(dto, 'worldRule'),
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


}
