import { useEffect, useMemo, useRef } from 'react';
import { Network, type Edge, type Node } from 'vis-network';
import { DataSet } from 'vis-data';
import type { Character, Relationship } from '../entities/types';
import { relationshipTypeOptionsFor } from '../entities/relationships';
import {
  buildEgoGraph,
  type CharacterRelationSelection,
  type EgoGraph,
  type EgoOptions,
} from './graphModel';

export type { CharacterRelationSelection } from './graphModel';

export interface CharacterRelationCanvasProps {
  characters: Character[];
  relationships: Relationship[];
  selected: CharacterRelationSelection;
  onSelect: (selection: CharacterRelationSelection) => void;
  onFocusChange: (characterId: string) => void;
  egoOptions: EgoOptions;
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
  fitted: boolean;
  renderedNodes: Map<string, string>;
  renderedEdges: Map<string, string>;
  hoveredNodeId?: string;
}

const relationLabels = new Map(relationshipTypeOptionsFor('character').map((option) => [option.value, option.label]));
function relationLabel(value: string) { return relationLabels.get(value) ?? value; }

function readPalette(element: HTMLElement): Palette {
  const style = getComputedStyle(element);
  // Defaults are only for an unthemed host; normal rendering reads inherited tokens.
  const token = (name: string, fallback: string) => style.getPropertyValue(`--spirit-${name}`).trim() || fallback;
  return {
    surface: token('surface', '#fbf8f1'), ink: token('ink', '#2b2a30'),
    muted: token('ink-3', '#6a6570'), border: token('border-strong', '#cfc5b3'),
    gold: token('gold', '#a58449'), cinnabar: token('cinnabar', '#b5473a'),
  };
}

function alpha(opacity: number) { return opacity; }

function connectedToFocus(edge: Relationship, focusId: string) {
  return edge.sourceId === focusId || edge.targetId === focusId;
}

function syncGraph(runtime: CanvasRuntime, graph: EgoGraph, relationships: Relationship[], charactersById: Map<string, Character>, selected: CharacterRelationSelection, focusId: string) {
  const { nodes, edges, palette, network } = runtime;
  const nodeIds = new Set(graph.nodes.map(node => node.id));
  const edgeIdSet = new Set(graph.edgeIds);
  const relationshipById = new Map(relationships.map(relationship => [relationship.id, relationship]));
  const visibleRelationships = graph.edgeIds.map(id => relationshipById.get(id)).filter((relationship): relationship is Relationship => Boolean(relationship));
  const neighborIds = new Set<string>();
  const connectedEdgeIds = new Set<string>();
  if (runtime.hoveredNodeId && nodeIds.has(runtime.hoveredNodeId)) {
    neighborIds.add(runtime.hoveredNodeId);
    for (const relationship of visibleRelationships) {
      if (relationship.sourceId === runtime.hoveredNodeId || relationship.targetId === runtime.hoveredNodeId) {
        connectedEdgeIds.add(relationship.id);
        neighborIds.add(relationship.sourceId);
        neighborIds.add(relationship.targetId);
      }
    }
  }
  const dim = neighborIds.size > 0;

  const staleEdges = edges.getIds().filter(id => !edgeIdSet.has(String(id)));
  const staleNodes = nodes.getIds().filter(id => !nodeIds.has(String(id)));
  edges.remove(staleEdges);
  nodes.remove(staleNodes);
  staleEdges.forEach(id => runtime.renderedEdges.delete(String(id)));
  staleNodes.forEach(id => runtime.renderedNodes.delete(String(id)));

  const nodeUpdates: Node[] = [];
  for (const egoNode of graph.nodes) {
    const character = charactersById.get(egoNode.id);
    const active = selected?.kind === 'character' && selected.id === egoNode.id;
    const focused = egoNode.tier === 0;
    const nodeOpacity = dim && !neighborIds.has(egoNode.id) ? 0.2 : egoNode.tier === 2 ? 0.8 : 1;
    const record: Node = {
      id: egoNode.id,
      label: character?.name ?? egoNode.id,
      shape: 'box',
      x: egoNode.x,
      y: egoNode.y,
      fixed: true,
      opacity: alpha(nodeOpacity),
      margin: { top: egoNode.tier === 2 ? 7 : 10, right: egoNode.tier === 2 ? 7 : 10, bottom: egoNode.tier === 2 ? 7 : 10, left: egoNode.tier === 2 ? 7 : 10 },
      color: {
        background: focused ? palette.ink : palette.surface,
        border: focused ? palette.ink : egoNode.tier === 1 ? palette.gold : palette.border,
        highlight: { background: focused ? palette.ink : palette.surface, border: palette.cinnabar },
        hover: { background: focused ? palette.ink : palette.surface, border: palette.gold },
      },
      borderWidth: active ? 3 : egoNode.tier === 1 ? 2 : 1,
      shapeProperties: { borderDashes: character?.canonStatus === 'confirmed' ? false : [6, 5] },
      font: { color: focused ? palette.surface : palette.ink, size: focused ? 16 : egoNode.tier === 2 ? 11 : 13, face: 'sans-serif', strokeWidth: 0, multi: false },
    };
    const signature = JSON.stringify(record);
    if (runtime.renderedNodes.get(egoNode.id) !== signature) {
      runtime.renderedNodes.set(egoNode.id, signature);
      nodeUpdates.push(record);
    }
  }
  if (nodeUpdates.length) nodes.update(nodeUpdates);

  const edgeUpdates: Edge[] = [];
  for (const relationship of visibleRelationships) {
    const active = selected?.kind === 'relationship' && selected.id === relationship.id;
    const focusEdge = connectedToFocus(relationship, focusId);
    const edgeOpacity = dim && !connectedEdgeIds.has(relationship.id) ? 0.16 : 1;
    const strength = relationship.strength ?? 5;
    const record: Edge = {
      id: relationship.id,
      from: relationship.sourceId,
      to: relationship.targetId,
      label: focusEdge ? relationLabel(relationship.relationType) : '',
      arrows: { from: relationship.direction === 'bidirectional', to: relationship.direction === 'directed' || relationship.direction === 'bidirectional' },
      dashes: relationship.canonStatus === 'confirmed' ? false : [8, 6],
      smooth: false,
      color: {
        color: focusEdge ? palette.gold : palette.border,
        highlight: palette.cinnabar,
        hover: palette.cinnabar,
        inherit: false,
        opacity: alpha(edgeOpacity),
      },
      width: active ? Math.max(2.4, 0.6 + strength * 0.22) : focusEdge ? 0.6 + strength * 0.22 : 1,
      font: { color: palette.ink, background: palette.surface, size: 12, strokeWidth: 0, multi: false, align: 'horizontal' },
    };
    const signature = JSON.stringify(record);
    if (runtime.renderedEdges.get(relationship.id) !== signature) {
      runtime.renderedEdges.set(relationship.id, signature);
      edgeUpdates.push(record);
    }
  }
  if (edgeUpdates.length) edges.update(edgeUpdates);
  network.setSelection({
    nodes: selected?.kind === 'character' && nodeIds.has(selected.id) ? [selected.id] : [],
    edges: selected?.kind === 'relationship' && edgeIdSet.has(selected.id) ? [selected.id] : [],
  }, { unselectAll: true, highlightEdges: false });
}

function animation(runtime: CanvasRuntime) {
  return runtime.reducedMotion ? false : { duration: 220, easingFunction: 'easeInOutQuad' as const };
}

function focusAnimation(runtime: CanvasRuntime) {
  return runtime.reducedMotion ? false : { duration: 400, easingFunction: 'easeInOutQuad' as const };
}

export function CharacterRelationCanvas({ characters, relationships, selected, onSelect, onFocusChange, egoOptions, themeKey }: CharacterRelationCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<CanvasRuntime | null>(null);
  const graph = useMemo(() => buildEgoGraph(characters, relationships, egoOptions), [characters, relationships, egoOptions]);
  const charactersById = useMemo(() => new Map(characters.map((character) => [character.id, character])), [characters]);
  const latest = useRef({ graph, selected, onSelect, onFocusChange, relationships, charactersById, focusId: egoOptions.focusId });
  latest.current = { graph, selected, onSelect, onFocusChange, relationships, charactersById, focusId: egoOptions.focusId };

  const refreshRef = useRef<() => void>(() => {});
  refreshRef.current = () => {
    const runtime = runtimeRef.current;
    const container = containerRef.current;
    if (!runtime || !container) return;
    syncGraph(runtime, latest.current.graph, latest.current.relationships, latest.current.charactersById, latest.current.selected, latest.current.focusId);
    if (!container.clientWidth || !container.clientHeight || !latest.current.graph.nodes.length) return;
    if (!runtime.fitted) {
      runtime.network.fit({ animation: false });
      runtime.fitted = true;
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const nodes = new DataSet<Node, 'id'>([]);
    const edges = new DataSet<Edge, 'id'>([]);
    const network = new Network(container, { nodes, edges }, {
      autoResize: false,
      physics: { enabled: false },
      interaction: { dragNodes: false, dragView: true, zoomView: true, hover: true, keyboard: false, multiselect: false, selectable: true, selectConnectedEdges: false },
      nodes: { chosen: false, labelHighlightBold: false },
      edges: { chosen: false, labelHighlightBold: false, selectionWidth: 0, hoverWidth: 1 },
    });
    const runtime: CanvasRuntime = {
      network, nodes, edges, palette: readPalette(container), reducedMotion: motion.matches,
      fitted: false, renderedNodes: new Map(), renderedEdges: new Map(),
    };
    runtimeRef.current = runtime;
    const refresh = () => refreshRef.current();
    const click = (event: { nodes: (string | number)[]; edges: (string | number)[] }) => {
      const nodeId = event.nodes[0];
      const edgeId = event.edges[0];
      if (nodeId !== undefined) {
        const id = String(nodeId);
        latest.current.onSelect({ kind: 'character', id });
        latest.current.onFocusChange(id);
        window.setTimeout(() => network.fit({ animation: focusAnimation(runtime) }), 0);
        return;
      }
      latest.current.onSelect(edgeId !== undefined ? { kind: 'relationship', id: String(edgeId) } : null);
    };
    const doubleClick = (event: { nodes: (string | number)[]; edges: (string | number)[] }) => {
      const nodeId = event.nodes[0];
      const edgeId = event.edges[0];
      latest.current.onSelect(nodeId !== undefined ? { kind: 'character', id: String(nodeId) }
        : edgeId !== undefined ? { kind: 'relationship', id: String(edgeId) } : null);
    };
    const hoverNode = (event: { node: string | number }) => {
      runtime.hoveredNodeId = String(event.node);
      refresh();
    };
    const blurNode = () => {
      runtime.hoveredNodeId = undefined;
      refresh();
    };
    const resize = () => {
      if (!container.clientWidth || !container.clientHeight) return;
      network.setSize(`${container.clientWidth}px`, `${container.clientHeight}px`);
      network.redraw();
      refresh();
    };
    const updateTheme = () => {
      runtime.palette = readPalette(container);
      runtime.renderedNodes.clear();
      runtime.renderedEdges.clear();
      refresh();
    };
    const updateMotion = () => {
      runtime.reducedMotion = motion.matches;
      if (motion.matches) network.moveTo({ position: network.getViewPosition(), scale: network.getScale(), animation: false });
    };
    network.on('click', click);
    network.on('doubleClick', doubleClick);
    network.on('hoverNode', hoverNode);
    network.on('blurNode', blurNode);
    motion.addEventListener('change', updateMotion);
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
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
      network.off('doubleClick', doubleClick);
      network.off('hoverNode', hoverNode);
      network.off('blurNode', blurNode);
      network.destroy();
      nodes.clear();
      edges.clear();
      runtimeRef.current = null;
    };
  }, []);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (runtime && containerRef.current) {
      runtime.palette = readPalette(containerRef.current);
      runtime.fitted = false;
      runtime.renderedNodes.clear();
      runtime.renderedEdges.clear();
    }
    refreshRef.current();
  }, [graph, selected, themeKey]);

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
      <div ref={containerRef} className="spirit-relation-canvas-network" role="img" style={{ width: '100%', height: '100%' }} aria-label={`人物关系图，${graph.nodes.length} 位人物，${graph.edgeIds.length} 条关系`} />
      <div className="spirit-relation-canvas-controls" role="group" aria-label="关系图视图控制">
        <button type="button" className="spirit-relation-canvas-control" aria-label="放大关系图" onClick={() => zoom(1.25)} disabled={!graph.nodes.length}>＋</button>
        <button type="button" className="spirit-relation-canvas-control" aria-label="缩小关系图" onClick={() => zoom(0.8)} disabled={!graph.nodes.length}>−</button>
        <button type="button" className="spirit-relation-canvas-control" onClick={fit} disabled={!graph.nodes.length}>适应全图</button>
      </div>
    </div>
  );
}
