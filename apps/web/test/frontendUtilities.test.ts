import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDate as formatEntityDate } from '../src/features/entities/model';
import { formatDate as formatSceneDate } from '../src/features/scenes/sceneWorkspaceModel';

test('invalid backend timestamps never crash an entity dossier or expose Invalid Date', () => {
  assert.doesNotThrow(() => formatEntityDate('invalid-date'));
  assert.equal(formatEntityDate('invalid-date'), '—');
  assert.equal(formatSceneDate('invalid-date'), '');
});
