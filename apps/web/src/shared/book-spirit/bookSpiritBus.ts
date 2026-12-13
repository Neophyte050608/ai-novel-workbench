import type { WorkspaceSection } from '../navigation/workspaceLocation';

/** Author input for an existing generation session; never a local replacement request. */
export type BookSpiritWritingInput = {
  instruction?: string;
  originalText?: string;
  writeMode?: 'draft' | 'polish' | 'rewrite';
};

export type BookSpiritCommand =
  | { section: 'info'; action: 'dossier-ai'; intent?: 'revise' | 'reimagine'; draftId?: string }
  | { section: 'info'; action: 'dossier-field'; fieldKey: string }
  | { section: 'preparation'; action: 'story-entities'; kind: import('@ai-novel/shared-types').StoryEntityKind; quickEntry?: boolean }
  | { section: 'preparation'; action: 'story-draft'; draftId: string }
  | { section: 'planning'; action: 'planning-ai'; mode: 'volumes' | 'chapter_plans' | 'chapter_plan'; volumeId?: string; planId?: string }
  | {
      section: 'chapters';
      action: 'chapter-ai';
      mode: 'chapter_scenes' | 'scene_plan' | 'scene_version' | 'scene_recap' | 'chapter_version' | 'chapter_summary';
      recapScope?: 'both' | 'summary' | 'handoff';
      chapterId?: string;
      sceneId?: string;
    } & BookSpiritWritingInput
  | { section: 'characters' | 'locations'; action: 'entity-complete'; targetId?: string };

export type BookSpiritContextSnapshot = {
  section: WorkspaceSection;
  volumeId?: string;
  volumeTitle?: string;
  planId?: string;
  planTitle?: string;
  planArchived?: boolean;
  chapterId?: string;
  chapterTitle?: string;
  chapterOrderIndex?: number;
  hasChapterBody?: boolean;
  sceneCount?: number;
  sceneId?: string;
  sceneTitle?: string;
  sceneOrderIndex?: number;
  hasScenePlan?: boolean;
  hasSceneBody?: boolean;
  hasSceneSummary?: boolean;
  hasSceneHandoff?: boolean;
  entityId?: string;
  entityName?: string;
  canAiComplete?: boolean;
};

export type BookSpiritActivityEvent =
  | { type: 'streams-changed'; activeCount: number }
  | { type: 'drafts-changed'; projectId: string }
  | { type: 'happy'; projectId: string };

export type BookSpiritSheetRect = { left: number; top: number; width: number; height: number };
export type BookSpiritCoWritingState =
  | { open: true; sheetId: string; projectId: string; sheetRect: BookSpiritSheetRect; streaming: boolean; label: string }
  | { open: false; sheetId: string; projectId: string };
type OpenCoWritingState = Extract<BookSpiritCoWritingState, { open: true }>;
const coWritingSheets = new Map<string, OpenCoWritingState>();
const coWritingListeners = new Set<() => void>();

export function publishBookSpiritCoWritingState(state: BookSpiritCoWritingState) {
  const key = `${state.projectId}:${state.sheetId}`;
  if (state.open) coWritingSheets.set(key, state);
  else coWritingSheets.delete(key);
  for (const listener of [...coWritingListeners]) listener();
}

export function getBookSpiritCoWritingState(projectId: string): OpenCoWritingState | undefined {
  return [...coWritingSheets.values()].filter((sheet) => sheet.projectId === projectId).at(-1);
}

export function subscribeBookSpiritCoWritingState(listener: () => void): () => void {
  coWritingListeners.add(listener);
  return () => { coWritingListeners.delete(listener); };
}

/** Viewport rect of the desk companion, so surfaces sharing the viewport can keep clear of it without importing the feature. */
export type BookSpiritDockRect = { left: number; top: number; width: number; height: number };
let dockRect: BookSpiritDockRect | undefined;
const dockRectListeners = new Set<(rect: BookSpiritDockRect | undefined) => void>();

export function publishBookSpiritDockRect(rect: BookSpiritDockRect | undefined) {
  dockRect = rect;
  for (const listener of [...dockRectListeners]) listener(rect);
}

export function subscribeBookSpiritDockRect(listener: (rect: BookSpiritDockRect | undefined) => void): () => void {
  dockRectListeners.add(listener);
  listener(dockRect);
  return () => { dockRectListeners.delete(listener); };
}

type CommandListener = (command: BookSpiritCommand) => void;
type ContextListener = (snapshot: BookSpiritContextSnapshot | undefined) => void;
type ActivityListener = (event: BookSpiritActivityEvent) => void;

type QueuedCommand = {
  projectId: string;
  command: BookSpiritCommand;
  expiresAt: number;
};

const COMMAND_TTL_MS = 10_000;

const commandListeners = new Map<string, Set<CommandListener>>();
const contextByProject = new Map<string, BookSpiritContextSnapshot>();
const contextListeners = new Map<string, Set<ContextListener>>();
const activeStreams = new Set<string>();
const activityListeners = new Set<ActivityListener>();
let queuedCommand: QueuedCommand | undefined;

function commandKey(projectId: string, section: WorkspaceSection) {
  return `${projectId}:${section}`;
}

function emitActivity(event: BookSpiritActivityEvent) {
  for (const listener of [...activityListeners]) {
    listener(event);
  }
}

export function dispatchBookSpiritCommand(projectId: string, command: BookSpiritCommand): boolean {
  const key = commandKey(projectId, command.section);
  const listeners = commandListeners.get(key);
  if (listeners && listeners.size > 0) {
    queuedCommand = undefined;
    for (const listener of [...listeners]) {
      listener(command);
    }
    return true;
  }
  queuedCommand = {
    projectId,
    command,
    expiresAt: Date.now() + COMMAND_TTL_MS,
  };
  return false;
}

export function subscribeBookSpiritCommand(
  projectId: string,
  section: WorkspaceSection,
  listener: CommandListener,
): () => void {
  const key = commandKey(projectId, section);
  let set = commandListeners.get(key);
  if (!set) {
    set = new Set();
    commandListeners.set(key, set);
  }
  set.add(listener);

  if (
    queuedCommand &&
    queuedCommand.projectId === projectId &&
    queuedCommand.command.section === section
  ) {
    const pending = queuedCommand;
    queuedCommand = undefined;
    if (pending.expiresAt >= Date.now()) {
      queueMicrotask(() => {
        if (commandListeners.get(key)?.has(listener)) {
          listener(pending.command);
        }
      });
    }
  }

  return () => {
    const current = commandListeners.get(key);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) commandListeners.delete(key);
  };
}

export function publishBookSpiritContext(projectId: string, snapshot: BookSpiritContextSnapshot) {
  contextByProject.set(projectId, snapshot);
  const listeners = contextListeners.get(projectId);
  if (!listeners) return;
  for (const listener of [...listeners]) {
    listener(snapshot);
  }
}

export function getBookSpiritContext(projectId: string): BookSpiritContextSnapshot | undefined {
  return contextByProject.get(projectId);
}

export function subscribeBookSpiritContext(projectId: string, listener: ContextListener): () => void {
  let set = contextListeners.get(projectId);
  if (!set) {
    set = new Set();
    contextListeners.set(projectId, set);
  }
  set.add(listener);
  return () => {
    const current = contextListeners.get(projectId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) contextListeners.delete(projectId);
  };
}

export function notifyBookSpiritStreamState(streamId: string, active: boolean) {
  const had = activeStreams.has(streamId);
  if (active && !had) {
    activeStreams.add(streamId);
    emitActivity({ type: 'streams-changed', activeCount: activeStreams.size });
  } else if (!active && had) {
    activeStreams.delete(streamId);
    emitActivity({ type: 'streams-changed', activeCount: activeStreams.size });
  }
}

export function getActiveBookSpiritStreamCount(): number {
  return activeStreams.size;
}

export function notifyBookSpiritDraftsChanged(projectId: string) {
  emitActivity({ type: 'drafts-changed', projectId });
}

export function notifyBookSpiritHappy(projectId: string) {
  emitActivity({ type: 'happy', projectId });
  emitActivity({ type: 'drafts-changed', projectId });
}

export function subscribeBookSpiritActivity(listener: ActivityListener): () => void {
  activityListeners.add(listener);
  return () => {
    activityListeners.delete(listener);
  };
}

export function resetBookSpiritBusForTests() {
  coWritingSheets.clear();
  coWritingListeners.clear();
  commandListeners.clear();
  contextByProject.clear();
  contextListeners.clear();
  activeStreams.clear();
  activityListeners.clear();
  queuedCommand = undefined;
  dockRect = undefined;
  dockRectListeners.clear();
}
