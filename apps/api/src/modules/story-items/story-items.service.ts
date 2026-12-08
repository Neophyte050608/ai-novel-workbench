import { getActive, ensureActiveProject, listScoped, writeScoped, normalizeStrings, validateEntityWrite, ensureRelation } from '../../common/entity-crud/entity-crud.helpers';
import { CreateStoryItemDto, UpdateStoryItemDto, CreateStoryItemStateDto, UpdateStoryItemStateDto, CreateStoryItemRuleDto, UpdateStoryItemRuleDto } from './story-items.dto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { confirmedAssets } from '../../common/queries/confirmed-assets';
import { assertNoAncestorCycle } from '../../common/validation/hierarchy';
import { lockHierarchy } from '../../infrastructure/prisma/row-lock';

const itemOrderBy = [{ importance: 'desc' as const }, { orderIndex: 'asc' as const }, { updatedAt: 'desc' as const }];
const stateOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];
const latestStateOrderBy = [{ orderIndex: 'desc' as const }, { createdAt: 'desc' as const }];
const ruleOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];

type ItemData = Omit<UpdateStoryItemDto, never>;
type StateData = Omit<UpdateStoryItemStateDto, never>;
type RuleData = Omit<UpdateStoryItemRuleDto, never>;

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
    }, () => this.prisma.storyItem.create({ data: { ...this.normalizeItemData(dto), name: dto.name.trim(), aliases: this.normalizeAliases(dto.aliases), projectId, canonStatus: 'draft' } }));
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
    }, () => this.prisma.storyItem.update({ where: { id: storyItemId }, data: { ...this.normalizeItemData(dto), aliases: dto.aliases === undefined ? undefined : this.normalizeAliases(dto.aliases) } }));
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
    validateEntityWrite(dto, 'storyItemState', false, undefined, ['orderIndex']);
    return writeScoped(async () => {
      await this.getStoryItem(projectId, storyItemId);
      await this.ensureChapterBoundary(projectId, dto.chapterId);
    }, () => this.prisma.storyItemState.create({ data: { ...this.normalizeStateData(dto), projectId, storyItemId } }));
  }
  async updateState(projectId: string, storyItemId: string, stateId: string, dto: UpdateStoryItemStateDto) {
    validateEntityWrite(dto, 'storyItemState', true, undefined, ['orderIndex']);
    return writeScoped(async () => {
      await this.getState(projectId, storyItemId, stateId);
      await this.ensureChapterBoundary(projectId, dto.chapterId ?? undefined);
    }, () => this.prisma.storyItemState.update({ where: { id: stateId }, data: this.normalizeStateData(dto) }));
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
    validateEntityWrite(dto, 'rule', false, 'worldRuleId', ['orderIndex']);
    return writeScoped(async () => {
      await this.getStoryItem(projectId, storyItemId);
      await this.ensureWorldRuleBoundary(projectId, dto.worldRuleId);
    }, () => this.prisma.storyItemRule.create({ data: { ...this.normalizeRuleData(dto), worldRuleId: dto.worldRuleId.trim(), projectId, storyItemId } }));
  }
  async updateRule(projectId: string, storyItemId: string, storyItemRuleId: string, dto: UpdateStoryItemRuleDto) {
    validateEntityWrite(dto, 'rule', true, 'worldRuleId', ['orderIndex']);
    return writeScoped(async () => {
      await this.getRule(projectId, storyItemId, storyItemRuleId);
      await this.ensureWorldRuleBoundary(projectId, dto.worldRuleId);
    }, () => this.prisma.storyItemRule.update({ where: { id: storyItemRuleId }, data: this.normalizeRuleData(dto) }));
  }
  async deleteRule(projectId: string, storyItemId: string, storyItemRuleId: string) {
    return writeScoped(() => this.getRule(projectId, storyItemId, storyItemRuleId), () => this.prisma.storyItemRule.delete({ where: { id: storyItemRuleId } }));
  }

  private async ensureProject(projectId: string) {
    await ensureActiveProject(this.prisma.project, projectId);
  }
  private async ensureParentBoundary(projectId: string, parentId?: string | null, selfId?: string) {
    if (parentId === undefined || parentId === null) return;
    const id = parentId.trim(); if (!id) throw new BadRequestException('parentId cannot be empty'); if (id === selfId) throw new BadRequestException('parentId cannot be the story item itself');
    const parent = await this.prisma.storyItem.findFirst({ where: { id, projectId, deletedAt: null }, select: { id: true } }); if (!parent) throw new BadRequestException('parentId must belong to the project');
    await assertNoAncestorCycle(this.prisma.storyItem, projectId, id, selfId);
  }
  private async ensureChapterBoundary(projectId: string, chapterId?: string | null) {
    await ensureRelation(this.prisma.chapter, projectId, chapterId, 'chapterId');
  }
  private async ensureWorldRuleBoundary(projectId: string, worldRuleId?: string | null) {
    await ensureRelation(this.prisma.worldRule, projectId, worldRuleId, 'worldRuleId');
  }
  private normalizeItemData(data: ItemData) {
    return normalizeStrings(data, [
      'parentId', 'name', 'itemType', 'narrativeRole', 'summary', 'description', 'origin', 'appearance', 'function',
      'effect', 'cost', 'limitation', 'owner', 'location', 'lifecycleStatus', 'visibility', 'sourceType',
      'sourceId',
    ]);
  }
  private normalizeStateData(data: StateData) {
    return normalizeStrings(data, [
      'chapterId', 'stage', 'owner', 'location', 'lifecycleStatus', 'visibility', 'condition', 'powerState',
      'eventSummary', 'stateNote', 'sourceType', 'sourceId',
    ]);
  }
  private normalizeRuleData(data: RuleData) {
    return normalizeStrings(data, ['worldRuleId', 'relationType', 'enforcementLevel', 'notes']);
  }
  private normalizeAliases(aliases: string[] | undefined) {
    return aliases?.map((alias) => alias.trim()).filter((alias) => alias.length > 0) ?? [];
  }
}
