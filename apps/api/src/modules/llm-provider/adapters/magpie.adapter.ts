import { Injectable } from '@nestjs/common';
import { LLMProviderType } from '@prisma/client';
import { LlmProviderAdapter } from './llm-provider-adapter.interface';
import {
  codeFromStatus,
  extractTimeoutMs,
  LlmModelInfo,
  normalizeRequestError,
  readSseEvents,
  requestJson,
  requestRaw,
  toProviderError,
} from './http-transport';
import {
  GenerateTextInput,
  GenerateTextResult,
  LlmStreamEvent,
  StreamTextInput,
  TestConnectionInput,
  TestConnectionResult,
  TokenUsage,
} from '../types/llm-provider.types';

const PROVIDER_LABEL = 'Magpie';

@Injectable()
export class MagpieAdapter implements LlmProviderAdapter {
  readonly type = LLMProviderType.magpie;

  async generateText(input: GenerateTextInput): Promise<GenerateTextResult> {
    const response = await requestJson({
      baseUrl: input.provider.baseUrl,
      path: '/chat/completions',
      providerLabel: PROVIDER_LABEL,
      headers: this.authHeaders(input.provider.gatewayKey),
      body: {
        model: input.provider.model,
        messages: input.messages,
        temperature: input.temperature,
        max_tokens: input.maxTokens,
        stream: false,
      },
      signal: input.abortSignal,
      timeoutMs: extractTimeoutMs(input.provider.config),
    });

    const text = this.extractText(response);
    return {
      text,
      finishReason: this.extractFinishReason(response),
      tokenUsage: this.extractTokenUsage(response),
      raw: response,
    };
  }

  async *streamText(input: StreamTextInput): AsyncIterable<LlmStreamEvent> {
    try {
      yield* this.readStream(input);
    } catch (error) {
      yield { type: 'error', error: toProviderError(normalizeRequestError(error, input.abortSignal, PROVIDER_LABEL), PROVIDER_LABEL) };
    }
  }

  private async *readStream(input: StreamTextInput): AsyncIterable<LlmStreamEvent> {
    yield { type: 'start', providerId: input.provider.id, model: input.provider.model };

    const response = await requestRaw({
      baseUrl: input.provider.baseUrl,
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
          messages: input.messages,
          temperature: input.temperature,
          max_tokens: input.maxTokens,
          stream: true,
        }),
      },
      signal: input.abortSignal,
      timeoutMs: extractTimeoutMs(input.provider.config),
    });

    let finishReason: string | undefined;

    for await (const sse of readSseEvents(response, { signal: input.abortSignal, providerLabel: PROVIDER_LABEL })) {
      if (sse.data === '[DONE]') {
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
              : 'Magpie stream returned an error';
          const statusCode = typeof json.error?.status === 'number'
            ? json.error.status
            : typeof json.error?.statusCode === 'number'
              ? json.error.statusCode
              : undefined;
          yield {
            type: 'error',
            error: {
              code: statusCode ? codeFromStatus(statusCode) : 'PROVIDER_ERROR',
              message,
              retryable: statusCode ? statusCode === 429 || statusCode >= 500 : true,
              ...(statusCode ? { statusCode } : {}),
            },
          };
          return;
        }
        const delta = json?.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta.length > 0) {
          yield { type: 'delta', text: delta };
        }
        const usage = this.extractTokenUsage(json);
        if (usage) {
          yield { type: 'usage', tokenUsage: usage };
        }
        const reason = json?.choices?.[0]?.finish_reason;
        if (typeof reason === 'string' && reason.length > 0) finishReason = reason;
      } catch {
        yield { type: 'error', error: { code: 'PROVIDER_ERROR', message: 'Failed to parse Magpie stream event', retryable: false } };
        return;
      }
    }

    if (finishReason) yield { type: 'done', finishReason };
    else yield { type: 'error', error: { code: 'PROVIDER_ERROR', message: '模型连接中断，输出未完整返回。请重新生成。', retryable: true } };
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

      return {
        ok: result.text.trim().length > 0,
        providerId: input.provider.id,
        model: input.provider.model,
        latencyMs: Date.now() - startedAt,
        message: result.text.trim().length > 0 ? 'Magpie connection succeeded' : 'Magpie returned empty text',
        tokenUsage: result.tokenUsage,
      };
    } catch (error) {
      return {
        ok: false,
        providerId: input.provider.id,
        model: input.provider.model,
        latencyMs: Date.now() - startedAt,
        message: 'Magpie connection failed',
        error: toProviderError(error, PROVIDER_LABEL),
      };
    }
  }

  async listModels(baseUrl: string, gatewayKey?: string | null): Promise<LlmModelInfo[]> {
    const json = await requestJson({
      baseUrl,
      path: '/models',
      providerLabel: PROVIDER_LABEL,
      headers: this.authHeaders(gatewayKey),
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

  private authHeaders(gatewayKey?: string | null): Record<string, string> {
    return gatewayKey ? { Authorization: `Bearer ${gatewayKey}` } : {};
  }

  private extractText(response: unknown): string {
    if (!response || typeof response !== 'object') return '';
    const choices = (response as { choices?: Array<{ message?: { content?: unknown }; text?: unknown }> }).choices;
    const first = choices?.[0];
    const content = first?.message?.content ?? first?.text;
    return typeof content === 'string' ? content : '';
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

    const promptTokens = this.optionalNumber(usage.prompt_tokens);
    const completionTokens = this.optionalNumber(usage.completion_tokens);
    const totalTokens = this.optionalNumber(usage.total_tokens);

    if (promptTokens === undefined && completionTokens === undefined && totalTokens === undefined) {
      return undefined;
    }

    return { promptTokens, completionTokens, totalTokens };
  }

  private optionalNumber(value: unknown): number | undefined {
    return typeof value === 'number' ? value : undefined;
  }
}
