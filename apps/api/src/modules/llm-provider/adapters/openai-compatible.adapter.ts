import { Injectable } from '@nestjs/common';
import { LLMProviderType } from '@prisma/client';
import { LlmProviderAdapter } from './llm-provider-adapter.interface';
import {
  codeFromStatus,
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
import {
  buildOpenAiToolFields,
  extractOpenAiToolCalls,
  OpenAiStreamToolCallAccumulator,
  serializeOpenAiMessages,
} from './openai-tools';
import {
  GenerateTextInput,
  GenerateTextResult,
  LlmStreamEvent,
  StreamTextInput,
  TestConnectionInput,
  TestConnectionResult,
  TokenUsage,
} from '../types/llm-provider.types';

export const DEFAULT_OPENAI_COMPATIBLE_BASE_URL = 'https://api.openai.com/v1';

const PROVIDER_LABEL = 'OpenAI-compatible provider';

@Injectable()
export class OpenAiCompatibleAdapter implements LlmProviderAdapter {
  readonly type = LLMProviderType.openai_compatible;

  async generateText(input: GenerateTextInput): Promise<GenerateTextResult> {
    const temperature = input.temperature ?? extractConfigNumber(input.provider.config, 'defaultTemperature');
    const maxTokens = input.maxTokens ?? extractConfigNumber(input.provider.config, 'defaultMaxTokens');
    const toolsRequested = Boolean(input.tools && input.tools.length > 0);

    let response: unknown;
    try {
      response = await requestJson({
        baseUrl: input.provider.baseUrl?.trim() || DEFAULT_OPENAI_COMPATIBLE_BASE_URL,
        path: '/chat/completions',
        providerLabel: PROVIDER_LABEL,
        headers: this.authHeaders(input.provider.gatewayKey),
        body: {
          model: input.provider.model,
          messages: serializeOpenAiMessages(input.messages),
          ...(temperature !== undefined ? { temperature } : {}),
          ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
          ...buildOpenAiToolFields(input.tools, input.toolChoice),
          stream: false,
        },
        signal: input.abortSignal,
        timeoutMs: extractTimeoutMs(input.provider.config),
      });
    } catch (error) {
      throw mapToolsNotSupportedError(error, toolsRequested);
    }

    const toolCalls = extractOpenAiToolCalls(response);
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

    const temperature = input.temperature ?? extractConfigNumber(input.provider.config, 'defaultTemperature');
    const maxTokens = input.maxTokens ?? extractConfigNumber(input.provider.config, 'defaultMaxTokens');
    const toolsRequested = Boolean(input.tools && input.tools.length > 0);

    const response = await requestRaw({
      baseUrl: input.provider.baseUrl?.trim() || DEFAULT_OPENAI_COMPATIBLE_BASE_URL,
      path: '/chat/completions',
      providerLabel: PROVIDER_LABEL,
      headers: {
        ...this.authHeaders(input.provider.gatewayKey),
        'Content-Type': 'application/json',
      },
      init: {
        method: 'POST',
        body: JSON.stringify({
          model: input.provider.model,
          messages: serializeOpenAiMessages(input.messages),
          ...(temperature !== undefined ? { temperature } : {}),
          ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
          ...buildOpenAiToolFields(input.tools, input.toolChoice),
          stream: true,
          stream_options: { include_usage: true },
        }),
      },
      signal: input.abortSignal,
      timeoutMs: extractTimeoutMs(input.provider.config),
    });

    let finishReason: string | undefined;
    const toolAccumulator = new OpenAiStreamToolCallAccumulator();

    for await (const sse of readSseEvents(response, { signal: input.abortSignal, providerLabel: PROVIDER_LABEL })) {
      if (sse.data === '[DONE]') {
        for (const call of toolAccumulator.flush()) {
          yield { type: 'tool_call', call };
        }
        yield { type: 'done', finishReason: finishReason ?? 'stop' };
        return;
      }

      try {
        const json = JSON.parse(sse.data);
        if (json?.error) {
          const message = typeof json.error === 'string'
            ? json.error
            : typeof json.error?.message === 'string' && json.error.message.trim().length > 0
              ? json.error.message.trim()
              : `${PROVIDER_LABEL} stream returned an error`;
          const statusCode = typeof json.error?.status === 'number'
            ? json.error.status
            : typeof json.error?.statusCode === 'number'
              ? json.error.statusCode
              : undefined;
          const mapped = mapToolsNotSupportedError({
            code: statusCode ? codeFromStatus(statusCode) : 'PROVIDER_ERROR',
            message,
            retryable: statusCode ? statusCode === 429 || statusCode >= 500 : true,
            ...(statusCode ? { statusCode } : {}),
          }, toolsRequested);
          yield {
            type: 'error',
            error: toProviderError(mapped, PROVIDER_LABEL),
          };
          return;
        }

        const delta = this.extractDeltaContent(json?.choices?.[0]?.delta?.content);
        if (delta.length > 0) {
          yield { type: 'delta', text: delta };
        }

        toolAccumulator.pushDelta(json?.choices?.[0]?.delta?.tool_calls);

        const usage = this.extractTokenUsage(json);
        if (usage) {
          yield { type: 'usage', tokenUsage: usage };
        }

        const reason = json?.choices?.[0]?.finish_reason;
        if (typeof reason === 'string' && reason.length > 0) {
          finishReason = reason;
        }
      } catch {
        yield {
          type: 'error',
          error: { code: 'PROVIDER_ERROR', message: `Failed to parse ${PROVIDER_LABEL} stream event`, retryable: false },
        };
        return;
      }
    }

    if (finishReason) {
      for (const call of toolAccumulator.flush()) {
        yield { type: 'tool_call', call };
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
        maxTokens: 8,
        abortSignal: input.timeoutMs ? AbortSignal.timeout(input.timeoutMs) : undefined,
      });

      const ok = result.text.trim().length > 0;
      return {
        ok,
        providerId: input.provider.id,
        model: input.provider.model,
        latencyMs: Date.now() - startedAt,
        message: ok ? 'OpenAI-compatible connection succeeded' : 'OpenAI-compatible provider returned empty text',
        tokenUsage: result.tokenUsage,
      };
    } catch (error) {
      return {
        ok: false,
        providerId: input.provider.id,
        model: input.provider.model,
        latencyMs: Date.now() - startedAt,
        message: 'OpenAI-compatible connection failed',
        error: toProviderError(error, PROVIDER_LABEL),
      };
    }
  }

  async listModels(baseUrl?: string | null, apiKey?: string | null): Promise<LlmModelInfo[]> {
    const json = await requestJson({
      baseUrl: baseUrl?.trim() || DEFAULT_OPENAI_COMPATIBLE_BASE_URL,
      path: '/models',
      providerLabel: PROVIDER_LABEL,
      headers: this.authHeaders(apiKey),
      method: 'GET',
    }) as { data?: unknown };

    const data = Array.isArray(json?.data) ? json.data : [];
    return data
      .filter((item: unknown): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string')
      .map((item: Record<string, unknown>) => ({
        id: item.id as string,
        object: typeof item.object === 'string' ? item.object : undefined,
        ownedBy: typeof item.owned_by === 'string' ? item.owned_by : undefined,
      }));
  }

  private authHeaders(apiKey?: string | null): Record<string, string> {
    const key = apiKey?.trim();
    return key ? { Authorization: `Bearer ${key}` } : {};
  }

  private extractDeltaContent(content: unknown): string {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      return content
        .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
          ? (part as { text: string }).text
          : ''))
        .join('');
    }
    return '';
  }

  private extractText(response: unknown): string {
    if (!response || typeof response !== 'object') return '';
    const choices = (response as { choices?: Array<{ message?: { content?: unknown }; text?: unknown }> }).choices;
    const first = choices?.[0];
    const content = first?.message?.content ?? first?.text;
    return this.extractDeltaContent(content);
  }

  private extractFinishReason(response: unknown): string | undefined {
    if (!response || typeof response !== 'object') return undefined;
    const choices = (response as { choices?: Array<{ finish_reason?: unknown }> }).choices;
    const reason = choices?.[0]?.finish_reason;
    return typeof reason === 'string' ? reason : undefined;
  }

  private extractTokenUsage(response: unknown): TokenUsage | undefined {
    if (!response || typeof response !== 'object') return undefined;
    const usage = (response as { usage?: Record<string, unknown> }).usage;
    if (!usage) return undefined;

    const promptTokens = typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : undefined;
    const completionTokens = typeof usage.completion_tokens === 'number' ? usage.completion_tokens : undefined;
    const rawTotal = typeof usage.total_tokens === 'number' ? usage.total_tokens : undefined;
    const totalTokens = rawTotal ?? (promptTokens !== undefined && completionTokens !== undefined ? promptTokens + completionTokens : undefined);

    if (promptTokens === undefined && completionTokens === undefined && totalTokens === undefined) {
      return undefined;
    }

    return { promptTokens, completionTokens, totalTokens };
  }
}
