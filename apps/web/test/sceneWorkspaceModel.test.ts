import assert from 'node:assert/strict';
import test from 'node:test';
import { itemsFromResponse } from '../src/shared/api/itemsFromResponse';
import { childConfigs, normalizeChildInput, normalizeSceneInput } from '../src/features/scenes/sceneWorkspaceModel';
import type { SceneSummary, SceneVersion } from '../src/features/scenes/types';

test('shared response parsing covers current array and envelope forms', () => {
  const records = [{ id: 'saved-sample' }];
  for (const input of [records, { items: records }, { data: records }, { data: { items: records } }]) {
    assert.deepEqual(itemsFromResponse(input), records);
  }
  for (const input of [null, undefined, false, { items: 'invalid' }]) {
    assert.deepEqual(itemsFromResponse(input), []);
  }
});

test('scene input preserves nullable clearing and numeric zero without invalid status defaults', () => {
  const input = normalizeSceneInput({ title: ' 场景 ', goal: ' ', status: '', orderIndex: 0 });
  assert.equal(input.title, '场景');
  assert.equal(input.goal, null);
  assert.equal(input.orderIndex, 0);
  assert.equal('status' in input, false);
});

test('summary edits preserve untouched structured data and allow deliberate clearing', () => {
  const previous = { id: 'saved', summary: '旧摘要', keyEvents: [{ event: '原始事件' }] } as unknown as SceneSummary;
  const values = { summary: '新摘要', keyEvents: '' };
  const untouched = normalizeChildInput(values, childConfigs.summaries, previous, new Set(['summary']));
  assert.equal('keyEvents' in untouched, false);
  const cleared = normalizeChildInput(values, childConfigs.summaries, previous, new Set(['summary', 'keyEvents']));
  assert.equal((cleared as { keyEvents?: unknown }).keyEvents, null);
  assert.equal('canonStatus' in cleared, false);
});

test('body edits let server recalculate word count unless explicitly overridden', () => {
  const previous = { id: 'saved', content: '旧正文', wordCount: 3 } as unknown as SceneVersion;
  const values = { content: '新正文更长', wordCount: 3, source: 'user' };
  const automatic = normalizeChildInput(values, childConfigs.versions, previous, new Set(['content']));
  assert.equal('wordCount' in automatic, false);
  const explicit = normalizeChildInput(values, childConfigs.versions, previous, new Set(['content', 'wordCount']));
  assert.equal((explicit as { wordCount?: number }).wordCount, 3);
  const notesOnly = normalizeChildInput({ ...values, changeSummary: '后续说明' }, childConfigs.versions, previous, new Set(['changeSummary']));
  assert.equal('wordCount' in notesOnly, false, 'a retained form must never overwrite recalculated word count');
  assert.throws(() => normalizeChildInput({ content: ' ' }, childConfigs.versions), /请填写正文/);
  assert.throws(() => normalizeChildInput({ content: '正文', source: 'invalid' }, childConfigs.versions), /来源只能/);
});
