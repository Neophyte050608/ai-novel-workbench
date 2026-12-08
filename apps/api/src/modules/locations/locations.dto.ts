import { EntityImportanceDto, EntitySourceDto } from '../../common/entity-crud/entity-crud.helpers';


export class CreateLocationFactionDto extends EntitySourceDto {
  factionId!: string;
  relationType?: string;
  influenceLevel?: string;
  isCurrent?: boolean;
  startsAt?: string;
  endsAt?: string;
  notes?: string;
}

export { EntityRuleLinkDto as CreateLocationRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export class CreateLocationStateDto extends EntitySourceDto {
  chapterId?: string;
  stage?: string;
  orderIndex?: number;
  lifecycleStatus?: string;
  dangerLevel?: string;
  accessRule?: string;
  visibility?: string;
  environmentChanges?: string;
  controlSummary?: string;
  eventSummary?: string;
  stateNote?: string;
}

export class CreateLocationDto extends EntityImportanceDto {
  fieldStatus?: import('@prisma/client').Prisma.InputJsonValue;
  parentId?: string;
  name!: string;
  aliases?: string[];
  locationType?: string;
  narrativeRole?: string;
  summary?: string;
  description?: string;
  environment?: string;
  atmosphere?: string;
  terrain?: string;
  climate?: string;
  accessRule?: string;
  dangerLevel?: string;
  lifecycleStatus?: string;
  visibility?: string;
  orderIndex?: number;
}

export interface UpdateLocationFactionDto extends Partial<CreateLocationFactionDto> {
}
export class UpdateLocationFactionDto {}

export { UpdateEntityRuleLinkDto as UpdateLocationRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export interface UpdateLocationStateDto extends Omit<Partial<CreateLocationStateDto>, 'chapterId'> {
  chapterId?: string | null;
}
export class UpdateLocationStateDto {}

export interface UpdateLocationDto extends Omit<Partial<CreateLocationDto>, 'parentId'> {
  parentId?: string | null;
}
export class UpdateLocationDto {}
