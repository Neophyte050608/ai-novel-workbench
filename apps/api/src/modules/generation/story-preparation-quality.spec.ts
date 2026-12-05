import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { StoryPreparationGenerationService } from './story-preparation-generation.service';
import { parseStoryPreparationOutput } from './story-preparation-output';
import { missingStoryFields, storyCharacterFields, storyLocationFields } from '@ai-novel/shared-types';

function fixture(text: string, extra: Record<string, unknown> = {}) {
  const context = {
    projectId: 'p', targetType: 'project', targetId: 'p', sourceRefs: [],
    payload: { project: { protagonist: '砾，拾荒者', summary: '砾和小七同行，小七即昴宿七号。' }, existingNames: { characters: [], locations: [] }, selectedDrafts: [], ...extra },
  };
  return new StoryPreparationGenerationService({
    preview: async () => context, getStoryFeedbackSources: async () => [],
    storyPreparationDetails: async () => extra,
  } as any, { execute: async (input: any) => input.parse(text) } as any);
}

test('cast recognition preserves protagonist and merges nonhuman aliases with source evidence', async () => {
  const service = fixture(JSON.stringify({ cast: [
    { key: 'r1', name: '砾', aliases: [], roleType: 'protagonist', evidence: '砾，拾荒者' },
    { key: 'r2', name: '小七', aliases: ['昴宿七号'], roleType: 'supporting', evidence: '小七即昴宿七号' },
  ] }));
  const outputs = await service.generate('p', { kind: 'characters', mode: 'cast' } as any) as any[];
  assert.equal(outputs[0].metadata.kind, 'cast');
  assert.equal(outputs[0].payload.cast[1].aliases[0], '昴宿七号');
});

test('cast recognition rejects missing protagonist and invented evidence', async () => {
  await assert.rejects(() => fixture('{"cast":[{"key":"r2","name":"小七","aliases":[],"roleType":"supporting","evidence":"小七即昴宿七号"}]}')
    .generate('p', { kind: 'characters', mode: 'cast' } as any), /主角/);
  await assert.rejects(() => fixture('{"cast":[{"key":"r1","name":"砾","aliases":[],"roleType":"protagonist","evidence":"砾是皇帝"}]}')
    .generate('p', { kind: 'characters', mode: 'cast' } as any), /证据/);
});

test('new dossiers reject silent field omissions and arbitrary relationship types', async () => {
  await assert.rejects(() => fixture('{"characters":[{"key":"c1","name":"砾"}]}')
    .generate('p', { kind: 'characters', mode: 'add', count: 1 } as any), /字段/);
});

function dossier(name: string, location = false) {
  const fields = location ? storyLocationFields : storyCharacterFields;
  return {
    ...Object.fromEntries(fields.map((field) => [field.key, field.list ? [] : field.numeric ? 5 : '设定'])),
    name, ...(location ? {} : { roleType: 'supporting' }), fieldStatus: {},
  };
}

test('selected cast coverage cannot be replaced by supporting characters', () => {
  const context = { request: { kind: 'characters', mode: 'prepare', count: 2 },
    requiredCharacters: [{ key: 'r1', name: '砾', aliases: [], roleType: 'protagonist' }],
  };
  assert.throws(() => parseStoryPreparationOutput(JSON.stringify({ characters: [dossier('甲'), dossier('乙')] }), context), /砾/);
  const outputs = parseStoryPreparationOutput(JSON.stringify({ characters: [
    { ...dossier('砾'), castKey: 'r1', roleType: 'protagonist' }, dossier('乙'),
  ] }), context);
  assert.equal(outputs.length, 2);
});

test('conditional fields require reasons and aliases cannot duplicate an existing identity', () => {
  const context = { request: { kind: 'characters', mode: 'add', count: 1 },
    existingNames: { characters: [{ id: 'existing', name: '小七', aliases: ['昴宿七号'] }] },
  };
  assert.throws(() => parseStoryPreparationOutput(JSON.stringify({ characters: [{ ...dossier('昴宿七号') }] }), context), /已有资料/);
  assert.throws(() => parseStoryPreparationOutput(JSON.stringify({ characters: [{ ...dossier('乙'), appearance: null }] }), context), /外貌/);
  const outputs = parseStoryPreparationOutput(JSON.stringify({ characters: [{
    ...dossier('乙'), appearance: null,
    fieldStatus: { appearance: { state: 'undetermined', reason: '故事尚未给出外貌' } },
  }] }), context);
  assert.equal(outputs[0].payload.appearance, null);
});

test('completion rejects extra fields and duplicate targets', () => {
  const context = { request: { kind: 'characters', mode: 'complete', count: 1 },
    completionTargets: [{ targetId: 'c1', current: { name: '砾' }, missingFields: ['kind'], baselineUpdatedAt: 'now' }],
  };
  assert.throws(() => parseStoryPreparationOutput('{"characters":[{"targetId":"c1","kind":"人类","motivation":"篡改"}]}', context), /已有字段/);
  const output = parseStoryPreparationOutput('{"characters":[{"targetId":"c1","kind":"人类","fieldStatus":{}}]}', context);
  assert.deepEqual(output[0].metadata.fieldKeys, ['kind']);
  const echo = parseStoryPreparationOutput('{"characters":[{"targetId":"c1","key":"c1","name":"砾","kind":"人类","fieldStatus":{}}]}', context);
  assert.equal(echo[0].payload.name, undefined);
  assert.throws(() => parseStoryPreparationOutput('{"characters":[{"targetId":"c1","name":"篡改","kind":"人类"}]}', context), /已有姓名/);
});

test('extraction retains multiline exact evidence and accepts no new entities', () => {
  const context = { request: { kind: 'locations', mode: 'extract', count: 1 },
    sourceMaterial: { type: 'chapter_version', id: 'v1', chapterId: 'chapter', updatedAt: 'now', content: { content: '砾走进旧灯塔。\n潮水漫过石阶。' } },
  };
  const output = parseStoryPreparationOutput(JSON.stringify({ locations: [{
    ...dossier('旧灯塔', true), evidence: '砾走进旧灯塔。\n潮水漫过石阶。',
  }] }), context);
  assert.equal((output[0].metadata.sourceMaterial as any).id, 'v1');
  assert.equal((output[0].metadata.sourceMaterial as any).content, undefined);
  assert.deepEqual(parseStoryPreparationOutput('{"locations":[]}', context), []);
});

test('extraction publishes relationships between existing characters even with no new dossiers', () => {
  const evidence = '砾与小七结为同盟。';
  const context = {
    request: { kind: 'characters', mode: 'extract', count: 1 },
    existingNames: { characters: [{ id: 'a', name: '砾' }, { id: 'b', name: '小七' }] },
    sourceMaterial: { type: 'chapter_version', content: { content: evidence } },
  };
  const relationship = { sourceKey: 'a', targetKey: 'b', relationType: 'ally', label: '同盟', description: evidence, evidence };
  const output = parseStoryPreparationOutput(JSON.stringify({ characters: [], relationships: [relationship] }), context);
  assert.equal(output.length, 1);
  assert.equal(output[0].metadata.evidence, evidence);
  assert.throws(() => parseStoryPreparationOutput(JSON.stringify({ characters: [], relationships: [{ ...relationship, evidence: '不存在' }] }), context), /证据/);
});

test('explained not-applicable fields are complete while invalid numeric and list values are missing', () => {
  assert.deepEqual(missingStoryFields({
    terrain: null, fieldStatus: { terrain: { state: 'not_applicable', reason: '虚拟空间没有地形' } },
  }, [{ key: 'terrain', label: '地形' }]), []);
  assert.equal(missingStoryFields({ importance: 30 }, [{ key: 'importance', label: '重要度', numeric: true }]).length, 1);
  assert.equal(missingStoryFields({ aliases: [123] }, [{ key: 'aliases', label: '别名', list: true }]).length, 1);
});

test('extracting a character does not authorize inventing a relationship without source evidence', () => {
  const context = {
    request: { kind: 'characters', mode: 'extract', count: 1 },
    existingNames: { characters: [{ id: 'old', name: '砾' }] },
    sourceMaterial: { type: 'chapter_version', id: 'v1', content: { content: '砾遇见阿港。' } },
  };
  assert.throws(() => parseStoryPreparationOutput(JSON.stringify({
    characters: [{ ...dossier('阿港'), key: 'new', evidence: '砾遇见阿港' }],
    relationships: [{ sourceKey: 'old', targetKey: 'new', relationType: 'family', label: '父子', description: '两人是父子' }],
  }), context), /证据/);
});

test('malformed field-status and result arrays are rejected with validation errors', () => {
  const context = { request: { kind: 'characters', mode: 'add', count: 1 } };
  assert.throws(() => parseStoryPreparationOutput(JSON.stringify({ characters: [{ ...dossier('砾'), fieldStatus: null }] }), context), /状态/);
  assert.throws(() => parseStoryPreparationOutput('{"characters":{},"relationships":[]}', context), /数组/);
});
