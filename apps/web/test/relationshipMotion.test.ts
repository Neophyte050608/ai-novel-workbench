import assert from 'node:assert/strict';
import test from 'node:test';
import { createGraphTransition, sampleGraphTransition, centeredGraphView } from '../src/features/relationships/graphMotion';
import type { EgoGraph } from '../src/features/relationships/graphModel';

const graph: EgoGraph = {
  nodes: [{ id: 'b', tier: 0, x: 0, y: 0 }, { id: 'a', tier: 1, x: 185, y: 0 }, { id: 'c', tier: 1, x: -185, y: 0 }],
  edgeIds: ['ab', 'bc'], hiddenRing2: 0,
};

test('a new focus slides from its displayed position to center and new people start at center', () => {
  const transition = createGraphTransition(new Map([
    ['a', { x: 0, y: 0 }], ['b', { x: 0, y: -170 }],
  ]), graph, { x: 80, y: -20, scale: 0.8 }, { x: 0, y: 0, scale: 1 }, 100);
  const start = sampleGraphTransition(transition, 100);
  assert.deepEqual(start.positions.get('b'), { x: 0, y: -170 });
  assert.deepEqual(start.positions.get('c'), { x: 0, y: 0 });
  const middle = sampleGraphTransition(transition, 250);
  assert.ok(middle.positions.get('b')!.y > -170 && middle.positions.get('b')!.y < 0);
  const settled = sampleGraphTransition(transition, 650);
  assert.deepEqual(settled.positions.get('b'), { x: 0, y: 0 });
  assert.deepEqual(settled.view, { x: 0, y: 0, scale: 1 });
  assert.equal(settled.done, false, 'relations continue appearing after the names settle');
  const end = sampleGraphTransition(transition, 950);
  assert.equal(end.edgeOpacity, 1);
  assert.equal(end.done, true);
});

test('relations wait 250ms then appear while cards use the prototype ease-out', () => {
  const transition = createGraphTransition(new Map(), graph, { x: 0, y: 0, scale: 1 }, { x: 0, y: 0, scale: 1 }, 0);
  assert.equal(sampleGraphTransition(transition, 249).edgeOpacity, 0);
  assert.ok(sampleGraphTransition(transition, 500).edgeOpacity > 0);
  assert.ok(sampleGraphTransition(transition, 275).positions.get('a')!.x > 150, 'ease-out covers most distance early');
});

test('rapid focus changes continue from the visible intermediate positions and camera', () => {
  const first = createGraphTransition(new Map([['b', { x: 0, y: -170 }]]), graph,
    { x: 40, y: 0, scale: 1.2 }, { x: 0, y: 0, scale: 1 }, 0);
  const visible = sampleGraphTransition(first, 120);
  const second = createGraphTransition(visible.positions, {
    ...graph, nodes: [{ id: 'a', tier: 0, x: 0, y: 0 }, { id: 'b', tier: 1, x: 185, y: 0 }],
  }, visible.view, { x: 0, y: 0, scale: 1 }, 120);
  const restarted = sampleGraphTransition(second, 120);
  assert.deepEqual(restarted.positions.get('a'), visible.positions.get('a'));
  assert.deepEqual(restarted.view, visible.view);
});

test('asymmetric and isolated neighborhoods center the focus without excessive zoom', () => {
  const view = centeredGraphView({ ...graph, nodes: graph.nodes.slice(0, 2) }, 600, 400);
  assert.equal(view.x, 0);
  assert.equal(view.y, 0);
  assert.ok(view.scale <= 1);
  assert.deepEqual(centeredGraphView({ ...graph, nodes: graph.nodes.slice(0, 1) }, 600, 400), { x: 0, y: 0, scale: 1 });
  const narrow = centeredGraphView(graph, 300, 250);
  assert.ok(narrow.scale > 0 && narrow.scale < 1);
});
