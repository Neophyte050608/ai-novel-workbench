import { getActive, ensureActiveProject, listScoped, writeScoped, normalizeStrings, assertNonEmptyBody, assertNonNegativeInteger } from '../../common/entity-crud/entity-crud.helpers';
import { CreateWorldItemDto, UpdateWorldItemDto } from './world-items.dto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { WorldItemType } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { confirmedAssets } from '../../common/queries/confirmed-assets';
import { validateWrite, writeSchemas } from '../../common/validation/write-input';

const worldItemOrderBy = [{ importance: 'desc' as const }, { updatedAt: 'desc' as const }];
const allowedGenericTypes = new Set<WorldItemType>([
  WorldItemType.system,
  WorldItemType.history,
  WorldItemType.culture,
  WorldItemType.concept,
  WorldItemType.social_system,
  WorldItemType.custom,
]);

type WorldItemData = Omit<UpdateWorldItemDto, never>;

@Injectable()
export class WorldItemsService {
  constructor(private readonly prisma: PrismaService) { }

  listForContext(projectId: string, take: number) {
    return listScoped(this.prisma.worldItem, confirmedAssets(projectId, take));
  }

  async listWorldItems(projectId: string) {
    return listScoped(this.prisma.worldItem, { where: { projectId, deletedAt: null }, orderBy: worldItemOrderBy }, () => this.ensureProject(projectId));
  }

  async getWorldItem(projectId: string, worldItemId: string) {
    return getActive(this.prisma.worldItem, { id: worldItemId, projectId, deletedAt: null }, `WorldItem ${worldItemId} not found in project ${projectId}`, () => this.ensureProject(projectId));
  }

  async createWorldItem(projectId: string, dto: CreateWorldItemDto) {
    this.validateCreateWorldItem(dto);
    return writeScoped(() => this.ensureProject(projectId), () => this.prisma.worldItem.create({
      data: {
        ...this.normalizeWorldItemData(dto),
        name: dto.name.trim(),
        type: this.normalizeType(dto.type),
        tags: this.normalizeTags(dto.tags),
        projectId,
        canonStatus: 'draft',
      },
    }));
  }

  async updateWorldItem(projectId: string, worldItemId: string, dto: UpdateWorldItemDto) {
    this.validateUpdateWorldItem(dto);
    return writeScoped(() => this.getWorldItem(projectId, worldItemId), () => this.prisma.worldItem.update({
      where: { id: worldItemId },
      data: {
        ...this.normalizeWorldItemData(dto),
        type: dto.type === undefined ? undefined : this.normalizeType(dto.type),
        tags: dto.tags === undefined ? undefined : this.normalizeTags(dto.tags),
      },
    }));
  }

  async deleteWorldItem(projectId: string, worldItemId: string) {
    return writeScoped(() => this.getWorldItem(projectId, worldItemId), () => this.prisma.worldItem.update({ where: { id: worldItemId }, data: { deletedAt: new Date() } }));
  }

  async confirmWorldItem(projectId: string, worldItemId: string) {
    return writeScoped(() => this.getWorldItem(projectId, worldItemId), () => this.prisma.worldItem.update({ where: { id: worldItemId }, data: { canonStatus: 'confirmed' } }));
  }

  async archiveWorldItem(projectId: string, worldItemId: string) {
    return writeScoped(() => this.getWorldItem(projectId, worldItemId), () => this.prisma.worldItem.update({ where: { id: worldItemId }, data: { canonStatus: 'archived' } }));
  }

  private async ensureProject(projectId: string) {
    await ensureActiveProject(this.prisma.project, projectId);
  }

  private validateCreateWorldItem(dto: CreateWorldItemDto) {
    validateWrite(dto, writeSchemas.worldItem);
    if (!dto || typeof dto.name !== 'string' || dto.name.trim().length === 0) throw new BadRequestException('name is required');
    this.assertAllowedType(dto.type);
    assertNonNegativeInteger(dto.importance, 'importance');
  }

  private validateUpdateWorldItem(dto: UpdateWorldItemDto) {
    validateWrite(dto, writeSchemas.worldItem);
    assertNonEmptyBody(dto);
    if (dto.name !== undefined && (typeof dto.name !== 'string' || dto.name.trim().length === 0)) throw new BadRequestException('name cannot be empty');
    this.assertAllowedType(dto.type);
    assertNonNegativeInteger(dto.importance, 'importance');
  }

  private assertAllowedType(type?: string) {
    if (type === undefined) return;
    if (typeof type !== 'string' || !allowedGenericTypes.has(type.trim() as WorldItemType)) {
      throw new BadRequestException('type must be one of system, history, culture, concept, social_system, custom');
    }
  }

  private normalizeType(type?: string): WorldItemType {
    return (type?.trim() || WorldItemType.custom) as WorldItemType;
  }

  private normalizeWorldItemData(data: WorldItemData) {
    return normalizeStrings(data, ['name', 'summary', 'content', 'visibility', 'sourceType', 'sourceId']);
  }

  private normalizeTags(tags: string[] | undefined) {
    return tags?.map((tag) => tag.trim()).filter((tag) => tag.length > 0) ?? [];
  }
}
