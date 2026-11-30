import assert from 'node:assert/strict';
import test from 'node:test';
import type { Character, Relationship } from '../src/features/entities/types';
import { buildCharacterRelationGraph, getCharacterNeighborhood } from '../src/features/relationships/graphModel';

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
