

export { EntityRuleLinkDto as CreateStoryItemRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export class CreateStoryItemStateDto {
  chapterId?: string;
  stage?: string;
  orderIndex?: number;
  owner?: string;
  location?: string;
  lifecycleStatus?: string;
  visibility?: string;
  condition?: string;
  powerState?: string;
  eventSummary?: string;
  stateNote?: string;
  sourceType?: string;
  sourceId?: string;
}

export class CreateStoryItemDto {
  parentId?: string;
  name!: string;
  aliases?: string[];
  itemType?: string;
  narrativeRole?: string;
  summary?: string;
  description?: string;
  origin?: string;
  appearance?: string;
  function?: string;
  effect?: string;
  cost?: string;
  limitation?: string;
  owner?: string;
  location?: string;
  lifecycleStatus?: string;
  visibility?: string;
  importance?: number;
  orderIndex?: number;
  sourceType?: string;
  sourceId?: string;
}

export { UpdateEntityRuleLinkDto as UpdateStoryItemRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export interface UpdateStoryItemStateDto extends Partial<CreateStoryItemStateDto> {
}
export class UpdateStoryItemStateDto {}

export interface UpdateStoryItemDto extends Partial<CreateStoryItemDto> {
}
export class UpdateStoryItemDto {}
