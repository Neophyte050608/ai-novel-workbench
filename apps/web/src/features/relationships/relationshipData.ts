import { loadAllRelationships } from '../entities/relationshipQuery';
import type { Character, Relationship, RelationshipListQuery } from '../entities/types';
import type { PaginatedResponse } from '../../shared/api/types';

export type RelationshipDataDependencies = {
  characters: (projectId: string) => Promise<Character[]>;
  relationships: (projectId: string, query: RelationshipListQuery) => Promise<PaginatedResponse<Relationship>>;
};
const defaults: RelationshipDataDependencies = {
  characters: async (projectId) => (await import('../entities/api')).listCharacters(projectId),
  relationships: async (projectId, query) => (await import('../entities/api')).listRelationships(projectId, query),
};

/** Never report the first API page as the whole book. Reject incomplete/unstable pagination. */
export async function loadCharacterRelationshipData(
  projectId: string,
  cancelled: () => boolean = () => false,
  dependencies: RelationshipDataDependencies = defaults,
): Promise<{ characters: Character[]; relationships: Relationship[] } | null> {
  const characters = await dependencies.characters(projectId);
  if (cancelled()) return null;
  const relationships = await loadAllRelationships(projectId, { sourceType: 'character', targetType: 'character' }, cancelled, dependencies.relationships);
  if (!relationships || cancelled()) return null;
  const scopedCharacters = characters.filter((character) => character.projectId === projectId && !character.deletedAt);
  const ids = new Set(scopedCharacters.map((character) => character.id));
  return {
    characters: scopedCharacters,
    relationships: relationships.filter((relationship) => relationship.projectId === projectId && !relationship.deletedAt
      && relationship.sourceType === 'character' && relationship.targetType === 'character'
      && ids.has(relationship.sourceId) && ids.has(relationship.targetId)),
  };
}

export type RelationshipFilters = { canonStatus: string; current: string; relationType: string };
export function filterCharacterRelationships(relationships: Relationship[], filters: RelationshipFilters) {
  return relationships.filter((relationship) => (!filters.canonStatus || relationship.canonStatus === filters.canonStatus)
    && (!filters.current || String(relationship.isCurrent) === filters.current)
    && (!filters.relationType || relationship.relationType === filters.relationType));
}
