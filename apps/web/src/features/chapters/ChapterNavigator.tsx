import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Popconfirm, Skeleton, Space, Typography } from '@douyinfe/semi-ui';
import { IconChevronDown, IconChevronRight, IconPlus } from '@douyinfe/semi-icons';
import { EmptyState } from './ChapterWorkspaceParts';
import { chapterProgressDots, groupChaptersByVolume, matchChapterQuery, matchProjectSceneQuery, sceneIndexStatusLabel, sortProjectScenes, type ChapterGroup, type ProgressDot } from './chapterNavigatorModel';
import type { ProjectSceneIndexState } from './hooks/useProjectSceneIndex';
import type { Chapter, VolumeLite } from './types';
import type { SceneProgress } from './writingModels';

const { Text } = Typography;
type ChapterFilter = 'all' | 'blocked' | 'unfinished';
export type ChapterNavigatorMode = 'chapters' | 'scenes';

export const ChapterNavigator = memo(function ChapterNavigator({ chapters, volumes, progress, selectedChapterId, selectedSceneId, loading, onSelectChapter, onCreateChapter, navigatorMode = 'chapters', onNavigatorModeChange, sceneIndex, onSelectChapterScene }: {
  chapters: Chapter[];
  volumes: VolumeLite[];
  progress: Record<string, SceneProgress | undefined>;
  selectedChapterId?: string;
  selectedSceneId?: string;
  loading: boolean;
  onSelectChapter: (id: string) => void;
  onCreateChapter: () => void;
  navigatorMode?: ChapterNavigatorMode;
  onNavigatorModeChange?: (mode: ChapterNavigatorMode) => void;
  sceneIndex?: ProjectSceneIndexState;
  onSelectChapterScene?: (chapterId: string, sceneId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [sceneQuery, setSceneQuery] = useState('');
  const [filter, setFilter] = useState<ChapterFilter>('all');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasSceneSearch = Boolean(sceneIndex && onSelectChapterScene && onNavigatorModeChange);
  const mode: ChapterNavigatorMode = hasSceneSearch ? navigatorMode : 'chapters';
  const trimmedQuery = query.trim();
  const searching = Boolean(trimmedQuery) || filter !== 'all';
  const groups = useMemo(() => groupChaptersByVolume(chapters, volumes, progress), [chapters, volumes, progress]);
  const visibleGroups = useMemo(() => groups.map((group) => ({ ...group, visibleChapters: group.chapters.filter((chapter) => matchesFilter(chapter, progress[chapter.id], filter) && matchChapterQuery(chapter, query)) })).filter((group) => group.visibleChapters.length > 0), [groups, progress, filter, query]);
  const selectedVolumeKey = useMemo(() => groups.find((group) => group.chapters.some((chapter) => chapter.id === selectedChapterId))?.volumeId ?? 'unassigned', [groups, selectedChapterId]);
  const numericMatch = useMemo(() => /^\d+$/.test(trimmedQuery) ? chapters.find((chapter) => matchChapterQuery(chapter, trimmedQuery))?.id : undefined, [chapters, trimmedQuery]);
  const chapterById = useMemo(() => new Map(chapters.map((chapter) => [chapter.id, chapter])), [chapters]);
  const sortedScenes = useMemo(() => sortProjectScenes(sceneIndex?.scenes ?? [], chapters), [sceneIndex?.scenes, chapters]);
  const visibleScenes = useMemo(() => sortedScenes.filter((scene) => matchProjectSceneQuery(scene, chapterById.get(scene.chapterId), sceneQuery)), [sortedScenes, chapterById, sceneQuery]);

  useEffect(() => {
    if (!numericMatch) return;
    rowRefs.current[numericMatch]?.scrollIntoView({ block: 'nearest' });
  }, [numericMatch]);

  if (loading) return <Skeleton placeholder={<Skeleton.Paragraph rows={8} />} loading />;
  if (chapters.length === 0) return <EmptyState title="暂无章节" description="先创建章节。创建后可以直接在这里添加本章场景并开始写作。" action={<Button theme="solid" type="primary" icon={<IconPlus />} onClick={onCreateChapter}>新增章节</Button>} />;

  return <nav className="spirit-chapter-navigator paper-list paper-list--column paper-list--compact" aria-label="章节导航">
    {hasSceneSearch ? <div className="spirit-chapter-nav-mode paper-list paper-list--fields" role="tablist" aria-label="写作导航视角">
      <button type="button" role="tab" aria-selected={mode === 'chapters'} className={mode === 'chapters' ? 'is-active' : undefined} onClick={() => onNavigatorModeChange?.('chapters')}>章节目录</button>
      <button type="button" role="tab" aria-selected={mode === 'scenes'} className={mode === 'scenes' ? 'is-active' : undefined} onClick={() => onNavigatorModeChange?.('scenes')}>全书场景</button>
    </div> : null}
    {mode === 'scenes' && sceneIndex ? <>
      <div className="spirit-chapter-navigator__tools paper-list paper-list--compact">
        <input className="spirit-chapter-search paper-card paper-card--flat" aria-label="检索全书场景" placeholder="场景标题、目标、时间或章名" value={sceneQuery} onChange={(event) => setSceneQuery(event.target.value)} />
        <div className="spirit-scene-index-meta paper-toolbar--center paper-list--compact paper-header">
          <Text type="tertiary" size="small">{sceneIndex.loading && !sceneIndex.loaded ? '正在读取全书场景…' : sceneQuery.trim() ? `命中 ${visibleScenes.length} / ${sortedScenes.length} 幕` : `全书 ${sortedScenes.length} 幕`}</Text>
        </div>
      </div>
      {sceneIndex.error ? <div role="alert" className="spirit-scene-index-error paper-list paper-list--rows">
        <Text type="danger" size="small">全书场景加载失败：{sceneIndex.error}</Text>
        <Button size="small" onClick={sceneIndex.refresh}>重试全书场景</Button>
      </div> : null}
      {sceneIndex.loading && !sceneIndex.loaded ? <Skeleton placeholder={<Skeleton.Paragraph rows={6} />} loading /> : sortedScenes.length === 0 && sceneIndex.loaded ? <Text type="tertiary">全书暂无场景，可先在章节写作流中拆解或新增场景。</Text> : visibleScenes.length === 0 ? <Text type="tertiary">当前检索无结果，当前章节与未保存输入继续保留。</Text> : <div className="spirit-scene-index-list paper-list paper-list--column paper-list--rows">
        {visibleScenes.map((scene) => {
          const chapter = chapterById.get(scene.chapterId);
          const selected = scene.chapterId === selectedChapterId && scene.id === selectedSceneId;
          const subline = scene.goal || scene.storyTimeLabel || '未填写场景目标';
          return <button type="button" key={scene.id} className={`spirit-scene-index-row ${selected ? 'is-active' : ''} paper-card paper-card--flat paper-list paper-list-item`} onClick={() => onSelectChapterScene?.(scene.chapterId, scene.id)}>
            <span className="spirit-scene-index-row__head paper-header paper-list--fields paper-list--compact">
              <span className="spirit-scene-index-row__title" title={scene.title || `场景 #${scene.orderIndex}`}>#{scene.orderIndex} {scene.title || '未命名场景'}</span>
              <span className="spirit-scene-index-row__status paper-meta-row--label">{sceneIndexStatusLabel(scene.status)}</span>
            </span>
            {chapter ? <span className="spirit-scene-index-row__chapter" title={chapter.title}>第 {chapter.orderIndex} 章 · {chapter.title.replace(/^第\s*\d+\s*章\s*/, '')}</span> : null}
            <span className="spirit-scene-index-row__sub" title={subline}>{subline}</span>
          </button>;
        })}
      </div>}
    </> : <>
      <div className="spirit-chapter-navigator__tools paper-list paper-list--compact">
        <input className="spirit-chapter-search paper-card paper-card--flat" placeholder="章号或标题，如 47" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="spirit-chapter-filter-chips paper-meta-row paper-list--fields" role="group" aria-label="章节筛选">
          {(['all', 'blocked', 'unfinished'] as const).map((item) => <button key={item} type="button" className={filter === item ? 'is-active' : undefined} onClick={() => setFilter(item)}>{filterLabel(item)}</button>)}
        </div>
        <div className="spirit-progress-legend paper-meta-row paper-meta-row--label" aria-label="四点图例">
          <LegendDot state="full" label="完整" />
          <LegendDot state="partial" label="部分" />
          <LegendDot state="missing" label="缺失" />
          <LegendDot state="none" label="未知/无" />
        </div>
      </div>
      <div className="spirit-chapter-groups paper-list paper-list--records">
        {visibleGroups.length === 0 ? <Text type="tertiary">没有符合条件的章节。</Text> : visibleGroups.map((group) => {
          const key = group.volumeId ?? 'unassigned';
          const isCollapsed = searching ? false : collapsed[key] ?? key !== selectedVolumeKey;
          return <section key={key} className="spirit-chapter-group paper-list paper-list--rows">
            <button type="button" className="spirit-chapter-group__head paper-list paper-list-item" onClick={() => setCollapsed((current) => ({ ...current, [key]: !isCollapsed }))} aria-expanded={!isCollapsed}>
              <span className="spirit-chapter-group__title paper-section-title paper-list--fields">{group.title}</span>
              <span className="spirit-chapter-group__meta paper-meta-row--label">{groupMeta(group)}</span>
              <span className="spirit-chapter-group__bar"><span style={{ width: `${group.chapters.length ? Math.round((group.withCurrent / group.chapters.length) * 100) : 0}%` }} /></span>
              {isCollapsed ? <IconChevronRight /> : <IconChevronDown />}
            </button>
            {!isCollapsed ? <div className="spirit-chapter-group__rows paper-list paper-list--fields">
              {group.visibleChapters.map((chapter) => {
                const chapterProgress = progress[chapter.id];
                const selected = chapter.id === selectedChapterId;
                const blocked = Boolean(chapterProgress?.hardBlockers.length);
                return <button type="button" key={chapter.id} ref={(el) => { rowRefs.current[chapter.id] = el; }} className={`spirit-chapter-row ${selected ? 'is-active' : ''} ${blocked ? 'is-blocked' : ''} ${chapter.id === numericMatch ? 'is-query-hit' : ''} paper-list-item paper-list paper-list--compact`} onClick={() => onSelectChapter(chapter.id)}>
                  <span className="spirit-chapter-row__no">{chapter.orderIndex}</span>
                  <span className="spirit-chapter-row__body paper-list paper-list--fields">
                    <span className="spirit-chapter-row__title paper-section-title paper-list--fields" title={chapter.title}>{chapter.title}</span>
                    <span className="spirit-chapter-row__sub paper-meta-row--label paper-list--fields" title={chapterSubline(chapter)}>{chapterSubline(chapter)}</span>
                  </span>
                  <span className="spirit-chapter-row__right paper-list">
                    <span className={`spirit-chapter-row__status ${chapter.currentVersionId ? 'is-current' : 'is-draft'}`}>{chapter.currentVersionId ? '正文' : '待写'}</span>
                    <span className="spirit-chapter-dots" title={dotTitle(chapter, chapterProgress)}>{chapterProgressDots(chapter, chapterProgress).map((dot, index) => <span key={index} className={`spirit-progress-dot is-${dot}`} />)}</span>
                  </span>
                </button>;
              })}
            </div> : null}
          </section>;
        })}
      </div>
    </>}
  </nav>;
});

export function ChapterHeader({ chapter, hasVersion, progress, onEdit, onDelete, tab, onTabChange }: {
  chapter: Chapter; hasVersion: boolean; progress?: SceneProgress; onEdit: () => void; onDelete: () => void;
  tab: string; onTabChange: (tab: import('./writingModels').DetailTab) => void;
}) {
  const status = ({ done: '已收束', reviewing: '审阅中', draft: '草稿中', generating: '生成中', archived: '已归档' } as Record<string, string>)[chapter.status] ?? chapter.status;
  const rows = [
    ['状态', status, 'open'],
    ['当前正文', hasVersion ? '已装配' : '未装配', hasVersion ? 'ready' : 'open'],
    ...([['场景正文', progress?.currentVersionCount], ['摘要', progress?.confirmedSummaryCount], ['交接', progress?.confirmedHandoffCount]] as const)
      .map(([label, done = 0]) => [label, `${done}/${progress?.sceneCount ?? 0}`, !progress?.sceneCount ? 'open' : done >= progress.sceneCount ? 'ready' : done > 0 ? 'open' : 'missing']),
  ];
  return <>
    <section className="spirit-chapter-head spirit-chapter-paper-head paper-list">
      <div className="spirit-chapter-head__title">
        <Typography.Title heading={4} className="spirit-serif-heading" style={{ margin: 0 }}>
          第 {chapter.orderIndex} 章 · {chapter.title.replace(/^第\s*\d+\s*章\s*/, '')}
        </Typography.Title>
        <div className="spirit-writing-progress paper-meta-row paper-list--rows" aria-label="章节写作进度">
          {rows.map(([label, value, tone]) => <span key={label} className={`spirit-writing-progress__item is-${tone} paper-list--rows paper-card paper-card--inset paper-card--flat paper-section-title`}><span>{label}</span><b>{value}</b></span>)}
        </div>
      </div>
      <Space wrap className="spirit-chapter-tools">
        <Button size="small" theme="borderless" onClick={onEdit}>编辑元信息</Button>
        <Popconfirm title="确认删除这个章节？" content="章节会被软删除，并从当前列表移除。" onConfirm={onDelete}>
          <Button size="small" type="danger" theme="borderless">删除</Button>
        </Popconfirm>
      </Space>
    </section>
    <div role="tablist" aria-label="章节详情" className="spirit-chapter-tabs paper-meta-row paper-list--fields">
      {([['flow', '写作流'], ['body', '章节正文'], ['summaries', '章节摘要'], ['versions', '版本记录'], ['overview', '概览']] as const)
        .map(([key, label]) => <button key={key} id={`chapter-tab-${key}`} role="tab" aria-selected={tab === key}
          aria-controls={`chapter-panel-${key}`} className="spirit-underline-tab paper-section-title" onClick={() => onTabChange(key)}>{label}</button>)}
    </div>
  </>;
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
  return <span className="spirit-progress-legend__item paper-list--fields"><span className={`spirit-progress-dot is-${state}`} />{label}</span>;
}
