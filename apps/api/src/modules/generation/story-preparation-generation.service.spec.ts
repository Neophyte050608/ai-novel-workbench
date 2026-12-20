import { strict as assert } from 'node:assert';
import { BadRequestException } from '@nestjs/common';
import { StoryPreparationGenerationService } from './story-preparation-generation.service';
import { test } from 'node:test';
import { storyCharacterFields, storyLocationFields } from '@ai-novel/shared-types';
import { createHash } from 'node:crypto';
import { storyEntityRegistry, type StoryEntityKind } from '@ai-novel/shared-types';
import { storyEntityMessages, storyEntityPromptVersion } from '../prompts/story-entity.prompts';
import { parseStoryPreparationOutput } from './story-preparation-output';
import { generationDraftRecords } from './generation.types';
import { TracedGenerationExecutionService } from './traced-generation-execution.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { PromptsService } from '../prompts/prompts.service';

type AnyRecord = Record<string, any>;

function createService(providerText: string) {
  const contextBuilder = {
    async storyPreparationDetails() { return {}; },
    async getStoryFeedbackSources() { return []; },
    previewCalls: [] as AnyRecord[],
    async preview(projectId: string, dto: AnyRecord) {
      this.previewCalls.push({ projectId, dto });
      return {
        projectId, purpose: dto.purpose, targetType: 'project', targetId: projectId,
        payload: { project: { id: projectId, title: '雾港' }, request: { kind: dto.purpose === 'generate_characters' ? 'characters' : 'locations', count: dto.count }, confirmed: { characters: [], locations: [], relationships: [] }, selectedDrafts: [] },
        sourceRefs: [{ type: 'project', id: projectId }], tokenEstimate: 100, metadata: {}, builderVersion: 'context-builder-p1',
      };
    },
  };
  const execution = {
    inputs: [] as AnyRecord[],
    async execute(input: AnyRecord) {
      this.inputs.push(input);
      return input.parse(providerText);
    },
    async start(input: AnyRecord) {
      this.inputs.push(input);
      return { taskId: 'stream-task', created: true };
    },
  };
  return { contextBuilder, execution, service: new StoryPreparationGenerationService(contextBuilder as any, execution as any) };
}

function completeCharacter(values: AnyRecord) {
  return { ...Object.fromEntries(storyCharacterFields.map((field) => [field.key, field.numeric ? 5 : field.list ? [] : '设定'])),
    roleType: 'supporting', fieldStatus: {}, ...values };
}

function completeLocation(values: AnyRecord) {
  return { ...Object.fromEntries(storyLocationFields.map((field) => [field.key, field.numeric ? 5 : field.list ? [] : '设定'])),
    fieldStatus: {}, ...values };
}

test('character generation requests the character purpose with count and parses characters plus relationships', async () => {
  const { service, contextBuilder, execution } = createService(JSON.stringify({
    characters: [
      completeCharacter({ key: 'c1', name: '林砚', role: '主角', motivation: '查清父亲失踪', importance: 9, status: 'confirmed', projectId: 'hack' }),
      completeCharacter({ key: 'c2', name: '周渡', role: '对手', motivation: '阻止调查', importance: 7 }),
    ],
    locations: [{ key: 'l1', name: '港口', summary: '不应出现在人物结果中' }],
    relationships: [{ sourceKey: 'c1', targetKey: 'c2', relationType: 'rival', label: '对手', description: '表面合作，互相试探' }],
  }));

  const outputs = await service.generate('project-1', { kind: 'characters', count: 2, instruction: '保留主角身份' }) as AnyRecord[];

  assert.equal(contextBuilder.previewCalls[0].dto.purpose, 'generate_characters');
  assert.equal(contextBuilder.previewCalls[0].dto.count, 2);
  assert.equal(contextBuilder.previewCalls[0].dto.userGuidance, '保留主角身份');
  assert.equal(execution.inputs[0].taskType, 'generateStoryEntities');
  assert.equal(outputs.length, 3);
  assert.equal(outputs[0].payload.name, '林砚');
  assert.equal(outputs[0].payload.key, 'c1');
  assert.equal(outputs[0].payload.status, undefined);
  assert.equal(outputs[0].payload.projectId, undefined);
  assert.equal(outputs[0].metadata.kind, 'characters');
  assert.equal(outputs[2].metadata.kind, 'relationships');
  assert.equal(outputs[2].payload.sourceKey, 'c1');
});

test('location generation only keeps location fields and accepts the requested count', async () => {
  const { service, contextBuilder } = createService(JSON.stringify({
    characters: [{ key: 'c1', name: '林砚' }],
    locations: [
      completeLocation({ key: 'l1', name: '旧灯塔', narrativeRole: '开篇冲突发生地', importance: 6, canonStatus: 'confirmed' }),
      completeLocation({ key: 'l2', name: '缉私码头', narrativeRole: '对峙', importance: 5 }),
    ],
  }));

  const outputs = await service.generate('project-1', { kind: 'locations', count: 2 }) as AnyRecord[];

  assert.equal(contextBuilder.previewCalls[0].dto.purpose, 'generate_locations');
  assert.equal(outputs.length, 2);
  assert.equal(outputs[0].payload.name, '旧灯塔');
  assert.equal(outputs[0].payload.canonStatus, undefined);
  assert.equal(outputs[1].payload.name, '缉私码头');
});

test('invalid kind, count and empty output are rejected', async () => {
  const { service } = createService('{"characters":[],"locations":[],"relationships":[]}');
  await assert.rejects(() => service.generate('project-1', { kind: 'invalid' as any }), /kind/);
  await assert.rejects(() => service.generate('project-1', { kind: 'characters', count: 11 }), /between 1 and 10/);
  await assert.rejects(() => service.generate('project-1', { kind: 'characters', count: 1 }), (error) => error instanceof BadRequestException && /usable story entity/.test(error.message));
});

test('ambiguous keys, wrong field types and invalid temperature fail before publishing', async () => {
  const duplicate = createService(JSON.stringify({ characters: [completeCharacter({ key: 'x', name: '甲' }), completeCharacter({ key: 'x', name: '乙' })] }));
  await assert.rejects(() => duplicate.service.generate('project-1', { kind: 'characters', count: 2 }), /unique/);
  const invalidName = createService('{"characters":[{"name":123}]}');
  await assert.rejects(() => invalidName.service.generate('project-1', { kind: 'characters' }), /字段/);
  const invalidImportance = createService('{"locations":[{"name":"码头","importance":"9"}]}');
  await assert.rejects(() => invalidImportance.service.generate('project-1', { kind: 'locations' }), /重要度/);
  await assert.rejects(() => duplicate.service.generate('project-1', { kind: 'characters', temperature: 3 }), /temperature/);
});

test('dangling relationships and short output fail before publishing', async () => {
  const { service } = createService(JSON.stringify({ characters: [completeCharacter({ key: 'c1', name: '林砚' })],
    relationships: [{ sourceKey: 'c1', targetKey: 'missing', relationType: 'rival', label: '对手', description: '冲突' }] }));
  await assert.rejects(() => service.generate('project-1', { kind: 'characters', count: 1 }), /悬空/);
  await assert.rejects(() => service.generate('project-1', { kind: 'characters', count: 5 }), /数量/);
});

test('feedback-only relationships permit zero new dossiers and preserve the requested kind', async () => {
  const { service, contextBuilder } = createService(JSON.stringify({
    characters: [],
    relationships: [{ sourceKey: 'existing1', targetKey: 'existing2', relationType: 'ally', label: '同行', description: '彼此扶持' }],
  }));
  contextBuilder.getStoryFeedbackSources = async () => [{
    id: 'relation', targetId: null, targetType: 'story_relationship', updatedAt: new Date(),
    payload: { sourceKey: 'existing1', targetKey: 'existing2' },
  }] as any;
  const originalPreview = contextBuilder.preview.bind(contextBuilder);
  contextBuilder.preview = async (id, input) => {
    const context = await originalPreview(id, input);
    (context.payload as AnyRecord).existingNames = { characters: [{ id: 'existing1' }, { id: 'existing2' }] };
    return context;
  };
  const outputs = await service.generate('p', { kind: 'characters', mode: 'add', count: 0, feedback: '调整关系', sourceDraftIds: ['relation'] }) as AnyRecord[];
  assert.equal(outputs.length, 1);
  assert.equal(outputs[0].metadata.kind, 'relationships');
  contextBuilder.getStoryFeedbackSources = async () => [];
  await assert.rejects(() => service.generate('p', { kind: 'characters', mode: 'add', count: 0 }), /数量|count/);
});

test('adjusting a story character retains its original identity requirement', async () => {
  const { service, contextBuilder } = createService(JSON.stringify({ characters: [completeCharacter({ key: 'c1', name: '替换的配角' })] }));
  contextBuilder.getStoryFeedbackSources = async () => [{
    id: 'character', targetId: null, targetType: 'story_character', updatedAt: new Date(),
    payload: { key: 'c1', name: '砾', aliases: [], roleType: 'protagonist', castKey: 'r1' },
    generationMetadata: { requiredIdentity: { name: '砾', aliases: [], roleType: 'protagonist', castKey: 'r1' } },
  }] as any;
  await assert.rejects(() => service.generate('p', { kind: 'characters', count: 1, feedback: '细化动机', sourceDraftIds: ['character'] }), /身份|砾/);
});

test('feedback mode must agree with the kind of revision source', async () => {
  const { service, contextBuilder } = createService('{}');
  contextBuilder.storyPreparationDetails = async () => ({
    completionTargets: [{ targetId: 'r1', current: {}, missingFields: ['kind'] }],
  }) as any;
  contextBuilder.getStoryFeedbackSources = async () => [{
    id: 'relation', targetId: 'r1', targetType: 'story_relationship', updatedAt: new Date(), payload: {},
    generationMetadata: { mode: 'classify' },
  }] as any;
  await assert.rejects(() => service.generate('p', {
    kind: 'characters', mode: 'complete', targetIds: ['r1'], sourceDraftIds: ['relation'], feedback: '调整',
  }), /不一致/);
});

const worldKinds: StoryEntityKind[] = ['factions', 'species', 'world_rules', 'abilities', 'story_items'];
const refTypes = ['faction', 'species', 'world_rule', 'ability', 'story_item'];
const baseline = '2026-12-05T00:00:00.000Z';
function worldItem(kind: StoryEntityKind, values: AnyRecord = {}): AnyRecord {
  return { ...Object.fromEntries(storyEntityRegistry[kind].fields.map((field) =>
    [field.key, field.numeric ? 5 : field.list ? [] : `${field.key}设定`])), fieldStatus: {}, ...values };
}
function worldContext(kind: StoryEntityKind, mode = 'add', count = 1): AnyRecord {
  const spec = storyEntityRegistry[kind];
  return {
    request: { kind, mode, count }, existingNames: { [spec.payloadKey]: [] },
    completionTargets: [{ targetId: 'target', current: worldItem(kind), missingFields: ['summary'], baselineUpdatedAt: baseline }],
    sourceMaterial: { type: 'chapter_version', chapterId: 'chapter', id: 'version', updatedAt: baseline, content: 'name设定与title设定出现在雾港。别称掌管港口。' },
  };
}

test('characters and locations share a deterministic static prompt with tool guidance under v2.3.1', () => {
  assert.equal(storyEntityPromptVersion, 'novel.generateStoryEntities.v2.3.1');
  const hashes = new Set<string>();
  for (const kind of ['characters', 'locations']) {
    const context = { request: { kind }, project: { title: '雾港' } };
    const messages = storyEntityMessages(context);
    hashes.add(createHash('sha256').update(messages[0].content).digest('hex'));
    assert.ok(messages[0].content.includes('若当前提供只读工具'));
    assert.equal(messages[1].content, JSON.stringify(context, null, 2));
  }
  assert.equal(hashes.size, 1);
});

for (const [index, kind] of worldKinds.entries()) {
  const spec = storyEntityRegistry[kind];
  for (const mode of ['add', 'complete', 'extract'] as const) {
    test(`${kind} ${mode}: sync and stream consume C2 fields, purpose, scope and refs`, async () => {
      const context = worldContext(kind, mode);
      const item: AnyRecord = mode === 'complete' ? { targetId: 'target', summary: '补全概述' }
        : worldItem(kind, mode === 'extract' ? { evidence: 'name设定与title设定出现在雾港。' } : {});
      const fixture = createService(JSON.stringify({ [spec.payloadKey]: [item] }));
      fixture.contextBuilder.storyPreparationDetails = async () => context;
      const dto = { kind, mode, count: 1, ...(mode === 'complete' ? { targetIds: ['target'] } : {}),
        ...(mode === 'extract' ? { chapterId: 'chapter', sourceType: 'manuscript' as const } : {}) };
      const output = await fixture.service.generate('project-1', dto) as AnyRecord[];
      const stream = await fixture.service.generate('project-1', dto, true);
      assert.equal(stream.taskId, 'stream-task');
      const execution = fixture.execution.inputs[0];
      assert.equal(fixture.contextBuilder.previewCalls[0].dto.purpose, spec.purpose);
      assert.equal(execution.temperature, 0.8);
      assert.equal(execution.maxTokens, 6000);
      assert.equal(execution.toolExecution?.profileKey, mode === 'extract' ? 'story_entities.extract' : 'story_entities.build');
      assert.deepEqual(output[0].metadata.sourceRefs, execution.context.sourceRefs);
      assert.deepEqual(fixture.execution.inputs[1].parse(JSON.stringify({ [spec.payloadKey]: [item] })), output);
      assert.equal(output[0].metadata.kind, kind);
      assert.equal(output[0].textPreview, mode === 'complete' ? `${context.completionTargets[0].current[spec.nameField]} · 补全` : item[spec.nameField]);
      const records = generationDraftRecords('generateStoryEntities', { projectId: 'project-1', taskId: 'task' }, output as any);
      assert.equal(records[0].targetType, spec.targetType);
      assert.equal(records[0].targetId, mode === 'complete' ? 'target' : null);
      if (mode === 'complete') {
        assert.deepEqual(output[0].payload, { summary: '补全概述', fieldStatus: {} });
        assert.equal(output[0].metadata.baselineUpdatedAt, baseline);
        assert.deepEqual(output[0].metadata.fieldKeys, ['summary']);
        assert.ok(execution.context.sourceRefs.some((ref: AnyRecord) => ref.type === refTypes[index] && ref.id === 'target'));
      }
      if (mode === 'extract') {
        assert.equal(output[0].metadata.evidence, item.evidence);
        assert.deepEqual(output[0].metadata.sourceMaterial, { type: 'chapter_version', chapterId: 'chapter', id: 'version', updatedAt: baseline });
      }
    });
  }
  test(`${kind}: single category prompt and strict parser reject malformed outputs`, () => {
    const system = storyEntityMessages({ request: { kind } })[0].content;
    assert.ok(system.includes(spec.label));
    assert.ok(system.includes(`"${spec.payloadKey}"`));
    for (const other of worldKinds.filter((other) => other !== kind)) assert.ok(!system.includes(`"${storyEntityRegistry[other].payloadKey}"`));
    assert.ok(!system.includes('"characters"') && !system.includes('"relationships"') && !system.includes('"cast"'));
    const parse = (items: unknown, context = worldContext(kind)) => parseStoryPreparationOutput(JSON.stringify({ [spec.payloadKey]: items }), context);
    for (const invalid of [undefined, {}, 'bad', []]) assert.throws(() => parse(invalid), BadRequestException);
    assert.throws(() => parse([worldItem(kind), worldItem(kind)]), /数量/);
    for (const patch of [{ summary: null }, { importance: '5' }, { importance: 11 }, { importance: 1.5 },
      { importance: null }, { fieldStatus: [] }, { fieldStatus: { unknown: { state: 'undetermined', reason: '待定' } } },
      { projectId: 'hack' }, { targetId: 'hack' }, { [spec.nameField]: '' },
      ...(spec.hasAliases ? [{ aliases: [1] }] : [{ aliases: [] }, { name: '伪造名称' }])]) {
      assert.throws(() => parse([worldItem(kind, patch)]), BadRequestException);
    }
    const optional = spec.fields.find((field) => !field.required && !field.list && !field.numeric)!;
    const valid = parse([worldItem(kind, { [spec.nameField]: ' 名称 ', [optional.key]: null,
      fieldStatus: { [optional.key]: { state: 'undetermined', reason: '依据不足' } },
      ...(spec.hasAliases ? { aliases: [' 别称 ', '别称', ''] } : {}) })]);
    assert.equal(valid[0].payload[spec.nameField], '名称');
    if (spec.hasAliases) assert.deepEqual(valid[0].payload.aliases, ['别称']);
    else assert.equal('aliases' in valid[0].payload, false);
    assert.throws(() => parse([worldItem(kind, { [optional.key]: '内容',
      fieldStatus: { [optional.key]: { state: 'undetermined', reason: '依据不足' } } })]), BadRequestException);
    const duplicateContext = worldContext(kind, 'add', 2);
    assert.throws(() => parse([worldItem(kind), worldItem(kind)], duplicateContext), /重名|冲突/);
    if (spec.hasAliases) assert.throws(() => parse([worldItem(kind), worldItem(kind, { name: '另一名', aliases: ['name设定'] })], duplicateContext), /重名|冲突/);
    for (const existing of [{ name: worldItem(kind)[spec.nameField], aliases: [] }, { name: '已有名称', aliases: [worldItem(kind)[spec.nameField]] }]) {
      const context = worldContext(kind); context.existingNames[spec.payloadKey] = [existing];
      assert.throws(() => parse([worldItem(kind)], context), /已有/);
    }
  });
  test(`${kind} complete: exact target coverage, missing-field whitelist and identity are enforced`, () => {
    const context = worldContext(kind, 'complete');
    const parse = (items: unknown) => parseStoryPreparationOutput(JSON.stringify({ [spec.payloadKey]: items }), context);
    for (const patch of [{ targetId: 'other', summary: '补全' }, { summary: '补全' },
      { targetId: 'target', summary: '补全', [spec.nameField]: '修改身份' },
      { targetId: 'target', summary: '补全', importance: 7 },
      { targetId: 'target', summary: '补全', fieldStatus: { cost: { state: 'undetermined', reason: '未知' } } },
      { targetId: 'target' }]) assert.throws(() => parse([patch]), BadRequestException);
    assert.equal(parse([{ targetId: 'target', summary: ' 补全 ', [spec.nameField]: worldItem(kind)[spec.nameField] }])[0].payload[spec.nameField], undefined);
    context.completionTargets.push({ ...context.completionTargets[0], targetId: 'second' });
    assert.throws(() => parse([{ targetId: 'target', summary: '补全' }, { targetId: 'target', summary: '重复' }]), /目标/);
    context.completionTargets[0].missingFields = ['unknown'];
    assert.throws(() => parse([{ targetId: 'target', unknown: 'hack' }, { targetId: 'second', summary: '补全' }]), BadRequestException);
  });
  test(`${kind} extract: only explicit empty arrays and verbatim identity evidence are accepted`, () => {
    const context = worldContext(kind, 'extract');
    const parse = (items: unknown) => parseStoryPreparationOutput(JSON.stringify({ [spec.payloadKey]: items }), context);
    assert.deepEqual(parse([]), []);
    assert.throws(() => parse(undefined), BadRequestException);
    assert.throws(() => parse({}), BadRequestException);
    for (const evidence of [undefined, '', '不存在的证据', '出现在雾港。']) assert.throws(() => parse([worldItem(kind, { evidence })]), BadRequestException);
    assert.throws(() => parse(Array.from({ length: 11 }, (_, index) => worldItem(kind, { [spec.nameField]: `资料${index}`, evidence: 'name设定与title设定出现在雾港。' }))), /10/);
    if (spec.hasAliases) assert.equal(parse([worldItem(kind, { name: '新名', aliases: ['别称'], evidence: '别称掌管港口。' })]).length, 1);
    context.sourceMaterial.content = '错误材料';
    assert.throws(() => parse([worldItem(kind, { evidence: 'name设定与title设定出现在雾港。' })]), BadRequestException);
  });
  test(`${kind}: invalid modes, feedback category and token limits stay guarded`, async () => {
    const fixture = createService(JSON.stringify({ [spec.payloadKey]: [worldItem(kind)] }));
    for (const mode of ['cast', 'prepare', 'classify'] as const) await assert.rejects(fixture.service.generate('p', { kind, mode }), /人物/);
    await assert.rejects(fixture.service.generate('p', { kind, mode: 'unknown' as any }), /mode/);
    fixture.contextBuilder.getStoryFeedbackSources = async () => [{
      id: 'source', targetId: null, targetType: 'story_location', payload: {}, updatedAt: new Date(), generationMetadata: { mode: 'add' },
    }] as any;
    await assert.rejects(fixture.service.generate('p', { kind, feedback: '调整', sourceDraftIds: ['source'] }), /不一致/);
    fixture.contextBuilder.getStoryFeedbackSources = async () => [];
    await fixture.service.generate('p', { kind, temperature: 1.2 }, true);
    assert.equal(fixture.execution.inputs.at(-1)!.temperature, 1.2);
    for (const [count, tokens] of [[1, 6000], [4, 6400], [8, 12000], [10, 12000]]) {
      await fixture.service.generate('p', { kind, count }, true);
      assert.equal(fixture.execution.inputs.at(-1)!.maxTokens, tokens);
    }
    fixture.contextBuilder.getStoryFeedbackSources = async () => [{
      id: 'source', targetId: null, targetType: spec.targetType, payload: worldItem(kind),
      updatedAt: new Date(baseline), generationMetadata: { mode: 'add' },
    }] as any;
    await fixture.service.generate('p', { kind, feedback: '调整', sourceDraftIds: ['source'], selectedDraftIds: ['selected', 'source'] }, true);
    assert.deepEqual(fixture.contextBuilder.previewCalls.at(-1)!.dto.selectedDraftIds, ['selected', 'source']);
    assert.deepEqual(fixture.execution.inputs.at(-1)!.sourceDrafts, [{ id: 'source', updatedAt: new Date(baseline) }]);
    fixture.contextBuilder.storyPreparationDetails = async () => worldContext(kind, 'complete');
    fixture.contextBuilder.getStoryFeedbackSources = async () => [{
      id: 'source', targetId: 'target', targetType: spec.targetType, payload: { summary: '调整' },
      updatedAt: new Date(baseline), generationMetadata: { mode: 'complete' },
    }] as any;
    await fixture.service.generate('p', { kind, mode: 'complete', targetIds: ['target'], feedback: '调整', sourceDraftIds: ['source'] }, true);
    await assert.rejects(fixture.service.generate('p', { kind, mode: 'complete', targetIds: ['other'], feedback: '调整', sourceDraftIds: ['source'] }), /不一致/);
    await assert.rejects(fixture.service.generate('p', { kind, mode: 'add', feedback: '调整', sourceDraftIds: ['source'] }), /不一致/);
    await assert.rejects(fixture.service.generate('p', { kind, mode: 'complete', targetIds: ['target', 'target'] }), /不同/);
    fixture.contextBuilder.getStoryFeedbackSources = async () => [];
    await assert.rejects(fixture.service.generate('p', { kind, temperature: -0.1 }), /temperature/);
    await assert.rejects(fixture.service.generate('p', { kind, temperature: 2.1 }), /temperature/);
  });
}

// In-memory Prisma delegates only; every service above the persistence/provider
// boundary is real. No PostgreSQL or external provider is contacted.
function tracedFixture() {
  const tables: Record<string, AnyRecord[]> = {};
  const events: AnyRecord[] = [];
  let nextId = 0;
  const matches = (row: AnyRecord, where: AnyRecord = {}) => Object.entries(where).every(([key, value]) =>
    value && typeof value === 'object' && 'in' in value ? value.in.includes(row[key]) : row[key] === value);
  const prisma: AnyRecord = { $queryRaw: async () => [] };
  for (const table of ['project', 'generationTask', 'generationTaskAttempt', 'contextSnapshot', 'generatedDraft', 'promptTemplate', 'promptVersion', 'promptRender',
    'faction', 'species', 'worldRule', 'ability', 'storyItem']) {
    const rows: AnyRecord[] = tables[table] = [];
    prisma[table] = {
      async create({ data }: AnyRecord) {
        if (table === 'generatedDraft' && rows.some((row) => row.sourceAttemptId === data.sourceAttemptId && row.outputIndex === data.outputIndex)) throw new Error('duplicate publication');
        const row = { id: `${table}-${++nextId}`, projectId: 'p', targetId: null, createdAt: new Date(baseline), updatedAt: new Date(baseline), deletedAt: null, status: 'pending', ...data };
        rows.push(row); return row;
      },
      async findFirst({ where }: AnyRecord) { return rows.find((row) => matches(row, where)) ?? null; },
      async findUnique({ where }: AnyRecord) { return rows.find((row) => matches(row, where)) ?? null; },
      async update({ where, data }: AnyRecord) {
        const row = rows.find((row) => matches(row, where)); if (!row) throw new Error(`${table} missing`);
        Object.assign(row, data); return row;
      },
      async upsert({ where, create, update }: AnyRecord) {
        const row = rows.find((row) => matches(row, where));
        return row ? Object.assign(row, update) : prisma[table].create({ data: create });
      },
    };
  }
  prisma.$transaction = async (fn: (tx: AnyRecord) => Promise<unknown>) => fn(prisma);
  tables.project.push({ id: 'p', deletedAt: null });
  const contextBuilder: AnyRecord = {
    async getStoryFeedbackSources() { return []; },
    async storyPreparationDetails(_project: string, dto: AnyRecord) { return worldContext(dto.kind, dto.mode ?? 'add'); },
    async preview(projectId: string, dto: AnyRecord) { return { projectId, purpose: dto.purpose, targetType: 'project', targetId: projectId,
      payload: { request: { count: dto.count } }, sourceRefs: [{ type: 'project', id: projectId }], tokenEstimate: 10, metadata: {} }; },
    async saveSnapshot(context: AnyRecord, tx: AnyRecord) { return tx.contextSnapshot.create({ data: context }); },
  };
  let providerText = '';
  const providerCalls: AnyRecord[] = [];
  const provider = { async prepareTextGeneration(_project: string, input: AnyRecord) {
    providerCalls.push(input);
    const text = providerText;
    return { providerId: 'provider', config: { model: 'fixture', temperature: input.temperature, maxTokens: input.maxTokens },
      async execute() { return { text, finishReason: 'stop', tokenUsage: { totalTokens: 12 } }; },
      async *stream() { yield { type: 'delta', text: text.slice(0, 10) }; yield { type: 'delta', text: text.slice(10) }; yield { type: 'done', finishReason: 'stop' }; },
    };
  } };
  const progress: AnyRecord = {
    states: new Map<string, AnyRecord>(),
    async create(projectId: string, type: string, input: AnyRecord) {
      const task = await prisma.generationTask.create({ data: { projectId, type, input } });
      return { taskId: task.id, created: true };
    },
    register() { return new AbortController(); }, release() {}, async lock() {},
    async read(id: string) { return this.states.get(id) ?? { taskId: id, status: 'pending', text: '' }; },
    async write(_tx: AnyRecord, state: AnyRecord) { this.states.set(state.taskId, state); return state; },
    async update(id: string, data: AnyRecord) { this.states.set(id, { ...await this.read(id), ...data }); },
    async publish(state: AnyRecord) { events.push(state); }, emitDelta(id: string, text: string) { events.push({ taskId: id, text }); },
    async finalize(_id: string, fn: () => Promise<void>) { await fn(); },
  };
  const drafts = new AiDraftsService(prisma as any);
  const prompts = new PromptsService(prisma as any);
  const execution = new TracedGenerationExecutionService(prisma as any, contextBuilder as any, drafts, provider as any, prompts,
    { getActiveProject: async () => tables.project[0] } as any, progress as any);
  const service = new StoryPreparationGenerationService(contextBuilder as any, execution);
  return { prisma, tables, service, drafts, prompts, events, providerCalls, setText(text: string) { providerText = text; } };
}

test('fixed category prompts can persist consecutively without sharing a version identity', async () => {
  const f = tracedFixture();
  const systems = worldKinds.map((kind) => storyEntityMessages({ request: { kind } })[0].content);
  assert.equal(new Set(systems).size, 5);
  for (const [index, system] of systems.entries()) {
    const version = await f.prompts.getStoryEntityVersion(system, '{{storyEntityInput}}', f.prisma as any);
    assert.equal(version.systemPrompt, system);
    assert.equal(version.version, 'novel.generateStoryEntities.v2.3.1');
    if (index) assert.notEqual(version.id, f.tables.promptVersion[0].id);
  }
});

test('real traced generation publishes and applies five kinds with complete provenance and isolated immutable prompts', async () => {
  const f = tracedFixture();
  for (const kind of ['characters', ...worldKinds, 'locations', ...worldKinds, 'characters', 'locations'] as StoryEntityKind[]) {
    const spec = storyEntityRegistry[kind];
    const item = kind === 'characters' ? completeCharacter({ name: '角色', key: 'c1' })
      : kind === 'locations' ? completeLocation({ name: '地点' }) : worldItem(kind);
    f.setText(JSON.stringify({ [spec.payloadKey]: [item] }));
    const result = await f.service.generate('p', { kind }) as AnyRecord[];
    const draft = result[0];
    assert.equal(draft.targetType, spec.targetType);
    assert.ok(draft.sourceTaskId && draft.sourceAttemptId);
    assert.equal(draft.outputIndex, 0);
    const task = f.tables.generationTask.find((task) => task.id === draft.sourceTaskId)!;
    const attempt = f.tables.generationTaskAttempt.find((attempt) => attempt.id === draft.sourceAttemptId)!;
    assert.equal(task.status, 'succeeded'); assert.equal(attempt.status, 'succeeded');
    assert.equal(attempt.rawOutputText, JSON.stringify({ [spec.payloadKey]: [item] }));
    assert.ok(task.inputFrozenAt); assert.ok(task.contextSnapshotId);
    const render = f.tables.promptRender.find((render) => render.generationTaskId === task.id)!;
    const version = f.tables.promptVersion.find((version) => version.id === render.promptVersionId)!;
    assert.equal(version.version, 'novel.generateStoryEntities.v2.3.1');
    assert.equal(version.systemPrompt, render.renderedSystem);
    assert.equal(render.renderedSystem, storyEntityMessages({ request: { kind } })[0].content);
    assert.ok(render.renderedHash);
    if (worldKinds.includes(kind)) {
      assert.equal(version.id, `builtin:novel.generateStoryEntities.v2.3.1:${kind}`);
      assert.equal(version.promptTemplateId, `builtin:story-entity:generate:${kind}`);
      const applied = await f.drafts.applyDraft('p', draft.id);
      assert.equal(applied.status, 'applied');
      const delegate = { factions: 'faction', species: 'species', world_rules: 'worldRule', abilities: 'ability', story_items: 'storyItem' }[kind as string]!;
      const entity = f.tables[delegate].find((entity) => entity.id === applied.appliedTargetId)!;
      assert.equal(entity.canonStatus, 'draft'); assert.equal(entity.sourceId, draft.id);
      for (const field of ['fieldStatus', 'evidence', 'generationMetadata', 'targetId']) assert.equal(field in entity && entity[field] !== null, false);
    } else {
      assert.equal(version.id, 'builtin:novel.generateStoryEntities.v2.3.1');
      assert.equal(version.promptTemplateId, 'builtin:story-entity:generate');
    }
  }
  assert.equal(f.tables.promptVersion.length, 6);
  const system = storyEntityMessages({ request: { kind: 'factions' } })[0].content;
  const versions = await Promise.all([f.prompts.getStoryEntityVersion(system, '{{storyEntityInput}}', f.prisma as any),
    f.prompts.getStoryEntityVersion(system, '{{storyEntityInput}}', f.prisma as any)]);
  assert.equal(versions[0].id, versions[1].id);
  const persisted = f.tables.promptVersion.find((version) => version.id === versions[0].id)!;
  persisted.systemPrompt = '篡改固定版本';
  await assert.rejects(f.prompts.getStoryEntityVersion(system, '{{storyEntityInput}}', f.prisma as any), /without a version update/);
  await assert.rejects(f.prompts.getStoryEntityVersion(`${system}\n未知改动`, '{{storyEntityInput}}', f.prisma as any), /without a version update/);
});

for (const kind of worldKinds) {
  test(`${kind}: real traced complete apply preserves confirmed fields and streaming retains terminal drafts`, async () => {
    const f = tracedFixture();
    const spec = storyEntityRegistry[kind];
    const delegate = { factions: 'faction', species: 'species', world_rules: 'worldRule', abilities: 'ability', story_items: 'storyItem' }[kind as string]!;
    f.tables[delegate].push({ id: 'target', projectId: 'p', deletedAt: null, updatedAt: new Date(baseline), canonStatus: 'confirmed', ...worldItem(kind) });
    f.setText(JSON.stringify({ [spec.payloadKey]: [{ targetId: 'target', summary: '补全概述' }] }));
    const [draft] = await f.service.generate('p', { kind, mode: 'complete', targetIds: ['target'] }) as AnyRecord[];
    assert.equal(draft.generationMetadata.baselineUpdatedAt, baseline);
    assert.deepEqual(draft.generationMetadata.fieldKeys, ['summary']);
    await f.drafts.applyDraft('p', draft.id);
    assert.equal(f.tables[delegate][0].canonStatus, 'confirmed');
    assert.equal(f.tables[delegate][0][spec.nameField], worldItem(kind)[spec.nameField]);
    assert.equal(f.tables[delegate][0].summary, '补全概述');
    for (const mode of ['add', 'complete', 'extract'] as const) {
      const item = mode === 'complete' ? { targetId: 'target', summary: '流式补全' }
        : worldItem(kind, mode === 'extract' ? { evidence: 'name设定与title设定出现在雾港。' } : {});
      f.setText(JSON.stringify({ [spec.payloadKey]: [item] }));
      const started = await f.service.generate('p', { kind, mode,
        ...(mode === 'complete' ? { targetIds: ['target'] } : {}),
        ...(mode === 'extract' ? { chapterId: 'chapter', sourceType: 'manuscript' as const } : {}),
      }, true);
      for (let tick = 0; tick < 100 && !f.events.some((event) => event.taskId === started.taskId && ['succeeded', 'failed'].includes(event.status)); tick++) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      const terminal = f.events.find((event) => event.taskId === started.taskId && event.status === 'succeeded');
      assert.ok(terminal, JSON.stringify(f.events));
      assert.equal(terminal.drafts[0].targetType, spec.targetType);
      assert.equal(terminal.drafts[0].generationMetadata.mode, mode);
      assert.equal(terminal.drafts[0].targetId, mode === 'complete' ? 'target' : null);
      assert.ok(terminal.drafts[0].sourceAttemptId);
      assert.ok(f.events.some((event) => event.taskId === started.taskId && typeof event.text === 'string' && event.text.length > 0));
    }
  });

  test(`${kind}: traced extraction applies only while the real source material is current`, async () => {
    const f = tracedFixture();
    const spec = storyEntityRegistry[kind];
    const profile = { chapter: { id: 'chapter', status: 'writing' },
      currentVersion: { id: 'version', content: '来源正文', updatedAt: new Date(baseline) } };
    // validateStoryMaterial uses ChaptersService.getProfile: provide the domain
    // query shape rather than replacing source validation itself.
    f.prisma.chapter = { findFirst: async () => ({ ...profile.chapter, projectId: 'p', deletedAt: null,
      currentVersionId: profile.currentVersion.id }) };
    f.prisma.chapterVersion = { findFirst: async () => profile.currentVersion, findMany: async () => [profile.currentVersion] };
    f.prisma.chapterSummary = { findMany: async () => [] };
    f.prisma.scene = { findMany: async () => [] };
    f.setText(JSON.stringify({ [spec.payloadKey]: [worldItem(kind, { evidence: 'name设定与title设定出现在雾港。' })] }));
    const [draft] = await f.service.generate('p', { kind, mode: 'extract', chapterId: 'chapter', sourceType: 'manuscript' }) as AnyRecord[];
    assert.equal(draft.generationMetadata.mode, 'extract');
    assert.equal(draft.generationMetadata.evidence, 'name设定与title设定出现在雾港。');
    profile.currentVersion.id = 'switched';
    await assert.rejects(f.drafts.applyDraft('p', draft.id), /切换版本|修改/);
    assert.equal(draft.status, 'pending');
    profile.currentVersion.id = 'version';
    const applied = await f.drafts.applyDraft('p', draft.id);
    assert.equal(applied.status, 'applied');
    assert.equal((applied.payload as AnyRecord).evidence, 'name设定与title设定出现在雾港。');
  });

  test(`${kind}: apply rejects corrupted traced category, scope, provenance and baseline before writing`, async () => {
    const f = tracedFixture();
    const spec = storyEntityRegistry[kind];
    const delegate = { factions: 'faction', species: 'species', world_rules: 'worldRule', abilities: 'ability', story_items: 'storyItem' }[kind as string]!;
    const entity = { id: 'target', projectId: 'p', deletedAt: null, updatedAt: new Date(baseline), canonStatus: 'confirmed', ...worldItem(kind) };
    f.tables[delegate].push(entity);
    f.setText(JSON.stringify({ [spec.payloadKey]: [{ targetId: 'target', summary: '补全概述' }] }));
    const [draft] = await f.service.generate('p', { kind, mode: 'complete', targetIds: ['target'] }) as AnyRecord[];
    const task = f.tables.generationTask.find((row) => row.id === draft.sourceTaskId)!;
    const attempt = f.tables.generationTaskAttempt.find((row) => row.id === draft.sourceAttemptId)!;
    const snapshot = f.tables.contextSnapshot.find((row) => row.id === task.contextSnapshotId)!;
    const beforeEntity = structuredClone(entity);
    const rejectMutation = async (row: AnyRecord, key: string, value: unknown) => {
      const before = row[key]; row[key] = value;
      await assert.rejects(f.drafts.applyDraft('p', draft.id));
      assert.equal(draft.status, 'pending'); assert.deepEqual(entity, beforeEntity);
      row[key] = before;
    };
    for (const [row, key, value] of [
      [draft, 'targetType', 'story_location'], [draft, 'targetId', 'unselected'],
      [draft, 'sourceAttemptId', 'wrong'], [draft, 'outputIndex', -1],
      [task, 'projectId', 'other'], [task, 'inputFrozenAt', null], [task, 'status', 'running'],
      [attempt, 'taskId', 'wrong'], [attempt, 'status', 'running'],
      [snapshot, 'projectId', 'other'],
      [draft, 'payload', { importance: 9 }], [draft, 'generationMetadata', { ...draft.generationMetadata, baselineUpdatedAt: '2026-12-06T00:00:00.000Z' }],
    ] as Array<[AnyRecord, string, unknown]>) await rejectMutation(row, key, value);
    const previousKind = task.input.request.kind; task.input.request.kind = 'locations';
    await assert.rejects(f.drafts.applyDraft('p', draft.id), /category/); task.input.request.kind = previousKind;
    const targets = snapshot.payload.completionTargets; snapshot.payload.completionTargets = [];
    await assert.rejects(f.drafts.applyDraft('p', draft.id), /target/); snapshot.payload.completionTargets = targets;
    await assert.rejects(f.drafts.applyDraft('other', draft.id), /project|Project/);
    task.status = attempt.status = 'running';
    const records = [{ targetType: spec.targetType, targetId: 'target', draftType: 'story_entities', payload: { summary: '重复' } }];
    await assert.rejects(f.drafts.publishGenerationOutputs(f.prisma as any,
      { projectId: 'p', taskId: task.id, attemptId: attempt.id }, records), /duplicate publication/);
    assert.equal(f.tables.generatedDraft.length, 1);
  });
}

test('concurrent traced runs of one category share the immutable prompt and retain separate attempts', async () => {
  const f = tracedFixture();
  f.setText(JSON.stringify({ factions: [worldItem('factions')] }));
  const results = await Promise.all([f.service.generate('p', { kind: 'factions' }), f.service.generate('p', { kind: 'factions' })]) as AnyRecord[][];
  assert.equal(f.tables.promptVersion.length, 1);
  assert.equal(f.tables.promptRender.length, 2);
  assert.notEqual(results[0][0].sourceAttemptId, results[1][0].sourceAttemptId);
  assert.equal(f.tables.promptRender[0].promptVersionId, f.tables.promptRender[1].promptVersionId);
});

test('real traced malformed output records failure and raw output before any publication', async () => {
  const f = tracedFixture();
  f.setText('{"world_rules":[]}');
  await assert.rejects(f.service.generate('p', { kind: 'world_rules' }), /数组/);
  assert.equal(f.tables.generatedDraft.length, 0);
  assert.equal(f.tables.generationTask[0].status, 'failed');
  assert.equal(f.tables.generationTaskAttempt[0].status, 'failed');
  assert.equal(f.tables.generationTaskAttempt[0].rawOutputText, '{"world_rules":[]}');
  assert.equal(f.tables.generationTask[0].error.code, 'parse_error');
});
