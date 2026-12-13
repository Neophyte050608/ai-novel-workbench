import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { generationRequestHash, stableJson } from './generation-input';

test('generation input hash is stable across object order and changes with actual model input', () => {
  const base = { messages: [{ role: 'user', content: '原文' }], config: { model: 'm', temperature: 0.5 } };
  assert.equal(typeof generationRequestHash, 'function');
  assert.equal(generationRequestHash(base), generationRequestHash({ config: { temperature: 0.5, model: 'm' }, messages: base.messages }));
  assert.notEqual(generationRequestHash(base), generationRequestHash({ ...base, messages: [{ role: 'user', content: '新文' }] }));
  assert.notEqual(generationRequestHash(base), generationRequestHash({ ...base, config: { model: 'n', temperature: 0.5 } }));
  assert.throws(() => generationRequestHash({ ...base, config: { apiKey: 'secret', model: 'm' } }), /secret|credential/i);
  assert.doesNotThrow(() => generationRequestHash({ ...base, context: { knownSecrets: ['story secret'] } }));
});

test('hashes of dated context snapshots survive a JSON database round trip', () => {
  const base = { context: { sourceMaterial: { content: { updatedAt: new Date('2026-12-05T00:00:00Z') } } } };
  assert.equal(generationRequestHash(base), generationRequestHash(JSON.parse(JSON.stringify(base))));
  assert.notEqual(generationRequestHash(base), generationRequestHash({ context: { sourceMaterial: { content: { updatedAt: new Date('2026-12-06T00:00:00Z') } } } }));
});

test('stableJson omits undefined object properties while rejecting undefined array elements and non-finite numbers', () => {
  assert.equal(stableJson({ a: 1, b: undefined }), stableJson({ a: 1 }));
  assert.throws(() => stableJson([1, undefined]), /finite JSON/);
  assert.throws(() => stableJson({ n: Number.NaN }), /finite JSON/);
});
