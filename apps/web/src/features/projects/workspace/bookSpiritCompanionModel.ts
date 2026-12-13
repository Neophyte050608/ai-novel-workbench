import type { BookSpiritCommand, BookSpiritContextSnapshot } from '../../../shared/book-spirit/bookSpiritBus';
import type { WorkspaceSection } from '../../../shared/navigation/workspaceLocation';
import type { GeneratedDraft } from '../../ai-drafts/types';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../../shared/query/keys';
import { listAiDrafts } from '../../ai-drafts/api';
import { getActiveBookSpiritStreamCount, getBookSpiritContext, publishBookSpiritDockRect, subscribeBookSpiritActivity, subscribeBookSpiritContext } from '../../../shared/book-spirit/bookSpiritBus';
import type { BookSpiritLive2DMood } from '../../../shared/ui/book-spirit/BookSpiritLive2DStage';

export function isReviewablePendingDraft(draft: GeneratedDraft): boolean {
  return draft.status === 'pending' && draft.targetType !== 'story_cast';
}

export function useBookSpiritActivity({ projectId, activeSection, open, streaming, onPendingCountChange, onMoodChange }: {
  projectId: string; activeSection: WorkspaceSection; open: boolean; streaming?: boolean;
  onPendingCountChange?: (count: number) => void; onMoodChange?: (mood: BookSpiritLive2DMood) => void;
}) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: queryKeys.aiDrafts(projectId), queryFn: () => listAiDrafts(projectId, { status: 'pending' }) });
  const pendingDrafts = useMemo(() => (query.data ?? []).filter(isReviewablePendingDraft), [query.data]);
  const [whisper, setWhisper] = useState<{ text: string; draft?: PendingDraftSummary } | null>(null);
  const [context, setContext] = useState<BookSpiritContextSnapshot | undefined>(() => getBookSpiritContext(projectId));
  const [activeStreams, setActiveStreams] = useState(() => getActiveBookSpiritStreamCount());
  const [happyToken, setHappyToken] = useState(0);
  const [happyActive, setHappyActive] = useState(false);
  const previous = useRef<GeneratedDraft[]>([]);
  const announce = useRef(false);
  const prevStreams = useRef(activeStreams);
  const refresh = useCallback(async () => {
    announce.current = true;
    await client.invalidateQueries({ queryKey: queryKeys.aiDrafts(projectId), exact: true });
  }, [client, projectId]);
  useEffect(() => {
    const items = query.data?.filter((draft) => draft.projectId === projectId && isReviewablePendingDraft(draft)) ?? [];
    const added = items.find(draft => !previous.current.some(item => item.id === draft.id));
    previous.current = items;
    onPendingCountChange?.(items.length);
    setWhisper(current => current?.draft && !items.some(draft => draft.id === current.draft?.draft.id) ? null : current);
    if (announce.current && added) {
      const draft = describePendingDraft(added, projectId);
      setWhisper({ text: `新灵稿待审 · ${draft.title}`, draft });
    }
    announce.current = false;
  }, [onPendingCountChange, projectId, query.data]);
  useEffect(() => {
    previous.current = []; setWhisper(null); setHappyActive(false);
    setContext(getBookSpiritContext(projectId));
    return subscribeBookSpiritContext(projectId, setContext);
  }, [projectId]);
  useEffect(() => {
    if (!whisper) return;
    const timer = window.setTimeout(() => setWhisper(null), 6200);
    return () => window.clearTimeout(timer);
  }, [whisper]);
  useEffect(() => {
    // A healthy cached snapshot is shared with the currently visible workspace.
    if (open) void client.invalidateQueries({ queryKey: queryKeys.aiDrafts(projectId), exact: true, refetchType: 'none' });
  }, [activeSection, client, open, projectId]);
  useEffect(() => {
    let happyTimer: number | undefined;
    const unsubscribe = subscribeBookSpiritActivity(event => {
      if (event.type === 'streams-changed') {
        setActiveStreams(event.activeCount);
        if (prevStreams.current > 0 && event.activeCount === 0) void refresh();
        prevStreams.current = event.activeCount;
      } else if (event.projectId === projectId) {
        if (event.type === 'drafts-changed') void refresh();
        if (event.type === 'happy') {
          setHappyToken(value => value + 1); setHappyActive(true);
          setWhisper({ text: '已采纳 · 书灵继续候笔' });
          if (happyTimer) window.clearTimeout(happyTimer);
          happyTimer = window.setTimeout(() => setHappyActive(false), 2400);
        }
      }
    });
    return () => { unsubscribe(); if (happyTimer) window.clearTimeout(happyTimer); };
  }, [projectId, refresh]);
  const mood: BookSpiritLive2DMood = activeStreams > 0 || streaming ? 'writing' : happyActive ? 'happy' : pendingDrafts.length ? 'draft' : 'idle';
  useEffect(() => { onMoodChange?.(mood); }, [mood, onMoodChange]);
  return { context, activeStreams, pendingDrafts, whisper, setWhisper, happyToken, mood };
}

export function useBookSpiritOrbitSize(open: boolean, content: unknown) {
  const ref = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ width: 316, height: 280 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!open || !element) return;
    const measure = () => {
      const height = element.scrollHeight;
      if (height) setSize(current => current.height === height ? current : { ...current, height });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [open, content]);
  return { ref, size };
}

export function useBookSpiritDockMeasurement(
  ref: RefObject<HTMLDivElement>, dragging: RefObject<boolean>,
  x: number, y: number, width: number, height: number, isDragging: boolean, slot: boolean,
) {
  const previousRect = useRef<{ left: number; top: number; width: number; height: number }>();
  useLayoutEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (dragging.current || !ref.current) return;
      const { left, top, width: measuredWidth, height: measuredHeight } = ref.current.getBoundingClientRect();
      const previous = previousRect.current;
      if (previous && previous.left === left && previous.top === top && previous.width === measuredWidth && previous.height === measuredHeight) return;
      previousRect.current = { left, top, width: measuredWidth, height: measuredHeight };
      publishBookSpiritDockRect(previousRect.current);
    };
    const schedule = () => { if (!frame && !dragging.current) frame = window.requestAnimationFrame(measure); };
    schedule();
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    const element = ref.current;
    element?.addEventListener('transitionend', schedule);
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    if (ref.current) observer?.observe(ref.current);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      element?.removeEventListener('transitionend', schedule);
    };
  }, [dragging, ref, x, y, width, height, isDragging, slot]);
  useLayoutEffect(() => () => {
    previousRect.current = undefined;
    publishBookSpiritDockRect(undefined);
  }, []);
}

export function useWorkspaceCompanionBounds(
  hostRef: RefObject<HTMLDivElement> | undefined, reserve: number, side: BookSpiritDockSide, viewportWidth: number,
) {
  const [bounds, setBounds] = useState<{ left: number; right: number }>();
  useLayoutEffect(() => {
    const host = hostRef?.current;
    if (!host) return;
    host.style.setProperty('--spirit-companion-reserve', `${reserve}px`);
    host.dataset.companionSide = side;
    const measure = () => {
      const { left, right } = host.getBoundingClientRect();
      setBounds(current => current?.left === left && current.right === right ? current : { left, right });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    observer?.observe(host);
    return () => observer?.disconnect();
  }, [hostRef, reserve, side, viewportWidth]);
  return bounds;
}

export type BookSpiritDockSide = 'right' | 'left';

export type BookSpiritDockPosition = {
  x: number;
  y: number;
};

export type BookSpiritDockPrefs = {
  minimized: boolean;
  side: BookSpiritDockSide;
  position?: BookSpiritDockPosition;
};

export type BookSpiritPopoverPlacement = {
  vertical: 'above' | 'below';
  horizontal: 'left' | 'right';
  leftOffset?: number;
  maxHeight?: number;
};

export type BookSpiritOrbitPlacement = {
  horizontal: 'left' | 'right';
  vertical: 'above' | 'below';
  left: number;
  top: number;
  width: number;
  maxHeight: number;
};

/** Direction names describe where the slips open, rather than the dock's side. */
export function resolveBookSpiritOrbitPlacement(
  anchor: { left: number; top: number; width: number; height: number },
  viewport: { width: number; height: number },
  content: { width: number; height: number },
): BookSpiritOrbitPlacement {
  const margin = 12;
  const horizontal = anchor.left + anchor.width / 2 < viewport.width / 2 ? 'right' : 'left';
  const vertical = anchor.top + anchor.height / 2 < viewport.height / 2 ? 'below' : 'above';
  const width = Math.min(content.width, Math.max(0, viewport.width - margin * 2));
  const maxHeight = Math.min(content.height, Math.max(0, viewport.height - margin * 2), 520);
  const desiredLeft = horizontal === 'right' ? anchor.left + anchor.width + 6 : anchor.left - width - 6;
  const fitsBeside = desiredLeft >= margin && desiredLeft + width <= viewport.width - margin;
  const desiredTop = fitsBeside
    ? (vertical === 'above' ? anchor.top + Math.round(anchor.height * 0.48) - maxHeight : anchor.top + 12)
    : (vertical === 'above' ? anchor.top - maxHeight - 10 : anchor.top + anchor.height + 10);
  return {
    horizontal,
    vertical,
    width,
    maxHeight,
    left: Math.round(Math.max(margin, Math.min(viewport.width - width - margin, desiredLeft))),
    top: Math.round(Math.max(margin, Math.min(viewport.height - maxHeight - margin, desiredTop))),
  };
}

export function resolveDockedBookSpiritPosition(
  side: BookSpiritDockSide,
  dockSize: { width: number; height: number },
  viewport: { width: number; height: number },
  railRight?: number,
): BookSpiritDockPosition {
  const leftInset = side === 'left' && viewport.width > 1080 && typeof railRight === 'number' && railRight > 0
    ? Math.round(railRight + 14)
    : 22;
  return clampBookSpiritPosition({
    x: side === 'left' ? leftInset : viewport.width - dockSize.width - 22,
    y: viewport.height - dockSize.height - 20,
  }, dockSize, viewport);
}

export type BookSpiritJumpPatch = {
  chapterId?: string;
  sceneId?: string;
  chapterTab?: 'flow' | 'body' | 'summaries' | 'versions' | 'overview';
  sceneTab?: 'plan' | 'version' | 'summary' | 'handoff';
  volumeId?: string;
  planId?: string;
  preparationKind?: import('@ai-novel/shared-types').StoryEntityKind;
  preparationQuickEntry?: boolean;
};

export type BookSpiritAction = {
  id: string;
  title: string;
  hint: string;
  badge?: string;
  recommended?: boolean;
  section: WorkspaceSection;
  jumpPatch?: BookSpiritJumpPatch;
  command: BookSpiritCommand;
  disabledReason?: string;
};

export type BookSpiritCatalogGroup = {
  id: string;
  title: string;
  actions: BookSpiritAction[];
};

export type PendingDraftSummary = {
  draft: GeneratedDraft;
  category: string;
  title: string;
  preview: string;
  section: WorkspaceSection;
  jumpPatch?: BookSpiritJumpPatch;
  command: BookSpiritCommand;
};

const DOCK_PREFS_STORAGE_KEY = 'ai-novel-workbench.book-spirit-dock.v1';

export function bookSpiritDockSize(viewport: { width: number; height: number }, minimized: boolean) {
  const scale = minimized ? 1 : Math.min(1, Math.max(0, viewport.width - 24) / 184, Math.max(0, viewport.height - 30) / 228);
  return { width: minimized ? 48 : 184 * scale, height: minimized ? 48 : 228 * scale, scale };
}

/** Ordinary workspaces own a side gutter, or use the existing rail slot on small screens. */
export function resolveWorkspaceCompanionSize(viewport: { width: number; height: number }, minimized: boolean) {
  const mode = viewport.width > 980 ? 'gutter' : 'slot';
  const base = bookSpiritDockSize(viewport, minimized);
  const cap = viewport.width >= 1280 ? 184 : mode === 'gutter' ? 104 : 84;
  const width = minimized ? 48 : Math.min(base.width, cap);
  const scale = minimized ? 1 : width / 184;
  const height = minimized ? 48 : width * 228 / 184;
  return { mode, width, height, scale, reserve: mode === 'gutter' ? width + 12 : 0 } as const;
}

/** Clamp only the presentation; the user's saved custom coordinates remain intact. */
export function resolveWorkspaceCompanionPosition(
  preferred: BookSpiritDockPosition,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  safeGutter: { left: number; right: number },
): BookSpiritDockPosition {
  return {
    x: Math.max(safeGutter.left, Math.min(safeGutter.right - size.width, preferred.x)),
    y: clampBookSpiritPosition(preferred, size, viewport).y,
  };
}

export function clampBookSpiritPosition(
  pos: BookSpiritDockPosition,
  boxSize: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 12,
): BookSpiritDockPosition {
  const maxX = Math.max(margin, viewport.width - boxSize.width - margin);
  const maxY = Math.max(margin, viewport.height - boxSize.height - margin);
  return {
    x: Math.round(Math.max(margin, Math.min(maxX, pos.x))),
    y: Math.round(Math.max(margin, Math.min(maxY, pos.y))),
  };
}

export function resolveBookSpiritPopoverPlacement(
  anchorRect: { left: number; top: number; width: number; height: number },
  viewport: { width: number; height: number },
  preferredSide: BookSpiritDockSide,
): BookSpiritPopoverPlacement {
  const margin = 16;
  const gap = 10;
  const spaceAbove = anchorRect.top - margin - gap;
  const spaceBelow = viewport.height - (anchorRect.top + anchorRect.height) - margin - gap;
  const vertical: 'above' | 'below' = spaceAbove >= 360 || spaceAbove >= spaceBelow ? 'above' : 'below';

  const anchorCenterX = anchorRect.left + anchorRect.width / 2;
  const horizontal: 'left' | 'right' = anchorRect.width > 0 && viewport.width > 0
    ? (anchorCenterX < viewport.width / 2 ? 'left' : 'right')
    : preferredSide;

  const popoverWidth = Math.min(410, Math.max(260, viewport.width - margin * 2));
  const desiredLeft = horizontal === 'left'
    ? anchorRect.left
    : anchorRect.left + anchorRect.width - popoverWidth;
  const clampedViewportLeft = Math.max(
    margin,
    Math.min(viewport.width - popoverWidth - margin, desiredLeft),
  );
  const availableVertical = vertical === 'above' ? spaceAbove : spaceBelow;

  return {
    vertical,
    horizontal,
    leftOffset: Math.round(clampedViewportLeft - anchorRect.left),
    maxHeight: Math.round(Math.max(240, Math.min(620, availableVertical))),
  };
}

export function readBookSpiritPrefs(): BookSpiritDockPrefs {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return { minimized: false, side: 'right' };
  }
  try {
    const raw = window.localStorage.getItem(DOCK_PREFS_STORAGE_KEY);
    if (!raw) return { minimized: false, side: 'right' };
    const parsed = JSON.parse(raw) as Partial<BookSpiritDockPrefs>;
    const prefs: BookSpiritDockPrefs = {
      minimized: parsed.minimized === true,
      side: parsed.side === 'left' ? 'left' : 'right',
    };
    if (
      parsed.position
      && typeof parsed.position.x === 'number'
      && Number.isFinite(parsed.position.x)
      && typeof parsed.position.y === 'number'
      && Number.isFinite(parsed.position.y)
    ) {
      prefs.position = {
        x: Math.round(parsed.position.x),
        y: Math.round(parsed.position.y),
      };
    }
    return prefs;
  } catch {
    return { minimized: false, side: 'right' };
  }
}

export function writeBookSpiritPrefs(prefs: BookSpiritDockPrefs) {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  try {
    const payload: BookSpiritDockPrefs = {
      minimized: prefs.minimized,
      side: prefs.side,
    };
    if (prefs.position) {
      payload.position = {
        x: Math.round(prefs.position.x),
        y: Math.round(prefs.position.y),
      };
    }
    window.localStorage.setItem(DOCK_PREFS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Non-critical preference memory.
  }
}

function draftCount(drafts: GeneratedDraft[], predicate: (draft: GeneratedDraft) => boolean): number {
  return drafts.reduce((sum, draft) => (isReviewablePendingDraft(draft) && predicate(draft) ? sum + 1 : sum), 0);
}

function pendingBadge(count: number, fallback?: string): string | undefined {
  if (count > 0) return `待审 ${count}`;
  return fallback;
}

export function buildContextualActions(
  activeSection: WorkspaceSection,
  context: BookSpiritContextSnapshot | undefined,
  pendingDrafts: GeneratedDraft[],
): BookSpiritAction[] {
  const ctx = context?.section === activeSection ? context : undefined;

  if (activeSection === 'info') {
    const profilePending = draftCount(pendingDrafts, (d) => d.targetType === 'project_profile');
    return [
      {
        id: 'info-revise',
        title: profilePending ? '继续审阅卷宗灵稿' : '补全 / 修改小说卷宗',
        hint: '按你的修改意见补全梗概、核心冲突、世界观与写作基调',
        badge: pendingBadge(profilePending, '常用'),
        recommended: true,
        section: 'info',
        command: { section: 'info', action: 'dossier-ai', intent: 'revise' },
      },
      {
        id: 'info-reimagine',
        title: '重新构思全书主线',
        hint: '生成替代主线方案，审阅后再决定是否采用',
        section: 'info',
        command: { section: 'info', action: 'dossier-ai', intent: 'reimagine' },
      },
      {
        id: 'info-to-prep',
        title: '推演人物与舞台设定',
        hint: '前往书灵推演台，按卷宗批量生成人物、关系与地点',
        section: 'preparation',
        jumpPatch: { preparationKind: 'characters' },
        command: { section: 'preparation', action: 'story-entities', kind: 'characters' },
      },
    ];
  }

  if (activeSection === 'preparation') {
    const charPending = draftCount(
      pendingDrafts,
      (d) => ['story_character', 'story_relationship', 'character', 'character_relationship'].includes(d.targetType),
    );
    const locPending = draftCount(
      pendingDrafts,
      (d) => d.targetType === 'story_location' || d.targetType === 'location',
    );
    return [
      {
        id: 'prep-characters',
        title: charPending ? '审阅人物与关系草案' : '推演人物与关系',
        hint: '按故事立意批量生成角色档案与人物关系连线',
        badge: pendingBadge(charPending, '设定'),
        recommended: true,
        section: 'preparation',
        jumpPatch: { preparationKind: 'characters' },
        command: { section: 'preparation', action: 'story-entities', kind: 'characters' },
      },
      {
        id: 'prep-locations',
        title: locPending ? '审阅地点风物草案' : '推演地点与舞台',
        hint: '批量生成故事舞台、环境氛围与地点层级',
        badge: pendingBadge(locPending),
        section: 'preparation',
        jumpPatch: { preparationKind: 'locations' },
        command: { section: 'preparation', action: 'story-entities', kind: 'locations' },
      },
      {
        id: 'prep-to-volumes',
        title: '下一步：书灵排卷',
        hint: '设定初成后，直接前往卷章规划生成分卷结构',
        section: 'planning',
        command: { section: 'planning', action: 'planning-ai', mode: 'volumes' },
      },
    ];
  }

  if (activeSection === 'planning') {
    const volPending = draftCount(pendingDrafts, (d) => d.targetType === 'volumes');
    const plansPending = draftCount(
      pendingDrafts,
      (d) => d.targetType === 'chapter_plans' && (!ctx?.volumeId || d.targetId === ctx.volumeId),
    );
    const singlePlanPending = ctx?.planId
      ? draftCount(pendingDrafts, (d) => d.targetType === 'chapter_plan' && d.targetId === ctx.planId)
      : 0;

    return [
      {
        id: 'planning-volumes',
        title: volPending ? '继续审阅排卷草案' : '书灵排卷（规划分卷）',
        hint: '按卷宗与已确认设定续排 1–6 个分卷，不覆盖既有分卷',
        badge: pendingBadge(volPending),
        recommended: !ctx?.volumeId,
        section: 'planning',
        command: { section: 'planning', action: 'planning-ai', mode: 'volumes' },
      },
      {
        id: 'planning-chapter-plans',
        title: plansPending ? '继续审阅拆章草案' : `书灵拆章 · ${ctx?.volumeTitle || '当前范围'}`,
        hint: '为当前分卷批量拆解 1–12 条章节计划（草稿态，可逐条筛选）',
        badge: pendingBadge(plansPending, ctx?.volumeId ? '当前分卷' : undefined),
        recommended: Boolean(ctx?.volumeId && !ctx?.planId),
        section: 'planning',
        command: { section: 'planning', action: 'planning-ai', mode: 'chapter_plans', volumeId: ctx?.volumeId },
      },
      {
        id: 'planning-single-plan',
        title: singlePlanPending ? '继续审阅章纲补写' : `书灵补写 · ${ctx?.planTitle || '当前章节计划'}`,
        hint: '细化当前选中计划的目标、大纲、POV 与伏笔约束',
        badge: pendingBadge(singlePlanPending),
        recommended: Boolean(ctx?.planId && !ctx?.planArchived),
        section: 'planning',
        command: { section: 'planning', action: 'planning-ai', mode: 'chapter_plan', planId: ctx?.planId },
        disabledReason: !ctx?.planId
          ? '请先在中间列表选中一条章节计划'
          : ctx.planArchived
            ? '已归档计划需先恢复后再补写'
            : undefined,
      },
    ];
  }

  if (activeSection === 'chapters') {
    const hasChapter = Boolean(ctx?.chapterId);
    const hasScene = Boolean(ctx?.sceneId);
    const scenesCount = ctx?.sceneCount ?? 0;
    const nextStepId = !hasChapter
      ? ''
      : scenesCount === 0
        ? 'chapters-breakdown'
        : hasScene && !ctx?.hasScenePlan
          ? 'chapters-scene-plan'
          : hasScene && !ctx?.hasSceneBody
            ? 'chapters-scene-version'
            : hasScene && (!ctx?.hasSceneSummary || !ctx?.hasSceneHandoff)
              ? 'chapters-scene-recap'
              : 'chapters-body';

    const scenesPending = ctx?.chapterId
      ? draftCount(pendingDrafts, (d) => d.targetType === 'chapter_scenes' && d.targetId === ctx.chapterId)
      : 0;
    const scenePlanPending = ctx?.sceneId
      ? draftCount(pendingDrafts, (d) => d.targetType === 'scene_plan' && d.targetId === ctx.sceneId)
      : 0;
    const sceneBodyPending = ctx?.sceneId
      ? draftCount(pendingDrafts, (d) => d.targetType === 'scene_version' && d.targetId === ctx.sceneId)
      : 0;
    const sceneRecapPending = ctx?.sceneId
      ? draftCount(
          pendingDrafts,
          (d) => (d.targetType === 'scene_summary' || d.targetType === 'scene_handoff') && d.targetId === ctx.sceneId,
        )
      : 0;
    const chapterBodyPending = ctx?.chapterId
      ? draftCount(pendingDrafts, (d) => d.targetType === 'chapter_version' && d.targetId === ctx.chapterId)
      : 0;
    const chapterSummaryPending = ctx?.chapterId
      ? draftCount(pendingDrafts, (d) => d.targetType === 'chapter_summary' && d.targetId === ctx.chapterId)
      : 0;

    const actions: BookSpiritAction[] = [
      {
        id: 'chapters-breakdown',
        title: scenesPending ? '审阅拆场草案' : 'AI 拆解本章场景',
        hint: ctx?.chapterTitle ? `按「${ctx.chapterTitle}」章纲拆解场景序列` : '按当前章节计划拆解为可执行场景列表',
        badge: pendingBadge(scenesPending, nextStepId === 'chapters-breakdown' ? '建议下一步' : undefined),
        recommended: nextStepId === 'chapters-breakdown',
        section: 'chapters',
        command: { section: 'chapters', action: 'chapter-ai', mode: 'chapter_scenes', chapterId: ctx?.chapterId },
        disabledReason: hasChapter ? undefined : '请先在左侧选择或新增一章',
      },
      {
        id: 'chapters-scene-plan',
        title: scenePlanPending ? '审阅场景计划草案' : ctx?.hasScenePlan ? 'AI 细化当前场景计划' : 'AI 生成当前场景计划',
        hint: ctx?.sceneTitle ? `补全「${ctx.sceneTitle}」的冲突、抉择、后果与钩子` : '为当前选中场景生成结构化场景计划',
        badge: pendingBadge(scenePlanPending, nextStepId === 'chapters-scene-plan' ? '建议下一步' : undefined),
        recommended: nextStepId === 'chapters-scene-plan',
        section: 'chapters',
        command: { section: 'chapters', action: 'chapter-ai', mode: 'scene_plan', chapterId: ctx?.chapterId, sceneId: ctx?.sceneId },
        disabledReason: hasScene ? undefined : '请先选中一个场景',
      },
      {
        id: 'chapters-scene-version',
        title: sceneBodyPending ? '审阅场景正文草案' : ctx?.hasSceneBody ? 'AI 润色 / 续写场景正文' : 'AI 起草当前场景正文',
        hint: '依据场景计划、前场摘要与交接约束流式起草正文',
        badge: pendingBadge(sceneBodyPending, nextStepId === 'chapters-scene-version' ? '建议下一步' : undefined),
        recommended: nextStepId === 'chapters-scene-version',
        section: 'chapters',
        command: { section: 'chapters', action: 'chapter-ai', mode: 'scene_version', chapterId: ctx?.chapterId, sceneId: ctx?.sceneId },
        disabledReason: hasScene ? undefined : '请先选中一个场景',
      },
      {
        id: 'chapters-scene-recap',
        title: sceneRecapPending ? '审阅摘要与交接草案' : 'AI 提炼场景摘要与交接',
        hint: '读取当前场景正文，一键提炼摘要与下一场必接事项',
        badge: pendingBadge(sceneRecapPending, nextStepId === 'chapters-scene-recap' ? '建议下一步' : undefined),
        recommended: nextStepId === 'chapters-scene-recap',
        section: 'chapters',
        command: {
          section: 'chapters',
          action: 'chapter-ai',
          mode: 'scene_recap',
          recapScope: 'both',
          chapterId: ctx?.chapterId,
          sceneId: ctx?.sceneId,
        },
        disabledReason: !hasScene
          ? '请先选中一个场景'
          : !ctx?.hasSceneBody && !sceneRecapPending
            ? '请先为当前场景保存一份正文版本'
            : undefined,
      },
      {
        id: 'chapters-body',
        title: chapterBodyPending ? '审阅整章正文草案' : ctx?.hasChapterBody ? 'AI 衔接 / 润色整章正文' : 'AI 起草整章正文',
        hint: '整合全章场景或直接起草、润色本章最终读者正文',
        badge: pendingBadge(chapterBodyPending, nextStepId === 'chapters-body' ? '建议下一步' : undefined),
        recommended: nextStepId === 'chapters-body',
        section: 'chapters',
        command: { section: 'chapters', action: 'chapter-ai', mode: 'chapter_version', chapterId: ctx?.chapterId },
        disabledReason: hasChapter ? undefined : '请先在左侧选择一章',
      },
      {
        id: 'chapters-summary',
        title: chapterSummaryPending ? '审阅章节摘要草案' : 'AI 提炼章节摘要',
        hint: '从当前章节正文提炼章节摘要草稿，供后续章节引用',
        badge: pendingBadge(chapterSummaryPending),
        section: 'chapters',
        command: { section: 'chapters', action: 'chapter-ai', mode: 'chapter_summary', chapterId: ctx?.chapterId },
        disabledReason: !hasChapter
          ? '请先在左侧选择一章'
          : !ctx?.hasChapterBody && !chapterSummaryPending
            ? '请先保存或装配本章正文'
            : undefined,
      },
    ];

    // Surface recommended action first while keeping logical flow order for the rest.
    return [...actions].sort((a, b) => Number(Boolean(b.recommended)) - Number(Boolean(a.recommended)));
  }

  if (activeSection === 'characters' || activeSection === 'locations') {
    const label = activeSection === 'characters' ? '人物' : '地点';
    return [
      {
        id: `entity-complete-${activeSection}`,
        title: `补全当前${label}缺失字段`,
        hint: ctx?.entityName ? `为「${ctx.entityName}」补齐未填写的设定字段` : `为当前选中的${label}档案补齐空白字段`,
        badge: '原位补全',
        recommended: Boolean(ctx?.entityId && ctx?.canAiComplete !== false),
        section: activeSection,
        command: { section: activeSection, action: 'entity-complete', targetId: ctx?.entityId },
        disabledReason: !ctx?.entityId
          ? `请先在名录中选中一条${label}档案`
          : ctx.canAiComplete === false
            ? `当前${label}档案资料已齐备或已归档`
            : undefined,
      },
      {
        id: `entity-batch-${activeSection}`,
        title: `批量生成${label}草案`,
        hint: `前往书灵推演台，一键生成新${label}${activeSection === 'characters' ? '与关系连线' : ''}`,
        recommended: !ctx?.entityId,
        section: 'preparation',
        jumpPatch: { preparationKind: activeSection, preparationQuickEntry: true },
        command: { section: 'preparation', action: 'story-entities', kind: activeSection, quickEntry: true },
      },
    ];
  }

  return [
    {
      id: 'fallback-prep-characters',
      title: '书灵推演人物与关系',
      hint: '按故事立意批量生成角色与人物关系脉络',
      section: 'preparation',
      jumpPatch: { preparationKind: 'characters' },
      command: { section: 'preparation', action: 'story-entities', kind: 'characters' },
    },
    {
      id: 'fallback-planning-volumes',
      title: '书灵排卷 / 拆章规划',
      hint: '前往卷章规划，用书灵排布分卷与章节计划',
      section: 'planning',
      command: { section: 'planning', action: 'planning-ai', mode: 'volumes' },
    },
    {
      id: 'fallback-chapters',
      title: '前往章节执笔与场景起草',
      hint: '在章节执笔里拆解场景、起草正文与提炼摘要',
      section: 'chapters',
      command: { section: 'chapters', action: 'chapter-ai', mode: 'chapter_scenes' },
    },
  ];
}

export function buildOrbitSlips(
  section: WorkspaceSection,
  context: BookSpiritContextSnapshot | undefined,
  pendingDrafts: GeneratedDraft[],
): BookSpiritAction[] {
  return buildContextualActions(section, context, pendingDrafts)
    .sort((a, b) => Number(Boolean(b.recommended)) - Number(Boolean(a.recommended))
      || Number(Boolean(a.disabledReason)) - Number(Boolean(b.disabledReason)))
    .slice(0, 3);
}

/** Navigation only: the target module owns the instruction and generation review. */
export function resolveBookSpiritPrompt(
  text: string,
  section: WorkspaceSection,
  context: BookSpiritContextSnapshot | undefined,
  pendingDrafts: GeneratedDraft[],
): BookSpiritAction | undefined {
  const query = text.trim();
  if (!query || /法则|势力|因果包|核查|诊脉|漏洞|检查.*冲突/.test(query)) return undefined;
  const current = buildContextualActions(section, context, pendingDrafts);
  const catalog = buildFullAiCatalog(context?.section === section ? context : undefined)
    .flatMap((group) => group.actions);
  const find = (id: string, catalogId: string) => (
    current.find((action) => action.id === id) ?? catalog.find((action) => action.id === catalogId)
  );
  let match: BookSpiritAction | undefined;
  if (/重新构思/.test(query)) match = find('info-reimagine', 'cat-dossier-reimagine');
  else if (/卷宗|梗概|主线/.test(query)) match = find('info-revise', 'cat-dossier-revise');
  else if (/排卷|分卷/.test(query)) match = find('planning-volumes', 'cat-planning-volumes');
  else if (/章纲|章节计划/.test(query)) match = find('planning-single-plan', 'cat-planning-single-plan');
  else if (/拆章/.test(query)) match = find('planning-chapter-plans', 'cat-planning-chapter-plans');
  else if (/拆场|拆解.*场景/.test(query)) match = find('chapters-breakdown', 'cat-chapter-scenes');
  else if (/场景计划/.test(query)) match = find('chapters-scene-plan', 'cat-scene-plan');
  else if (/摘要|交接/.test(query)) match = /整章|章节摘要/.test(query)
    ? find('chapters-summary', 'cat-chapter-summary') : find('chapters-scene-recap', 'cat-scene-recap');
  else if (/整章|章节正文/.test(query)) match = find('chapters-body', 'cat-chapter-version');
  else if (/正文|润色|续写|起草/.test(query) && section === 'chapters') match = find('chapters-scene-version', 'cat-scene-version');
  else if (/人物|角色|关系/.test(query)) match = section === 'characters' && !/批量|推演/.test(query)
    ? current.find((action) => action.id === 'entity-complete-characters') : find('prep-characters', 'cat-prep-characters');
  else if (/地点|舞台/.test(query)) match = section === 'locations' && !/批量|推演/.test(query)
    ? current.find((action) => action.id === 'entity-complete-locations') : find('prep-locations', 'cat-prep-locations');
  return match?.disabledReason ? undefined : match;
}

export function buildFullAiCatalog(context?: BookSpiritContextSnapshot): BookSpiritCatalogGroup[] {
  return [
    {
      id: 'stage-dossier',
      title: '一 · 作品卷宗',
      actions: [
        {
          id: 'cat-dossier-revise',
          title: '补全 / 修改小说卷宗',
          hint: '按字段补全梗概、主线、世界观与节奏设定',
          section: 'info',
          command: { section: 'info', action: 'dossier-ai', intent: 'revise' },
        },
        {
          id: 'cat-dossier-reimagine',
          title: '重新构思全书主线',
          hint: '生成主线替代方案，不影响现有章节',
          section: 'info',
          command: { section: 'info', action: 'dossier-ai', intent: 'reimagine' },
        },
      ],
    },
    {
      id: 'stage-world',
      title: '二 · 世界建档',
      actions: [
        {
          id: 'cat-prep-characters',
          title: '批量生成人物与关系',
          hint: '书灵推演台 · 角色档案与关系脉络',
          section: 'preparation',
          jumpPatch: { preparationKind: 'characters' },
          command: { section: 'preparation', action: 'story-entities', kind: 'characters' },
        },
        {
          id: 'cat-prep-locations',
          title: '批量生成地点风物',
          hint: '书灵推演台 · 故事舞台与地点层次',
          section: 'preparation',
          jumpPatch: { preparationKind: 'locations' },
          command: { section: 'preparation', action: 'story-entities', kind: 'locations' },
        },
        {
          id: 'cat-complete-character',
          title: '补全人物缺失字段',
          hint: '前往人物档案，对选中角色原位补全',
          section: 'characters',
          command: { section: 'characters', action: 'entity-complete' },
        },
        {
          id: 'cat-complete-location',
          title: '补全地点缺失字段',
          hint: '前往地点风物，对选中地点原位补全',
          section: 'locations',
          command: { section: 'locations', action: 'entity-complete' },
        },
      ],
    },
    {
      id: 'stage-planning',
      title: '三 · 卷章规划',
      actions: [
        {
          id: 'cat-planning-volumes',
          title: '书灵排卷',
          hint: '按卷宗与设定批量续排分卷结构',
          section: 'planning',
          command: { section: 'planning', action: 'planning-ai', mode: 'volumes' },
        },
        {
          id: 'cat-planning-chapter-plans',
          title: '书灵拆章',
          hint: '为当前分卷批量拆解章节计划序列',
          section: 'planning',
          command: { section: 'planning', action: 'planning-ai', mode: 'chapter_plans', volumeId: context?.volumeId },
        },
        {
          id: 'cat-planning-single-plan',
          title: '书灵补写单条章节计划',
          hint: '细化章节目标、大纲、POV 与约束',
          section: 'planning',
          command: { section: 'planning', action: 'planning-ai', mode: 'chapter_plan', planId: context?.planId },
        },
      ],
    },
    {
      id: 'stage-writing',
      title: '四 · 章节执笔',
      actions: [
        {
          id: 'cat-chapter-scenes',
          title: 'AI 拆解本章场景',
          hint: '按章纲将章节拆成连续场景',
          section: 'chapters',
          jumpPatch: { chapterTab: 'flow' },
          command: { section: 'chapters', action: 'chapter-ai', mode: 'chapter_scenes' },
        },
        {
          id: 'cat-scene-plan',
          title: 'AI 生成 / 细化场景计划',
          hint: '补齐冲突、抉择、后果与钩子',
          section: 'chapters',
          jumpPatch: { chapterTab: 'flow', sceneTab: 'plan' },
          command: { section: 'chapters', action: 'chapter-ai', mode: 'scene_plan' },
        },
        {
          id: 'cat-scene-version',
          title: 'AI 起草 / 润色场景正文',
          hint: '流式起草或精修单场正文',
          section: 'chapters',
          jumpPatch: { chapterTab: 'flow', sceneTab: 'version' },
          command: { section: 'chapters', action: 'chapter-ai', mode: 'scene_version' },
        },
        {
          id: 'cat-scene-recap',
          title: 'AI 提炼场景摘要与交接',
          hint: '完稿后同步提炼摘要与下场必接事项',
          section: 'chapters',
          jumpPatch: { chapterTab: 'flow', sceneTab: 'summary' },
          command: { section: 'chapters', action: 'chapter-ai', mode: 'scene_recap', recapScope: 'both' },
        },
        {
          id: 'cat-chapter-version',
          title: 'AI 起草 / 衔接整章正文',
          hint: '生成或润色读者可见的整章正文',
          section: 'chapters',
          jumpPatch: { chapterTab: 'body' },
          command: { section: 'chapters', action: 'chapter-ai', mode: 'chapter_version' },
        },
        {
          id: 'cat-chapter-summary',
          title: 'AI 提炼章节摘要',
          hint: '从章节正文提炼正史摘要草稿',
          section: 'chapters',
          jumpPatch: { chapterTab: 'summaries' },
          command: { section: 'chapters', action: 'chapter-ai', mode: 'chapter_summary' },
        },
      ],
    },
  ];
}

function readDraftString(payload: unknown, keys: string[]): string {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return '';
  const record = payload as Record<string, unknown>;
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return '';
}

function summarizePayloadCount(payload: unknown, arrayKey: string, unit: string): string {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return '';
  const items = (payload as Record<string, unknown>)[arrayKey];
  if (!Array.isArray(items) || items.length === 0) return '';
  const firstTitle = readDraftString(items[0], ['title', 'name']);
  return firstTitle ? `含 ${items.length} ${unit}（首项：${firstTitle}）` : `含 ${items.length} ${unit}`;
}

export function describePendingDraft(draft: GeneratedDraft, projectId: string): PendingDraftSummary {
  const preview = (draft.textPreview || '').trim().slice(0, 64);

  switch (draft.targetType) {
    case 'project_profile':
      return {
        draft,
        category: '小说卷宗',
        title: '卷宗补全 / 修改灵稿',
        preview: preview || '点击前往卷宗审阅建议字段',
        section: 'info',
        command: { section: 'info', action: 'dossier-ai', draftId: draft.id },
      };
    case 'story_cast':
      return {
        draft,
        category: '角色名单',
        title: '故事核心角色名单草案',
        preview: summarizePayloadCount(draft.payload, 'cast', '人') || preview || '前往书灵推演台勾选角色并建档',
        section: 'preparation',
        jumpPatch: { preparationKind: 'characters' },
        command: { section: 'preparation', action: 'story-entities', kind: 'characters' },
      };
    case 'story_character':
    case 'character': {
      const name = readDraftString(draft.payload, ['name']);
      const meta = draft.generationMetadata && typeof draft.generationMetadata === 'object'
        ? draft.generationMetadata as Record<string, unknown>
        : undefined;
      if (meta?.mode === 'complete' && draft.targetId) {
        return {
          draft,
          category: '人物补全',
          title: name ? `补全 · ${name}` : '人物缺失字段补全草案',
          preview: preview || '前往人物档案审阅补全建议',
          section: 'characters',
          command: { section: 'characters', action: 'entity-complete', targetId: draft.targetId },
        };
      }
      return {
        draft,
        category: '人物草案',
        title: name || '待审人物档案',
        preview: preview || '前往书灵推演台逐卡审阅',
        section: 'preparation',
        jumpPatch: { preparationKind: 'characters' },
        command: { section: 'preparation', action: 'story-entities', kind: 'characters' },
      };
    }
    case 'story_relationship':
    case 'character_relationship': {
      const name = readDraftString(draft.payload, ['label', 'relationType', 'name']);
      return {
        draft,
        category: '人物关系',
        title: name || '待审人物关系',
        preview: preview || '前往书灵推演台逐卡审阅',
        section: 'preparation',
        jumpPatch: { preparationKind: 'characters' },
        command: { section: 'preparation', action: 'story-entities', kind: 'characters' },
      };
    }
    case 'story_location':
    case 'location': {
      const name = readDraftString(draft.payload, ['name']);
      const meta = draft.generationMetadata && typeof draft.generationMetadata === 'object'
        ? draft.generationMetadata as Record<string, unknown>
        : undefined;
      if (meta?.mode === 'complete' && draft.targetId) {
        return {
          draft,
          category: '地点补全',
          title: name ? `补全 · ${name}` : '地点缺失字段补全草案',
          preview: preview || '前往地点风物审阅补全建议',
          section: 'locations',
          command: { section: 'locations', action: 'entity-complete', targetId: draft.targetId },
        };
      }
      return {
        draft,
        category: '地点草案',
        title: name || '待审地点风物',
        preview: preview || '前往书灵推演台逐卡审阅',
        section: 'preparation',
        jumpPatch: { preparationKind: 'locations' },
        command: { section: 'preparation', action: 'story-entities', kind: 'locations' },
      };
    }
    case 'volumes':
      return {
        draft,
        category: '书灵排卷',
        title: '分卷规划草案',
        preview: summarizePayloadCount(draft.payload, 'volumes', '卷') || preview || '前往卷章规划审阅排卷结果',
        section: 'planning',
        command: { section: 'planning', action: 'planning-ai', mode: 'volumes' },
      };
    case 'chapter_plans': {
      const volumeId = draft.targetId && draft.targetId !== projectId ? draft.targetId : undefined;
      return {
        draft,
        category: '书灵拆章',
        title: '章节计划拆解草案',
        preview: summarizePayloadCount(draft.payload, 'plans', '章') || preview || '前往卷章规划审阅拆章结果',
        section: 'planning',
        jumpPatch: volumeId ? { volumeId } : undefined,
        command: { section: 'planning', action: 'planning-ai', mode: 'chapter_plans', volumeId },
      };
    }
    case 'chapter_plan': {
      const title = readDraftString(draft.payload, ['title']);
      const planId = draft.targetId ?? undefined;
      return {
        draft,
        category: '章纲补写',
        title: title ? `补写 · ${title}` : '章节计划补写草案',
        preview: readDraftString(draft.payload, ['goal', 'outline']).slice(0, 64) || preview || '前往卷章规划审阅补写内容',
        section: 'planning',
        jumpPatch: planId ? { planId } : undefined,
        command: { section: 'planning', action: 'planning-ai', mode: 'chapter_plan', planId },
      };
    }
    case 'chapter_scenes': {
      const chapterId = draft.targetId ?? undefined;
      return {
        draft,
        category: '拆解场景',
        title: '本章场景拆解草案',
        preview: summarizePayloadCount(draft.payload, 'scenes', '场') || preview || '前往章节执笔审阅拆场结果',
        section: 'chapters',
        jumpPatch: { chapterId, chapterTab: 'flow' },
        command: { section: 'chapters', action: 'chapter-ai', mode: 'chapter_scenes', chapterId },
      };
    }
    case 'scene_plan': {
      const sceneId = draft.targetId ?? undefined;
      return {
        draft,
        category: '场景计划',
        title: readDraftString(draft.payload, ['goal']).slice(0, 24) || '场景计划草案',
        preview: preview || '前往章节执笔审阅场景计划',
        section: 'chapters',
        jumpPatch: { sceneId, chapterTab: 'flow', sceneTab: 'plan' },
        command: { section: 'chapters', action: 'chapter-ai', mode: 'scene_plan', sceneId },
      };
    }
    case 'scene_version': {
      const sceneId = draft.targetId ?? undefined;
      return {
        draft,
        category: '场景正文',
        title: '场景正文起草草案',
        preview: preview || '前往章节执笔审阅本场正文',
        section: 'chapters',
        jumpPatch: { sceneId, chapterTab: 'flow', sceneTab: 'version' },
        command: { section: 'chapters', action: 'chapter-ai', mode: 'scene_version', sceneId },
      };
    }
    case 'scene_summary':
    case 'scene_handoff': {
      const sceneId = draft.targetId ?? undefined;
      const isSummary = draft.targetType === 'scene_summary';
      return {
        draft,
        category: isSummary ? '场景摘要' : '场景交接',
        title: isSummary ? '场景摘要提炼草案' : '场景交接提炼草案',
        preview: preview || '前往章节执笔审阅提炼内容',
        section: 'chapters',
        jumpPatch: { sceneId, chapterTab: 'flow', sceneTab: isSummary ? 'summary' : 'handoff' },
        command: {
          section: 'chapters',
          action: 'chapter-ai',
          mode: 'scene_recap',
          recapScope: isSummary ? 'summary' : 'handoff',
          sceneId,
        },
      };
    }
    case 'chapter_version': {
      const chapterId = draft.targetId ?? undefined;
      return {
        draft,
        category: '章节正文',
        title: '整章正文草案',
        preview: preview || '前往章节执笔审阅整章正文',
        section: 'chapters',
        jumpPatch: { chapterId, chapterTab: 'body' },
        command: { section: 'chapters', action: 'chapter-ai', mode: 'chapter_version', chapterId },
      };
    }
    case 'chapter_summary': {
      const chapterId = draft.targetId ?? undefined;
      return {
        draft,
        category: '章节摘要',
        title: '章节摘要提炼草案',
        preview: preview || '前往章节执笔审阅章节摘要',
        section: 'chapters',
        jumpPatch: { chapterId, chapterTab: 'summaries' },
        command: { section: 'chapters', action: 'chapter-ai', mode: 'chapter_summary', chapterId },
      };
    }
    default:
      return {
        draft,
        category: '待审灵稿',
        title: draft.targetType,
        preview: preview || '前往书灵推演台查看待审草案',
        section: 'preparation',
        command: { section: 'preparation', action: 'story-entities', kind: 'characters' },
      };
  }
}

export function sectionDisplayLabel(section: WorkspaceSection): string {
  const labels: Record<WorkspaceSection, string> = {
    info: '小说卷宗',
    preparation: '书灵推演台',
    planning: '卷章规划',
    chapters: '章节执笔',
    characters: '人物档案',
    relationships: '关系脉络',
    factions: '势力关系',
    locations: '地点风物',
    species: '物种谱系',
    rules: '世界规则',
    worldItems: '通用设定',
    assets: '能力与道具',
  };
  return labels[section];
}
