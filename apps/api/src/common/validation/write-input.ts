import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

type Kind = 'string' | 'nonNullString' | 'strings' | 'integer' | 'nullableInteger' | 'number' | 'boolean' | 'json' | 'object' | 'nullableObject';
type Schema = Record<string, Kind>;

export function fields(strings: string, extras: Schema = {}): Schema {
  return { ...Object.fromEntries(strings.split(/\s+/).filter(Boolean).map((key) => [key, 'string' as const])), ...extras };
}

/** Validate scalar values before service code or Prisma can interpret them as operations. */
export function validateWrite(value: unknown, schema: Schema, rejectUnknown = true): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('request body must be an object');
  for (const [key, item] of Object.entries(value)) {
    if (!Object.prototype.hasOwnProperty.call(schema, key)) {
      if (rejectUnknown) throw new BadRequestException(`field ${key} is not writable`);
      continue;
    }
    if (item === undefined) continue;
    const kind = schema[key];
    // Nullable optional text and JSON fields support explicit clearing. Required fields
    // and non-nullable fields are checked by the domain's create/update rules.
    if (item === null && (kind === 'string' || kind === 'json' || kind === 'nullableObject' || kind === 'nullableInteger')) continue;
    const valid = kind === 'json' ? isJson(item)
      : kind === 'object' || kind === 'nullableObject' ? Boolean(item) && typeof item === 'object' && !Array.isArray(item) && isJson(item)
      : kind === 'strings' ? Array.isArray(item) && item.every((entry) => typeof entry === 'string')
      : kind === 'integer' || kind === 'nullableInteger' ? typeof item === 'number' && Number.isSafeInteger(item) && item >= -2147483648 && item <= 2147483647
      : kind === 'number' ? typeof item === 'number' && Number.isFinite(item)
      : kind === 'nonNullString' ? typeof item === 'string'
      : typeof item === kind;
    if (!valid) throw new BadRequestException(`${key} must be ${kind}`);
  }
}

export function toPrismaNullableJson(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull | undefined {
  if (value === undefined) return undefined;
  return value === null ? Prisma.DbNull : value as Prisma.InputJsonValue;
}

export function normalizeNullableJsonFields<T extends Record<string, unknown>>(data: T, schema: keyof typeof writeSchemas): T {
  const result: Record<string, unknown> = { ...data };
  for (const [key, kind] of Object.entries(writeSchemas[schema])) {
    if ((kind === 'json' || kind === 'nullableObject') && result[key] === null) {
      result[key] = Prisma.DbNull;
    }
  }
  return result as T;
}

function isJson(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJson);
  return typeof value === 'object' && value !== null && Object.values(value).every(isJson);
}

const provenance = { importance: 'integer', sourceType: 'string', sourceId: 'string' } as const;
const ordered = { ...provenance, orderIndex: 'integer' } as const;
const rule = fields('worldRuleId relationType enforcementLevel notes', { isPrimary: 'boolean', orderIndex: 'integer' });
export const writeSchemas = {
  memoryEntry: fields('originChapterId originSceneId lastChapterId evidenceSummary sourceType sourceId', {
    type: 'nonNullString', title: 'nonNullString', content: 'nonNullString', status: 'nonNullString', trustState: 'nonNullString',
    importance: 'integer', originChapterOrder: 'nullableInteger', payoffHintChapterOrder: 'nullableInteger',
    readerKnows: 'json', metadata: 'nullableObject', entityLinks: 'json', allowPinnedOverride: 'boolean',
  }),
  memoryEntryUpdate: fields('originChapterId originSceneId lastChapterId evidenceSummary sourceType sourceId', {
    type: 'nonNullString', title: 'nonNullString', content: 'nonNullString', status: 'nonNullString', trustState: 'nonNullString',
    importance: 'integer', originChapterOrder: 'nullableInteger', payoffHintChapterOrder: 'nullableInteger',
    readerKnows: 'json', metadata: 'nullableObject', entityLinks: 'json', allowPinnedOverride: 'boolean',
  }),
  project: fields('title subtitle primaryGenreId logline summary premise coreIdea mainPlot intro storySeed worldview eraBackground targetLength writingStyle tone pov protagonist coverAssetId', { status: 'nonNullString', language: 'nonNullString', genreIds: 'strings', tagIds: 'strings', estimatedChapters: 'nullableInteger', wordsPerChapter: 'nullableInteger', metadata: 'json' }),
  character: fields('name kind role roleType lifeStatus personality motivation background appearance voiceStyle arc', { ...provenance, aliases: 'strings', fieldStatus: 'nullableObject', relationshipMap: 'json', currentState: 'json' }),
  characterState: fields('chapterId stage location physicalState emotionalState goal statusNote sourceType sourceId', { orderIndex: 'integer', knownSecrets: 'json', relationshipChanges: 'json' }),
  characterIdentity: fields('title description type startsAt endsAt', { ...provenance, isPublic: 'boolean' }),
  location: fields('parentId name locationType narrativeRole summary description environment atmosphere terrain climate accessRule dangerLevel lifecycleStatus visibility', { ...ordered, aliases: 'strings', fieldStatus: 'nullableObject' }),
  locationState: fields('chapterId stage lifecycleStatus dangerLevel accessRule visibility environmentChanges controlSummary eventSummary stateNote sourceType sourceId', { orderIndex: 'integer' }),
  locationFaction: fields('factionId relationType influenceLevel startsAt endsAt notes sourceType sourceId', { isCurrent: 'boolean' }),
  faction: fields('parentId name factionType narrativeRole summary description ideology goal structure resources status visibility', { ...ordered, aliases: 'strings' }),
  factionState: fields('chapterId stage status powerLevel influenceLevel resourceState internalState publicReputation goal conflictSummary eventSummary stateNote sourceType sourceId', { orderIndex: 'integer' }),
  factionMembership: fields('characterId membershipType roleTitle rank department startsAt endsAt notes sourceType sourceId', { isCurrent: 'boolean', isPublic: 'boolean' }),
  factionRelation: fields('targetFactionId relationType direction strength startsAt endsAt description sourceType sourceId', { isCurrent: 'boolean' }),
  species: fields('parentId name speciesType narrativeRole summary description appearance lifespan reproduction socialStructure rarity status visibility', { ...ordered, aliases: 'strings' }),
  speciesTrait: fields('traitType name summary description', { ...provenance, isInheritable: 'boolean', isCommon: 'boolean' }),
  speciesAbility: fields('name abilityType summary description effect cost limitation condition inheritanceType awakeningCondition masteryNotes visibility', { ...provenance, aliases: 'strings', isCommon: 'boolean', isInheritable: 'boolean', isUnique: 'boolean' }),
  storyItem: fields('parentId name itemType narrativeRole summary description origin appearance function effect cost limitation owner location lifecycleStatus visibility', { ...ordered, aliases: 'strings' }),
  storyItemState: fields('chapterId stage owner location lifecycleStatus visibility condition powerState eventSummary stateNote sourceType sourceId', { orderIndex: 'integer' }),
  ability: fields('name abilityType narrativeRole summary description effect cost limitation condition source progression masteryNotes countermeasure visibility', { ...ordered, aliases: 'strings' }),
  worldRule: fields('title summary content ruleType category condition effect cost exception violationConsequence', { ...provenance, priority: 'nonNullString', status: 'nonNullString', visibility: 'nonNullString', isHardRule: 'boolean', isRevealed: 'boolean' }),
  worldItem: fields('name summary content visibility', { ...provenance, type: 'nonNullString', tags: 'strings' }),
  relationship: fields('label description startsAt endsAt evidenceType evidenceId', { sourceType: 'nonNullString', sourceId: 'nonNullString', targetType: 'nonNullString', targetId: 'nonNullString', relationType: 'nonNullString', direction: 'nonNullString', canonStatus: 'nonNullString', strength: 'nullableInteger', importance: 'integer', isCurrent: 'boolean' }),
  rule,
  chapter: fields('title plannedTitle goal volumeId', { status: 'nonNullString', orderIndex: 'integer' }),
  chapterVersion: fields('content changeSummary', { source: 'nonNullString' }),
  chapterSummary: fields('chapterVersionId summary createdBy sourceType sourceId', { keyEvents: 'json', characterChanges: 'json', newFacts: 'json' }),
  volume: fields('title summary goal status', { orderIndex: 'integer' }),
  chapterPlan: fields('volumeId chapterId title goal outline pov sourceType sourceId', { status: 'nonNullString', constraints: 'json', orderIndex: 'integer' }),
  scene: fields('title goal storyTimeLabel povCharacterId primaryLocationId sourceType sourceId', { status: 'nonNullString', orderIndex: 'integer' }),
  scenePlan: fields('chapterPlanId title goal outline conflict choice consequence readerPromise readerPayoff nextHook sourceType sourceId', { constraints: 'json', orderIndex: 'integer' }),
  sceneVersion: fields('sourceType sourceId content changeSummary basedOnVersionId', { source: 'nonNullString', wordCount: 'nullableInteger' }),
  sceneSummary: fields('sceneVersionId summary createdBy sourceType sourceId', { keyEvents: 'json', characterChanges: 'json', locationChanges: 'json', factionChanges: 'json', worldRuleChanges: 'json', newFacts: 'json', readerVisibleInfo: 'json' }),
  sceneHandoff: fields('sceneVersionId nextSceneId createdBy sourceType sourceId', { readerKnows: 'json', actualChanges: 'json', openQuestions: 'json', promisesOpened: 'json', promisesClosed: 'json', nextSceneMust: 'json', riskNotes: 'json' }),
  providerCreate: fields('projectId name type baseUrl model gatewayKey apiKey', { config: 'object', isDefault: 'boolean', isEnabled: 'boolean' }),
  providerUpdate: fields('name baseUrl model gatewayKey apiKey', { config: 'object', isDefault: 'boolean', isEnabled: 'boolean', clearGatewayKey: 'boolean', clearApiKey: 'boolean' }),
  providerModels: fields('type baseUrl gatewayKey apiKey providerId'),
  providerTest: fields('type baseUrl gatewayKey apiKey model providerId'),
  draft: fields('targetType targetId draftType textPreview sourceTaskId feedback previousDraftId', { payload: 'json' }),
  draftUpdate: fields('textPreview feedback', { payload: 'json', review: 'object' }),
  writingReviewItemStatus: fields('', { status: 'nonNullString' }),
  context: fields('purpose volumeId planId chapterId sceneId userInput userGuidance', { includeDrafts: 'boolean', selectedDraftIds: 'strings', selectedCharacterIds: 'strings', selectedLocationIds: 'strings', excludedMemoryIds: 'strings', previousChapterCount: 'integer', count: 'integer' }),
} satisfies Record<string, Schema>;
