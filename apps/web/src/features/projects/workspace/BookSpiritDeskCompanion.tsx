import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { Button, Input } from '@douyinfe/semi-ui';
import {
  dispatchBookSpiritCommand,
  getActiveBookSpiritStreamCount,
  getBookSpiritContext,
  getBookSpiritCoWritingState,
  publishBookSpiritDockRect,
  subscribeBookSpiritCoWritingState,
  subscribeBookSpiritActivity,
  subscribeBookSpiritContext,
  type BookSpiritCommand,
  type BookSpiritContextSnapshot,
} from '../../../shared/book-spirit/bookSpiritBus';
import { spiritDropTargetAtPoint, type SpiritDropTarget } from '../../../shared/book-spirit/bookSpiritDrop';
import '../../../shared/ui/book-spirit/spiritDrop.css';
import type { WorkspaceSection } from '../../../shared/navigation/workspaceLocation';
import { BookSpiritLive2DStage, type BookSpiritLive2DMood } from '../../../shared/ui/book-spirit/BookSpiritLive2DStage';
import { listAiDrafts } from '../../ai-drafts/api';
import type { GeneratedDraft } from '../../ai-drafts/types';
import {
  buildOrbitSlips,
  bookSpiritDockSize,
  buildFullAiCatalog,
  clampBookSpiritPosition,
  describePendingDraft,
  readBookSpiritPrefs,
  resolveBookSpiritOrbitPlacement,
  resolveBookSpiritPrompt,
  sectionDisplayLabel,
  writeBookSpiritPrefs,
  type BookSpiritAction,
  type BookSpiritDockPosition,
  type BookSpiritDockPrefs,
  type BookSpiritJumpPatch,
  type PendingDraftSummary,
} from './bookSpiritCompanionModel';
import './bookSpiritCompanion.css';
import { resolveBookSpiritCoWritingPosition } from '../../../shared/book-spirit/bookSpiritCoWritingModel';

export interface BookSpiritDeskCompanionProps {
  projectId: string;
  activeSection: WorkspaceSection;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigateAndDispatch: (
    section: WorkspaceSection,
    command: BookSpiritCommand,
    jumpPatch?: BookSpiritJumpPatch,
  ) => void;
  onPendingCountChange?: (count: number) => void;
  onMoodChange?: (mood: BookSpiritLive2DMood) => void;
  homeToken?: number;
  onDockPrefsChange?: (prefs: BookSpiritDockPrefs) => void;
}

export function BookSpiritDeskCompanion({
  projectId,
  activeSection,
  open,
  onOpenChange,
  onNavigateAndDispatch,
  onPendingCountChange,
  onMoodChange,
  homeToken = 0,
  onDockPrefsChange,
}: BookSpiritDeskCompanionProps) {
  const dockRef = useRef<HTMLDivElement>(null);
  const orbitRef = useRef<HTMLElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const requestRef = useRef({ sequence: 0 });
  const pendingRef = useRef<GeneratedDraft[]>([]);
  const pendingCountCallback = useRef(onPendingCountChange);
  pendingCountCallback.current = onPendingCountChange;
  const suppressClickRef = useRef(false);
  const [prefs, setPrefs] = useState<BookSpiritDockPrefs>(() => readBookSpiritPrefs());
  const [dragPosition, setDragPosition] = useState<BookSpiritDockPosition | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dropSense, setDropSense] = useState<{ label: string; x: number; y: number }>();
  const [dropReturnPosition, setDropReturnPosition] = useState<BookSpiritDockPosition>();
  const [viewportSize, setViewportSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [routeHint, setRouteHint] = useState('');
  const [orbitSize, setOrbitSize] = useState({ width: 316, height: 280 });
  const [whisper, setWhisper] = useState<{ text: string; draft?: PendingDraftSummary } | null>(null);
  const [context, setContext] = useState<BookSpiritContextSnapshot | undefined>(() => getBookSpiritContext(projectId));
  const [pendingDrafts, setPendingDrafts] = useState<GeneratedDraft[]>([]);
  const [activeStreams, setActiveStreams] = useState<number>(() => getActiveBookSpiritStreamCount());
  const [happyToken, setHappyToken] = useState(0);
  const [happyActive, setHappyActive] = useState(false);
  const prevStreamsRef = useRef(activeStreams);
  const [coWriting, setCoWriting] = useState(() => getBookSpiritCoWritingState(projectId));
  useEffect(() => {
    const sync = () => setCoWriting(getBookSpiritCoWritingState(projectId));
    sync();
    return subscribeBookSpiritCoWritingState(sync);
  }, [projectId]);

  const loadPendingDrafts = useCallback(async (announce = false) => {
    const request = ++requestRef.current.sequence;
    try {
      const response = await listAiDrafts(projectId, { status: 'pending' });
      if (request !== requestRef.current.sequence) return;
      const items = response.filter((draft) => draft.status === 'pending' && draft.projectId === projectId);
      const newDraft = items.find((draft) => !pendingRef.current.some((previous) => previous.id === draft.id));
      pendingRef.current = items;
      setPendingDrafts(items);
      setWhisper((current) => current?.draft && !items.some((draft) => draft.id === current.draft?.draft.id) ? null : current);
      pendingCountCallback.current?.(items.length);
      if (announce && newDraft) {
        const summary = describePendingDraft(newDraft, projectId);
        setWhisper({ text: `新灵稿待审 · ${summary.title}`, draft: summary });
      }
    } catch {
      // Retain this project's last server snapshot; never fabricate a successful read.
    }
  }, [projectId]);

  useEffect(() => {
    const lifecycle = requestRef.current;
    pendingRef.current = [];
    setPendingDrafts([]);
    setWhisper(null);
    setHappyActive(false);
    setInstruction('');
    setRouteHint('');
    pendingCountCallback.current?.(0);
    return () => { lifecycle.sequence++; };
  }, [projectId]);

  useEffect(() => {
    if (!whisper) return;
    const timer = window.setTimeout(() => setWhisper(null), 6200);
    return () => window.clearTimeout(timer);
  }, [whisper]);

  useEffect(() => {
    setContext(getBookSpiritContext(projectId));
    return subscribeBookSpiritContext(projectId, setContext);
  }, [projectId]);

  useEffect(() => {
    void loadPendingDrafts();
  }, [activeSection, loadPendingDrafts]);

  useEffect(() => {
    if (open) void loadPendingDrafts();
  }, [open, loadPendingDrafts]);

  useEffect(() => {
    let happyTimer: number | undefined;
    const unsubscribe = subscribeBookSpiritActivity((event) => {
      if (event.type === 'streams-changed') {
        setActiveStreams(event.activeCount);
        if (prevStreamsRef.current > 0 && event.activeCount === 0) {
          void loadPendingDrafts(true);
        }
        prevStreamsRef.current = event.activeCount;
        return;
      }
      if (event.projectId !== projectId) return;
      if (event.type === 'drafts-changed') {
        void loadPendingDrafts(true);
        return;
      }
      if (event.type === 'happy') {
        setHappyToken((token) => token + 1);
        setHappyActive(true);
        setWhisper({ text: '已采纳 · 书灵继续候笔' });
        if (happyTimer) window.clearTimeout(happyTimer);
        happyTimer = window.setTimeout(() => setHappyActive(false), 2400);
      }
    });
    return () => {
      unsubscribe();
      if (happyTimer) window.clearTimeout(happyTimer);
    };
  }, [loadPendingDrafts, projectId]);

  const mood: BookSpiritLive2DMood = activeStreams > 0 || coWriting?.streaming
    ? 'writing'
    : happyActive
      ? 'happy'
      : pendingDrafts.length > 0
        ? 'draft'
        : 'idle';

  useEffect(() => {
    onMoodChange?.(mood);
  }, [mood, onMoodChange]);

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
    setPrefs((current) => {
      const next: BookSpiritDockPrefs = {
        minimized: patch.minimized ?? current.minimized,
        side: patch.side ?? current.side,
      };
      const nextPos = 'position' in patch ? patch.position : current.position;
      if (nextPos) next.position = nextPos;
      writeBookSpiritPrefs(next);
      return next;
    });
  }, []);

  useEffect(() => { onDockPrefsChange?.(prefs); }, [onDockPrefsChange, prefs]);

  const previousHomeToken = useRef(homeToken);
  useEffect(() => {
    if (previousHomeToken.current === homeToken) return;
    previousHomeToken.current = homeToken;
    setDropReturnPosition(undefined);
    updatePrefs({ side: 'right', position: undefined, minimized: false });
  }, [homeToken, updatePrefs]);

  useEffect(() => () => {
    dragCleanupRef.current?.();
    dragCleanupRef.current = null;
  }, []);

  const hasCustomPosition = Boolean(prefs.position);
  const effectiveMinimized = prefs.minimized && !coWriting;
  const dockSize = coWriting && viewportSize.width < 600
    ? { width: 84, height: 104, scale: 84 / 184 }
    : bookSpiritDockSize(viewportSize, effectiveMinimized);

  useEffect(() => {
    const syncWithinViewport = () => {
      const nextViewport = { width: window.innerWidth, height: window.innerHeight };
      setViewportSize((prev) => (
        prev.width === nextViewport.width && prev.height === nextViewport.height ? prev : nextViewport
      ));
      setPrefs((current) => {
        if (coWriting) return current;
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
  }, [coWriting, hasCustomPosition, prefs.minimized]);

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
    const currentPos = dragPosition ?? prefs.position;
    const originX = rect.width > 0 ? rect.left : (currentPos?.x ?? (prefs.side === 'left' ? 22 : Math.max(12, window.innerWidth - boxW - 22)));
    const originY = rect.height > 0 ? rect.top : (currentPos?.y ?? Math.max(12, window.innerHeight - boxH - 18));
    const startX = event.clientX;
    const startY = event.clientY;
    let moved = false;
    let latestPos: BookSpiritDockPosition | null = null;
    let activeHit: SpiritDropTarget | undefined;
    const clearHit = () => {
      activeHit?.element.classList.remove('is-spirit-drop-active');
      activeHit = undefined;
      setDropSense(undefined);
    };

    const handleMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (moveEvent.pointerId !== event.pointerId) return;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) {
        moved = true;
        suppressClickRef.current = true;
        setIsDragging(true);
        onOpenChange(false);
      }
      const nextPos = clampBookSpiritPosition(
        { x: originX + dx, y: originY + dy },
        { width: boxW, height: boxH },
        { width: window.innerWidth, height: window.innerHeight },
      );
      latestPos = nextPos;
      setDragPosition(nextPos);
      const hit = spiritDropTargetAtPoint(moveEvent.clientX, moveEvent.clientY, projectId, dockEl);
      if (hit?.element !== activeHit?.element) {
        activeHit?.element.classList.remove('is-spirit-drop-active');
        hit?.element.classList.add('is-spirit-drop-active');
      }
      activeHit = hit;
      setDropSense(hit ? {
        label: hit.label, x: Math.max(100, Math.min(window.innerWidth - 100, moveEvent.clientX)),
        y: Math.max(48, moveEvent.clientY - 26),
      } : undefined);
    };

    const finishDrag = (endEvent: PointerEvent) => {
      if (endEvent.pointerId !== event.pointerId) return;
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      dragCleanupRef.current = null;
      if (moved && latestPos) {
        const hit = endEvent.type === 'pointercancel' ? undefined
          : spiritDropTargetAtPoint(endEvent.clientX, endEvent.clientY, projectId, dockEl);
        if (hit) {
          const left = latestPos.x + boxW / 2 < window.innerWidth / 2;
          setDropReturnPosition(clampBookSpiritPosition({
            x: left ? 22 : window.innerWidth - boxW - 22,
            y: window.innerHeight - boxH - 18,
          }, { width: boxW, height: boxH }, { width: window.innerWidth, height: window.innerHeight }));
          dispatchBookSpiritCommand(projectId, hit.command);
        } else if (endEvent.type !== 'pointercancel') {
          setDropReturnPosition(undefined);
          const nextSide = latestPos.x + boxW / 2 < window.innerWidth / 2 ? 'left' : 'right';
          updatePrefs({ position: latestPos, side: nextSide });
        }
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
      clearHit();
      setDragPosition(null);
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
    };
  }, [coWriting, dragPosition, onOpenChange, prefs.minimized, prefs.position, prefs.side, projectId, updatePrefs, viewportSize]);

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

  const activePosition = dragPosition ?? dropReturnPosition ?? prefs.position ?? null;

  const homePosition = clampBookSpiritPosition(activePosition ?? {
    x: prefs.side === 'left' ? 22 : viewportSize.width - dockSize.width - 22,
    y: viewportSize.height - dockSize.height - 18,
  }, dockSize, viewportSize);
  const anchorPosition = coWriting
    ? resolveBookSpiritCoWritingPosition(coWriting.sheetRect, dockSize, viewportSize)
    : homePosition;
  const dockStyle: CSSProperties = {
    left: anchorPosition.x, top: anchorPosition.y, width: dockSize.width, height: dockSize.height,
    right: 'auto', bottom: 'auto',
  };
  useLayoutEffect(() => {
    publishBookSpiritDockRect({ left: anchorPosition.x, top: anchorPosition.y, width: dockSize.width, height: dockSize.height });
  }, [anchorPosition.x, anchorPosition.y, dockSize.width, dockSize.height]);
  useEffect(() => () => publishBookSpiritDockRect(undefined), []);

  const orbitPlacement = resolveBookSpiritOrbitPlacement(
    { left: anchorPosition.x, top: anchorPosition.y, width: dockSize.width, height: dockSize.height },
    viewportSize, orbitSize,
  );

  useLayoutEffect(() => {
    if (!open || !orbitRef.current) return;
    const element = orbitRef.current;
    const measure = () => {
      const height = element.scrollHeight;
      if (!height) return;
      setOrbitSize((current) => current.height === height ? current : { ...current, height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, catalogOpen, pendingOpen, pendingDrafts, context, activeSection, viewportSize, routeHint]);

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
    <div
      ref={dockRef}
      className={[
        'spirit-desk-dock',
        prefs.side === 'left' ? 'is-left' : 'is-right',
        activePosition ? 'is-free' : '',
        isDragging ? 'is-dragging' : '',
        coWriting ? 'is-cowriting' : '',
      ].filter(Boolean).join(' ')}
      style={dockStyle}
      data-book-spirit-mood={mood}
      data-book-spirit-positioned={activePosition ? 'custom' : 'docked'}
      data-book-spirit-cowriting={Boolean(coWriting)}
    >
      {dropSense ? <span role="status" className="spirit-drop-sense" style={{ left: dropSense.x, top: dropSense.y }}>松手 · {dropSense.label}</span> : null}
      {open && !coWriting ? (
        <section
          ref={orbitRef}
          className={`spirit-desk-orbit is-v-${orbitPlacement.vertical} is-h-${orbitPlacement.horizontal}`}
          style={{
            left: orbitPlacement.left, top: orbitPlacement.top,
            width: orbitPlacement.width, maxHeight: orbitPlacement.maxHeight,
          }}
          role="dialog"
          aria-modal="false"
          aria-label="书灵环身灵签"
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
                onClick={() => setPendingOpen((value) => !value)}>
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
              onClick={() => setCatalogOpen((value) => !value)}>全部能力 {catalogOpen ? '▴' : '▾'}</Button>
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

      {!open && !coWriting && whisper ? (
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
        >
          灵
          {pendingDrafts.length > 0 ? (
            <span className="spirit-desk-seal-btn__badge" aria-label={`${pendingDrafts.length} 份待审灵稿`}>
              {pendingDrafts.length}
            </span>
          ) : null}
        </button>
      ) : (
        <div className="spirit-desk-avatar-wrap" style={{ width: dockSize.width, height: dockSize.height }}>
          <div className="spirit-desk-avatar-controls" hidden={Boolean(coWriting)}>
            <button
              type="button"
              className="spirit-desk-micro-btn"
              title={prefs.side === 'right' ? '移到左下角' : '移到右下角'}
              aria-label={prefs.side === 'right' ? '移到左下角' : '移到右下角'}
              onClick={() => updatePrefs({ side: prefs.side === 'right' ? 'left' : 'right', position: undefined })}
            >
              ⇄
            </button>
            <button
              type="button"
              className="spirit-desk-micro-btn"
              title="收起为灵印"
              aria-label="收起为灵印"
              onClick={() => {
                onOpenChange(false);
                updatePrefs({ minimized: true });
              }}
            >
              —
            </button>
          </div>
          <button
            type="button"
            className="spirit-desk-stage-btn"
            style={{ transform: `scale(${dockSize.scale})` }}
            aria-label="唤醒书灵灵签"
            aria-expanded={open}
            title="轻点展开环身灵签 (Ctrl+K)，按住拖动可自由摆放"
            onPointerDown={handleDragPointerDown}
            onClick={handleToggleOpen}
          >
            <BookSpiritLive2DStage mood={mood} happyToken={happyToken} />
            <span className={`spirit-desk-pill ${mood === 'writing' ? 'is-writing' : ''}`}>
              <span className="spirit-desk-pill__dot" aria-hidden="true" />
              <span>{pillText}</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
