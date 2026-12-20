import { LLMProviderType } from '@prisma/client';

export class MagpieModelsDto {
  type?: LLMProviderType;
  baseUrl?: string;
  gatewayKey?: string;
  apiKey?: string;
  providerId?: string;
}
