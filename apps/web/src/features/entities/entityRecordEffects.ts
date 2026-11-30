import { moduleConfigs } from './config';
import { isPersistedEntityId, persistedItemsFromResponse, type EntityRecord, type ModuleKind } from './model';
import {
  createAbility,
  createCharacter,
  createFaction,
  createLocation,
  createSpecies,
  createStoryItem,
  createWorldItem,
  createWorldRule,
  deleteAbility,
  deleteCharacter,
  deleteFaction,
  deleteLocation,
  deleteSpecies,
  deleteStoryItem,
  deleteWorldItem,
  deleteWorldRule,
  getAbilityProfile,
  getFactionProfile,
  getLocationProfile,
  getSpeciesProfile,
  getStoryItemProfile,
  getWorldRuleProfile,
  listAbilities,
  listCharacters,
  listFactions,
  listLocations,
  listSpecies,
  listStoryItems,
  listWorldItems,
  listWorldRules,
  updateAbility,
  updateCharacter,
  updateFaction,
  updateLocation,
  updateSpecies,
  updateStoryItem,
  updateWorldItem,
  updateWorldRule,
} from './api';
import type {
  Ability,
  Character,
  Faction,
  Location,
  Species,
  StoryItem,
  WorldRule,
  WorldItem,
} from './types';
import {
  characterToRecord,
  locationToRecord,
  factionToRecord,
  speciesToRecord,
  storyItemToRecord,
  abilityToRecord,
  worldRuleToRecord,
  worldItemToRecord,
  normalizeWorldRuleProfile,
  recordToCharacterInput,
  recordToLocationInput,
  recordToFactionInput,
  recordToSpeciesInput,
  recordToStoryItemInput,
  recordToAbilityInput,
  recordToWorldItemInput,
  recordToWorldRuleInput,
  nullifyEmptyFields,
} from './adapters';

export async function loadEntityRecords(projectId: string, kind: ModuleKind): Promise<EntityRecord[]> {
  switch (kind) {
    case 'characters':
      return persistedItemsFromResponse<Character>(await listCharacters(projectId)).map(characterToRecord);
    case 'locations':
      return persistedItemsFromResponse<Location>(await listLocations(projectId)).map((location) => locationToRecord(location));
    case 'factions': {
      const response = await listFactions(projectId);
      const items = persistedItemsFromResponse<Faction>(response);
      return items.map((faction) => factionToRecord(faction));
    }
    case 'species':
      return persistedItemsFromResponse<Species>(await listSpecies(projectId)).map((species) => speciesToRecord(species));
    case 'storyItems':
      return persistedItemsFromResponse<StoryItem>(await listStoryItems(projectId)).map((item) => storyItemToRecord(item));
    case 'abilities':
      return persistedItemsFromResponse<Ability>(await listAbilities(projectId)).map((ability) => abilityToRecord(ability));
    case 'rules':
      return persistedItemsFromResponse<WorldRule>(await listWorldRules(projectId)).map((rule) => worldRuleToRecord(rule));
    case 'worldItems':
      return persistedItemsFromResponse<WorldItem>(await listWorldItems(projectId)).map((item) => worldItemToRecord(item));
  }
}

export async function loadEntityProfileRecord(projectId: string, kind: ModuleKind, entityId: string): Promise<EntityRecord | undefined> {
  if (!isPersistedEntityId(entityId)) return undefined;
  switch (kind) {
    case 'locations': {
      const profile = await getLocationProfile(projectId, entityId);
      return locationToRecord(profile.location, profile);
    }
    case 'factions': {
      const profile = await getFactionProfile(projectId, entityId);
      return factionToRecord(profile.faction, profile);
    }
    case 'species': {
      const profile = await getSpeciesProfile(projectId, entityId);
      return speciesToRecord(profile.species, profile);
    }
    case 'storyItems': {
      const profile = await getStoryItemProfile(projectId, entityId);
      return storyItemToRecord(profile.storyItem, profile);
    }
    case 'abilities': {
      const profile = await getAbilityProfile(projectId, entityId);
      return abilityToRecord(profile.ability, profile);
    }
    case 'rules': {
      const profile = await getWorldRuleProfile(projectId, entityId);
      const { rule, profile: normalizedProfile } = normalizeWorldRuleProfile(profile);
      return rule ? worldRuleToRecord(rule, normalizedProfile) : undefined;
    }
    default:
      return undefined;
  }
}

export async function saveEntityRecord(projectId: string, kind: ModuleKind, selected: EntityRecord, values: Record<string, unknown>) {
  const isNew = !isPersistedEntityId(selected.id);
  const normalizedValues = isNew ? values : nullifyEmptyFields(values, moduleConfigs[kind].groups.flatMap((group) => group.fields));
  switch (kind) {
    case 'characters': {
      const input = recordToCharacterInput(normalizedValues);
      return characterToRecord(isNew ? await createCharacter(projectId, input) : await updateCharacter(projectId, selected.id, input));
    }
    case 'locations': {
      const input = recordToLocationInput(normalizedValues);
      return locationToRecord(isNew ? await createLocation(projectId, input) : await updateLocation(projectId, selected.id, input));
    }
    case 'factions': {
      const input = recordToFactionInput(normalizedValues);
      return factionToRecord(isNew ? await createFaction(projectId, input) : await updateFaction(projectId, selected.id, input));
    }
    case 'species': {
      const input = recordToSpeciesInput(normalizedValues);
      return speciesToRecord(isNew ? await createSpecies(projectId, input) : await updateSpecies(projectId, selected.id, input));
    }
    case 'storyItems': {
      const input = recordToStoryItemInput(normalizedValues);
      return storyItemToRecord(isNew ? await createStoryItem(projectId, input) : await updateStoryItem(projectId, selected.id, input));
    }
    case 'abilities': {
      const input = recordToAbilityInput(normalizedValues);
      return abilityToRecord(isNew ? await createAbility(projectId, input) : await updateAbility(projectId, selected.id, input));
    }
    case 'rules': {
      const input = recordToWorldRuleInput(normalizedValues);
      return worldRuleToRecord(isNew ? await createWorldRule(projectId, input) : await updateWorldRule(projectId, selected.id, input));
    }
    case 'worldItems': {
      const input = recordToWorldItemInput(normalizedValues, selected.fields.type);
      return worldItemToRecord(isNew ? await createWorldItem(projectId, input) : await updateWorldItem(projectId, selected.id, input));
    }
  }
}

export async function deleteEntityRecord(projectId: string, kind: ModuleKind, entityId: string) {
  switch (kind) {
    case 'characters':
      await deleteCharacter(projectId, entityId);
      return;
    case 'locations':
      await deleteLocation(projectId, entityId);
      return;
    case 'factions':
      await deleteFaction(projectId, entityId);
      return;
    case 'species':
      await deleteSpecies(projectId, entityId);
      return;
    case 'storyItems':
      await deleteStoryItem(projectId, entityId);
      return;
    case 'abilities':
      await deleteAbility(projectId, entityId);
      return;
    case 'rules':
      await deleteWorldRule(projectId, entityId);
      return;
    case 'worldItems':
      await deleteWorldItem(projectId, entityId);
      return;
  }
}
