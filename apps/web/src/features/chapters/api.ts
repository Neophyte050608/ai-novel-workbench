import { apiDelete, apiGet, apiPatch, apiPost } from '../../shared/api/client';
import type { AssembleChapterInput, Chapter, ChapterInput, ChapterProfile, ChapterProgressItem, ChapterSummary, ChapterSummaryInput, ChapterVersion, ChapterVersionInput, VolumeLite } from './types';

export function listVolumes(projectId: string) {
  return apiGet<VolumeLite[]>(`/projects/${projectId}/volumes`);
}

export function listChapters(projectId: string) {
  return apiGet<Chapter[]>(`/projects/${projectId}/chapters`);
}

export function getChaptersProgress(projectId: string) {
  return apiGet<{ items: ChapterProgressItem[] }>(`/projects/${projectId}/chapters/progress`);
}

export function createChapter(projectId: string, input: ChapterInput) {
  return apiPost<Chapter>(`/projects/${projectId}/chapters`, input);
}

export function getChapter(projectId: string, chapterId: string) {
  return apiGet<Chapter>(`/projects/${projectId}/chapters/${chapterId}`);
}

export function updateChapter(projectId: string, chapterId: string, input: ChapterInput) {
  return apiPatch<Chapter>(`/projects/${projectId}/chapters/${chapterId}`, input);
}

export function deleteChapter(projectId: string, chapterId: string) {
  return apiDelete<Chapter>(`/projects/${projectId}/chapters/${chapterId}`);
}

export function createChapterVersion(projectId: string, chapterId: string, input: ChapterVersionInput) {
  return apiPost<ChapterVersion>(`/projects/${projectId}/chapters/${chapterId}/versions`, input);
}

export function activateChapterVersion(projectId: string, chapterId: string, versionId: string) {
  return apiPost<Chapter>(`/projects/${projectId}/chapters/${chapterId}/versions/${versionId}/activate`, {});
}

export function assembleChapterFromScenes(projectId: string, chapterId: string, input: AssembleChapterInput) {
  return apiPost<ChapterVersion>(`/projects/${projectId}/chapters/${chapterId}/assemble-from-scenes`, input);
}

export function getChapterProfile(projectId: string, chapterId: string) {
  return apiGet<ChapterProfile>(`/projects/${projectId}/chapters/${chapterId}/profile`);
}

export function createChapterSummary(projectId: string, chapterId: string, input: ChapterSummaryInput) {
  return apiPost<ChapterSummary>(`/projects/${projectId}/chapters/${chapterId}/summaries`, input);
}

export function updateChapterSummary(projectId: string, summaryId: string, input: ChapterSummaryInput) {
  return apiPatch<ChapterSummary>(`/projects/${projectId}/chapter-summaries/${summaryId}`, input);
}

export function deleteChapterSummary(projectId: string, summaryId: string) {
  return apiDelete<ChapterSummary>(`/projects/${projectId}/chapter-summaries/${summaryId}`);
}

export function confirmChapterSummary(projectId: string, summaryId: string) {
  return apiPost<ChapterSummary>(`/projects/${projectId}/chapter-summaries/${summaryId}/confirm`, {});
}

export function archiveChapterSummary(projectId: string, summaryId: string) {
  return apiPost<ChapterSummary>(`/projects/${projectId}/chapter-summaries/${summaryId}/archive`, {});
}

export function restoreChapterSummary(projectId: string, summaryId: string) {
  return apiPost<ChapterSummary>(`/projects/${projectId}/chapter-summaries/${summaryId}/restore`, {});
}

export function rollupChapterSummaryFromScenes(projectId: string, chapterId: string) {
  return apiPost<ChapterSummary>(`/projects/${projectId}/chapters/${chapterId}/summaries/rollup-from-scenes`, {});
}
