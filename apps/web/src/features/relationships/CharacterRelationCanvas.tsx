import { useEffect, useMemo, useRef } from 'react';
import { Network, type Edge, type Node } from 'vis-network/esnext';
import { DataSet } from 'vis-data/esnext';
import type { Character, Relationship } from '../entities/types';
import { characterRelationLabel as relationLabel } from '../entities/relationships';
import {
  type CharacterRelationSelection,
  type EgoGraph,
} from './graphModel';
import { centeredGraphView, createGraphTransition, sampleGraphTransition, type GraphPoint, type GraphTransition } from './graphMotion';

export type { CharacterRelationSelection } from './graphModel';

export interface CharacterRelationCanvasProps {
  characters: Character[];
  relationships: Relationship[];
  selected: CharacterRelationSelection;
  onSelect: (selection: CharacterRelationSelection) => void;
  onFocusChange: (characterId: string) => void;
  graph: EgoGraph;
  focusId: string;
  onOpenCharacter?: (characterId: string) => void;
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
  positions: Map<string, GraphPoint>;
  transition?: GraphTransition;
  frame?: number;
  edgeOpacity: number;
  graphKey?: string;
  focusId?: string;
  animateCamera: boolean;
}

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

function connectedToFocus(edge: Relationship, focusId: string) {
  return edge.sourceId === focusId || edge.targetId === focusId;
}

function fadedColor(color: string, opacity: number) {
  const hex = color.replace('#', '');
  if (/^[0-9a-f]{6}$/i.test(hex)) {
    return `rgba(${parseInt(hex.slice(0, 2), 16)},${parseInt(hex.slice(2, 4), 16)},${parseInt(hex.slice(4, 6), 16)},${opacity})`;
  }
  return color;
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
    const nodeOpacity = dim && !neighborIds.has(egoNode.id) ? 0.25 : egoNode.tier === 2 ? 0.75 : 1;
    const position = runtime.positions.get(egoNode.id) ?? egoNode;
    const cardWidth = focused ? 96 : egoNode.tier === 1 ? 74 : 60;
    const record: Node = {
      id: egoNode.id,
      label: character?.name ?? egoNode.id,
      shape: 'box',
      x: position.x,
      y: position.y,
      fixed: true,
      opacity: nodeOpacity,
      margin: { top: focused ? 10 : 7, right: 6, bottom: focused ? 10 : 7, left: 6 },
      widthConstraint: { minimum: cardWidth - 12, maximum: Math.max(cardWidth - 12, 100) },
      color: {
        background: focused ? palette.ink : palette.surface,
        border: focused ? palette.ink : egoNode.tier === 1 ? palette.gold : palette.border,
        highlight: { background: focused ? palette.ink : palette.surface, border: palette.cinnabar },
        hover: { background: focused ? palette.ink : palette.surface, border: palette.gold },
      },
      borderWidth: active ? 2 : 1,
      shapeProperties: { borderRadius: 4, borderDashes: character?.canonStatus === 'confirmed' ? false : [3, 3] },
      font: { color: focused ? palette.surface : egoNode.tier === 2 ? palette.muted : palette.ink, size: focused ? 15 : egoNode.tier === 2 ? 10.5 : 12, face: "'Noto Serif SC','Songti SC','STSong',serif", strokeWidth: 0, multi: false },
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
    const edgeOpacity = (dim && !connectedEdgeIds.has(relationship.id) ? 0.08 : focusEdge ? 0.75 : 0.6) * runtime.edgeOpacity;
    const strength = relationship.strength ?? 5;
    const record: Edge = {
      id: relationship.id,
      from: relationship.sourceId,
      to: relationship.targetId,
      label: focusEdge ? relationship.label || relationLabel(relationship.relationType) : '',
      arrows: { from: relationship.direction === 'bidirectional', to: relationship.direction === 'directed' || relationship.direction === 'bidirectional' },
      dashes: relationship.canonStatus === 'confirmed' ? false : [4, 4],
      smooth: { enabled: true, type: 'curvedCW', roundness: 0.08 },
      color: {
        color: focusEdge ? palette.gold : palette.border,
        highlight: palette.cinnabar,
        hover: palette.cinnabar,
        inherit: false,
        opacity: edgeOpacity,
      },
      width: active ? Math.max(2.4, 0.6 + strength * 0.22) : focusEdge ? 0.6 + strength * 0.22 : 1,
      font: { color: fadedColor(palette.muted, edgeOpacity), background: fadedColor(palette.surface, edgeOpacity), size: 10.5, face: "'Noto Serif SC','Songti SC','STSong',serif", strokeWidth: 0, multi: false, align: 'horizontal' },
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

export function CharacterRelationCanvas({ characters, relationships, selected, onSelect, onFocusChange, graph, focusId, onOpenCharacter }: CharacterRelationCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<CanvasRuntime | null>(null);
  const charactersById = useMemo(() => new Map(characters.map((character) => [character.id, character])), [characters]);
  const latest = useRef({ graph, selected, onSelect, onFocusChange, onOpenCharacter, relationships, charactersById, focusId });
  latest.current = { graph, selected, onSelect, onFocusChange, onOpenCharacter, relationships, charactersById, focusId };

  const refreshRef = useRef<() => void>(() => {});
  refreshRef.current = () => {
    const runtime = runtimeRef.current;
    const container = containerRef.current;
    if (!runtime || !container) return;
    syncGraph(runtime, latest.current.graph, latest.current.relationships, latest.current.charactersById, latest.current.selected, latest.current.focusId);
    if (!container.clientWidth || !container.clientHeight || !latest.current.graph.nodes.length) return;
    if (!runtime.fitted && !runtime.transition) {
      const view = centeredGraphView(latest.current.graph, container.clientWidth, container.clientHeight);
      runtime.network.moveTo({ position: { x: view.x, y: view.y }, scale: view.scale, animation: false });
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
      positions: new Map(), edgeOpacity: 1, animateCamera: false,
    };
    runtimeRef.current = runtime;
    const refresh = () => refreshRef.current();
    const cancelFrame = () => {
      if (runtime.frame !== undefined) window.cancelAnimationFrame(runtime.frame);
      runtime.frame = undefined;
    };
    type GraphClick = { nodes: (string | number)[]; edges: (string | number)[]; pointer?: { DOM?: GraphPoint } };
    let clickedCharacter: { id: string; at: number; point: GraphPoint } | undefined;
    const sameGesture = (event: GraphClick) => {
      const point = event.pointer?.DOM;
      return clickedCharacter && point && performance.now() - clickedCharacter.at <= 350
        && Math.hypot(point.x - clickedCharacter.point.x, point.y - clickedCharacter.point.y) <= 25;
    };
    const interruptCamera = () => { runtime.animateCamera = false; clickedCharacter = undefined; };
    const click = (event: GraphClick) => {
      // The first tap moves the card. Keep the original target for the second
      // tap rather than letting the new hit-test select a different person.
      if (runtime.transition && sameGesture(event)) return;
      const nodeId = event.nodes[0];
      const edgeId = event.edges[0];
      if (nodeId !== undefined) {
        const id = String(nodeId);
        clickedCharacter = event.pointer?.DOM ? { id, at: performance.now(), point: { ...event.pointer.DOM } } : undefined;
        runtime.hoveredNodeId = undefined;
        latest.current.onSelect({ kind: 'character', id });
        latest.current.onFocusChange(id);
        return;
      }
      latest.current.onSelect(edgeId !== undefined ? { kind: 'relationship', id: String(edgeId) } : null);
    };
    const doubleClick = (event: GraphClick) => {
      const nodeId = sameGesture(event) ? clickedCharacter?.id : event.nodes[0];
      const edgeId = event.edges[0];
      clickedCharacter = undefined;
      if (nodeId !== undefined) latest.current.onOpenCharacter?.(String(nodeId));
      else latest.current.onSelect(edgeId !== undefined ? { kind: 'relationship', id: String(edgeId) } : null);
    };
    const hoverNode = (event: { node: string | number }) => {
      if (runtime.transition) return;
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
      if (motion.matches && runtime.transition) {
        cancelFrame();
        const transition = runtime.transition;
        runtime.positions = new Map(transition.graph.nodes.map(node => [node.id, { x: node.x, y: node.y }]));
        runtime.edgeOpacity = 1;
        runtime.transition = undefined;
        if (runtime.animateCamera) network.moveTo({ position: { x: transition.toView.x, y: transition.toView.y }, scale: transition.toView.scale, animation: false });
        refresh();
      }
    };
    const drawRings = (ctx: CanvasRenderingContext2D) => {
      if (!latest.current.graph.nodes.length) return;
      ctx.save();
      ctx.strokeStyle = runtime.palette.gold;
      ctx.globalAlpha = 0.18;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 6]);
      for (const [rx, ry] of latest.current.graph.nodes.some(node => node.tier === 2) ? [[185, 170], [345, 270]] : [[185, 170]]) {
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    };
    network.on('click', click);
    network.on('doubleClick', doubleClick);
    network.on('hoverNode', hoverNode);
    network.on('blurNode', blurNode);
    network.on('beforeDrawing', drawRings);
    network.on('dragStart', interruptCamera);
    network.on('zoom', interruptCamera);
    motion.addEventListener('change', updateMotion);
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    const themeObserver = new MutationObserver(updateTheme);
    for (let ancestor: HTMLElement | null = container; ancestor; ancestor = ancestor.parentElement) {
      themeObserver.observe(ancestor, { attributes: true, attributeFilter: ['data-spirit-theme', 'data-theme', 'theme-mode', 'class', 'style'] });
    }
    resize();
    return () => {
      cancelFrame();
      resizeObserver.disconnect();
      themeObserver.disconnect();
      motion.removeEventListener('change', updateMotion);
      network.off('click', click);
      network.off('doubleClick', doubleClick);
      network.off('hoverNode', hoverNode);
      network.off('blurNode', blurNode);
      network.off('beforeDrawing', drawRings);
      network.off('dragStart', interruptCamera);
      network.off('zoom', interruptCamera);
      network.destroy();
      nodes.clear();
      edges.clear();
      runtimeRef.current = null;
    };
  }, []);

  useEffect(() => {
    const runtime = runtimeRef.current;
    const container = containerRef.current;
    if (!runtime || !container) return;
    const key = JSON.stringify([focusId, graph.nodes, graph.edgeIds]);
    if (key === runtime.graphKey) return;
    if (runtime.frame !== undefined) window.cancelAnimationFrame(runtime.frame);
    runtime.frame = undefined;
    const first = !runtime.fitted;
    const focusChanged = focusId !== runtime.focusId;
    runtime.graphKey = key;
    runtime.focusId = focusId;
    runtime.hoveredNodeId = undefined;
    const currentView = { ...runtime.network.getViewPosition(), scale: runtime.network.getScale() };
    const centered = centeredGraphView(graph, container.clientWidth, container.clientHeight);
    const targetView = first || focusChanged ? centered : currentView;
    runtime.animateCamera = first || focusChanged;
    if (runtime.reducedMotion || !graph.nodes.length) {
      runtime.transition = undefined;
      runtime.positions = new Map(graph.nodes.map(node => [node.id, { x: node.x, y: node.y }]));
      runtime.edgeOpacity = 1;
      if (graph.nodes.length && runtime.animateCamera) runtime.network.moveTo({ position: { x: targetView.x, y: targetView.y }, scale: targetView.scale, animation: false });
      runtime.fitted = graph.nodes.length > 0;
      refreshRef.current();
      return;
    }
    const transition = createGraphTransition(runtime.positions, graph, first ? centered : currentView, targetView, performance.now());
    runtime.transition = transition;
    runtime.fitted = true;
    const drawFrame = (now: number) => {
      if (runtimeRef.current !== runtime || runtime.transition !== transition) return;
      const frame = sampleGraphTransition(transition, now);
      runtime.positions = frame.positions;
      runtime.edgeOpacity = frame.edgeOpacity;
      if (runtime.animateCamera) runtime.network.moveTo({ position: { x: frame.view.x, y: frame.view.y }, scale: frame.view.scale, animation: false });
      refreshRef.current();
      if (frame.done) { runtime.transition = undefined; runtime.frame = undefined; }
      else runtime.frame = window.requestAnimationFrame(drawFrame);
    };
    drawFrame(transition.startedAt);
  }, [focusId, graph]);

  useEffect(() => { refreshRef.current(); }, [selected, relationships, charactersById]);

  const zoom = (factor: number) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    runtime.animateCamera = false;
    runtime.network.moveTo({ scale: Math.min(4, Math.max(0.1, runtime.network.getScale() * factor)), animation: animation(runtime) });
    refreshRef.current();
  };
  const fit = () => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    runtime.animateCamera = false;
    const container = containerRef.current;
    if (!container) return;
    const view = centeredGraphView(latest.current.graph, container.clientWidth, container.clientHeight);
    runtime.network.moveTo({ position: { x: view.x, y: view.y }, scale: view.scale, animation: animation(runtime) });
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
