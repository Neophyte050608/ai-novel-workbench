import type { Character, Relationship } from '../entities/types';

export type CharacterRelationSelection = { kind: 'character' | 'relationship'; id: string } | null;

export interface CharacterGraphNode {
  id: string;
  label: string;
}

export interface CharacterGraphEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  canonStatus: string;
  arrows: { from: boolean; to: boolean };
  dashes: false | number[];
  smooth: { enabled: boolean; type: 'curvedCW' | 'curvedCCW'; roundness: number };
}

export interface CharacterRelationGraph {
  nodes: CharacterGraphNode[];
  edges: CharacterGraphEdge[];
}

export type EgoOptions = {
  focusId: string;
  depth: 1 | 2;
  minImportance: number;
  relationTypes: Set<string> | null;
  confirmedOnly: boolean;
  ring2Limit?: number;
};

export type EgoNode = { id: string; tier: 0 | 1 | 2; x: number; y: number };

export interface EgoGraph {
  nodes: EgoNode[];
  edgeIds: string[];
  hiddenRing2: number;
}

const compareIds = (a: { id: string }, b: { id: string }) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
const compareText = (a: string, b: string) => a.localeCompare(b, 'zh-Hans-CN');

function validCharacterRelationship(relationship: Relationship, charactersById: Map<string, Character>) {
  if (relationship.deletedAt || relationship.sourceType !== 'character' || relationship.targetType !== 'character'
    || relationship.sourceId === relationship.targetId) return false;
  const source = charactersById.get(relationship.sourceId);
  const target = charactersById.get(relationship.targetId);
  return source?.projectId === relationship.projectId && target?.projectId === relationship.projectId;
}

function endpointImportance(charactersById: Map<string, Character>, relationship: Relationship, focusId: string) {
  const otherId = otherEndpoint(relationship, focusId);
  return otherId ? charactersById.get(otherId)?.importance ?? 0 : 0;
}

function passesEgoRelationFilters(relationship: Relationship, opts: EgoOptions) {
  if (opts.confirmedOnly && relationship.canonStatus !== 'confirmed') return false;
  if (opts.relationTypes && !opts.relationTypes.has(relationship.relationType)) return false;
  return true;
}

function passesEndpointImportance(relationship: Relationship, anchorId: string, opts: EgoOptions, charactersById: Map<string, Character>) {
  return endpointImportance(charactersById, relationship, anchorId) >= opts.minImportance;
}

function otherEndpoint(relationship: Relationship, characterId: string) {
  if (relationship.sourceId === characterId) return relationship.targetId;
  if (relationship.targetId === characterId) return relationship.sourceId;
  return null;
}

function ellipsePoint(index: number, count: number, rx: number, ry: number) {
  const angle = -Math.PI / 2 + index * Math.PI * 2 / Math.max(1, count);
  return { x: Math.cos(angle) * rx, y: Math.sin(angle) * ry, angle };
}

function bestByCharacter(candidates: Map<string, Relationship[]>) {
  const best = new Map<string, Relationship>();
  for (const [id, relationships] of candidates) {
    best.set(id, [...relationships].sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0) || compareText(a.relationType, b.relationType) || compareIds(a, b))[0]);
  }
  return best;
}

export function buildEgoGraph(
  characters: readonly Character[],
  relationships: readonly Relationship[],
  opts: EgoOptions,
): EgoGraph {
  const charactersById = new Map(characters.filter(character => !character.deletedAt).map(character => [character.id, character]));
  if (!charactersById.has(opts.focusId)) return { nodes: [], edgeIds: [], hiddenRing2: 0 };

  const valid = [...new Map(relationships.filter(relationship => validCharacterRelationship(relationship, charactersById) && passesEgoRelationFilters(relationship, opts))
    .map(relationship => [relationship.id, relationship])).values()].sort(compareIds);
  const directCandidates = new Map<string, Relationship[]>();
  for (const relationship of valid) {
    const otherId = otherEndpoint(relationship, opts.focusId);
    if (!otherId || !passesEndpointImportance(relationship, opts.focusId, opts, charactersById)) continue;
    const group = directCandidates.get(otherId) ?? [];
    group.push(relationship);
    directCandidates.set(otherId, group);
  }
  const directBest = bestByCharacter(directCandidates);
  const ring1Ids = [...directBest.keys()].sort((a, b) => {
    const left = directBest.get(a)!;
    const right = directBest.get(b)!;
    return compareText(left.relationType, right.relationType)
      || (right.importance ?? 0) - (left.importance ?? 0)
      || compareText(charactersById.get(a)?.name ?? a, charactersById.get(b)?.name ?? b)
      || compareText(a, b);
  });
  const nodes: EgoNode[] = [{ id: opts.focusId, tier: 0, x: 0, y: 0 }];
  const ring1Angles = new Map<string, number>();
  ring1Ids.forEach((id, index) => {
    const point = ellipsePoint(index, ring1Ids.length, 260, 220);
    ring1Angles.set(id, point.angle);
    nodes.push({ id, tier: 1, x: point.x, y: point.y });
  });

  let hiddenRing2 = 0;
  if (opts.depth === 2 && ring1Ids.length) {
    const used = new Set([opts.focusId, ...ring1Ids]);
    const ring2Candidates = new Map<string, { relationships: Relationship[]; parentAngles: number[] }>();
    for (const relationship of valid) {
      const endpoints = [relationship.sourceId, relationship.targetId] as const;
      const parentId = endpoints.find(id => ring1Angles.has(id));
      const childId = parentId ? endpoints.find(id => id !== parentId) : undefined;
      if (!parentId || !childId || used.has(childId) || !charactersById.has(childId) || !passesEndpointImportance(relationship, parentId, opts, charactersById)) continue;
      const record = ring2Candidates.get(childId) ?? { relationships: [], parentAngles: [] };
      record.relationships.push(relationship);
      record.parentAngles.push(ring1Angles.get(parentId)!);
      ring2Candidates.set(childId, record);
    }
    const ranked = [...ring2Candidates.entries()].map(([id, record]) => ({
      id,
      importance: Math.max(...record.relationships.map(relationship => relationship.importance ?? 0)),
      parentAngle: record.parentAngles.reduce((sum, angle) => sum + angle, 0) / record.parentAngles.length,
    })).sort((a, b) => b.importance - a.importance || compareText(charactersById.get(a.id)?.name ?? a.id, charactersById.get(b.id)?.name ?? b.id) || compareText(a.id, b.id));
    const limit = opts.ring2Limit ?? 28;
    const visibleRing2 = ranked.slice(0, Math.max(0, limit)).sort((a, b) => a.parentAngle - b.parentAngle || b.importance - a.importance || compareText(a.id, b.id));
    hiddenRing2 = Math.max(0, ranked.length - visibleRing2.length);
    visibleRing2.forEach((record, index) => {
      const point = ellipsePoint(index, visibleRing2.length, 480, 380);
      nodes.push({ id: record.id, tier: 2, x: point.x, y: point.y });
    });
  }

  const nodeTiers = new Map(nodes.map(node => [node.id, node.tier]));
  const edgeIds = valid.filter(relationship => {
    const sourceTier = nodeTiers.get(relationship.sourceId);
    const targetTier = nodeTiers.get(relationship.targetId);
    if (sourceTier === undefined || targetTier === undefined) return false;
    return sourceTier <= 1 || targetTier <= 1;
  }).map(relationship => relationship.id).sort(compareText);
  return { nodes, edgeIds, hiddenRing2 };
}

export function selectVisibleFocusRelationships(relationships: readonly Relationship[], graph: EgoGraph, focusId: string): Relationship[] {
  const visibleEdgeIds = new Set(graph.edgeIds);
  return relationships.filter((relationship) => visibleEdgeIds.has(relationship.id) && otherEndpoint(relationship, focusId) !== null);
}

/** Valid means resolvable, non-deleted character endpoints in the same project.
 * Historical and archived relations remain visible; isCurrent is not a graph filter.
 * sourceType is an endpoint discriminator, never provenance.
 */
export function buildCharacterRelationGraph(
  characters: readonly Character[],
  relationships: readonly Relationship[],
): CharacterRelationGraph {
  const charactersById = new Map(characters.filter(character => !character.deletedAt).map(character => [character.id, character]));
  const nodes = [...charactersById.values()].sort(compareIds).map(character => ({ id: character.id, label: character.name }));
  const valid = [...new Map(relationships.filter(relationship => {
    if (relationship.deletedAt || relationship.sourceType !== 'character' || relationship.targetType !== 'character'
      || relationship.sourceId === relationship.targetId) return false;
    const source = charactersById.get(relationship.sourceId);
    const target = charactersById.get(relationship.targetId);
    return source?.projectId === relationship.projectId && target?.projectId === relationship.projectId;
  }).map(relationship => [relationship.id, relationship])).values()].sort(compareIds);

  // Group unordered endpoint pairs, so opposite directions share the same lanes.
  const groups = new Map<string, Relationship[]>();
  for (const relationship of valid) {
    const key = JSON.stringify([relationship.sourceId, relationship.targetId].sort());
    const group = groups.get(key) ?? [];
    group.push(relationship);
    groups.set(key, group);
  }
  const edges: CharacterGraphEdge[] = [];
  for (const group of groups.values()) {
    group.forEach((relationship, index) => {
      const lane = index - (group.length - 1) / 2;
      const orientedLane = lane * (relationship.sourceId < relationship.targetId ? 1 : -1);
      edges.push({
        id: relationship.id, from: relationship.sourceId, to: relationship.targetId,
        label: relationship.relationType, canonStatus: relationship.canonStatus,
        arrows: { from: relationship.direction === 'bidirectional', to: relationship.direction === 'directed' || relationship.direction === 'bidirectional' },
        dashes: relationship.canonStatus === 'confirmed' ? false : relationship.canonStatus === 'archived' ? [2, 6] : [8, 6],
        smooth: {
          enabled: lane !== 0, type: orientedLane >= 0 ? 'curvedCW' : 'curvedCCW',
          roundness: Math.abs(lane) / (Math.abs(lane) + 3),
        },
      });
    });
  }
  return { nodes, edges: edges.sort(compareIds) };
}

export function getCharacterNeighborhood(graph: CharacterRelationGraph, characterId: string): Set<string> {
  const neighbors = new Set<string>();
  if (!graph.nodes.some(node => node.id === characterId)) return neighbors;
  neighbors.add(characterId);
  for (const edge of graph.edges) {
    if (edge.from === characterId) neighbors.add(edge.to);
    if (edge.to === characterId) neighbors.add(edge.from);
  }
  return neighbors;
}
