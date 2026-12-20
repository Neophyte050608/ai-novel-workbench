import { LLMProviderType } from '@prisma/client';

export class ProviderModelsDto {
  type?: LLMProviderType;
  baseUrl?: string;
  apiKey?: string;
  gatewayKey?: string;
  providerId?: string;
}
