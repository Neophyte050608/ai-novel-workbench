import './setupDom';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { afterEach, mock } from 'node:test';
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import type { EgoGraph } from '../src/features/relationships/graphModel';

const networks: { fits: number; destroyed: boolean }[] = [];
class TestNetwork {
  fits = 0;
  destroyed = false;
  constructor() { networks.push(this); }
  fit() { this.fits++; }
  setSelection() {}
  setSize() {}
  redraw() {}
  on() {}
  off() {}
  destroy() { this.destroyed = true; }
}
class TestDataSet {
  records = new Map<string, { id: string }>();
  getIds() { return [...this.records.keys()]; }
  remove(ids: string[]) { ids.forEach((id) => this.records.delete(id)); }
  update(records: { id: string }[]) { records.forEach((record) => this.records.set(record.id, record)); }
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

test('edge selection and graph filters preserve pan/zoom; changing focus fits the new neighborhood', () => {
  Object.assign(globalThis, { ResizeObserver: class { observe() {} disconnect() {} } });
  Object.assign(window, { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
  mock.method(window, 'matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as MediaQueryList);
  mock.getter(window.Element.prototype, 'clientWidth', () => 600);
  mock.getter(window.Element.prototype, 'clientHeight', () => 400);
  const graph = { nodes: [{ id: 'a', tier: 0, x: 0, y: 0 }], edgeIds: [], hiddenRing2: 0 } as unknown as EgoGraph;
  const props = { characters: [], relationships: [], selected: null, onSelect() {}, onFocusChange() {}, graph, focusId: 'a' };
  const { rerender, unmount } = render(<CharacterRelationCanvas {...props} />);
  const network = networks[0];
  const fitted = network.fits;
  rerender(<CharacterRelationCanvas {...props} selected={{ kind: 'relationship', id: 'r' }} />);
  assert.equal(network.fits, fitted);
  rerender(<CharacterRelationCanvas {...props} graph={{ ...graph, nodes: [...graph.nodes] }} />);
  assert.equal(network.fits, fitted);
  rerender(<CharacterRelationCanvas {...props} focusId="b" />);
  assert.equal(network.fits, fitted + 1);
  unmount();
  assert.equal(network.destroyed, true);
});
