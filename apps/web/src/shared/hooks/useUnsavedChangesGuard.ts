import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { registerUnsavedSession } from './unsavedChangesRegistry';

const defaultMessage = '当前表单有未保存的修改，确定要放弃这些修改吗？';

export function useUnsavedChangesGuard(message = defaultMessage) {
  const [dirtyKeys, setDirtyKeys] = useState<Record<string, boolean>>({});
  const dirty = useRef<Record<string, boolean>>({});
  const currentMessage = useRef(message);
  currentMessage.current = message;
  const replaceDirty = useCallback((next: Record<string, boolean>) => {
    dirty.current = next;
    setDirtyKeys(next);
  }, []);

  useLayoutEffect(() => registerUnsavedSession({
    isDirty: () => Object.values(dirty.current).some(Boolean),
    discard: () => replaceDirty({}),
    get message() { return currentMessage.current; },
  }), [replaceDirty]);

  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      if (!Object.values(dirty.current).some(Boolean)) return;
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, []);

  const markDirty = useCallback((key = 'default') => {
    if (!dirty.current[key]) replaceDirty({ ...dirty.current, [key]: true });
  }, [replaceDirty]);
  const resetDirty = useCallback((key = 'default') => {
    if (!dirty.current[key]) return;
    const next = { ...dirty.current };
    delete next[key];
    replaceDirty(next);
  }, [replaceDirty]);
  const isDirty = useCallback((key = 'default') => Boolean(dirty.current[key]), [dirtyKeys]);
  const confirmDiscard = useCallback((key = 'default') => {
    return !dirty.current[key] || typeof window === 'undefined' || window.confirm(currentMessage.current);
  }, []);
  const confirmAllDiscard = useCallback(() => {
    return !Object.values(dirty.current).some(Boolean) || typeof window === 'undefined' || window.confirm(currentMessage.current);
  }, []);
  const guard = useCallback((key: string, action: () => void) => {
    if (!confirmDiscard(key)) return false;
    resetDirty(key);
    action();
    return true;
  }, [confirmDiscard, resetDirty]);

  return { markDirty, resetDirty, isDirty, confirmDiscard, confirmAllDiscard, guard };
}
