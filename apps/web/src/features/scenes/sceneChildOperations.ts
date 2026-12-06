import { createSceneHandoff, createScenePlan, createSceneSummary, createSceneVersion, deleteSceneHandoff, deleteScenePlan, deleteSceneSummary, deleteSceneVersion, listSceneHandoffs, listScenePlans, listSceneSummaries, listSceneVersions, updateSceneHandoff, updateScenePlan, updateSceneSummary, confirmSceneSummary, archiveSceneSummary, restoreSceneSummary, confirmSceneHandoff, archiveSceneHandoff, restoreSceneHandoff } from './api';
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
  if (kind === 'versions') return createSceneVersion(projectId, sceneId, { ...input, ...(!isDraft(editingItem) ? { basedOnVersionId: editingItem.id } : {}) } as SceneVersionInput);
  if (isDraft(editingItem)) {
    switch (kind) {
      case 'plans': return createScenePlan(projectId, sceneId, input as ScenePlanInput);
      case 'summaries': return createSceneSummary(projectId, sceneId, input as SceneSummaryInput);
      case 'handoffs': return createSceneHandoff(projectId, sceneId, input as SceneHandoffInput);
    }
  }
  switch (kind) {
    case 'plans': return updateScenePlan(projectId, editingItem.id, input as ScenePlanInput);
    case 'summaries': return updateSceneSummary(projectId, editingItem.id, input as SceneSummaryInput);
    case 'handoffs': return updateSceneHandoff(projectId, editingItem.id, input as SceneHandoffInput);
  }
}

export function lifecycleChild(projectId: string, kind: 'summaries' | 'handoffs', id: string, action: 'confirm' | 'archive' | 'restore') {
  if (kind === 'summaries') return action === 'confirm' ? confirmSceneSummary(projectId, id) : action === 'archive' ? archiveSceneSummary(projectId, id) : restoreSceneSummary(projectId, id);
  return action === 'confirm' ? confirmSceneHandoff(projectId, id) : action === 'archive' ? archiveSceneHandoff(projectId, id) : restoreSceneHandoff(projectId, id);
}

export async function deleteChild(projectId: string, kind: SceneChildKind, id: string) {
  switch (kind) {
    case 'plans': return deleteScenePlan(projectId, id);
    case 'versions': return deleteSceneVersion(projectId, id);
    case 'summaries': return deleteSceneSummary(projectId, id);
    case 'handoffs': return deleteSceneHandoff(projectId, id);
  }
}
