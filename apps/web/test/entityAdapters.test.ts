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


test('all entity API exports preserve REST methods, payloads and full responses', async () => {
  const api = await import('../src/features/entities/api');
  const originalFetch = globalThis.fetch;
  const calls: { url: string; method: string; body: unknown }[] = [];
  const response = { id: 'persisted', nested: { unchanged: [null, 3] }, updatedAt: '2026-01-02' };
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined }); return new Response(JSON.stringify(response), { status: 200 }); };
  try {
    const input = { name: ' reviewed ', notes: null };
    const cases: [string, string, string, unknown[]][] = [
      ['listCharacters', '/api/projects/project/characters', 'GET', ['project']],
      ['createCharacter', '/api/projects/project/characters', 'POST', ['project', input]],
      ['updateCharacter', '/api/projects/project/characters/id', 'PATCH', ['project', 'id', input]],
      ['deleteCharacter', '/api/projects/project/characters/id', 'DELETE', ['project', 'id']],
      ['getCharacterProfile', '/api/projects/project/characters/id/profile', 'GET', ['project', 'id']],
      ['listCharacterStates', '/api/projects/project/characters/id/states', 'GET', ['project', 'id']],
      ['createCharacterState', '/api/projects/project/characters/id/states', 'POST', ['project', 'id', input]],
      ['updateCharacterState', '/api/projects/project/characters/id/states/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteCharacterState', '/api/projects/project/characters/id/states/id', 'DELETE', ['project', 'id', 'id']],
      ['listCharacterIdentities', '/api/projects/project/characters/id/identities', 'GET', ['project', 'id']],
      ['createCharacterIdentity', '/api/projects/project/characters/id/identities', 'POST', ['project', 'id', input]],
      ['updateCharacterIdentity', '/api/projects/project/characters/id/identities/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteCharacterIdentity', '/api/projects/project/characters/id/identities/id', 'DELETE', ['project', 'id', 'id']],
      ['listLocations', '/api/projects/project/locations', 'GET', ['project']],
      ['createLocation', '/api/projects/project/locations', 'POST', ['project', input]],
      ['updateLocation', '/api/projects/project/locations/id', 'PATCH', ['project', 'id', input]],
      ['deleteLocation', '/api/projects/project/locations/id', 'DELETE', ['project', 'id']],
      ['confirmLocation', '/api/projects/project/locations/id/confirm', 'POST', ['project', 'id']],
      ['archiveLocation', '/api/projects/project/locations/id/archive', 'POST', ['project', 'id']],
      ['getLocationProfile', '/api/projects/project/locations/id/profile', 'GET', ['project', 'id']],
      ['listLocationStates', '/api/projects/project/locations/id/states', 'GET', ['project', 'id']],
      ['createLocationState', '/api/projects/project/locations/id/states', 'POST', ['project', 'id', input]],
      ['updateLocationState', '/api/projects/project/locations/id/states/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteLocationState', '/api/projects/project/locations/id/states/id', 'DELETE', ['project', 'id', 'id']],
      ['listLocationRules', '/api/projects/project/locations/id/rules', 'GET', ['project', 'id']],
      ['createLocationRule', '/api/projects/project/locations/id/rules', 'POST', ['project', 'id', input]],
      ['updateLocationRule', '/api/projects/project/locations/id/rules/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteLocationRule', '/api/projects/project/locations/id/rules/id', 'DELETE', ['project', 'id', 'id']],
      ['listLocationFactions', '/api/projects/project/locations/id/factions', 'GET', ['project', 'id']],
      ['createLocationFaction', '/api/projects/project/locations/id/factions', 'POST', ['project', 'id', input]],
      ['updateLocationFaction', '/api/projects/project/locations/id/factions/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteLocationFaction', '/api/projects/project/locations/id/factions/id', 'DELETE', ['project', 'id', 'id']],
      ['listFactions', '/api/projects/project/factions', 'GET', ['project']],
      ['createFaction', '/api/projects/project/factions', 'POST', ['project', input]],
      ['updateFaction', '/api/projects/project/factions/id', 'PATCH', ['project', 'id', input]],
      ['deleteFaction', '/api/projects/project/factions/id', 'DELETE', ['project', 'id']],
      ['confirmFaction', '/api/projects/project/factions/id/confirm', 'POST', ['project', 'id']],
      ['archiveFaction', '/api/projects/project/factions/id/archive', 'POST', ['project', 'id']],
      ['getFactionProfile', '/api/projects/project/factions/id/profile', 'GET', ['project', 'id']],
      ['listFactionStates', '/api/projects/project/factions/id/states', 'GET', ['project', 'id']],
      ['createFactionState', '/api/projects/project/factions/id/states', 'POST', ['project', 'id', input]],
      ['updateFactionState', '/api/projects/project/factions/id/states/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteFactionState', '/api/projects/project/factions/id/states/id', 'DELETE', ['project', 'id', 'id']],
      ['listFactionMemberships', '/api/projects/project/factions/id/memberships', 'GET', ['project', 'id']],
      ['createFactionMembership', '/api/projects/project/factions/id/memberships', 'POST', ['project', 'id', input]],
      ['updateFactionMembership', '/api/projects/project/factions/id/memberships/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteFactionMembership', '/api/projects/project/factions/id/memberships/id', 'DELETE', ['project', 'id', 'id']],
      ['listFactionRelations', '/api/projects/project/factions/id/relations', 'GET', ['project', 'id']],
      ['createFactionRelation', '/api/projects/project/factions/id/relations', 'POST', ['project', 'id', input]],
      ['updateFactionRelation', '/api/projects/project/factions/id/relations/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteFactionRelation', '/api/projects/project/factions/id/relations/id', 'DELETE', ['project', 'id', 'id']],
      ['listFactionRules', '/api/projects/project/factions/id/rules', 'GET', ['project', 'id']],
      ['createFactionRule', '/api/projects/project/factions/id/rules', 'POST', ['project', 'id', input]],
      ['updateFactionRule', '/api/projects/project/factions/id/rules/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteFactionRule', '/api/projects/project/factions/id/rules/id', 'DELETE', ['project', 'id', 'id']],
      ['listSpecies', '/api/projects/project/species', 'GET', ['project']],
      ['createSpecies', '/api/projects/project/species', 'POST', ['project', input]],
      ['updateSpecies', '/api/projects/project/species/id', 'PATCH', ['project', 'id', input]],
      ['deleteSpecies', '/api/projects/project/species/id', 'DELETE', ['project', 'id']],
      ['confirmSpecies', '/api/projects/project/species/id/confirm', 'POST', ['project', 'id']],
      ['archiveSpecies', '/api/projects/project/species/id/archive', 'POST', ['project', 'id']],
      ['getSpeciesProfile', '/api/projects/project/species/id/profile', 'GET', ['project', 'id']],
      ['listSpeciesTraits', '/api/projects/project/species/id/traits', 'GET', ['project', 'id']],
      ['createSpeciesTrait', '/api/projects/project/species/id/traits', 'POST', ['project', 'id', input]],
      ['updateSpeciesTrait', '/api/projects/project/species/id/traits/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteSpeciesTrait', '/api/projects/project/species/id/traits/id', 'DELETE', ['project', 'id', 'id']],
      ['listSpeciesAbilities', '/api/projects/project/species/id/abilities', 'GET', ['project', 'id']],
      ['createSpeciesAbility', '/api/projects/project/species/id/abilities', 'POST', ['project', 'id', input]],
      ['updateSpeciesAbility', '/api/projects/project/species/id/abilities/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteSpeciesAbility', '/api/projects/project/species/id/abilities/id', 'DELETE', ['project', 'id', 'id']],
      ['listSpeciesRules', '/api/projects/project/species/id/rules', 'GET', ['project', 'id']],
      ['createSpeciesRule', '/api/projects/project/species/id/rules', 'POST', ['project', 'id', input]],
      ['updateSpeciesRule', '/api/projects/project/species/id/rules/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteSpeciesRule', '/api/projects/project/species/id/rules/id', 'DELETE', ['project', 'id', 'id']],
      ['listStoryItems', '/api/projects/project/story-items', 'GET', ['project']],
      ['createStoryItem', '/api/projects/project/story-items', 'POST', ['project', input]],
      ['updateStoryItem', '/api/projects/project/story-items/id', 'PATCH', ['project', 'id', input]],
      ['deleteStoryItem', '/api/projects/project/story-items/id', 'DELETE', ['project', 'id']],
      ['confirmStoryItem', '/api/projects/project/story-items/id/confirm', 'POST', ['project', 'id']],
      ['archiveStoryItem', '/api/projects/project/story-items/id/archive', 'POST', ['project', 'id']],
      ['getStoryItemProfile', '/api/projects/project/story-items/id/profile', 'GET', ['project', 'id']],
      ['listStoryItemStates', '/api/projects/project/story-items/id/states', 'GET', ['project', 'id']],
      ['createStoryItemState', '/api/projects/project/story-items/id/states', 'POST', ['project', 'id', input]],
      ['updateStoryItemState', '/api/projects/project/story-items/id/states/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteStoryItemState', '/api/projects/project/story-items/id/states/id', 'DELETE', ['project', 'id', 'id']],
      ['listStoryItemRules', '/api/projects/project/story-items/id/rules', 'GET', ['project', 'id']],
      ['createStoryItemRule', '/api/projects/project/story-items/id/rules', 'POST', ['project', 'id', input]],
      ['updateStoryItemRule', '/api/projects/project/story-items/id/rules/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteStoryItemRule', '/api/projects/project/story-items/id/rules/id', 'DELETE', ['project', 'id', 'id']],
      ['listAbilities', '/api/projects/project/abilities', 'GET', ['project']],
      ['createAbility', '/api/projects/project/abilities', 'POST', ['project', input]],
      ['updateAbility', '/api/projects/project/abilities/id', 'PATCH', ['project', 'id', input]],
      ['deleteAbility', '/api/projects/project/abilities/id', 'DELETE', ['project', 'id']],
      ['confirmAbility', '/api/projects/project/abilities/id/confirm', 'POST', ['project', 'id']],
      ['archiveAbility', '/api/projects/project/abilities/id/archive', 'POST', ['project', 'id']],
      ['getAbilityProfile', '/api/projects/project/abilities/id/profile', 'GET', ['project', 'id']],
      ['listAbilityRules', '/api/projects/project/abilities/id/rules', 'GET', ['project', 'id']],
      ['createAbilityRule', '/api/projects/project/abilities/id/rules', 'POST', ['project', 'id', input]],
      ['updateAbilityRule', '/api/projects/project/abilities/id/rules/id', 'PATCH', ['project', 'id', 'id', input]],
      ['deleteAbilityRule', '/api/projects/project/abilities/id/rules/id', 'DELETE', ['project', 'id', 'id']],
      ['createRelationship', '/api/projects/project/relationships', 'POST', ['project', input]],
      ['getRelationship', '/api/projects/project/relationships/id', 'GET', ['project', 'id']],
      ['updateRelationship', '/api/projects/project/relationships/id', 'PATCH', ['project', 'id', input]],
      ['deleteRelationship', '/api/projects/project/relationships/id', 'DELETE', ['project', 'id']],
      ['confirmRelationship', '/api/projects/project/relationships/id/confirm', 'POST', ['project', 'id']],
      ['archiveRelationship', '/api/projects/project/relationships/id/archive', 'POST', ['project', 'id']],
      ['listWorldItems', '/api/projects/project/world-items', 'GET', ['project']],
      ['createWorldItem', '/api/projects/project/world-items', 'POST', ['project', input]],
      ['updateWorldItem', '/api/projects/project/world-items/id', 'PATCH', ['project', 'id', input]],
      ['deleteWorldItem', '/api/projects/project/world-items/id', 'DELETE', ['project', 'id']],
      ['confirmWorldItem', '/api/projects/project/world-items/id/confirm', 'POST', ['project', 'id']],
      ['archiveWorldItem', '/api/projects/project/world-items/id/archive', 'POST', ['project', 'id']],
      ['listWorldRules', '/api/projects/project/world-rules', 'GET', ['project']],
      ['createWorldRule', '/api/projects/project/world-rules', 'POST', ['project', input]],
      ['updateWorldRule', '/api/projects/project/world-rules/id', 'PATCH', ['project', 'id', input]],
      ['deleteWorldRule', '/api/projects/project/world-rules/id', 'DELETE', ['project', 'id']],
      ['confirmWorldRule', '/api/projects/project/world-rules/id/confirm', 'POST', ['project', 'id']],
      ['archiveWorldRule', '/api/projects/project/world-rules/id/archive', 'POST', ['project', 'id']],
      ['getWorldRuleProfile', '/api/projects/project/world-rules/id/profile', 'GET', ['project', 'id']],
    ];
    for (const [name, url, method, args] of cases) {
      const invoke = api[name as keyof typeof api] as (...values: unknown[]) => Promise<unknown>;
      assert.deepEqual(await invoke(...args), response, name);
      assert.deepEqual(calls.at(-1), { url, method, body: args.includes(input) ? input : method === 'POST' ? {} : undefined }, name);
    }
    await api.listRelationships('project', { keyword: ' 雾港 ', page: 2 });
    assert.equal(calls.at(-1)?.url, '/api/projects/project/relationships?keyword=+%E9%9B%BE%E6%B8%AF+&page=2');
  } finally { globalThis.fetch = originalFetch; }
});

test('entity effects keep pagination, partial clears, unchanged parents and API errors', async () => {
  const effects = await import('../src/features/entities/entityRecordEffects');
  const originalFetch = globalThis.fetch;
  const calls: { url: string; body: Record<string, unknown> | undefined }[] = [];
  const row = { ...character, id: 'persisted', parentId: 'parent', name: '地点' };
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const response = init?.method ? row : { items: [row, { ...row, id: 'local-hidden' }], total: 2 };
    return new Response(JSON.stringify(response), { status: 200 });
  };
  try {
    assert.deepEqual((await effects.loadEntityRecords('p1', 'factions')).map(item => item.id), ['persisted']);
    const selected = locationToRecord(row);
    await effects.saveEntityRecord('p1', 'locations', selected, { name: '地点', parentId: 'parent' });
    assert.equal('parentId' in (calls.at(-1)?.body ?? {}), false);
    await effects.saveLocationFields('p1', 'locations', selected, { summary: '' });
    assert.deepEqual(calls.at(-1)?.body, { summary: null });
    await effects.saveEntityFields('p1', 'factions', factionToRecord(row), { goal: ' ' });
    assert.deepEqual(calls.at(-1)?.body, { goal: null });
    const requests = calls.length;
    assert.equal(await effects.loadEntityProfileRecord('p1', 'locations', 'persisted'), undefined);
    assert.equal(await effects.loadEntityProfileRecord('p1', 'factions', 'local-new'), undefined);
    assert.equal(calls.length, requests);
    globalThis.fetch = async () => new Response(JSON.stringify({ success: false, error: { message: '字段不可写' } }), { status: 400 });
    await assert.rejects(effects.saveLocationFields('p1', 'locations', selected, { summary: 'value' }), { message: '字段不可写' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('sub-resource effects preserve physical delete endpoints and local response fallback', async () => {
  const effects = await import('../src/features/entities/subResourceEffects');
  const originalFetch = globalThis.fetch;
  const calls: { url: string; method: string; body: unknown }[] = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const row = { id: 'local-server', lifecycleStatus: 'active' };
    return new Response(JSON.stringify(init?.method ? row : [row, { ...row, id: 'persisted' }]), { status: 200 });
  };
  try {
    const rows = await effects.listSubResources('p1', 'parent', stateConfig);
    assert.deepEqual(rows.map(row => row.id), ['persisted']);
    const saved = await effects.saveSubResource('p1', 'parent', stateConfig, undefined, { lifecycleStatus: 'active' });
    assert.equal(saved.title, stateConfig.title);
    assert.deepEqual(saved.fields, { id: 'local-server', lifecycleStatus: 'active' });
    await effects.saveSubResource('p1', 'parent', stateConfig, { id: 'persisted', title: 'old', fields: {} }, { lifecycleStatus: 'active', stateNote: '' });
    assert.deepEqual(calls.at(-1), { url: '/api/projects/p1/locations/parent/states/persisted', method: 'PATCH', body: { lifecycleStatus: 'active', stateNote: null, isCurrent: null, importance: null } });
    await effects.deleteSubResource('p1', 'parent', stateConfig, 'persisted');
    assert.equal(calls.at(-1)?.method, 'DELETE');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
