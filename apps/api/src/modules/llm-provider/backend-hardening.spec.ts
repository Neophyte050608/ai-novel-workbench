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
