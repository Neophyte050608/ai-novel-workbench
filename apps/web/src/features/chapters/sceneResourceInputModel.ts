import type { SceneHandoffInput, ScenePlanInput, SceneSummaryInput, SceneVersionInput } from '../scenes/types';
import { normalizeString, parseStructuredField, resourceInitialValues, stripUndefined, type EditingSceneResourceState } from './writingModels';

export const summaryStructuredFields = ['keyEvents', 'characterChanges', 'newFacts'] as const;
export const handoffStructuredFields = ['readerKnows', 'actualChanges', 'openQuestions', 'promisesOpened', 'promisesClosed', 'nextSceneMust', 'riskNotes'] as const;

/** Editing untouched JSON keeps its original type, including JSON-looking strings. */
export function structuredResourceFields(values: Record<string, unknown>, original: Record<string, unknown>, initial: Record<string, unknown>, fields: readonly string[]) {
  return Object.fromEntries(fields.map((field) => {
    const key = `${field}Text`;
    if (values[key] === initial[key]) return [field, original[field]];
    return [field, normalizeString(values[key]) === null ? null : parseStructuredField(values[key])];
  }));
}

export function sceneResourceInput(editing: EditingSceneResourceState, values: Record<string, unknown>, currentVersionId?: string | null) {
  const original = editing.mode === 'edit' ? editing.item as unknown as Record<string, unknown> : {};
  const initial = (editing.baselineValues ?? resourceInitialValues(editing, currentVersionId)) as Record<string, unknown>;
  const optional = (key: string) => values[key] === undefined
    ? (initial[key] !== undefined ? null : undefined) : normalizeString(values[key]);
  if (editing.kind === 'plan') {
    const input: ScenePlanInput = Object.fromEntries(['title', 'goal', 'outline', 'conflict', 'choice', 'consequence', 'readerPromise', 'readerPayoff', 'nextHook'].map(key => [key, optional(key)]));
    stripUndefined(input);
    return input;
  }
  if (editing.kind === 'version') {
    const content = normalizeString(values.content);
    if (!content) throw new Error('请填写正文');
    const source = normalizeString(values.source) ?? 'user';
    if (!['user', 'imported', 'ai'].includes(source)) throw new Error('请选择正文来源');
    const input: SceneVersionInput = { content, source, wordCount: typeof values.wordCount === 'number' ? values.wordCount : undefined,
      changeSummary: optional('changeSummary'), basedOnVersionId: optional('basedOnVersionId') };
    stripUndefined(input);
    return input;
  }
  const versionId = optional('sceneVersionId');
  const structured = structuredResourceFields(values, original, initial,
    editing.kind === 'summary' ? summaryStructuredFields : handoffStructuredFields);
  const input: SceneSummaryInput | SceneHandoffInput = editing.kind === 'summary'
    ? { sceneVersionId: versionId, summary: normalizeString(values.summary) || undefined, ...structured }
    : { sceneVersionId: versionId, nextSceneId: optional('nextSceneId'), ...structured };
  if (editing.kind === 'summary' && !('summary' in input && input.summary)) throw new Error('请填写摘要');
  if (editing.mode === 'create') input.createdBy = 'user';
  stripUndefined(input);
  return input;
}
