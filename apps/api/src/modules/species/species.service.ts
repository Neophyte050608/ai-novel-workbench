import { getActive, ensureActiveProject, listScoped, writeScoped, normalizeStrings, validateEntityWrite, ensureRelation } from '../../common/entity-crud/entity-crud.helpers';
import { CreateSpeciesDto, UpdateSpeciesDto, CreateSpeciesTraitDto, UpdateSpeciesTraitDto, CreateSpeciesAbilityDto, UpdateSpeciesAbilityDto, CreateSpeciesRuleDto, UpdateSpeciesRuleDto } from './species.dto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { confirmedAssets } from '../../common/queries/confirmed-assets';
import { assertNoAncestorCycle } from '../../common/validation/hierarchy';
import { lockHierarchy } from '../../infrastructure/prisma/row-lock';

const speciesOrderBy = [{ importance: 'desc' as const }, { orderIndex: 'asc' as const }, { updatedAt: 'desc' as const }];
const traitOrderBy = [{ importance: 'desc' as const }, { updatedAt: 'desc' as const }];
const abilityOrderBy = [{ importance: 'desc' as const }, { updatedAt: 'desc' as const }];
const ruleOrderBy = [{ orderIndex: 'asc' as const }, { createdAt: 'asc' as const }];

type SpeciesData = Omit<UpdateSpeciesDto, never>;
type TraitData = Omit<UpdateSpeciesTraitDto, never>;
type AbilityData = Omit<UpdateSpeciesAbilityDto, never>;
type RuleData = Omit<UpdateSpeciesRuleDto, never>;

@Injectable()
export class SpeciesService {
  constructor(private readonly prisma: PrismaService) { }

  listForContext(projectId: string, take: number) {
    return listScoped(this.prisma.species, confirmedAssets(projectId, take));
  }

  async listSpecies(projectId: string) {
    return listScoped(this.prisma.species, { where: { projectId, deletedAt: null }, orderBy: speciesOrderBy }, () => this.ensureProject(projectId));
  }

  async getSpecies(projectId: string, speciesId: string) {
    return getActive(this.prisma.species, { id: speciesId, projectId, deletedAt: null }, `Species ${speciesId} not found in project ${projectId}`, () => this.ensureProject(projectId));
  }

  async createSpecies(projectId: string, dto: CreateSpeciesDto) {
    validateEntityWrite(dto, 'species', false, 'name', ['importance', 'orderIndex']);
    return writeScoped(async () => {
      await this.ensureProject(projectId);
      await this.ensureParentSpeciesBoundary(projectId, dto.parentId);
    }, () => this.prisma.species.create({
      data: {
        ...this.normalizeSpeciesData(dto),
        name: dto.name.trim(),
        aliases: this.normalizeAliases(dto.aliases),
        projectId,
        canonStatus: 'draft',
      },
    }));
  }

  async updateSpecies(projectId: string, speciesId: string, dto: UpdateSpeciesDto) {
    if (Object.prototype.hasOwnProperty.call(dto ?? {}, 'parentId')) {
      return this.prisma.$transaction(async (tx) => {
        await lockHierarchy(tx, projectId, 'species');
        return new SpeciesService(tx as unknown as PrismaService).updateSpeciesRecord(projectId, speciesId, dto);
      });
    }
    return this.updateSpeciesRecord(projectId, speciesId, dto);
  }

  private async updateSpeciesRecord(projectId: string, speciesId: string, dto: UpdateSpeciesDto) {
    validateEntityWrite(dto, 'species', true, 'name', ['importance', 'orderIndex']);
    return writeScoped(async () => {
      await this.getSpecies(projectId, speciesId);
      await this.ensureParentSpeciesBoundary(projectId, dto.parentId ?? undefined, speciesId);
    }, () => this.prisma.species.update({
      where: { id: speciesId },
      data: {
        ...this.normalizeSpeciesData(dto),
        aliases: dto.aliases === undefined ? undefined : this.normalizeAliases(dto.aliases),
      },
    }));
  }

  async deleteSpecies(projectId: string, speciesId: string) {
    return writeScoped(() => this.getSpecies(projectId, speciesId), () => this.prisma.species.update({ where: { id: speciesId }, data: { deletedAt: new Date() } }));
  }

  async confirmSpecies(projectId: string, speciesId: string) {
    return writeScoped(() => this.getSpecies(projectId, speciesId), () => this.prisma.species.update({ where: { id: speciesId }, data: { canonStatus: 'confirmed' } }));
  }

  async archiveSpecies(projectId: string, speciesId: string) {
    return writeScoped(() => this.getSpecies(projectId, speciesId), () => this.prisma.species.update({ where: { id: speciesId }, data: { canonStatus: 'archived' } }));
  }

  async getProfile(projectId: string, speciesId: string) {
    const species = await this.getSpecies(projectId, speciesId);
    const [traits, abilities, rules] = await Promise.all([
      this.prisma.speciesTrait.findMany({ where: { projectId, speciesId, deletedAt: null }, orderBy: traitOrderBy }),
      this.prisma.speciesAbility.findMany({ where: { projectId, speciesId, deletedAt: null }, orderBy: abilityOrderBy }),
      this.prisma.speciesRule.findMany({ where: { projectId, speciesId }, orderBy: ruleOrderBy }),
    ]);
    return { species, traits, abilities, rules };
  }

  async listTraits(projectId: string, speciesId: string) {
    return listScoped(this.prisma.speciesTrait, { where: { projectId, speciesId, deletedAt: null }, orderBy: traitOrderBy }, () => this.getSpecies(projectId, speciesId));
  }

  async getTrait(projectId: string, speciesId: string, traitId: string) {
    return getActive(this.prisma.speciesTrait, { id: traitId, projectId, speciesId, deletedAt: null }, `SpeciesTrait ${traitId} not found in species ${speciesId}`, () => this.getSpecies(projectId, speciesId));
  }

  async createTrait(projectId: string, speciesId: string, dto: CreateSpeciesTraitDto) {
    validateEntityWrite(dto, 'speciesTrait', false, 'name', ['importance']);
    return writeScoped(() => this.getSpecies(projectId, speciesId), () => this.prisma.speciesTrait.create({
      data: {
        ...this.normalizeTraitData(dto),
        name: dto.name.trim(),
        projectId,
        speciesId,
        canonStatus: 'draft',
      },
    }));
  }

  async updateTrait(projectId: string, speciesId: string, traitId: string, dto: UpdateSpeciesTraitDto) {
    validateEntityWrite(dto, 'speciesTrait', true, 'name', ['importance']);
    return writeScoped(() => this.getTrait(projectId, speciesId, traitId), () => this.prisma.speciesTrait.update({ where: { id: traitId }, data: this.normalizeTraitData(dto) }));
  }

  async deleteTrait(projectId: string, speciesId: string, traitId: string) {
    return writeScoped(() => this.getTrait(projectId, speciesId, traitId), () => this.prisma.speciesTrait.update({ where: { id: traitId }, data: { deletedAt: new Date() } }));
  }

  async listAbilities(projectId: string, speciesId: string) {
    return listScoped(this.prisma.speciesAbility, { where: { projectId, speciesId, deletedAt: null }, orderBy: abilityOrderBy }, () => this.getSpecies(projectId, speciesId));
  }

  async getAbility(projectId: string, speciesId: string, abilityId: string) {
    return getActive(this.prisma.speciesAbility, { id: abilityId, projectId, speciesId, deletedAt: null }, `SpeciesAbility ${abilityId} not found in species ${speciesId}`, () => this.getSpecies(projectId, speciesId));
  }

  async createAbility(projectId: string, speciesId: string, dto: CreateSpeciesAbilityDto) {
    validateEntityWrite(dto, 'speciesAbility', false, 'name', ['importance']);
    return writeScoped(() => this.getSpecies(projectId, speciesId), () => this.prisma.speciesAbility.create({
      data: {
        ...this.normalizeAbilityData(dto),
        name: dto.name.trim(),
        aliases: this.normalizeAliases(dto.aliases),
        projectId,
        speciesId,
        canonStatus: 'draft',
      },
    }));
  }

  async updateAbility(projectId: string, speciesId: string, abilityId: string, dto: UpdateSpeciesAbilityDto) {
    validateEntityWrite(dto, 'speciesAbility', true, 'name', ['importance']);
    return writeScoped(() => this.getAbility(projectId, speciesId, abilityId), () => this.prisma.speciesAbility.update({
      where: { id: abilityId },
      data: {
        ...this.normalizeAbilityData(dto),
        aliases: dto.aliases === undefined ? undefined : this.normalizeAliases(dto.aliases),
      },
    }));
  }

  async deleteAbility(projectId: string, speciesId: string, abilityId: string) {
    return writeScoped(() => this.getAbility(projectId, speciesId, abilityId), () => this.prisma.speciesAbility.update({ where: { id: abilityId }, data: { deletedAt: new Date() } }));
  }

  async listRules(projectId: string, speciesId: string) {
    return listScoped(this.prisma.speciesRule, { where: { projectId, speciesId }, orderBy: ruleOrderBy }, () => this.getSpecies(projectId, speciesId));
  }

  async getRule(projectId: string, speciesId: string, speciesRuleId: string) {
    return getActive(this.prisma.speciesRule, { id: speciesRuleId, projectId, speciesId }, `SpeciesRule ${speciesRuleId} not found in species ${speciesId}`, () => this.getSpecies(projectId, speciesId));
  }

  async createRule(projectId: string, speciesId: string, dto: CreateSpeciesRuleDto) {
    validateEntityWrite(dto, 'rule', false, 'worldRuleId', ['orderIndex']);
    return writeScoped(async () => {
      await this.getSpecies(projectId, speciesId);
      await this.ensureWorldRuleBoundary(projectId, dto.worldRuleId);
    }, () => this.prisma.speciesRule.create({
      data: {
        ...this.normalizeRuleData(dto),
        worldRuleId: dto.worldRuleId.trim(),
        projectId,
        speciesId,
      },
    }));
  }

  async updateRule(projectId: string, speciesId: string, speciesRuleId: string, dto: UpdateSpeciesRuleDto) {
    validateEntityWrite(dto, 'rule', true, 'worldRuleId', ['orderIndex']);
    return writeScoped(async () => {
      await this.getRule(projectId, speciesId, speciesRuleId);
      await this.ensureWorldRuleBoundary(projectId, dto.worldRuleId);
    }, () => this.prisma.speciesRule.update({ where: { id: speciesRuleId }, data: this.normalizeRuleData(dto) }));
  }

  async deleteRule(projectId: string, speciesId: string, speciesRuleId: string) {
    return writeScoped(() => this.getRule(projectId, speciesId, speciesRuleId), () => this.prisma.speciesRule.delete({ where: { id: speciesRuleId } }));
  }

  private async ensureProject(projectId: string) {
    await ensureActiveProject(this.prisma.project, projectId);
  }

  private async ensureParentSpeciesBoundary(projectId: string, parentId?: string | null, selfId?: string) {
    if (parentId === undefined || parentId === null) return;
    const normalizedParentId = parentId.trim();
    if (!normalizedParentId) {
      throw new BadRequestException('parentId cannot be empty');
    }
    if (normalizedParentId === selfId) {
      throw new BadRequestException('parentId cannot be the species itself');
    }
    const parent = await this.prisma.species.findFirst({ where: { id: normalizedParentId, projectId, deletedAt: null }, select: { id: true } });
    if (!parent) {
      throw new BadRequestException('parentId must belong to the project');
    }
    await assertNoAncestorCycle(this.prisma.species, projectId, normalizedParentId, selfId);
  }

  private async ensureWorldRuleBoundary(projectId: string, worldRuleId?: string | null) {
    await ensureRelation(this.prisma.worldRule, projectId, worldRuleId, 'worldRuleId');
  }

  private normalizeSpeciesData(data: SpeciesData) {
    return normalizeStrings(data, [
      'parentId', 'name', 'speciesType', 'narrativeRole', 'summary', 'description', 'appearance', 'lifespan',
      'reproduction', 'socialStructure', 'rarity', 'status', 'visibility', 'sourceType', 'sourceId',
    ]);
  }

  private normalizeTraitData(data: TraitData) {
    return normalizeStrings(data, ['traitType', 'name', 'summary', 'description', 'sourceType', 'sourceId']);
  }

  private normalizeAbilityData(data: AbilityData) {
    return normalizeStrings(data, [
      'name', 'abilityType', 'summary', 'description', 'effect', 'cost', 'limitation', 'condition',
      'inheritanceType', 'awakeningCondition', 'masteryNotes', 'visibility', 'sourceType', 'sourceId',
    ]);
  }

  private normalizeRuleData(data: RuleData) {
    return normalizeStrings(data, ['worldRuleId', 'relationType', 'enforcementLevel', 'notes']);
  }

  private normalizeAliases(aliases: string[] | undefined) {
    return aliases?.map((alias) => alias.trim()).filter((alias) => alias.length > 0) ?? [];
  }
}
