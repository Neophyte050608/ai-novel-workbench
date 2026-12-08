import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NotFoundException } from '@nestjs/common';
import { createRecord, updateRecord, ensureParent, editedFieldStatus, createChild, updateChild, normalizeEntityData, ensureActiveProject, ensureRelation, getActive, listScoped, normalizeStrings, validateEntityWrite, writeScoped } from './entity-crud.helpers';

test('getActive checks the parent before reading and preserves the scoped query and full row', async () => {
  const calls: string[] = [];
  const where = { id: 'state', projectId: 'project', characterId: 'parent' };
  const row = { ...where, knownSecrets: { secret: ['one'] }, createdAt: new Date() };
  const result = await getActive({
    async findFirst(args: { where: typeof where }) {
      calls.push('read');
      assert.deepEqual(args, { where });
      return row;
    },
  }, where, 'missing state', async () => { calls.push('parent'); });
  assert.equal(result, row);
  assert.deepEqual(calls, ['parent', 'read']);
});

test('getActive preserves a missing resource error and never reads after a parent failure', async () => {
  let reads = 0;
  const delegate = { async findFirst() { reads++; return null; } };
  await assert.rejects(getActive(delegate, { projectId: 'other', deletedAt: null }, 'original 404'),
    (error: unknown) => error instanceof NotFoundException && error.message === 'original 404');
  await assert.rejects(getActive(delegate, {}, 'child', async () => { throw new Error('parent'); }), /parent/);
  assert.equal(reads, 1);
});

test('listScoped forwards soft deletion, canon and original order without adding fields to children', async () => {
  for (const query of [
    { where: { projectId: 'p', deletedAt: null, canonStatus: 'confirmed' }, orderBy: [{ createdAt: 'asc' }], take: 3 },
    { where: { projectId: 'p', factionId: 'f' }, orderBy: [{ orderIndex: 'asc' }] },
  ]) {
    const rows = [{ id: 'one' }];
    assert.equal(await listScoped({ async findMany(args: typeof query) { assert.deepEqual(args, query); return rows; } }, query), rows);
  }
});

test('writeScoped checks ownership before each write and propagates failures without writing', async () => {
  const calls: string[] = [];
  for (const data of [{ deletedAt: new Date() }, { canonStatus: 'confirmed' }, { canonStatus: 'archived' }]) {
    const saved = await writeScoped(async () => { calls.push('check'); }, async () => { calls.push('write'); return data; });
    assert.equal(saved, data);
  }
  await assert.rejects(writeScoped(async () => { throw new NotFoundException('parent'); },
    async () => { calls.push('unexpected'); }), /parent/);
  assert.deepEqual(calls, ['check', 'write', 'check', 'write', 'check', 'write']);
});

test('validation retains the writable-field, empty-body, required and integer errors', () => {
  const cases: [object, boolean, string][] = [
    [{ canonStatus: 'confirmed' }, false, 'field canonStatus is not writable'],
    [{}, true, 'request body cannot be empty'],
    [{ name: ' ' }, false, 'name is required'],
    [{ name: null }, true, 'name cannot be empty'],
    [{ name: 'one', importance: -1 }, false, 'importance must be a non-negative integer'],
  ];
  for (const [dto, update, message] of cases) {
    assert.throws(() => validateEntityWrite(dto, 'ability', update, 'name', ['importance']), { message });
  }
  const data = { name: ' one ', summary: null, omitted: undefined, json: { text: ' keep ' } };
  assert.deepEqual(normalizeStrings(data, ['name', 'summary']), { ...data, name: 'one' });
  assert.equal(data.name, ' one ');
});

test('relation checks trim IDs, filter deleted foreign rows and do not query cleared values', async () => {
  let reads = 0;
  const delegate = {
    async findFirst(args: { where: { id: string; projectId: string; deletedAt: null }; select: { id: true } }) {
      reads++;
      assert.deepEqual(args, { where: { id: 'rule', projectId: 'p', deletedAt: null }, select: { id: true } });
      return null;
    },
  };
  await ensureRelation(delegate, 'p', undefined, 'worldRuleId');
  await ensureRelation(delegate, 'p', null, 'worldRuleId');
  await assert.rejects(ensureRelation(delegate, 'p', ' ', 'worldRuleId'), { message: 'worldRuleId cannot be empty' });
  await assert.rejects(ensureRelation(delegate, 'p', ' rule ', 'worldRuleId'), { message: 'worldRuleId must belong to the project' });
  assert.equal(reads, 1);
  await assert.rejects(ensureActiveProject({ async findFirst(args) {
    assert.deepEqual(args, { where: { id: 'p', deletedAt: null }, select: { id: true } });
    return null;
  } }, 'p'), { message: 'Project p not found' });
});

test('child writes validate before sequential ownership checks and keep State/Rule model differences', async () => {
  const events: string[] = [];
  const checks = [
    async () => { events.push('parent'); },
    async () => { events.push('relation'); },
  ];
  const state = await createChild({ async create({ data }) {
    events.push('write');
    return data;
  } }, { chapterId: ' chapter ', stage: ' earlier ', orderIndex: 0 }, { projectId: 'p', characterId: 'c' }, 'characterState', checks);
  assert.deepEqual(state, { chapterId: ' chapter ', stage: 'earlier', orderIndex: 0, projectId: 'p', characterId: 'c' });
  assert.deepEqual(events, ['parent', 'relation', 'write']);
  const rule = await updateChild({ async update(args) {
    events.push('update');
    assert.deepEqual(args.where, { id: 'r' });
    return args.data;
  } }, 'r', { notes: null, isPrimary: false, worldRuleId: ' rule ' }, 'rule', checks);
  assert.deepEqual(rule, { notes: null, isPrimary: false, worldRuleId: 'rule' });
  await assert.rejects(createChild({ async create() {
    events.push('unexpected');
    return {};
  } }, { worldRuleId: ' ', orderIndex: -1 }, { projectId: 'p', locationId: 'l' }, 'rule', checks),
  { message: 'worldRuleId is required' });
  assert.deepEqual(events, ['parent', 'relation', 'write', 'parent', 'relation', 'update']);
  assert.deepEqual(normalizeEntityData({ name: ' one ', aliases: [' keep '], summary: null }, 'ability'),
    { name: 'one', aliases: [' keep '], summary: null });
});

test('parent checks retain self, ownership and ancestor-cycle errors and fieldStatus clears only edited text', async () => {
  const queries: unknown[] = [];
  const delegate = {
    async findFirst(args: { where: { id: string; projectId: string; deletedAt: null }; select: { id: true; parentId?: true } }) {
      queries.push(args);
      return args.where.id === 'missing' ? null : { id: args.where.id, parentId: 'self' };
    },
  };
  await ensureParent(delegate, 'p', null, 'location', 'self');
  await assert.rejects(ensureParent(delegate, 'p', ' ', 'location', 'self'), { message: 'parentId cannot be empty' });
  await assert.rejects(ensureParent(delegate, 'p', ' self ', 'location', 'self'), { message: 'parentId cannot be the location itself' });
  await assert.rejects(ensureParent(delegate, 'p', 'missing', 'location', 'self'), { message: 'parentId must belong to the project' });
  await assert.rejects(ensureParent(delegate, 'p', ' parent ', 'location', 'self'), { message: 'parentId would create an ancestor cycle' });
  assert.deepEqual(queries, [
    { where: { id: 'missing', projectId: 'p', deletedAt: null }, select: { id: true } },
    { where: { id: 'parent', projectId: 'p', deletedAt: null }, select: { id: true } },
    { where: { id: 'parent', projectId: 'p', deletedAt: null }, select: { id: true, parentId: true } },
  ]);
  const existing = { name: 'unknown', summary: 'unknown', appearance: 'unknown', importance: 'unknown' };
  assert.deepEqual(editedFieldStatus(existing, { name: 'known', summary: ' ', appearance: null, importance: 2 }),
    { summary: 'unknown', appearance: 'unknown', importance: 'unknown' });
  assert.equal(existing.name, 'unknown');
});

test('record writes defer explicit domain data until ordered checks and keep full results', async () => {
  const events: string[] = [];
  const checks = [async () => { events.push('project'); }, async () => { events.push('parent'); }];
  const result = { id: 'record', nested: { keep: [null, false] }, createdAt: new Date() };
  const dto = { name: ' reviewed ', aliases: [' alias '], summary: null };
  const created = await createRecord({ async create({ data }) {
    events.push('create');
    assert.deepEqual(data, { name: 'reviewed', aliases: ['alias'], summary: null, projectId: 'p', canonStatus: 'draft' });
    return result;
  } }, dto, { projectId: 'p' }, 'ability', checks, () => {
    events.push('data');
    return { aliases: ['alias'] };
  });
  assert.equal(created, result);
  const updated = await updateRecord({ async update({ where, data }) {
    assert.deepEqual(where, { id: 'record' });
    assert.deepEqual(data, { name: 'reviewed', aliases: undefined, summary: null });
    return result;
  } }, 'record', dto, 'ability', checks, () => ({ aliases: undefined }));
  assert.equal(updated, result);
  await assert.rejects(createRecord({ async create() { events.push('unexpected'); return result; } },
    dto, { projectId: 'p' }, 'ability', [async () => { throw new NotFoundException('parent'); }],
    () => { events.push('unexpected data'); return {}; }), /parent/);
  assert.deepEqual(events, ['project', 'parent', 'data', 'create', 'project', 'parent']);
  assert.equal(dto.name, ' reviewed ');
});

test('shared DTO fields retain runtime classes and update nullable source differences', async () => {
  const { CreateCharacterDto, UpdateCharacterIdentityDto } = await import('../../modules/characters/characters.dto');
  const { CreateSpeciesTraitDto } = await import('../../modules/species/species.dto');
  const { CreateWorldRuleDto } = await import('../../modules/world-rules/world-rules.dto');
  const character = Object.assign(new CreateCharacterDto(), { name: 'one', importance: 3, sourceType: 'user', sourceId: 'note' });
  assert.ok(character instanceof CreateCharacterDto);
  assert.equal(character.sourceType, 'user');
  assert.equal(character.importance, 3);
  const trait = Object.assign(new CreateSpeciesTraitDto(), { name: 'trait', sourceType: 'user', importance: 2 });
  assert.ok(trait instanceof CreateSpeciesTraitDto);
  assert.equal(trait.importance, 2);
  const rule = Object.assign(new CreateWorldRuleDto(), { title: 'rule', sourceId: 'note' });
  assert.ok(rule instanceof CreateWorldRuleDto);
  assert.equal(rule.sourceId, 'note');
  const update = Object.assign(new UpdateCharacterIdentityDto(), { sourceType: null, sourceId: null });
  validateEntityWrite(update, 'characterIdentity', true);
  assert.equal(update.sourceType, null);
});

if (process.env.T08_TEST_DATABASE_URL) test('isolated PostgreSQL preserves eight module CRUD, child models and draft transactions', async () => {
  const { PrismaClient } = await import('@prisma/client');
  const { AbilitiesService } = await import('../../modules/abilities/abilities.service');
  const { WorldItemsService } = await import('../../modules/world-items/world-items.service');
  const { WorldRulesService } = await import('../../modules/world-rules/world-rules.service');
  const { StoryItemsService } = await import('../../modules/story-items/story-items.service');
  const { CharactersService } = await import('../../modules/characters/characters.service');
  const { SpeciesService } = await import('../../modules/species/species.service');
  const { LocationsService } = await import('../../modules/locations/locations.service');
  const { FactionsService } = await import('../../modules/factions/factions.service');
  type Client = import('../../infrastructure/prisma/prisma.service').PrismaService;
  const url = new URL(process.env.T08_TEST_DATABASE_URL!);
  assert.match(url.pathname, /optimization_t08_check_/);
  const prisma = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  const client = prisma as Client;
  const project = await prisma.project.create({ data: { title: 'T08 isolation' } });
  const foreign = await prisma.project.create({ data: { title: 'T08 foreign' } });
  try {
    const p = project.id;
    const abilities = new AbilitiesService(client);
    const worldItems = new WorldItemsService(client);
    const rules = new WorldRulesService(client);
    const items = new StoryItemsService(client);
    const characters = new CharactersService(client);
    const species = new SpeciesService(client);
    const locations = new LocationsService(client);
    const factions = new FactionsService(client);
    const ability = await abilities.createAbility(p, { name: ' ability ', aliases: [' one ', ''] });
    const worldItem = await worldItems.createWorldItem(p, { name: 'world', type: 'culture', tags: [' one ', ''] });
    const rule = await rules.createWorldRule(p, { title: ' rule ', isHardRule: true });
    const item = await items.createStoryItem(p, { name: 'item' });
    const character = await characters.createCharacter(p, { name: 'character', relationshipMap: { nested: [1, null] } });
    const race = await species.createSpecies(p, { name: 'species' });
    const location = await locations.createLocation(p, { name: 'location' });
    const faction = await factions.createFaction(p, { name: 'faction' });
    assert.deepEqual(ability.aliases, ['one']);
    assert.deepEqual(worldItem.tags, ['one']);
    assert.deepEqual(character.relationshipMap, { nested: [1, null] });
    for (const row of [ability, worldItem, rule, item, character, race, location, faction]) {
      assert.equal(row.canonStatus, 'draft');
      assert.ok(row.createdAt instanceof Date);
    }
    await characters.updateCharacter(p, character.id, { fieldStatus: { background: 'unknown' } });
    assert.deepEqual((await characters.updateCharacter(p, character.id, { background: ' known ' })).fieldStatus, {});
    await locations.updateLocation(p, location.id, { parentId: null, summary: ' base ' });
    await factions.updateFaction(p, faction.id, { parentId: null });
    await species.updateSpecies(p, race.id, { parentId: null });
    await items.updateStoryItem(p, item.id, { summary: ' base ' });
    const identity = await characters.createIdentity(p, character.id, { title: 'identity', isPublic: false });
    await characters.updateIdentity(p, character.id, identity.id, { description: null });
    await characters.deleteIdentity(p, character.id, identity.id);
    assert.deepEqual(await characters.listIdentities(p, character.id), []);
    const membership = await factions.createMembership(p, faction.id, { characterId: character.id, isPublic: false });
    const locationFaction = await locations.createFaction(p, location.id, { factionId: faction.id });
    const trait = await species.createTrait(p, race.id, { name: 'trait', isInheritable: true });
    const inherited = await species.createAbility(p, race.id, { name: 'inherited', isUnique: true });
    await factions.deleteMembership(p, faction.id, membership.id);
    await locations.deleteFaction(p, location.id, locationFaction.id);
    await species.deleteTrait(p, race.id, trait.id);
    await species.deleteAbility(p, race.id, inherited.id);
    assert.deepEqual(await species.listTraits(p, race.id), []);
    assert.deepEqual(await species.listAbilities(p, race.id), []);
    assert.deepEqual(await factions.listMemberships(p, faction.id), []);
    assert.deepEqual(await locations.listFactions(p, location.id), []);
    const state = await characters.createState(p, character.id, { knownSecrets: { secret: ['one'] } });
    assert.equal('deletedAt' in state, false);
    assert.equal('canonStatus' in state, false);
    assert.deepEqual(state.knownSecrets, { secret: ['one'] });
    await characters.deleteState(p, character.id, state.id);
    assert.equal(await prisma.characterState.findUnique({ where: { id: state.id } }), null);
    const link = await abilities.createRule(p, ability.id, { worldRuleId: rule.id, isPrimary: true });
    assert.equal('deletedAt' in link, false);
    assert.equal('canonStatus' in link, false);
    await abilities.deleteRule(p, ability.id, link.id);
    assert.equal(await prisma.abilityRule.findUnique({ where: { id: link.id } }), null);
    await assert.rejects(abilities.createRule(p, ability.id, { worldRuleId: 'missing' }), { message: 'worldRuleId must belong to the project' });
    await assert.rejects(characters.getCharacter(foreign.id, character.id), NotFoundException);
    const saved = await prisma.$transaction(tx => characters.createFromStoryDraft(tx, p, 'reviewed-draft', { name: 'reviewed', background: 'approved' }, 1));
    assert.equal(saved.canonStatus, 'confirmed');
    assert.equal(saved.sourceId, 'reviewed-draft');
    const metadata = { mode: 'complete', schemaVersion: 2, fieldKeys: ['background'], baselineUpdatedAt: saved.updatedAt.toISOString() };
    await assert.rejects(prisma.$transaction(async tx => {
      await characters.completeFromStoryDraft(tx, p, saved.id, { background: 'rollback' }, metadata);
      throw new Error('rollback');
    }), /rollback/);
    assert.equal((await characters.getCharacter(p, saved.id)).background, 'approved');
    await assert.rejects(prisma.$transaction(tx => characters.completeFromStoryDraft(tx, p, saved.id, { background: 'stale' },
      { ...metadata, baselineUpdatedAt: '2000-01-01T00:00:00.000Z' })), { message: '资料已修改，请重新生成补全建议' });
    await abilities.confirmAbility(p, ability.id);
    await abilities.archiveAbility(p, ability.id);
    assert.equal((await abilities.getAbility(p, ability.id)).canonStatus, 'archived');
    assert.deepEqual(await abilities.listForContext(p, 20), []);
    await abilities.deleteAbility(p, ability.id);
    assert.ok((await prisma.ability.findUnique({ where: { id: ability.id } }))?.deletedAt instanceof Date);
    await assert.rejects(abilities.getAbility(p, ability.id), NotFoundException);
  } finally {
    await prisma.project.deleteMany({ where: { id: { in: [project.id, foreign.id] } } });
    await prisma.$disconnect();
  }
});
