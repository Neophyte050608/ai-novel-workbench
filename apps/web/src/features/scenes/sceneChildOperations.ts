import { createSceneHandoff, createScenePlan, createSceneSummary, createSceneVersion, deleteSceneHandoff, deleteScenePlan, deleteSceneSummary, deleteSceneVersion, listSceneHandoffs, listScenePlans, listSceneSummaries, listSceneVersions, updateSceneHandoff, updateScenePlan, updateSceneSummary, updateSceneVersion } from './api';
import type { SceneHandoffInput, ScenePlanInput, SceneSummaryInput, SceneVersionInput } from './types';
import { isDraft, type SceneChildKind, type SceneChild, type SceneChildInput, type DraftChild } from './sceneWorkspaceModel';

export async function listChildren(projectId: string, sceneId: string, kind: SceneChildKind): Promise<SceneChild[]> {
  switch (kind) {
    case 'plans': return listScenePlans(projectId, sceneId);
    case 'versions': return listSceneVersions(projectId, sceneId);
    case 'summaries': return listSceneSummaries(projectId, sceneId);
    case 'handoffs': return listSceneHandoffs(projectId, sceneId);
  }
}

export async function saveChild(projectId: string, sceneId: string, kind: SceneChildKind, editingItem: SceneChild | DraftChild, input: SceneChildInput) {
  if (isDraft(editingItem)) {
    switch (kind) {
      case 'plans': return createScenePlan(projectId, sceneId, input as ScenePlanInput);
      case 'versions': return createSceneVersion(projectId, sceneId, input as SceneVersionInput);
      case 'summaries': return createSceneSummary(projectId, sceneId, input as SceneSummaryInput);
      case 'handoffs': return createSceneHandoff(projectId, sceneId, input as SceneHandoffInput);
    }
  }
  switch (kind) {
    case 'plans': return updateScenePlan(projectId, editingItem.id, input as ScenePlanInput);
    case 'versions': return updateSceneVersion(projectId, editingItem.id, input as SceneVersionInput);
    case 'summaries': return updateSceneSummary(projectId, editingItem.id, input as SceneSummaryInput);
    case 'handoffs': return updateSceneHandoff(projectId, editingItem.id, input as SceneHandoffInput);
  }
}

export async function deleteChild(projectId: string, kind: SceneChildKind, id: string) {
  switch (kind) {
    case 'plans': return deleteScenePlan(projectId, id);
    case 'versions': return deleteSceneVersion(projectId, id);
    case 'summaries': return deleteSceneSummary(projectId, id);
    case 'handoffs': return deleteSceneHandoff(projectId, id);
  }
}
