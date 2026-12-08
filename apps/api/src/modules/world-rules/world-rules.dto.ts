import { EntityImportanceDto } from '../../common/entity-crud/entity-crud.helpers';
export class CreateWorldRuleDto extends EntityImportanceDto {
  title!: string;
  summary?: string;
  content?: string;
  ruleType?: string;
  category?: string;
  priority?: string;
  status?: string;
  condition?: string;
  effect?: string;
  cost?: string;
  exception?: string;
  violationConsequence?: string;
  isHardRule?: boolean;
  isRevealed?: boolean;
  visibility?: string;
}

export interface UpdateWorldRuleDto extends Partial<CreateWorldRuleDto> {}
export class UpdateWorldRuleDto {}
