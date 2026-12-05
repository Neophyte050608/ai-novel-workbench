import { useEffect, useRef, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { BookSpiritAvatar } from '../book-spirit/BookSpiritPrimitives';
import { elapsedGenerationSeconds, formatGenerationElapsed, generationDisplay } from './generationDisplay';
import './streamingPreview.css';

const phases = [
  { key: 'preparing', label: '准备资料' },
  { key: 'writing', label: '构思落笔' },
  { key: 'saving', label: '校验保存' },
  { key: 'review', label: '审阅建议' },
] as const;

export type GenerationStatusProps = {
  title: string;
  status: string;
  hasText: boolean;
  taskId?: string;
  startedAt?: string;
  connecting?: boolean;
  error?: string;
  onStop?: () => void | Promise<void>;
  stopping?: boolean;
  onReturn?: () => void;
  returnLabel?: string;
};

export function GenerationStatus({
  title, status, hasText, taskId, startedAt, connecting, error, onStop, stopping, onReturn,
  returnLabel = '返回待审建议',
}: GenerationStatusProps) {
  const state = generationDisplay(status, hasText, connecting);
  const identity = taskId ?? startedAt ?? title;
  const [clock, setClock] = useState(() => ({ identity, now: Date.now() }));
  const [visible, setVisible] = useState(true);
  const host = useRef<HTMLDivElement>(null);
  const liveTask = useRef<string>();
  const finished = useRef<{ identity: string; now: number }>();
  // No end timestamp is exposed. A task restored already finished has no reliable
  // duration; only freeze elapsed time for a task observed while it was active.
  if (!state.terminal) { liveTask.current = identity; finished.current = undefined; }
  else if (liveTask.current === identity && finished.current?.identity !== identity) {
    finished.current = { identity, now: Date.now() };
  }
  const now = state.terminal ? finished.current?.identity === identity ? finished.current.now : undefined
    : clock.identity === identity ? clock.now : Date.now();
  const elapsed = now === undefined ? undefined : elapsedGenerationSeconds(startedAt, now);
  const hasStartTime = elapsed !== undefined;

  useEffect(() => {
    const sync = () => setClock({ identity, now: Date.now() });
    sync();
    if (state.terminal || !hasStartTime) return;
    const timer = window.setInterval(sync, 1000);
    return () => window.clearInterval(timer);
  }, [identity, state.terminal, hasStartTime]);

  useEffect(() => {
    const element = host.current;
    let inView = true;
    const sync = () => setVisible(inView && document.visibilityState !== 'hidden');
    const observer = typeof IntersectionObserver === 'undefined' ? undefined : new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    if (element) observer?.observe(element);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => { observer?.disconnect(); document.removeEventListener('visibilitychange', sync); };
  }, []);

  return <div ref={host} className="generation-status" data-state={status} data-motion={status === 'running' && !connecting && visible ? 'running' : 'still'}>
    <div className="generation-status-head">
      <BookSpiritAvatar size="md" mood={state.failed ? 'alert' : 'idle'} className="generation-status-avatar" />
      <div className="generation-status-copy">
        <span className="generation-status-kicker">书灵 · {title}</span>
        <div className="generation-status-line">
          <strong role="status" aria-live="polite" aria-atomic="true">{state.label}</strong>
          {elapsed !== undefined && <span className="generation-status-elapsed">
            已耗时 {formatGenerationElapsed(elapsed)}
          </span>}
        </div>
      </div>
      <div className="generation-status-actions">
        {state.active && onStop && <Button size="small" theme="outline" loading={stopping} disabled={stopping}
          onClick={() => { void onStop(); }}>停止生成</Button>}
        {state.terminal && onReturn && <Button size="small" theme="light" onClick={onReturn}>{returnLabel}</Button>}
      </div>
    </div>
    <p className="generation-status-description">{state.description}</p>
    <ol className="generation-status-phases" aria-label="生成流程">
      {phases.map((phase) => <li key={phase.key} aria-current={!state.failed && status !== 'canceled' && state.phase === phase.key ? 'step' : undefined}
        data-current={!state.failed && status !== 'canceled' && state.phase === phase.key}>
        <i aria-hidden="true" />{phase.label}
      </li>)}
    </ol>
    {error && <p className="generation-status-error" role="alert">{error}</p>}
  </div>;
}
