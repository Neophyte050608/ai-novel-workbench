import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { MagpieAdapter } from './adapters/magpie.adapter';
import { LlmProviderService } from './llm-provider.service';

test('provider body consumption times out after headers arrive', async () => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.flushHeaders();
    const timer = setTimeout(() => res.end(JSON.stringify({ choices: [{ message: { content: 'OK' } }] })), 1500);
    res.on('close', () => clearTimeout(timer));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as any).port;
  try {
    await assert.rejects(new MagpieAdapter().generateText({
      provider: { id: 'test', name: 'test', type: 'magpie', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'fake', config: { timeoutMs: 1000 } },
      messages: [{ role: 'user', content: 'test' }],
    }), (error: any) => error.code === 'TIMEOUT');
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('project provider selection explicitly puts global null scopes last', async () => {
  let captured: any;
  const prisma: any = {
    lLMProvider: {
      findFirst: async (args: any) => {
        if (args.orderBy) captured = args;
        return { id: 'local', projectId: 'p', isEnabled: true, type: 'magpie', name: 'local', model: 'fake', baseUrl: 'http://127.0.0.1:3425/v1' };
      },
    },
  };
  const service = new LlmProviderService(prisma, { generateText: async () => ({ text: 'ok' }) } as any, {} as any);
  await service.generateText('p', { messages: [] });
  assert.deepEqual(captured.orderBy[0], { projectId: { sort: 'desc', nulls: 'last' } });
});

test('external cancellation signal does not disable stream timeout or structured error', async () => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.flushHeaders();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const port = (server.address() as any).port;
    const events = [];
    for await (const event of new MagpieAdapter().streamText({
      provider: { id: 'test', name: 'test', type: 'magpie', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'fake', config: { timeoutMs: 1000 } },
      messages: [], abortSignal: new AbortController().signal,
    })) events.push(event);
    assert.equal(events.at(-1)?.type, 'error');
    assert.equal((events.at(-1) as any).error.code, 'TIMEOUT');
    assert.equal(events.some((event) => event.type === 'done'), false);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('model discovery uses saved credentials and respects connection overrides', async () => {
  const calls: any[] = [];
  const prisma: any = {
    lLMProvider: { findFirst: async () => ({
      id: 'saved', type: 'magpie', baseUrl: 'http://127.0.0.1:3425/v1', model: 'old',
      name: 'Magpie', secretRef: 'saved-key',
    }) },
  };
  const adapter: any = {
    listModels: async (baseUrl: string, key: string) => {
      calls.push({ baseUrl, key });
      return [{ id: 'model-a' }];
    },
    testConnection: async ({ provider }: any) => { calls.push(provider); return { ok: true }; },
  };
  const service = new LlmProviderService(prisma, adapter, { getSecret: async () => 'stored-key' } as any);
  const result = await service.listMagpieModels({ providerId: 'saved' });
  assert.equal(result.count, 1);
  assert.deepEqual(calls[0], { baseUrl: 'http://127.0.0.1:3425/v1', key: 'stored-key' });
  assert.equal('gatewayKey' in result, false);
  await service.listMagpieModels({ providerId: 'saved', baseUrl: 'http://127.0.0.1:3426/v1', gatewayKey: 'new-key' });
  assert.deepEqual(calls[1], { baseUrl: 'http://127.0.0.1:3426/v1', key: 'new-key' });
  await service.testMagpieConnection({ providerId: 'saved', model: 'new' });
  assert.equal(calls[2].model, 'new');
  assert.equal(calls[2].gatewayKey, 'stored-key');
});

test('generation timeout exposes a retryable error with actionable context', async () => {
  const prisma: any = {
    lLMProvider: { findFirst: async () => ({
      id: 'global', projectId: null, isEnabled: true, type: 'magpie',
      name: 'Magpie', model: 'test', baseUrl: 'http://127.0.0.1:3425/v1',
    }) },
  };
  const service = new LlmProviderService(prisma, {
    generateText: async () => { throw { code: 'TIMEOUT', message: 'Magpie request timed out', retryable: true }; },
  } as any, {} as any);
  await assert.rejects(() => service.generateGlobalText({ messages: [] }), (error: any) => {
    assert.equal(error.getStatus(), 408);
    assert.equal(error.getResponse().error, 'TIMEOUT');
    assert.match(error.getResponse().message, /请求超时时间/);
    assert.equal(error.getResponse().details.retryable, true);
    return true;
  });
});

test('stream retains usage after finish_reason and reads the final line without a newline', async () => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '{"title":"星海"}' }, finish_reason: 'stop' }] })}\n\n`);
    res.end(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 5, completion_tokens: 8, total_tokens: 13 } })}`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const port = (server.address() as any).port;
    const events = [];
    for await (const event of new MagpieAdapter().streamText({
      provider: { id: 'test', name: 'test', type: 'magpie', model: 'fixture', baseUrl: `http://127.0.0.1:${port}/v1` },
      messages: [],
    })) events.push(event);
    assert.deepEqual(events.map((event) => event.type), ['start', 'delta', 'usage', 'done']);
    assert.equal((events[2] as any).tokenUsage.totalTokens, 13);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('a stream closing without a completion signal reports failure', async () => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: '{"title":"半' } }] })}\n\n`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const port = (server.address() as any).port;
    const events = [];
    for await (const event of new MagpieAdapter().streamText({
      provider: { id: 'test', name: 'test', type: 'magpie', model: 'fixture', baseUrl: `http://127.0.0.1:${port}/v1` },
      messages: [],
    })) events.push(event);
    assert.equal(events.at(-1)?.type, 'error');
    assert.equal(events.some((event) => event.type === 'done'), false);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
