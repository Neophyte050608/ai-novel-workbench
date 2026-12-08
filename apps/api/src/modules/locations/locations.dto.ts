

export class CreateLocationFactionDto {
  factionId!: string;
  relationType?: string;
  influenceLevel?: string;
  isCurrent?: boolean;
  startsAt?: string;
  endsAt?: string;
  notes?: string;
  sourceType?: string;
  sourceId?: string;
}

export { EntityRuleLinkDto as CreateLocationRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export class CreateLocationStateDto {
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
  sourceType?: string;
  sourceId?: string;
}

export class CreateLocationDto {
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
  importance?: number;
  orderIndex?: number;
  sourceType?: string;
  sourceId?: string;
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
