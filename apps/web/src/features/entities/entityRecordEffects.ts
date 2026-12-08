import { moduleConfigs } from './config';
import { isPersistedEntityId, persistedItemsFromResponse, type EntityRecord, type ModuleKind } from './model';
import * as api from './api';
import * as adapters from './adapters';

function entityEffects<T extends { id?: string }, Input>(
  list: (projectId: string) => Promise<T[] | { items: T[] }>,
  create: (projectId: string, input: Input) => Promise<T>,
  update: (projectId: string, id: string, input: Input) => Promise<T>,
  remove: (projectId: string, id: string) => Promise<T>,
  toRecord: (row: T) => EntityRecord,
  toInput: (values: Record<string, unknown>, existingType?: unknown) => Input,
  omitUnchangedParent = false,
) {
  return {
    async list(projectId: string) { return persistedItemsFromResponse<T>(await list(projectId)).map(row => toRecord(row)); },
    async save(projectId: string, selected: EntityRecord, values: Record<string, unknown>, isNew: boolean) {
      const input = toInput(values, selected.fields.type);
      if (omitUnchangedParent && !isNew && ('parentId' in (input as object)) && (input as Record<string, unknown>).parentId === (selected.fields.parentId ?? null)) {
        delete (input as Record<string, unknown>).parentId;
      }
      return toRecord(isNew ? await create(projectId, input) : await update(projectId, selected.id, input));
    },
    remove,
  };
}

const effects = {
  characters: entityEffects(api.listCharacters, api.createCharacter, api.updateCharacter, api.deleteCharacter, adapters.characterToRecord, adapters.recordToCharacterInput),
  locations: entityEffects(api.listLocations, api.createLocation, api.updateLocation, api.deleteLocation, adapters.locationToRecord, adapters.recordToLocationInput, true),
  factions: entityEffects(api.listFactions, api.createFaction, api.updateFaction, api.deleteFaction, adapters.factionToRecord, adapters.recordToFactionInput, true),
  species: entityEffects(api.listSpecies, api.createSpecies, api.updateSpecies, api.deleteSpecies, adapters.speciesToRecord, adapters.recordToSpeciesInput),
  storyItems: entityEffects(api.listStoryItems, api.createStoryItem, api.updateStoryItem, api.deleteStoryItem, adapters.storyItemToRecord, adapters.recordToStoryItemInput),
  abilities: entityEffects(api.listAbilities, api.createAbility, api.updateAbility, api.deleteAbility, adapters.abilityToRecord, adapters.recordToAbilityInput),
  rules: entityEffects(api.listWorldRules, api.createWorldRule, api.updateWorldRule, api.deleteWorldRule, adapters.worldRuleToRecord, adapters.recordToWorldRuleInput),
  worldItems: entityEffects(api.listWorldItems, api.createWorldItem, api.updateWorldItem, api.deleteWorldItem, adapters.worldItemToRecord, adapters.recordToWorldItemInput),
};

const profiles: Partial<Record<ModuleKind, (projectId: string, id: string) => Promise<EntityRecord | undefined>>> = {
  factions: async (projectId, id) => { const profile = await api.getFactionProfile(projectId, id); return adapters.factionToRecord(profile.faction, profile); },
  species: async (projectId, id) => { const profile = await api.getSpeciesProfile(projectId, id); return adapters.speciesToRecord(profile.species, profile); },
  storyItems: async (projectId, id) => { const profile = await api.getStoryItemProfile(projectId, id); return adapters.storyItemToRecord(profile.storyItem, profile); },
  abilities: async (projectId, id) => { const profile = await api.getAbilityProfile(projectId, id); return adapters.abilityToRecord(profile.ability, profile); },
  rules: async (projectId, id) => {
    const { rule, profile } = adapters.normalizeWorldRuleProfile(await api.getWorldRuleProfile(projectId, id));
    return rule ? adapters.worldRuleToRecord(rule, profile) : undefined;
  },
};

export function loadEntityRecords(projectId: string, kind: ModuleKind): Promise<EntityRecord[]> {
  return effects[kind].list(projectId);
}

export async function loadEntityProfileRecord(projectId: string, kind: ModuleKind, entityId: string): Promise<EntityRecord | undefined> {
  return isPersistedEntityId(entityId) ? profiles[kind]?.(projectId, entityId) : undefined;
}

export function saveEntityRecord(projectId: string, kind: ModuleKind, selected: EntityRecord, values: Record<string, unknown>) {
  const isNew = !isPersistedEntityId(selected.id);
  let normalized = isNew ? values : adapters.nullifyEmptyFields(values, moduleConfigs[kind].groups.flatMap(group => group.fields));
  if (kind === 'factions') normalized = Object.fromEntries(Object.entries(normalized).map(([key, value]) =>
    [key, !isNew && typeof value === 'string' && !value.trim() ? null : value]));
  return effects[kind].save(projectId, selected, normalized, isNew);
}

export async function deleteEntityRecord(projectId: string, kind: ModuleKind, entityId: string) {
  await effects[kind].remove(projectId, entityId);
}

/** Partial character edits must never nullify fields outside the submitted patch. */
export async function saveCharacterFields(projectId: string, _kind: ModuleKind, selected: EntityRecord, values: Record<string, unknown>) {
  return adapters.characterToRecord(await api.updateCharacter(projectId, selected.id, partialInput(values, adapters.recordToCharacterInput)));
}

export async function saveLocationFields(projectId: string, _kind: ModuleKind, selected: EntityRecord, values: Record<string, unknown>) {
  return adapters.locationToRecord(await api.updateLocation(projectId, selected.id, partialInput(values, adapters.recordToLocationInput)));
}

function partialInput(values: Record<string, unknown>, convert: (values: Record<string, unknown>) => object) {
  const normalized = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value === '' || value === undefined ? null : value]));
  const converted = convert(normalized) as Record<string, unknown>;
  return Object.fromEntries(Object.keys(values).filter((key) => key in converted).map((key) => [key, converted[key]]));
}

export function saveEntityFields(projectId: string, kind: ModuleKind, selected: EntityRecord, values: Record<string, unknown>) {
  if (kind === 'characters') return saveCharacterFields(projectId, kind, selected, values);
  if (kind === 'locations') return saveLocationFields(projectId, kind, selected, values);
  if (kind === 'factions') {
    const normalized = Object.fromEntries(Object.entries(values).map(([key, value]) =>
      [key, typeof value === 'string' && !value.trim() || value === undefined ? null : value]));
    const converted = adapters.recordToFactionInput(normalized) as Record<string, unknown>;
    const input = Object.fromEntries(Object.keys(values).filter(key => key in converted).map(key => [key, converted[key]]));
    return api.updateFaction(projectId, selected.id, input).then(faction => adapters.factionToRecord(faction));
  }
  throw new Error('当前模块不支持单项编辑');
}
