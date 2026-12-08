import { listChapters } from '../chapters/api';
import type { Chapter } from '../chapters/types';
import { itemsFromResponse } from '../../shared/api/itemsFromResponse';
import { isPersistedEntityId, persistedItemsFromResponse, type SelectOption, type SubResourceConfig, type SubResourceRecord } from './model';
import * as api from './api';
import type { Character, Faction, WorldRule } from './types';
import { parseSubResourceInput, subResourceToRecord } from './adapters';

function subEffects<T, Input>(
  list: (projectId: string, parentId: string) => Promise<T[]>,
  create: (projectId: string, parentId: string, input: Input) => Promise<T>,
  update: (projectId: string, parentId: string, id: string, input: Input) => Promise<T>,
  remove: (projectId: string, parentId: string, id: string) => Promise<T>,
) {
  return {
    list, remove,
    save: (projectId: string, parentId: string, id: string | undefined, input: Record<string, unknown>) =>
      id === undefined ? create(projectId, parentId, input as Input) : update(projectId, parentId, id, input as Input),
  };
}

const effects = {
  characterStates: subEffects(api.listCharacterStates, api.createCharacterState, api.updateCharacterState, api.deleteCharacterState),
  characterIdentities: subEffects(api.listCharacterIdentities, api.createCharacterIdentity, api.updateCharacterIdentity, api.deleteCharacterIdentity),
  locationStates: subEffects(api.listLocationStates, api.createLocationState, api.updateLocationState, api.deleteLocationState),
  locationRules: subEffects(api.listLocationRules, api.createLocationRule, api.updateLocationRule, api.deleteLocationRule),
  locationFactions: subEffects(api.listLocationFactions, api.createLocationFaction, api.updateLocationFaction, api.deleteLocationFaction),
  factionStates: subEffects(api.listFactionStates, api.createFactionState, api.updateFactionState, api.deleteFactionState),
  factionMemberships: subEffects(api.listFactionMemberships, api.createFactionMembership, api.updateFactionMembership, api.deleteFactionMembership),
  factionRelations: subEffects(api.listFactionRelations, api.createFactionRelation, api.updateFactionRelation, api.deleteFactionRelation),
  factionRules: subEffects(api.listFactionRules, api.createFactionRule, api.updateFactionRule, api.deleteFactionRule),
  speciesTraits: subEffects(api.listSpeciesTraits, api.createSpeciesTrait, api.updateSpeciesTrait, api.deleteSpeciesTrait),
  speciesAbilities: subEffects(api.listSpeciesAbilities, api.createSpeciesAbility, api.updateSpeciesAbility, api.deleteSpeciesAbility),
  speciesRules: subEffects(api.listSpeciesRules, api.createSpeciesRule, api.updateSpeciesRule, api.deleteSpeciesRule),
  storyItemStates: subEffects(api.listStoryItemStates, api.createStoryItemState, api.updateStoryItemState, api.deleteStoryItemState),
  storyItemRules: subEffects(api.listStoryItemRules, api.createStoryItemRule, api.updateStoryItemRule, api.deleteStoryItemRule),
  abilityRules: subEffects(api.listAbilityRules, api.createAbilityRule, api.updateAbilityRule, api.deleteAbilityRule),
};

export async function listSubResources(projectId: string, parentId: string, config: SubResourceConfig): Promise<SubResourceRecord[]> {
  const rows = await effects[config.kind].list(projectId, parentId);
  return rows.filter(item => isPersistedEntityId(item.id)).map(item => subResourceToRecord(item as unknown as Record<string, unknown>, config));
}

export async function saveSubResource(projectId: string, parentId: string, config: SubResourceConfig, selected: SubResourceRecord | undefined, values: Record<string, unknown>): Promise<SubResourceRecord> {
  const isNew = !selected || !isPersistedEntityId(selected.id);
  const input = parseSubResourceInput(values, config, isNew);
  const saved = await effects[config.kind].save(projectId, parentId, isNew ? undefined : selected.id, input);
  const row = saved as unknown as Record<string, unknown>;
  return isPersistedEntityId(saved.id) ? subResourceToRecord(row, config)
    : { id: String(saved.id ?? `local-${Date.now()}`), title: config.title, fields: { ...row } };
}

export function deleteSubResource(projectId: string, parentId: string, config: SubResourceConfig, id: string) {
  return effects[config.kind].remove(projectId, parentId, id);
}

export async function loadSubResourceLookupOptions(projectId: string): Promise<Record<string, SelectOption[]>> {
  const [chapters, characters, factions, rules] = await Promise.all([
    listChapters(projectId),
    api.listCharacters(projectId),
    api.listFactions(projectId),
    api.listWorldRules(projectId),
  ]);
  const chapterOptions = itemsFromResponse<Chapter>(chapters).map((chapter) => ({ value: chapter.id, label: `#${chapter.orderIndex} ${chapter.title}` }));
  const characterOptions = persistedItemsFromResponse<Character>(characters).map((character) => ({ value: character.id, label: character.name }));
  const factionOptions = persistedItemsFromResponse<Faction>(factions).map((faction) => ({ value: faction.id, label: faction.name }));
  const worldRuleOptions = persistedItemsFromResponse<WorldRule>(rules).map((rule) => ({ value: rule.id, label: rule.title }));
  return {
    chapterId: chapterOptions,
    characterId: characterOptions,
    factionId: factionOptions,
    targetFactionId: factionOptions,
    worldRuleId: worldRuleOptions,
  };
}
