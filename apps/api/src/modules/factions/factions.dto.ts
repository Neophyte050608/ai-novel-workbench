import { EntityImportanceDto, EntitySourceDto } from '../../common/entity-crud/entity-crud.helpers';


export class CreateFactionMembershipDto extends EntitySourceDto {
  characterId!: string;
  membershipType?: string;
  roleTitle?: string;
  rank?: string;
  department?: string;
  isCurrent?: boolean;
  isPublic?: boolean;
  startsAt?: string;
  endsAt?: string;
  notes?: string;
}

export class CreateFactionRelationDto extends EntitySourceDto {
  targetFactionId!: string;
  relationType?: string;
  direction?: string;
  strength?: string;
  isCurrent?: boolean;
  startsAt?: string;
  endsAt?: string;
  description?: string;
}

export { EntityRuleLinkDto as CreateFactionRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export class CreateFactionStateDto extends EntitySourceDto {
  chapterId?: string;
  stage?: string;
  orderIndex?: number;
  status?: string;
  powerLevel?: string;
  influenceLevel?: string;
  resourceState?: string;
  internalState?: string;
  publicReputation?: string;
  goal?: string;
  conflictSummary?: string;
  eventSummary?: string;
  stateNote?: string;
}

export class CreateFactionDto extends EntityImportanceDto {
  parentId?: string;
  name!: string;
  aliases?: string[];
  factionType?: string;
  narrativeRole?: string;
  summary?: string;
  description?: string;
  ideology?: string;
  goal?: string;
  structure?: string;
  resources?: string;
  status?: string;
  visibility?: string;
  orderIndex?: number;
}

export class ListFactionsQueryDto {
  canonStatus?: string;
  status?: string;
  factionType?: string;
  narrativeRole?: string;
  keyword?: string;
  parentId?: string;
  page?: string;
  pageSize?: string;
}

export interface UpdateFactionMembershipDto extends Partial<CreateFactionMembershipDto> {
}
export class UpdateFactionMembershipDto {}

export interface UpdateFactionRelationDto extends Partial<CreateFactionRelationDto> {
}
export class UpdateFactionRelationDto {}

export { UpdateEntityRuleLinkDto as UpdateFactionRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export interface UpdateFactionStateDto extends Omit<Partial<CreateFactionStateDto>, 'chapterId'> {
  chapterId?: string | null;
}
export class UpdateFactionStateDto {}

export interface UpdateFactionDto extends Omit<Partial<CreateFactionDto>, 'parentId'> {
  parentId?: string | null;
}
export class UpdateFactionDto {}
