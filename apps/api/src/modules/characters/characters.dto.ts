import { EntityImportanceDto, EntitySourceDto } from '../../common/entity-crud/entity-crud.helpers';
import type { Prisma } from '@prisma/client';

export class CreateCharacterIdentityDto extends EntityImportanceDto {
  title!: string;
  description?: string;
  type?: string;
  isPublic?: boolean;
  startsAt?: string;
  endsAt?: string;
}

export class CreateCharacterStateDto extends EntitySourceDto {
  chapterId?: string;
  stage?: string;
  orderIndex?: number;
  location?: string;
  physicalState?: string;
  emotionalState?: string;
  goal?: string;
  knownSecrets?: Prisma.InputJsonValue;
  relationshipChanges?: Prisma.InputJsonValue;
  statusNote?: string;
}

export class CreateCharacterDto extends EntityImportanceDto {
  name!: string;
  aliases?: string[];
  roleType?: string;
  fieldStatus?: Prisma.InputJsonValue;
  kind?: string;
  role?: string;
  lifeStatus?: string;
  personality?: string;
  motivation?: string;
  background?: string;
  appearance?: string;
  voiceStyle?: string;
  relationshipMap?: Prisma.InputJsonValue;
  arc?: string;
  currentState?: Prisma.InputJsonValue;
}

export interface UpdateCharacterIdentityDto extends Omit<Partial<CreateCharacterIdentityDto>, 'description' | 'type' | 'startsAt' | 'endsAt' | 'sourceType' | 'sourceId'> {
  description?: string | null;
  type?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
}
export class UpdateCharacterIdentityDto {}

export interface UpdateCharacterStateDto extends Omit<Partial<CreateCharacterStateDto>, 'chapterId' | 'location' | 'physicalState' | 'emotionalState' | 'goal' | 'statusNote' | 'sourceType' | 'sourceId'> {
  chapterId?: string | null;
  location?: string | null;
  physicalState?: string | null;
  emotionalState?: string | null;
  goal?: string | null;
  statusNote?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
}
export class UpdateCharacterStateDto {}

export interface UpdateCharacterDto extends Partial<CreateCharacterDto> {
}
export class UpdateCharacterDto {}
