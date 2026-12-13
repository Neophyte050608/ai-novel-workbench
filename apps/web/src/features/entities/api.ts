import { apiDelete, apiGet, apiPatch, apiPost } from '../../shared/api/client';
import type { PaginatedResponse } from '../../shared/api/types';
import type * as Entity from './types';

function makeEntityApi<T, Input, Profile = unknown, List = T[], Update = Input>(segment: string) {
  const path = (projectId: string, id?: string) => `/projects/${projectId}/${segment}${id === undefined ? '' : `/${id}`}`;
  return {
    list: (projectId: string) => apiGet<List>(path(projectId)),
    create: (projectId: string, input: Input) => apiPost<T>(path(projectId), input),
    update: (projectId: string, id: string, input: Update) => apiPatch<T>(path(projectId, id), input),
    remove: (projectId: string, id: string) => apiDelete<T>(path(projectId, id)),
    get: (projectId: string, id: string) => apiGet<Profile>(path(projectId, id)),
    profile: (projectId: string, id: string) => apiGet<Profile>(`${path(projectId, id)}/profile`),
    confirm: (projectId: string, id: string) => apiPost<T>(`${path(projectId, id)}/confirm`, {}),
    archive: (projectId: string, id: string) => apiPost<T>(`${path(projectId, id)}/archive`, {}),
  };
}

function makeSubResourceApi<T, Input>(parent: string, child: string) {
  const path = (projectId: string, parentId: string, id?: string) => `/projects/${projectId}/${parent}/${parentId}/${child}${id === undefined ? '' : `/${id}`}`;
  return {
    list: (projectId: string, parentId: string) => apiGet<T[]>(path(projectId, parentId)),
    create: (projectId: string, parentId: string, input: Input) => apiPost<T>(path(projectId, parentId), input),
    update: (projectId: string, parentId: string, id: string, input: Input) => apiPatch<T>(path(projectId, parentId, id), input),
    remove: (projectId: string, parentId: string, id: string) => apiDelete<T>(path(projectId, parentId, id)),
  };
}

export const {
  list: listCharacters, create: createCharacter,
  update: updateCharacter, remove: deleteCharacter,
  profile: getCharacterProfile,
} = makeEntityApi<Entity.Character, Entity.CharacterInput, unknown, Entity.Character[]>('characters');

export const {
  list: listCharacterStates, create: createCharacterState,
  update: updateCharacterState, remove: deleteCharacterState,
} = makeSubResourceApi<Entity.CharacterState, Entity.CharacterStateInput>('characters', 'states');

export const {
  list: listCharacterIdentities, create: createCharacterIdentity,
  update: updateCharacterIdentity, remove: deleteCharacterIdentity,
} = makeSubResourceApi<Entity.CharacterIdentity, Entity.CharacterIdentityInput>('characters', 'identities');

export const {
  list: listLocations, create: createLocation,
  update: updateLocation, remove: deleteLocation,
  confirm: confirmLocation, archive: archiveLocation,
  profile: getLocationProfile,
} = makeEntityApi<Entity.Location, Entity.LocationInput, Entity.LocationProfile, Entity.Location[]>('locations');

export const {
  list: listLocationStates, create: createLocationState,
  update: updateLocationState, remove: deleteLocationState,
} = makeSubResourceApi<Entity.LocationState, Entity.LocationStateInput>('locations', 'states');

export const {
  list: listLocationRules, create: createLocationRule,
  update: updateLocationRule, remove: deleteLocationRule,
} = makeSubResourceApi<Entity.LocationRule, Entity.LocationRuleInput>('locations', 'rules');

export const {
  list: listLocationFactions, create: createLocationFaction,
  update: updateLocationFaction, remove: deleteLocationFaction,
} = makeSubResourceApi<Entity.LocationFaction, Entity.LocationFactionInput>('locations', 'factions');

export const {
  create: createFaction,
  update: updateFaction, remove: deleteFaction,
  confirm: confirmFaction, archive: archiveFaction,
  profile: getFactionProfile,
} = makeEntityApi<Entity.Faction, Entity.FactionInput, Entity.FactionProfile, PaginatedResponse<Entity.Faction> | Entity.Faction[]>('factions');

export function listFactions(projectId: string, query: { page?: number; pageSize?: number } = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => { if (value !== undefined) params.set(key, String(value)); });
  return apiGet<PaginatedResponse<Entity.Faction> | Entity.Faction[]>(`/projects/${projectId}/factions${params.size ? `?${params}` : ''}`);
}

export const {
  list: listFactionStates, create: createFactionState,
  update: updateFactionState, remove: deleteFactionState,
} = makeSubResourceApi<Entity.FactionState, Entity.FactionStateInput>('factions', 'states');

export const {
  list: listFactionMemberships, create: createFactionMembership,
  update: updateFactionMembership, remove: deleteFactionMembership,
} = makeSubResourceApi<Entity.FactionMembership, Entity.FactionMembershipInput>('factions', 'memberships');

export const {
  list: listFactionRelations, create: createFactionRelation,
  update: updateFactionRelation, remove: deleteFactionRelation,
} = makeSubResourceApi<Entity.FactionRelation, Entity.FactionRelationInput>('factions', 'relations');

export const {
  list: listFactionRules, create: createFactionRule,
  update: updateFactionRule, remove: deleteFactionRule,
} = makeSubResourceApi<Entity.FactionRule, Entity.FactionRuleInput>('factions', 'rules');

export const {
  list: listSpecies, create: createSpecies,
  update: updateSpecies, remove: deleteSpecies,
  confirm: confirmSpecies, archive: archiveSpecies,
  profile: getSpeciesProfile,
} = makeEntityApi<Entity.Species, Entity.SpeciesInput, Entity.SpeciesProfile, Entity.Species[]>('species');

export const {
  list: listSpeciesTraits, create: createSpeciesTrait,
  update: updateSpeciesTrait, remove: deleteSpeciesTrait,
} = makeSubResourceApi<Entity.SpeciesTrait, Entity.SpeciesTraitInput>('species', 'traits');

export const {
  list: listSpeciesAbilities, create: createSpeciesAbility,
  update: updateSpeciesAbility, remove: deleteSpeciesAbility,
} = makeSubResourceApi<Entity.SpeciesAbility, Entity.SpeciesAbilityInput>('species', 'abilities');

export const {
  list: listSpeciesRules, create: createSpeciesRule,
  update: updateSpeciesRule, remove: deleteSpeciesRule,
} = makeSubResourceApi<Entity.SpeciesRule, Entity.SpeciesRuleInput>('species', 'rules');

export const {
  list: listStoryItems, create: createStoryItem,
  update: updateStoryItem, remove: deleteStoryItem,
  confirm: confirmStoryItem, archive: archiveStoryItem,
  profile: getStoryItemProfile,
} = makeEntityApi<Entity.StoryItem, Entity.StoryItemInput, Entity.StoryItemProfile, Entity.StoryItem[]>('story-items');

export const {
  list: listStoryItemStates, create: createStoryItemState,
  update: updateStoryItemState, remove: deleteStoryItemState,
} = makeSubResourceApi<Entity.StoryItemState, Entity.StoryItemStateInput>('story-items', 'states');

export const {
  list: listStoryItemRules, create: createStoryItemRule,
  update: updateStoryItemRule, remove: deleteStoryItemRule,
} = makeSubResourceApi<Entity.StoryItemRule, Entity.StoryItemRuleInput>('story-items', 'rules');

export const {
  list: listAbilities, create: createAbility,
  update: updateAbility, remove: deleteAbility,
  confirm: confirmAbility, archive: archiveAbility,
  profile: getAbilityProfile,
} = makeEntityApi<Entity.Ability, Entity.AbilityInput, Entity.AbilityProfile, Entity.Ability[]>('abilities');

export const {
  list: listAbilityRules, create: createAbilityRule,
  update: updateAbilityRule, remove: deleteAbilityRule,
} = makeSubResourceApi<Entity.AbilityRule, Entity.AbilityRuleInput>('abilities', 'rules');

export const {
  create: createRelationship, get: getRelationship,
  update: updateRelationship, remove: deleteRelationship,
  confirm: confirmRelationship, archive: archiveRelationship,
} = makeEntityApi<Entity.Relationship, Entity.RelationshipInput, Entity.Relationship, Entity.Relationship[], Partial<Entity.RelationshipInput>>('relationships');

export const {
  list: listWorldItems, create: createWorldItem,
  update: updateWorldItem, remove: deleteWorldItem,
  confirm: confirmWorldItem, archive: archiveWorldItem,
} = makeEntityApi<Entity.WorldItem, Entity.WorldItemInput, unknown, Entity.WorldItem[]>('world-items');

export const {
  list: listWorldRules, create: createWorldRule,
  update: updateWorldRule, remove: deleteWorldRule,
  confirm: confirmWorldRule, archive: archiveWorldRule,
  profile: getWorldRuleProfile,
} = makeEntityApi<Entity.WorldRule, Entity.WorldRuleInput, Entity.WorldRuleProfile | Entity.WorldRule, Entity.WorldRule[]>('world-rules');

export function listRelationships(projectId: string, query: Entity.RelationshipListQuery = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  });
  const suffix = params.toString() ? `?${params.toString()}` : '';
  return apiGet<PaginatedResponse<Entity.Relationship>>(`/projects/${projectId}/relationships${suffix}`);
}
