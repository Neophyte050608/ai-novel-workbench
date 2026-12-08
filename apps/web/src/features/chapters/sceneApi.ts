import { apiDelete, apiGet, apiPatch, apiPost } from '../../shared/api/client';
import type {
  Scene,
  SceneHandoff,
  SceneHandoffInput,
  SceneInput,
  ScenePlan,
  ScenePlanInput,
  SceneProfile,
  SceneSummary,
  SceneSummaryInput,
  SceneVersion,
  SceneVersionInput,
} from './sceneTypes';

export function listScenes(projectId: string, chapterId: string) {
  return apiGet<Scene[]>(`/projects/${projectId}/chapters/${chapterId}/scenes`);
}

export function createScene(projectId: string, chapterId: string, input: SceneInput) {
  return apiPost<Scene>(`/projects/${projectId}/chapters/${chapterId}/scenes`, input);
}

export function getScene(projectId: string, sceneId: string) {
  return apiGet<Scene>(`/projects/${projectId}/scenes/${sceneId}`);
}

export function updateScene(projectId: string, sceneId: string, input: SceneInput) {
  return apiPatch<Scene>(`/projects/${projectId}/scenes/${sceneId}`, input);
}

export function deleteScene(projectId: string, sceneId: string) {
  return apiDelete<Scene>(`/projects/${projectId}/scenes/${sceneId}`);
}

export function getSceneProfile(projectId: string, sceneId: string) {
  return apiGet<SceneProfile>(`/projects/${projectId}/scenes/${sceneId}/profile`);
}

export function listScenePlans(projectId: string, sceneId: string) {
  return apiGet<ScenePlan[]>(`/projects/${projectId}/scenes/${sceneId}/plans`);
}

export function createScenePlan(projectId: string, sceneId: string, input: ScenePlanInput) {
  return apiPost<ScenePlan>(`/projects/${projectId}/scenes/${sceneId}/plans`, input);
}

export function updateScenePlan(projectId: string, planId: string, input: ScenePlanInput) {
  return apiPatch<ScenePlan>(`/projects/${projectId}/scene-plans/${planId}`, input);
}

export function deleteScenePlan(projectId: string, planId: string) {
  return apiDelete<ScenePlan>(`/projects/${projectId}/scene-plans/${planId}`);
}

export function activateScenePlan(projectId: string, sceneId: string, planId: string) {
  return apiPost<Scene>(`/projects/${projectId}/scenes/${sceneId}/plans/${planId}/activate`, {});
}

export function listSceneVersions(projectId: string, sceneId: string) {
  return apiGet<SceneVersion[]>(`/projects/${projectId}/scenes/${sceneId}/versions`);
}

export function createSceneVersion(projectId: string, sceneId: string, input: SceneVersionInput) {
  return apiPost<SceneVersion>(`/projects/${projectId}/scenes/${sceneId}/versions`, input);
}

export function updateSceneVersion(projectId: string, versionId: string, input: SceneVersionInput) {
  return apiPatch<SceneVersion>(`/projects/${projectId}/scene-versions/${versionId}`, input);
}

export function deleteSceneVersion(projectId: string, versionId: string) {
  return apiDelete<SceneVersion>(`/projects/${projectId}/scene-versions/${versionId}`);
}

export function activateSceneVersion(projectId: string, sceneId: string, versionId: string) {
  return apiPost<Scene>(`/projects/${projectId}/scenes/${sceneId}/versions/${versionId}/activate`, {});
}

export function listSceneSummaries(projectId: string, sceneId: string) {
  return apiGet<SceneSummary[]>(`/projects/${projectId}/scenes/${sceneId}/summaries`);
}

export function createSceneSummary(projectId: string, sceneId: string, input: SceneSummaryInput) {
  return apiPost<SceneSummary>(`/projects/${projectId}/scenes/${sceneId}/summaries`, input);
}

export function updateSceneSummary(projectId: string, summaryId: string, input: SceneSummaryInput) {
  return apiPatch<SceneSummary>(`/projects/${projectId}/scene-summaries/${summaryId}`, input);
}

export function deleteSceneSummary(projectId: string, summaryId: string) {
  return apiDelete<SceneSummary>(`/projects/${projectId}/scene-summaries/${summaryId}`);
}

export function confirmSceneSummary(projectId: string, summaryId: string) {
  return apiPost<SceneSummary>(`/projects/${projectId}/scene-summaries/${summaryId}/confirm`, {});
}

export function archiveSceneSummary(projectId: string, summaryId: string) {
  return apiPost<SceneSummary>(`/projects/${projectId}/scene-summaries/${summaryId}/archive`, {});
}

export function restoreSceneSummary(projectId: string, summaryId: string) {
  return apiPost<SceneSummary>(`/projects/${projectId}/scene-summaries/${summaryId}/restore`, {});
}

export function listSceneHandoffs(projectId: string, sceneId: string) {
  return apiGet<SceneHandoff[]>(`/projects/${projectId}/scenes/${sceneId}/handoffs`);
}

export function createSceneHandoff(projectId: string, sceneId: string, input: SceneHandoffInput) {
  return apiPost<SceneHandoff>(`/projects/${projectId}/scenes/${sceneId}/handoffs`, input);
}

export function updateSceneHandoff(projectId: string, handoffId: string, input: SceneHandoffInput) {
  return apiPatch<SceneHandoff>(`/projects/${projectId}/scene-handoffs/${handoffId}`, input);
}

export function deleteSceneHandoff(projectId: string, handoffId: string) {
  return apiDelete<SceneHandoff>(`/projects/${projectId}/scene-handoffs/${handoffId}`);
}

export function confirmSceneHandoff(projectId: string, handoffId: string) {
  return apiPost<SceneHandoff>(`/projects/${projectId}/scene-handoffs/${handoffId}/confirm`, {});
}

export function archiveSceneHandoff(projectId: string, handoffId: string) {
  return apiPost<SceneHandoff>(`/projects/${projectId}/scene-handoffs/${handoffId}/archive`, {});
}

export function restoreSceneHandoff(projectId: string, handoffId: string) {
  return apiPost<SceneHandoff>(`/projects/${projectId}/scene-handoffs/${handoffId}/restore`, {});
}
