import { Injectable } from '@nestjs/common';
import { LLMProviderType } from '@prisma/client';
import { LlmProviderAdapter } from './llm-provider-adapter.interface';
import {
  extractConfigNumber,
  extractTimeoutMs,
  LlmModelInfo,
  mapToolsNotSupportedError,
  normalizeRequestError,
  readSseEvents,
  requestJson,
  requestRaw,
  toProviderError,
} from './http-transport';
import { safeParseToolArgumentsObject } from './openai-tools';
import {
  GenerateTextInput,
  GenerateTextResult,
  LlmMessage,
  LlmProviderError,
  LlmProviderErrorCode,
  LlmStreamEvent,
  LlmToolCall,
  LlmToolChoice,
  LlmToolDefinition,
  StreamTextInput,
  TestConnectionInput,
  TestConnectionResult,
  TokenUsage,
} from '../types/llm-provider.types';

export const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com';
const ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_ANTHROPIC_MAX_TOKENS = 4096;
const PROVIDER_LABEL = 'Anthropic';

@Injectable()
export class AnthropicAdapter implements LlmProviderAdapter {
  readonly type = LLMProviderType.anthropic;

  async generateText(input: GenerateTextInput): Promise<GenerateTextResult> {
    const apiKey = this.requireApiKey(input.provider.gatewayKey);
    const baseUrl = input.provider.baseUrl?.trim() || DEFAULT_ANTHROPIC_BASE_URL;
    const payload = this.buildPayload(input, false);
    const toolsRequested = Boolean(input.tools && input.tools.length > 0);

    let response: unknown;
    try {
      response = await requestJson({
        baseUrl,
        path: this.resolvePath(baseUrl, 'messages'),
        providerLabel: PROVIDER_LABEL,
        headers: this.authHeaders(apiKey),
        body: payload,
        signal: input.abortSignal,
        timeoutMs: extractTimeoutMs(input.provider.config),
      });
    } catch (error) {
      throw mapToolsNotSupportedError(error, toolsRequested);
    }

    const toolCalls = this.extractToolCalls(response);
    return {
      text: this.extractText(response),
      finishReason: this.extractFinishReason(response),
      tokenUsage: this.extractTokenUsage(response),
      ...(toolCalls ? { toolCalls } : {}),
      raw: response,
    };
  }

  async *streamText(input: StreamTextInput): AsyncIterable<LlmStreamEvent> {
    const toolsRequested = Boolean(input.tools && input.tools.length > 0);
    try {
      yield* this.readStream(input);
    } catch (error) {
      const normalized = mapToolsNotSupportedError(
        normalizeRequestError(error, input.abortSignal, PROVIDER_LABEL),
        toolsRequested,
      );
      yield {
        type: 'error',
        error: toProviderError(normalized, PROVIDER_LABEL),
      };
    }
  }

  private async *readStream(input: StreamTextInput): AsyncIterable<LlmStreamEvent> {
    yield { type: 'start', providerId: input.provider.id, model: input.provider.model };

    const apiKey = this.requireApiKey(input.provider.gatewayKey);
    const baseUrl = input.provider.baseUrl?.trim() || DEFAULT_ANTHROPIC_BASE_URL;
    const payload = this.buildPayload(input, true);
    const toolsRequested = Boolean(input.tools && input.tools.length > 0);

    const response = await requestRaw({
      baseUrl,
      path: this.resolvePath(baseUrl, 'messages'),
      providerLabel: PROVIDER_LABEL,
      headers: {
        ...this.authHeaders(apiKey),
        'Content-Type': 'application/json',
      },
      init: {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      signal: input.abortSignal,
      timeoutMs: extractTimeoutMs(input.provider.config),
    });

    let inputTokens: number | undefined;
    let outputTokens: number | undefined;
    let finishReason: string | undefined;
    const pendingToolBlocks = new Map<number, { id: string; name: string; inputJson: string }>();

    for await (const sse of readSseEvents(response, { signal: input.abortSignal, providerLabel: PROVIDER_LABEL })) {
      let json: Record<string, unknown>;
      try {
        json = JSON.parse(sse.data) as Record<string, unknown>;
      } catch {
        yield {
          type: 'error',
          error: { code: 'PROVIDER_ERROR', message: 'Failed to parse Anthropic stream event', retryable: false },
        };
        return;
      }

      const eventType = typeof json.type === 'string' ? json.type : sse.event;
      if (eventType === 'error' || json.error) {
        const mapped = mapToolsNotSupportedError(this.mapStreamError(json.error), toolsRequested);
        yield { type: 'error', error: toProviderError(mapped, PROVIDER_LABEL) };
        return;
      }

      if (eventType === 'message_start') {
        const usage = (json.message as { usage?: Record<string, unknown> } | undefined)?.usage;
        if (typeof usage?.input_tokens === 'number') inputTokens = usage.input_tokens;
        if (typeof usage?.output_tokens === 'number') outputTokens = usage.output_tokens;
        continue;
      }

      if (eventType === 'content_block_start') {
        const index = typeof json.index === 'number' ? json.index : pendingToolBlocks.size;
        const block = json.content_block as { type?: unknown; id?: unknown; name?: unknown; input?: unknown } | undefined;
        if (block?.type === 'tool_use' && typeof block.name === 'string' && block.name.trim().length > 0) {
          const initialInput = block.input && typeof block.input === 'object' && Object.keys(block.input as Record<string, unknown>).length > 0
            ? JSON.stringify(block.input)
            : '';
          pendingToolBlocks.set(index, {
            id: typeof block.id === 'string' && block.id.trim().length > 0 ? block.id.trim() : `toolu_${index}`,
            name: block.name.trim(),
            inputJson: initialInput,
          });
        }
        continue;
      }

      if (eventType === 'content_block_delta') {
        const delta = json.delta as { type?: unknown; text?: unknown; partial_json?: unknown } | undefined;
        if (delta?.type === 'text_delta' && typeof delta.text === 'string' && delta.text.length > 0) {
          yield { type: 'delta', text: delta.text };
        } else if (delta?.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
          const index = typeof json.index === 'number' ? json.index : 0;
          const pending = pendingToolBlocks.get(index);
          if (pending) {
            pending.inputJson += delta.partial_json;
          }
        }
        continue;
      }

      if (eventType === 'content_block_stop') {
        const index = typeof json.index === 'number' ? json.index : -1;
        const pending = pendingToolBlocks.get(index);
        if (pending) {
          pendingToolBlocks.delete(index);
          yield {
            type: 'tool_call',
            call: {
              id: pending.id,
              name: pending.name,
              argumentsJson: pending.inputJson.length > 0 ? pending.inputJson : '{}',
            },
          };
        }
        continue;
      }

      if (eventType === 'message_delta') {
        const delta = json.delta as { stop_reason?: unknown } | undefined;
        if (typeof delta?.stop_reason === 'string' && delta.stop_reason.length > 0) {
          finishReason = delta.stop_reason;
        }
        const usage = json.usage as Record<string, unknown> | undefined;
        if (typeof usage?.input_tokens === 'number') inputTokens = usage.input_tokens;
        if (typeof usage?.output_tokens === 'number') outputTokens = usage.output_tokens;
        continue;
      }

      if (eventType === 'message_stop') {
        for (const pending of pendingToolBlocks.values()) {
          yield {
            type: 'tool_call',
            call: {
              id: pending.id,
              name: pending.name,
              argumentsJson: pending.inputJson.length > 0 ? pending.inputJson : '{}',
            },
          };
        }
        pendingToolBlocks.clear();
        const tokenUsage = this.buildTokenUsage(inputTokens, outputTokens);
        if (tokenUsage) {
          yield { type: 'usage', tokenUsage };
        }
        yield { type: 'done', finishReason: finishReason ?? 'end_turn' };
        return;
      }
    }

    if (finishReason) {
      for (const pending of pendingToolBlocks.values()) {
        yield {
          type: 'tool_call',
          call: {
            id: pending.id,
            name: pending.name,
            argumentsJson: pending.inputJson.length > 0 ? pending.inputJson : '{}',
          },
        };
      }
      pendingToolBlocks.clear();
      const tokenUsage = this.buildTokenUsage(inputTokens, outputTokens);
      if (tokenUsage) {
        yield { type: 'usage', tokenUsage };
      }
      yield { type: 'done', finishReason };
    } else {
      yield {
        type: 'error',
        error: { code: 'PROVIDER_ERROR', message: '模型连接中断，输出未完整返回。请重新生成。', retryable: true },
      };
    }
  }

  async testConnection(input: TestConnectionInput): Promise<TestConnectionResult> {
    const startedAt = Date.now();
    try {
      const result = await this.generateText({
        provider: input.provider,
        messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
        temperature: 0,
        maxTokens: 16,
        abortSignal: input.timeoutMs ? AbortSignal.timeout(input.timeoutMs) : undefined,
      });

      const ok = result.text.trim().length > 0;
      return {
        ok,
        providerId: input.provider.id,
        model: input.provider.model,
        latencyMs: Date.now() - startedAt,
        message: ok ? 'Anthropic connection succeeded' : 'Anthropic returned empty text',
        tokenUsage: result.tokenUsage,
      };
    } catch (error) {
      return {
        ok: false,
        providerId: input.provider.id,
        model: input.provider.model,
        latencyMs: Date.now() - startedAt,
        message: 'Anthropic connection failed',
        error: toProviderError(error, PROVIDER_LABEL),
      };
    }
  }

  async listModels(baseUrl?: string | null, apiKey?: string | null): Promise<LlmModelInfo[]> {
    const key = this.requireApiKey(apiKey);
    const normalizedBaseUrl = baseUrl?.trim() || DEFAULT_ANTHROPIC_BASE_URL;
    const json = await requestJson({
      baseUrl: normalizedBaseUrl,
      path: this.resolvePath(normalizedBaseUrl, 'models'),
      providerLabel: PROVIDER_LABEL,
      headers: this.authHeaders(key),
      method: 'GET',
    }) as { data?: unknown };

    const data = Array.isArray(json?.data) ? json.data : [];
    return data
      .filter((item: unknown): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string')
      .map((item: Record<string, unknown>) => ({
        id: item.id as string,
        object: typeof item.type === 'string' ? item.type : 'model',
        ownedBy: 'anthropic',
      }));
  }

  private requireApiKey(apiKey?: string | null): string {
    const trimmed = apiKey?.trim();
    if (!trimmed) {
      throw {
        code: 'MISSING_GATEWAY_KEY',
        message: 'Anthropic API key is required',
        retryable: false,
      } satisfies LlmProviderError;
    }
    return trimmed;
  }

  private authHeaders(apiKey: string): Record<string, string> {
    return {
      'x-api-key': apiKey,
      'anthropic-version': ANTHROPIC_VERSION,
    };
  }

  private resolvePath(baseUrl: string, endpoint: 'messages' | 'models'): string {
    try {
      const parsed = new URL(baseUrl);
      const pathname = parsed.pathname.replace(/\/+$/, '');
      if (pathname.endsWith('/v1')) {
        return `/${endpoint}`;
      }
    } catch {
      // let joinBaseUrl raise INVALID_BASE_URL
    }
    return `/v1/${endpoint}`;
  }

  private buildPayload(input: GenerateTextInput, stream: boolean): Record<string, unknown> {
    const { system, messages } = this.convertMessages(input.messages);
    const maxTokens = input.maxTokens
      ?? extractConfigNumber(input.provider.config, 'defaultMaxTokens')
      ?? DEFAULT_ANTHROPIC_MAX_TOKENS;
    const temperature = input.temperature ?? extractConfigNumber(input.provider.config, 'defaultTemperature');
    const toolFields = this.buildToolFields(input.tools, input.toolChoice);

    return {
      model: input.provider.model,
      ...(system ? { system } : {}),
      messages,
      max_tokens: maxTokens,
      ...(temperature !== undefined ? { temperature } : {}),
      ...toolFields,
      stream,
    };
  }

  private buildToolFields(
    tools?: LlmToolDefinition[],
    toolChoice?: LlmToolChoice,
  ): Record<string, unknown> {
    if (!tools || tools.length === 0) {
      return {};
    }
    const serializedTools = tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters,
    }));
    if (!toolChoice) {
      return { tools: serializedTools };
    }
    const serializedChoice = toolChoice === 'auto'
      ? { type: 'auto' }
      : toolChoice === 'none'
        ? { type: 'none' }
        : { type: 'tool', name: toolChoice.name };
    return {
      tools: serializedTools,
      tool_choice: serializedChoice,
    };
  }

  private convertMessages(inputMessages: LlmMessage[]): {
    system?: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string | Array<Record<string, unknown>> }>;
  } {
    const systemParts: string[] = [];
    const messages: Array<{ role: 'user' | 'assistant'; content: string | Array<Record<string, unknown>> }> = [];

    for (const message of inputMessages) {
      if (message.role === 'system') {
        if (message.content.length > 0) {
          systemParts.push(message.content);
        }
        continue;
      }

      if (message.role === 'assistant' && message.toolCalls && message.toolCalls.length > 0) {
        const blocks: Array<Record<string, unknown>> = [];
        if (message.content.length > 0) {
          blocks.push({ type: 'text', text: message.content });
        }
        for (const call of message.toolCalls) {
          blocks.push({
            type: 'tool_use',
            id: call.id,
            name: call.name,
            input: safeParseToolArgumentsObject(call.argumentsJson),
          });
        }
        messages.push({ role: 'assistant', content: blocks });
        continue;
      }

      if (message.role === 'tool') {
        const toolResultBlock: Record<string, unknown> = {
          type: 'tool_result',
          tool_use_id: message.toolCallId ?? '',
          content: message.content,
        };
        const previous = messages[messages.length - 1];
        if (previous && previous.role === 'user' && Array.isArray(previous.content)) {
          previous.content.push(toolResultBlock);
        } else {
          messages.push({ role: 'user', content: [toolResultBlock] });
        }
        continue;
      }

      messages.push({
        role: message.role === 'assistant' ? 'assistant' : 'user',
        content: message.content,
      });
    }

    if (messages.length === 0) {
      messages.push({ role: 'user', content: 'Continue.' });
    }

    return {
      system: systemParts.length > 0 ? systemParts.join('\n\n') : undefined,
      messages,
    };
  }

  private extractToolCalls(response: unknown): LlmToolCall[] | undefined {
    if (!response || typeof response !== 'object') return undefined;
    const content = (response as { content?: unknown }).content;
    if (!Array.isArray(content)) return undefined;

    const calls: LlmToolCall[] = [];
    content.forEach((block, index) => {
      if (!block || typeof block !== 'object') return;
      const item = block as { type?: unknown; id?: unknown; name?: unknown; input?: unknown };
      if (item.type !== 'tool_use') return;
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (!name) return;
      const id = typeof item.id === 'string' && item.id.trim().length > 0 ? item.id.trim() : `toolu_${index}`;
      const argumentsJson = item.input && typeof item.input === 'object'
        ? JSON.stringify(item.input)
        : typeof item.input === 'string'
          ? item.input
          : '{}';
      calls.push({ id, name, argumentsJson });
    });

    return calls.length > 0 ? calls : undefined;
  }

  private extractText(response: unknown): string {
    if (!response || typeof response !== 'object') return '';
    const content = (response as { content?: unknown }).content;
    if (!Array.isArray(content)) return '';
    return content
      .filter((block): block is { type: string; text: string } => Boolean(block)
        && typeof block === 'object'
        && (block as { type?: unknown }).type === 'text'
        && typeof (block as { text?: unknown }).text === 'string')
      .map((block) => block.text)
      .join('');
  }

  private extractFinishReason(response: unknown): string | undefined {
    if (!response || typeof response !== 'object') return undefined;
    const reason = (response as { stop_reason?: unknown }).stop_reason;
    return typeof reason === 'string' ? reason : undefined;
  }

  private extractTokenUsage(response: unknown): TokenUsage | undefined {
    if (!response || typeof response !== 'object') return undefined;
    const usage = (response as { usage?: Record<string, unknown> }).usage;
    if (!usage) return undefined;

    const inputTokens = typeof usage.input_tokens === 'number' ? usage.input_tokens : undefined;
    const outputTokens = typeof usage.output_tokens === 'number' ? usage.output_tokens : undefined;
    return this.buildTokenUsage(inputTokens, outputTokens);
  }

  private buildTokenUsage(inputTokens?: number, outputTokens?: number): TokenUsage | undefined {
    if (inputTokens === undefined && outputTokens === undefined) {
      return undefined;
    }
    const totalTokens = (inputTokens ?? 0) + (outputTokens ?? 0);
    return {
      promptTokens: inputTokens,
      completionTokens: outputTokens,
      totalTokens,
    };
  }

  private mapStreamError(rawError: unknown): LlmProviderError {
    const errorObj = rawError && typeof rawError === 'object' ? rawError as Record<string, unknown> : undefined;
    const errorType = typeof errorObj?.type === 'string' ? errorObj.type : undefined;
    const message = typeof rawError === 'string'
      ? rawError
      : typeof errorObj?.message === 'string' && errorObj.message.trim().length > 0
        ? errorObj.message.trim()
        : 'Anthropic stream returned an error';

    let code: LlmProviderErrorCode = 'PROVIDER_ERROR';
    let retryable = true;

    if (errorType === 'authentication_error' || errorType === 'permission_error') {
      code = 'AUTH_FAILED';
      retryable = false;
    } else if (errorType === 'not_found_error') {
      code = 'MODEL_NOT_FOUND';
      retryable = false;
    } else if (errorType === 'rate_limit_error') {
      code = 'RATE_LIMITED';
      retryable = true;
    } else if (errorType === 'invalid_request_error') {
      code = 'UNKNOWN';
      retryable = false;
    }

    return { code, message, retryable };
  }
}
