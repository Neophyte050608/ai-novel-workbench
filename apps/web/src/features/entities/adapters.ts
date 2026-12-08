import { t } from '../../shared/i18n';
import { statusLabel } from '../../shared/i18n/status';
import { allowedWorldItemTypes, worldItemTypeOptions } from './config';
import { rootLocationOption } from './locationFields';
import { compactText, displayOptionLabel, isEmptyDisplayValue, type DetailField, type EntityRecord, type SubResourceConfig, type SubResourceRecord } from './model';
import type {
  Ability, AbilityInput, AbilityProfile, Character, CharacterInput,
  Faction, FactionInput, FactionProfile, Location, LocationInput,
  LocationProfile, Species, SpeciesInput, SpeciesProfile, StoryItem,
  StoryItemInput, StoryItemProfile, WorldItem, WorldItemInput, WorldRule,
  WorldRuleInput, WorldRuleProfile,
} from './types';

function pickFields(row: object, keys: string): Record<string, unknown> {
  const values = row as Record<string, unknown>;
  return Object.fromEntries(keys.split(' ').map(key => [key, values[key]]));
}

function recordBase(row: { id: string; importance: number; updatedAt: string }) {
  return { id: row.id, importance: row.importance, updatedAt: row.updatedAt };
}

export function characterToRecord(character: Character): EntityRecord {
  return {
    ...recordBase(character),
    name: character.name,
    summary: character.background || character.personality || character.role,
    type: character.kind,
    status: statusLabel(character.lifeStatus || character.canonStatus, ''),
    fields: {
      ...pickFields(character, 'name aliases roleType fieldStatus kind role lifeStatus canonStatus personality motivation background appearance voiceStyle arc importance currentState'),
      relationshipMap: compactText(character.relationshipMap),
    },
  };
}

export function locationToRecord(location: Location, profile?: LocationProfile): EntityRecord {
  const latestState = profile?.latestState;
  return {
    ...recordBase(location),
    name: location.name,
    summary: location.summary || location.description || location.narrativeRole,
    type: location.locationType,
    status: statusLabel(location.lifecycleStatus || location.canonStatus, ''),
    fields: {
      ...pickFields(location, 'name fieldStatus aliases canonStatus parentId locationType narrativeRole summary description environment atmosphere terrain climate accessRule dangerLevel lifecycleStatus visibility importance'),
      relatedFactions: compactRelationList(profile?.factions),
      relatedRules: compactRelationList(profile?.rules),
      relatedLocations: undefined,
      relatedCharacters: undefined,
      notes: latestState?.stateNote,
    },
  };
}

export function factionToRecord(faction: Faction, profile?: FactionProfile): EntityRecord {
  const latestState = profile?.latestState;
  return {
    ...recordBase(faction),
    name: faction.name,
    summary: faction.summary || faction.description || faction.goal,
    type: faction.factionType,
    status: statusLabel(String(latestState?.status ?? faction.status ?? faction.canonStatus), ''),
    fields: {
      ...pickFields(faction, 'name canonStatus parentId factionType narrativeRole summary status description ideology goal structure resources aliases orderIndex visibility importance'),
      latestState,
      members: compactRelationList(profile?.memberships),
      locations: compactRelationList(profile?.locations),
      relatedFactions: compactRelationList(profile?.relations),
      relatedRules: compactRelationList(profile?.rules),
      notes: latestState?.stateNote,
    },
  };
}

export function speciesToRecord(species: Species, profile?: SpeciesProfile): EntityRecord {
  return {
    ...recordBase(species),
    name: species.name,
    summary: species.summary || species.description || species.narrativeRole,
    type: species.speciesType,
    status: statusLabel(species.status || species.rarity || species.canonStatus, ''),
    fields: {
      ...pickFields(species, 'canonStatus name speciesType narrativeRole summary rarity status description appearance lifespan reproduction socialStructure visibility importance'),
      traits: compactRelationList(profile?.traits),
      abilities: compactRelationList(profile?.abilities),
      relatedRules: compactRelationList(profile?.rules),
      notes: undefined,
      relatedSpecies: undefined,
      relatedFactions: undefined,
      relatedLocations: undefined,
    },
  };
}

export function storyItemToRecord(storyItem: StoryItem, profile?: StoryItemProfile): EntityRecord {
  const latestState = profile?.latestState;
  return {
    ...recordBase(storyItem),
    name: storyItem.name,
    summary: storyItem.summary || storyItem.description || storyItem.narrativeRole,
    type: storyItem.itemType,
    status: statusLabel(String(latestState?.lifecycleStatus ?? storyItem.lifecycleStatus ?? storyItem.canonStatus), ''),
    fields: {
      ...pickFields(storyItem, 'name canonStatus itemType narrativeRole summary description origin appearance function effect cost limitation importance'),
      owner: latestState?.owner ?? storyItem.owner,
      location: latestState?.location ?? storyItem.location,
      lifecycleStatus: latestState?.lifecycleStatus ?? storyItem.lifecycleStatus,
      visibility: latestState?.visibility ?? storyItem.visibility,
      relatedRules: compactRelationList(profile?.rules),
      notes: latestState?.stateNote,
    },
  };
}

export function abilityToRecord(ability: Ability, profile?: AbilityProfile): EntityRecord {
  return {
    ...recordBase(ability),
    name: ability.name,
    summary: ability.summary || ability.description || ability.effect,
    type: ability.abilityType,
    status: statusLabel(ability.visibility || ability.canonStatus, ''),
    fields: {
      ...pickFields(ability, 'name canonStatus abilityType narrativeRole summary description condition effect cost limitation source progression masteryNotes countermeasure visibility importance'),
      relatedRules: compactRelationList(profile?.rules),
      notes: undefined,
    },
  };
}

export function worldRuleToRecord(rule: WorldRule, profile?: WorldRuleProfile): EntityRecord {
  const profileRule = profile?.worldRule ?? profile?.rule ?? rule;
  return {
    ...recordBase(profileRule),
    name: profileRule.title,
    summary: profileRule.summary || profileRule.content || profileRule.ruleType,
    type: profileRule.ruleType,
    status: statusLabel(profileRule.status || profileRule.canonStatus, ''),
    fields: {
      ...pickFields(profileRule, 'title canonStatus ruleType category priority status summary importance condition effect cost exception violationConsequence visibility content'),
      relatedLocations: compactRelationList(profile?.locations),
      relatedFactions: compactRelationList(profile?.factions),
      relatedSpecies: compactRelationList(profile?.species),
      notes: undefined,
    },
  };
}

export function worldItemToRecord(worldItem: WorldItem): EntityRecord {
  return {
    ...recordBase(worldItem),
    name: worldItem.name,
    summary: worldItem.summary || worldItem.content || worldItem.type,
    type: displayOptionLabel(worldItemTypeOptions, worldItem.type),
    status: statusLabel(worldItem.visibility || worldItem.canonStatus, ''),
    fields: {
      ...pickFields(worldItem, 'name canonStatus type summary content visibility importance'),
      tags: worldItem.tags?.join('、'),
      notes: undefined,
    },
  };
}

function compactRelationList(items?: Record<string, unknown>[]) {
  if (!items?.length) return undefined;
  return items.map((item) => item.name ?? item.title ?? item.roleTitle ?? item.relationType ?? item.worldRuleId ?? item.factionId ?? item.locationId ?? item.id).filter(Boolean).join('、');
}

export function normalizeWorldRuleProfile(profile: WorldRuleProfile | WorldRule): { rule?: WorldRule; profile?: WorldRuleProfile } {
  if ('title' in profile) return { rule: profile };
  const rule = profile.worldRule ?? profile.rule;
  return { rule, profile };
}

function normalizeCommonEntityInput(values: Record<string, unknown>, keys: string) {
  const input: Record<string, unknown> = { importance: numberInput(values.importance) };
  for (const key of keys.split(' ')) input[key] = asOptionalString(values[key]);
  return input;
}

export function recordToCharacterInput(values: Record<string, unknown>): CharacterInput {
  return {
    ...normalizeCommonEntityInput(values, 'roleType kind role lifeStatus personality motivation background appearance voiceStyle arc'),
    name: typeof values.name === 'string' ? values.name.trim() : undefined,
    aliases: values.aliases === undefined ? undefined : parseTags(values.aliases) ?? [],
  };
}

export function recordToLocationInput(values: Record<string, unknown>): LocationInput {
  const parentId = asOptionalString(values.parentId);
  return {
    ...normalizeCommonEntityInput(values, 'name locationType narrativeRole summary description environment atmosphere terrain climate accessRule dangerLevel lifecycleStatus visibility'),
    parentId: parentId === rootLocationOption ? null : parentId,
    aliases: values.aliases === undefined ? undefined : parseTags(values.aliases) ?? [],
  };
}

export function recordToFactionInput(values: Record<string, unknown>): FactionInput {
  return {
    ...normalizeCommonEntityInput(values, 'name factionType narrativeRole summary description ideology goal structure resources status visibility'),
    parentId: values.parentId === '__top_faction__' ? null : asOptionalString(values.parentId),
    aliases: Array.isArray(values.aliases) ? values.aliases.map(String).map(alias => alias.trim()).filter(Boolean) : undefined,
    orderIndex: numberInput(values.orderIndex),
  };
}

export function recordToSpeciesInput(values: Record<string, unknown>): SpeciesInput {
  return normalizeCommonEntityInput(values, 'name speciesType narrativeRole summary description appearance lifespan reproduction socialStructure rarity status visibility');
}

export function recordToStoryItemInput(values: Record<string, unknown>): StoryItemInput {
  return normalizeCommonEntityInput(values, 'name itemType narrativeRole summary description origin appearance function effect cost limitation owner location lifecycleStatus visibility');
}

export function recordToAbilityInput(values: Record<string, unknown>): AbilityInput {
  return normalizeCommonEntityInput(values, 'name abilityType narrativeRole summary description condition effect cost limitation source progression masteryNotes countermeasure visibility');
}

export function recordToWorldItemInput(values: Record<string, unknown>, existingType?: unknown): WorldItemInput {
  const type = asOptionalString(values.type);
  const currentType = asOptionalString(existingType);
  const safeType = type && allowedWorldItemTypes.has(type) ? type : (type === currentType ? undefined : 'custom');
  return {
    ...normalizeCommonEntityInput(values, 'name summary content visibility'),
    type: safeType,
    tags: parseTags(values.tags),
  };
}

export function recordToWorldRuleInput(values: Record<string, unknown>): WorldRuleInput {
  return normalizeCommonEntityInput(values, 'title ruleType category priority status summary content condition effect cost exception violationConsequence visibility');
}

function numberInput(value: unknown) {
  if (value === undefined || value === null || value === '') return undefined;
  return typeof value === 'number' ? value : Number(value) || 0;
}

function asOptionalString(value: unknown) {
  if (value === null) return null as unknown as string | undefined;
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function nullifyEmptyFields(values: Record<string, unknown>, fields: DetailField[]) {
  const next = { ...values };
  for (const field of fields) {
    if (next[field.key] === '' || next[field.key] === undefined) next[field.key] = null;
  }
  return next;
}

export function parseSubResourceInput(values: Record<string, unknown>, config: SubResourceConfig, isNew: boolean) {
  return config.fields.reduce<Record<string, unknown>>((acc, field) => {
    const value = values[field.key];
    if (value === '' || value === undefined || value === null) {
      if (!isNew && !config.requiredFields?.includes(field.key)) acc[field.key] = null;
      return acc;
    }
    if (config.numberFields?.includes(field.key)) acc[field.key] = numberInput(value);
    else if (config.booleanFields?.includes(field.key)) acc[field.key] = Boolean(value);
    else acc[field.key] = value;
    return acc;
  }, {});
}

export function subResourceToRecord(item: Record<string, unknown>, config: SubResourceConfig): SubResourceRecord {
  const titleValue = compactText(item[config.titleField]);
  const title = titleValue === t('common.notFilled') ? config.title : titleValue;
  const meta = config.metaFields.map((key) => item[key]).filter((value) => !isEmptyDisplayValue(value)).map(compactText).join(' · ');
  const summary = config.fields.find((field) => field.long && !isEmptyDisplayValue(item[field.key]))?.key;
  return { id: String(item.id), title, meta, summary: summary ? compactText(item[summary]) : undefined, updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined, fields: { ...item } };
}

function parseTags(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return value.split(/[、,，\n]/).map((item) => item.trim()).filter(Boolean);
}
