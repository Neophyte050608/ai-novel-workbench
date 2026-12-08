import type { EntityBase, EntityInput, EntityRuleLinkRecord, EntityStateRecord, OptionalText, SourceRecord, SubResourceBase } from './common';
import type { StoryFieldStatus } from './story-preparation';

type NamedEntity = EntityBase & { name: string; aliases?: string[] };
type HierarchicalEntity = NamedEntity & OptionalText<'parentId' | 'narrativeRole' | 'summary' | 'description' | 'visibility'> & { orderIndex?: number };
type CanonChild = SubResourceBase & SourceRecord & { canonStatus?: string };
export type Character = NamedEntity & OptionalText<
  'roleType' | 'kind' | 'role' | 'lifeStatus' | 'personality' | 'motivation' |
  'background' | 'appearance' | 'voiceStyle' | 'arc'
> & { fieldStatus?: StoryFieldStatus | null; relationshipMap?: unknown; currentState?: unknown };
export type Location = HierarchicalEntity & OptionalText<
  'locationType' | 'environment' | 'atmosphere' | 'terrain' | 'climate' |
  'accessRule' | 'dangerLevel' | 'lifecycleStatus'
> & { fieldStatus?: StoryFieldStatus | null };
export type Faction = HierarchicalEntity & OptionalText<'factionType' | 'ideology' | 'goal' | 'structure' | 'resources' | 'status'>;
export type Species = HierarchicalEntity & OptionalText<
  'speciesType' | 'appearance' | 'lifespan' | 'reproduction' | 'socialStructure' | 'rarity' | 'status'
>;
export type StoryItem = HierarchicalEntity & OptionalText<
  'itemType' | 'origin' | 'appearance' | 'function' | 'effect' | 'cost' |
  'limitation' | 'owner' | 'location' | 'lifecycleStatus'
>;
export type Ability = NamedEntity & OptionalText<
  'abilityType' | 'narrativeRole' | 'summary' | 'description' | 'effect' | 'cost' |
  'limitation' | 'condition' | 'source' | 'progression' | 'masteryNotes' | 'countermeasure' | 'visibility'
> & { orderIndex?: number };
export type WorldRule = EntityBase & OptionalText<
  'summary' | 'content' | 'ruleType' | 'category' | 'priority' | 'status' |
  'condition' | 'effect' | 'cost' | 'exception' | 'violationConsequence' | 'visibility'
> & { title: string; isHardRule?: boolean; isRevealed?: boolean };
export type WorldItem = EntityBase & OptionalText<'summary' | 'content' | 'visibility'> & { type: string; name: string; tags?: string[] };
export type CharacterInput = EntityInput<Character> & { name?: string };
export type LocationInput = EntityInput<Location> & { name?: string };
export type FactionInput = EntityInput<Faction> & { name?: string };
export type SpeciesInput = EntityInput<Species> & { name?: string };
export type StoryItemInput = EntityInput<StoryItem> & { name?: string };
export type AbilityInput = EntityInput<Ability> & { name?: string };
export type WorldRuleInput = EntityInput<WorldRule> & { title?: string };
export type WorldItemInput = EntityInput<WorldItem> & { name?: string };

export type RelationshipEntityType = 'character' | 'location' | 'faction' | 'species' | 'story_item' | 'ability' | 'world_rule' | 'world_item' | 'chapter' | 'chapter_plan';
export interface Relationship extends EntityBase {
  label?: string | null;
  sourceType: RelationshipEntityType;
  sourceId: string;
  targetType: RelationshipEntityType;
  targetId: string;
  relationType: string;
  description?: string | null;
  strength?: number | null;
  direction?: 'directed' | 'bidirectional' | string | null;
  isCurrent: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  evidenceType?: string | null;
  evidenceId?: string | null;
}
export interface RelationshipInput {
  label?: string;
  sourceType: RelationshipEntityType;
  sourceId: string;
  targetType: RelationshipEntityType;
  targetId: string;
  relationType: string;
  description?: string;
  strength?: number;
  importance?: number;
  direction?: 'directed' | 'bidirectional';
  isCurrent?: boolean;
  startsAt?: string;
  endsAt?: string;
  canonStatus?: string;
  evidenceType?: string;
  evidenceId?: string;
}
export interface RelationshipListQuery {
  sourceType?: RelationshipEntityType;
  sourceId?: string;
  targetType?: RelationshipEntityType;
  targetId?: string;
  entityType?: RelationshipEntityType;
  entityId?: string;
  relationType?: string;
  canonStatus?: string;
  isCurrent?: boolean;
  page?: number;
  pageSize?: number;
}
type ProfileCollections<K extends string> = Partial<Record<K, Record<string, unknown>[]>>;
type LatestState = { latestState?: Record<string, unknown> | null };
export type LocationProfile = { location: Location } & LatestState & ProfileCollections<'rules' | 'factions'>;
export type FactionProfile = { faction: Faction } & LatestState & ProfileCollections<'memberships' | 'relations' | 'rules' | 'locations'>;
export type SpeciesProfile = { species: Species } & ProfileCollections<'traits' | 'abilities' | 'rules'>;
export type StoryItemProfile = { storyItem: StoryItem } & LatestState & ProfileCollections<'rules'>;
export type AbilityProfile = { ability: Ability } & ProfileCollections<'rules'>;
export type WorldRuleProfile = { worldRule?: WorldRule; rule?: WorldRule } & ProfileCollections<'locations' | 'factions' | 'species'>;

export type CharacterState = EntityStateRecord & OptionalText<'location' | 'physicalState' | 'emotionalState' | 'goal' | 'statusNote'> & { characterId: string; knownSecrets?: unknown; relationshipChanges?: unknown };
export type CharacterIdentity = CanonChild & OptionalText<'description' | 'type' | 'startsAt' | 'endsAt'> & { characterId: string; title: string; isPublic: boolean; importance: number };
export type LocationState = EntityStateRecord & OptionalText<
  'lifecycleStatus' | 'dangerLevel' | 'accessRule' | 'visibility' | 'environmentChanges' | 'controlSummary' | 'eventSummary' | 'stateNote'
> & { locationId: string };
export type LocationRule = EntityRuleLinkRecord & { locationId: string };
export type LocationFaction = CanonChild & OptionalText<'relationType' | 'influenceLevel' | 'startsAt' | 'endsAt' | 'notes'> & { locationId: string; factionId: string; isCurrent: boolean };
export type FactionState = EntityStateRecord & OptionalText<
  'status' | 'powerLevel' | 'influenceLevel' | 'resourceState' | 'internalState' |
  'publicReputation' | 'goal' | 'conflictSummary' | 'eventSummary' | 'stateNote'
> & { factionId: string };
export type FactionMembership = CanonChild & OptionalText<
  'membershipType' | 'roleTitle' | 'rank' | 'department' | 'startsAt' | 'endsAt' | 'notes'
> & { factionId: string; characterId: string; isCurrent: boolean; isPublic: boolean };
export type FactionRelation = CanonChild & OptionalText<
  'relationType' | 'direction' | 'strength' | 'startsAt' | 'endsAt' | 'description'
> & { sourceFactionId: string; targetFactionId: string; isCurrent: boolean };
export type FactionRule = EntityRuleLinkRecord & { factionId: string };
export type SpeciesTrait = CanonChild & OptionalText<'traitType' | 'summary' | 'description'> & { speciesId: string; name: string; isInheritable: boolean; isCommon: boolean; importance: number };
export type SpeciesAbility = CanonChild & OptionalText<
  'abilityType' | 'summary' | 'description' | 'effect' | 'cost' | 'limitation' |
  'condition' | 'inheritanceType' | 'awakeningCondition' | 'masteryNotes' | 'visibility'
> & { speciesId: string; name: string; aliases?: string[]; isCommon: boolean; isInheritable: boolean; isUnique: boolean; importance: number };
export type SpeciesRule = EntityRuleLinkRecord & { speciesId: string };
export type StoryItemState = EntityStateRecord & OptionalText<
  'owner' | 'location' | 'lifecycleStatus' | 'visibility' | 'condition' | 'powerState' | 'eventSummary' | 'stateNote'
> & { storyItemId: string };
export type StoryItemRule = EntityRuleLinkRecord & { storyItemId: string };
export type AbilityRule = EntityRuleLinkRecord & { abilityId: string };
type ChildInput<T, Parent extends keyof T> = Partial<Omit<T, 'id' | 'projectId' | 'createdAt' | 'updatedAt' | 'deletedAt' | Parent>>;
type RuleInput<T, Parent extends keyof T> = Partial<Omit<T, 'id' | 'projectId' | 'createdAt' | 'updatedAt' | Parent>> & { worldRuleId?: string };
export type CharacterStateInput = ChildInput<CharacterState, 'characterId'>;
export type CharacterIdentityInput = EntityInput<CharacterIdentity, 'characterId'> & { title?: string };
export type LocationStateInput = ChildInput<LocationState, 'locationId'>;
export type LocationRuleInput = RuleInput<LocationRule, 'locationId'>;
export type LocationFactionInput = EntityInput<LocationFaction, 'locationId'> & { factionId?: string };
export type FactionStateInput = ChildInput<FactionState, 'factionId'>;
export type FactionMembershipInput = EntityInput<FactionMembership, 'factionId'> & { characterId?: string };
export type FactionRelationInput = EntityInput<FactionRelation, 'sourceFactionId'> & { targetFactionId?: string };
export type FactionRuleInput = RuleInput<FactionRule, 'factionId'>;
export type SpeciesTraitInput = EntityInput<SpeciesTrait, 'speciesId'> & { name?: string };
export type SpeciesAbilityInput = EntityInput<SpeciesAbility, 'speciesId'> & { name?: string };
export type SpeciesRuleInput = RuleInput<SpeciesRule, 'speciesId'>;
export type StoryItemStateInput = ChildInput<StoryItemState, 'storyItemId'>;
export type StoryItemRuleInput = RuleInput<StoryItemRule, 'storyItemId'>;
export type AbilityRuleInput = RuleInput<AbilityRule, 'abilityId'>;
