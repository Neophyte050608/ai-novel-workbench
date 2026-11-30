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

const compareIds = (a: { id: string }, b: { id: string }) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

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
