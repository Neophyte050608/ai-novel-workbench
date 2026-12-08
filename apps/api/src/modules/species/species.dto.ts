

export class CreateSpeciesAbilityDto {
  name!: string;
  aliases?: string[];
  abilityType?: string;
  summary?: string;
  description?: string;
  effect?: string;
  cost?: string;
  limitation?: string;
  condition?: string;
  inheritanceType?: string;
  awakeningCondition?: string;
  masteryNotes?: string;
  isCommon?: boolean;
  isInheritable?: boolean;
  isUnique?: boolean;
  visibility?: string;
  importance?: number;
  sourceType?: string;
  sourceId?: string;
}

export { EntityRuleLinkDto as CreateSpeciesRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export class CreateSpeciesTraitDto {
  traitType?: string;
  name!: string;
  summary?: string;
  description?: string;
  isInheritable?: boolean;
  isCommon?: boolean;
  importance?: number;
  sourceType?: string;
  sourceId?: string;
}

export class CreateSpeciesDto {
  parentId?: string;
  name!: string;
  aliases?: string[];
  speciesType?: string;
  narrativeRole?: string;
  summary?: string;
  description?: string;
  appearance?: string;
  lifespan?: string;
  reproduction?: string;
  socialStructure?: string;
  rarity?: string;
  status?: string;
  visibility?: string;
  importance?: number;
  orderIndex?: number;
  sourceType?: string;
  sourceId?: string;
}

export interface UpdateSpeciesAbilityDto extends Partial<CreateSpeciesAbilityDto> {
}
export class UpdateSpeciesAbilityDto {}

export { UpdateEntityRuleLinkDto as UpdateSpeciesRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export interface UpdateSpeciesTraitDto extends Partial<CreateSpeciesTraitDto> {
}
export class UpdateSpeciesTraitDto {}

export interface UpdateSpeciesDto extends Omit<Partial<CreateSpeciesDto>, 'parentId'> {
  parentId?: string | null;
}
export class UpdateSpeciesDto {}
