import { listChapters } from '../chapters/api';
import type { Chapter } from '../chapters/types';
import { itemsFromResponse } from '../../shared/api/itemsFromResponse';
import { isPersistedEntityId, persistedItemsFromResponse, type SelectOption, type SubResourceConfig, type SubResourceRecord } from './model';
import {
  createAbilityRule,
  createCharacterIdentity,
  createCharacterState,
  createFactionMembership,
  createFactionRelation,
  createFactionRule,
  createFactionState,
  createLocationFaction,
  createLocationRule,
  createLocationState,
  createSpeciesAbility,
  createSpeciesRule,
  createSpeciesTrait,
  createStoryItemRule,
  createStoryItemState,
  deleteAbilityRule,
  deleteCharacterIdentity,
  deleteCharacterState,
  deleteFactionMembership,
  deleteFactionRelation,
  deleteFactionRule,
  deleteFactionState,
  deleteLocationFaction,
  deleteLocationRule,
  deleteLocationState,
  deleteSpeciesAbility,
  deleteSpeciesRule,
  deleteSpeciesTrait,
  deleteStoryItemRule,
  deleteStoryItemState,
  listAbilityRules,
  listCharacters,
  listCharacterIdentities,
  listCharacterStates,
  listFactions,
  listFactionMemberships,
  listFactionRelations,
  listFactionRules,
  listFactionStates,
  listLocationFactions,
  listLocationRules,
  listLocationStates,
  listSpeciesAbilities,
  listSpeciesRules,
  listSpeciesTraits,
  listStoryItemRules,
  listStoryItemStates,
  listWorldRules,
  updateAbilityRule,
  updateCharacterIdentity,
  updateCharacterState,
  updateFactionMembership,
  updateFactionRelation,
  updateFactionRule,
  updateFactionState,
  updateLocationFaction,
  updateLocationRule,
  updateLocationState,
  updateSpeciesAbility,
  updateSpeciesRule,
  updateSpeciesTrait,
  updateStoryItemRule,
  updateStoryItemState,
} from './api';
import type {
  AbilityRuleInput,
  Character,
  CharacterIdentityInput,
  CharacterStateInput,
  Faction,
  FactionMembershipInput,
  FactionRelationInput,
  FactionRuleInput,
  FactionStateInput,
  LocationFactionInput,
  LocationRuleInput,
  LocationStateInput,
  SpeciesAbilityInput,
  SpeciesRuleInput,
  SpeciesTraitInput,
  StoryItemRuleInput,
  StoryItemStateInput,
  WorldRule,
} from './types';
import {
  parseSubResourceInput,
  subResourceToRecord,
} from './adapters';

export async function listSubResources(projectId: string, parentId: string, config: SubResourceConfig): Promise<SubResourceRecord[]> {
  let response: unknown[];
  switch (config.kind) {
    case 'characterStates': response = await listCharacterStates(projectId, parentId); break;
    case 'characterIdentities': response = await listCharacterIdentities(projectId, parentId); break;
    case 'locationStates': response = await listLocationStates(projectId, parentId); break;
    case 'locationRules': response = await listLocationRules(projectId, parentId); break;
    case 'locationFactions': response = await listLocationFactions(projectId, parentId); break;
    case 'factionStates': response = await listFactionStates(projectId, parentId); break;
    case 'factionMemberships': response = await listFactionMemberships(projectId, parentId); break;
    case 'factionRelations': response = await listFactionRelations(projectId, parentId); break;
    case 'factionRules': response = await listFactionRules(projectId, parentId); break;
    case 'speciesTraits': response = await listSpeciesTraits(projectId, parentId); break;
    case 'speciesAbilities': response = await listSpeciesAbilities(projectId, parentId); break;
    case 'speciesRules': response = await listSpeciesRules(projectId, parentId); break;
    case 'storyItemStates': response = await listStoryItemStates(projectId, parentId); break;
    case 'storyItemRules': response = await listStoryItemRules(projectId, parentId); break;
    case 'abilityRules': response = await listAbilityRules(projectId, parentId); break;
  }
  return response.filter((item) => isPersistedEntityId((item as Record<string, unknown>).id as string | undefined)).map((item) => subResourceToRecord(item as Record<string, unknown>, config));
}

export async function saveSubResource(projectId: string, parentId: string, config: SubResourceConfig, selected: SubResourceRecord | undefined, values: Record<string, unknown>): Promise<SubResourceRecord> {
  const isNew = !selected || !isPersistedEntityId(selected.id);
  const input = parseSubResourceInput(values, config, isNew);
  let saved: unknown;
  switch (config.kind) {
    case 'characterStates': saved = isNew ? await createCharacterState(projectId, parentId, input as CharacterStateInput) : await updateCharacterState(projectId, parentId, selected.id, input as CharacterStateInput); break;
    case 'characterIdentities': saved = isNew ? await createCharacterIdentity(projectId, parentId, input as CharacterIdentityInput) : await updateCharacterIdentity(projectId, parentId, selected.id, input as CharacterIdentityInput); break;
    case 'locationStates': saved = isNew ? await createLocationState(projectId, parentId, input as LocationStateInput) : await updateLocationState(projectId, parentId, selected.id, input as LocationStateInput); break;
    case 'locationRules': saved = isNew ? await createLocationRule(projectId, parentId, input as LocationRuleInput) : await updateLocationRule(projectId, parentId, selected.id, input as LocationRuleInput); break;
    case 'locationFactions': saved = isNew ? await createLocationFaction(projectId, parentId, input as LocationFactionInput) : await updateLocationFaction(projectId, parentId, selected.id, input as LocationFactionInput); break;
    case 'factionStates': saved = isNew ? await createFactionState(projectId, parentId, input as FactionStateInput) : await updateFactionState(projectId, parentId, selected.id, input as FactionStateInput); break;
    case 'factionMemberships': saved = isNew ? await createFactionMembership(projectId, parentId, input as FactionMembershipInput) : await updateFactionMembership(projectId, parentId, selected.id, input as FactionMembershipInput); break;
    case 'factionRelations': saved = isNew ? await createFactionRelation(projectId, parentId, input as FactionRelationInput) : await updateFactionRelation(projectId, parentId, selected.id, input as FactionRelationInput); break;
    case 'factionRules': saved = isNew ? await createFactionRule(projectId, parentId, input as FactionRuleInput) : await updateFactionRule(projectId, parentId, selected.id, input as FactionRuleInput); break;
    case 'speciesTraits': saved = isNew ? await createSpeciesTrait(projectId, parentId, input as SpeciesTraitInput) : await updateSpeciesTrait(projectId, parentId, selected.id, input as SpeciesTraitInput); break;
    case 'speciesAbilities': saved = isNew ? await createSpeciesAbility(projectId, parentId, input as SpeciesAbilityInput) : await updateSpeciesAbility(projectId, parentId, selected.id, input as SpeciesAbilityInput); break;
    case 'speciesRules': saved = isNew ? await createSpeciesRule(projectId, parentId, input as SpeciesRuleInput) : await updateSpeciesRule(projectId, parentId, selected.id, input as SpeciesRuleInput); break;
    case 'storyItemStates': saved = isNew ? await createStoryItemState(projectId, parentId, input as StoryItemStateInput) : await updateStoryItemState(projectId, parentId, selected.id, input as StoryItemStateInput); break;
    case 'storyItemRules': saved = isNew ? await createStoryItemRule(projectId, parentId, input as StoryItemRuleInput) : await updateStoryItemRule(projectId, parentId, selected.id, input as StoryItemRuleInput); break;
    case 'abilityRules': saved = isNew ? await createAbilityRule(projectId, parentId, input as AbilityRuleInput) : await updateAbilityRule(projectId, parentId, selected.id, input as AbilityRuleInput); break;
  }
  const savedRecord = saved as Record<string, unknown>;
  if (!isPersistedEntityId(savedRecord.id as string | undefined)) {
    return { id: String(savedRecord.id ?? `local-${Date.now()}`), title: config.title, fields: { ...savedRecord } };
  }
  return subResourceToRecord(savedRecord, config);
}

export async function deleteSubResource(projectId: string, parentId: string, config: SubResourceConfig, id: string) {
  switch (config.kind) {
    case 'characterStates': return deleteCharacterState(projectId, parentId, id);
    case 'characterIdentities': return deleteCharacterIdentity(projectId, parentId, id);
    case 'locationStates': return deleteLocationState(projectId, parentId, id);
    case 'locationRules': return deleteLocationRule(projectId, parentId, id);
    case 'locationFactions': return deleteLocationFaction(projectId, parentId, id);
    case 'factionStates': return deleteFactionState(projectId, parentId, id);
    case 'factionMemberships': return deleteFactionMembership(projectId, parentId, id);
    case 'factionRelations': return deleteFactionRelation(projectId, parentId, id);
    case 'factionRules': return deleteFactionRule(projectId, parentId, id);
    case 'speciesTraits': return deleteSpeciesTrait(projectId, parentId, id);
    case 'speciesAbilities': return deleteSpeciesAbility(projectId, parentId, id);
    case 'speciesRules': return deleteSpeciesRule(projectId, parentId, id);
    case 'storyItemStates': return deleteStoryItemState(projectId, parentId, id);
    case 'storyItemRules': return deleteStoryItemRule(projectId, parentId, id);
    case 'abilityRules': return deleteAbilityRule(projectId, parentId, id);
  }
}

export async function loadSubResourceLookupOptions(projectId: string): Promise<Record<string, SelectOption[]>> {
  const [chapters, characters, factions, rules] = await Promise.all([
    listChapters(projectId),
    listCharacters(projectId),
    listFactions(projectId),
    listWorldRules(projectId),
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
