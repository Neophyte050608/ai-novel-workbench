

export class CreateFactionMembershipDto {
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
  sourceType?: string;
  sourceId?: string;
}

export class CreateFactionRelationDto {
  targetFactionId!: string;
  relationType?: string;
  direction?: string;
  strength?: string;
  isCurrent?: boolean;
  startsAt?: string;
  endsAt?: string;
  description?: string;
  sourceType?: string;
  sourceId?: string;
}

export { EntityRuleLinkDto as CreateFactionRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export class CreateFactionStateDto {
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
  sourceType?: string;
  sourceId?: string;
}

export class CreateFactionDto {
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
  importance?: number;
  orderIndex?: number;
  sourceType?: string;
  sourceId?: string;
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
