import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { LLMProviderType } from '@prisma/client';
import { MockAdapter } from './adapters/mock.adapter';
import { LlmProviderService } from './llm-provider.service';

function createHarness() {
  const rows: any[] = [];
  const secrets = new Map<string, string>();
  let seq = 1;

  const prisma: any = {
    $queryRaw: async () => [],
    $transaction: async (fn: any) => fn(prisma),
    lLMProvider: {
      findMany: async () => rows.filter((row) => !row.deletedAt),
      findFirst: async ({ where }: any) => rows.find((row) => {
        if (where.id && row.id !== where.id) return false;
        if (where.deletedAt === null && row.deletedAt !== null) return false;
        if (where.isEnabled !== undefined && row.isEnabled !== where.isEnabled) return false;
        if (where.projectId === null && row.projectId !== null) return false;
        return true;
      }) ?? null,
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const row of rows) {
          if (where.deletedAt === null && row.deletedAt !== null) continue;
          if (where.projectId !== undefined && row.projectId !== where.projectId) continue;
          if (where.isDefault !== undefined && row.isDefault !== where.isDefault) continue;
          if (where.id?.not && row.id === where.id.not) continue;
          Object.assign(row, data);
          count++;
        }
        return { count };
      },
      create: async ({ data }: any) => {
        const now = new Date();
        const row = {
          id: `prov-${seq++}`,
          projectId: null,
          baseUrl: null,
          secretRef: null,
          config: null,
          isDefault: false,
          isEnabled: true,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          ...data,
        };
        rows.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = rows.find((item) => item.id === where.id && (!where.deletedAt || item.deletedAt === null));
        if (!row) throw new Error(`missing row ${where.id}`);
        Object.assign(row, data, { updatedAt: new Date() });
        return row;
      },
    },
  };

  const secretStore: any = {
    setSecretWithClient: async (_tx: unknown, ref: string, value: string) => { secrets.set(ref, value); },
    deleteSecretWithClient: async (_tx: unknown, ref: string) => { secrets.delete(ref); },
    hasSecret: async (ref: string) => secrets.has(ref),
    getSecret: async (ref: string) => secrets.get(ref) ?? null,
  };

  const calls: Array<{ adapter: string; op: string; args: any }> = [];
  const makeStubAdapter = (name: string) => ({
    listModels: async (baseUrl: string, apiKey?: string | null) => {
      calls.push({ adapter: name, op: 'listModels', args: { baseUrl, apiKey } });
      return [{ id: `${name}-model-1` }];
    },
    testConnection: async ({ provider }: any) => {
      calls.push({ adapter: name, op: 'testConnection', args: provider });
      return { ok: true, providerId: provider.id, model: provider.model, latencyMs: 5, message: `${name} ok` };
    },
    generateText: async ({ provider }: any) => {
      calls.push({ adapter: name, op: 'generateText', args: provider });
      return { text: `${name}-text`, finishReason: 'stop' };
    },
    streamText: async function* () {
      yield { type: 'done' as const, finishReason: 'stop' };
    },
  });

  const magpieAdapter = makeStubAdapter('magpie');
  const openAiAdapter = makeStubAdapter('openai_compatible');
  const anthropicAdapter = makeStubAdapter('anthropic');
  const geminiAdapter = makeStubAdapter('gemini');

  const service = new LlmProviderService(
    prisma,
    magpieAdapter as any,
    secretStore,
    new MockAdapter(),
    openAiAdapter as any,
    anthropicAdapter as any,
    geminiAdapter as any,
  );

  return { service, rows, secrets, calls };
}

test('LlmProviderService supports creating, updating, and testing openai_compatible, anthropic, gemini, and magpie providers', async () => {
  const { service, secrets, calls } = createHarness();

  const openAi = await service.create({
    type: LLMProviderType.openai_compatible,
    model: 'deepseek-chat',
    baseUrl: 'https://api.deepseek.com/v1/',
    apiKey: 'sk-deepseek-1',
  });
  assert.equal(openAi.name, 'OpenAI Compatible');
  assert.equal(openAi.baseUrl, 'https://api.deepseek.com/v1');
  assert.equal(openAi.hasApiKey, true);
  assert.equal(openAi.hasGatewayKey, true);
  assert.equal('secretRef' in openAi, false);

  const ollama = await service.create({
    type: LLMProviderType.openai_compatible,
    name: 'Local Ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:14b',
  });
  assert.equal(ollama.hasApiKey, false);
  assert.equal(ollama.hasGatewayKey, false);

  const claude = await service.create({
    type: LLMProviderType.anthropic,
    model: 'claude-sonnet-4-6',
    apiKey: 'sk-ant-1',
  });
  assert.equal(claude.baseUrl, 'https://api.anthropic.com');
  assert.equal(claude.name, 'Anthropic');
  assert.equal(claude.hasApiKey, true);

  const gemini = await service.create({
    type: LLMProviderType.gemini,
    model: 'gemini-2.5-flash',
    gatewayKey: 'AIza-gem-1',
  });
  assert.equal(gemini.baseUrl, 'https://generativelanguage.googleapis.com/v1beta');
  assert.equal(gemini.name, 'Gemini');
  assert.equal(gemini.hasApiKey, true);
  assert.equal(gemini.hasGatewayKey, true);

  const magpie = await service.create({
    type: LLMProviderType.magpie,
    model: 'local/story',
  });
  assert.equal(magpie.baseUrl, 'http://127.0.0.1:3425/v1');
  assert.equal(magpie.hasApiKey, false);

  await service.testProvider(openAi.id);
  await service.testProvider(claude.id);
  await service.testProvider(gemini.id);
  await service.testProvider(magpie.id);
  await service.testProvider(ollama.id);

  assert.deepEqual(
    calls.filter((c) => c.op === 'testConnection').map((c) => ({ adapter: c.adapter, key: c.args.gatewayKey })),
    [
      { adapter: 'openai_compatible', key: 'sk-deepseek-1' },
      { adapter: 'anthropic', key: 'sk-ant-1' },
      { adapter: 'gemini', key: 'AIza-gem-1' },
      { adapter: 'magpie', key: 'magpie-ai-novel-workbench' },
      { adapter: 'openai_compatible', key: undefined },
    ],
  );

  // Update key via apiKey alias and verify SecretStore updates
  const updatedClaude = await service.update(claude.id, { apiKey: 'sk-ant-2', model: 'claude-opus-4-8' });
  assert.equal(updatedClaude.model, 'claude-opus-4-8');
  assert.equal(secrets.get(`llm-provider:${claude.id}:gateway-key`), 'sk-ant-2');

  // Clear key allowed on magpie and local openai_compatible
  await service.update(ollama.id, { apiKey: 'temp-local-key' });
  const clearedOllama = await service.update(ollama.id, { clearApiKey: true });
  assert.equal(clearedOllama.hasApiKey, false);
  assert.equal(clearedOllama.hasGatewayKey, false);
});

test('LlmProviderService enforces key requirements, alias conflicts, URL rules, and sensitive config checks', async () => {
  const { service, rows } = createHarness();

  // Remote openai_compatible requires apiKey
  await assert.rejects(
    () => service.create({ type: LLMProviderType.openai_compatible, model: 'gpt-4o' }),
    /apiKey is required/i,
  );

  // Anthropic & Gemini require apiKey even on localhost
  await assert.rejects(
    () => service.create({ type: LLMProviderType.anthropic, baseUrl: 'http://127.0.0.1:8080', model: 'claude-sonnet-4-6' }),
    /apiKey is required/i,
  );
  await assert.rejects(
    () => service.create({ type: LLMProviderType.gemini, baseUrl: 'http://127.0.0.1:8080', model: 'gemini-2.5-flash' }),
    /apiKey is required/i,
  );

  // Magpie still rejects remote host
  await assert.rejects(
    () => service.create({ type: LLMProviderType.magpie, baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' }),
    /local Magpie/i,
  );

  // URL with query or credentials rejected for direct providers
  await assert.rejects(
    () => service.create({
      type: LLMProviderType.gemini,
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta?key=leak',
      model: 'gemini-2.5-flash',
      apiKey: 'AIza-1',
    }),
    /valid http\(s\) URL/i,
  );

  // Conflicting apiKey and gatewayKey rejected
  await assert.rejects(
    () => service.create({
      type: LLMProviderType.openai_compatible,
      model: 'gpt-4o',
      apiKey: 'key-a',
      gatewayKey: 'key-b',
    }),
    /different values/i,
  );

  // Mock type rejected on user create
  await assert.rejects(
    () => service.create({ type: LLMProviderType.mock, model: 'mock-1' }),
    /Unsupported LLM provider type/i,
  );

  // Sensitive config key rejected for direct provider
  await assert.rejects(
    () => service.create({
      type: LLMProviderType.anthropic,
      model: 'claude-sonnet-4-6',
      apiKey: 'sk-ant-1',
      config: { apiKey: 'leak' },
    }),
    /SecretStore/,
  );

  // Cannot clear key on anthropic or switch local openai_compatible to remote without supplying a key
  const claude = await service.create({
    type: LLMProviderType.anthropic,
    model: 'claude-sonnet-4-6',
    apiKey: 'sk-ant-1',
  });
  await assert.rejects(
    () => service.update(claude.id, { clearApiKey: true }),
    /cannot be cleared/i,
  );
  await assert.rejects(
    () => service.update(claude.id, { clearApiKey: true, clearGatewayKey: false }),
    /conflicting values/i,
  );

  const localCompat = await service.create({
    type: LLMProviderType.openai_compatible,
    baseUrl: 'http://localhost:11434/v1',
    model: 'llama3',
  });
  await assert.rejects(
    () => service.update(localCompat.id, { baseUrl: 'https://api.openai.com/v1' }),
    /apiKey is required/i,
  );

  // Mock provider created directly in DB still works through adapterFor(mock) in backend tests
  rows.push({
    id: 'mock-db-1',
    projectId: null,
    name: 'Mock',
    type: LLMProviderType.mock,
    baseUrl: null,
    model: 'mock-v1',
    secretRef: null,
    config: { text: 'mocked output' },
    isDefault: false,
    isEnabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  });
  const generated = await service.generateGlobalText({ providerId: 'mock-db-1', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(generated.result.text, 'mocked output');
});

test('LlmProviderService supports generic /models, /test, /:id/models and prevents cross-endpoint secret leakage', async () => {
  const { service, calls } = createHarness();

  const claude = await service.create({
    type: LLMProviderType.anthropic,
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-sonnet-4-6',
    apiKey: 'sk-ant-saved',
  });

  const savedModels = await service.listSavedProviderModels(claude.id);
  assert.equal(savedModels.providerId, claude.id);
  assert.equal(savedModels.type, LLMProviderType.anthropic);
  assert.equal(savedModels.count, 1);
  assert.equal('apiKey' in savedModels, false);
  assert.equal('gatewayKey' in savedModels, false);

  const previewModels = await service.listProviderModels({
    type: LLMProviderType.gemini,
    apiKey: 'AIza-preview',
  });
  assert.equal(previewModels.type, LLMProviderType.gemini);
  assert.equal(previewModels.baseUrl, 'https://generativelanguage.googleapis.com/v1beta');
  assert.equal(previewModels.count, 1);

  const previewTest = await service.testProviderConnection({
    providerId: claude.id,
    model: 'claude-opus-4-8',
  });
  assert.equal(previewTest.ok, true);
  assert.equal(calls.at(-1)?.adapter, 'anthropic');
  assert.equal(calls.at(-1)?.args.gatewayKey, 'sk-ant-saved');

  // Changing baseUrl must NOT forward saved secret -> remote anthropic rejects missing key
  await assert.rejects(
    () => service.listProviderModels({
      providerId: claude.id,
      baseUrl: 'https://other-proxy.example.com',
    }),
    /apiKey is required/i,
  );

  // Changing type with providerId must NOT forward saved secret
  await assert.rejects(
    () => service.testProviderConnection({
      providerId: claude.id,
      type: LLMProviderType.gemini,
      model: 'gemini-2.5-flash',
    }),
    /apiKey is required/i,
  );

  // Magpie endpoints reject non-magpie type
  await assert.rejects(
    () => service.listMagpieModels({ type: LLMProviderType.anthropic }),
    /must be magpie/i,
  );
  await assert.rejects(
    () => service.testMagpieConnection({ providerId: claude.id }),
    /not of type magpie/i,
  );
});
