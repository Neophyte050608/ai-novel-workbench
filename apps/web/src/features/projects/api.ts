import { apiDelete, apiGet, apiPatch, apiPost } from '../../shared/api/client';
import type { PaginatedResponse } from '../../shared/api/types';
import type { CreateProjectInput, Project, TaxonomyItem, UpdateProjectInput } from './types';

export function listProjects() {
  return apiGet<Project[] | PaginatedResponse<Project>>('/projects');
}

export function createProject(input: CreateProjectInput) {
  const { profileCandidateId, ...data } = input;
  const path = profileCandidateId ? `/ai-drafts/project-profile/${encodeURIComponent(profileCandidateId)}/create-project` : '/projects';
  return apiPost<Project>(path, data);
}

export function getProject(id: string) {
  return apiGet<Project>(`/projects/${id}`);
}

export function updateProject(id: string, input: UpdateProjectInput) {
  return apiPatch<Project>(`/projects/${id}`, input);
}

export function deleteProject(id: string) {
  return apiDelete<Project>(`/projects/${id}`);
}

export function listGenres() {
  return apiGet<TaxonomyItem[]>('/taxonomy/genres');
}

export function listTags() {
  return apiGet<TaxonomyItem[]>('/taxonomy/tags');
}
