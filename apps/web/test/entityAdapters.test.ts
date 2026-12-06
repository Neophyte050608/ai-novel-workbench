import assert from 'node:assert/strict';
import test from 'node:test';
import { abilityToRecord, characterToRecord, factionToRecord, locationToRecord, parseSubResourceInput, recordToAbilityInput, recordToFactionInput, recordToLocationInput, recordToSpeciesInput, recordToStoryItemInput, recordToWorldItemInput, recordToWorldRuleInput, speciesToRecord, storyItemToRecord, worldItemToRecord, worldRuleToRecord } from '../src/features/entities/adapters';
import { filterEntityRecords, isPersistedEntityId, type EntityRecord, type SubResourceConfig } from '../src/features/entities/model';
import { buildRelationshipInput, type BuildRelationshipInputArgs } from '../src/features/entities/relationships';
import type { Ability, Character, Faction, Location, Species, StoryItem, WorldItem, WorldRule } from '../src/features/entities/types';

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

test('location profiles keep base settings editable without promoting chapter state', () => {
  const location: Location = {
    ...character, id: 'loc-1', name: '潮汐塔', aliases: ['钟塔'], environment: '海风', accessRule: '开放', dangerLevel: '低',
  };
  const result = locationToRecord(location, {
    location, latestState: { environmentChanges: '暴风雨', accessRule: null, dangerLevel: '高', stateNote: '潮汐异常' },
  });
  assert.deepEqual(result.fields.aliases, ['钟塔']);
  assert.equal(result.fields.environment, '海风');
  assert.equal(result.fields.accessRule, '开放');
  assert.equal(recordToLocationInput(result.fields).dangerLevel, '低');
});

test('location search matches aliases and combines the map filters without matching description text', () => {
  const location = (id: string, extra: Partial<Location>) => locationToRecord({
    ...character, id, name: id, ...extra,
  });
  const records = [
    location('潮汐塔', { aliases: ['钟塔'], dangerLevel: 'extreme', visibility: 'secret' }),
    location('雾港', { description: '通往钟塔', dangerLevel: '高', visibility: '隐藏' }),
    location('钟塔外庭', { dangerLevel: 'high', visibility: '公开' }),
    location('钟塔地窖', { dangerLevel: 'high', visibility: 'hidden_from_reader', canonStatus: 'confirmed' }),
  ];
  const result = filterEntityRecords(records, ' 钟塔 ', { highDanger: true, nonPublic: true, canonStatus: 'draft' }, 'locations');
  assert.deepEqual(result.map(({ id }) => id), ['潮汐塔']);
});

test('location edits can move the record to the top level and clear its aliases', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(recordToLocationInput({ name: ' 潮汐塔 ', parentId: 'local-location-root', aliases: [] }))), {
    name: '潮汐塔', parentId: null, aliases: [],
  });
  assert.deepEqual(JSON.parse(JSON.stringify(recordToLocationInput({ name: '潮汐塔', parentId: ' 雾港 ', aliases: '钟塔，旧塔' }))), {
    name: '潮汐塔', parentId: '雾港', aliases: ['钟塔', '旧塔'],
  });
});

test('all generic entity adapters expose API canonStatus as read-only fields without replacing business status', () => {
  const base = { projectId: 'p1', importance: 4, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' };
  const rows = [
    locationToRecord({ ...base, id: 'loc-canon', name: '潮汐塔', canonStatus: 'confirmed', lifecycleStatus: 'active' } satisfies Location),
    factionToRecord({ ...base, id: 'fac-canon', name: '潮汐会', canonStatus: 'archived', status: 'active' } satisfies Faction),
    speciesToRecord({ ...base, id: 'spe-canon', name: '潮民', canonStatus: 'draft', status: 'rare' } satisfies Species),
    storyItemToRecord({ ...base, id: 'item-canon', name: '潮汐铃', canonStatus: 'confirmed', itemType: 'artifact', lifecycleStatus: 'hidden' } satisfies StoryItem),
    abilityToRecord({ ...base, id: 'ability-canon', name: '听潮', canonStatus: 'archived', abilityType: 'sense', visibility: 'private' } satisfies Ability),
    worldRuleToRecord({ ...base, id: 'rule-canon', title: '潮汐律', canonStatus: 'confirmed', status: 'active' } satisfies WorldRule),
    worldItemToRecord({ ...base, id: 'world-canon', name: '潮汐历法', canonStatus: 'draft', type: 'system', visibility: 'public' } satisfies WorldItem),
  ];

  assert.deepEqual(rows.map((row) => row.fields.canonStatus), ['confirmed', 'archived', 'draft', 'confirmed', 'archived', 'confirmed', 'draft']);
  assert.equal(rows[0].fields.lifecycleStatus, 'active');
  assert.equal(rows[1].fields.status, 'active');
  assert.equal(rows[2].fields.status, 'rare');
  assert.equal(rows[3].fields.lifecycleStatus, 'hidden');
  assert.equal(rows[4].fields.visibility, 'private');
  assert.equal(rows[5].fields.status, 'active');
  assert.equal(rows[6].fields.visibility, 'public');
});

test('read-only canonStatus added to entity fields is omitted from generic save payloads', () => {
  const values = { name: '潮汐塔', title: '潮汐律', canonStatus: 'confirmed', locationType: 'city', status: 'active', lifecycleStatus: 'hidden', visibility: 'private', type: 'system' };
  for (const input of [
    recordToLocationInput(values),
    recordToFactionInput(values),
    recordToSpeciesInput(values),
    recordToStoryItemInput(values),
    recordToAbilityInput(values),
    recordToWorldRuleInput(values),
    recordToWorldItemInput(values, 'system'),
  ]) {
    assert.equal('canonStatus' in input, false, JSON.stringify(input));
  }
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

test('persisted IDs include seeded records and exclude empty IDs and local placeholder prefixes', () => {
  assert.equal(isPersistedEntityId(' char-1 '), true);
  assert.equal(isPersistedEntityId('sample-fog-harbor-character-linyan'), true);
  for (const id of [undefined, '', '  ', ' local-1', 'placeholder-1', 'example-1']) {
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
test('faction stage enrichment never replaces writable base goals, resources or status', () => {
  const faction = { id: 'f', projectId: 'p', name: '夜巡司', status: 'active', goal: '守护城池', resources: '城门守卫',
    parentId: 'parent', aliases: ['巡司'], orderIndex: 2, canonStatus: 'confirmed', importance: 8, createdAt: '', updatedAt: '' } as Faction;
  const state = { id: 'state', status: 'divided', goal: '封锁内城', resourceState: '伤亡过半', stage: '雾夜' };
  const record = factionToRecord(faction, { faction, latestState: state });
  assert.equal(record.fields.goal, faction.goal);
  assert.equal(record.fields.status, faction.status);
  assert.equal(record.fields.resources, faction.resources);
  assert.deepEqual(record.fields.latestState, state);
  const input = recordToFactionInput({ ...record.fields, parentId: null });
  assert.equal(input.parentId, null);
  assert.deepEqual(input.aliases, ['巡司']);
  assert.equal(input.orderIndex, 2);
  assert.equal('latestState' in input, false);
});
