// Explicit exports keep runtime names discoverable for ESM consumers of the
// CommonJS build (Node's named-export detection cannot follow export-star).
export {
  characterRoleOptions, characterRelationshipOptions, storyFieldIssues,
  storyCharacterFields, storyLocationFields, storyFactionFields, storySpeciesFields,
  storyWorldRuleFields, storyAbilityFields, storyItemFields, storyEntityKinds,
  storyEntityRegistry, storyEntitySpecByTargetType, storyEntityDisplayName,
  missingStoryFields, isCharacterRelationshipType, characterRelationshipCategory,
} from './story-preparation';
export { GENERATION_TASK_TYPES } from './generation';
export { isDerivedRecordStale, normalizeSceneBeats, validateSceneBeats } from './writing';
export { WRITING_STYLE_PRESET_KEYS, WRITING_STYLE_PRESETS, DEFAULT_WRITING_CRAFT_CONFIG,
  normalizeWritingCraftConfig, validateWritingCraftConfig } from './writing-craft';
export { WRITING_REVIEW_CATEGORIES, WRITING_REVIEW_SEVERITIES,
  WRITING_REVIEW_ITEM_STATUSES, WRITING_REVIEW_EVIDENCE_SOURCE_TYPES } from './writing-review';
export { MANUSCRIPT_CONTENT_SOURCES, MANUSCRIPT_READINESS_SEVERITIES,
  MANUSCRIPT_READINESS_ISSUE_TYPES } from './manuscript';
export { SEARCH_SCOPES, SEARCH_HIT_TYPES } from './search';
export { AI_TOOL_NAMES, AI_TOOL_MODES, AI_TOOL_KINDS, AI_TOOL_ACTIVITY_PHASES } from './ai-tools';
export type {
  AiToolName, AiToolMode, AiToolKind, AiToolActivityPhase,
  AiToolSourceRef, AiToolError, AiToolCallTraceItem, AiToolActivityEvent,
} from './ai-tools';
export type { WritingStylePresetKey, WritingStyleExemplar, WritingCraftConfig } from './writing-craft';
export type { WritingReviewCategory, WritingReviewSeverity, WritingReviewItemStatus,
  WritingReviewEvidenceSourceType, WritingReviewEvidenceRef, WritingReviewIssue,
  WritingReviewDraftPayload, WritingReviewDraftMetadata } from './writing-review';
export type { ManuscriptContentSource, ManuscriptReadinessSeverity, ManuscriptReadinessIssueType,
  ManuscriptTocChapter, ManuscriptTocVolume, ManuscriptTocResponse, ManuscriptReadChapter,
  ManuscriptReadVolume, ManuscriptReadResponse, ManuscriptReadinessIssue,
  ManuscriptReadinessSummary, ManuscriptReadinessResponse } from './manuscript';
export type { SearchScope, SearchHitType, SearchHitItem, ProjectSearchResponse } from './search';
export type {
  CanonStatus, JsonValue, JsonObject, RecordDates, SourceRecord, SubResourceBase,
  EntityBaseRecord, EntityBase, EntityStateRecord, EntityRuleLinkRecord, EntityInput,
  OptionalText, ProjectSummary,
} from './common';
export type {
  GenerationTaskType, GenerationProgressStatus, GenerationProgress, GenerationSseEvent,
  SceneRecapScope, SceneVersionAiMode, ChapterVersionAiMode, ChapterVersionGenerationMode,
  GenerationInput, SourceGenerationInput, GenerationContextPreview,
  GenerationTokenUsageTotals, GenerationAnalyticsSummary,
  GenerationAnalyticsByTaskTypeItem, GenerationAnalyticsByModelItem,
  GenerationAnalyticsByDayItem, GenerationAnalyticsByChapterItem,
  ProjectGenerationAnalyticsResponse,
} from './generation';
export type {
  SceneBeatWordShare, SceneBeat, ScenePartialEditMode, SceneTextSelectionAnchor,
  VolumeLite, Volume, VolumeInput, ChapterPlan, ChapterPlanInput, Chapter, ChapterInput,
  ChapterProgressSceneItem, ChapterProgressItem, ChapterVersion, ChapterVersionInput,
  ChapterSummary, ChapterSummaryInput, ChapterProfile, AssembleChapterInput,
  Scene, SceneInput, ScenePlan, ScenePlanInput, SceneVersion, SceneVersionInput,
  SceneSummary, SceneSummaryInput, SceneHandoff, SceneHandoffInput,
  SceneReadinessItem, SceneReadiness, SceneProfile,
} from './writing';
export type {
  DraftStatus, GeneratedDraftStatus, GeneratedDraft, AiDraftListQuery,
  CreateAiDraftInput, UpdateAiDraftInput, ApplyAiDraftInput, RegenerateAiDraftInput,
  GeneratedProjectProfileCandidate, CreateProjectProfileDraftInput, ReviseProjectProfileInput,
  GenerateStoryEntitiesInput, GenerateChapterScenesInput, GenerateScenePlanInput,
  GenerateSceneVersionInput, GenerateSceneRecapInput, GenerateChapterVersionInput,
  GenerateChapterSummaryInput, GenerateVolumesInput, GenerateChapterPlansInput,
  GenerateChapterPlanInput, GenerateWritingReviewInput, UpdateWritingReviewItemStatusInput,
  VolumeDraftItem, VolumesDraftPayload, ChapterPlanDraftItem,
  ChapterPlansDraftPayload, ChapterPlanDraftPayload, ChapterSceneDraftItem,
  ChapterScenesDraftPayload, ScenePlanDraftPayload, SceneVersionDraftPayload,
  ChapterVersionDraftPayload, ChapterSummaryDraftPayload, SceneSummaryDraftPayload,
  SceneHandoffDraftPayload,
} from './drafts';
export type {
  Character, CharacterInput, Location, LocationInput, Faction, FactionInput,
  Species, SpeciesInput, StoryItem, StoryItemInput, Ability, AbilityInput,
  WorldRule, WorldRuleInput, WorldItem, WorldItemInput, Relationship,
  RelationshipEntityType, RelationshipInput, RelationshipListQuery,
  LocationProfile, FactionProfile, SpeciesProfile, StoryItemProfile, AbilityProfile,
  WorldRuleProfile, CharacterState, CharacterStateInput, CharacterIdentity,
  CharacterIdentityInput, LocationState, LocationStateInput, LocationRule,
  LocationRuleInput, LocationFaction, LocationFactionInput, FactionState,
  FactionStateInput, FactionMembership, FactionMembershipInput, FactionRelation,
  FactionRelationInput, FactionRule, FactionRuleInput, SpeciesTrait, SpeciesTraitInput,
  SpeciesAbility, SpeciesAbilityInput, SpeciesRule, SpeciesRuleInput,
  StoryItemState, StoryItemStateInput, StoryItemRule, StoryItemRuleInput,
  AbilityRule, AbilityRuleInput,
} from './entities';
export type {
  CharacterRole, CharacterRelationshipType, StoryFieldStatus, StoryCastMember,
  StoryField, StoryEntityKind, StoryEntitySpec,
} from './story-preparation';
