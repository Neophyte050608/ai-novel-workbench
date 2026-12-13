import { useEffect, useRef, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { PreparationDraftCard } from './PreparationDraftCard';
import { asRecord, draftName, kindLabels } from './storyPreparationModel';
import type { PreparationState } from './PreparationSandtable';

export function PreparationUnfold({ id, state, onChange }: {
  id: string; state: PreparationState; onChange: (id?: string) => void;
}) {
  const host = useRef<HTMLElement>(null);
  const [requested, setRequested] = useState<{ id?: string }>();
  const drafts = state.activeRound?.drafts ?? [];
  const index = drafts.findIndex((draft) => draft.id === id);
  const draft = drafts[index];
  const disabled = Boolean(state.busy);
  const dirty = state.isDraftDirty(id);
  const closeRef = useRef<() => void>(() => undefined);
  function request(next?: string) {
    if (disabled) return;
    if (dirty) setRequested({ id: next });
    else onChange(next);
  }
  closeRef.current = () => request();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    host.current?.focus({ preventScroll: true });
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); closeRef.current(); }
    };
    document.addEventListener('keydown', close, true);
    return () => { document.removeEventListener('keydown', close, true); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  if (!draft) return null;
  return <div className="preparation-unfold-mask" onMouseDown={(event) => { if (event.target === event.currentTarget) request(); }}>
    <section ref={host} className="preparation-unfold" tabIndex={-1} role="dialog" aria-modal="false" aria-label="宣纸长卷细审">
      <header className="preparation-unfold-head">
        <div><small>灵稿细审 · {index + 1} / {drafts.length}</small><h2>{draftName(draft, state.reviews[id]?.payload ?? asRecord(draft.payload))}</h2></div>
        <Button size="small" disabled={disabled || index <= 0} onClick={() => request(drafts[index - 1]?.id)}>上一张</Button>
        <Button size="small" disabled={disabled || index === drafts.length - 1} onClick={() => request(drafts[index + 1]?.id)}>下一张</Button>
        <Button size="small" theme="borderless" disabled={disabled} onClick={() => request()}>收卷</Button>
      </header>
      {requested ? <div className="preparation-unfold-guard" role="alert">
        <span>这张灵稿有未保存修改。</span>
        <Button size="small" onClick={() => setRequested(undefined)}>继续执笔</Button>
        <Button size="small" disabled={disabled} onClick={async () => {
          if (await state.saveDraft(id)) { onChange(requested.id); setRequested(undefined); }
        }}>保存并翻卷</Button>
        <Button size="small" type="danger" disabled={disabled} onClick={() => {
          state.resetDraft(id); onChange(requested.id); setRequested(undefined);
        }}>放弃修改</Button>
      </div> : null}
      {state.error ? <div className="preparation-desk-error" role="alert">{state.error}</div> : null}
      {state.notice ? <p className="preparation-unfold-notice" role="status">{state.notice}</p> : null}
      <div className="preparation-unfold-body">
        <PreparationDraftCard key={id} draft={draft} state={state}
          confirmedCharacters={state.characters.filter((item) => item.canonStatus === 'confirmed')}
          confirmedLocations={state.locations.filter((item) => item.canonStatus === 'confirmed')}
          label={kindLabels[state.kind]} disabled={disabled} />
      </div>
      <footer className="preparation-unfold-foot">{state.kind === 'characters' ? '采用前保留灵稿 · 人物先落墨，关系按依赖采用' : `采用前保留${kindLabels[state.kind]}灵稿 · 审阅后再落墨`}</footer>
    </section>
  </div>;
}
