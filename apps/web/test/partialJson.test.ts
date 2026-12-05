import assert from 'node:assert/strict';
import test from 'node:test';
import { readPartialJson } from '../src/shared/api/partialJson';

test('string fields grow before their closing quote and escaped characters stay readable', () => {
  assert.deepEqual(readPartialJson('{"title":"打烊之'), { title: '打烊之' });
  assert.deepEqual(readPartialJson('{"title":"打烊之后","summary":"第一晚\\n他看见\\"'), {
    title: '打烊之后', summary: '第一晚\n他看见"',
  });
  assert.deepEqual(readPartialJson('{"summary":"前半段\\u4e'), { summary: '前半段' });
  assert.deepEqual(readPartialJson('{"summary":"前半段\\u4e2d'), { summary: '前半段中' });
});

test('every prefix of a nested entity response can be previewed without throwing', () => {
  const response = JSON.stringify({
    characters: [{ key: 'c1', name: '林砚', motivation: '找回父亲留下的"档案"\n查清真相', importance: 9 }],
    locations: [{ name: '码头', aliases: ['旧港', '深水港'] }],
    relationships: [{ sourceKey: 'c1', targetKey: 'old-character', relationType: '盟友' }],
  });
  for (let length = 0; length <= response.length; length++) {
    assert.doesNotThrow(() => readPartialJson(response.slice(0, length)));
  }
  assert.deepEqual(readPartialJson(response), JSON.parse(response));
  assert.deepEqual(readPartialJson('{"characters":[{"name":"林'), { characters: [{ name: '林' }] });
});

test('UTF-16 surrogate pairs are displayed only when complete and prototype keys stay inert', () => {
  assert.deepEqual(readPartialJson('{"title":"星\\ud83d'), { title: '星' });
  assert.deepEqual(readPartialJson('{"title":"星\\ud83d\\ude00'), { title: '星😀' });
  const value = readPartialJson('{"__proto__":{"polluted":true},"title":"正常"}') as Record<string, unknown>;
  assert.equal(Object.getPrototypeOf(value), Object.prototype);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(value.title, '正常');
});
