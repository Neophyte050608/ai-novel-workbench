import assert from 'node:assert/strict';
import test from 'node:test';
import { elapsedGenerationSeconds, formatGenerationElapsed, generationDisplay } from '../src/shared/ui/workbench/generationDisplay';
import { classifyGenerationSources, parseRelationshipName } from '../src/shared/ui/workbench/generationSourcesModel';
import { preparationInputSources, preparationSources } from '../src/features/story-preparation/preparationSources';

test('generation labels follow actual task state and reconnect does not override terminal outcomes', () => {
  assert.equal(generationDisplay('pending', false).phase, 'preparing');
  assert.equal(generationDisplay('running', false).label, '正在等待模型返回');
  assert.equal(generationDisplay('running', true).phase, 'writing');
  assert.equal(generationDisplay('saving', true).phase, 'saving');
  assert.equal(generationDisplay('succeeded', true).phase, 'review');
  assert.equal(generationDisplay('succeeded', true, true).label, '生成完成 · 待审阅');
  assert.equal(generationDisplay('failed', true).active, false);
  assert.equal(generationDisplay('canceled', false).active, false);
});

test('elapsed display omits invalid timestamps and counts minutes without implying remaining time', () => {
  assert.equal(elapsedGenerationSeconds('invalid', Date.now()), undefined);
  assert.equal(elapsedGenerationSeconds(undefined, Date.now()), undefined);
  assert.equal(elapsedGenerationSeconds('2026-12-05T00:00:00Z', Date.parse('2026-12-05T00:01:15Z')), 75);
  assert.equal(formatGenerationElapsed(75), '1 分 15 秒');
  assert.equal(formatGenerationElapsed(0), '0 秒');
});

test('source names never expose opaque IDs or invent confirmed state for unknown sources', () => {
  const sources = preparationSources([
    { type: 'project', id: 'opaque' }, { type: 'character_candidate', id: 'char', label: '砾' },
    { type: 'unknown', id: 'hidden' }, null,
  ], { 'project:opaque': '拾星纪' });
  assert.equal(sources[0].name, '拾星纪');
  assert.match(sources[1].note ?? '', /尚未自动确认/);
  assert.equal(sources[2].name, '参考资料');
  assert.equal(sources[2].note, undefined);
  assert.equal(sources.length, 3);
});

test('running generation sources come from the task input and distinguish draft references', () => {
  assert.equal(preparationInputSources(undefined), undefined);
  const sources = preparationInputSources({
    project: { id: 'p', title: '拾星纪' },
    confirmed: { characters: [{ id: 'c', name: '砾' }] },
    selectedCharacters: [{ id: 'd', name: '小七' }],
  })!;
  assert.equal(sources.length, 3);
  assert.equal(sources[0].name, '拾星纪');
  assert.equal(sources[1].note, '本次使用的已确认资料。');
  assert.match(sources[2].note ?? '', /草稿参考/);
});

test('relationship and confirmed entity sources display readable endpoints, labels and summaries', () => {
  const sources = preparationInputSources({
    project: { id: 'p1', title: '方寸返现', logline: '外卖员在老城区追查空间补偿基金。' },
    existingNames: {
      characters: [{ id: 'c1', name: '陈默' }, { id: 'c2', name: '林小满' }],
      locations: [],
    },
    confirmed: {
      characters: [{ id: 'c1', name: '陈默', roleType: 'protagonist', personality: '沉稳克制，善于从细节拆穿骗局' }],
      relationships: [
        {
          id: 'r1', sourceType: 'character', sourceId: 'c1', targetType: 'character', targetId: 'c2',
          relationType: 'friend', label: '欢喜搭档', description: '两人合作调查面积造假证据',
        },
        {
          id: 'r2', sourceType: 'character', sourceId: 'c1', targetType: 'character', targetId: 'c2',
          relationType: 'ally',
        },
      ],
    },
  })!;

  const projectSource = sources.find((item) => item.id === 'project:p1');
  assert.equal(projectSource?.note, '外卖员在老城区追查空间补偿基金。');

  const charSource = sources.find((item) => item.id === 'character:c1');
  assert.equal(charSource?.note, '主角 · 沉稳克制，善于从细节拆穿骗局');

  const rel1 = sources.find((item) => item.id === 'relationship:r1');
  assert.equal(rel1?.name, '陈默 ↔ 林小满 · 欢喜搭档（朋友）');
  assert.equal(rel1?.note, '两人合作调查面积造假证据');

  const rel2 = sources.find((item) => item.id === 'relationship:r2');
  assert.equal(rel2?.name, '陈默 ↔ 林小满 · 同盟');
  assert.equal(rel2?.note, '已确认人物关系');

  const refSources = preparationSources([{ type: 'relationship', id: 'r1', label: 'friend' }]);
  assert.equal(refSources[0]?.name, '朋友');
});

test('classifyGenerationSources assigns anchor, relationship, draft archetypes and parses endpoints and roles', () => {
  assert.deepEqual(parseRelationshipName('陈默 ↔ 林小满 · 欢喜搭档（朋友）'), {
    from: '陈默', to: '林小满', tag: '欢喜搭档（朋友）',
  });
  assert.deepEqual(parseRelationshipName('陈默 ↔ 陆维亭'), {
    from: '陈默', to: '陆维亭', tag: undefined,
  });

  const classified = classifyGenerationSources([
    { id: 'project:p1', kind: '小说卷宗', name: '方寸返现', note: '落魄设计师在八平米隔断房逆袭。' },
    { id: 'character:c1', kind: '人物', name: '陈默', note: '主角 · 嘴贫、算得精、认死理' },
    { id: 'relationship:r1', kind: '人物关系', name: '陈默 ↔ 林小满 · 欢喜搭档（朋友）', note: '两人合作调查证据' },
    { id: 'character_candidate:d1', kind: '人物草稿', name: '未知房东', note: '本轮草稿参考' },
    { id: 'character:c1', kind: '人物', name: '陈默', note: '重复项应去重' },
  ]);

  assert.equal(classified.items.length, 4);
  assert.equal(classified.draftCount, 1);
  assert.equal(classified.items[0]?.archetype, 'anchor');
  assert.equal(classified.items[1]?.roleBadge, '主角');
  assert.equal(classified.items[1]?.noteBody, '嘴贫、算得精、认死理');
  assert.equal(classified.items[2]?.archetype, 'relationship');
  assert.equal(classified.items[2]?.relationship?.from, '陈默');
  assert.equal(classified.items[2]?.relationship?.to, '林小满');
  assert.equal(classified.items[3]?.archetype, 'draft');
  assert.deepEqual(classified.groups.map((group) => [group.kind, group.count]), [
    ['小说卷宗', 1], ['人物', 1], ['人物关系', 1], ['人物草稿', 1],
  ]);
});

