import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { LLMProviderType } from '@prisma/client';
import { AnthropicAdapter } from './anthropic.adapter';
import { GeminiAdapter } from './gemini.adapter';
import { OpenAiCompatibleAdapter } from './openai-compatible.adapter';
import { LlmStreamEvent } from '../types/llm-provider.types';

type FetchCall = {
  url: string;
  init?: RequestInit;
};

function sseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function withStubbedFetch<T>(
  handler: (url: string, init?: RequestInit) => Promise<Response> | Response,
  run: (calls: FetchCall[]) => Promise<T>,
): Promise<T> {
  const originalFetch = globalThis.fetch;
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;

  try {
    return await run(calls);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function collectEvents(iterable: AsyncIterable<LlmStreamEvent>): Promise<LlmStreamEvent[]> {
  const events: LlmStreamEvent[] = [];
  for await (const event of iterable) {
    events.push(event);
  }
  return events;
}

test('OpenAiCompatibleAdapter handles generateText, streamText, listModels, and testConnection', async () => {
  const adapter = new OpenAiCompatibleAdapter();

  await withStubbedFetch(
    (url, init) => {
      if (url.endsWith('/models')) {
        return jsonResponse({ data: [{ id: 'gpt-4o-mini', object: 'model', owned_by: 'openai' }] });
      }
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.stream) {
        return sseResponse([
          `data: ${JSON.stringify({ choices: [{ delta: { content: '夜色' } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: { content: '渐深。' }, finish_reason: 'stop' }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 } })}\n\n`,
          'data: [DONE]\n\n',
        ]);
      }
      return jsonResponse({
        choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
      });
    },
    async (calls) => {
      const provider = {
        id: 'openai-1',
        name: 'OpenAI',
        type: LLMProviderType.openai_compatible,
        model: 'gpt-4o-mini',
        gatewayKey: 'sk-test-openai-secret',
      };

      const gen = await adapter.generateText({
        provider,
        messages: [
          { role: 'system', content: 'You are a novelist.' },
          { role: 'user', content: 'Say OK' },
        ],
        temperature: 0.3,
        maxTokens: 32,
      });
      assert.equal(gen.text, 'OK');
      assert.equal(gen.finishReason, 'stop');
      assert.deepEqual(gen.tokenUsage, { promptTokens: 4, completionTokens: 2, totalTokens: 6 });
      assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
      assert.equal(calls[0].init?.redirect, 'error');
      assert.equal(new Headers(calls[0].init?.headers).get('authorization'), 'Bearer sk-test-openai-secret');

      const events = await collectEvents(adapter.streamText({
        provider,
        messages: [{ role: 'user', content: 'Write' }],
      }));
      assert.deepEqual(events.map((e) => e.type), ['start', 'delta', 'delta', 'usage', 'done']);
      assert.equal((events[1] as Extract<LlmStreamEvent, { type: 'delta' }>).text, '夜色');
      assert.equal((events[2] as Extract<LlmStreamEvent, { type: 'delta' }>).text, '渐深。');
      assert.deepEqual((events[3] as Extract<LlmStreamEvent, { type: 'usage' }>).tokenUsage, {
        promptTokens: 10,
        completionTokens: 6,
        totalTokens: 16,
      });
      const streamBody = JSON.parse(String(calls[1].init?.body));
      assert.deepEqual(streamBody.stream_options, { include_usage: true });

      const models = await adapter.listModels('http://127.0.0.1:11434/v1', null);
      assert.deepEqual(models, [{ id: 'gpt-4o-mini', object: 'model', ownedBy: 'openai' }]);
      assert.equal(calls[2].url, 'http://127.0.0.1:11434/v1/models');
      assert.equal(new Headers(calls[2].init?.headers).get('authorization'), null);

      const testRes = await adapter.testConnection({ provider });
      assert.equal(testRes.ok, true);
      assert.equal(testRes.model, 'gpt-4o-mini');
    },
  );
});

test('OpenAiCompatibleAdapter handles streams without usage and mid-stream errors', async () => {
  const adapter = new OpenAiCompatibleAdapter();
  const provider = {
    id: 'openai-2',
    name: 'LocalCompat',
    type: LLMProviderType.openai_compatible,
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5',
  };

  await withStubbedFetch(
    () => sseResponse([
      `data: ${JSON.stringify({ choices: [{ delta: { content: '片段' }, finish_reason: 'stop' }] })}\n\n`,
      'data: [DONE]\n\n',
    ]),
    async () => {
      const events = await collectEvents(adapter.streamText({ provider, messages: [{ role: 'user', content: 'hi' }] }));
      assert.deepEqual(events.map((e) => e.type), ['start', 'delta', 'done']);
    },
  );

  await withStubbedFetch(
    () => sseResponse([
      `data: ${JSON.stringify({ error: { message: 'rate limit exceeded', status: 429 } })}\n\n`,
    ]),
    async () => {
      const events = await collectEvents(adapter.streamText({ provider, messages: [{ role: 'user', content: 'hi' }] }));
      assert.equal(events.at(-1)?.type, 'error');
      const err = (events.at(-1) as Extract<LlmStreamEvent, { type: 'error' }>).error;
      assert.equal(err.code, 'RATE_LIMITED');
      assert.equal(err.retryable, true);
    },
  );
});

test('AnthropicAdapter maps system messages, paths, headers, non-streaming, streaming, and listModels', async () => {
  const adapter = new AnthropicAdapter();
  const secret = 'sk-ant-secret-never-leak';

  await assert.rejects(
    () => adapter.generateText({
      provider: { id: 'a0', name: 'Claude', type: LLMProviderType.anthropic, model: 'claude-sonnet-4-6' },
      messages: [{ role: 'user', content: 'hi' }],
    }),
    (error: any) => error.code === 'MISSING_GATEWAY_KEY' && !String(error.message).includes(secret),
  );

  await withStubbedFetch(
    (url, init) => {
      if (url.endsWith('/models')) {
        return jsonResponse({ data: [{ id: 'claude-sonnet-4-6', type: 'model' }] });
      }
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.stream) {
        return sseResponse([
          'event: message_start\n',
          `data: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 12 } } })}\n\n`,
          'event: content_block_delta\n',
          `data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: '雨落' } })}\n\n`,
          'event: content_block_delta\n',
          `data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: '青瓦。' } })}\n\n`,
          'event: message_delta\n',
          `data: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 8 } })}\n\n`,
          'event: message_stop\n',
          `data: ${JSON.stringify({ type: 'message_stop' })}\n\n`,
        ]);
      }
      return jsonResponse({
        content: [{ type: 'text', text: 'OK' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 15, output_tokens: 5 },
      });
    },
    async (calls) => {
      const provider = {
        id: 'anth-1',
        name: 'Anthropic',
        type: LLMProviderType.anthropic,
        baseUrl: 'https://api.anthropic.com',
        model: 'claude-sonnet-4-6',
        gatewayKey: secret,
        config: { defaultMaxTokens: 2048 },
      };

      const gen = await adapter.generateText({
        provider,
        messages: [
          { role: 'system', content: 'Rule A' },
          { role: 'system', content: 'Rule B' },
        ],
      });
      assert.equal(gen.text, 'OK');
      assert.equal(gen.finishReason, 'end_turn');
      assert.deepEqual(gen.tokenUsage, { promptTokens: 15, completionTokens: 5, totalTokens: 20 });
      assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
      assert.equal(calls[0].init?.redirect, 'error');
      const headers = new Headers(calls[0].init?.headers);
      assert.equal(headers.get('x-api-key'), secret);
      assert.equal(headers.get('anthropic-version'), '2023-06-01');
      const reqBody = JSON.parse(String(calls[0].init?.body));
      assert.equal(reqBody.system, 'Rule A\n\nRule B');
      assert.equal(reqBody.max_tokens, 2048);
      assert.equal(reqBody.messages.length, 1);
      assert.equal(reqBody.messages[0].role, 'user');

      const events = await collectEvents(adapter.streamText({
        provider: { ...provider, baseUrl: 'https://api.anthropic.com/v1' },
        messages: [{ role: 'user', content: '写一段' }],
      }));
      assert.equal(calls[1].url, 'https://api.anthropic.com/v1/messages');
      assert.deepEqual(events.map((e) => e.type), ['start', 'delta', 'delta', 'usage', 'done']);
      assert.deepEqual((events[3] as Extract<LlmStreamEvent, { type: 'usage' }>).tokenUsage, {
        promptTokens: 12,
        completionTokens: 8,
        totalTokens: 20,
      });
      assert.equal((events[4] as Extract<LlmStreamEvent, { type: 'done' }>).finishReason, 'end_turn');

      const models = await adapter.listModels('https://api.anthropic.com/v1', secret);
      assert.equal(calls[2].url, 'https://api.anthropic.com/v1/models');
      assert.deepEqual(models, [{ id: 'claude-sonnet-4-6', object: 'model', ownedBy: 'anthropic' }]);

      const conn = await adapter.testConnection({ provider });
      assert.equal(conn.ok, true);
    },
  );
});

test('AnthropicAdapter handles SSE error events and incomplete streams', async () => {
  const adapter = new AnthropicAdapter();
  const provider = {
    id: 'anth-err',
    name: 'Anthropic',
    type: LLMProviderType.anthropic,
    model: 'claude-sonnet-4-6',
    gatewayKey: 'sk-ant-key',
  };

  await withStubbedFetch(
    () => sseResponse([
      'event: error\n',
      `data: ${JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'too many requests' } })}\n\n`,
    ]),
    async () => {
      const events = await collectEvents(adapter.streamText({ provider, messages: [{ role: 'user', content: 'hi' }] }));
      assert.equal(events.at(-1)?.type, 'error');
      const err = (events.at(-1) as Extract<LlmStreamEvent, { type: 'error' }>).error;
      assert.equal(err.code, 'RATE_LIMITED');
      assert.equal(err.retryable, true);
    },
  );

  await withStubbedFetch(
    () => sseResponse([
      'event: content_block_delta\n',
      `data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: '半截' } })}\n\n`,
    ]),
    async () => {
      const events = await collectEvents(adapter.streamText({ provider, messages: [{ role: 'user', content: 'hi' }] }));
      assert.equal(events.at(-1)?.type, 'error');
      assert.equal(events.some((e) => e.type === 'done'), false);
    },
  );
});

test('GeminiAdapter passes API key strictly in x-goog-api-key header, normalizes paths, and streams SSE', async () => {
  const adapter = new GeminiAdapter();
  const secret = 'AIzaSySecretKeyNeverInQuery';

  await assert.rejects(
    () => adapter.generateText({
      provider: { id: 'g0', name: 'Gemini', type: LLMProviderType.gemini, model: 'gemini-2.5-flash' },
      messages: [{ role: 'user', content: 'hi' }],
    }),
    (error: any) => error.code === 'MISSING_GATEWAY_KEY',
  );

  await withStubbedFetch(
    (url) => {
      if (url.endsWith('/models')) {
        return jsonResponse({
          models: [
            { name: 'models/gemini-2.5-flash' },
            { name: 'models/gemini-2.5-pro' },
          ],
        });
      }
      if (url.includes(':streamGenerateContent')) {
        return sseResponse([
          `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: '星光' }] } }] })}\n\n`,
          `data: ${JSON.stringify({
            candidates: [{ content: { parts: [{ text: '微明。' }] }, finishReason: 'STOP' }],
            usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 5, totalTokenCount: 14 },
          })}\n\n`,
        ]);
      }
      return jsonResponse({
        candidates: [{ content: { parts: [{ text: 'OK' }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3, totalTokenCount: 10 },
      });
    },
    async (calls) => {
      const provider = {
        id: 'gem-1',
        name: 'Gemini',
        type: LLMProviderType.gemini,
        baseUrl: 'https://generativelanguage.googleapis.com',
        model: 'models/gemini-2.5-flash',
        gatewayKey: secret,
      };

      const gen = await adapter.generateText({
        provider,
        messages: [
          { role: 'system', content: 'World rules' },
          { role: 'user', content: 'Start' },
          { role: 'assistant', content: 'Middle' },
        ],
        temperature: 0.4,
        maxTokens: 256,
      });
      assert.equal(gen.text, 'OK');
      assert.equal(gen.finishReason, 'STOP');
      assert.deepEqual(gen.tokenUsage, { promptTokens: 7, completionTokens: 3, totalTokens: 10 });
      assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
      assert.equal(calls[0].url.includes(secret), false);
      assert.equal(new URL(calls[0].url).search, '');
      assert.equal(calls[0].init?.redirect, 'error');
      assert.equal(new Headers(calls[0].init?.headers).get('x-goog-api-key'), secret);

      const reqBody = JSON.parse(String(calls[0].init?.body));
      assert.deepEqual(reqBody.systemInstruction, { parts: [{ text: 'World rules' }] });
      assert.deepEqual(reqBody.contents, [
        { role: 'user', parts: [{ text: 'Start' }] },
        { role: 'model', parts: [{ text: 'Middle' }] },
      ]);
      assert.deepEqual(reqBody.generationConfig, { temperature: 0.4, maxOutputTokens: 256 });

      const events = await collectEvents(adapter.streamText({
        provider: { ...provider, baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash' },
        messages: [{ role: 'user', content: '写一段' }],
      }));
      assert.equal(calls[1].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse');
      assert.equal(calls[1].url.includes(secret), false);
      assert.equal(new URL(calls[1].url).searchParams.get('key'), null);
      assert.equal(new Headers(calls[1].init?.headers).get('x-goog-api-key'), secret);
      assert.deepEqual(events.map((e) => e.type), ['start', 'delta', 'delta', 'usage', 'done']);
      assert.deepEqual((events[3] as Extract<LlmStreamEvent, { type: 'usage' }>).tokenUsage, {
        promptTokens: 9,
        completionTokens: 5,
        totalTokens: 14,
      });

      const models = await adapter.listModels('https://generativelanguage.googleapis.com/v1', secret);
      assert.equal(calls[2].url, 'https://generativelanguage.googleapis.com/v1/models');
      assert.equal(calls[2].url.includes(secret), false);
      assert.deepEqual(models, [
        { id: 'gemini-2.5-flash', object: 'model', ownedBy: 'google' },
        { id: 'gemini-2.5-pro', object: 'model', ownedBy: 'google' },
      ]);

      const conn = await adapter.testConnection({ provider });
      assert.equal(conn.ok, true);
    },
  );
});

test('Direct adapters map HTTP 401, 404, 429, 500, timeout, and abort errors consistently without leaking keys', async () => {
  const secret = 'sk-ultra-secret-token-value';
  const adapters = [
    {
      name: 'openai_compatible',
      adapter: new OpenAiCompatibleAdapter(),
      provider: { id: 'o', name: 'O', type: LLMProviderType.openai_compatible, model: 'gpt-4o', gatewayKey: secret },
    },
    {
      name: 'anthropic',
      adapter: new AnthropicAdapter(),
      provider: { id: 'a', name: 'A', type: LLMProviderType.anthropic, model: 'claude-sonnet-4-6', gatewayKey: secret },
    },
    {
      name: 'gemini',
      adapter: new GeminiAdapter(),
      provider: { id: 'g', name: 'G', type: LLMProviderType.gemini, model: 'gemini-2.5-flash', gatewayKey: secret },
    },
  ];

  for (const { name, adapter, provider } of adapters) {
    await withStubbedFetch(
      () => jsonResponse({ error: { message: 'invalid credentials' } }, 401),
      async () => {
        await assert.rejects(
          () => adapter.generateText({ provider, messages: [{ role: 'user', content: 'hi' }] }),
          (err: any) => err.code === 'AUTH_FAILED' && err.retryable === false && !String(err.message).includes(secret),
          `${name}: 401 should map to AUTH_FAILED`,
        );
      },
    );

    await withStubbedFetch(
      () => jsonResponse({ error: { message: 'model not found' } }, 404),
      async () => {
        await assert.rejects(
          () => adapter.generateText({ provider, messages: [{ role: 'user', content: 'hi' }] }),
          (err: any) => err.code === 'MODEL_NOT_FOUND' && err.retryable === false,
          `${name}: 404 should map to MODEL_NOT_FOUND`,
        );
      },
    );

    await withStubbedFetch(
      () => jsonResponse({ error: { message: 'slow down' } }, 429),
      async () => {
        await assert.rejects(
          () => adapter.generateText({ provider, messages: [{ role: 'user', content: 'hi' }] }),
          (err: any) => err.code === 'RATE_LIMITED' && err.retryable === true,
          `${name}: 429 should map to RATE_LIMITED`,
        );
      },
    );

    await withStubbedFetch(
      () => jsonResponse({ error: { message: 'upstream crash' } }, 502),
      async () => {
        await assert.rejects(
          () => adapter.generateText({ provider, messages: [{ role: 'user', content: 'hi' }] }),
          (err: any) => err.code === 'PROVIDER_ERROR' && err.retryable === true,
          `${name}: 502 should map to retryable PROVIDER_ERROR`,
        );
      },
    );

    await withStubbedFetch(
      () => {
        const timeoutErr = new Error('The operation timed out');
        timeoutErr.name = 'TimeoutError';
        throw timeoutErr;
      },
      async () => {
        await assert.rejects(
          () => adapter.generateText({ provider, messages: [{ role: 'user', content: 'hi' }] }),
          (err: any) => err.code === 'TIMEOUT' && err.retryable === true && !String(err.message).includes(secret),
          `${name}: TimeoutError should map to TIMEOUT`,
        );
      },
    );

    const ac = new AbortController();
    ac.abort();
    await withStubbedFetch(
      () => {
        const abortErr = new Error('The operation was aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      },
      async () => {
        await assert.rejects(
          () => adapter.generateText({ provider, messages: [{ role: 'user', content: 'hi' }], abortSignal: ac.signal }),
          (err: any) => err.code === 'ABORTED' && err.retryable === false,
          `${name}: AbortError should map to non-retryable ABORTED`,
        );
      },
    );
  }
});
