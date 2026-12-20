import test from 'node:test';
import assert from 'node:assert/strict';
import { LLMProviderType } from '@prisma/client';
import { AnthropicAdapter } from './anthropic.adapter';
import { GeminiAdapter } from './gemini.adapter';
import { MagpieAdapter } from './magpie.adapter';
import { MockAdapter } from './mock.adapter';
import { OpenAiCompatibleAdapter } from './openai-compatible.adapter';
import { LlmProviderService } from '../llm-provider.service';
import { LlmMessage, LlmStreamEvent, LlmToolDefinition, ResolvedLlmProvider } from '../types/llm-provider.types';

const SAMPLE_TOOLS: LlmToolDefinition[] = [
  {
    name: 'get_asset_profile',
    description: '读取设定卡详情',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['character', 'location'] },
        name: { type: 'string' },
      },
      required: ['kind', 'name'],
    },
  },
];

const FOLLOWUP_MESSAGES: LlmMessage[] = [
  { role: 'system', content: '你是小说编辑。' },
  { role: 'user', content: '查一下林烬和顾沉。' },
  {
    role: 'assistant',
    content: '',
    toolCalls: [
      { id: 'call_1', name: 'get_asset_profile', argumentsJson: '{"kind":"character","name":"林烬"}' },
      { id: 'call_2', name: 'get_asset_profile', argumentsJson: '{"kind":"character","name":"顾沉"}' },
    ],
  },
  { role: 'tool', toolCallId: 'call_1', toolName: 'get_asset_profile', content: '【角色】林烬：旧城守门人。' },
  { role: 'tool', toolCallId: 'call_2', toolName: 'get_asset_profile', content: '【角色】顾沉：钦天监书吏。' },
];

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

async function collectEvents(iterable: AsyncIterable<LlmStreamEvent>): Promise<LlmStreamEvent[]> {
  const events: LlmStreamEvent[] = [];
  for await (const event of iterable) {
    events.push(event);
  }
  return events;
}

test('OpenAiCompatibleAdapter and MagpieAdapter serialize tools, assemble streamed tool_calls, and detect TOOLS_NOT_SUPPORTED', async () => {
  const originalFetch = globalThis.fetch;
  const capturedBodies: Record<string, unknown>[] = [];
  try {
    let callCount = 0;
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      callCount += 1;
      capturedBodies.push(JSON.parse(String(init?.body ?? '{}')));

      if (callCount === 1) {
        return new Response(JSON.stringify({
          choices: [{
            message: {
              content: null,
              tool_calls: [{
                id: 'call_abc',
                type: 'function',
                function: { name: 'get_asset_profile', arguments: '{"kind":"character","name":"林烬"}' },
              }],
            },
            finish_reason: 'tool_calls',
          }],
          usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      if (callCount === 2) {
        return sseResponse([
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_stream_1","function":{"name":"get_asset","arguments":"{\\"kind\\":\\"char"}}]}}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"_profile","arguments":"acter\\",\\"name\\":\\"林烬\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
          'data: [DONE]\n\n',
        ]);
      }

      return new Response(JSON.stringify({
        error: { message: 'This model does not support tool calling' },
      }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    const openAiAdapter = new OpenAiCompatibleAdapter();
    const openAiProvider: ResolvedLlmProvider = {
      id: 'p-openai',
      name: 'OpenAI',
      type: LLMProviderType.openai_compatible,
      baseUrl: 'https://api.example.com/v1',
      model: 'gpt-4o-mini',
      gatewayKey: 'sk-test',
    };

    const syncResult = await openAiAdapter.generateText({
      provider: openAiProvider,
      messages: FOLLOWUP_MESSAGES,
      tools: SAMPLE_TOOLS,
      toolChoice: { type: 'tool', name: 'get_asset_profile' },
    });
    assert.equal(syncResult.finishReason, 'tool_calls');
    assert.deepEqual(syncResult.toolCalls, [{
      id: 'call_abc',
      name: 'get_asset_profile',
      argumentsJson: '{"kind":"character","name":"林烬"}',
    }]);
    assert.deepEqual(capturedBodies[0].tool_choice, { type: 'function', function: { name: 'get_asset_profile' } });
    const sentMessages = capturedBodies[0].messages as Array<Record<string, unknown>>;
    assert.equal(sentMessages[2].role, 'assistant');
    assert.equal(Array.isArray(sentMessages[2].tool_calls), true);
    assert.equal(sentMessages[3].role, 'tool');
    assert.equal(sentMessages[3].tool_call_id, 'call_1');

    const magpieAdapter = new MagpieAdapter();
    const magpieProvider: ResolvedLlmProvider = {
      id: 'p-magpie',
      name: 'Magpie',
      type: LLMProviderType.magpie,
      baseUrl: 'http://127.0.0.1:3425/v1',
      model: 'local-model',
      gatewayKey: 'key',
    };
    const streamEvents = await collectEvents(magpieAdapter.streamText({
      provider: magpieProvider,
      messages: [{ role: 'user', content: '查林烬' }],
      tools: SAMPLE_TOOLS,
      toolChoice: 'auto',
    }));
    const toolCallEvent = streamEvents.find((event) => event.type === 'tool_call');
    assert.deepEqual(toolCallEvent, {
      type: 'tool_call',
      call: {
        id: 'call_stream_1',
        name: 'get_asset_profile',
        argumentsJson: '{"kind":"character","name":"林烬"}',
      },
    });

    await assert.rejects(
      () => openAiAdapter.generateText({
        provider: openAiProvider,
        messages: [{ role: 'user', content: 'hi' }],
        tools: SAMPLE_TOOLS,
      }),
      (error: { code?: string; retryable?: boolean }) => error.code === 'TOOLS_NOT_SUPPORTED' && error.retryable === false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AnthropicAdapter serializes input_schema, merges consecutive tool results, streams input_json_delta, and maps TOOLS_NOT_SUPPORTED', async () => {
  const originalFetch = globalThis.fetch;
  const capturedBodies: Record<string, unknown>[] = [];
  try {
    let callCount = 0;
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      callCount += 1;
      capturedBodies.push(JSON.parse(String(init?.body ?? '{}')));

      if (callCount === 1) {
        return new Response(JSON.stringify({
          content: [
            { type: 'text', text: '我先核对角色卡。' },
            { type: 'tool_use', id: 'toolu_1', name: 'get_asset_profile', input: { kind: 'character', name: '林烬' } },
          ],
          stop_reason: 'tool_use',
          usage: { input_tokens: 15, output_tokens: 12 },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      if (callCount === 2) {
        return sseResponse([
          'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":10,"output_tokens":0}}}\n\n',
          'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_stream","name":"get_asset_profile","input":{}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"kind\\":\\"character\\","}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"\\"name\\":\\"顾沉\\"}"}}\n\n',
          'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":9}}\n\n',
          'event: message_stop\ndata: {"type":"message_stop"}\n\n',
        ]);
      }

      return new Response(JSON.stringify({
        error: { message: 'Tools are not supported for this model' },
      }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    const adapter = new AnthropicAdapter();
    const provider: ResolvedLlmProvider = {
      id: 'p-claude',
      name: 'Anthropic',
      type: LLMProviderType.anthropic,
      baseUrl: 'https://api.anthropic.com',
      model: 'claude-3-5-sonnet-latest',
      gatewayKey: 'sk-ant-test',
    };

    const syncResult = await adapter.generateText({
      provider,
      messages: FOLLOWUP_MESSAGES,
      tools: SAMPLE_TOOLS,
      toolChoice: 'auto',
    });
    assert.equal(syncResult.text, '我先核对角色卡。');
    assert.deepEqual(syncResult.toolCalls, [{
      id: 'toolu_1',
      name: 'get_asset_profile',
      argumentsJson: '{"kind":"character","name":"林烬"}',
    }]);
    const sentMessages = capturedBodies[0].messages as Array<{ role: string; content: unknown }>;
    assert.equal(sentMessages.length, 3);
    assert.equal(sentMessages[2].role, 'user');
    assert.equal(Array.isArray(sentMessages[2].content), true);
    assert.equal((sentMessages[2].content as unknown[]).length, 2);
    assert.deepEqual(capturedBodies[0].tool_choice, { type: 'auto' });

    const streamEvents = await collectEvents(adapter.streamText({
      provider,
      messages: [{ role: 'user', content: '查顾沉' }],
      tools: SAMPLE_TOOLS,
    }));
    const toolCallEvent = streamEvents.find((event) => event.type === 'tool_call');
    assert.deepEqual(toolCallEvent, {
      type: 'tool_call',
      call: {
        id: 'toolu_stream',
        name: 'get_asset_profile',
        argumentsJson: '{"kind":"character","name":"顾沉"}',
      },
    });

    await assert.rejects(
      () => adapter.generateText({
        provider,
        messages: [{ role: 'user', content: 'hi' }],
        tools: SAMPLE_TOOLS,
      }),
      (error: { code?: string }) => error.code === 'TOOLS_NOT_SUPPORTED',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('GeminiAdapter strips additionalProperties, serializes functionCall/functionResponse, streams calls, and maps TOOLS_NOT_SUPPORTED', async () => {
  const originalFetch = globalThis.fetch;
  const capturedBodies: Record<string, unknown>[] = [];
  try {
    let callCount = 0;
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      callCount += 1;
      capturedBodies.push(JSON.parse(String(init?.body ?? '{}')));

      if (callCount === 1) {
        return new Response(JSON.stringify({
          candidates: [{
            content: {
              parts: [{ functionCall: { name: 'get_asset_profile', args: { kind: 'character', name: '林烬' } } }],
            },
            finishReason: 'STOP',
          }],
          usageMetadata: { promptTokenCount: 18, candidatesTokenCount: 8, totalTokenCount: 26 },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      if (callCount === 2) {
        return sseResponse([
          'data: {"candidates":[{"content":{"parts":[{"functionCall":{"name":"get_asset_profile","args":{"kind":"location","name":"旧城"}}}]},"finishReason":"STOP"}]}\n\n',
        ]);
      }

      return new Response(JSON.stringify({
        error: { message: 'Function calling is not enabled for this model' },
      }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    const adapter = new GeminiAdapter();
    const provider: ResolvedLlmProvider = {
      id: 'p-gemini',
      name: 'Gemini',
      type: LLMProviderType.gemini,
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-2.5-flash',
      gatewayKey: 'AIza-test',
    };

    const syncResult = await adapter.generateText({
      provider,
      messages: FOLLOWUP_MESSAGES,
      tools: SAMPLE_TOOLS,
      toolChoice: 'none',
    });
    assert.deepEqual(syncResult.toolCalls, [{
      id: 'gemini_call_0',
      name: 'get_asset_profile',
      argumentsJson: '{"kind":"character","name":"林烬"}',
    }]);

    const decls = (capturedBodies[0].tools as Array<{ functionDeclarations: Array<{ parameters: Record<string, unknown> }> }>)[0].functionDeclarations;
    assert.equal('additionalProperties' in decls[0].parameters, false);
    assert.deepEqual(capturedBodies[0].toolConfig, { functionCallingConfig: { mode: 'NONE' } });

    const streamEvents = await collectEvents(adapter.streamText({
      provider,
      messages: [{ role: 'user', content: '查旧城' }],
      tools: SAMPLE_TOOLS,
    }));
    const toolCallEvent = streamEvents.find((event) => event.type === 'tool_call');
    assert.deepEqual(toolCallEvent, {
      type: 'tool_call',
      call: {
        id: 'gemini_call_0',
        name: 'get_asset_profile',
        argumentsJson: '{"kind":"location","name":"旧城"}',
      },
    });

    await assert.rejects(
      () => adapter.generateText({
        provider,
        messages: [{ role: 'user', content: 'hi' }],
        tools: SAMPLE_TOOLS,
      }),
      (error: { code?: string }) => error.code === 'TOOLS_NOT_SUPPORTED',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('MockAdapter supports scripted toolCallRounds, toolChoice=none convergence, and unsupportedTools', async () => {
  const adapter = new MockAdapter();
  const provider: ResolvedLlmProvider = {
    id: 'p-mock',
    name: 'Mock',
    type: LLMProviderType.mock,
    model: 'mock-tool',
    config: {
      text: '最终正文结果',
      toolCallRounds: [
        [{ id: 'm1', name: 'get_asset_profile', arguments: { kind: 'character', name: '林烬' } }],
      ],
    },
  };

  const first = await adapter.generateText({
    provider,
    messages: [{ role: 'user', content: '写一段' }],
    tools: SAMPLE_TOOLS,
    toolChoice: 'auto',
  });
  assert.equal(first.finishReason, 'tool_calls');
  assert.deepEqual(first.toolCalls, [{
    id: 'm1',
    name: 'get_asset_profile',
    argumentsJson: '{"kind":"character","name":"林烬"}',
  }]);

  const forcedFinal = await adapter.generateText({
    provider,
    messages: [{ role: 'user', content: '写一段' }],
    tools: SAMPLE_TOOLS,
    toolChoice: 'none',
  });
  assert.equal(forcedFinal.text, '最终正文结果');
  assert.equal(forcedFinal.toolCalls, undefined);

  const unsupportedProvider: ResolvedLlmProvider = {
    ...provider,
    config: { unsupportedTools: true, text: 'fallback' },
  };
  await assert.rejects(
    () => adapter.generateText({
      provider: unsupportedProvider,
      messages: [{ role: 'user', content: 'hi' }],
      tools: SAMPLE_TOOLS,
    }),
    (error: { code?: string }) => error.code === 'TOOLS_NOT_SUPPORTED',
  );
});

test('LlmProviderService clamps maxTokens by provider defaultMaxTokens and exposes executeTurn/streamTurn', async () => {
  let receivedMaxTokens: number | undefined;
  const mockAdapter = {
    type: LLMProviderType.mock,
    generateText: async (input: { maxTokens?: number; tools?: LlmToolDefinition[] }) => {
      receivedMaxTokens = input.maxTokens;
      if (input.tools?.length) {
        throw { code: 'TOOLS_NOT_SUPPORTED', message: 'no tools', retryable: false };
      }
      return { text: 'ok', finishReason: 'stop' };
    },
    streamText: async function* (input: { maxTokens?: number }) {
      receivedMaxTokens = input.maxTokens;
      yield { type: 'start' as const, providerId: 'p1', model: 'm1' };
      yield { type: 'delta' as const, text: 'ok' };
      yield { type: 'done' as const, finishReason: 'stop' };
    },
    testConnection: async () => ({ ok: true, providerId: 'p1', model: 'm1', latencyMs: 1, message: 'ok' }),
  };

  const prisma = {
    lLMProvider: {
      findFirst: async () => ({
        id: 'p1',
        projectId: null,
        name: 'Small Window Mock',
        type: LLMProviderType.mock,
        baseUrl: null,
        model: 'm1',
        secretRef: null,
        config: { defaultMaxTokens: 4096 },
        isEnabled: true,
        isDefault: true,
        deletedAt: null,
      }),
    },
  };

  const service = new LlmProviderService(
    prisma as never,
    new MagpieAdapter(),
    { getSecret: async () => null } as never,
    mockAdapter as never,
  );

  const prepared = await service.prepareTextGeneration('proj-1', {
    messages: [{ role: 'user', content: 'write long chapter' }],
    maxTokens: 32768,
  });
  assert.equal(prepared.config.maxTokens, 4096);

  await prepared.execute('task-1');
  assert.equal(receivedMaxTokens, 4096);

  await assert.rejects(
    () => prepared.executeTurn('task-1', {
      messages: [{ role: 'user', content: 'with tools' }],
      tools: SAMPLE_TOOLS,
      toolChoice: 'auto',
    }),
    (error: { code?: string }) => error.code === 'TOOLS_NOT_SUPPORTED',
  );

  const events = await collectEvents(prepared.streamTurn('task-1', {
    messages: [{ role: 'user', content: 'stream' }],
  }));
  assert.equal(events.some((e) => e.type === 'delta' && e.text === 'ok'), true);
});
