import { apiPost } from '../../shared/api/client';
import type { GenerateStoryEntitiesInput } from '../ai-drafts/types';

export type ContextSource = { type: string; id: string; label?: string };
export type PreparationContext = { sourceRefs: ContextSource[]; payload: Record<string, unknown> };
export function previewStoryContext(projectId: string, input: GenerateStoryEntitiesInput) {
  return apiPost<PreparationContext>(`/projects/${projectId}/ai-drafts/generation/story-entities/context`, input);
}
