import { LLMProviderType } from '@prisma/client';

export class TestMagpieConnectionDto {
  type?: LLMProviderType;
  baseUrl?: string;
  gatewayKey?: string;
  apiKey?: string;
  model?: string;
  providerId?: string;
}
