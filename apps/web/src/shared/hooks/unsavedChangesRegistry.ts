type EditorSession = { isDirty: () => boolean; discard: () => void; message: string };
const sessions = new Map<symbol, EditorSession>();

/** Each mounted editor owns its registration; shared knows nothing about features. */
export function registerUnsavedSession(session: EditorSession) {
  const key = Symbol('editor-session');
  sessions.set(key, session);
  return () => { sessions.delete(key); };
}

export function hasUnsavedChanges() {
  return [...sessions.values()].some((session) => session.isDirty());
}

export function confirmUnsavedNavigation(discard = true) {
  const dirty = [...sessions.values()].filter((session) => session.isDirty());
  if (!dirty.length) return true;
  if (typeof window !== 'undefined' && !window.confirm(dirty[0].message)) return false;
  // Clear only after acceptance, never while checking other sessions.
  if (discard) dirty.forEach((session) => session.discard());
  return true;
}
