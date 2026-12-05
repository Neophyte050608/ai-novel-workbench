import type { Prisma } from '@prisma/client';

export class UpdateCharacterDto {
  name?: string;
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
  importance?: number;
  currentState?: Prisma.InputJsonValue;
  sourceType?: string;
  sourceId?: string;
}
