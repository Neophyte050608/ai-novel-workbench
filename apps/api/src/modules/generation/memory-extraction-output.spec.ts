import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { parseMemoryExtractionOutput } from './memory-extraction-output';
import { extractMemoryMessages, memoryPromptVersions, memoryUserTemplates } from '../prompts/memory.prompts';
import { PromptsService } from '../prompts/prompts.service';

const entityTypes = ['character', 'location', 'faction', 'species', 'world_rule', 'ability', 'story_item'];
const context = () => ({
  chapterId: 'chapter', chapterOrder: 0, sceneId: 'scene', sourceVersionId: 'version',
  existingMemories: [
    { id: 'fact', type: 'fact', title: '事实', content: '真实事实', trustState: 'auto', payoffHintChapterOrder: null },
    { id: 'thread', type: 'thread', title: '伏笔', content: '真实伏笔', trustState: 'confirmed', payoffHintChapterOrder: 0 },
    { id: 'secret', type: 'secret', title: '秘密', content: '真实秘密', trustState: 'pinned', payoffHintChapterOrder: null },
  ],
  entityDirectory: entityTypes.map(entityType => ({ entityType, id: 'same-id', name: entityType, aliases: [] })),
});
const operation = (patch: Record<string, unknown> = {}) => ({
  action: 'create', type: 'fact', title: '  已定事实  ', content: '  原文证据\n  ',
  entityLinks: [], ...patch,
});
const parse = (operations: unknown, input: unknown = context()) =>
  parseMemoryExtractionOutput(JSON.stringify({ operations }), input as any);
const payload = (operations: unknown, input = context()) => parse(operations, input).payload as any;

test('MEM-4.1 empty operations remain empty in standard draft output using only trusted scope without mutation', () => {
  const input = context();
  const before = structuredClone(input);
  const output = parseMemoryExtractionOutput(JSON.stringify({ chapterId: 'forged', chapterOrder: 2147483647,
    sceneId: 'foreign', sourceVersionId: 'forged', operations: [] }), input);
  assert.deepEqual(output.payload, { chapterId: 'chapter', chapterOrder: 0, sceneId: 'scene', sourceVersionId: 'version', operations: [] });
  assert.equal(typeof output.textPreview, 'string');
  assert.equal(output.metadata?.intent, 'extract_memory');
  assert.deepEqual(input, before);
  const fallback = { ...context(), sceneId: null, sourceVersionId: null };
  assert.equal((parse([], fallback).payload as any).sourceVersionId, null);
});

test('MEM-4.1 all five actions validate target types, derive pinned markers and never apply a mutation', () => {
  const input = context();
  const before = structuredClone(input);
  const operations = [
    operation({ touchesPinned: true }),
    operation({ action: 'update', type: 'secret', targetMemoryId: 'secret', readerKnows: false, touchesPinned: false }),
    operation({ action: 'close', type: 'thread', targetMemoryId: 'thread', payoffHintChapterOrder: 0 }),
    operation({ action: 'supersede', type: 'thread', targetMemoryId: 'fact', payoffHintChapterOrder: 2147483647, conflictReason: '新事实取代' }),
    operation({ action: 'conflict', type: 'secret', targetMemoryId: 'secret', conflictReason: '与铁律冲突' }),
  ];
  const result = payload(operations, input).operations;
  assert.deepEqual(result.map((row: any) => row.action), ['create', 'update', 'close', 'supersede', 'conflict']);
  assert.deepEqual(result.map((row: any) => row.touchesPinned), [false, true, false, false, true]);
  assert.ok(result.every((row: any) => row.importance === 3));
  assert.equal(result[1].readerKnows, false);
  assert.equal(result[2].payoffHintChapterOrder, 0);
  assert.deepEqual(input, before);
  for (const action of ['update', 'close', 'conflict']) {
    assert.throws(() => parse([operation({ action, type: 'thread', targetMemoryId: 'fact' })]), BadRequestException);
  }
  for (const action of ['update', 'close', 'supersede', 'conflict']) {
    for (const targetMemoryId of [undefined, null, '', '  ', 3, {}, 'unknown']) {
      assert.throws(() => parse([operation({ action, targetMemoryId })]), BadRequestException);
    }
  }
  assert.throws(() => parse([operation({ targetMemoryId: 'fact' })]), BadRequestException);
});

test('MEM-4.1 typed entity IDs filter unknown links, dedupe exact links and retain independent same bare IDs', () => {
  const links = entityTypes.map(entityType => ({ entityType, entityId: 'same-id', role: 'about' }));
  const result = payload([operation({ type: 'secret', entityLinks: [...links, links[0],
    { entityType: 'character', entityId: 'same-id', role: 'knows' },
    { entityType: 'character', entityId: 'unknown', role: 'about' },
  ] })]).operations[0];
  assert.deepEqual(result.entityLinks, [...links, { entityType: 'character', entityId: 'same-id', role: 'knows' }]);
  for (const entityLinks of [undefined, null, {}, 'x', [null], [[]], [{}],
    [{ entityType: 'unknown', entityId: 'same-id', role: 'about' }],
    [{ entityType: 'character', entityId: 3, role: 'about' }],
    [{ entityType: 'character', entityId: '', role: 'about' }],
    [{ entityType: 'character', entityId: 'same-id', role: 'owner' }],
    [{ entityType: 'character', entityId: 'same-id', role: 'about', unexpected: true }],
    [{ entityType: 'character', entityId: 'unknown', role: 'knows' }],
  ]) assert.throws(() => parse([operation({ entityLinks })]), BadRequestException);
});

test('MEM-4.1 scalar and operation shapes fail explicitly, with typed nullable fields and default importance', () => {
  for (const patch of [{ action: 'delete' }, { action: null }, { type: 'event' }, { title: '' }, { title: '  ' },
    { title: null }, { content: {} }, { content: '' }, { importance: null }, { importance: '3' },
    { importance: 0 }, { importance: 6 }, { importance: 1.2 }, { readerKnows: true },
    { payoffHintChapterOrder: 0 }, { evidenceSummary: {} }, { conflictReason: 3 },
    { type: 'secret', readerKnows: 'false' }, { type: 'secret', readerKnows: 0 },
    { type: 'thread', payoffHintChapterOrder: -1 }, { type: 'thread', payoffHintChapterOrder: 0.5 },
    { type: 'thread', payoffHintChapterOrder: '0' }, { type: 'thread', payoffHintChapterOrder: 2147483648 },
    { surprise: true },
  ]) assert.throws(() => parse([operation(patch)]), BadRequestException);
  for (const row of [null, [], 'x', {}, 3]) assert.throws(() => parse([row]), BadRequestException);
  for (const importance of [1, 5]) {
    const result = payload([operation({ importance, readerKnows: null, payoffHintChapterOrder: null,
      evidenceSummary: null, conflictReason: '证据' })]).operations[0];
    assert.equal(result.importance, importance);
    assert.equal(result.readerKnows, null);
    assert.equal(result.payoffHintChapterOrder, null);
  }
});

test('MEM-4.1 only complete JSON objects and complete outer fences parse, with no substring extraction', () => {
  for (const text of ['', 'null', '[]', '{}', '{"operations":null}', '{"operations":{}}',
    'text {"operations":[]} text', '{"operations":[]}{"operations":[]}',
    '```json\n{"operations":[]}', '```json\n{"operations":[]}\n``` trailing',
    '````json\n{"operations":[]}\n```', '{"operations":[],}', '{"operations":[]} extra',
  ]) assert.throws(() => parseMemoryExtractionOutput(text, context()), BadRequestException);
  for (const text of [' {"operations":[]} ', '```json\n{"operations":[]}\n```', '````json\r\n{"operations":[]}\r\n````']) {
    assert.deepEqual(parseMemoryExtractionOutput(text, context()).payload.operations, []);
  }
});

test('MEM-4.1 missing or invalid trusted scope, existing memory or entity directory cannot default to future or invented IDs', () => {
  for (const input of [null, {}, { ...context(), chapterId: '' }, { ...context(), chapterOrder: null },
    ...[undefined, '0', -1, 0.1, Infinity, NaN, 2147483648].map(chapterOrder => ({ ...context(), chapterOrder })),
    { ...context(), sceneId: 3 }, { ...context(), sourceVersionId: '' },
    { ...context(), existingMemories: null }, { ...context(), existingMemories: {} },
    { ...context(), existingMemories: [{ id: 'fact', type: 'fact', trustState: 'fake' }] },
    { ...context(), existingMemories: [...context().existingMemories, context().existingMemories[0]] },
    { ...context(), entityDirectory: null }, { ...context(), entityDirectory: [{}] },
    { ...context(), entityDirectory: [{ entityType: 'fake', id: 'same-id', name: '假', aliases: [] }] },
    { ...context(), entityDirectory: [{ entityType: 'character', id: 'same-id', name: '真', aliases: [3] }] },
  ]) assert.throws(() => parse([], input), BadRequestException);
});

test('MEM-4.1 fixed prompt defines schema and long-term no-op rule, dynamic input preserves source bytes only in user', () => {
  assert.deepEqual(memoryPromptVersions, { extract_memory: 'novel.extractMemory.v1.0.0' });
  assert.deepEqual(memoryUserTemplates, { extract_memory: '{{extractMemoryInput}}' });
  const a = { ...context(), source: { sourceType: 'scene_version', id: 'version', content: ' \n正文\r\n  ' }, userGuidance: '作者动态要求' };
  const b = { ...a, chapterOrder: 7, userGuidance: '另一个指令', source: { ...a.source, content: '另一段正文' } };
  const first = extractMemoryMessages(a), second = extractMemoryMessages(b);
  assert.equal(first[0].content, second[0].content);
  assert.deepEqual(JSON.parse(first[1].content), a);
  for (const word of ['create', 'update', 'close', 'supersede', 'conflict', 'fact', 'thread', 'secret',
    'targetMemoryId', 'entityLinks', 'importance', 'readerKnows', 'payoffHintChapterOrder', 'evidenceSummary',
    'conflictReason', '{"operations":[]}', '跨章', '流水账', '禁止']) assert.ok(first[0].content.includes(word), word);
  assert.ok(!first[0].content.includes('作者动态要求'));
});

test('MEM-4.1 immutable builtin memory prompt identity rejects contaminated saved versions', async () => {
  const messages = extractMemoryMessages(context());
  const calls: any[] = [];
  const saved: any[] = [];
  const client = {
    $queryRaw: async () => [],
    promptTemplate: { upsert: async (args: any) => { calls.push(args); return args.create; } },
    promptVersion: { upsert: async (args: any) => {
      calls.push(args);
      const found = saved.find(row => row.id === args.where.id);
      if (found) return found;
      saved.push(structuredClone(args.create));
      return saved.at(-1);
    } },
  } as unknown as Prisma.TransactionClient;
  const service = new PromptsService(client as any);
  const get = () => service.getMemoryVersion('extract_memory', messages[0].content, memoryUserTemplates.extract_memory, client);
  const first = await get(), second = await get();
  assert.deepEqual(first, second);
  assert.equal(calls[0].create.id, 'builtin:memory:extract_memory');
  assert.equal(calls[0].create.name, 'memory-extract');
  assert.equal(calls[0].create.task, 'extractFacts');
  assert.equal(first.id, 'builtin:novel.extractMemory.v1.0.0');
  for (const key of ['systemPrompt', 'userPrompt', 'promptTemplateId'] as const) {
    const original = first[key];
    first[key] = 'contaminated';
    await assert.rejects(get(), /prompt changed without a version update/);
    first[key] = original;
  }
});
