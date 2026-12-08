import { EntityImportanceDto, EntitySourceDto } from '../../common/entity-crud/entity-crud.helpers';


export { EntityRuleLinkDto as CreateStoryItemRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export class CreateStoryItemStateDto extends EntitySourceDto {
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
}

export class CreateStoryItemDto extends EntityImportanceDto {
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
  orderIndex?: number;
}

export { UpdateEntityRuleLinkDto as UpdateStoryItemRuleDto } from '../../common/entity-crud/entity-crud.helpers';

export interface UpdateStoryItemStateDto extends Partial<CreateStoryItemStateDto> {
}
export class UpdateStoryItemStateDto {}

export interface UpdateStoryItemDto extends Partial<CreateStoryItemDto> {
}
export class UpdateStoryItemDto {}
