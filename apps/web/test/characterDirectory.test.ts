import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { characterToRecord } from '../src/features/entities/adapters';
import { filterEntityRecords, groupByImportanceTier, isEmptyFilter, sortRoster, type EntityRecord } from '../src/features/entities/model';
import type { Character } from '../src/features/entities/types';
const character = (id: string, canonStatus: string) => characterToRecord({ id, name: id, projectId: 'p', lifeStatus: 'alive', canonStatus, importance: 7, createdAt: '', updatedAt: '' } as Character);
test('character directory separates canon filtering from life state', () => {
  const rows = [character('a', 'draft'), character('b', 'confirmed')];
  assert.equal(rows[0].fields.canonStatus, 'draft');
  assert.deepEqual(filterEntityRecords(rows, '', { canonStatus: 'confirmed', status: 'alive' }).map(r => r.id), ['b']);
  assert.equal(isEmptyFilter({ canonStatus: 'draft' }), false);
});
test('character workspace exposes roster without Semi Pagination and keeps dedicated identity/state sections', () => {
  const source = readFileSync(new URL('../src/features/entities/EntityModule.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /<Pagination/);
  assert.match(source, /CharacterRoster/);
  assert.match(source, /setDetailTab\('identities'\)/);
  assert.match(source, /setDetailTab\('states'\)/);
  assert.match(source, /onOpenRelationships/);
  assert.doesNotMatch(source, /金线表示羁绊/);
});
test('character blank fields delegate the collapsed missing summary to EmptyFieldsFold without changing edit forms', () => {
  const source = readFileSync(new URL('../src/features/entities/GroupedFields.tsx', import.meta.url), 'utf8');
  assert.match(source, /collapseEmpty/);
  assert.match(source, /EmptyFieldsFold/);
  assert.match(source, /<EmptyFieldsFold labels=\{missing\.map\(field => field\.label\)\}/);
  assert.match(source, /ReadingField/);
});

test('generic entity dossiers use flat roster sorting and paper bands', () => {
  const moduleSource = readFileSync(new URL('../src/features/entities/EntityModule.tsx', import.meta.url), 'utf8');
  const rosterSource = readFileSync(new URL('../src/features/entities/CharacterRoster.tsx', import.meta.url), 'utf8');
  const cssSource = readFileSync(new URL('../src/features/entities/characterDirectory.css', import.meta.url), 'utf8');
  assert.match(moduleSource, /GenericEntityRoster/);
  assert.match(moduleSource, /entityGlyph\(config\.kind\)/);
  assert.match(moduleSource, /spirit-entity-band--\$\{config\.kind\}/);
  assert.match(rosterSource, /sortRoster\(records, sort\)/);
  assert.match(rosterSource, /summaryPreview/);
  assert.match(cssSource, /spirit-entity-band--locations/);
  assert.match(cssSource, /spirit-entity-band--rules/);
  assert.match(cssSource, /spirit-entity-band--storyItems/);
  assert.match(cssSource, /spirit-entity-band--abilities/);
});

test('read-only canon display never becomes a character edit payload', async () => {
  const { recordToCharacterInput } = await import('../src/features/entities/adapters');
  const input = recordToCharacterInput({ name: '人物', canonStatus: 'confirmed', lifeStatus: 'alive' });
  assert.equal('canonStatus' in input, false);
  assert.equal(input.lifeStatus, 'alive');
});

function rosterRecord(name: string, importance: number | null | undefined, updatedAt?: string): EntityRecord {
  return { id: `${name}-${importance ?? 'none'}`, name, importance: importance ?? undefined, updatedAt, fields: { name, importance } };
}

test('groupByImportanceTier maps boundary importance values and omits empty tiers', () => {
  const rows = [
    rosterRecord('零', 0),
    rosterRecord('一', 1),
    rosterRecord('四', 4),
    rosterRecord('五', 5),
    rosterRecord('七', 7),
    rosterRecord('八', 8),
    rosterRecord('十', 10),
    rosterRecord('空', null),
    rosterRecord('十一', 11),
  ];
  assert.deepEqual(groupByImportanceTier(rows).map(group => ({ key: group.tier.key, names: group.records.map(row => row.name) })), [
    { key: 'core', names: ['八', '十', '十一'] },
    { key: 'major', names: ['五', '七'] },
    { key: 'minor', names: ['一', '四'] },
    { key: 'extra', names: ['零', '空'] },
  ]);
});

test('sortRoster orders by importance descending and name for ties', () => {
  const rows = [rosterRecord('乙', 6), rosterRecord('甲', 6), rosterRecord('丙', 9), rosterRecord('丁', undefined)];
  assert.deepEqual(sortRoster(rows, 'importance').map(row => row.name), ['丙', '甲', '乙', '丁']);
});

test('sortRoster orders by name ascending using Chinese locale', () => {
  const rows = [rosterRecord('张三', 1), rosterRecord('阿月', 9), rosterRecord('李四', 5)];
  assert.deepEqual(sortRoster(rows, 'name').map(row => row.name), ['阿月', '李四', '张三']);
});

test('sortRoster orders by updatedAt descending and puts empty values last', () => {
  const rows = [
    rosterRecord('无日期', 9),
    rosterRecord('旧', 9, '2024-01-01T00:00:00.000Z'),
    rosterRecord('新', 1, '2024-03-01T00:00:00.000Z'),
    rosterRecord('空字串', 1, ''),
  ];
  assert.deepEqual(sortRoster(rows, 'updated').map(row => row.name), ['新', '旧', '无日期', '空字串']);
});
