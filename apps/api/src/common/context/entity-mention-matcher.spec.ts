import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { matchMentionedEntities, type EntityDirectoryEntry } from './entity-mention-matcher';

test('explicit type/id wins, then names, then aliases in stable directory order', () => {
  const directory: EntityDirectoryEntry[] = [
    { entityType: 'character', id: 'same', name: '林', aliases: ['一'] },
    { entityType: 'location', id: 'same', name: 'Harbor', aliases: [' port ', 'PORT'] },
    { entityType: 'character', id: 'alias', name: 'Low', aliases: [' Keeper ', 'KEEPER'] },
    { entityType: 'faction', id: 'name', name: 'Guild', aliases: ['keeper'] },
  ];
  const before = structuredClone(directory);
  assert.deepEqual(matchMentionedEntities({
    texts: ['一林 KEEPER harbor GUILD'],
    directory,
    explicitRefs: [{ entityType: 'character', id: 'same' }, { entityType: 'ability', id: 'missing' }],
  }).map(({ entityType, id, matchedBy, matchedTerm }) => ({ entityType, id, matchedBy, matchedTerm })), [
    { entityType: 'character', id: 'same', matchedBy: 'explicit', matchedTerm: undefined },
    { entityType: 'location', id: 'same', matchedBy: 'name', matchedTerm: 'Harbor' },
    { entityType: 'faction', id: 'name', matchedBy: 'name', matchedTerm: 'Guild' },
    { entityType: 'character', id: 'alias', matchedBy: 'alias', matchedTerm: 'Keeper' },
  ]);
  assert.deepEqual(directory, before);
});

test('short terms, duplicates, empty and malformed runtime inputs cannot create hits or crash', () => {
  assert.deepEqual(matchMentionedEntities({ texts: ['一林'], directory: [
    { entityType: 'character', id: 'short', name: ' 林 ', aliases: [' 一 ', ''] },
  ] }), []);
  const entry = { entityType: 'ability', id: 'a', name: 'Sight', aliases: ['VISION'] } as const;
  assert.equal(matchMentionedEntities({ texts: [null, undefined, 'vision'], directory: [entry, entry] as any }).length, 1);
  assert.deepEqual(matchMentionedEntities({ texts: [42, {}], directory: [null, {}, { ...entry, entityType: 'bad' }], explicitRefs: [null] } as any), []);
  assert.deepEqual(matchMentionedEntities({ texts: null, directory: null } as any), []);
  assert.equal(matchMentionedEntities({ texts: ['VISION'], directory: [
    { entityType: 'ability', id: 'same', name: 'Other', aliases: ['VISION'] },
    { entityType: 'ability', id: 'same', name: 'Vision', aliases: [] },
  ] })[0].matchedBy, 'name');
});

test('MEM-3.1 consumer can use the exact seven-type pure contract with no business imports', () => {
  const directory: EntityDirectoryEntry[] = (['character', 'location', 'faction', 'species', 'world_rule', 'ability', 'story_item'] as const)
    .map((entityType) => ({ entityType, id: entityType, name: `${entityType} entity`, aliases: ['recall'] }));
  assert.equal(matchMentionedEntities({ texts: ['RECALL'], directory }).length, 7);
});
