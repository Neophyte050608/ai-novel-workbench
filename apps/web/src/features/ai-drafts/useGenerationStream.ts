import { useCallback, useEffect, useRef, useState } from 'react';
import { notifyBookSpiritStreamState } from '../../shared/book-spirit/bookSpiritBus';
import { cancelGeneration, subscribeGeneration, type GenerationProgress } from './streaming';

export function useGenerationStream({ storageKey, projectId, onComplete, onProgress }: {
  storageKey: string; projectId?: string; onComplete: (progress: GenerationProgress) => void | Promise<void>;
  onProgress?: (progress: GenerationProgress) => void;
}) {
  const [taskId, setTaskId] = useState<string | undefined>(() => readTask(storageKey));
  const [progress, setProgress] = useState<GenerationProgress>();
  const [connecting, setConnecting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);
  const lifetime = useRef<object>();
  const complete = useRef(onComplete);
  complete.current = onComplete;
  const update = useRef(onProgress);
  update.current = onProgress;
  const completedTask = useRef<string>();
  const [settling, setSettling] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stoppingTask = useRef<string>();

  const completeProgress = useCallback(async (next: GenerationProgress) => {
    if (next.status !== 'succeeded' || completedTask.current === next.taskId) return;
    completedTask.current = next.taskId;
    const owner = lifetime.current;
    setSettling(true);
    try { await complete.current(next); }
    catch (failure) {
      if (lifetime.current === owner) setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (lifetime.current === owner) setSettling(false);
    }
  }, []);

  useEffect(() => {
    const owner = {};
    lifetime.current = owner;
    return () => { lifetime.current = undefined; };
  }, []);

  useEffect(() => {
    if (!taskId) return;
    setConnecting(true);
    const unsubscribe = subscribeGeneration(taskId, {
      projectId,
      onReconnect: () => setConnecting(true),
      onProgress: (next) => {
        setConnecting(false);
        setProgress(next);
        update.current?.(next);
        if (next.status === 'failed') setError(next.error || '生成失败，可以重新生成。');
        void completeProgress(next);
      },
      onError: (failure) => { setError(failure.message); setConnecting(false); setProgress(undefined); setTaskId(undefined); storeTask(storageKey, undefined); },
    });
    return unsubscribe;
  }, [completeProgress, projectId, storageKey, taskId]);

  async function start(create: (requestKey: string) => Promise<{ taskId: string }>) {
    if (running.current || stoppingTask.current) return;
    running.current = true;
    const owner = lifetime.current;
    const previousProgress = progress;
    setSettling(false);
    setStarting(true);
    setError('');
    setProgress(undefined);
    const requestKey = crypto.randomUUID();
    try {
      const result = await create(requestKey);
      storeTask(storageKey, result.taskId);
      if (lifetime.current === owner) {
        completedTask.current = undefined;
        setTaskId(result.taskId);
      }
    } catch (failure) {
      if (lifetime.current === owner) {
        setProgress(previousProgress);
        setError(failure instanceof Error ? failure.message : String(failure));
      }
    } finally {
      running.current = false;
      if (lifetime.current === owner) setStarting(false);
    }
  }

  async function stop() {
    if (!taskId || stoppingTask.current === taskId) return;
    const owner = lifetime.current;
    stoppingTask.current = taskId;
    setStopping(true);
    try {
      const next = await cancelGeneration(taskId, projectId);
      if (lifetime.current === owner) {
        setProgress(next); setConnecting(false); setError('');
        update.current?.(next);
        await completeProgress(next);
      }
    } catch (failure) {
      if (lifetime.current === owner) setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (stoppingTask.current === taskId) stoppingTask.current = undefined;
      if (lifetime.current === owner) setStopping(false);
    }
  }

  const active = starting || settling || Boolean(taskId && (!progress || ['pending', 'running', 'saving'].includes(progress.status)));

  useEffect(() => {
    notifyBookSpiritStreamState(storageKey, active);
    return () => {
      notifyBookSpiritStreamState(storageKey, false);
    };
  }, [active, storageKey]);

  function dismiss() {
    if (active) return;
    setTaskId(undefined);
    setProgress(undefined);
    setError('');
    storeTask(storageKey, undefined);
  }
  return { progress, connecting, active, starting, stopping, error, start, stop, dismiss };
}

function readTask(storageKey: string) {
  try { return localStorage.getItem(storageKey) || undefined; }
  catch { return undefined; }
}

function storeTask(storageKey: string, taskId: string | undefined) {
  try {
    if (taskId) localStorage.setItem(storageKey, taskId);
    else localStorage.removeItem(storageKey);
  } catch { /* Task remains recoverable from the service if browser storage is unavailable. */ }
}
