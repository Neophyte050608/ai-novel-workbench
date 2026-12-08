import { getActive, ensureActiveProject, listScoped, writeScoped, normalizeStrings, validateEntityWrite, ensureRelation, assertNonEmptyBody, assertNonNegativeInteger } from '../../common/entity-crud/entity-crud.helpers';
import { CreateCharacterDto, UpdateCharacterDto, CreateCharacterStateDto, UpdateCharacterStateDto, CreateCharacterIdentityDto, UpdateCharacterIdentityDto } from './characters.dto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { confirmedAssets } from '../../common/queries/confirmed-assets';
import { validateWrite, writeSchemas } from '../../common/validation/write-input';
import { characterRoleOptions, storyCharacterFields } from '@ai-novel/shared-types';
import { assertAvailableStoryIdentity, storyCompletionData, storyDossierData } from '../../common/validation/story-dossier';

const characterOrderBy = [{ importance: 'desc' as const }, { updatedAt: 'desc' as const }];
const stateOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];
const identityOrderBy = [{ importance: 'desc' as const }, { createdAt: 'asc' as const }];
const latestStateOrderBy = [{ orderIndex: 'desc' as const }, { createdAt: 'desc' as const }];

type CharacterData = Omit<UpdateCharacterDto, never>;
type StateData = Omit<UpdateCharacterStateDto, never>;
type IdentityData = Omit<UpdateCharacterIdentityDto, never>;

@Injectable()
export class CharactersService {
  constructor(private readonly prisma: PrismaService) { }

  listForContext(projectId: string, take: number) {
    return listScoped(this.prisma.character, confirmedAssets(projectId, take));
  }

  listNameDirectoryForContext(projectId: string) {
    return this.prisma.character.findMany({
      where: { projectId, deletedAt: null, canonStatus: 'confirmed' }, select: { id: true, name: true, aliases: true, roleType: true },
    });
  }

  findConfirmedForContext(projectId: string, id: string, client: Prisma.TransactionClient = this.prisma) {
    return client.character.findFirst({ where: { id, projectId, deletedAt: null, canonStatus: 'confirmed' } });
  }

  listConfirmedIds(projectId: string, ids: string[]) {
    return this.prisma.character.findMany({
      where: { projectId, id: { in: ids }, deletedAt: null, canonStatus: 'confirmed' }, select: { id: true },
    });
  }

  async findStoryRelationshipEndpoint(projectId: string, id: string, client: Prisma.TransactionClient) {
    await client.$queryRaw`SELECT "id" FROM "Character" WHERE "id" = ${id} AND "projectId" = ${projectId} FOR SHARE`;
    return client.character.findFirst({ where: { id, projectId, deletedAt: null } });
  }

  async createFromStoryDraft(client: Prisma.TransactionClient, projectId: string, draftId: string, payload: Record<string, unknown>,
    schemaVersion: unknown, requiredIdentity?: Record<string, unknown>) {
    const data = storyDossierData(payload, storyCharacterFields, schemaVersion, requiredIdentity);
    await this.ensureStoryIdentity(client, projectId, data);
    return client.character.create({
      data: { ...data, projectId, canonStatus: 'confirmed', sourceType: 'generated_draft', sourceId: draftId },
    });
  }

  async completeFromStoryDraft(client: Prisma.TransactionClient, projectId: string, id: string, payload: Record<string, unknown>, metadata: Record<string, unknown>) {
    await client.$queryRaw`SELECT "id" FROM "Character" WHERE "id" = ${id} AND "projectId" = ${projectId} FOR UPDATE`;
    const entity = await client.character.findFirst({ where: { id, projectId, deletedAt: null } });
    if (!entity || entity.canonStatus === 'archived') throw new BadRequestException('补全目标不可用');
    const data = storyCompletionData(entity, payload, metadata, storyCharacterFields) as Prisma.CharacterUpdateInput;
    if ('name' in payload || 'aliases' in payload) {
      await this.ensureStoryIdentity(client, projectId, {
        name: typeof data.name === 'string' ? data.name : entity.name,
        aliases: Array.isArray(data.aliases) ? data.aliases : entity.aliases,
      }, id);
    }
    return client.character.update({ where: { id }, data });
  }

  private async ensureStoryIdentity(client: Prisma.TransactionClient, projectId: string, identity: { name: string; aliases: string[] }, excludeId?: string) {
    const records = await client.character.findMany({ where: { projectId, deletedAt: null }, select: { id: true, name: true, aliases: true } });
    assertAvailableStoryIdentity(identity, records, excludeId);
  }

  async listCharacters(projectId: string) {
    return listScoped(this.prisma.character, { where: { projectId, deletedAt: null }, orderBy: characterOrderBy }, () => this.ensureProject(projectId));
  }

  async getCharacter(projectId: string, characterId: string) {
    return getActive(this.prisma.character, { id: characterId, projectId, deletedAt: null }, `Character ${characterId} not found in project ${projectId}`, () => this.ensureProject(projectId));
  }

  async listSelectedForContext(projectId: string, ids: readonly string[]) {
    if (!ids.length) return [];
    await this.ensureProject(projectId);
    const rows = await this.prisma.character.findMany({ where: { projectId, id: { in: [...ids] }, deletedAt: null } });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.map((id) => {
      const row = byId.get(id);
      if (!row) throw new NotFoundException(`Character ${id} not found in project ${projectId}`);
      return row;
    });
  }

  async createCharacter(projectId: string, dto: CreateCharacterDto) {
    this.validateCreateCharacter(dto);
    return writeScoped(() => this.ensureProject(projectId), () => this.prisma.character.create({
      data: {
        ...this.normalizeCharacterData(dto),
        name: dto.name.trim(),
        projectId,
        canonStatus: 'draft',
      },
    }));
  }

  async updateCharacter(projectId: string, characterId: string, dto: UpdateCharacterDto) {
    this.validateUpdateCharacter(dto);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Character" WHERE "id" = ${characterId} AND "projectId" = ${projectId} FOR UPDATE`;
      const existing = await new CharactersService(tx as unknown as PrismaService).getCharacter(projectId, characterId);
      const fieldStatus = { ...(existing.fieldStatus as Record<string, unknown> ?? {}) };
      for (const key of Object.keys(dto)) {
        if (typeof (dto as Record<string, unknown>)[key] === 'string' && String((dto as Record<string, unknown>)[key]).trim()) delete fieldStatus[key];
      }
      return tx.character.update({
        where: { id: characterId },
        data: { ...this.normalizeCharacterData(dto), fieldStatus: dto.fieldStatus ?? fieldStatus as Prisma.InputJsonObject },
      });
    });
  }

  async deleteCharacter(projectId: string, characterId: string) {
    return writeScoped(() => this.getCharacter(projectId, characterId), () => this.prisma.character.update({ where: { id: characterId }, data: { deletedAt: new Date() } }));
  }

  async confirmCharacter(projectId: string, characterId: string) {
    return writeScoped(() => this.getCharacter(projectId, characterId), () => this.prisma.character.update({ where: { id: characterId }, data: { canonStatus: 'confirmed' }, }));
  }

  async archiveCharacter(projectId: string, characterId: string) {
    return writeScoped(() => this.getCharacter(projectId, characterId), () => this.prisma.character.update({ where: { id: characterId }, data: { canonStatus: 'archived' }, }));
  }

  async getProfile(projectId: string, characterId: string) {
    const character = await this.getCharacter(projectId, characterId);
    const [latestState, identities] = await Promise.all([
      this.prisma.characterState.findFirst({
        where: { projectId, characterId },
        orderBy: latestStateOrderBy,
      }),
      this.prisma.characterIdentity.findMany({
        where: { projectId, characterId, deletedAt: null },
        orderBy: identityOrderBy,
      }),
    ]);
    return { character, latestState, identities };
  }

  async listStates(projectId: string, characterId: string) {
    return listScoped(this.prisma.characterState, { where: { projectId, characterId }, orderBy: stateOrderBy }, () => this.getCharacter(projectId, characterId));
  }

  async getState(projectId: string, characterId: string, stateId: string) {
    return getActive(this.prisma.characterState, { id: stateId, projectId, characterId }, `CharacterState ${stateId} not found in character ${characterId}`, () => this.getCharacter(projectId, characterId));
  }

  async createState(projectId: string, characterId: string, dto: CreateCharacterStateDto) {
    validateEntityWrite(dto, 'characterState', false, undefined, ['orderIndex']);
    return writeScoped(async () => {
      await this.getCharacter(projectId, characterId);
      await this.ensureChapterBoundary(projectId, dto.chapterId);
    }, () => this.prisma.characterState.create({
      data: {
        ...this.normalizeStateData(dto),
        projectId,
        characterId,
      },
    }));
  }

  async updateState(projectId: string, characterId: string, stateId: string, dto: UpdateCharacterStateDto) {
    validateEntityWrite(dto, 'characterState', true, undefined, ['orderIndex']);
    return writeScoped(async () => {
      await this.getState(projectId, characterId, stateId);
      await this.ensureChapterBoundary(projectId, dto.chapterId ?? undefined);
    }, () => this.prisma.characterState.update({
      where: { id: stateId },
      data: this.normalizeStateData(dto),
    }));
  }

  async deleteState(projectId: string, characterId: string, stateId: string) {
    return writeScoped(() => this.getState(projectId, characterId, stateId), () => this.prisma.characterState.delete({ where: { id: stateId } }));
  }

  async listIdentities(projectId: string, characterId: string) {
    return listScoped(this.prisma.characterIdentity, { where: { projectId, characterId, deletedAt: null }, orderBy: identityOrderBy }, () => this.getCharacter(projectId, characterId));
  }

  async getIdentity(projectId: string, characterId: string, identityId: string) {
    return getActive(this.prisma.characterIdentity, { id: identityId, projectId, characterId, deletedAt: null }, `CharacterIdentity ${identityId} not found in character ${characterId}`, () => this.getCharacter(projectId, characterId));
  }

  async createIdentity(projectId: string, characterId: string, dto: CreateCharacterIdentityDto) {
    validateEntityWrite(dto, 'characterIdentity', false, 'title', ['importance']);
    return writeScoped(() => this.getCharacter(projectId, characterId), () => this.prisma.characterIdentity.create({
      data: {
        ...this.normalizeIdentityData(dto),
        title: dto.title.trim(),
        projectId,
        characterId,
        canonStatus: 'draft',
      },
    }));
  }

  async updateIdentity(projectId: string, characterId: string, identityId: string, dto: UpdateCharacterIdentityDto) {
    validateEntityWrite(dto, 'characterIdentity', true, 'title', ['importance']);
    return writeScoped(() => this.getIdentity(projectId, characterId, identityId), () => this.prisma.characterIdentity.update({
      where: { id: identityId },
      data: this.normalizeIdentityData(dto),
    }));
  }

  async deleteIdentity(projectId: string, characterId: string, identityId: string) {
    return writeScoped(() => this.getIdentity(projectId, characterId, identityId), () => this.prisma.characterIdentity.update({ where: { id: identityId }, data: { deletedAt: new Date() } }));
  }

  private async ensureProject(projectId: string) {
    await ensureActiveProject(this.prisma.project, projectId);
  }

  private async ensureChapterBoundary(projectId: string, chapterId?: string | null) {
    await ensureRelation(this.prisma.chapter, projectId, chapterId, 'chapterId');
  }

  private validateCreateCharacter(dto: CreateCharacterDto) {
    validateWrite(dto, writeSchemas.character);
    this.validateRole(dto.roleType);
    if (!dto || typeof dto.name !== 'string' || dto.name.trim().length === 0) {
      throw new BadRequestException('name is required');
    }
    assertNonNegativeInteger(dto.importance, 'importance');
  }

  private validateUpdateCharacter(dto: UpdateCharacterDto) {
    validateWrite(dto, writeSchemas.character);
    this.validateRole(dto.roleType);
    assertNonEmptyBody(dto);
    if (dto.name !== undefined && (typeof dto.name !== 'string' || dto.name.trim().length === 0)) {
      throw new BadRequestException('name cannot be empty');
    }
    assertNonNegativeInteger(dto.importance, 'importance');
  }

  private normalizeCharacterData(data: CharacterData) {
    const normalized = normalizeStrings(data, ['name', 'kind', 'role', 'roleType', 'lifeStatus', 'personality', 'motivation', 'background', 'appearance', 'voiceStyle', 'arc', 'sourceType', 'sourceId']);
    return { ...normalized, ...(data.aliases ? { aliases: [...new Set(data.aliases.map((alias) => alias.trim()).filter(Boolean))] } : {}) };
  }

  private validateRole(role?: string) {
    if (role !== undefined && !characterRoleOptions.some((option) => option.value === role)) throw new BadRequestException('roleType must be a supported character role');
  }

  private normalizeStateData(data: StateData) {
    return normalizeStrings(data, [
      'stage', 'location', 'physicalState', 'emotionalState', 'goal', 'statusNote', 'sourceType', 'sourceId',
    ]);
  }

  private normalizeIdentityData(data: IdentityData) {
    return normalizeStrings(data, ['title', 'description', 'type', 'startsAt', 'endsAt', 'sourceType', 'sourceId']);
  }
}
