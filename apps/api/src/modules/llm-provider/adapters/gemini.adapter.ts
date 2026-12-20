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
import { safeParseToolArgumentsObject } from './openai-tools';
import {
  GenerateTextInput,
  GenerateTextResult,
  LlmMessage,
  LlmProviderError,
  LlmStreamEvent,
  LlmToolCall,
  LlmToolChoice,
  LlmToolDefinition,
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
    const toolsRequested = Boolean(input.tools && input.tools.length > 0);

    let response: unknown;
    try {
      response = await requestJson({
        baseUrl,
        path: `${this.resolvePrefix(baseUrl)}/models/${modelId}:generateContent`,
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
    const baseUrl = input.provider.baseUrl?.trim() || DEFAULT_GEMINI_BASE_URL;
    const modelId = this.normalizeModelPathSegment(input.provider.model);
    const payload = this.buildPayload(input);
    const toolsRequested = Boolean(input.tools && input.tools.length > 0);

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
    let toolCallCounter = 0;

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

      const text = this.extractText(json);
      if (text.length > 0) {
        yield { type: 'delta', text };
      }

      const toolCalls = this.extractToolCalls(json, toolCallCounter);
      if (toolCalls) {
        toolCallCounter += toolCalls.length;
        for (const call of toolCalls) {
          yield { type: 'tool_call', call };
        }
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
    const toolFields = this.buildToolFields(input.tools, input.toolChoice);

    const generationConfig: Record<string, number> = {};
    if (temperature !== undefined) generationConfig.temperature = temperature;
    if (maxOutputTokens !== undefined) generationConfig.maxOutputTokens = maxOutputTokens;

    return {
      ...(systemInstruction ? { systemInstruction } : {}),
      contents,
      ...toolFields,
      ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
    };
  }

  private buildToolFields(
    tools?: LlmToolDefinition[],
    toolChoice?: LlmToolChoice,
  ): Record<string, unknown> {
    if (!tools || tools.length === 0) {
      return {};
    }
    const functionDeclarations = tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: this.sanitizeSchemaForGemini(tool.parameters),
    }));
    const result: Record<string, unknown> = {
      tools: [{ functionDeclarations }],
    };
    if (toolChoice) {
      if (toolChoice === 'auto') {
        result.toolConfig = { functionCallingConfig: { mode: 'AUTO' } };
      } else if (toolChoice === 'none') {
        result.toolConfig = { functionCallingConfig: { mode: 'NONE' } };
      } else {
        result.toolConfig = {
          functionCallingConfig: {
            mode: 'ANY',
            allowedFunctionNames: [toolChoice.name],
          },
        };
      }
    }
    return result;
  }

  private sanitizeSchemaForGemini(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map((item) => this.sanitizeSchemaForGemini(item));
    }
    if (!value || typeof value !== 'object') {
      return value;
    }
    const result: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (key === 'additionalProperties' || key === '$schema') {
        continue;
      }
      result[key] = this.sanitizeSchemaForGemini(nested);
    }
    return result;
  }

  private convertMessages(inputMessages: LlmMessage[]): {
    systemInstruction?: { parts: Array<{ text: string }> };
    contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }>;
  } {
    const systemParts: string[] = [];
    const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];

    for (const message of inputMessages) {
      if (message.role === 'system') {
        if (message.content.length > 0) {
          systemParts.push(message.content);
        }
        continue;
      }

      if (message.role === 'assistant' && message.toolCalls && message.toolCalls.length > 0) {
        const parts: Array<Record<string, unknown>> = [];
        if (message.content.length > 0) {
          parts.push({ text: message.content });
        }
        for (const call of message.toolCalls) {
          parts.push({
            functionCall: {
              name: call.name,
              args: safeParseToolArgumentsObject(call.argumentsJson),
            },
          });
        }
        contents.push({ role: 'model', parts });
        continue;
      }

      if (message.role === 'tool') {
        const responsePart: Record<string, unknown> = {
          functionResponse: {
            name: message.toolName || 'tool',
            response: { content: message.content },
          },
        };
        const previous = contents[contents.length - 1];
        if (previous && previous.role === 'user' && previous.parts.every((part) => 'functionResponse' in part)) {
          previous.parts.push(responsePart);
        } else {
          contents.push({ role: 'user', parts: [responsePart] });
        }
        continue;
      }

      contents.push({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }],
      });
    }

    if (contents.length === 0) {
      contents.push({ role: 'user', parts: [{ text: 'Continue.' }] });
    }

    return {
      systemInstruction: systemParts.length > 0 ? { parts: [{ text: systemParts.join('\n\n') }] } : undefined,
      contents,
    };
  }

  private extractToolCalls(response: unknown, startIndex = 0): LlmToolCall[] | undefined {
    if (!response || typeof response !== 'object') return undefined;
    const candidates = (response as { candidates?: Array<{ content?: { parts?: unknown } }> }).candidates;
    const parts = candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return undefined;

    const calls: LlmToolCall[] = [];
    parts.forEach((part) => {
      if (!part || typeof part !== 'object') return;
      const functionCall = (part as { functionCall?: { id?: unknown; name?: unknown; args?: unknown } }).functionCall;
      if (!functionCall || typeof functionCall !== 'object') return;
      const name = typeof functionCall.name === 'string' ? functionCall.name.trim() : '';
      if (!name) return;
      const id = typeof functionCall.id === 'string' && functionCall.id.trim().length > 0
        ? functionCall.id.trim()
        : `gemini_call_${startIndex + calls.length}`;
      const argumentsJson = functionCall.args && typeof functionCall.args === 'object'
        ? JSON.stringify(functionCall.args)
        : typeof functionCall.args === 'string'
          ? functionCall.args
          : '{}';
      calls.push({ id, name, argumentsJson });
    });

    return calls.length > 0 ? calls : undefined;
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
