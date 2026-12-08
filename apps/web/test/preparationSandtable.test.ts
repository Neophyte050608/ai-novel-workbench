import assert from 'node:assert/strict';
import test from 'node:test';
import * as model from '../src/features/story-preparation/storyPreparationModel';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';

const draft = (id: string, targetType: string, payload: Record<string, unknown>, extra = {}): GeneratedDraft => ({
  id, targetType, payload, projectId: 'p1', draftType: 'story_entities',
  status: 'pending', createdAt: '', updatedAt: '', ...extra,
});

test('sandtable uses relationship keys rather than names or positional adjacency', () => {
  const items = [
    draft('a', 'story_character', { key: 'ka', name: '同名' }),
    draft('b', 'story_character', { key: 'kb', name: '同名' }),
    draft('c', 'story_location', { name: '孤立地点' }),
    draft('r', 'story_relationship', { sourceKey: 'ka', targetKey: 'kb', label: '相互试探' }),
    draft('missing', 'story_relationship', { sourceKey: 'unknown', targetKey: 'kb' }),
  ];
  assert.deepEqual(model.computeSandtableEdges(items), [
    { id: 'r', from: 'a', to: 'b', label: '相互试探', relationshipId: 'r' },
  ]);
  assert.deepEqual(model.computeSandtableEdges(items.slice(0, 3)), []);
});

test('sandtable follows reviewed payloads and explicit existing-character mappings', () => {
  const items = [
    draft('a', 'story_character', { key: 'ka' }, { appliedTargetId: 'saved-a', status: 'applied' }),
    draft('b', 'story_character', { key: 'kb' }),
    draft('r', 'story_relationship', { sourceKey: 'old', targetKey: 'kb' }),
  ];
  const reviews = { r: { payload: { sourceKey: 'old', targetKey: 'kb', label: '修订关系' }, endpointMap: { old: 'saved-a' } } };
  assert.equal(model.computeSandtableEdges(items, reviews)[0]?.from, 'a');
  assert.equal(model.computeSandtableEdges(items, reviews)[0]?.label, '修订关系');
  assert.deepEqual(model.computeSandtableEdges(items.map(item => item.id === 'r' ? { ...item, status: 'discarded' } : item), reviews), []);
});

test('sandtable curves attach to facing paper edges and labels sit on the curve', () => {
  const path = model.sandtableCurve({ left: 0, top: 0, width: 100, height: 100 }, { left: 300, top: 0, width: 100, height: 100 });
  assert.deepEqual(path.start, { x: 100, y: 50 });
  assert.deepEqual(path.end, { x: 300, y: 50 });
  assert.equal(path.label.x, 200);
  assert.ok(path.label.y < 50);
  assert.doesNotMatch(path.d, /NaN|Infinity/);
});

test('relationships to confirmed sources connect to read-only persisted character cards', () => {
  const items = [draft('a', 'story_character', { key: 'ka' }),
    draft('r', 'story_relationship', { sourceKey: 'ka', targetKey: 'existing' })];
  assert.equal(model.computeSandtableEdges(items, {}, [{ id: 'existing' }])[0]?.to, 'character:existing');
  assert.deepEqual(model.computeSandtableEdges(items), []);
});
