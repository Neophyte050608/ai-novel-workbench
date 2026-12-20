export class UpdateLlmProviderDto {
  name?: string;
  baseUrl?: string;
  model?: string;
  gatewayKey?: string;
  apiKey?: string;
  clearGatewayKey?: boolean;
  clearApiKey?: boolean;
  config?: Record<string, unknown>;
  isDefault?: boolean;
  isEnabled?: boolean;
}
