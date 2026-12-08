import { apiDelete, apiGet, apiPatch, apiPost } from '../../shared/api/client';
import type { PaginatedResponse } from '../../shared/api/types';
import type {
  Ability, AbilityInput, AbilityProfile, AbilityRule, AbilityRuleInput, Character, CharacterIdentity,
  CharacterIdentityInput, CharacterInput, CharacterState, CharacterStateInput, Faction, FactionInput,
  FactionMembership, FactionMembershipInput, FactionProfile, FactionRelation, FactionRelationInput,
  FactionRule, FactionRuleInput, FactionState, FactionStateInput, Location, LocationFaction,
  LocationFactionInput, LocationInput, LocationProfile, LocationRule, LocationRuleInput, LocationState,
  LocationStateInput, Relationship, RelationshipInput, RelationshipListQuery, Species, SpeciesAbility,
  SpeciesAbilityInput, SpeciesInput, SpeciesProfile, SpeciesRule, SpeciesRuleInput, SpeciesTrait,
  SpeciesTraitInput, StoryItem, StoryItemInput, StoryItemProfile, StoryItemRule, StoryItemRuleInput,
  StoryItemState, StoryItemStateInput, WorldItem, WorldItemInput, WorldRule, WorldRuleInput,
  WorldRuleProfile,
} from './types';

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
} = makeEntityApi<Character, CharacterInput, unknown, Character[]>('characters');

export const {
  list: listCharacterStates, create: createCharacterState,
  update: updateCharacterState, remove: deleteCharacterState,
} = makeSubResourceApi<CharacterState, CharacterStateInput>('characters', 'states');

export const {
  list: listCharacterIdentities, create: createCharacterIdentity,
  update: updateCharacterIdentity, remove: deleteCharacterIdentity,
} = makeSubResourceApi<CharacterIdentity, CharacterIdentityInput>('characters', 'identities');

export const {
  list: listLocations, create: createLocation,
  update: updateLocation, remove: deleteLocation,
  confirm: confirmLocation, archive: archiveLocation,
  profile: getLocationProfile,
} = makeEntityApi<Location, LocationInput, LocationProfile, Location[]>('locations');

export const {
  list: listLocationStates, create: createLocationState,
  update: updateLocationState, remove: deleteLocationState,
} = makeSubResourceApi<LocationState, LocationStateInput>('locations', 'states');

export const {
  list: listLocationRules, create: createLocationRule,
  update: updateLocationRule, remove: deleteLocationRule,
} = makeSubResourceApi<LocationRule, LocationRuleInput>('locations', 'rules');

export const {
  list: listLocationFactions, create: createLocationFaction,
  update: updateLocationFaction, remove: deleteLocationFaction,
} = makeSubResourceApi<LocationFaction, LocationFactionInput>('locations', 'factions');

export const {
  list: listFactions, create: createFaction,
  update: updateFaction, remove: deleteFaction,
  confirm: confirmFaction, archive: archiveFaction,
  profile: getFactionProfile,
} = makeEntityApi<Faction, FactionInput, FactionProfile, PaginatedResponse<Faction> | Faction[]>('factions');

export const {
  list: listFactionStates, create: createFactionState,
  update: updateFactionState, remove: deleteFactionState,
} = makeSubResourceApi<FactionState, FactionStateInput>('factions', 'states');

export const {
  list: listFactionMemberships, create: createFactionMembership,
  update: updateFactionMembership, remove: deleteFactionMembership,
} = makeSubResourceApi<FactionMembership, FactionMembershipInput>('factions', 'memberships');

export const {
  list: listFactionRelations, create: createFactionRelation,
  update: updateFactionRelation, remove: deleteFactionRelation,
} = makeSubResourceApi<FactionRelation, FactionRelationInput>('factions', 'relations');

export const {
  list: listFactionRules, create: createFactionRule,
  update: updateFactionRule, remove: deleteFactionRule,
} = makeSubResourceApi<FactionRule, FactionRuleInput>('factions', 'rules');

export const {
  list: listSpecies, create: createSpecies,
  update: updateSpecies, remove: deleteSpecies,
  confirm: confirmSpecies, archive: archiveSpecies,
  profile: getSpeciesProfile,
} = makeEntityApi<Species, SpeciesInput, SpeciesProfile, Species[]>('species');

export const {
  list: listSpeciesTraits, create: createSpeciesTrait,
  update: updateSpeciesTrait, remove: deleteSpeciesTrait,
} = makeSubResourceApi<SpeciesTrait, SpeciesTraitInput>('species', 'traits');

export const {
  list: listSpeciesAbilities, create: createSpeciesAbility,
  update: updateSpeciesAbility, remove: deleteSpeciesAbility,
} = makeSubResourceApi<SpeciesAbility, SpeciesAbilityInput>('species', 'abilities');

export const {
  list: listSpeciesRules, create: createSpeciesRule,
  update: updateSpeciesRule, remove: deleteSpeciesRule,
} = makeSubResourceApi<SpeciesRule, SpeciesRuleInput>('species', 'rules');

export const {
  list: listStoryItems, create: createStoryItem,
  update: updateStoryItem, remove: deleteStoryItem,
  confirm: confirmStoryItem, archive: archiveStoryItem,
  profile: getStoryItemProfile,
} = makeEntityApi<StoryItem, StoryItemInput, StoryItemProfile, StoryItem[]>('story-items');

export const {
  list: listStoryItemStates, create: createStoryItemState,
  update: updateStoryItemState, remove: deleteStoryItemState,
} = makeSubResourceApi<StoryItemState, StoryItemStateInput>('story-items', 'states');

export const {
  list: listStoryItemRules, create: createStoryItemRule,
  update: updateStoryItemRule, remove: deleteStoryItemRule,
} = makeSubResourceApi<StoryItemRule, StoryItemRuleInput>('story-items', 'rules');

export const {
  list: listAbilities, create: createAbility,
  update: updateAbility, remove: deleteAbility,
  confirm: confirmAbility, archive: archiveAbility,
  profile: getAbilityProfile,
} = makeEntityApi<Ability, AbilityInput, AbilityProfile, Ability[]>('abilities');

export const {
  list: listAbilityRules, create: createAbilityRule,
  update: updateAbilityRule, remove: deleteAbilityRule,
} = makeSubResourceApi<AbilityRule, AbilityRuleInput>('abilities', 'rules');

export const {
  create: createRelationship, get: getRelationship,
  update: updateRelationship, remove: deleteRelationship,
  confirm: confirmRelationship, archive: archiveRelationship,
} = makeEntityApi<Relationship, RelationshipInput, Relationship, Relationship[], Partial<RelationshipInput>>('relationships');

export const {
  list: listWorldItems, create: createWorldItem,
  update: updateWorldItem, remove: deleteWorldItem,
  confirm: confirmWorldItem, archive: archiveWorldItem,
} = makeEntityApi<WorldItem, WorldItemInput, unknown, WorldItem[]>('world-items');

export const {
  list: listWorldRules, create: createWorldRule,
  update: updateWorldRule, remove: deleteWorldRule,
  confirm: confirmWorldRule, archive: archiveWorldRule,
  profile: getWorldRuleProfile,
} = makeEntityApi<WorldRule, WorldRuleInput, WorldRuleProfile | WorldRule, WorldRule[]>('world-rules');

export function listRelationships(projectId: string, query: RelationshipListQuery = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  });
  const suffix = params.toString() ? `?${params.toString()}` : '';
  return apiGet<PaginatedResponse<Relationship>>(`/projects/${projectId}/relationships${suffix}`);
}
