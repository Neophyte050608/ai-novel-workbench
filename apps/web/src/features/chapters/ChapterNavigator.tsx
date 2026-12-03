import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Skeleton, Typography } from '@douyinfe/semi-ui';
import { IconChevronDown, IconChevronRight, IconPlus } from '@douyinfe/semi-icons';
import { EmptyState } from './ChapterWorkspaceParts';
import { chapterProgressDots, groupChaptersByVolume, matchChapterQuery, type ChapterGroup, type ProgressDot } from './chapterNavigatorModel';
import type { Chapter, VolumeLite } from './types';
import type { SceneProgress } from './writingModels';

const { Text } = Typography;
type ChapterFilter = 'all' | 'blocked' | 'unfinished';

export function ChapterNavigator({ chapters, volumes, progress, selectedChapterId, loading, onSelectChapter, onCreateChapter }: {
  chapters: Chapter[];
  volumes: VolumeLite[];
  progress: Record<string, SceneProgress | undefined>;
  selectedChapterId?: string;
  loading: boolean;
  onSelectChapter: (id: string) => void;
  onCreateChapter: () => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ChapterFilter>('all');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const trimmedQuery = query.trim();
  const searching = Boolean(trimmedQuery) || filter !== 'all';
  const groups = useMemo(() => groupChaptersByVolume(chapters, volumes, progress), [chapters, volumes, progress]);
  const visibleGroups = useMemo(() => groups.map((group) => ({ ...group, visibleChapters: group.chapters.filter((chapter) => matchesFilter(chapter, progress[chapter.id], filter) && matchChapterQuery(chapter, query)) })).filter((group) => group.visibleChapters.length > 0), [groups, progress, filter, query]);
  const selectedVolumeKey = useMemo(() => groups.find((group) => group.chapters.some((chapter) => chapter.id === selectedChapterId))?.volumeId ?? 'unassigned', [groups, selectedChapterId]);
  const numericMatch = useMemo(() => /^\d+$/.test(trimmedQuery) ? chapters.find((chapter) => matchChapterQuery(chapter, trimmedQuery))?.id : undefined, [chapters, trimmedQuery]);

  useEffect(() => {
    if (!numericMatch) return;
    rowRefs.current[numericMatch]?.scrollIntoView({ block: 'nearest' });
  }, [numericMatch]);

  if (loading) return <Skeleton placeholder={<Skeleton.Paragraph rows={8} />} loading />;
  if (chapters.length === 0) return <EmptyState title="暂无章节" description="先创建章节。创建后可以直接在这里添加本章场景并开始写作。" action={<Button theme="solid" type="primary" icon={<IconPlus />} onClick={onCreateChapter}>新增章节</Button>} />;

  return <nav className="spirit-chapter-navigator" aria-label="章节导航">
    <div className="spirit-chapter-navigator__tools">
      <input className="spirit-chapter-search" placeholder="章号或标题，如 47" value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="spirit-chapter-filter-chips" role="group" aria-label="章节筛选">
        {(['all', 'blocked', 'unfinished'] as const).map((item) => <button key={item} type="button" className={filter === item ? 'is-active' : undefined} onClick={() => setFilter(item)}>{filterLabel(item)}</button>)}
      </div>
      <div className="spirit-progress-legend" aria-label="四点图例">
        <LegendDot state="full" label="完整" />
        <LegendDot state="partial" label="部分" />
        <LegendDot state="missing" label="缺失" />
        <LegendDot state="none" label="未知/无" />
      </div>
    </div>
    <div className="spirit-chapter-groups">
      {visibleGroups.length === 0 ? <Text type="tertiary">没有符合条件的章节。</Text> : visibleGroups.map((group) => {
        const key = group.volumeId ?? 'unassigned';
        const isCollapsed = searching ? false : collapsed[key] ?? key !== selectedVolumeKey;
        return <section key={key} className="spirit-chapter-group">
          <button type="button" className="spirit-chapter-group__head" onClick={() => setCollapsed((current) => ({ ...current, [key]: !isCollapsed }))} aria-expanded={!isCollapsed}>
            <span className="spirit-chapter-group__title">{group.title}</span>
            <span className="spirit-chapter-group__meta">{groupMeta(group)}</span>
            <span className="spirit-chapter-group__bar"><span style={{ width: `${group.chapters.length ? Math.round((group.withCurrent / group.chapters.length) * 100) : 0}%` }} /></span>
            {isCollapsed ? <IconChevronRight /> : <IconChevronDown />}
          </button>
          {!isCollapsed ? <div className="spirit-chapter-group__rows">
            {group.visibleChapters.map((chapter) => {
              const chapterProgress = progress[chapter.id];
              const selected = chapter.id === selectedChapterId;
              const blocked = Boolean(chapterProgress?.hardBlockers.length);
              return <button type="button" key={chapter.id} ref={(el) => { rowRefs.current[chapter.id] = el; }} className={`spirit-chapter-row ${selected ? 'is-active' : ''} ${blocked ? 'is-blocked' : ''} ${chapter.id === numericMatch ? 'is-query-hit' : ''}`} onClick={() => onSelectChapter(chapter.id)}>
                <span className="spirit-chapter-row__no">{chapter.orderIndex}</span>
                <span className="spirit-chapter-row__body">
                  <span className="spirit-chapter-row__title" title={chapter.title}>{chapter.title}</span>
                  <span className="spirit-chapter-row__sub" title={chapterSubline(chapter)}>{chapterSubline(chapter)}</span>
                </span>
                <span className="spirit-chapter-row__right">
                  <span className={`spirit-chapter-row__status ${chapter.currentVersionId ? 'is-current' : 'is-draft'}`}>{chapter.currentVersionId ? '正文' : '待写'}</span>
                  <span className="spirit-chapter-dots" title={dotTitle(chapter, chapterProgress)}>{chapterProgressDots(chapter, chapterProgress).map((dot, index) => <span key={index} className={`spirit-progress-dot is-${dot}`} />)}</span>
                </span>
              </button>;
            })}
          </div> : null}
        </section>;
      })}
    </div>
  </nav>;
}

function matchesFilter(chapter: Chapter, progress: SceneProgress | undefined, filter: ChapterFilter) {
  if (filter === 'all') return true;
  if (filter === 'blocked') return Boolean(progress?.hardBlockers.length);
  return !chapter.currentVersionId || !progress || progress.sceneCount === 0 || progress.currentVersionCount < progress.sceneCount || progress.confirmedSummaryCount < progress.sceneCount || progress.confirmedHandoffCount < progress.sceneCount;
}

function filterLabel(filter: ChapterFilter) {
  if (filter === 'blocked') return '有阻塞';
  if (filter === 'unfinished') return '未完成';
  return '全部';
}

function groupMeta(group: ChapterGroup) {
  const orders = group.chapters.map((chapter) => chapter.orderIndex);
  const min = Math.min(...orders);
  const max = Math.max(...orders);
  return `第 ${min}–${max} 章 · 当前正文 ${group.withCurrent}/${group.chapters.length} · ${group.blocked} 阻塞`;
}

function chapterSubline(chapter: Chapter) {
  return chapter.summary || chapter.goal || chapter.plannedTitle || '还没有章节摘要或目标';
}

function dotTitle(chapter: Chapter, progress?: SceneProgress) {
  const sceneCount = progress?.sceneCount ?? 0;
  return `场景正文 ${progress?.currentVersionCount ?? 0}/${sceneCount} · 摘要 ${progress?.confirmedSummaryCount ?? 0}/${sceneCount} · 交接 ${progress?.confirmedHandoffCount ?? 0}/${sceneCount} · 当前正文 ${chapter.currentVersionId ? '有' : '无'}`;
}

function LegendDot({ state, label }: { state: ProgressDot; label: string }) {
  return <span className="spirit-progress-legend__item"><span className={`spirit-progress-dot is-${state}`} />{label}</span>;
}
