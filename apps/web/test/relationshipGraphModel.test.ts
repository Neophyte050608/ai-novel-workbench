import assert from 'node:assert/strict';
import test from 'node:test';
import type { Character, Relationship } from '../src/features/entities/types';
import { buildCharacterRelationGraph, buildEgoGraph, getCharacterNeighborhood, selectVisibleFocusRelationships } from '../src/features/relationships/graphModel';

const character = (id: string, overrides: Partial<Character> = {}): Character => ({
  id, projectId: 'book', name: id, importance: 5, canonStatus: 'draft',
  createdAt: '', updatedAt: '', ...overrides,
});
const relation = (id: string, overrides: Partial<Relationship> = {}): Relationship => ({
  id, projectId: 'book', sourceType: 'character', sourceId: 'a',
  targetType: 'character', targetId: 'b', relationType: '朋友',
  direction: 'directed', isCurrent: true, importance: 5, canonStatus: 'draft',
  createdAt: '', updatedAt: '', ...overrides,
});

test('includes isolated and archived characters but excludes deleted records and invalid endpoints', () => {
  const graph = buildCharacterRelationGraph([
    character('a'), character('b'), character('isolated', { canonStatus: 'archived' }),
    character('deleted', { deletedAt: 'yesterday' }), character('foreign', { projectId: 'other' }),
  ], [
    relation('valid'), relation('missing', { targetId: 'missing' }),
    relation('self', { targetId: 'a' }), relation('wrong-type', { targetType: 'location' }),
    relation('deleted-edge', { deletedAt: 'yesterday' }), relation('deleted-target', { targetId: 'deleted' }),
    relation('foreign-target', { targetId: 'foreign' }), relation('foreign-edge', { projectId: 'other' }),
  ]);
  assert.deepEqual(graph.nodes.map(node => node.id), ['a', 'b', 'foreign', 'isolated']);
  assert.deepEqual(graph.edges.map(edge => edge.id), ['valid']);
});

test('preserves original labels, explicit directions and lifecycle line styles without inventing provenance', () => {
  const graph = buildCharacterRelationGraph([character('a'), character('b')], [
    relation('draft'), relation('confirmed', { canonStatus: 'confirmed', direction: 'bidirectional' }),
    relation('archived', { canonStatus: 'archived', isCurrent: false }),
    relation('unknown', { canonStatus: 'unknown', direction: null, relationType: '<师徒>' }),
  ]);
  const byId = new Map(graph.edges.map(edge => [edge.id, edge]));
  assert.deepEqual(byId.get('draft')?.dashes, [8, 6]);
  assert.equal(byId.get('confirmed')?.dashes, false);
  assert.deepEqual(byId.get('archived')?.dashes, [2, 6]);
  assert.deepEqual(byId.get('confirmed')?.arrows, { from: true, to: true });
  assert.deepEqual(byId.get('draft')?.arrows, { from: false, to: true });
  assert.deepEqual(byId.get('unknown')?.arrows, { from: false, to: false });
  assert.equal(byId.get('unknown')?.label, '<师徒>');
  assert.equal('sourceType' in graph.edges[0], false);
});

test('keeps parallel relations with distinct stable lanes including reverse direction', () => {
  const characters = [character('a'), character('b')];
  const relationships = [relation('one'), relation('two', { sourceId: 'b', targetId: 'a' }), relation('three')];
  const graph = buildCharacterRelationGraph(characters, relationships);
  assert.equal(graph.edges.length, 3);
  assert.deepEqual(graph, buildCharacterRelationGraph([...characters].reverse(), [...relationships].reverse()));
  const canonicalLanes = graph.edges.map(edge => {
    const sign = edge.smooth.type === 'curvedCW' ? 1 : -1;
    return edge.smooth.enabled ? sign * edge.smooth.roundness * (edge.from === 'a' ? 1 : -1) : 0;
  });
  assert.equal(new Set(canonicalLanes).size, 3);
  assert.equal(buildCharacterRelationGraph(characters, [relation('only')]).edges[0].smooth.enabled, false);
});

test('neighborhood includes selected character and both incoming and outgoing neighbors only', () => {
  const graph = buildCharacterRelationGraph(['a', 'b', 'c', 'd'].map(id => character(id)), [
    relation('ab'), relation('ca', { sourceId: 'c', targetId: 'a' }),
  ]);
  assert.deepEqual([...getCharacterNeighborhood(graph, 'a')].sort(), ['a', 'b', 'c']);
  assert.deepEqual([...getCharacterNeighborhood(graph, 'd')], ['d']);
  assert.equal(getCharacterNeighborhood(graph, 'missing').size, 0);
  assert.deepEqual(buildCharacterRelationGraph([], []), { nodes: [], edges: [] });
});

test('ego graph depth=1 contains only direct relationships around the focus', () => {
  const graph = buildEgoGraph(['a', 'b', 'c', 'd'].map(id => character(id)), [
    relation('ab', { sourceId: 'a', targetId: 'b' }),
    relation('ac', { sourceId: 'a', targetId: 'c' }),
    relation('bd', { sourceId: 'b', targetId: 'd' }),
  ], { focusId: 'a', depth: 1, minImportance: 0, relationTypes: null, confirmedOnly: false });
  assert.deepEqual(graph.nodes.map(node => node.id).sort(), ['a', 'b', 'c']);
  assert.deepEqual(graph.edgeIds.sort(), ['ab', 'ac']);
  assert.equal(graph.hiddenRing2, 0);
  assert.deepEqual(graph.nodes.find(node => node.id === 'a'), { id: 'a', tier: 0, x: 0, y: 0 });
});

test('ego graph depth=2 limits second ring to 28 nodes and reports hiddenRing2', () => {
  const characters = [character('a'), character('b'), ...Array.from({ length: 31 }, (_, index) => character(`r${index}`, { importance: 31 - index }))];
  const relationships = [
    relation('ab', { sourceId: 'a', targetId: 'b', relationType: '师徒', importance: 8 }),
    ...Array.from({ length: 31 }, (_, index) => relation(`br${index}`, { sourceId: 'b', targetId: `r${index}`, importance: 31 - index })),
  ];
  const graph = buildEgoGraph(characters, relationships, { focusId: 'a', depth: 2, minImportance: 0, relationTypes: null, confirmedOnly: false });
  const ring2 = graph.nodes.filter(node => node.tier === 2);
  assert.equal(ring2.length, 28);
  assert.equal(graph.hiddenRing2, 3);
  assert.equal(ring2.some(node => node.id === 'r30'), false);
});

test('ego graph excludes edges between second ring nodes', () => {
  const graph = buildEgoGraph(['a', 'b', 'c', 'x', 'y'].map(id => character(id)), [
    relation('ab', { sourceId: 'a', targetId: 'b' }),
    relation('ac', { sourceId: 'a', targetId: 'c' }),
    relation('bx', { sourceId: 'b', targetId: 'x' }),
    relation('cy', { sourceId: 'c', targetId: 'y' }),
    relation('xy', { sourceId: 'x', targetId: 'y', importance: 9 }),
  ], { focusId: 'a', depth: 2, minImportance: 0, relationTypes: null, confirmedOnly: false });
  assert.deepEqual(graph.nodes.map(node => node.id).sort(), ['a', 'b', 'c', 'x', 'y']);
  assert.equal(graph.edgeIds.includes('xy'), false);
});

test('ego graph applies confirmedOnly, minImportance and relationTypes filters using endpoint character importance', () => {
  const characters = [
    character('a'),
    character('confirmed', { importance: 5 }),
    character('draft', { importance: 5 }),
    character('weak', { importance: 3 }),
    character('wrong', { importance: 8 }),
  ];
  const relationships = [
    relation('confirmed', { sourceId: 'a', targetId: 'confirmed', canonStatus: 'confirmed', importance: 0, relationType: '盟友' }),
    relation('draft', { sourceId: 'a', targetId: 'draft', canonStatus: 'draft', importance: 10, relationType: '盟友' }),
    relation('weak', { sourceId: 'a', targetId: 'weak', canonStatus: 'confirmed', importance: 10, relationType: '盟友' }),
    relation('wrong', { sourceId: 'a', targetId: 'wrong', canonStatus: 'confirmed', importance: 10, relationType: '敌人' }),
  ];
  const graph = buildEgoGraph(characters, relationships, { focusId: 'a', depth: 1, minImportance: 5, relationTypes: new Set(['盟友']), confirmedOnly: true });
  assert.deepEqual(graph.nodes.map(node => node.id).sort(), ['a', 'confirmed']);
  assert.deepEqual(graph.edgeIds, ['confirmed']);
});

test('ego graph minImportance keeps high-importance second-ring people and excludes low ones', () => {
  const characters = [
    character('a'),
    character('b', { importance: 6 }),
    character('high-ring2', { importance: 7 }),
    character('low-ring2', { importance: 4 }),
    character('draft-ring2', { importance: 9 }),
    character('wrong-type-ring2', { importance: 9 }),
  ];
  const relationships = [
    relation('ab', { sourceId: 'a', targetId: 'b', canonStatus: 'confirmed', importance: 0, relationType: '盟友' }),
    relation('b-high', { sourceId: 'b', targetId: 'high-ring2', canonStatus: 'confirmed', importance: 0, relationType: '盟友' }),
    relation('b-low', { sourceId: 'b', targetId: 'low-ring2', canonStatus: 'confirmed', importance: 10, relationType: '盟友' }),
    relation('b-draft', { sourceId: 'b', targetId: 'draft-ring2', canonStatus: 'draft', importance: 10, relationType: '盟友' }),
    relation('b-wrong-type', { sourceId: 'b', targetId: 'wrong-type-ring2', canonStatus: 'confirmed', importance: 10, relationType: '敌人' }),
  ];
  const graph = buildEgoGraph(characters, relationships, { focusId: 'a', depth: 2, minImportance: 5, relationTypes: new Set(['盟友']), confirmedOnly: true });

  assert.deepEqual(graph.nodes.map(node => node.id).sort(), ['a', 'b', 'high-ring2']);
  assert.deepEqual(graph.edgeIds.sort(), ['ab', 'b-high']);
});

test('focus panel can reuse ego graph edgeIds so direct relation counts match visible filters', () => {
  const characters = [
    character('a'),
    character('confirmed-low-edge', { importance: 7 }),
    character('draft', { importance: 9 }),
    character('weak-person', { importance: 3 }),
    character('wrong-type', { importance: 10 }),
  ];
  const relationships = [
    relation('confirmed-low-edge', { sourceId: 'a', targetId: 'confirmed-low-edge', canonStatus: 'confirmed', importance: 0, relationType: '盟友' }),
    relation('draft', { sourceId: 'a', targetId: 'draft', canonStatus: 'draft', importance: 9, relationType: '盟友' }),
    relation('weak-person', { sourceId: 'a', targetId: 'weak-person', canonStatus: 'confirmed', importance: 8, relationType: '盟友' }),
    relation('wrong-type', { sourceId: 'a', targetId: 'wrong-type', canonStatus: 'confirmed', importance: 10, relationType: '敌人' }),
  ];
  const graph = buildEgoGraph(characters, relationships, { focusId: 'a', depth: 1, minImportance: 5, relationTypes: new Set(['盟友']), confirmedOnly: true });

  assert.deepEqual(selectVisibleFocusRelationships(relationships, graph, 'a').map(relationship => relationship.id), ['confirmed-low-edge']);
});

test('ego graph returns an empty graph when focus is missing', () => {
  assert.deepEqual(buildEgoGraph([character('a')], [], { focusId: 'missing', depth: 2, minImportance: 0, relationTypes: null, confirmedOnly: false }), { nodes: [], edgeIds: [], hiddenRing2: 0 });
});
