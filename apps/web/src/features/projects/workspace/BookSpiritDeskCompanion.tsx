import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject, type PointerEvent as ReactPointerEvent } from 'react';
import { Button, Input } from '@douyinfe/semi-ui';
import { dispatchBookSpiritCommand, getBookSpiritCoWritingState, subscribeBookSpiritCoWritingState, type BookSpiritCommand } from '../../../shared/book-spirit/bookSpiritBus';
import { spiritDropTargetAtPoint, type SpiritDropTarget } from '../../../shared/book-spirit/bookSpiritDrop';
import '../../../shared/ui/book-spirit/spiritDrop.css';
import type { WorkspaceSection } from '../../../shared/navigation/workspaceLocation';
import { BookSpiritLive2DStage, type BookSpiritLive2DMood } from '../../../shared/ui/book-spirit/BookSpiritLive2DStage';
import {
  buildOrbitSlips, useBookSpiritActivity, useBookSpiritOrbitSize, bookSpiritDockSize, buildFullAiCatalog,
  clampBookSpiritPosition, describePendingDraft, readBookSpiritPrefs, resolveBookSpiritOrbitPlacement,
  resolveBookSpiritPrompt, resolveDockedBookSpiritPosition, sectionDisplayLabel, writeBookSpiritPrefs,
  resolveWorkspaceCompanionSize, resolveWorkspaceCompanionPosition, useBookSpiritDockMeasurement, useWorkspaceCompanionBounds,
  type BookSpiritAction, type BookSpiritDockPosition, type BookSpiritDockPrefs, type BookSpiritJumpPatch, type PendingDraftSummary,
} from './bookSpiritCompanionModel';
import './bookSpiritCompanion.css';
import { resolveBookSpiritCoWritingPosition, resolveBookSpiritCoWritingSize } from '../../../shared/book-spirit/bookSpiritCoWritingModel';

export interface BookSpiritDeskCompanionProps {
  projectId: string; activeSection: WorkspaceSection; open: boolean; onOpenChange: (open: boolean) => void;
  onNavigateAndDispatch: (section: WorkspaceSection, command: BookSpiritCommand, jumpPatch?: BookSpiritJumpPatch) => void;
  onPendingCountChange?: (count: number) => void; onMoodChange?: (mood: BookSpiritLive2DMood) => void;
  homeToken?: number; onDockPrefsChange?: (prefs: BookSpiritDockPrefs) => void;
  clearanceHost?: RefObject<HTMLDivElement>;
}

export function BookSpiritDeskCompanion({
  projectId, activeSection, open, onOpenChange, onNavigateAndDispatch, onPendingCountChange, onMoodChange, homeToken = 0, onDockPrefsChange, clearanceHost,
}: BookSpiritDeskCompanionProps) {
  const dockRef = useRef<HTMLDivElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);
  const [prefs, setPrefs] = useState<BookSpiritDockPrefs>(() => readBookSpiritPrefs());
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const dragOriginRef = useRef<BookSpiritDockPosition>();
  const draggingRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const [gliding, setGliding] = useState(false);
  const [dropSense, setDropSense] = useState<{ label: string; x: number; y: number }>();
  const [dropReturnPosition, setDropReturnPosition] = useState<BookSpiritDockPosition>();
  const [viewportSize, setViewportSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [expandedPanel, setExpandedPanel] = useState<'pending' | 'catalog' | null>(null);
  const catalogOpen = open && expandedPanel === 'catalog';
  const pendingOpen = open && expandedPanel === 'pending';
  const [instruction, setInstruction] = useState('');
  const [routeHint, setRouteHint] = useState('');
  const [coWriting, setCoWriting] = useState(() => getBookSpiritCoWritingState(projectId));
  useEffect(() => { if (!open) setExpandedPanel(null); }, [open]);
  useEffect(() => {
    const sync = () => setCoWriting(getBookSpiritCoWritingState(projectId));
    sync();
    return subscribeBookSpiritCoWritingState(sync);
  }, [projectId]);

  const { context, activeStreams, pendingDrafts, whisper, setWhisper, happyToken, mood } = useBookSpiritActivity({
    projectId, activeSection, open, streaming: coWriting?.streaming, onPendingCountChange, onMoodChange,
  });
  const orbitContent = useMemo(() => ({ catalogOpen, pendingOpen, pendingDrafts, context, activeSection, viewportSize, routeHint }),
    [catalogOpen, pendingOpen, pendingDrafts, context, activeSection, viewportSize, routeHint]);
  const { ref: orbitRef, size: orbitSize } = useBookSpiritOrbitSize(open, orbitContent);
  useEffect(() => { setInstruction(''); setRouteHint(''); }, [projectId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (coWriting) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onOpenChange(!open);
      } else if (event.key === 'Escape' && open) {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [coWriting, onOpenChange, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (dockRef.current?.contains(target)) return;
      if (target.closest('[data-book-spirit-trigger="true"]')) return;
      onOpenChange(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [onOpenChange, open]);

  const updatePrefs = useCallback((patch: Partial<BookSpiritDockPrefs>) => {
    const current = prefsRef.current;
    const next: BookSpiritDockPrefs = { minimized: patch.minimized ?? current.minimized, side: patch.side ?? current.side };
    const nextPos = 'position' in patch ? patch.position : current.position;
    if (nextPos) next.position = nextPos;
    writeBookSpiritPrefs(next);
    prefsRef.current = next;
    setPrefs(next);
  }, []);

  useEffect(() => { onDockPrefsChange?.(prefs); }, [onDockPrefsChange, prefs]);

  const previousHomeToken = useRef(homeToken);
  useEffect(() => {
    if (previousHomeToken.current === homeToken) return;
    previousHomeToken.current = homeToken;
    setGliding(true);
    setDropReturnPosition(undefined);
    updatePrefs({ side: 'right', position: undefined, minimized: false });
  }, [homeToken, updatePrefs]);
  useEffect(() => {
    if (!gliding) return;
    const timer = window.setTimeout(() => setGliding(false), 400);
    return () => window.clearTimeout(timer);
  }, [gliding]);

  useEffect(() => () => {
    dragCleanupRef.current?.();
    dragCleanupRef.current = null;
  }, []);

  const hasCustomPosition = Boolean(prefs.position);
  const effectiveMinimized = prefs.minimized && !coWriting;
  const baseDockSize = bookSpiritDockSize(viewportSize, effectiveMinimized);
  const workspaceSize = resolveWorkspaceCompanionSize(viewportSize, prefs.minimized);
  const slot = Boolean(clearanceHost && !coWriting && workspaceSize.mode === 'slot');
  const dockSize = coWriting
    ? resolveBookSpiritCoWritingSize(coWriting.sheetRect, baseDockSize, viewportSize)
    : clearanceHost ? workspaceSize : baseDockSize;

  const hostBounds = useWorkspaceCompanionBounds(clearanceHost, workspaceSize.reserve, prefs.side, viewportSize.width);

  useEffect(() => {
    const syncWithinViewport = () => {
      const nextViewport = { width: window.innerWidth, height: window.innerHeight };
      setViewportSize(prev => prev.width === nextViewport.width && prev.height === nextViewport.height ? prev : nextViewport);
      setPrefs((current) => {
        if (coWriting || clearanceHost) return current;
        if (!current.position) return current;
        const rect = dockRef.current?.getBoundingClientRect();
        const boxSize = {
          width: rect?.width || bookSpiritDockSize(nextViewport, current.minimized).width,
          height: rect?.height || bookSpiritDockSize(nextViewport, current.minimized).height,
        };
        const clamped = clampBookSpiritPosition(current.position, boxSize, nextViewport);
        if (clamped.x === current.position.x && clamped.y === current.position.y) return current;
        const next: BookSpiritDockPrefs = { ...current, position: clamped };
        writeBookSpiritPrefs(next);
        return next;
      });
    };
    syncWithinViewport();
    window.addEventListener('resize', syncWithinViewport);
    return () => window.removeEventListener('resize', syncWithinViewport);
  }, [clearanceHost, coWriting, hasCustomPosition, prefs.minimized]);

  const handleDragPointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (coWriting) return;
    if (event.button !== 0) return;
    const dockEl = dockRef.current;
    if (!dockEl) return;

    dragCleanupRef.current?.();
    const rect = dockEl.getBoundingClientRect();
    const fallbackSize = bookSpiritDockSize(viewportSize, prefs.minimized);
    const boxW = rect.width || fallbackSize.width;
    const boxH = rect.height || fallbackSize.height;
    const currentPos = prefs.position;
    const originX = rect.width > 0 ? rect.left : (currentPos?.x ?? (prefs.side === 'left' ? 22 : Math.max(12, window.innerWidth - boxW - 22)));
    const originY = rect.height > 0 ? rect.top : (currentPos?.y ?? Math.max(12, window.innerHeight - boxH - 18));
    const startX = event.clientX;
    const startY = event.clientY;
    let moved = false;
    let latestPos: BookSpiritDockPosition | null = null;
    let activeHit: SpiritDropTarget | undefined;
    let frame = 0;
    let latestEvent: PointerEvent | undefined;
    const clearHit = () => {
      activeHit?.element.classList.remove('is-spirit-drop-active');
      activeHit = undefined;
      setDropSense(undefined);
    };

    const flushMove = () => {
      frame = 0;
      const moveEvent = latestEvent;
      if (!moveEvent) return;
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (moveEvent.pointerId !== event.pointerId) return;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) {
        moved = true;
        draggingRef.current = true;
        dragOriginRef.current = { x: originX, y: originY };
        if (slot) {
          dockEl.style.position = 'fixed';
          dockEl.style.left = `${originX}px`;
          dockEl.style.top = `${originY}px`;
        }
        suppressClickRef.current = true;
        setIsDragging(true);
        onOpenChange(false);
      }
      const hit = spiritDropTargetAtPoint(moveEvent.clientX, moveEvent.clientY, projectId, dockEl);
      const nextPos = clampBookSpiritPosition(
        { x: originX + dx, y: originY + dy },
        { width: boxW, height: boxH },
        { width: window.innerWidth, height: window.innerHeight },
      );
      latestPos = nextPos;
      dockEl.style.transform = `translate(${nextPos.x - originX}px, ${nextPos.y - originY}px)`;
      if (hit?.element !== activeHit?.element) {
        activeHit?.element.classList.remove('is-spirit-drop-active');
        hit?.element.classList.add('is-spirit-drop-active');
        setDropSense(hit ? {
          label: hit.label, x: Math.max(100, Math.min(window.innerWidth - 100, moveEvent.clientX)),
          y: Math.max(48, moveEvent.clientY - 26),
        } : undefined);
      }
      activeHit = hit;
    };
    const handleMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== event.pointerId) return;
      latestEvent = moveEvent;
      if (!frame) frame = window.requestAnimationFrame(flushMove);
    };

    const finishDrag = (endEvent: PointerEvent) => {
      if (endEvent.pointerId !== event.pointerId) return;
      if (frame) window.cancelAnimationFrame(frame);
      if (latestEvent) flushMove();
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      dragCleanupRef.current = null;
      if (moved && latestPos) {
        const hit = endEvent.type === 'pointercancel' ? undefined
          : spiritDropTargetAtPoint(endEvent.clientX, endEvent.clientY, projectId, dockEl);
        if (hit) {
          const left = latestPos.x + boxW / 2 < window.innerWidth / 2;
          const desktopRailRight = window.innerWidth > 1080
            ? document.querySelector<HTMLElement>('.spirit-workbench-rail')?.getBoundingClientRect().right
            : undefined;
          dockEl.style.left = `${latestPos.x}px`;
          dockEl.style.top = `${latestPos.y}px`;
          dockEl.style.transform = '';
          setDropReturnPosition(resolveDockedBookSpiritPosition(
            left ? 'left' : 'right', { width: boxW, height: boxH }, { width: window.innerWidth, height: window.innerHeight }, desktopRailRight,
          ));
          dispatchBookSpiritCommand(projectId, hit.command);
        } else if (endEvent.type !== 'pointercancel') {
          dockEl.style.left = `${latestPos.x}px`;
          dockEl.style.top = `${latestPos.y}px`;
          dockEl.style.transform = '';
          setDropReturnPosition(undefined);
          const nextSide = latestPos.x + boxW / 2 < window.innerWidth / 2 ? 'left' : 'right';
          updatePrefs({ position: latestPos, side: nextSide });
        } else {
          dockEl.style.transform = '';
        }
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      } else {
        dockEl.style.transform = '';
      }
      clearHit();
      draggingRef.current = false;
      setIsDragging(false);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    dragCleanupRef.current = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      activeHit?.element.classList.remove('is-spirit-drop-active');
      if (frame) window.cancelAnimationFrame(frame);
      draggingRef.current = false;
      dockEl.style.transform = '';
    };
  }, [coWriting, onOpenChange, prefs.minimized, prefs.position, prefs.side, projectId, slot, updatePrefs, viewportSize]);

  useEffect(() => {
    if (!dropReturnPosition || coWriting) return;
    const timer = window.setTimeout(() => setDropReturnPosition(undefined), 2600);
    return () => window.clearTimeout(timer);
  }, [coWriting, dropReturnPosition]);

  const handleToggleOpen = useCallback(() => {
    if (coWriting) return;
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onOpenChange(!open);
  }, [coWriting, onOpenChange, open]);

  const activePosition = dropReturnPosition ?? prefs.position ?? null;
  const railRight = !clearanceHost && typeof document !== 'undefined' && viewportSize.width > 1080
    ? document.querySelector<HTMLElement>('.spirit-workbench-rail')?.getBoundingClientRect().right
    : undefined;

  const homePosition = activePosition
    ? clampBookSpiritPosition(activePosition, dockSize, viewportSize)
    : resolveDockedBookSpiritPosition(prefs.side, dockSize, viewportSize, railRight);
  const anchorPosition = coWriting
    ? resolveBookSpiritCoWritingPosition(coWriting.sheetRect, dockSize, viewportSize)
    : clearanceHost && hostBounds && workspaceSize.mode === 'gutter'
      ? resolveWorkspaceCompanionPosition(homePosition, dockSize, viewportSize, prefs.side === 'left'
        ? { left: hostBounds.left, right: hostBounds.left + workspaceSize.width }
        : { left: hostBounds.right - workspaceSize.width, right: hostBounds.right })
      : homePosition;
  const dockStyle: CSSProperties = slot && !isDragging ? {
    position: 'relative', width: dockSize.width, height: dockSize.height,
  } : {
    position: 'fixed',
    left: anchorPosition.x, top: anchorPosition.y, width: dockSize.width, height: dockSize.height,
    right: 'auto', bottom: 'auto',
    ...(slot && isDragging ? { left: dragOriginRef.current?.x, top: dragOriginRef.current?.y } : {}),
  };
  useLayoutEffect(() => {
    const dock = dockRef.current;
    if (!clearanceHost || isDragging || !dock) return;
    // Drag writes DOM styles directly; restore the safe presentation even when React's style values stayed equal.
    dock.style.transform = '';
    dock.style.left = slot ? '' : `${anchorPosition.x}px`;
    dock.style.top = slot ? '' : `${anchorPosition.y}px`;
    dock.style.right = slot ? '' : 'auto';
    dock.style.bottom = slot ? '' : 'auto';
  }, [anchorPosition.x, anchorPosition.y, clearanceHost, isDragging, slot]);
  useBookSpiritDockMeasurement(dockRef, draggingRef, anchorPosition.x, anchorPosition.y, dockSize.width, dockSize.height, isDragging, slot);

  const orbitPlacement = resolveBookSpiritOrbitPlacement(
    { left: anchorPosition.x, top: anchorPosition.y, width: dockSize.width, height: dockSize.height },
    viewportSize, orbitSize,
  );

  const contextualActions = useMemo(
    () => buildOrbitSlips(activeSection, context, pendingDrafts),
    [activeSection, context, pendingDrafts],
  );
  const fullCatalog = useMemo(() => buildFullAiCatalog(context?.section === activeSection ? context : undefined), [activeSection, context]);
  const pendingSummaries = useMemo(
    () => pendingDrafts.map((draft) => describePendingDraft(draft, projectId)),
    [pendingDrafts, projectId],
  );

  const handleRunAction = (action: BookSpiritAction) => {
    if (action.disabledReason) return;
    onOpenChange(false);
    onNavigateAndDispatch(action.section, action.command, action.jumpPatch);
  };

  const handleOpenDraft = (item: PendingDraftSummary) => {
    onOpenChange(false);
    setWhisper(null);
    onNavigateAndDispatch(item.section, item.command, item.jumpPatch);
  };

  const pillText = coWriting ? '夹页伴写中' : activeStreams > 0
    ? '执笔推演中…'
    : pendingDrafts.length > 0
      ? `${pendingDrafts.length} 笺待审`
      : '唤出书灵';

  return (
    <>
    {dropSense ? <span role="status" className="spirit-drop-sense" style={{ left: dropSense.x, top: dropSense.y }}>松手 · {dropSense.label}</span> : null}
    <div
      ref={dockRef}
      className={[
        'spirit-desk-dock',
        prefs.side === 'left' ? 'is-left' : 'is-right',
        activePosition ? 'is-free' : '',
        isDragging ? 'is-dragging' : '',
        slot && !isDragging ? 'is-workspace-slot' : '',
        !isDragging && !slot && (gliding || coWriting || dropReturnPosition) ? 'is-gliding' : '',
        coWriting ? 'is-cowriting' : '',
      ].filter(Boolean).join(' ')}
      style={dockStyle}
      data-book-spirit-mood={mood}
      data-book-spirit-positioned={activePosition ? 'custom' : 'docked'}
      data-book-spirit-cowriting={Boolean(coWriting)}
    >
      {open && !coWriting ? (
        <section
          ref={orbitRef}
          className={`spirit-desk-orbit is-v-${orbitPlacement.vertical} is-h-${orbitPlacement.horizontal}`}
          style={{
            left: orbitPlacement.left, top: orbitPlacement.top,
            width: orbitPlacement.width, maxHeight: orbitPlacement.maxHeight,
          }}
          role="dialog"
          aria-modal="false" aria-label="书灵环身灵签"
        >
          {contextualActions.map((action, index) => (
            <button
              key={action.id}
              type="button"
              data-book-spirit-slip={action.id}
              className={`spirit-desk-slip ${action.recommended ? 'is-recommended' : ''}`}
              style={{ '--slip-stagger': index === 1 ? '10px' : '0px', '--slip-delay': `${index * 40}ms` } as CSSProperties}
              disabled={Boolean(action.disabledReason)}
              title={action.disabledReason || action.hint}
              onClick={() => handleRunAction(action)}
            >
              <span className="spirit-desk-slip__copy">
                <strong>{action.title}</strong>
                <small>{action.disabledReason || action.hint}</small>
              </span>
              {action.badge ? <span className="spirit-desk-slip__badge">{action.badge}</span> : null}
            </button>
          ))}

          {pendingSummaries.length > 0 ? (
            <section className="spirit-desk-pending" aria-label="待审灵签">
              <button type="button" className="spirit-desk-pending__toggle" aria-expanded={pendingOpen}
                onClick={() => setExpandedPanel((value) => (value === 'pending' ? null : 'pending'))}>
                <span>✦ 全书待审灵签 · {pendingSummaries.length} 份</span>
                <span>{pendingOpen ? '收起 ▴' : '展开 ▾'}</span>
              </button>
              {pendingOpen ? (
                <div className="spirit-desk-pending__list">
                  {pendingSummaries.map((item) => (
                    <button
                      key={item.draft.id} type="button" className="spirit-desk-pending__item"
                      title={item.preview} onClick={() => handleOpenDraft(item)}
                    >
                      <small>{item.category}</small>
                      <strong>{item.title}</strong>
                      <span aria-hidden="true">→</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          <form className="spirit-desk-voice" aria-label="书灵交代条" onSubmit={(event) => {
            event.preventDefault();
            if (!instruction.trim()) return;
            const action = resolveBookSpiritPrompt(instruction, activeSection, context, pendingDrafts);
            if (action) {
              setInstruction('');
              setRouteHint('');
              handleRunAction(action);
            } else {
              setRouteHint('请从灵签或「全部能力」选择可用能力；处理当前内容需先选中档案、章节或场景。');
            }
          }}>
            <Input value={instruction} onChange={setInstruction} aria-label="交代书灵一句"
              placeholder="交代一句，回车直达…" autoComplete="off" />
            <Button htmlType="submit" theme="borderless" size="small" aria-label="递笺直达">↵</Button>
          </form>
          {routeHint ? <span className="spirit-desk-route-hint" role="status">{routeHint}</span> : null}

          <footer className="spirit-desk-orbit-meta">
            <span>{sectionDisplayLabel(activeSection)} · 直达后填写要求</span>
            <Button theme="borderless" size="small" aria-expanded={catalogOpen}
              onClick={() => setExpandedPanel((value) => (value === 'catalog' ? null : 'catalog'))}>全部能力 {catalogOpen ? '▴' : '▾'}</Button>
            <Button theme="borderless" size="small" aria-label="关闭书灵灵签" onClick={() => onOpenChange(false)}>×</Button>
          </footer>
          {catalogOpen ? (
            <div className="spirit-desk-catalog" aria-label="全部书灵能力">
              {fullCatalog.map((group) => (
                <section key={group.id}>
                  <strong className="spirit-desk-catalog__title">{group.title}</strong>
                  {group.actions.map((action) => (
                    <button key={action.id} type="button" className="spirit-desk-catalog-item"
                      onClick={() => handleRunAction(action)} title={action.hint}>{action.title}</button>
                  ))}
                </section>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {!clearanceHost && !open && !coWriting && !isDragging && whisper ? (
        <div className="spirit-desk-whisper" style={{
          left: orbitPlacement.left,
          top: Math.max(12, Math.min(viewportSize.height - 52, anchorPosition.y + dockSize.height * .38)),
          width: orbitPlacement.width,
        }}>
          <button type="button" className="spirit-desk-whisper__message" onClick={() => {
            if (whisper.draft) handleOpenDraft(whisper.draft);
            else { setWhisper(null); onOpenChange(true); }
          }}>
            <span className="spirit-desk-whisper__tag">灵</span>
            <span>{whisper.text}</span>
          </button>
          <button type="button" aria-label="收起轻语" onClick={() => setWhisper(null)}>×</button>
        </div>
      ) : null}

      {effectiveMinimized ? (
        <button
          type="button"
          className={`spirit-desk-seal-btn ${mood === 'writing' ? 'is-writing' : ''}`}
          aria-label="展开书灵灵签"
          aria-expanded={open}
          title="书灵灵签 (Ctrl+K)，按住拖动可自由摆放"
          onPointerDown={handleDragPointerDown}
          onClick={handleToggleOpen}
        >灵
          {pendingDrafts.length > 0 ? (
            <span className="spirit-desk-seal-btn__badge" aria-label={`${pendingDrafts.length} 份待审灵稿`}>
              {pendingDrafts.length}
            </span>
          ) : null}
        </button>
      ) : (
        <div className="spirit-desk-avatar-wrap" style={{ width: dockSize.width, height: dockSize.height }}>
          <div className="spirit-desk-avatar-controls" hidden={Boolean(coWriting)}>
            <button type="button" className="spirit-desk-micro-btn"
              title={prefs.side === 'right' ? '移到左下角' : '移到右下角'}
              aria-label={prefs.side === 'right' ? '移到左下角' : '移到右下角'}
              onClick={() => { setGliding(true); updatePrefs({ side: prefs.side === 'right' ? 'left' : 'right', position: undefined }); }}>⇄</button>
            <button type="button" className="spirit-desk-micro-btn" title="收起为灵印" aria-label="收起为灵印"
              onClick={() => { onOpenChange(false); updatePrefs({ minimized: true }); }}>—</button>
          </div>
          <button
            type="button"
            className="spirit-desk-stage-btn"
            style={dockSize.scale === 1 ? undefined : { transform: `scale(${dockSize.scale})` }}
            aria-label="唤醒书灵灵签"
            aria-expanded={open}
            title="轻点展开环身灵签 (Ctrl+K)，按住拖动可自由摆放"
            onPointerDown={handleDragPointerDown}
            onClick={handleToggleOpen}
          >
            <BookSpiritLive2DStage mood={mood} happyToken={happyToken} height={200} />
            <span className={`spirit-desk-pill ${mood === 'writing' ? 'is-writing' : ''}`}>
              <span className="spirit-desk-pill__dot" aria-hidden="true" />
              <span>{pillText}</span>
            </span>
          </button>
        </div>
      )}
    </div></>
  );
}
