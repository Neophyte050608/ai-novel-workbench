import { LLMProviderType } from '@prisma/client';

export type LlmProviderType = LLMProviderType;

export type LlmMessageRole = 'system' | 'user' | 'assistant' | 'tool';

export type LlmToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type LlmToolChoice =
  | 'auto'
  | 'none'
  | { type: 'tool'; name: string };

export type LlmToolCall = {
  id: string;
  name: string;
  argumentsJson: string;
};

export type LlmMessage = {
  role: LlmMessageRole;
  content: string;
  toolCalls?: LlmToolCall[];
  toolCallId?: string;
  toolName?: string;
};

export type TokenUsage = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};

export type ResolvedLlmProvider = {
  id: string;
  type: LlmProviderType;
  name: string;
  baseUrl?: string | null;
  model: string;
  gatewayKey?: string | null;
  config?: unknown;
};

export type GenerateTextInput = {
  provider: ResolvedLlmProvider;
  messages: LlmMessage[];
  tools?: LlmToolDefinition[];
  toolChoice?: LlmToolChoice;
  temperature?: number;
  maxTokens?: number;
  abortSignal?: AbortSignal;
  metadata?: {
    projectId?: string;
    taskId?: string;
    purpose?: string;
  };
};

export type StreamTextInput = GenerateTextInput;

export type GenerateTextResult = {
  text: string;
  finishReason?: string;
  tokenUsage?: TokenUsage;
  toolCalls?: LlmToolCall[];
  raw?: unknown;
};

export type LlmProviderErrorCode =
  | 'MISSING_GATEWAY_KEY'
  | 'INVALID_BASE_URL'
  | 'AUTH_FAILED'
  | 'MODEL_NOT_FOUND'
  | 'RATE_LIMITED'
  | 'TOOLS_NOT_SUPPORTED'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'NETWORK_ERROR'
  | 'PROVIDER_ERROR'
  | 'UNKNOWN';

export type LlmProviderError = {
  code: LlmProviderErrorCode;
  message: string;
  retryable?: boolean;
  statusCode?: number;
};

export type LlmStreamEvent =
  | { type: 'start'; providerId: string; model: string }
  | { type: 'delta'; text: string }
  | { type: 'tool_call'; call: LlmToolCall }
  | { type: 'usage'; tokenUsage: TokenUsage }
  | { type: 'done'; finishReason?: string }
  | { type: 'error'; error: LlmProviderError };

export type TestConnectionInput = {
  provider: ResolvedLlmProvider;
  timeoutMs?: number;
};

export type TestConnectionResult = {
  ok: boolean;
  providerId: string;
  model: string;
  latencyMs: number;
  message: string;
  tokenUsage?: TokenUsage;
  error?: LlmProviderError;
};
