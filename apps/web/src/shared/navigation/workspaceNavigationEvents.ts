import type { NovelLocationState } from './workspaceLocation';

export const workspaceDetailChangeEvent = 'ai-novel:workspace-detail-change';
export type WorkspaceDetailRequest = { patch: NovelLocationState; accepted: boolean; handled: boolean };

/** Synchronous request: editors update local selection only after acceptance. */
export function requestWorkspaceDetailChange(patch: NovelLocationState): boolean {
  if (typeof window === 'undefined') return true;
  const detail: WorkspaceDetailRequest = { patch, accepted: true, handled: false };
  window.dispatchEvent(new window.CustomEvent<WorkspaceDetailRequest>(workspaceDetailChangeEvent, { detail }));
  return detail.accepted;
}
