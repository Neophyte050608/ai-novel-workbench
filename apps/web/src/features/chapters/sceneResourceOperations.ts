import { getSceneProfile, createScenePlan, updateScenePlan, createSceneVersion, updateSceneVersion, createSceneSummary, updateSceneSummary, createSceneHandoff, updateSceneHandoff } from '../scenes/api';
import type { Scene, SceneProfile, ScenePlanInput, SceneVersionInput, SceneSummaryInput, SceneHandoffInput } from '../scenes/types';
import type { EditingSceneResourceState } from './writingModels';
import { normalizeNullableFields, normalizeString, parseStructuredField, stripUndefined } from './writingModels';
import { mapConcurrent } from '../../shared/async/mapConcurrent';

export type SceneProfileLoad = { profiles: Record<string, SceneProfile | undefined>; errors: Record<string, string> };
export async function loadSceneProfiles(projectId: string, scenes: Scene[], known: Record<string, SceneProfile | undefined> = {}, cancelled: () => boolean = () => false): Promise<SceneProfileLoad> {
  const profiles = { ...known };
  const errors: Record<string, string> = {};
  await mapConcurrent(scenes, 4, async (scene) => {
    try { profiles[scene.id] = await getSceneProfile(projectId, scene.id); }
    catch (error) { errors[scene.id] = String((error as Error).message ?? error); }
  }, cancelled);
  return { profiles, errors };
}

export function saveResource(projectId: string, sceneId: string, editing: EditingSceneResourceState, values: Record<string, unknown>, currentVersionId?: string | null) {
  if (editing.kind === 'plan') {
    const input: ScenePlanInput = normalizeNullableFields(values, ['title', 'goal', 'outline', 'conflict', 'choice', 'consequence', 'readerPromise', 'readerPayoff', 'nextHook']);
    return editing.mode === 'create' ? createScenePlan(projectId, sceneId, input) : updateScenePlan(projectId, editing.item.id, input);
  }
  if (editing.kind === 'version') {
    const content = normalizeString(values.content);
    if (!content) throw new Error('请填写正文');
    const source = normalizeString(values.source) ?? 'user';
    if (!['user', 'imported', 'ai'].includes(source)) throw new Error('来源只能选择“手动记录、导入内容、智能辅助”。');
    const wordCount = typeof values.wordCount === 'number' ? values.wordCount : undefined;
    const input: SceneVersionInput = { content, source, wordCount, changeSummary: normalizeString(values.changeSummary), basedOnVersionId: normalizeString(values.basedOnVersionId) };
    return editing.mode === 'create' ? createSceneVersion(projectId, sceneId, input) : updateSceneVersion(projectId, editing.item.id, input);
  }
  if (editing.kind === 'summary') {
    const summary = normalizeString(values.summary);
    if (!summary) throw new Error('请填写摘要');
    const input: SceneSummaryInput = {
      sceneVersionId: normalizeString(values.sceneVersionId) ?? currentVersionId ?? undefined,
      summary,
      keyEvents: parseStructuredField(values.keyEventsText),
      characterChanges: parseStructuredField(values.characterChangesText),
      newFacts: parseStructuredField(values.newFactsText),
      createdBy: 'user',
    };
    stripUndefined(input);
    return editing.mode === 'create' ? createSceneSummary(projectId, sceneId, input) : updateSceneSummary(projectId, editing.item.id, input);
  }
  const input: SceneHandoffInput = {
    sceneVersionId: normalizeString(values.sceneVersionId) ?? currentVersionId ?? undefined,
    nextSceneId: normalizeString(values.nextSceneId),
    readerKnows: parseStructuredField(values.readerKnowsText),
    actualChanges: parseStructuredField(values.actualChangesText),
    openQuestions: parseStructuredField(values.openQuestionsText),
    nextSceneMust: parseStructuredField(values.nextSceneMustText),
    riskNotes: parseStructuredField(values.riskNotesText),
    createdBy: 'user',
  };
  stripUndefined(input);
  return editing.mode === 'create' ? createSceneHandoff(projectId, sceneId, input) : updateSceneHandoff(projectId, editing.item.id, input);
}
