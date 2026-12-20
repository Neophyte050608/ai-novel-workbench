import { LLMProviderType } from '@prisma/client';

export class TestProviderConnectionDto {
  type?: LLMProviderType;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  gatewayKey?: string;
  providerId?: string;
}
