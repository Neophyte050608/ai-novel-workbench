import { EntityImportanceDto } from '../../common/entity-crud/entity-crud.helpers';


export { EntityRuleLinkDto as CreateAbilityRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export class CreateAbilityDto extends EntityImportanceDto {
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
  orderIndex?: number;
}

export { UpdateEntityRuleLinkDto as UpdateAbilityRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export interface UpdateAbilityDto extends Partial<CreateAbilityDto> {
}
export class UpdateAbilityDto {}
