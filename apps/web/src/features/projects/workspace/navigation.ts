import type { NovelLocationState, WorkspaceSection } from '../../../shared/navigation/workspaceLocation';

export type ProjectLocation = Required<Pick<NovelLocationState, 'app' | 'view'>> & Omit<NovelLocationState, 'app' | 'view'>;
export type ProjectLocationPatch = Partial<ProjectLocation>;

type DetailKey = Exclude<keyof NovelLocationState, 'app' | 'view' | 'projectId' | 'section'>;
const sectionDetailKeys: Partial<Record<WorkspaceSection, readonly DetailKey[]>> = {
  chapters: ['chapterId', 'sceneId', 'sceneTab', 'chapterTab'],
  scenes: ['chapterId', 'sceneId'],
  planning: ['volumeId', 'planId', 'includeArchived'],
  preparation: ['preparationKind', 'preparationQuickEntry', 'preparationFromAiCreate'],
};

export function workspaceDetailKeys(section: WorkspaceSection | undefined): readonly DetailKey[] {
  return (section && sectionDetailKeys[section]) || [];
}

function copyDetail<K extends DetailKey>(target: ProjectLocation, source: ProjectLocationPatch, key: K) {
  const value = source[key];
  if (value !== undefined) target[key] = value;
}

export function mergeProjectLocation(current: ProjectLocation, patch: ProjectLocationPatch): ProjectLocation {
  const merged = { ...current, ...patch };
  const next: ProjectLocation = { app: patch.app ?? current.app, view: patch.view ?? current.view };
  if (merged.projectId !== undefined) next.projectId = merged.projectId;
  if (next.app !== 'shelf' || next.view !== 'workspace') return next;

  if (merged.section !== undefined) next.section = merged.section;
  // Entering a workspace or changing sections can carry a destination, but not inherited details.
  const sameScope = next.projectId === current.projectId && current.app === 'shelf' && current.view === 'workspace' && next.section === current.section;
  const details = sameScope ? merged : patch;
  if (next.projectId !== current.projectId && next.section !== 'preparation') return next;
  for (const key of workspaceDetailKeys(next.section)) copyDetail(next, details, key);
  return next;
}
