import { t } from '../../shared/i18n';
import { statusLabel } from '../../shared/i18n/status';
import { allowedWorldItemTypes, worldItemTypeOptions } from './config';
import { rootLocationOption } from './locationFields';
import { compactText, displayOptionLabel, isEmptyDisplayValue, type DetailField, type EntityRecord, type SubResourceConfig, type SubResourceRecord } from './model';
import type {
  Ability,
  AbilityInput,
  AbilityProfile,
  Character,
  CharacterInput,
  Faction,
  FactionInput,
  FactionProfile,
  Location,
  LocationInput,
  LocationProfile,
  Species,
  SpeciesInput,
  SpeciesProfile,
  StoryItem,
  StoryItemInput,
  StoryItemProfile,
  WorldItem,
  WorldItemInput,
  WorldRule,
  WorldRuleInput,
  WorldRuleProfile,
} from './types';

export function characterToRecord(character: Character): EntityRecord {
  return {
    id: character.id,
    name: character.name,
    summary: character.background || character.personality || character.role,
    type: character.kind,
    status: statusLabel(character.lifeStatus || character.canonStatus, ''),
    importance: character.importance,
    updatedAt: character.updatedAt,
    fields: {
      name: character.name,
      aliases: character.aliases,
      roleType: character.roleType,
      fieldStatus: character.fieldStatus,
      kind: character.kind,
      role: character.role,
      lifeStatus: character.lifeStatus,
      canonStatus: character.canonStatus,
      personality: character.personality,
      motivation: character.motivation,
      background: character.background,
      appearance: character.appearance,
      voiceStyle: character.voiceStyle,
      relationshipMap: compactText(character.relationshipMap),
      arc: character.arc,
      importance: character.importance,
      currentState: character.currentState,
    },
  };
}

export function locationToRecord(location: Location, profile?: LocationProfile): EntityRecord {
  const latestState = profile?.latestState;
  return {
    id: location.id,
    name: location.name,
    summary: location.summary || location.description || location.narrativeRole,
    type: location.locationType,
    status: statusLabel(location.lifecycleStatus || location.canonStatus, ''),
    importance: location.importance,
    updatedAt: location.updatedAt,
    fields: {
      name: location.name,
      fieldStatus: location.fieldStatus,
      aliases: location.aliases,
      canonStatus: location.canonStatus,
      parentId: location.parentId,
      locationType: location.locationType,
      narrativeRole: location.narrativeRole,
      summary: location.summary,
      description: location.description,
      environment: location.environment,
      atmosphere: location.atmosphere,
      terrain: location.terrain,
      climate: location.climate,
      accessRule: location.accessRule,
      dangerLevel: location.dangerLevel,
      lifecycleStatus: location.lifecycleStatus,
      visibility: location.visibility,
      relatedFactions: compactRelationList(profile?.factions),
      relatedRules: compactRelationList(profile?.rules),
      relatedLocations: undefined,
      relatedCharacters: undefined,
      notes: latestState?.stateNote,
      importance: location.importance,
    },
  };
}

export function factionToRecord(faction: Faction, profile?: FactionProfile): EntityRecord {
  const latestState = profile?.latestState;
  return {
    id: faction.id,
    name: faction.name,
    summary: faction.summary || faction.description || faction.goal,
    type: faction.factionType,
    status: statusLabel(String(latestState?.status ?? faction.status ?? faction.canonStatus), ''),
    importance: faction.importance,
    updatedAt: faction.updatedAt,
    fields: {
      name: faction.name,
      canonStatus: faction.canonStatus,
      parentId: faction.parentId,
      factionType: faction.factionType,
      narrativeRole: faction.narrativeRole,
      summary: faction.summary,
      status: faction.status,
      description: faction.description,
      ideology: faction.ideology,
      goal: faction.goal,
      structure: faction.structure,
      resources: faction.resources,
      latestState,
      aliases: faction.aliases,
      orderIndex: faction.orderIndex,
      visibility: faction.visibility,
      members: compactRelationList(profile?.memberships),
      locations: compactRelationList(profile?.locations),
      relatedFactions: compactRelationList(profile?.relations),
      relatedRules: compactRelationList(profile?.rules),
      notes: latestState?.stateNote,
      importance: faction.importance,
    },
  };
}

export function speciesToRecord(species: Species, profile?: SpeciesProfile): EntityRecord {
  return {
    id: species.id,
    name: species.name,
    summary: species.summary || species.description || species.narrativeRole,
    type: species.speciesType,
    status: statusLabel(species.status || species.rarity || species.canonStatus, ''),
    importance: species.importance,
    updatedAt: species.updatedAt,
    fields: {
      canonStatus: species.canonStatus,
      name: species.name,
      speciesType: species.speciesType,
      narrativeRole: species.narrativeRole,
      summary: species.summary,
      rarity: species.rarity,
      status: species.status,
      description: species.description,
      appearance: species.appearance,
      lifespan: species.lifespan,
      reproduction: species.reproduction,
      socialStructure: species.socialStructure,
      traits: compactRelationList(profile?.traits),
      abilities: compactRelationList(profile?.abilities),
      visibility: species.visibility,
      relatedRules: compactRelationList(profile?.rules),
      notes: undefined,
      relatedSpecies: undefined,
      relatedFactions: undefined,
      relatedLocations: undefined,
      importance: species.importance,
    },
  };
}


export function storyItemToRecord(storyItem: StoryItem, profile?: StoryItemProfile): EntityRecord {
  const latestState = profile?.latestState;
  return {
    id: storyItem.id,
    name: storyItem.name,
    summary: storyItem.summary || storyItem.description || storyItem.narrativeRole,
    type: storyItem.itemType,
    status: statusLabel(String(latestState?.lifecycleStatus ?? storyItem.lifecycleStatus ?? storyItem.canonStatus), ''),
    importance: storyItem.importance,
    updatedAt: storyItem.updatedAt,
    fields: {
      name: storyItem.name,
      canonStatus: storyItem.canonStatus,
      itemType: storyItem.itemType,
      narrativeRole: storyItem.narrativeRole,
      summary: storyItem.summary,
      description: storyItem.description,
      origin: storyItem.origin,
      appearance: storyItem.appearance,
      function: storyItem.function,
      effect: storyItem.effect,
      cost: storyItem.cost,
      limitation: storyItem.limitation,
      owner: latestState?.owner ?? storyItem.owner,
      location: latestState?.location ?? storyItem.location,
      lifecycleStatus: latestState?.lifecycleStatus ?? storyItem.lifecycleStatus,
      visibility: latestState?.visibility ?? storyItem.visibility,
      relatedRules: compactRelationList(profile?.rules),
      notes: latestState?.stateNote,
      importance: storyItem.importance,
    },
  };
}

export function abilityToRecord(ability: Ability, profile?: AbilityProfile): EntityRecord {
  return {
    id: ability.id,
    name: ability.name,
    summary: ability.summary || ability.description || ability.effect,
    type: ability.abilityType,
    status: statusLabel(ability.visibility || ability.canonStatus, ''),
    importance: ability.importance,
    updatedAt: ability.updatedAt,
    fields: {
      name: ability.name,
      canonStatus: ability.canonStatus,
      abilityType: ability.abilityType,
      narrativeRole: ability.narrativeRole,
      summary: ability.summary,
      description: ability.description,
      condition: ability.condition,
      effect: ability.effect,
      cost: ability.cost,
      limitation: ability.limitation,
      source: ability.source,
      progression: ability.progression,
      masteryNotes: ability.masteryNotes,
      countermeasure: ability.countermeasure,
      visibility: ability.visibility,
      relatedRules: compactRelationList(profile?.rules),
      notes: undefined,
      importance: ability.importance,
    },
  };
}

export function worldRuleToRecord(rule: WorldRule, profile?: WorldRuleProfile): EntityRecord {
  const profileRule = profile?.worldRule ?? profile?.rule ?? rule;
  return {
    id: profileRule.id,
    name: profileRule.title,
    summary: profileRule.summary || profileRule.content || profileRule.ruleType,
    type: profileRule.ruleType,
    status: statusLabel(profileRule.status || profileRule.canonStatus, ''),
    importance: profileRule.importance,
    updatedAt: profileRule.updatedAt,
    fields: {
      title: profileRule.title,
      canonStatus: profileRule.canonStatus,
      ruleType: profileRule.ruleType,
      category: profileRule.category,
      priority: profileRule.priority,
      status: profileRule.status,
      summary: profileRule.summary,
      importance: profileRule.importance,
      condition: profileRule.condition,
      effect: profileRule.effect,
      cost: profileRule.cost,
      exception: profileRule.exception,
      violationConsequence: profileRule.violationConsequence,
      visibility: profileRule.visibility,
      content: profileRule.content,
      relatedLocations: compactRelationList(profile?.locations),
      relatedFactions: compactRelationList(profile?.factions),
      relatedSpecies: compactRelationList(profile?.species),
      notes: undefined,
    },
  };
}

export function worldItemToRecord(worldItem: WorldItem): EntityRecord {
  return {
    id: worldItem.id,
    name: worldItem.name,
    summary: worldItem.summary || worldItem.content || worldItem.type,
    type: displayOptionLabel(worldItemTypeOptions, worldItem.type),
    status: statusLabel(worldItem.visibility || worldItem.canonStatus, ''),
    importance: worldItem.importance,
    updatedAt: worldItem.updatedAt,
    fields: {
      name: worldItem.name,
      canonStatus: worldItem.canonStatus,
      type: worldItem.type,
      summary: worldItem.summary,
      content: worldItem.content,
      tags: worldItem.tags?.join('、'),
      visibility: worldItem.visibility,
      importance: worldItem.importance,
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

export function recordToCharacterInput(values: Record<string, unknown>): CharacterInput {
  const input: CharacterInput = {
    name: typeof values.name === 'string' ? values.name.trim() : undefined,
    aliases: values.aliases === undefined ? undefined : parseTags(values.aliases) ?? [],
    roleType: asOptionalString(values.roleType),
    kind: asOptionalString(values.kind),
    role: asOptionalString(values.role),
    lifeStatus: asOptionalString(values.lifeStatus),
    personality: asOptionalString(values.personality),
    motivation: asOptionalString(values.motivation),
    background: asOptionalString(values.background),
    appearance: asOptionalString(values.appearance),
    voiceStyle: asOptionalString(values.voiceStyle),
    arc: asOptionalString(values.arc),
    importance: numberInput(values.importance),
  };
  return input;
}

export function recordToLocationInput(values: Record<string, unknown>): LocationInput {
  const parentId = asOptionalString(values.parentId);
  return {
    name: asOptionalString(values.name),
    parentId: parentId === rootLocationOption ? null : parentId,
    aliases: values.aliases === undefined ? undefined : parseTags(values.aliases) ?? [],
    locationType: asOptionalString(values.locationType),
    narrativeRole: asOptionalString(values.narrativeRole),
    summary: asOptionalString(values.summary),
    description: asOptionalString(values.description),
    environment: asOptionalString(values.environment),
    atmosphere: asOptionalString(values.atmosphere),
    terrain: asOptionalString(values.terrain),
    climate: asOptionalString(values.climate),
    accessRule: asOptionalString(values.accessRule),
    dangerLevel: asOptionalString(values.dangerLevel),
    lifecycleStatus: asOptionalString(values.lifecycleStatus),
    visibility: asOptionalString(values.visibility),
    importance: numberInput(values.importance),
  };
}

export function recordToFactionInput(values: Record<string, unknown>): FactionInput {
  return {
    name: asOptionalString(values.name),
    parentId: values.parentId === '__top_faction__' ? null : asOptionalString(values.parentId),
    aliases: Array.isArray(values.aliases) ? values.aliases.map(String).map(alias => alias.trim()).filter(Boolean) : undefined,
    orderIndex: numberInput(values.orderIndex),
    factionType: asOptionalString(values.factionType),
    narrativeRole: asOptionalString(values.narrativeRole),
    summary: asOptionalString(values.summary),
    description: asOptionalString(values.description),
    ideology: asOptionalString(values.ideology),
    goal: asOptionalString(values.goal),
    structure: asOptionalString(values.structure),
    resources: asOptionalString(values.resources),
    status: asOptionalString(values.status),
    visibility: asOptionalString(values.visibility),
    importance: numberInput(values.importance),
  };
}

export function recordToSpeciesInput(values: Record<string, unknown>): SpeciesInput {
  return {
    name: asOptionalString(values.name),
    speciesType: asOptionalString(values.speciesType),
    narrativeRole: asOptionalString(values.narrativeRole),
    summary: asOptionalString(values.summary),
    description: asOptionalString(values.description),
    appearance: asOptionalString(values.appearance),
    lifespan: asOptionalString(values.lifespan),
    reproduction: asOptionalString(values.reproduction),
    socialStructure: asOptionalString(values.socialStructure),
    rarity: asOptionalString(values.rarity),
    status: asOptionalString(values.status),
    visibility: asOptionalString(values.visibility),
    importance: numberInput(values.importance),
  };
}


export function recordToStoryItemInput(values: Record<string, unknown>): StoryItemInput {
  return {
    name: asOptionalString(values.name),
    itemType: asOptionalString(values.itemType),
    narrativeRole: asOptionalString(values.narrativeRole),
    summary: asOptionalString(values.summary),
    description: asOptionalString(values.description),
    origin: asOptionalString(values.origin),
    appearance: asOptionalString(values.appearance),
    function: asOptionalString(values.function),
    effect: asOptionalString(values.effect),
    cost: asOptionalString(values.cost),
    limitation: asOptionalString(values.limitation),
    owner: asOptionalString(values.owner),
    location: asOptionalString(values.location),
    lifecycleStatus: asOptionalString(values.lifecycleStatus),
    visibility: asOptionalString(values.visibility),
    importance: numberInput(values.importance),
  };
}

export function recordToAbilityInput(values: Record<string, unknown>): AbilityInput {
  return {
    name: asOptionalString(values.name),
    abilityType: asOptionalString(values.abilityType),
    narrativeRole: asOptionalString(values.narrativeRole),
    summary: asOptionalString(values.summary),
    description: asOptionalString(values.description),
    condition: asOptionalString(values.condition),
    effect: asOptionalString(values.effect),
    cost: asOptionalString(values.cost),
    limitation: asOptionalString(values.limitation),
    source: asOptionalString(values.source),
    progression: asOptionalString(values.progression),
    masteryNotes: asOptionalString(values.masteryNotes),
    countermeasure: asOptionalString(values.countermeasure),
    visibility: asOptionalString(values.visibility),
    importance: numberInput(values.importance),
  };
}

export function recordToWorldItemInput(values: Record<string, unknown>, existingType?: unknown): WorldItemInput {
  const type = asOptionalString(values.type);
  const currentType = asOptionalString(existingType);
  const safeType = type && allowedWorldItemTypes.has(type) ? type : (type === currentType ? undefined : 'custom');
  return {
    name: asOptionalString(values.name),
    type: safeType,
    summary: asOptionalString(values.summary),
    content: asOptionalString(values.content),
    tags: parseTags(values.tags),
    visibility: asOptionalString(values.visibility),
    importance: numberInput(values.importance),
  };
}

export function recordToWorldRuleInput(values: Record<string, unknown>): WorldRuleInput {
  return {
    title: asOptionalString(values.title),
    ruleType: asOptionalString(values.ruleType),
    category: asOptionalString(values.category),
    priority: asOptionalString(values.priority),
    status: asOptionalString(values.status),
    summary: asOptionalString(values.summary),
    content: asOptionalString(values.content),
    condition: asOptionalString(values.condition),
    effect: asOptionalString(values.effect),
    cost: asOptionalString(values.cost),
    exception: asOptionalString(values.exception),
    violationConsequence: asOptionalString(values.violationConsequence),
    visibility: asOptionalString(values.visibility),
    importance: numberInput(values.importance),
  };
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
