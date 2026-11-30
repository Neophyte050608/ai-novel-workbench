import { useEffect, useMemo, useRef } from 'react';
import { Network, type Edge, type Node } from 'vis-network';
import { DataSet } from 'vis-data';
import type { Character, Relationship } from '../entities/types';
import {
  buildCharacterRelationGraph, getCharacterNeighborhood,
  type CharacterRelationGraph, type CharacterRelationSelection,
} from './graphModel';

export type { CharacterRelationSelection } from './graphModel';

export interface CharacterRelationCanvasProps {
  characters: Character[];
  relationships: Relationship[];
  selected: CharacterRelationSelection;
  onSelect: (selection: CharacterRelationSelection) => void;
  focusCharacterId?: string;
  themeKey?: string;
}

interface Palette {
  surface: string;
  ink: string;
  muted: string;
  border: string;
  gold: string;
  cinnabar: string;
}

interface CanvasRuntime {
  network: Network;
  nodes: DataSet<Node, 'id'>;
  edges: DataSet<Edge, 'id'>;
  palette: Palette;
  reducedMotion: boolean;
  labelsVisible: boolean;
  fitted: boolean;
  focusedId?: string;
  renderedNodes: Map<string, string>;
  renderedEdges: Map<string, string>;
}

const LABEL_SCALE = 1.15;

function readPalette(element: HTMLElement): Palette {
  const style = getComputedStyle(element);
  // Defaults are only for an unthemed host; normal rendering reads inherited tokens.
  const token = (name: string, fallback: string) => style.getPropertyValue(`--spirit-${name}`).trim() || fallback;
  return {
    surface: token('surface', '#fffaf0'), ink: token('ink', '#2b231c'),
    muted: token('ink-3', '#8a7f71'), border: token('border-strong', '#bfb4a4'),
    gold: token('gold', '#b8893d'), cinnabar: token('cinnabar', '#b83e2e'),
  };
}

/** Only update changed records. Existing nodes never receive x/y again. */
function syncGraph(runtime: CanvasRuntime, graph: CharacterRelationGraph, selected: CharacterRelationSelection) {
  const { nodes, edges, palette, network } = runtime;
  const nodeIds = new Set(graph.nodes.map(node => node.id));
  const edgeIds = new Set(graph.edges.map(edge => edge.id));
  const staleEdges = edges.getIds().filter(id => !edgeIds.has(String(id)));
  const staleNodes = nodes.getIds().filter(id => !nodeIds.has(String(id)));
  edges.remove(staleEdges);
  nodes.remove(staleNodes);
  staleEdges.forEach(id => runtime.renderedEdges.delete(String(id)));
  staleNodes.forEach(id => runtime.renderedNodes.delete(String(id)));

  const neighborhood = selected?.kind === 'character' ? getCharacterNeighborhood(graph, selected.id) : null;
  const dim = neighborhood !== null && neighborhood.size > 0;
  const nodeUpdates: Node[] = [];
  graph.nodes.forEach((node, index) => {
    const active = selected?.kind === 'character' && selected.id === node.id;
    const record: Node = {
      id: node.id, label: node.label, shape: 'dot', size: active ? 24 : 20,
      opacity: dim && !neighborhood?.has(node.id) ? 0.22 : 1,
      color: {
        background: palette.surface, border: active ? palette.cinnabar : palette.gold,
        highlight: { background: palette.surface, border: palette.cinnabar },
        hover: { background: palette.surface, border: palette.gold },
      },
      borderWidth: active ? 3 : 1.5,
      font: { color: palette.ink, size: 15, face: 'sans-serif', strokeWidth: 0, multi: false },
    };
    const signature = JSON.stringify(record);
    if (runtime.renderedNodes.get(node.id) === signature) return;
    runtime.renderedNodes.set(node.id, signature);
    if (!nodes.get(node.id)) {
      const angle = index * Math.PI * 2 / Math.max(1, graph.nodes.length);
      const radius = graph.nodes.length > 1 ? Math.max(140, graph.nodes.length * 24) : 0;
      record.x = Math.cos(angle) * radius;
      record.y = Math.sin(angle) * radius;
    }
    nodeUpdates.push(record);
  });
  if (nodeUpdates.length) nodes.update(nodeUpdates);

  const edgeUpdates: Edge[] = [];
  for (const edge of graph.edges) {
    const active = selected?.kind === 'relationship' && selected.id === edge.id;
    const adjacent = selected?.kind === 'character' && (edge.from === selected.id || edge.to === selected.id);
    const record: Edge = {
      id: edge.id, from: edge.from, to: edge.to,
      label: runtime.labelsVisible || active || adjacent ? edge.label : '',
      arrows: edge.arrows, dashes: edge.dashes, smooth: edge.smooth,
      color: {
        color: edge.canonStatus === 'archived' ? palette.muted : palette.gold,
        highlight: palette.cinnabar, hover: palette.cinnabar, inherit: false,
        opacity: dim && !adjacent ? 0.16 : 1,
      },
      width: active ? 3 : 1.5,
      font: { color: active ? palette.cinnabar : palette.ink, background: palette.surface, size: 13, strokeWidth: 0, multi: false, align: 'horizontal' },
    };
    const signature = JSON.stringify(record);
    if (runtime.renderedEdges.get(edge.id) !== signature) {
      runtime.renderedEdges.set(edge.id, signature);
      edgeUpdates.push(record);
    }
  }
  if (edgeUpdates.length) edges.update(edgeUpdates);
  network.setSelection({
    nodes: selected?.kind === 'character' && nodeIds.has(selected.id) ? [selected.id] : [],
    edges: selected?.kind === 'relationship' && edgeIds.has(selected.id) ? [selected.id] : [],
  }, { unselectAll: true, highlightEdges: false });
}

function animation(runtime: CanvasRuntime) {
  return runtime.reducedMotion ? false : { duration: 220, easingFunction: 'easeInOutQuad' as const };
}

export function CharacterRelationCanvas({ characters, relationships, selected, onSelect, focusCharacterId, themeKey }: CharacterRelationCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<CanvasRuntime | null>(null);
  const graph = useMemo(() => buildCharacterRelationGraph(characters, relationships), [characters, relationships]);
  const latest = useRef({ graph, selected, onSelect, focusCharacterId });
  latest.current = { graph, selected, onSelect, focusCharacterId };

  const refreshRef = useRef<() => void>(() => {});
  refreshRef.current = () => {
    const runtime = runtimeRef.current;
    const container = containerRef.current;
    if (!runtime || !container) return;
    syncGraph(runtime, latest.current.graph, latest.current.selected);
    if (!container.clientWidth || !container.clientHeight || !latest.current.graph.nodes.length) return;
    if (!runtime.fitted) {
      runtime.network.fit({ animation: false });
      runtime.fitted = true;
    }
    const focusId = latest.current.focusCharacterId;
    if (!focusId) runtime.focusedId = undefined;
    else if (focusId !== runtime.focusedId && runtime.nodes.get(focusId)) {
      // moveTo, not focus: no camera lock after focusing; dragging remains free.
      runtime.focusedId = focusId;
      runtime.network.moveTo({ position: runtime.network.getPosition(focusId), scale: 1.4, animation: animation(runtime) });
    }
    const visible = runtime.network.getScale() >= LABEL_SCALE;
    if (visible !== runtime.labelsVisible) {
      runtime.labelsVisible = visible;
      syncGraph(runtime, latest.current.graph, latest.current.selected);
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const nodes = new DataSet<Node, 'id'>([]);
    const edges = new DataSet<Edge, 'id'>([]);
    const network = new Network(container, { nodes, edges }, {
      autoResize: false, physics: { enabled: false },
      interaction: { dragNodes: true, dragView: true, zoomView: true, hover: true, keyboard: false, multiselect: false, selectable: true, selectConnectedEdges: false },
      nodes: { chosen: false, labelHighlightBold: false },
      edges: { chosen: false, labelHighlightBold: false, selectionWidth: 0, hoverWidth: 1 },
    });
    const runtime: CanvasRuntime = {
      network, nodes, edges, palette: readPalette(container), reducedMotion: motion.matches,
      labelsVisible: false, fitted: false, renderedNodes: new Map(), renderedEdges: new Map(),
    };
    runtimeRef.current = runtime;
    const refresh = () => refreshRef.current();
    const click = (event: { nodes: (string | number)[]; edges: (string | number)[] }) => {
      const nodeId = event.nodes[0];
      const edgeId = event.edges[0];
      latest.current.onSelect(nodeId !== undefined ? { kind: 'character', id: String(nodeId) }
        : edgeId !== undefined ? { kind: 'relationship', id: String(edgeId) } : null);
    };
    const resize = () => {
      if (!container.clientWidth || !container.clientHeight) return;
      network.setSize(`${container.clientWidth}px`, `${container.clientHeight}px`);
      network.redraw();
      refresh();
    };
    const updateTheme = () => {
      runtime.palette = readPalette(container);
      refresh();
    };
    const updateMotion = () => {
      runtime.reducedMotion = motion.matches;
      // Cancel a camera transition already in flight when reduced motion is enabled.
      if (motion.matches) network.moveTo({ position: network.getViewPosition(), scale: network.getScale(), animation: false });
    };
    network.on('click', click);
    network.on('zoom', refresh);
    network.on('animationFinished', refresh);
    motion.addEventListener('change', updateMotion);
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    // Watch only ancestors, not network's own DOM mutations. Works with optional themeKey too.
    const themeObserver = new MutationObserver(updateTheme);
    for (let ancestor: HTMLElement | null = container; ancestor; ancestor = ancestor.parentElement) {
      themeObserver.observe(ancestor, { attributes: true, attributeFilter: ['data-spirit-theme', 'class', 'style'] });
    }
    resize();
    return () => {
      resizeObserver.disconnect();
      themeObserver.disconnect();
      motion.removeEventListener('change', updateMotion);
      network.off('click', click);
      network.off('zoom', refresh);
      network.off('animationFinished', refresh);
      network.destroy();
      nodes.clear();
      edges.clear();
      runtimeRef.current = null;
    };
  }, []);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (runtime && containerRef.current) runtime.palette = readPalette(containerRef.current);
    refreshRef.current();
  }, [graph, selected, focusCharacterId, themeKey]);

  const zoom = (factor: number) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    runtime.network.moveTo({ scale: Math.min(4, Math.max(0.1, runtime.network.getScale() * factor)), animation: animation(runtime) });
    refreshRef.current();
  };
  const fit = () => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    runtime.network.fit({ animation: animation(runtime) });
    refreshRef.current();
  };

  return (
    <div className="spirit-relation-canvas">
      <div ref={containerRef} className="spirit-relation-canvas-network" role="img" style={{ width: '100%', height: '100%' }} aria-label={`人物关系图，${graph.nodes.length} 位人物，${graph.edges.length} 条关系`} />
      <div className="spirit-relation-canvas-controls" role="group" aria-label="关系图视图控制">
        <button type="button" className="spirit-relation-canvas-control" aria-label="放大关系图" onClick={() => zoom(1.25)} disabled={!graph.nodes.length}>＋</button>
        <button type="button" className="spirit-relation-canvas-control" aria-label="缩小关系图" onClick={() => zoom(0.8)} disabled={!graph.nodes.length}>−</button>
        <button type="button" className="spirit-relation-canvas-control" onClick={fit} disabled={!graph.nodes.length}>适应全图</button>
      </div>
    </div>
  );
}
