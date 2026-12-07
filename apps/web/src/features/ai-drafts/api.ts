import { apiGet, apiPatch, apiPost } from '../../shared/api/client';
import type { AiDraftListQuery, ApplyAiDraftInput, CreateAiDraftInput, CreateProjectProfileDraftInput, GenerateChapterPlanInput, GenerateChapterPlansInput, GenerateChapterScenesInput, GenerateChapterSummaryInput, GenerateChapterVersionInput, GenerateScenePlanInput, GenerateSceneRecapInput, GenerateSceneVersionInput, GenerateStoryEntitiesInput, GenerateVolumesInput, GeneratedDraft, GeneratedProjectProfileCandidate, GenerationContextPreview, RegenerateAiDraftInput, ReviseProjectProfileInput, UpdateAiDraftInput } from './types';
export { startProfileStream, startStoryStream, startVolumesStream, startChapterPlansStream, startChapterPlanStream, startChapterScenesStream, startScenePlanStream, startSceneVersionStream, startSceneRecapStream, startChapterVersionStream, startChapterSummaryStream, subscribeGeneration, cancelGeneration, getGenerationProgress } from './streaming';

function buildQuery(query: AiDraftListQuery = {}) {
  const params = new URLSearchParams();
  if (query.targetType) params.set('targetType', query.targetType);
  if (query.targetId) params.set('targetId', query.targetId);
  if (query.status) params.set('status', query.status);
  const value = params.toString();
  return value ? `?${value}` : '';
}

export function listAiDrafts(projectId: string, query: AiDraftListQuery = {}) {
  return apiGet<GeneratedDraft[]>(`/projects/${projectId}/ai-drafts${buildQuery(query)}`);
}

export function createAiDraft(projectId: string, input: CreateAiDraftInput) {
  return apiPost<GeneratedDraft>(`/projects/${projectId}/ai-drafts`, input);
}

export function createNewProjectProfileCandidate(input: CreateProjectProfileDraftInput) {
  return apiPost<GeneratedProjectProfileCandidate>('/ai-drafts/generation/project-profile', input);
}

export function createProjectProfileDraft(projectId: string, input: ReviseProjectProfileInput) {
  return apiPost<GeneratedDraft>(`/projects/${projectId}/ai-drafts/generation/project-profile`, input);
}

export function generateStoryEntities(projectId: string, input: GenerateStoryEntitiesInput) {
  return apiPost<GeneratedDraft[]>(`/projects/${projectId}/ai-drafts/generation/story-entities`, input);
}

export function previewChapterScenesContext(projectId: string, input: GenerateChapterScenesInput) {
  return apiPost<GenerationContextPreview>(`/projects/${projectId}/ai-drafts/generation/chapter-scenes/context`, input);
}

export function previewScenePlanContext(projectId: string, input: GenerateScenePlanInput) {
  return apiPost<GenerationContextPreview>(`/projects/${projectId}/ai-drafts/generation/scene-plan/context`, input);
}

export function previewSceneVersionContext(projectId: string, input: GenerateSceneVersionInput) {
  return apiPost<GenerationContextPreview>(`/projects/${projectId}/ai-drafts/generation/scene-version/context`, input);
}

export function previewSceneRecapContext(projectId: string, input: GenerateSceneRecapInput) {
  return apiPost<GenerationContextPreview>(`/projects/${projectId}/ai-drafts/generation/scene-recap/context`, input);
}

export function previewChapterVersionContext(projectId: string, input: GenerateChapterVersionInput) {
  return apiPost<GenerationContextPreview>(`/projects/${projectId}/ai-drafts/generation/chapter-version/context`, input);
}

export function previewChapterSummaryContext(projectId: string, input: GenerateChapterSummaryInput) {
  return apiPost<GenerationContextPreview>(`/projects/${projectId}/ai-drafts/generation/chapter-summary/context`, input);
}

export function previewVolumesContext(projectId: string, input: GenerateVolumesInput) {
  return apiPost<GenerationContextPreview>(`/projects/${projectId}/ai-drafts/generation/volumes/context`, input);
}

export function previewChapterPlansContext(projectId: string, input: GenerateChapterPlansInput) {
  return apiPost<GenerationContextPreview>(`/projects/${projectId}/ai-drafts/generation/chapter-plans/context`, input);
}

export function previewChapterPlanContext(projectId: string, input: GenerateChapterPlanInput) {
  return apiPost<GenerationContextPreview>(`/projects/${projectId}/ai-drafts/generation/chapter-plan/context`, input);
}

export function getAiDraft(projectId: string, draftId: string) {
  return apiGet<GeneratedDraft>(`/projects/${projectId}/ai-drafts/${draftId}`);
}

export function updateAiDraft(projectId: string, draftId: string, input: UpdateAiDraftInput) {
  return apiPatch<GeneratedDraft>(`/projects/${projectId}/ai-drafts/${draftId}`, input);
}

export function discardAiDraft(projectId: string, draftId: string) {
  return apiPost<GeneratedDraft>(`/projects/${projectId}/ai-drafts/${draftId}/discard`, {});
}

export function applyAiDraft(projectId: string, draftId: string, input: ApplyAiDraftInput = {}) {
  return apiPost<GeneratedDraft>(`/projects/${projectId}/ai-drafts/${draftId}/apply`, input);
}

export function regenerateAiDraft(projectId: string, draftId: string, input: RegenerateAiDraftInput = {}) {
  return apiPost<GeneratedDraft>(`/projects/${projectId}/ai-drafts/${draftId}/regenerate`, input);
}
