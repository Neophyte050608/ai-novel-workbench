import { EntityImportanceDto } from '../../common/entity-crud/entity-crud.helpers';


export class CreateWorldItemDto extends EntityImportanceDto {
  name!: string;
  type?: string;
  summary?: string;
  content?: string;
  tags?: string[];
  visibility?: string;
}

export interface UpdateWorldItemDto extends Partial<CreateWorldItemDto> {
}
export class UpdateWorldItemDto {}
