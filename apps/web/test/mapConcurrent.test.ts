import assert from 'node:assert/strict';
import test from 'node:test';
import { mapConcurrent } from '../src/shared/async/mapConcurrent';

test('limits active work and preserves input order', async () => {
  let active = 0;
  let peak = 0;
  const output = await mapConcurrent([0, 1, 2, 3, 4, 5, 6], 2, async (value) => {
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setTimeout(resolve, value === 0 ? 15 : 1));
    active--;
    return value * 2;
  });
  assert.equal(peak, 2);
  assert.deepEqual(output, [0, 2, 4, 6, 8, 10, 12]);
});

test('cancelling a read stops queued work and rejects incomplete results', async () => {
  const calls: number[] = [];
  let cancelled = false;
  const result = await mapConcurrent([1, 2, 3, 4], 1, async (value) => {
    calls.push(value);
    cancelled = true;
    return value;
  }, () => cancelled);
  assert.equal(result, null);
  assert.deepEqual(calls, [1]);
});

test('a failed read stops queued work and preserves its error', async () => {
  const calls: number[] = [];
  await assert.rejects(mapConcurrent([1, 2, 3], 1, async (value) => {
    calls.push(value);
    throw new Error('read failed');
  }), /read failed/);
  assert.deepEqual(calls, [1]);
});
