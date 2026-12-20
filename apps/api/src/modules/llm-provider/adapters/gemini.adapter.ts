import { Injectable } from '@nestjs/common';
import { LLMProviderType } from '@prisma/client';
import { LlmProviderAdapter } from './llm-provider-adapter.interface';
import {
  codeFromStatus,
  extractConfigNumber,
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
  LlmMessage,
  LlmProviderError,
  LlmStreamEvent,
  StreamTextInput,
  TestConnectionInput,
  TestConnectionResult,
  TokenUsage,
} from '../types/llm-provider.types';

export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const PROVIDER_LABEL = 'Gemini';

@Injectable()
export class GeminiAdapter implements LlmProviderAdapter {
  readonly type = LLMProviderType.gemini;

  async generateText(input: GenerateTextInput): Promise<GenerateTextResult> {
    const apiKey = this.requireApiKey(input.provider.gatewayKey);
    const baseUrl = input.provider.baseUrl?.trim() || DEFAULT_GEMINI_BASE_URL;
    const modelId = this.normalizeModelPathSegment(input.provider.model);
    const payload = this.buildPayload(input);

    const response = await requestJson({
      baseUrl,
      path: `${this.resolvePrefix(baseUrl)}/models/${modelId}:generateContent`,
      providerLabel: PROVIDER_LABEL,
      headers: this.authHeaders(apiKey),
      body: payload,
      signal: input.abortSignal,
      timeoutMs: extractTimeoutMs(input.provider.config),
    });

    return {
      text: this.extractText(response),
      finishReason: this.extractFinishReason(response),
      tokenUsage: this.extractTokenUsage(response),
      raw: response,
    };
  }

  async *streamText(input: StreamTextInput): AsyncIterable<LlmStreamEvent> {
    try {
      yield* this.readStream(input);
    } catch (error) {
      yield {
        type: 'error',
        error: toProviderError(normalizeRequestError(error, input.abortSignal, PROVIDER_LABEL), PROVIDER_LABEL),
      };
    }
  }

  private async *readStream(input: StreamTextInput): AsyncIterable<LlmStreamEvent> {
    yield { type: 'start', providerId: input.provider.id, model: input.provider.model };

    const apiKey = this.requireApiKey(input.provider.gatewayKey);
    const baseUrl = input.provider.baseUrl?.trim() || DEFAULT_GEMINI_BASE_URL;
    const modelId = this.normalizeModelPathSegment(input.provider.model);
    const payload = this.buildPayload(input);

    const response = await requestRaw({
      baseUrl,
      path: `${this.resolvePrefix(baseUrl)}/models/${modelId}:streamGenerateContent?alt=sse`,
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

    let finishReason: string | undefined;
    let latestUsage: TokenUsage | undefined;

    for await (const sse of readSseEvents(response, { signal: input.abortSignal, providerLabel: PROVIDER_LABEL })) {
      let json: Record<string, unknown>;
      try {
        json = JSON.parse(sse.data) as Record<string, unknown>;
      } catch {
        yield {
          type: 'error',
          error: { code: 'PROVIDER_ERROR', message: 'Failed to parse Gemini stream event', retryable: false },
        };
        return;
      }

      if (json.error) {
        const errorObj = typeof json.error === 'object' && json.error ? json.error as Record<string, unknown> : undefined;
        const message = typeof json.error === 'string'
          ? json.error
          : typeof errorObj?.message === 'string' && errorObj.message.trim().length > 0
            ? errorObj.message.trim()
            : 'Gemini stream returned an error';
        const statusCode = typeof errorObj?.code === 'number' ? errorObj.code : undefined;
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

      const text = this.extractText(json);
      if (text.length > 0) {
        yield { type: 'delta', text };
      }

      const usage = this.extractTokenUsage(json);
      if (usage) {
        latestUsage = usage;
      }

      const reason = this.extractFinishReason(json);
      if (reason) {
        finishReason = reason;
      }
    }

    if (latestUsage) {
      yield { type: 'usage', tokenUsage: latestUsage };
    }

    if (finishReason) {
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
        message: ok ? 'Gemini connection succeeded' : 'Gemini returned empty text',
        tokenUsage: result.tokenUsage,
      };
    } catch (error) {
      return {
        ok: false,
        providerId: input.provider.id,
        model: input.provider.model,
        latencyMs: Date.now() - startedAt,
        message: 'Gemini connection failed',
        error: toProviderError(error, PROVIDER_LABEL),
      };
    }
  }

  async listModels(baseUrl?: string | null, apiKey?: string | null): Promise<LlmModelInfo[]> {
    const key = this.requireApiKey(apiKey);
    const normalizedBaseUrl = baseUrl?.trim() || DEFAULT_GEMINI_BASE_URL;
    const json = await requestJson({
      baseUrl: normalizedBaseUrl,
      path: `${this.resolvePrefix(normalizedBaseUrl)}/models`,
      providerLabel: PROVIDER_LABEL,
      headers: this.authHeaders(key),
      method: 'GET',
    }) as { models?: unknown };

    const models = Array.isArray(json?.models) ? json.models : [];
    return models
      .filter((item: unknown): item is Record<string, unknown> => Boolean(item)
        && typeof item === 'object'
        && typeof (item as Record<string, unknown>).name === 'string')
      .map((item: Record<string, unknown>) => ({
        id: (item.name as string).replace(/^models\//i, ''),
        object: 'model',
        ownedBy: 'google',
      }))
      .filter((item) => item.id.length > 0);
  }

  private requireApiKey(apiKey?: string | null): string {
    const trimmed = apiKey?.trim();
    if (!trimmed) {
      throw {
        code: 'MISSING_GATEWAY_KEY',
        message: 'Gemini API key is required',
        retryable: false,
      } satisfies LlmProviderError;
    }
    return trimmed;
  }

  private authHeaders(apiKey: string): Record<string, string> {
    return {
      'x-goog-api-key': apiKey,
    };
  }

  private resolvePrefix(baseUrl: string): string {
    try {
      const parsed = new URL(baseUrl);
      const pathname = parsed.pathname.replace(/\/+$/, '');
      if (/\/v1(?:beta)?$/i.test(pathname)) {
        return '';
      }
    } catch {
      // let joinBaseUrl raise INVALID_BASE_URL
    }
    return '/v1beta';
  }

  private normalizeModelPathSegment(model: string): string {
    const stripped = model.trim().replace(/^models\//i, '');
    return encodeURIComponent(stripped);
  }

  private buildPayload(input: GenerateTextInput): Record<string, unknown> {
    const { systemInstruction, contents } = this.convertMessages(input.messages);
    const temperature = input.temperature ?? extractConfigNumber(input.provider.config, 'defaultTemperature');
    const maxOutputTokens = input.maxTokens ?? extractConfigNumber(input.provider.config, 'defaultMaxTokens');

    const generationConfig: Record<string, number> = {};
    if (temperature !== undefined) generationConfig.temperature = temperature;
    if (maxOutputTokens !== undefined) generationConfig.maxOutputTokens = maxOutputTokens;

    return {
      ...(systemInstruction ? { systemInstruction } : {}),
      contents,
      ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
    };
  }

  private convertMessages(inputMessages: LlmMessage[]): {
    systemInstruction?: { parts: Array<{ text: string }> };
    contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
  } {
    const systemParts: string[] = [];
    const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

    for (const message of inputMessages) {
      if (message.role === 'system') {
        if (message.content.length > 0) {
          systemParts.push(message.content);
        }
      } else {
        contents.push({
          role: message.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: message.content }],
        });
      }
    }

    if (contents.length === 0) {
      contents.push({ role: 'user', parts: [{ text: 'Continue.' }] });
    }

    return {
      systemInstruction: systemParts.length > 0 ? { parts: [{ text: systemParts.join('\n\n') }] } : undefined,
      contents,
    };
  }

  private extractText(response: unknown): string {
    if (!response || typeof response !== 'object') return '';
    const candidates = (response as { candidates?: Array<{ content?: { parts?: unknown } }> }).candidates;
    const parts = candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return '';
    return parts
      .filter((part): part is { text: string } => Boolean(part) && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string')
      .map((part) => part.text)
      .join('');
  }

  private extractFinishReason(response: unknown): string | undefined {
    if (!response || typeof response !== 'object') return undefined;
    const candidates = (response as { candidates?: Array<{ finishReason?: unknown }> }).candidates;
    const reason = candidates?.[0]?.finishReason;
    return typeof reason === 'string' && reason.length > 0 ? reason : undefined;
  }

  private extractTokenUsage(response: unknown): TokenUsage | undefined {
    if (!response || typeof response !== 'object') return undefined;
    const usage = (response as { usageMetadata?: Record<string, unknown> }).usageMetadata;
    if (!usage) return undefined;

    const promptTokens = typeof usage.promptTokenCount === 'number' ? usage.promptTokenCount : undefined;
    const completionTokens = typeof usage.candidatesTokenCount === 'number' ? usage.candidatesTokenCount : undefined;
    const rawTotal = typeof usage.totalTokenCount === 'number' ? usage.totalTokenCount : undefined;
    const totalTokens = rawTotal ?? (promptTokens !== undefined && completionTokens !== undefined ? promptTokens + completionTokens : undefined);

    if (promptTokens === undefined && completionTokens === undefined && totalTokens === undefined) {
      return undefined;
    }

    return { promptTokens, completionTokens, totalTokens };
  }
}
