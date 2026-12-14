import { getActive, ensureActiveProject, listScoped, writeScoped, normalizeStrings, validateEntityWrite, ensureRelation, assertNonEmptyBody, assertNonNegativeInteger, normalizeEntityData, createChild, updateChild, editedFieldStatus, createRecord } from '../../common/entity-crud/entity-crud.helpers';
import { CreateCharacterDto, UpdateCharacterDto, CreateCharacterStateDto, UpdateCharacterStateDto, CreateCharacterIdentityDto, UpdateCharacterIdentityDto } from './characters.dto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { confirmedAssets } from '../../common/queries/confirmed-assets';
import { normalizeNullableJsonFields, toPrismaNullableJson, validateWrite, writeSchemas } from '../../common/validation/write-input';
import { characterRoleOptions, storyCharacterFields } from '@ai-novel/shared-types';
import { assertAvailableStoryIdentity, storyCompletionData, storyDossierData } from '../../common/validation/story-dossier';

const characterOrderBy = [{ importance: 'desc' as const }, { updatedAt: 'desc' as const }];
const stateOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];
const identityOrderBy = [{ importance: 'desc' as const }, { createdAt: 'asc' as const }];
const latestStateOrderBy = [{ orderIndex: 'desc' as const }, { createdAt: 'desc' as const }];

type CharacterData = Omit<UpdateCharacterDto, never>;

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
      const fieldStatus = editedFieldStatus(existing.fieldStatus, dto);
      return tx.character.update({
        where: { id: characterId },
        data: {
          ...this.normalizeCharacterData(dto),
          fieldStatus: dto.fieldStatus === undefined ? (fieldStatus as Prisma.InputJsonObject) : toPrismaNullableJson(dto.fieldStatus),
        },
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

  async listLatestStatesAsOfChapterForContext(projectId: string, characterIds: readonly string[], maxChapterOrder: number) {
    if (!Number.isSafeInteger(maxChapterOrder) || maxChapterOrder < 0) {
      throw new BadRequestException('maxChapterOrder must be a non-negative safe integer');
    }
    const ids = [...new Set(characterIds)];
    if (!ids.length) return [];
    const rows = await this.prisma.characterState.findMany({
      where: {
        projectId, characterId: { in: ids },
        character: { is: { projectId, deletedAt: null, canonStatus: 'confirmed' } },
        OR: [
          { chapterId: null },
          { chapter: { is: { projectId, deletedAt: null, status: { not: 'archived' }, orderIndex: { lte: maxChapterOrder } } } },
        ],
      },
      include: { chapter: { select: { orderIndex: true } } },
    });
    // Chapter-linked snapshots precede unlinked snapshots. Sort after the batched
    // scope filter, so a later update to an old snapshot never outranks a later chapter.
    rows.sort((a, b) =>
      (b.chapter?.orderIndex ?? -1) - (a.chapter?.orderIndex ?? -1)
      || b.orderIndex - a.orderIndex
      || b.updatedAt.getTime() - a.updatedAt.getTime()
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const latest = new Map<string, Omit<(typeof rows)[number], 'chapter'>>();
    for (const { chapter: _chapter, ...state } of rows) {
      if (!latest.has(state.characterId)) latest.set(state.characterId, state);
    }
    return ids.flatMap((id) => latest.has(id) ? [latest.get(id)!] : []);
  }

  async getState(projectId: string, characterId: string, stateId: string) {
    return getActive(this.prisma.characterState, { id: stateId, projectId, characterId }, `CharacterState ${stateId} not found in character ${characterId}`, () => this.getCharacter(projectId, characterId));
  }

  async createState(projectId: string, characterId: string, dto: CreateCharacterStateDto) {
    return createChild(this.prisma.characterState, dto, { projectId, characterId }, 'characterState', [
      () => this.getCharacter(projectId, characterId),
      () => ensureRelation(this.prisma.chapter, projectId, dto.chapterId, 'chapterId'),
    ]);
  }

  async updateState(projectId: string, characterId: string, stateId: string, dto: UpdateCharacterStateDto) {
    return updateChild(this.prisma.characterState, stateId, dto, 'characterState', [
      () => this.getState(projectId, characterId, stateId),
      () => ensureRelation(this.prisma.chapter, projectId, dto.chapterId ?? undefined, 'chapterId'),
    ]);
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
    return createRecord(this.prisma.characterIdentity, dto, { projectId, characterId }, 'characterIdentity', [
      () => this.getCharacter(projectId, characterId),
    ], () => ({
      title: dto.title.trim(),
    }));
  }

  async updateIdentity(projectId: string, characterId: string, identityId: string, dto: UpdateCharacterIdentityDto) {
    validateEntityWrite(dto, 'characterIdentity', true, 'title', ['importance']);
    return writeScoped(() => this.getIdentity(projectId, characterId, identityId), () => this.prisma.characterIdentity.update({
      where: { id: identityId },
      data: normalizeEntityData(dto, 'characterIdentity'),
    }));
  }

  async deleteIdentity(projectId: string, characterId: string, identityId: string) {
    return writeScoped(() => this.getIdentity(projectId, characterId, identityId), () => this.prisma.characterIdentity.update({ where: { id: identityId }, data: { deletedAt: new Date() } }));
  }

  private async ensureProject(projectId: string) {
    await ensureActiveProject(this.prisma.project, projectId);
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
    const normalized = normalizeNullableJsonFields(
      normalizeStrings(data, ['name', 'kind', 'role', 'roleType', 'lifeStatus', 'personality', 'motivation', 'background', 'appearance', 'voiceStyle', 'arc', 'sourceType', 'sourceId']),
      'character',
    );
    return { ...normalized, ...(data.aliases ? { aliases: [...new Set(data.aliases.map((alias) => alias.trim()).filter(Boolean))] } : {}) };
  }

  private validateRole(role?: string | null) {
    if (role === undefined || role === null) return;
    const trimmed = role.trim();
    if (!characterRoleOptions.some((option) => option.value === trimmed)) throw new BadRequestException('roleType must be a supported character role');
  }


}
