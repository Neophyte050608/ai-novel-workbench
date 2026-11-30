import assert from 'node:assert/strict';
import test from 'node:test';
import { characterToRecord, locationToRecord, parseSubResourceInput, recordToWorldItemInput } from '../src/features/entities/adapters';
import { filterEntityRecords, isPersistedEntityId, type EntityRecord, type SubResourceConfig } from '../src/features/entities/model';
import { buildRelationshipInput, type BuildRelationshipInputArgs } from '../src/features/entities/relationships';
import type { Character, Location } from '../src/features/entities/types';

const character: Character = {
  id: 'char-1', projectId: 'p1', name: '沈砚', importance: 7, canonStatus: 'draft',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
};

const stateConfig: SubResourceConfig = {
  kind: 'locationStates', title: '地点状态', addLabel: '新增状态', parentIdName: 'locationId',
  titleField: 'lifecycleStatus', metaFields: [],
  fields: [
    { key: 'lifecycleStatus', label: '状态' }, { key: 'stateNote', label: '备注' },
    { key: 'isCurrent', label: '当前' }, { key: 'importance', label: '重要度' },
  ],
  requiredFields: ['lifecycleStatus'], booleanFields: ['isCurrent'], numberFields: ['importance'],
};

const relationshipArgs: BuildRelationshipInputArgs = {
  entityType: 'character', entityId: character.id, targetType: 'location', targetId: 'loc-1',
  direction: 'to_current', relationType: ' nearby ', description: ' observes ',
  startsAt: ' ', endsAt: ' dusk ', canonStatus: 'draft', strength: 50,
};

test('character adapter preserves editable fields and structured display text', () => {
  const result = characterToRecord({ ...character, role: 'protagonist', relationshipMap: { ally: '阿岚' } });
  assert.equal(result.name, '沈砚');
  assert.equal(result.fields.role, 'protagonist');
  assert.match(String(result.fields.relationshipMap), /阿岚/);
});

test('location fields prefer latest state values and fall back on null', () => {
  const location: Location = {
    ...character, id: 'loc-1', name: '潮汐塔', environment: '海风', accessRule: '开放', dangerLevel: '低',
  };
  const result = locationToRecord(location, {
    location, latestState: { environmentChanges: '暴风雨', accessRule: null, dangerLevel: '高', stateNote: '潮汐异常' },
  });
  assert.equal(result.fields.environment, '暴风雨');
  assert.equal(result.fields.accessRule, '开放');
  assert.equal(result.fields.dangerLevel, '高');
  assert.equal(result.fields.notes, '潮汐异常');
});

test('world item edit omits an unchanged legacy type but preserves explicit null on the wire', () => {
  const input = recordToWorldItemInput({ name: '潮汐历法', type: 'legacy', summary: null }, 'legacy');
  assert.deepEqual(JSON.parse(JSON.stringify(input)), { name: '潮汐历法', summary: null });
});

test('subresource create omits blank fields but retains false and coerces numeric strings', () => {
  const input = parseSubResourceInput({ lifecycleStatus: 'active', stateNote: '', isCurrent: false, importance: '7', ignored: true }, stateConfig, true);
  assert.deepEqual(input, { lifecycleStatus: 'active', isCurrent: false, importance: 7 });
});

test('subresource edit clears blank optional fields with null and omits blank required fields', () => {
  assert.deepEqual(parseSubResourceInput({ lifecycleStatus: '', stateNote: null, isCurrent: false }, stateConfig, false), {
    stateNote: null, isCurrent: false, importance: null,
  });
});

test('persisted IDs exclude empty IDs and local fixture prefixes', () => {
  assert.equal(isPersistedEntityId(' char-1 '), true);
  for (const id of [undefined, '', '  ', ' local-1', 'sample-1', 'placeholder-1', 'example-1']) {
    assert.equal(isPersistedEntityId(id), false, `expected ${JSON.stringify(id)} not to be persisted`);
  }
});

test('incoming relationships reverse the source and target types and IDs', () => {
  assert.deepEqual(buildRelationshipInput(relationshipArgs), {
    sourceType: 'location', sourceId: 'loc-1', targetType: 'character', targetId: 'char-1',
    relationType: 'nearby', direction: 'directed', description: 'observes', startsAt: undefined,
    endsAt: 'dusk', canonStatus: 'draft', isCurrent: true, strength: 50,
  });
});

test('bidirectional relationships keep the current entity as source', () => {
  const result = buildRelationshipInput({ ...relationshipArgs, direction: 'bidirectional' });
  assert.equal(result.sourceId, 'char-1');
  assert.equal(result.targetId, 'loc-1');
  assert.equal(result.direction, 'bidirectional');
});

test('dedicated relationships are rejected by the generic input builder in either direction', () => {
  for (const direction of ['from_current', 'to_current'] as const) {
    assert.throws(() => buildRelationshipInput({ ...relationshipArgs, direction, targetType: 'faction', targetId: 'fac-1' }), /势力成员/);
  }
});

test('record filtering combines search, type, raw status and the importance-7 boundary', () => {
  const base: EntityRecord = { id: 'match', name: '守塔人', type: 'person', status: 'draft', importance: 7, fields: { status: 'confirmed', role: 'Watchkeeper' } };
  const records = [
    base, { ...base, id: 'wrong-type', type: 'faction' }, { ...base, id: 'wrong-status', fields: { ...base.fields, status: 'draft' } },
    { ...base, id: 'low', importance: 6 }, { ...base, id: 'missing', importance: undefined },
    { ...base, id: 'wrong-query', fields: { status: 'confirmed', role: 'Sailor' } },
  ];
  const filter = { type: 'person', status: 'confirmed' };
  assert.deepEqual(filterEntityRecords(records, '  WATCHKEEPER ', { ...filter, importance: 'high' }).map(({ id }) => id), ['match']);
  assert.deepEqual(filterEntityRecords(records, '  WATCHKEEPER ', { ...filter, importance: 'normal' }).map(({ id }) => id), ['low', 'missing']);
});
