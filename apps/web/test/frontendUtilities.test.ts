import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDate as formatEntityDate } from '../src/features/entities/model';
import { formatDate as formatSceneDate } from '../src/features/scenes/sceneWorkspaceModel';
import { moduleConfigs } from '../src/features/entities/config';

test('invalid backend timestamps never crash an entity dossier or expose Invalid Date', () => {
  assert.doesNotThrow(() => formatEntityDate('invalid-date'));
  assert.equal(formatEntityDate('invalid-date'), '—');
  assert.equal(formatSceneDate('invalid-date'), '');
});

test('every entity field displays a translated label instead of its translation key', () => {
  for (const config of Object.values(moduleConfigs)) {
    for (const group of config.groups) {
      for (const field of group.fields) {
        assert.ok(!field.label.startsWith('modules.fields.'), `${config.kind}.${field.key}: ${field.label}`);
      }
    }
  }
});
