import test from 'node:test';
import assert from 'node:assert/strict';
import { filterCharacterRelationships, loadCharacterRelationshipData } from '../src/features/relationships/relationshipData.ts';
import type { Character, Relationship } from '../src/features/entities/types.ts';
const character = (id: string, projectId = 'p1') => ({ id, projectId, name: id, importance: 1, canonStatus: 'confirmed', createdAt: '', updatedAt: '' }) as Character;
const relationship = (id: string, extra: Partial<Relationship> = {}) => ({ id, projectId: 'p1', sourceType: 'character', targetType: 'character', sourceId: 'c1', targetId: 'c2', relationType: 'friend', canonStatus: 'confirmed', importance: 1, isCurrent: true, createdAt: '', updatedAt: '', ...extra }) as Relationship;

test('loads every relationship page, not only the first hundred', async () => {
  const calls: number[] = [];
  const rows = Array.from({ length: 205 }, (_, i) => relationship(String(i)));
  const result = await loadCharacterRelationshipData('p1', () => false, {
    characters: async () => [character('c1'), character('c2')],
    relationships: async (projectId, query) => {
      assert.equal(projectId, 'p1'); assert.equal(query.sourceType, 'character'); assert.equal(query.targetType, 'character');
      const page = query.page!; calls.push(page);
      return { items: rows.slice((page - 1) * 100, page * 100), page, pageSize: 100, total: rows.length };
    },
  });
  assert.deepEqual(calls, [1, 2, 3]); assert.equal(result?.relationships.length, 205);
});

test('does not publish partial data when a later page fails', async () => {
  await assert.rejects(loadCharacterRelationshipData('p1', () => false, {
    characters: async () => [character('c1')],
    relationships: async (_, query) => {
      if (query.page === 2) throw new Error('network error');
      return { items: [relationship('r1')], total: 2, page: 1, pageSize: 100 };
    },
  }), /network error/);
});

test('rejects duplicate or unstable pages instead of showing an incomplete graph', async () => {
  await assert.rejects(loadCharacterRelationshipData('p1', () => false, {
    characters: async () => [],
    relationships: async (_, query) => ({ items: [relationship('same')], total: 2, page: query.page!, pageSize: 100 }),
  }), /排序发生变化/);
});

test('cancels pagination and filters project scope, deleted records and missing endpoints', async () => {
  let calls = 0;
  const cancelled = await loadCharacterRelationshipData('p1', () => true, {
    characters: async () => [], relationships: async () => { calls++; throw new Error('should not run'); },
  });
  assert.equal(cancelled, null); assert.equal(calls, 0);
  const result = await loadCharacterRelationshipData('p1', () => false, {
    characters: async () => [character('c1'), character('c2'), character('foreign', 'p2')],
    relationships: async () => ({ items: [relationship('valid'), relationship('missing', { targetId: 'gone' }), relationship('foreign', { projectId: 'p2' }), relationship('deleted', { deletedAt: 'yesterday' })], page: 1, pageSize: 100, total: 4 }),
  });
  assert.equal(result?.characters.length, 2); assert.deepEqual(result?.relationships.map(r => r.id), ['valid']);
});

test('canon status and current/history remain independent filters', () => {
  const rows = [relationship('a', { canonStatus: 'confirmed', isCurrent: false }), relationship('b', { canonStatus: 'archived', isCurrent: true }), relationship('c', { canonStatus: 'draft', isCurrent: true })];
  assert.deepEqual(filterCharacterRelationships(rows, { canonStatus: 'confirmed', current: 'false', relationType: '' }).map(r => r.id), ['a']);
  assert.deepEqual(filterCharacterRelationships(rows, { canonStatus: 'archived', current: 'true', relationType: '' }).map(r => r.id), ['b']);
});

test('loads the independent character and relationship catalogs concurrently', async () => {
  let finishCharacters!: (value: Character[]) => void;
  const characters = new Promise<Character[]>((resolve) => { finishCharacters = resolve; });
  let relationshipsStarted = false;
  const loading = loadCharacterRelationshipData('p1', () => false, {
    characters: () => characters,
    relationships: async () => {
      relationshipsStarted = true;
      return { items: [], total: 0, page: 1, pageSize: 100 };
    },
  });
  await Promise.resolve();
  const startedBeforeCharacters = relationshipsStarted;
  finishCharacters([]);
  await loading;
  assert.equal(startedBeforeCharacters, true);
});
