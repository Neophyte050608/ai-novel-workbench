import { LlmProviderError, LlmProviderErrorCode } from '../types/llm-provider.types';

export const DEFAULT_TIMEOUT_MS = 180_000;
export const MIN_TIMEOUT_MS = 1_000;
export const MAX_TIMEOUT_MS = 180_000;
export const DEFAULT_USER_AGENT = 'ai-novel-workbench';

export type SseEvent = {
  event?: string;
  data: string;
};

export type LlmModelInfo = {
  id: string;
  object?: string;
  ownedBy?: string;
};

export type RequestRawOptions = {
  baseUrl: string | null | undefined;
  path: string;
  providerLabel: string;
  init?: RequestInit;
  headers?: HeadersInit;
  timeoutMs?: number;
  signal?: AbortSignal;
};

export type RequestJsonOptions = RequestRawOptions & {
  method?: 'GET' | 'POST';
  body?: unknown;
};

const responseTimeoutSignals = new WeakMap<Response, AbortSignal>();

export function normalizeTimeoutMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_TIMEOUT_MS;
  }
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.round(value)));
}

export function extractTimeoutMs(config: unknown): number {
  return normalizeTimeoutMs(extractConfigNumber(config, 'timeoutMs'));
}

export function extractConfigNumber(config: unknown, key: string): number | undefined {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return undefined;
  }
  const value = (config as Record<string, unknown>)[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function joinBaseUrl(baseUrl: string | null | undefined, path: string, providerLabel: string): string {
  if (!baseUrl || baseUrl.trim().length === 0) {
    throw {
      code: 'INVALID_BASE_URL',
      message: `${providerLabel} baseUrl is required`,
      retryable: false,
    } satisfies LlmProviderError;
  }

  try {
    const parsed = new URL(baseUrl.trim());
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error('invalid baseUrl');
    }
    const normalizedBasePath = parsed.pathname.replace(/\/+$/, '');
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    return new URL(`${parsed.origin}${normalizedBasePath}${normalizedPath}`).toString();
  } catch {
    throw {
      code: 'INVALID_BASE_URL',
      message: `${providerLabel} baseUrl is invalid`,
      retryable: false,
    } satisfies LlmProviderError;
  }
}

const TOOLS_NOT_SUPPORTED_PATTERNS = [
  /\b(?:tool[s_ -]?(?:use|call|calling|choice)?|function[s_ -]?(?:call|calling)?)\b.{0,48}\b(?:not supported|unsupported|not available|disallowed|unrecognized|unknown|not enabled|disabled)\b/i,
  /\b(?:does not support|doesn't support|do not support|not support|unsupported)\b.{0,48}\b(?:tool|tools|tool_choice|function|functions|function_call)\b/i,
  /\bunknown field\b.{0,24}\b(?:tools|tool_choice|toolConfig|functionDeclarations)\b/i,
];

export function isToolsNotSupportedMessage(message: string): boolean {
  return TOOLS_NOT_SUPPORTED_PATTERNS.some((pattern) => pattern.test(message));
}

export function mapToolsNotSupportedError(error: unknown, toolsRequested: boolean): unknown {
  if (!toolsRequested || !isProviderError(error)) {
    return error;
  }
  const status = error.statusCode;
  const eligibleStatus = status === undefined || status === 400 || status === 422 || status === 501;
  if (eligibleStatus && isToolsNotSupportedMessage(error.message)) {
    return {
      ...error,
      code: 'TOOLS_NOT_SUPPORTED',
      retryable: false,
    } satisfies LlmProviderError;
  }
  return error;
}

export function codeFromStatus(status: number): LlmProviderErrorCode {
  if (status === 401 || status === 403) return 'AUTH_FAILED';
  if (status === 404) return 'MODEL_NOT_FOUND';
  if (status === 429) return 'RATE_LIMITED';
  if (status >= 500) return 'PROVIDER_ERROR';
  return 'UNKNOWN';
}

export async function errorFromResponse(response: Response, providerLabel: string): Promise<LlmProviderError> {
  let message = `${providerLabel} request failed with status ${response.status}`;
  try {
    const json = await response.json();
    const providerMessage = json?.error?.message || json?.message;
    if (typeof providerMessage === 'string' && providerMessage.trim().length > 0) {
      message = providerMessage.trim();
    }
  } catch {
    // ignore response parse error
  }

  return {
    code: codeFromStatus(response.status),
    message,
    retryable: response.status === 429 || response.status >= 500,
    statusCode: response.status,
  };
}

export function isProviderError(error: unknown): error is LlmProviderError {
  return Boolean(error)
    && typeof error === 'object'
    && typeof (error as LlmProviderError).code === 'string'
    && typeof (error as LlmProviderError).message === 'string';
}

export function normalizeRequestError(
  error: unknown,
  externalSignal?: AbortSignal,
  providerLabel = 'LLM provider',
  timeoutSignal?: AbortSignal,
): unknown {
  if (isProviderError(error)) return error;
  if (error instanceof Error && error.name === 'TimeoutError') {
    return { code: 'TIMEOUT', message: `${providerLabel} request timed out`, retryable: true } satisfies LlmProviderError;
  }
  if (externalSignal?.aborted) {
    if (externalSignal.reason instanceof Error && externalSignal.reason.name === 'TimeoutError') {
      return { code: 'TIMEOUT', message: `${providerLabel} request timed out`, retryable: true } satisfies LlmProviderError;
    }
    return { code: 'ABORTED', message: `${providerLabel} request was aborted`, retryable: false } satisfies LlmProviderError;
  }
  if (timeoutSignal?.aborted) {
    return { code: 'TIMEOUT', message: `${providerLabel} request timed out`, retryable: true } satisfies LlmProviderError;
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return { code: 'ABORTED', message: `${providerLabel} request was aborted`, retryable: false } satisfies LlmProviderError;
  }
  return error;
}

export function toProviderError(error: unknown, providerLabel = 'LLM provider'): LlmProviderError {
  if (isProviderError(error)) return error;
  if (error instanceof TypeError) {
    return { code: 'NETWORK_ERROR', message: `Cannot connect to ${providerLabel}`, retryable: true };
  }
  if (error instanceof Error) {
    return { code: 'UNKNOWN', message: error.message, retryable: false };
  }
  return { code: 'UNKNOWN', message: `Unknown ${providerLabel} error`, retryable: false };
}

export async function requestRaw(options: RequestRawOptions): Promise<Response> {
  const url = joinBaseUrl(options.baseUrl, options.path, options.providerLabel);
  const headers = new Headers(options.init?.headers);
  if (options.headers) {
    new Headers(options.headers).forEach((value, key) => headers.set(key, value));
  }
  if (!headers.has('User-Agent')) {
    headers.set('User-Agent', DEFAULT_USER_AGENT);
  }

  const externalSignal = options.signal ?? options.init?.signal ?? undefined;
  const effectiveTimeoutMs = normalizeTimeoutMs(options.timeoutMs);
  const timeoutSignal = AbortSignal.timeout(effectiveTimeoutMs);
  const signal = externalSignal ? AbortSignal.any([externalSignal, timeoutSignal]) : timeoutSignal;

  try {
    const response = await fetch(url, {
      ...options.init,
      headers,
      signal,
      redirect: 'error',
    });

    if (!response.ok) {
      throw await errorFromResponse(response, options.providerLabel);
    }

    responseTimeoutSignals.set(response, timeoutSignal);
    return response;
  } catch (error) {
    throw normalizeRequestError(error, externalSignal, options.providerLabel, timeoutSignal);
  }
}

export async function requestJson(options: RequestJsonOptions): Promise<unknown> {
  const method = options.method ?? (options.body !== undefined ? 'POST' : 'GET');
  const headers = new Headers(options.headers);
  if (options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await requestRaw({
    ...options,
    headers,
    init: {
      ...options.init,
      method,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    },
  });

  const timeoutSignal = responseTimeoutSignals.get(response);
  const externalSignal = options.signal ?? options.init?.signal ?? undefined;
  return response.json().catch((error) => {
    throw normalizeRequestError(error, externalSignal, options.providerLabel, timeoutSignal);
  });
}

export async function* readSseEvents(
  response: Response,
  options: { signal?: AbortSignal; providerLabel?: string } = {},
): AsyncIterable<SseEvent> {
  const providerLabel = options.providerLabel ?? 'LLM provider';
  const timeoutSignal = responseTimeoutSignals.get(response);
  const reader = response.body?.getReader();
  if (!reader) {
    throw {
      code: 'PROVIDER_ERROR',
      message: `${providerLabel} returned an empty stream`,
      retryable: true,
    } satisfies LlmProviderError;
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent: string | undefined;

  try {
    while (true) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (error) {
        throw normalizeRequestError(error, options.signal, providerLabel, timeoutSignal);
      }

      const { done, value } = chunk;
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      if (done && buffer.trim()) buffer += '\n';

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, '');
        const trimmed = line.trim();
        if (trimmed.length === 0) {
          currentEvent = undefined;
          continue;
        }
        if (trimmed.startsWith(':')) {
          continue;
        }
        if (trimmed.startsWith('event:')) {
          const eventName = trimmed.slice('event:'.length).trim();
          currentEvent = eventName.length > 0 ? eventName : undefined;
          continue;
        }
        if (trimmed.startsWith('data:')) {
          const data = trimmed.slice('data:'.length).trim();
          if (data.length > 0) {
            yield { event: currentEvent, data };
            currentEvent = undefined;
          }
        }
      }

      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
