import { getSceneProfile, createScenePlan, updateScenePlan, createSceneVersion, updateSceneVersion, createSceneSummary, updateSceneSummary, createSceneHandoff, updateSceneHandoff } from '../scenes/api';
import type { Scene, SceneProfile, ScenePlanInput, SceneVersionInput, SceneSummaryInput, SceneHandoffInput } from '../scenes/types';
import type { EditingSceneResourceState } from './writingModels';
import { sceneResourceInput } from './sceneResourceInputModel';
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
  const input = sceneResourceInput(editing, values, currentVersionId);
  if (editing.kind === 'plan') {
    return editing.mode === 'create' ? createScenePlan(projectId, sceneId, input as ScenePlanInput) : updateScenePlan(projectId, editing.item.id, input as ScenePlanInput);
  }
  if (editing.kind === 'version') {
    return editing.mode === 'create' ? createSceneVersion(projectId, sceneId, input as SceneVersionInput) : updateSceneVersion(projectId, editing.item.id, input as SceneVersionInput);
  }
  if (editing.kind === 'summary') {
    return editing.mode === 'create' ? createSceneSummary(projectId, sceneId, input as SceneSummaryInput) : updateSceneSummary(projectId, editing.item.id, input as SceneSummaryInput);
  }
  return editing.mode === 'create' ? createSceneHandoff(projectId, sceneId, input as SceneHandoffInput) : updateSceneHandoff(projectId, editing.item.id, input as SceneHandoffInput);
}
