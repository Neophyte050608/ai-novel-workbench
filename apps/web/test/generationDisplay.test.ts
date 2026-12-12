import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { elapsedGenerationSeconds, formatGenerationElapsed, generationDisplay } from '../src/shared/ui/workbench/generationDisplay';
import { classifyGenerationSources, parseRelationshipName } from '../src/shared/ui/workbench/generationSourcesModel';
import { preparationInputSources, preparationSources } from '../src/features/story-preparation/preparationSources';
import { buildSceneGenerationSources } from '../src/features/chapters/sceneGenerationModel';

test('B4 recap source conversion keeps strict stale flags and existing groups', () => {
  const sources = buildSceneGenerationSources({
    previousChapterSummaries: [{ id: 'c1', stale: true }, { id: 'c2' }],
    previousSceneSummaries: [{ id: 's1', stale: true }],
    previousSceneHandoffs: [{ id: 'h1', stale: true }, { id: 'h2' }],
    currentChapterSummary: { id: 'cc', stale: true },
    previousHandoff: { id: 'h1', stale: true },
    scenes: [{ confirmedSummary: { id: 's3', stale: true } }],
    existingScenes: [{ confirmedHandoff: { id: 'h3', stale: true } }],
  });
  for (const id of ['prev-chapters', 'prev-scene-summaries', 'prev-scene-handoffs', 'chapter-summary:cc', 'handoff:h1', 'chapter-scenes', 'existing-scenes']) {
    assert.equal(sources.find((item) => item.id === id)?.stale, true, id);
  }
  const classified = classifyGenerationSources(sources);
  assert.equal(classified.items.length, sources.length);
  assert.ok(classified.items.every((item) => item.source.stale === true));
  const fresh = buildSceneGenerationSources({ previousChapterSummaries: [{ id: 'c', stale: 'true' }], previousHandoff: { id: 'h' } });
  assert.ok(fresh.every((item) => !Object.hasOwn(item, 'stale')));
});

test('B4 actual reference slips render a gold read-only warning without changing grouped views', async () => {
  await import('./setupDom.ts');
  const { registerHooks } = await import('node:module');
  registerHooks({ resolve(specifier, context, nextResolve) {
    if (specifier === '@douyinfe/semi-ui') return {
      url: 'data:text/javascript,export const Button=()=>null;export const Typography={Text:()=>null};',
      shortCircuit: true,
    };
    return nextResolve(specifier, context);
  }, load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    if (/\.(png|webp)$/.test(url)) return { format: 'module', source: 'export default "test-image";', shortCircuit: true };
    if (url.startsWith('file:') && /\.(js|cjs)$/.test(url)) {
      const source = readFileSync(new URL(url), 'utf8');
      return { format: /(^|\n)\s*(?:import\s|export\s)/.test(source) ? 'module' : 'commonjs', source, shortCircuit: true };
    }
    return nextLoad(url, context);
  } });
  const React = await import('react');
  Object.assign(globalThis, { React });
  const { render, fireEvent, cleanup } = await import('@testing-library/react');
  const { GenerationSources } = await import('../src/shared/ui/workbench/GenerationSources');
  const sources = [
    { id: 'project:p', kind: '小说设定', name: '小说' },
    { id: 'prev', kind: '前场摘要', name: '前情', stale: true },
    { id: 'fresh', kind: '上一场交接', name: '新交接' },
    { id: 'draft', kind: '人物草稿', name: '草稿' },
  ];
  const view = render(React.createElement(GenerationSources, { sources }));
  try {
    fireEvent.click(view.getByText('本次参考资料'));
    const warning = view.getByText('正文已改·待核对');
    assert.ok(warning.classList.contains('spirit-seal-tag--gold'));
    assert.equal(warning.closest('li')?.querySelector('strong')?.textContent, '前情');
    assert.equal(view.container.querySelectorAll('.generation-source-slip').length, 4);
    assert.equal(view.container.querySelectorAll('.generation-sources__tab').length, 5);
    fireEvent.click(view.getByText('书签墙'));
    assert.equal(view.container.querySelectorAll('.generation-source-chip').length, 4);
    fireEvent.click(view.getByText('前情'));
    assert.ok(view.getAllByText('正文已改·待核对').length >= 1);
    fireEvent.click(view.getByText('笺牌阵'));
    view.rerender(React.createElement(GenerationSources, { sources: sources.map(({ stale: _stale, ...source }) => source) }));
    assert.equal(view.queryByText('正文已改·待核对'), null);
  } finally { cleanup(); }
});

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

