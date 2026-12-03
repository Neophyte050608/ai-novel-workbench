import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { generationRequestHash } from './generation-input';

test('generation input hash is stable across object order and changes with actual model input', () => {
  const base = { messages: [{ role: 'user', content: '原文' }], config: { model: 'm', temperature: 0.5 } };
  assert.equal(typeof generationRequestHash, 'function');
  assert.equal(generationRequestHash(base), generationRequestHash({ config: { temperature: 0.5, model: 'm' }, messages: base.messages }));
  assert.notEqual(generationRequestHash(base), generationRequestHash({ ...base, messages: [{ role: 'user', content: '新文' }] }));
  assert.notEqual(generationRequestHash(base), generationRequestHash({ ...base, config: { model: 'n', temperature: 0.5 } }));
  assert.throws(() => generationRequestHash({ ...base, config: { apiKey: 'secret', model: 'm' } }), /secret|credential/i);
  assert.doesNotThrow(() => generationRequestHash({ ...base, context: { knownSecrets: ['story secret'] } }));
});
