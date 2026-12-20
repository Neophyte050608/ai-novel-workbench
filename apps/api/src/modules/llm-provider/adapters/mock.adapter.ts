import { Injectable } from '@nestjs/common';
import { LLMProviderType } from '@prisma/client';
import { LlmProviderAdapter } from './llm-provider-adapter.interface';
import {
  GenerateTextInput,
  GenerateTextResult,
  LlmProviderError,
  LlmStreamEvent,
  LlmToolCall,
  StreamTextInput,
  TestConnectionInput,
  TestConnectionResult,
  TokenUsage,
} from '../types/llm-provider.types';

const DEFAULT_MOCK_TEXT = '夜色压在城墙上，风从旧巷深处吹来。她停在门前，听见屋内传来一声极轻的叹息。';

type MockProviderConfig = {
  text?: string;
  chunkSize?: number;
  latencyMs?: number;
  shouldFail?: boolean;
  unsupportedTools?: boolean;
  toolCallRounds?: LlmToolCall[][];
};

@Injectable()
export class MockAdapter implements LlmProviderAdapter {
  readonly type = LLMProviderType.mock;

  async generateText(input: GenerateTextInput): Promise<GenerateTextResult> {
    try {
      this.throwIfAborted(input.abortSignal);
      const config = this.parseConfig(input.provider.config);
      if (config.shouldFail) {
        throw new Error('Mock provider configured to fail');
      }
      const toolsRequested = Boolean(input.tools && input.tools.length > 0);
      if (toolsRequested && config.unsupportedTools) {
        throw {
          code: 'TOOLS_NOT_SUPPORTED',
          message: 'Mock provider does not support tools',
          retryable: false,
        } satisfies LlmProviderError;
      }

      await this.delay(config.latencyMs ?? 0, input.abortSignal);

      const scriptedToolCalls = this.resolveScriptedToolCalls(input, config);
      if (scriptedToolCalls) {
        return {
          text: '',
          finishReason: 'tool_calls',
          toolCalls: scriptedToolCalls,
          tokenUsage: this.estimateUsage(
            input.messages.map((message) => message.content).join('\n'),
            JSON.stringify(scriptedToolCalls),
          ),
          raw: { provider: 'mock', toolCalls: scriptedToolCalls },
        };
      }

      const text = config.text || DEFAULT_MOCK_TEXT;

      return {
        text,
        finishReason: 'stop',
        tokenUsage: this.estimateUsage(input.messages.map((message) => message.content).join('\n'), text),
        raw: { provider: 'mock' },
      };
    } catch (error) {
      throw this.toAbortOrProviderError(error, input.abortSignal);
    }
  }

  async *streamText(input: StreamTextInput): AsyncIterable<LlmStreamEvent> {
    const config = this.parseConfig(input.provider.config);
    yield { type: 'start', providerId: input.provider.id, model: input.provider.model };

    if (config.shouldFail) {
      yield {
        type: 'error',
        error: {
          code: 'PROVIDER_ERROR',
          message: 'Mock provider configured to fail',
          retryable: true,
        },
      };
      return;
    }

    const toolsRequested = Boolean(input.tools && input.tools.length > 0);
    if (toolsRequested && config.unsupportedTools) {
      yield {
        type: 'error',
        error: {
          code: 'TOOLS_NOT_SUPPORTED',
          message: 'Mock provider does not support tools',
          retryable: false,
        },
      };
      return;
    }

    const scriptedToolCalls = this.resolveScriptedToolCalls(input, config);
    if (scriptedToolCalls) {
      try {
        this.throwIfAborted(input.abortSignal);
        await this.delay(config.latencyMs ?? 0, input.abortSignal);
      } catch (error) {
        yield { type: 'error', error: this.toAbortOrProviderError(error, input.abortSignal) };
        return;
      }
      for (const call of scriptedToolCalls) {
        yield { type: 'tool_call', call };
      }
      yield {
        type: 'usage',
        tokenUsage: this.estimateUsage(
          input.messages.map((message) => message.content).join('\n'),
          JSON.stringify(scriptedToolCalls),
        ),
      };
      yield { type: 'done', finishReason: 'tool_calls' };
      return;
    }

    const text = config.text || DEFAULT_MOCK_TEXT;
    const chunkSize = Math.max(1, config.chunkSize ?? 8);
    try {
      this.throwIfAborted(input.abortSignal);
      for (let index = 0; index < text.length; index += chunkSize) {
        await this.delay(config.latencyMs ?? 0, input.abortSignal);
        yield { type: 'delta', text: text.slice(index, index + chunkSize) };
      }
    } catch (error) {
      yield { type: 'error', error: this.toAbortOrProviderError(error, input.abortSignal) };
      return;
    }

    yield { type: 'usage', tokenUsage: this.estimateUsage(input.messages.map((message) => message.content).join('\n'), text) };
    yield { type: 'done', finishReason: 'stop' };
  }

  async testConnection(input: TestConnectionInput): Promise<TestConnectionResult> {
    const startedAt = Date.now();
    const abortSignal = input.timeoutMs ? AbortSignal.timeout(input.timeoutMs) : undefined;
    try {
      const result = await this.generateText({
        provider: input.provider,
        messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
        temperature: 0,
        maxTokens: 8,
        abortSignal,
      });

      return {
        ok: true,
        providerId: input.provider.id,
        model: input.provider.model,
        latencyMs: Date.now() - startedAt,
        message: 'Mock provider connection succeeded',
        tokenUsage: result.tokenUsage,
      };
    } catch (error) {
      return {
        ok: false,
        providerId: input.provider.id,
        model: input.provider.model,
        latencyMs: Date.now() - startedAt,
        message: 'Mock provider connection failed',
        error: this.toAbortOrProviderError(error, abortSignal),
      };
    }
  }

  private parseConfig(config: unknown): MockProviderConfig {
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      return {};
    }

    const raw = config as Record<string, unknown>;
    const toolCallRounds = Array.isArray(raw.toolCallRounds)
      ? raw.toolCallRounds
        .filter((round): round is unknown[] => Array.isArray(round))
        .map((round) => round
          .filter((call): call is Record<string, unknown> => Boolean(call) && typeof call === 'object' && typeof (call as { name?: unknown }).name === 'string')
          .map((call, idx) => ({
            id: typeof call.id === 'string' && call.id.trim().length > 0 ? call.id.trim() : `mock_call_${idx}`,
            name: (call.name as string).trim(),
            argumentsJson: typeof call.argumentsJson === 'string'
              ? call.argumentsJson
              : call.arguments && typeof call.arguments === 'object'
                ? JSON.stringify(call.arguments)
                : '{}',
          })))
      : undefined;

    return {
      text: typeof raw.text === 'string' ? raw.text : undefined,
      chunkSize: typeof raw.chunkSize === 'number' ? raw.chunkSize : undefined,
      latencyMs: typeof raw.latencyMs === 'number' ? raw.latencyMs : undefined,
      shouldFail: typeof raw.shouldFail === 'boolean' ? raw.shouldFail : undefined,
      unsupportedTools: typeof raw.unsupportedTools === 'boolean' ? raw.unsupportedTools : undefined,
      toolCallRounds,
    };
  }

  private resolveScriptedToolCalls(input: GenerateTextInput, config: MockProviderConfig): LlmToolCall[] | undefined {
    if (!input.tools || input.tools.length === 0 || input.toolChoice === 'none') {
      return undefined;
    }
    if (!config.toolCallRounds || config.toolCallRounds.length === 0) {
      return undefined;
    }
    const roundIndex = input.messages.filter((message) => message.role === 'assistant' && Boolean(message.toolCalls?.length)).length;
    const roundCalls = config.toolCallRounds[roundIndex];
    if (!roundCalls || roundCalls.length === 0) {
      return undefined;
    }
    return roundCalls;
  }

  private estimateUsage(prompt: string, completion: string): TokenUsage {
    const promptTokens = Math.max(1, Math.ceil(prompt.length / 4));
    const completionTokens = Math.max(1, Math.ceil(completion.length / 4));
    return {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
    };
  }

  private throwIfAborted(signal?: AbortSignal): void {
    if (!signal?.aborted) return;
    if (signal.reason instanceof Error) throw signal.reason;
    const error = new Error('Mock request was aborted');
    error.name = 'AbortError';
    throw error;
  }

  private toAbortOrProviderError(error: unknown, signal?: AbortSignal): LlmProviderError {
    if (error && typeof error === 'object' && 'code' in error && 'message' in error && 'retryable' in error) {
      return error as LlmProviderError;
    }
    if (error instanceof Error && error.name === 'TimeoutError') {
      return { code: 'TIMEOUT', message: 'Mock provider request timed out', retryable: true };
    }
    if (signal?.aborted) {
      if (signal.reason instanceof Error && signal.reason.name === 'TimeoutError') {
        return { code: 'TIMEOUT', message: 'Mock provider request timed out', retryable: true };
      }
      return { code: 'ABORTED', message: 'Mock provider request was aborted', retryable: false };
    }
    if (error instanceof Error && error.name === 'AbortError') {
      return { code: 'ABORTED', message: 'Mock provider request was aborted', retryable: false };
    }
    return {
      code: 'PROVIDER_ERROR',
      message: error instanceof Error ? error.message : 'Unknown mock provider error',
      retryable: true,
    };
  }

  private delay(ms: number, signal?: AbortSignal): Promise<void> {
    this.throwIfAborted(signal);
    if (ms <= 0) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        try {
          this.throwIfAborted(signal);
        } catch (error) {
          reject(error);
        }
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }
}
