import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDate as formatEntityDate } from '../src/features/entities/model';
import { moduleConfigs } from '../src/features/entities/config';
import { itemsFromResponse } from '../src/shared/api/itemsFromResponse';

test('shared response parsing covers current array and envelope forms', () => {
  const records = [{ id: 'saved-sample' }];
  for (const input of [records, { items: records }, { data: records }, { data: { items: records } }]) {
    assert.deepEqual(itemsFromResponse(input), records);
  }
  for (const input of [null, undefined, false, { items: 'invalid' }]) {
    assert.deepEqual(itemsFromResponse(input), []);
  }
});

test('invalid backend timestamps never crash an entity dossier or expose Invalid Date', () => {
  assert.doesNotThrow(() => formatEntityDate('invalid-date'));
  assert.equal(formatEntityDate('invalid-date'), '—');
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
