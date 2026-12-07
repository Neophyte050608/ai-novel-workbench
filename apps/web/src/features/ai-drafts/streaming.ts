import { apiGet, apiPost } from '../../shared/api/client';
import type { CreateProjectProfileDraftInput, GenerateChapterPlanInput, GenerateChapterPlansInput, GenerateChapterScenesInput, GenerateChapterSummaryInput, GenerateChapterVersionInput, GenerateScenePlanInput, GenerateSceneRecapInput, GenerateSceneVersionInput, GenerateStoryEntitiesInput, GenerateVolumesInput, GeneratedDraft } from './types';

export type GenerationProgress = {
  taskId: string;
  sequence: number;
  status: 'pending' | 'running' | 'saving' | 'succeeded' | 'failed' | 'canceled';
  text: string;
  startedAt: string;
  error?: string;
  drafts?: GeneratedDraft[];
  input?: Record<string, unknown>;
};

export function startProfileStream(input: CreateProjectProfileDraftInput & { requestKey: string }) {
  return startRequest('/ai-drafts/generation/project-profile/stream', input);
}

export function startStoryStream(projectId: string, input: GenerateStoryEntitiesInput & { requestKey: string }) {
  return startRequest(`/projects/${projectId}/ai-drafts/generation/story-entities/stream`, input);
}

export function startChapterScenesStream(projectId: string, input: GenerateChapterScenesInput & { requestKey: string }) {
  return startRequest(`/projects/${projectId}/ai-drafts/generation/chapter-scenes/stream`, input);
}

export function startScenePlanStream(projectId: string, input: GenerateScenePlanInput & { requestKey: string }) {
  return startRequest(`/projects/${projectId}/ai-drafts/generation/scene-plan/stream`, input);
}

export function startSceneVersionStream(projectId: string, input: GenerateSceneVersionInput & { requestKey: string }) {
  return startRequest(`/projects/${projectId}/ai-drafts/generation/scene-version/stream`, input);
}

export function startSceneRecapStream(projectId: string, input: GenerateSceneRecapInput & { requestKey: string }) {
  return startRequest(`/projects/${projectId}/ai-drafts/generation/scene-recap/stream`, input);
}

export function startChapterVersionStream(projectId: string, input: GenerateChapterVersionInput & { requestKey: string }) {
  return startRequest(`/projects/${projectId}/ai-drafts/generation/chapter-version/stream`, input);
}

export function startChapterSummaryStream(projectId: string, input: GenerateChapterSummaryInput & { requestKey: string }) {
  return startRequest(`/projects/${projectId}/ai-drafts/generation/chapter-summary/stream`, input);
}

export function startVolumesStream(projectId: string, input: GenerateVolumesInput & { requestKey: string }) {
  return startRequest(`/projects/${projectId}/ai-drafts/generation/volumes/stream`, input);
}

export function startChapterPlansStream(projectId: string, input: GenerateChapterPlansInput & { requestKey: string }) {
  return startRequest(`/projects/${projectId}/ai-drafts/generation/chapter-plans/stream`, input);
}

export function startChapterPlanStream(projectId: string, input: GenerateChapterPlanInput & { requestKey: string }) {
  return startRequest(`/projects/${projectId}/ai-drafts/generation/chapter-plan/stream`, input);
}

async function startRequest(path: string, input: unknown): Promise<{ taskId: string }> {
  try {
    return await apiPost<{ taskId: string }>(path, input);
  } catch (error) {
    // A lost response can follow successful task creation. Reuse the same request key.
    if (!(error instanceof TypeError)) throw error;
    return apiPost<{ taskId: string }>(path, input);
  }
}

function taskPath(taskId: string, projectId?: string) {
  return `${projectId ? `/projects/${projectId}` : ''}/generation-tasks/${taskId}`;
}

export function cancelGeneration(taskId: string, projectId?: string) {
  return apiPost<GenerationProgress>(`${taskPath(taskId, projectId)}/cancel`, {});
}

export function getGenerationProgress(taskId: string, projectId?: string) {
  return apiGet<GenerationProgress>(`${taskPath(taskId, projectId)}/progress`);
}

export function subscribeGeneration(
  taskId: string,
  options: { projectId?: string; onProgress: (progress: GenerationProgress) => void; onReconnect: () => void; onError: (error: Error) => void },
) {
  const base = import.meta.env?.VITE_API_BASE ?? '/api';
  const source = new EventSource(`${base}${taskPath(taskId, options.projectId)}/events`);
  let closed = false;
  let latest = 0;
  source.addEventListener('progress', (event) => {
    const progress = JSON.parse((event as MessageEvent).data) as GenerationProgress;
    if (progress.sequence < latest || closed) return;
    latest = progress.sequence;
    options.onProgress(progress);
    if (['succeeded', 'failed', 'canceled'].includes(progress.status)) { closed = true; source.close(); }
  });
  source.onerror = () => {
    if (closed) return;
    options.onReconnect();
    getGenerationProgress(taskId, options.projectId).then((progress) => {
      if (closed) return;
      if (progress.sequence > latest) { latest = progress.sequence; options.onProgress(progress); }
      if (['succeeded', 'failed', 'canceled'].includes(progress.status)) { closed = true; source.close(); }
    }).catch((error) => {
      if (closed) return;
      // EventSource retries transient network failures. A missing task needs user action.
      if (/not found|unavailable|不存在|404/i.test(String(error.message))) {
        closed = true;
        source.close();
        options.onError(error);
      }
    });
  };
  return () => { closed = true; source.close(); };
}
