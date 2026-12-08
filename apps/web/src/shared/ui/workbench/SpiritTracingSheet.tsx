import { cloneElement, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Modal } from '@douyinfe/semi-ui';
import { publishBookSpiritCoWritingState } from '../../book-spirit/bookSpiritBus';
import './spiritTracingSheet.css';

export type SpiritTracingSheetProps = {
  visible: boolean;
  title: ReactNode;
  projectId: string;
  contextLabel?: string;
  streaming?: boolean;
  closeDisabled?: boolean;
  dirty?: boolean;
  onCancel: () => void;
  ribbonSlot?: ReactNode;
  compareSlot?: ReactNode;
  comparing?: boolean;
  onCompareChange?: (comparing: boolean) => void;
  footer?: ReactNode | ((requestClose: () => void) => ReactNode);
  children: ReactNode;
};

/** Presentation and geometry only; requests and canon decisions remain in the caller. */
export function SpiritTracingSheet({
  visible, title, projectId, contextLabel = '灵光待审', streaming = false,
  closeDisabled = false, dirty = false, onCancel, ribbonSlot, compareSlot,
  comparing, onCompareChange, footer, children,
}: SpiritTracingSheetProps) {
  const sheetId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const [localCompare, setLocalCompare] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const showCompare = comparing ?? localCompare;
  const busy = streaming || closeDisabled;
  const latest = useRef({ streaming, contextLabel, title });
  latest.current = { streaming, contextLabel, title };

  const measure = useCallback(() => {
    const element = sheetRef.current;
    if (!element || !visible) return;
    const rect = element.getBoundingClientRect();
    publishBookSpiritCoWritingState({
      open: true, sheetId, projectId, streaming: latest.current.streaming,
      label: typeof latest.current.title === 'string' ? latest.current.title : latest.current.contextLabel,
      sheetRect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    });
  }, [projectId, sheetId, visible]);

  useLayoutEffect(() => {
    if (!visible) return;
    measure();
    const frame = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame(measure) : undefined;
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    if (sheetRef.current) observer?.observe(sheetRef.current);
    return () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      publishBookSpiritCoWritingState({ open: false, sheetId, projectId });
    };
  }, [measure, projectId, sheetId, visible]);
  useEffect(() => { measure(); }, [measure, streaming, contextLabel, title]);
  useEffect(() => {
    if (!visible) { setConfirmClose(false); setLocalCompare(false); }
  }, [visible]);

  const requestClose = () => {
    if (busy) return;
    if (dirty) setConfirmClose(true);
    else onCancel();
  };
  return <Modal visible={visible} title={null} footer={null} closable={false}
    onCancel={requestClose} maskClosable={!busy} closeOnEsc motion={false} keepDOM={false}
    zIndex={130} width="min(980px, 86vw)" className="spirit-tracing-sheet"
    modalRender={(node) => isValidElement(node) ? cloneElement(node, { 'aria-labelledby': `${sheetId}-title` } as Record<string, unknown>) : node}
    style={{ margin: '7vh auto 0', top: 0 }}
    maskStyle={{ background: 'color-mix(in srgb, var(--spirit-canvas) 58%, transparent)', backdropFilter: 'blur(3px)' }}
    bodyStyle={{ padding: 0, minWidth: 0 }}>
    <div ref={sheetRef} className="spirit-tracing-sheet__paper" data-tracing-sheet={sheetId}>
      <header className="spirit-tracing-sheet__head">
        <span className="spirit-tracing-sheet__context">{contextLabel}</span>
        <h2 id={`${sheetId}-title`}>{title}</h2>
        {compareSlot ? <Button size="small" theme="borderless" aria-pressed={showCompare} onClick={() => {
          const next = !showCompare;
          setLocalCompare(next);
          onCompareChange?.(next);
        }}>{showCompare ? '收起对照' : '对照原文'}</Button> : null}
        <Button size="small" theme="borderless" aria-label="收起夹页" disabled={busy} onClick={requestClose}>收起夹页</Button>
      </header>
      {ribbonSlot ? <div className="spirit-tracing-sheet__ribbon">{ribbonSlot}</div> : null}
      {confirmClose ? <div className="spirit-tracing-sheet__guard" role="alert">
        <span>灵稿有未保存修改，离开后这些修改将丢失。</span>
        <Button size="small" onClick={() => setConfirmClose(false)}>继续执笔</Button>
        <Button size="small" type="danger" disabled={busy} onClick={() => { setConfirmClose(false); onCancel(); }}>放弃修改并收起</Button>
      </div> : null}
      <div className={`spirit-tracing-sheet__reading${showCompare && compareSlot ? ' is-comparing' : ''}`}>
        <aside className="spirit-tracing-sheet__original" hidden={!showCompare || !compareSlot} aria-label="原文对照">{showCompare ? compareSlot : null}</aside>
        <div className="spirit-tracing-sheet__draft">{children}</div>
      </div>
      <footer className="spirit-tracing-sheet__foot">{typeof footer === 'function' ? footer(requestClose) : footer ?? <span>灵稿待审 · 审阅采用前保留原稿</span>}</footer>
    </div>
  </Modal>;
}
