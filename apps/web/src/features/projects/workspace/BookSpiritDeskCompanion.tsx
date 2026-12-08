import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import {
  getActiveBookSpiritStreamCount,
  getBookSpiritContext,
  subscribeBookSpiritActivity,
  subscribeBookSpiritContext,
  type BookSpiritCommand,
  type BookSpiritContextSnapshot,
} from '../../../shared/book-spirit/bookSpiritBus';
import type { WorkspaceSection } from '../../../shared/navigation/workspaceLocation';
import { BookSpiritLive2DStage, type BookSpiritLive2DMood } from '../../../shared/ui/book-spirit/BookSpiritLive2DStage';
import { listAiDrafts } from '../../ai-drafts/api';
import type { GeneratedDraft } from '../../ai-drafts/types';
import {
  buildContextualActions,
  buildFullAiCatalog,
  clampBookSpiritPosition,
  describePendingDraft,
  readBookSpiritPrefs,
  resolveBookSpiritPopoverPlacement,
  sectionDisplayLabel,
  writeBookSpiritPrefs,
  type BookSpiritAction,
  type BookSpiritDockPosition,
  type BookSpiritDockPrefs,
  type BookSpiritJumpPatch,
  type BookSpiritPopoverPlacement,
} from './bookSpiritCompanionModel';
import './bookSpiritCompanion.css';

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
}

export function BookSpiritDeskCompanion({
  projectId,
  activeSection,
  open,
  onOpenChange,
  onNavigateAndDispatch,
  onPendingCountChange,
  onMoodChange,
}: BookSpiritDeskCompanionProps) {
  const dockRef = useRef<HTMLDivElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);
  const [prefs, setPrefs] = useState<BookSpiritDockPrefs>(() => readBookSpiritPrefs());
  const [dragPosition, setDragPosition] = useState<BookSpiritDockPosition | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [viewportSize, setViewportSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [context, setContext] = useState<BookSpiritContextSnapshot | undefined>(() => getBookSpiritContext(projectId));
  const [pendingDrafts, setPendingDrafts] = useState<GeneratedDraft[]>([]);
  const [activeStreams, setActiveStreams] = useState<number>(() => getActiveBookSpiritStreamCount());
  const [happyToken, setHappyToken] = useState(0);
  const [happyActive, setHappyActive] = useState(false);
  const prevStreamsRef = useRef(activeStreams);

  const loadPendingDrafts = useCallback(async () => {
    try {
      const items = await listAiDrafts(projectId, { status: 'pending' });
      setPendingDrafts(items);
      onPendingCountChange?.(items.length);
    } catch {
      // Keep previous list quietly when offline or request aborted.
    }
  }, [onPendingCountChange, projectId]);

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
          void loadPendingDrafts();
        }
        prevStreamsRef.current = event.activeCount;
        return;
      }
      if (event.projectId !== projectId) return;
      if (event.type === 'drafts-changed') {
        void loadPendingDrafts();
        return;
      }
      if (event.type === 'happy') {
        setHappyToken((token) => token + 1);
        setHappyActive(true);
        if (happyTimer) window.clearTimeout(happyTimer);
        happyTimer = window.setTimeout(() => setHappyActive(false), 2400);
      }
    });
    return () => {
      unsubscribe();
      if (happyTimer) window.clearTimeout(happyTimer);
    };
  }, [loadPendingDrafts, projectId]);

  const mood: BookSpiritLive2DMood = activeStreams > 0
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
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onOpenChange(!open);
      } else if (event.key === 'Escape' && open) {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onOpenChange, open]);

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

  useEffect(() => () => {
    dragCleanupRef.current?.();
    dragCleanupRef.current = null;
  }, []);

  const hasCustomPosition = Boolean(prefs.position);

  useEffect(() => {
    const syncWithinViewport = () => {
      const nextViewport = { width: window.innerWidth, height: window.innerHeight };
      setViewportSize((prev) => (
        prev.width === nextViewport.width && prev.height === nextViewport.height ? prev : nextViewport
      ));
      setPrefs((current) => {
        if (!current.position) return current;
        const rect = dockRef.current?.getBoundingClientRect();
        const boxSize = {
          width: rect?.width || (current.minimized ? 48 : 184),
          height: rect?.height || (current.minimized ? 48 : 220),
        };
        const clamped = clampBookSpiritPosition(current.position, boxSize, nextViewport);
        if (clamped.x === current.position.x && clamped.y === current.position.y) return current;
        const next: BookSpiritDockPrefs = { ...current, position: clamped };
        writeBookSpiritPrefs(next);
        return next;
      });
    };
    if (hasCustomPosition) syncWithinViewport();
    window.addEventListener('resize', syncWithinViewport);
    return () => window.removeEventListener('resize', syncWithinViewport);
  }, [hasCustomPosition, prefs.minimized]);

  const handleDragPointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const dockEl = dockRef.current;
    if (!dockEl) return;

    dragCleanupRef.current?.();
    const rect = dockEl.getBoundingClientRect();
    const boxW = rect.width || (prefs.minimized ? 48 : 184);
    const boxH = rect.height || (prefs.minimized ? 48 : 220);
    const currentPos = dragPosition ?? prefs.position;
    const originX = rect.width > 0 ? rect.left : (currentPos?.x ?? (prefs.side === 'left' ? 22 : Math.max(12, window.innerWidth - boxW - 22)));
    const originY = rect.height > 0 ? rect.top : (currentPos?.y ?? Math.max(12, window.innerHeight - boxH - 18));
    const startX = event.clientX;
    const startY = event.clientY;
    let moved = false;
    let latestPos: BookSpiritDockPosition | null = null;

    const handleMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved) {
        moved = true;
        suppressClickRef.current = true;
        setIsDragging(true);
      }
      const nextPos = clampBookSpiritPosition(
        { x: originX + dx, y: originY + dy },
        { width: boxW, height: boxH },
        { width: window.innerWidth, height: window.innerHeight },
      );
      latestPos = nextPos;
      setDragPosition(nextPos);
    };

    const finishDrag = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      dragCleanupRef.current = null;
      if (moved && latestPos) {
        const nextSide = latestPos.x + boxW / 2 < window.innerWidth / 2 ? 'left' : 'right';
        updatePrefs({ position: latestPos, side: nextSide });
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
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
    };
  }, [dragPosition, prefs.minimized, prefs.position, prefs.side, updatePrefs]);

  const handleToggleOpen = useCallback(() => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onOpenChange(!open);
  }, [onOpenChange, open]);

  const activePosition = dragPosition ?? prefs.position ?? null;

  const dockStyle = useMemo<CSSProperties | undefined>(() => {
    if (!activePosition) return undefined;
    return {
      left: `${activePosition.x}px`,
      top: `${activePosition.y}px`,
      right: 'auto',
      bottom: 'auto',
    };
  }, [activePosition]);

  const popoverPlacement = useMemo<BookSpiritPopoverPlacement>(() => {
    if (!activePosition) {
      return { vertical: 'above', horizontal: prefs.side };
    }
    const width = prefs.minimized ? 48 : 184;
    const height = prefs.minimized ? 48 : 220;
    return resolveBookSpiritPopoverPlacement(
      { left: activePosition.x, top: activePosition.y, width, height },
      viewportSize,
      prefs.side,
    );
  }, [activePosition, prefs.minimized, prefs.side, viewportSize]);

  const popoverStyle = useMemo<CSSProperties | undefined>(() => {
    if (!activePosition) return undefined;
    return {
      left: popoverPlacement.leftOffset !== undefined ? `${popoverPlacement.leftOffset}px` : undefined,
      right: 'auto',
      maxHeight: popoverPlacement.maxHeight !== undefined ? `${popoverPlacement.maxHeight}px` : undefined,
    };
  }, [activePosition, popoverPlacement.leftOffset, popoverPlacement.maxHeight]);

  const contextualActions = useMemo(
    () => buildContextualActions(activeSection, context, pendingDrafts),
    [activeSection, context, pendingDrafts],
  );
  const fullCatalog = useMemo(() => buildFullAiCatalog(context), [context]);
  const pendingSummaries = useMemo(
    () => pendingDrafts.map((draft) => describePendingDraft(draft, projectId)),
    [pendingDrafts, projectId],
  );

  const handleRunAction = (action: BookSpiritAction) => {
    if (action.disabledReason) return;
    onOpenChange(false);
    onNavigateAndDispatch(action.section, action.command, action.jumpPatch);
  };

  const statusText = activeStreams > 0
    ? '正在执笔推演…'
    : happyActive
      ? '已采纳落印'
      : pendingDrafts.length > 0
        ? `${pendingDrafts.length} 笺待审`
        : `书灵 · ${sectionDisplayLabel(activeSection)}`;

  const pillText = activeStreams > 0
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
      ].filter(Boolean).join(' ')}
      style={dockStyle}
      data-book-spirit-mood={mood}
      data-book-spirit-positioned={activePosition ? 'custom' : 'docked'}
    >
      {open ? (
        <section
          className={`spirit-desk-popover is-v-${popoverPlacement.vertical} is-h-${popoverPlacement.horizontal}`}
          style={popoverStyle}
          role="dialog"
          aria-modal="false"
          aria-label="书灵指令台"
        >
          <header className="spirit-desk-popover__head">
            <div className="spirit-desk-popover__identity">
              <span className="spirit-desk-popover__seal" aria-hidden="true">灵</span>
              <div className="spirit-desk-popover__title">
                <strong>书灵指令台</strong>
                <span>{statusText}</span>
              </div>
            </div>
            <div className="spirit-desk-popover__tools">
              <button
                type="button"
                className="spirit-desk-icon-btn"
                title={prefs.side === 'right' ? '移到左下角' : '移到右下角'}
                onClick={() => updatePrefs({ side: prefs.side === 'right' ? 'left' : 'right', position: undefined })}
              >
                {prefs.side === 'right' ? '移左' : '移右'}
              </button>
              <button
                type="button"
                className="spirit-desk-icon-btn"
                title={prefs.minimized ? '展开书灵立绘' : '收起为角落灵印'}
                onClick={() => updatePrefs({ minimized: !prefs.minimized })}
              >
                {prefs.minimized ? '展开立绘' : '收起'}
              </button>
              <button
                type="button"
                className="spirit-desk-icon-btn"
                aria-label="关闭书灵指令台"
                onClick={() => onOpenChange(false)}
              >
                ✕
              </button>
            </div>
          </header>

          <div className="spirit-desk-popover__body">
            <section className="spirit-desk-section" aria-label="此刻可用">
              <div className="spirit-desk-section__head">
                <span className="spirit-desk-section__label">此刻可用</span>
                <span className="spirit-desk-section__meta">当前：{sectionDisplayLabel(activeSection)}</span>
              </div>
              <div className="spirit-desk-action-list">
                {contextualActions.map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    className={`spirit-desk-action ${action.recommended ? 'is-recommended' : ''}`}
                    disabled={Boolean(action.disabledReason)}
                    onClick={() => handleRunAction(action)}
                  >
                    <span className="spirit-desk-action__row">
                      <span className="spirit-desk-action__title">{action.title}</span>
                      {action.badge ? <span className="spirit-desk-action__badge">{action.badge}</span> : null}
                    </span>
                    <span className="spirit-desk-action__hint">
                      {action.disabledReason || action.hint}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className="spirit-desk-section" aria-label="待审灵笺">
              <div className="spirit-desk-section__head">
                <span className="spirit-desk-section__label">待审灵笺</span>
                <span className="spirit-desk-section__meta">
                  {pendingSummaries.length > 0 ? `共 ${pendingSummaries.length} 份待审` : '全部已处理'}
                </span>
              </div>
              {pendingSummaries.length > 0 ? (
                <div className="spirit-desk-action-list">
                  {pendingSummaries.slice(0, 8).map((item) => (
                    <button
                      key={item.draft.id}
                      type="button"
                      className="spirit-desk-draft-card"
                      onClick={() => {
                        onOpenChange(false);
                        onNavigateAndDispatch(item.section, item.command, item.jumpPatch);
                      }}
                    >
                      <span className="spirit-desk-draft-card__top">
                        <span className="spirit-desk-draft-card__title">{item.title}</span>
                        <span className="spirit-desk-draft-card__cat">{item.category}</span>
                      </span>
                      <span className="spirit-desk-draft-card__preview">{item.preview}</span>
                    </button>
                  ))}
                  {pendingSummaries.length > 8 ? (
                    <div className="spirit-desk-section__meta">
                      另有 {pendingSummaries.length - 8} 份待审灵稿，可前往对应页面逐条审阅。
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="spirit-desk-empty">暂无待审灵稿，可随时从上方发起书灵起草或推演。</div>
              )}
            </section>

            <section className="spirit-desk-section" aria-label="全书 AI 地图">
              <button
                type="button"
                className="spirit-desk-catalog-toggle"
                aria-expanded={catalogOpen}
                onClick={() => setCatalogOpen((prev) => !prev)}
              >
                <span>全书 AI 地图（卷宗 → 建档 → 规划 → 执笔）</span>
                <span>{catalogOpen ? '收起 ▴' : '展开 ▾'}</span>
              </button>
              {catalogOpen ? (
                <div className="spirit-desk-catalog">
                  {fullCatalog.map((group) => (
                    <div key={group.id} className="spirit-desk-catalog-group">
                      <div className="spirit-desk-catalog-group__title">{group.title}</div>
                      <div className="spirit-desk-catalog-grid">
                        {group.actions.map((action) => (
                          <button
                            key={action.id}
                            type="button"
                            className="spirit-desk-catalog-item"
                            onClick={() => handleRunAction(action)}
                          >
                            <strong>{action.title}</strong>
                            <small>{action.hint}</small>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          </div>

          <footer className="spirit-desk-popover__foot">
            <span>Ctrl+K 随时唤出</span>
            <span>按住书灵可自由拖动摆放</span>
          </footer>
        </section>
      ) : null}

      {prefs.minimized ? (
        <button
          type="button"
          className={`spirit-desk-seal-btn ${mood === 'writing' ? 'is-writing' : ''}`}
          aria-label="展开书灵指令台"
          aria-expanded={open}
          title="书灵指令台 (Ctrl+K)，按住拖动可自由摆放"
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
        <div className="spirit-desk-avatar-wrap">
          <div className="spirit-desk-avatar-controls">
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
            aria-label="唤醒书灵指令台"
            aria-expanded={open}
            title="点击书灵唤出 AI 指令台 (Ctrl+K)，按住拖动可自由摆放"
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
