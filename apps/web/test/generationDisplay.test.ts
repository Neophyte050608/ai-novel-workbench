import assert from 'node:assert/strict';
import test from 'node:test';
import { elapsedGenerationSeconds, formatGenerationElapsed, generationDisplay } from '../src/shared/ui/workbench/generationDisplay';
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
