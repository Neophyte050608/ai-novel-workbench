import './setupDom';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { afterEach, mock } from 'node:test';
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { EgoGraph } from '../src/features/relationships/graphModel';
import type { Relationship } from '../src/features/entities/types';

const networks: TestNetwork[] = [];
class TestNetwork {
  fits = 0;
  destroyed = false;
  moves: { position?: { x: number; y: number }; scale?: number; animation?: unknown }[] = [];
  view = { x: 0, y: 0 };
  scale = 1;
  handlers = new Map<string, (event: any) => void>();
  constructor(_container: unknown, public data: { nodes: TestDataSet; edges: TestDataSet }) { networks.push(this); }
  fit() { this.fits++; }
  moveTo(options: { position?: { x: number; y: number }; scale?: number; animation?: unknown }) {
    this.moves.push(options);
    if (options.position) this.view = options.position;
    if (options.scale) this.scale = options.scale;
  }
  getViewPosition() { return this.view; }
  getScale() { return this.scale; }
  setSelection() {}
  setSize() {}
  redraw() {}
  on(event: string, handler: (event: any) => void) { this.handlers.set(event, handler); }
  off(event: string) { this.handlers.delete(event); }
  destroy() { this.destroyed = true; }
}
class TestDataSet {
  records = new Map<string, { id: string; x?: number; y?: number; font?: { color: string; background: string }; color?: { opacity: number } }>();
  getIds() { return [...this.records.keys()]; }
  remove(ids: string[]) { ids.forEach((id) => this.records.delete(id)); }
  update(records: { id: string; x?: number; y?: number; font?: { color: string; background: string }; color?: { opacity: number } }[]) { records.forEach((record) => this.records.set(record.id, record)); }
  clear() { this.records.clear(); }
}
Object.assign(globalThis, { React, getComputedStyle: window.getComputedStyle.bind(window) });
const runtime = globalThis as typeof globalThis & { TestNetwork: typeof TestNetwork; TestDataSet: typeof TestDataSet };
runtime.TestNetwork = TestNetwork;
runtime.TestDataSet = TestDataSet;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'vis-network/esnext') return { url: 'data:text/javascript,export const Network = globalThis.TestNetwork;', shortCircuit: true };
    if (specifier === 'vis-data/esnext') return { url: 'data:text/javascript,export const DataSet = globalThis.TestDataSet;', shortCircuit: true };
    return next(specifier, context);
  },
});
const { CharacterRelationCanvas } = await import('../src/features/relationships/CharacterRelationCanvas');
hooks.deregister();

afterEach(() => { cleanup(); mock.restoreAll(); networks.length = 0; });

function setupMotion(reduced = false) {
  Object.assign(globalThis, { ResizeObserver: class { observe() {} disconnect() {} } });
  Object.assign(window, { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
  let motionListener: (() => void) | undefined;
  const media = {
    matches: reduced,
    addEventListener(_name: string, callback: () => void) { motionListener = callback; },
    removeEventListener() { motionListener = undefined; },
  };
  mock.method(window, 'matchMedia', () => media as unknown as MediaQueryList);
  mock.getter(window.Element.prototype, 'clientWidth', () => 600);
  mock.getter(window.Element.prototype, 'clientHeight', () => 400);
  let now = 0;
  mock.method(performance, 'now', () => now);
  let nextFrame = 0;
  const frames = new Map<number, FrameRequestCallback>();
  window.requestAnimationFrame = (callback) => { frames.set(++nextFrame, callback); return nextFrame; };
  window.cancelAnimationFrame = (id) => { frames.delete(id); };
  return {
    frames,
    reduce() { media.matches = true; act(() => motionListener?.()); },
    step(time: number) {
      now = time;
      const callbacks = [...frames.values()];
      frames.clear();
      act(() => callbacks.forEach(callback => callback(time)));
    },
  };
}

test('edge selection and graph filters preserve pan/zoom; changing focus centers the character', () => {
  const motion = setupMotion();
  const graph: EgoGraph = { nodes: [{ id: 'a', tier: 0, x: 0, y: 0 }], edgeIds: [], hiddenRing2: 0 };
  const props = { characters: [], relationships: [], selected: null, onSelect() {}, onFocusChange() {}, graph, focusId: 'a' };
  const { rerender, unmount } = render(<CharacterRelationCanvas {...props} />);
  const network = networks[0];
  motion.step(900);
  network.moveTo({ position: { x: 80, y: 60 }, scale: 1.5 });
  const moves = network.moves.length;
  rerender(<CharacterRelationCanvas {...props} selected={{ kind: 'relationship', id: 'r' }} />);
  assert.equal(network.moves.length, moves);
  rerender(<CharacterRelationCanvas {...props} graph={{ ...graph, nodes: [...graph.nodes] }} />);
  assert.equal(network.moves.length, moves);
  rerender(<CharacterRelationCanvas {...props} focusId="b" graph={{ ...graph, nodes: [{ id: 'b', tier: 0, x: 0, y: 0 }] }} />);
  motion.step(1800);
  assert.deepEqual(network.view, { x: 0, y: 0 });
  assert.equal(network.fits, 0, 'do not use the asymmetric bounding box center');
  unmount();
  assert.equal(network.destroyed, true);
});

test('existing cards glide from their prior coordinates and interrupted transitions cancel queued frames', () => {
  const motion = setupMotion();
  const graph: EgoGraph = { nodes: [{ id: 'a', tier: 0, x: 0, y: 0 }, { id: 'b', tier: 1, x: 0, y: -170 }], edgeIds: [], hiddenRing2: 0 };
  const props = { characters: [], relationships: [], selected: null, onSelect() {}, onFocusChange() {}, graph, focusId: 'a' };
  const { rerender, unmount } = render(<CharacterRelationCanvas {...props} />);
  motion.step(900);
  const network = networks[0];
  const next: EgoGraph = { ...graph, nodes: [{ id: 'b', tier: 0, x: 0, y: 0 }, { id: 'a', tier: 1, x: 185, y: 0 }] };
  rerender(<CharacterRelationCanvas {...props} graph={next} focusId="b" />);
  assert.equal(network.data.nodes.records.get('b')?.y, -170);
  motion.step(1100);
  const movingY = network.data.nodes.records.get('b')!.y!;
  assert.ok(movingY > -170 && movingY < 0);
  rerender(<CharacterRelationCanvas {...props} />);
  assert.equal(network.data.nodes.records.get('b')?.y, movingY);
  assert.equal(motion.frames.size, 1);
  unmount();
  assert.equal(motion.frames.size, 0);
});

test('reduced motion switches directly and double click opens a character dossier', () => {
  const motion = setupMotion(true);
  const opened: string[] = [];
  const graph: EgoGraph = { nodes: [{ id: 'a', tier: 0, x: 0, y: 0 }, { id: 'b', tier: 1, x: 185, y: 0 }], edgeIds: [], hiddenRing2: 0 };
  render(<CharacterRelationCanvas characters={[]} relationships={[]} selected={null} onSelect={() => {}} onFocusChange={() => {}} onOpenCharacter={(id) => opened.push(id)} graph={graph} focusId="a" />);
  const network = networks[0];
  assert.equal(network.data.nodes.records.get('b')?.x, 185);
  assert.equal(motion.frames.size, 0);
  act(() => network.handlers.get('doubleClick')?.({ nodes: ['b'], edges: [] }));
  assert.deepEqual(opened, ['b']);
});

test('manual pan during a glide keeps the camera while cards finish; enabling reduced motion settles immediately', () => {
  const motion = setupMotion();
  const graph: EgoGraph = { nodes: [{ id: 'a', tier: 0, x: 0, y: 0 }, { id: 'b', tier: 1, x: 0, y: -170 }], edgeIds: [], hiddenRing2: 0 };
  const props = { characters: [], relationships: [], selected: null, onSelect() {}, onFocusChange() {}, graph, focusId: 'a' };
  const { rerender } = render(<CharacterRelationCanvas {...props} />);
  motion.step(900);
  rerender(<CharacterRelationCanvas {...props} focusId="b" graph={{ ...graph, nodes: [{ id: 'b', tier: 0, x: 0, y: 0 }, { id: 'a', tier: 1, x: 185, y: 0 }] }} />);
  act(() => networkPan());
  function networkPan() {
    networks[0].handlers.get('dragStart')?.({});
    networks[0].moveTo({ position: { x: 70, y: 40 }, scale: 0.8 });
  }
  motion.step(1000);
  assert.deepEqual(networks[0].view, { x: 70, y: 40 });
  motion.reduce();
  assert.equal(networks[0].data.nodes.records.get('b')?.y, 0);
  assert.deepEqual(networks[0].view, { x: 70, y: 40 });
  assert.equal(motion.frames.size, 0);
});

test('relationship text and its paper background fade together with the line', () => {
  const motion = setupMotion();
  const graph: EgoGraph = { nodes: [{ id: 'a', tier: 0, x: 0, y: 0 }, { id: 'b', tier: 1, x: 0, y: -170 }], edgeIds: ['ab'], hiddenRing2: 0 };
  const relationship = { id: 'ab', sourceId: 'a', targetId: 'b', relationType: 'friend', canonStatus: 'confirmed' } as Relationship;
  render(<CharacterRelationCanvas characters={[]} relationships={[relationship]} selected={null} onSelect={() => {}} onFocusChange={() => {}} graph={graph} focusId="a" />);
  const edges = networks[0].data.edges.records;
  assert.match(edges.get('ab')!.font!.color, /,0\)$/);
  assert.match(edges.get('ab')!.font!.background, /,0\)$/);
  motion.step(400);
  const edge = edges.get('ab')!;
  const alpha = Number(edge.font!.color.split(',').at(-1)!.replace(')', ''));
  assert.ok(alpha > 0 && alpha < 1);
  assert.equal(alpha, edge.color!.opacity);
  motion.step(900);
  assert.equal(motion.frames.size, 0);
});

test('enabling reduced motion also stops an active zoom-control animation on a settled graph', () => {
  const motion = setupMotion();
  const graph: EgoGraph = { nodes: [{ id: 'a', tier: 0, x: 0, y: 0 }], edgeIds: [], hiddenRing2: 0 };
  const { getByRole } = render(<CharacterRelationCanvas characters={[]} relationships={[]} selected={null} onSelect={() => {}} onFocusChange={() => {}} graph={graph} focusId="a" />);
  motion.step(900);
  fireEvent.click(getByRole('button', { name: '放大关系图' }));
  assert.notEqual(networks[0].moves.at(-1)!.animation, false);
  motion.reduce();
  assert.equal(networks[0].moves.at(-1)!.animation, false);
});

test('a double tap still opens the first person after the moving card leaves the pointer', () => {
  const motion = setupMotion();
  const focused: string[] = [];
  const opened: string[] = [];
  const graph: EgoGraph = { nodes: [{ id: 'a', tier: 0, x: 0, y: 0 }, { id: 'b', tier: 1, x: 0, y: -170 }], edgeIds: [], hiddenRing2: 0 };
  const props = { characters: [], relationships: [], selected: null, onSelect() {}, onFocusChange: (id: string) => focused.push(id), onOpenCharacter: (id: string) => opened.push(id), graph, focusId: 'a' };
  const { rerender } = render(<CharacterRelationCanvas {...props} />);
  motion.step(900);
  const pointer = { DOM: { x: 300, y: 30 } };
  act(() => networks[0].handlers.get('click')?.({ nodes: ['b'], edges: [], pointer }));
  rerender(<CharacterRelationCanvas {...props} focusId="b" graph={{ ...graph, nodes: [{ id: 'b', tier: 0, x: 0, y: 0 }, { id: 'a', tier: 1, x: 185, y: 0 }] }} />);
  motion.step(1000);
  act(() => {
    networks[0].handlers.get('click')?.({ nodes: [], edges: [], pointer });
    networks[0].handlers.get('doubleClick')?.({ nodes: [], edges: [], pointer });
  });
  assert.deepEqual(focused, ['b']);
  assert.deepEqual(opened, ['b']);
});
