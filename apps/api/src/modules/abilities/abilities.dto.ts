

export { EntityRuleLinkDto as CreateAbilityRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export class CreateAbilityDto {
  name!: string;
  aliases?: string[];
  abilityType?: string;
  narrativeRole?: string;
  summary?: string;
  description?: string;
  effect?: string;
  cost?: string;
  limitation?: string;
  condition?: string;
  source?: string;
  progression?: string;
  masteryNotes?: string;
  countermeasure?: string;
  visibility?: string;
  importance?: number;
  orderIndex?: number;
  sourceType?: string;
  sourceId?: string;
}

export { UpdateEntityRuleLinkDto as UpdateAbilityRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export interface UpdateAbilityDto extends Partial<CreateAbilityDto> {
}
export class UpdateAbilityDto {}
