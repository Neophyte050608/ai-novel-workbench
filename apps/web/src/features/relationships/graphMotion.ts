import type { EgoGraph } from './graphModel';

export type GraphPoint = { x: number; y: number };
export type GraphView = GraphPoint & { scale: number };
export const relationMotion = { slide: 550, edgeDelay: 250, edgeFade: 600 };

export type GraphTransition = {
  from: Map<string, GraphPoint>;
  graph: EgoGraph;
  fromView: GraphView;
  toView: GraphView;
  startedAt: number;
};

/** Match the prototype's cubic-bezier(.16, 1, .3, 1), including its fast initial glide. */
function easeOut(progress: number) {
  if (progress <= 0) return 0;
  if (progress >= 1) return 1;
  const x = (t: number) => 3 * (1 - t) ** 2 * t * 0.16 + 3 * (1 - t) * t ** 2 * 0.3 + t ** 3;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 16; i++) {
    const middle = (low + high) / 2;
    if (x(middle) < progress) low = middle;
    else high = middle;
  }
  return 1 - (1 - (low + high) / 2) ** 3;
}

export function createGraphTransition(from: Map<string, GraphPoint>, graph: EgoGraph, fromView: GraphView, toView: GraphView, startedAt: number): GraphTransition {
  return { from: new Map(from), graph, fromView, toView, startedAt };
}

export function sampleGraphTransition(transition: GraphTransition, now: number) {
  const elapsed = Math.max(0, now - transition.startedAt);
  const slide = easeOut(elapsed / relationMotion.slide);
  const mix = (from: number, to: number) => from + (to - from) * slide;
  const positions = new Map(transition.graph.nodes.map((node) => {
    const from = transition.from.get(node.id) ?? { x: 0, y: 0 };
    return [node.id, { x: mix(from.x, node.x), y: mix(from.y, node.y) }] as const;
  }));
  return {
    positions,
    view: {
      x: mix(transition.fromView.x, transition.toView.x),
      y: mix(transition.fromView.y, transition.toView.y),
      scale: mix(transition.fromView.scale, transition.toView.scale),
    },
    edgeOpacity: easeOut((elapsed - relationMotion.edgeDelay) / relationMotion.edgeFade),
    done: elapsed >= relationMotion.edgeDelay + relationMotion.edgeFade,
  };
}

/** Symmetric extents around the focus, unlike Network.fit's off-center bounding box. */
export function centeredGraphView(graph: EgoGraph, width: number, height: number): GraphView {
  let rx = 48;
  let ry = 20;
  for (const node of graph.nodes) {
    rx = Math.max(rx, Math.abs(node.x) + 48);
    ry = Math.max(ry, Math.abs(node.y) + 24);
  }
  return { x: 0, y: 0, scale: Math.max(0.05, Math.min(1, Math.max(1, width - 40) / (2 * rx), Math.max(1, height - 40) / (2 * ry))) };
}
