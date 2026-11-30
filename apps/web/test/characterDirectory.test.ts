import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { characterToRecord } from '../src/features/entities/adapters';
import { filterEntityRecords, isEmptyFilter } from '../src/features/entities/model';
import type { Character } from '../src/features/entities/types';
const character = (id: string, canonStatus: string) => characterToRecord({ id, name: id, projectId: 'p', lifeStatus: 'alive', canonStatus, importance: 7, createdAt: '', updatedAt: '' } as Character);
test('character directory separates canon filtering from life state', () => {
  const rows = [character('a', 'draft'), character('b', 'confirmed')];
  assert.equal(rows[0].fields.canonStatus, 'draft');
  assert.deepEqual(filterEntityRecords(rows, '', { canonStatus: 'confirmed', status: 'alive' }).map(r => r.id), ['b']);
  assert.equal(isEmptyFilter({ canonStatus: 'draft' }), false);
});
test('character workspace exposes paged directory and dedicated identity/state sections', () => {
  const source = readFileSync(new URL('../src/features/entities/EntityModule.tsx', import.meta.url), 'utf8');
  assert.match(source, /<Pagination/);
  assert.match(source, /setDetailTab\('identities'\)/);
  assert.match(source, /setDetailTab\('states'\)/);
  assert.match(source, /onOpenRelationships/);
  assert.doesNotMatch(source, /金线表示羁绊/);
});
test('character blank fields are folded without changing edit forms', () => {
  const source = readFileSync(new URL('../src/features/entities/GroupedFields.tsx', import.meta.url), 'utf8');
  assert.match(source, /collapseEmpty/);
  assert.match(source, /<details/);
});

test('read-only canon display never becomes a character edit payload', async () => {
  const { recordToCharacterInput } = await import('../src/features/entities/adapters');
  const input = recordToCharacterInput({ name: '人物', canonStatus: 'confirmed', lifeStatus: 'alive' });
  assert.equal('canonStatus' in input, false);
  assert.equal(input.lifeStatus, 'alive');
});

test('directory page bounds clamp after filtering and preserve all records across pages', async () => {
  const model = await import('../src/features/entities/model');
  assert.equal(typeof model.entityDirectoryPage, 'function');
  const rows = Array.from({ length: 23 }, (_, i) => character(String(i), 'draft'));
  const pages = [1, 2, 3].map(page => model.entityDirectoryPage(rows, page));
  assert.deepEqual(pages.map(page => page.items.length), [10, 10, 3]);
  assert.equal(new Set(pages.flatMap(page => page.items.map(row => row.id))).size, 23);
  assert.equal(model.entityDirectoryPage(rows.slice(0, 2), 3).page, 1);
  assert.deepEqual(model.entityDirectoryPage([], 5), { page: 1, items: [] });
});
