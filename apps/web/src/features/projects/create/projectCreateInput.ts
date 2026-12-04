import type { ProjectProfileDraftEditorState } from '../projectProfileDraftReview';
import type { CreateProjectInput } from '../types';

export function buildProjectCreateInput(values: CreateProjectInput & { idea?: string }): CreateProjectInput {
  const idea = values.idea?.trim();
  return {
    title: values.title?.trim(),
    genreIds: values.genreIds,
    primaryGenreId: values.genreIds?.[0],
    tagIds: values.tagIds,
    summary: values.summary?.trim() || idea || undefined,
    writingStyle: values.writingStyle?.trim() || undefined,
    status: 'planning',
  };
}

export function buildReviewedProjectCreateInput(values: CreateProjectInput): CreateProjectInput {
  const input: CreateProjectInput = { title: values.title.trim(), status: 'planning', genreIds: values.genreIds, primaryGenreId: values.genreIds?.[0], tagIds: values.tagIds };
  if (values.profileCandidateId) input.profileCandidateId = values.profileCandidateId;
  const textFields = ['subtitle', 'logline', 'summary', 'premise', 'coreIdea', 'mainPlot', 'intro', 'storySeed', 'worldview', 'eraBackground', 'targetLength', 'language', 'writingStyle', 'tone', 'pov', 'protagonist'] as const;
  for (const key of textFields) {
    const value = values[key];
    if (typeof value === 'string' && value.trim()) input[key] = value.trim();
  }
  for (const key of ['estimatedChapters', 'wordsPerChapter'] as const) {
    const value = values[key];
    if (typeof value === 'number' && Number.isFinite(value)) input[key] = value;
  }
  return input;
}

export function canSubmitProjectProfileCandidate(candidate: unknown, editor: ProjectProfileDraftEditorState) {
  return Boolean(candidate && editor.values.title?.trim() && editor.decisions.title === 'use_ai');
}
