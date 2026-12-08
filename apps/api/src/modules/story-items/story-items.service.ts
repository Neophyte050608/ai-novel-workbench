import { getActive, ensureActiveProject, listScoped, writeScoped, validateEntityWrite, ensureRelation, normalizeEntityData, createChild, updateChild, ensureParent } from '../../common/entity-crud/entity-crud.helpers';
import { CreateStoryItemDto, UpdateStoryItemDto, CreateStoryItemStateDto, UpdateStoryItemStateDto, CreateStoryItemRuleDto, UpdateStoryItemRuleDto } from './story-items.dto';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { confirmedAssets } from '../../common/queries/confirmed-assets';
import { lockHierarchy } from '../../infrastructure/prisma/row-lock';

const itemOrderBy = [{ importance: 'desc' as const }, { orderIndex: 'asc' as const }, { updatedAt: 'desc' as const }];
const stateOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];
const latestStateOrderBy = [{ orderIndex: 'desc' as const }, { createdAt: 'desc' as const }];
const ruleOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];


@Injectable()
export class StoryItemsService {
  constructor(private readonly prisma: PrismaService) { }

  listForContext(projectId: string, take: number) {
    return listScoped(this.prisma.storyItem, confirmedAssets(projectId, take));
  }

  async listStoryItems(projectId: string) {
    return listScoped(this.prisma.storyItem, { where: { projectId, deletedAt: null }, orderBy: itemOrderBy }, () => this.ensureProject(projectId));
  }
  async getStoryItem(projectId: string, storyItemId: string) {
    return getActive(this.prisma.storyItem, { id: storyItemId, projectId, deletedAt: null }, `StoryItem ${storyItemId} not found in project ${projectId}`, () => this.ensureProject(projectId));
  }
  async createStoryItem(projectId: string, dto: CreateStoryItemDto) {
    validateEntityWrite(dto, 'storyItem', false, 'name', ['importance', 'orderIndex']);
    return writeScoped(async () => {
      await this.ensureProject(projectId);
      await this.ensureParentBoundary(projectId, dto.parentId);
    }, () => this.prisma.storyItem.create({ data: { ...normalizeEntityData(dto, 'storyItem'), name: dto.name.trim(), aliases: this.normalizeAliases(dto.aliases), projectId, canonStatus: 'draft' } }));
  }
  async updateStoryItem(projectId: string, storyItemId: string, dto: UpdateStoryItemDto) {
    if (Object.prototype.hasOwnProperty.call(dto ?? {}, 'parentId')) {
      return this.prisma.$transaction(async (tx) => {
        await lockHierarchy(tx, projectId, 'story_item');
        return new StoryItemsService(tx as unknown as PrismaService).updateStoryItemRecord(projectId, storyItemId, dto);
      });
    }
    return this.updateStoryItemRecord(projectId, storyItemId, dto);
  }
  private async updateStoryItemRecord(projectId: string, storyItemId: string, dto: UpdateStoryItemDto) {
    validateEntityWrite(dto, 'storyItem', true, 'name', ['importance', 'orderIndex']);
    return writeScoped(async () => {
      await this.getStoryItem(projectId, storyItemId);
      await this.ensureParentBoundary(projectId, dto.parentId ?? undefined, storyItemId);
    }, () => this.prisma.storyItem.update({ where: { id: storyItemId }, data: { ...normalizeEntityData(dto, 'storyItem'), aliases: dto.aliases === undefined ? undefined : this.normalizeAliases(dto.aliases) } }));
  }
  async deleteStoryItem(projectId: string, storyItemId: string) {
    return writeScoped(() => this.getStoryItem(projectId, storyItemId), () => this.prisma.storyItem.update({ where: { id: storyItemId }, data: { deletedAt: new Date() } }));
  }
  async confirmStoryItem(projectId: string, storyItemId: string) {
    return writeScoped(() => this.getStoryItem(projectId, storyItemId), () => this.prisma.storyItem.update({ where: { id: storyItemId }, data: { canonStatus: 'confirmed' } }));
  }
  async archiveStoryItem(projectId: string, storyItemId: string) {
    return writeScoped(() => this.getStoryItem(projectId, storyItemId), () => this.prisma.storyItem.update({ where: { id: storyItemId }, data: { canonStatus: 'archived' } }));
  }
  async getProfile(projectId: string, storyItemId: string) {
    const storyItem = await this.getStoryItem(projectId, storyItemId);
    const [latestState, rules] = await Promise.all([
      this.prisma.storyItemState.findFirst({ where: { projectId, storyItemId }, orderBy: latestStateOrderBy }),
      this.prisma.storyItemRule.findMany({ where: { projectId, storyItemId }, orderBy: ruleOrderBy }),
    ]);
    return { storyItem, latestState, rules };
  }

  async listStates(projectId: string, storyItemId: string) {
    return listScoped(this.prisma.storyItemState, { where: { projectId, storyItemId }, orderBy: stateOrderBy }, () => this.getStoryItem(projectId, storyItemId));
  }
  async getState(projectId: string, storyItemId: string, stateId: string) {
    return getActive(this.prisma.storyItemState, { id: stateId, projectId, storyItemId }, `StoryItemState ${stateId} not found in story item ${storyItemId}`, () => this.getStoryItem(projectId, storyItemId));
  }
  async createState(projectId: string, storyItemId: string, dto: CreateStoryItemStateDto) {
    return createChild(this.prisma.storyItemState, dto, { projectId, storyItemId }, 'storyItemState', [
      () => this.getStoryItem(projectId, storyItemId),
      () => ensureRelation(this.prisma.chapter, projectId, dto.chapterId, 'chapterId'),
    ]);
  }
  async updateState(projectId: string, storyItemId: string, stateId: string, dto: UpdateStoryItemStateDto) {
    return updateChild(this.prisma.storyItemState, stateId, dto, 'storyItemState', [
      () => this.getState(projectId, storyItemId, stateId),
      () => ensureRelation(this.prisma.chapter, projectId, dto.chapterId ?? undefined, 'chapterId'),
    ]);
  }
  async deleteState(projectId: string, storyItemId: string, stateId: string) {
    return writeScoped(() => this.getState(projectId, storyItemId, stateId), () => this.prisma.storyItemState.delete({ where: { id: stateId } }));
  }

  async listRules(projectId: string, storyItemId: string) {
    return listScoped(this.prisma.storyItemRule, { where: { projectId, storyItemId }, orderBy: ruleOrderBy }, () => this.getStoryItem(projectId, storyItemId));
  }
  async getRule(projectId: string, storyItemId: string, storyItemRuleId: string) {
    return getActive(this.prisma.storyItemRule, { id: storyItemRuleId, projectId, storyItemId }, `StoryItemRule ${storyItemRuleId} not found in story item ${storyItemId}`, () => this.getStoryItem(projectId, storyItemId));
  }
  async createRule(projectId: string, storyItemId: string, dto: CreateStoryItemRuleDto) {
    return createChild(this.prisma.storyItemRule, dto, { projectId, storyItemId }, 'rule', [
      () => this.getStoryItem(projectId, storyItemId),
      () => ensureRelation(this.prisma.worldRule, projectId, dto.worldRuleId, 'worldRuleId'),
    ]);
  }
  async updateRule(projectId: string, storyItemId: string, storyItemRuleId: string, dto: UpdateStoryItemRuleDto) {
    return updateChild(this.prisma.storyItemRule, storyItemRuleId, dto, 'rule', [
      () => this.getRule(projectId, storyItemId, storyItemRuleId),
      () => ensureRelation(this.prisma.worldRule, projectId, dto.worldRuleId, 'worldRuleId'),
    ]);
  }
  async deleteRule(projectId: string, storyItemId: string, storyItemRuleId: string) {
    return writeScoped(() => this.getRule(projectId, storyItemId, storyItemRuleId), () => this.prisma.storyItemRule.delete({ where: { id: storyItemRuleId } }));
  }

  private async ensureProject(projectId: string) {
    await ensureActiveProject(this.prisma.project, projectId);
  }
  private async ensureParentBoundary(projectId: string, parentId?: string | null, selfId?: string) {
    await ensureParent(this.prisma.storyItem, projectId, parentId, 'story item', selfId);
  }





  private normalizeAliases(aliases: string[] | undefined) {
    return aliases?.map((alias) => alias.trim()).filter((alias) => alias.length > 0) ?? [];
  }
}
