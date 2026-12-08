import type {
  CanonStatus, GeneratedDraft, GenerationProgress, GenerationSseEvent,
  GenerationTaskType, SceneRecapScope, ChapterVersionGenerationMode,
  ChapterProgressItem, Chapter, WorldRule, WorldRuleInput, Character,
  LocationRule, SceneSummaryDraftPayload, JsonValue, EntityStateRecord,
} from '../src';
import type * as WebEntities from '../../../apps/web/src/features/entities/types';
import type * as WebWriting from '../../../apps/web/src/features/chapters/types';
import type * as WebScenes from '../../../apps/web/src/features/chapters/sceneTypes';
import type * as WebDrafts from '../../../apps/web/src/features/ai-drafts/types';

type Assert<T extends true> = T;
type Extends<A, B> = [A] extends [B] ? true : false;
type Equal<A, B> = Extends<A, B> extends true ? Extends<B, A> : false;
// Compile-time fixtures exercise the stable consumers without changing them.
type _Character = Assert<Equal<Character, WebEntities.Character>>;
type _Rule = Assert<Equal<WorldRule, WebEntities.WorldRule>>;
type _RuleInput = Assert<Equal<WorldRuleInput, WebEntities.WorldRuleInput>>;
type _Chapter = Assert<Equal<Chapter, WebWriting.Chapter>>;
type _Progress = Assert<Equal<ChapterProgressItem, WebWriting.ChapterProgressItem>>;
type _SceneSummary = Assert<Extends<SceneSummaryDraftPayload, WebDrafts.SceneSummaryDraftPayload>>;
type _SceneDates = Assert<Equal<WebScenes.Scene['createdAt'], Chapter['createdAt']>>;
type _NullableProject = Assert<Equal<GeneratedDraft['projectId'], string | null>>;
type _InternalDate = Assert<Equal<GeneratedDraft<Date>['createdAt'], Date>>;
type _HttpDate = Assert<Equal<GeneratedDraft['createdAt'], string>>;
type _UnknownPayload = Assert<Equal<GeneratedDraft['payload'], unknown>>;
type _NoRuleName = Assert<Equal<'name' extends keyof WorldRule ? true : false, false>>;
type _StateNotCanon = Assert<Equal<'canonStatus' extends keyof EntityStateRecord ? true : false, false>>;
type _RuleCompatibility = Assert<Equal<LocationRule['deletedAt'], string | null | undefined>>;

const openCanon: CanonStatus = 'legacy_custom_status';
const nullableDraft: GeneratedDraft = {
  id: 'global-draft', projectId: null, targetType: 'project_profile',
  draftType: 'create', status: 'pending', payload: { nested: ['story', null] },
  sourceAttemptId: 'attempt', outputIndex: null, createdAt: '2026-12-09T00:00:00Z',
  updatedAt: '2026-12-09T00:00:00Z',
};
const terminal: GenerationProgress = {
  taskId: 'task', sequence: 7, status: 'succeeded', text: '全文\n终态',
  startedAt: '2026-12-09T00:00:00Z', drafts: [nullableDraft],
};
const internalTerminal: GenerationProgress<GeneratedDraft<Date>> = {
  ...terminal, drafts: [{
    ...nullableDraft, createdAt: new Date(), updatedAt: new Date(),
    appliedAt: null, discardedAt: null, supersededAt: null, deletedAt: null,
  }],
};
const readonlyJson: JsonValue = { refs: ['a', 'b'] as const, nested: { unknown: null } };
const readonlyItems: Extract<JsonValue, readonly unknown[]> = ['a', 'b'] as const;
const scope: SceneRecapScope = 'both';
const mode: ChapterVersionGenerationMode = 'transition';
const active: GenerationTaskType = 'generateStoryEntities';
const legacyEvent: GenerationSseEvent = { type: 'done', resultId: 'draft' };
// @ts-expect-error Historical database tasks are not active registry tasks.
const historical: GenerationTaskType = 'continueChapter';
// @ts-expect-error HTTP timestamps cannot contain internal Date objects.
const httpDate: Chapter['createdAt'] = new Date();
// @ts-expect-error Unknown JSON must be narrowed before reading a field.
nullableDraft.payload.title;
// @ts-expect-error A readonly JSON collection cannot be mutated.
readonlyItems.push('c');
declare const arbitraryFieldStatus: JsonValue;
// @ts-expect-error Arbitrary database JSON requires semantic validation before StoryFieldStatus.
const invalidFieldStatus: Character['fieldStatus'] = arbitraryFieldStatus;
void [openCanon, internalTerminal, readonlyJson, scope, mode, active, legacyEvent, historical, httpDate];
