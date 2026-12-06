import type { Scene } from '../scenes/types';
import type { Chapter, VolumeLite } from './types';
import type { SceneProgress } from './writingModels';

export type ChapterGroup = { volumeId: string | null; title: string; chapters: Chapter[]; withCurrent: number; blocked: number };
export type ProgressDot = 'full' | 'partial' | 'missing' | 'none';

export function groupChaptersByVolume(chapters: Chapter[], volumes: VolumeLite[], progress: Record<string, SceneProgress | undefined>): ChapterGroup[] {
  const sortedVolumes = [...volumes].sort((a, b) => a.orderIndex - b.orderIndex || a.title.localeCompare(b.title, 'zh-CN'));
  const volumeIds = new Set(sortedVolumes.map((volume) => volume.id));
  const chaptersByVolume = new Map<string, Chapter[]>();
  const unassigned: Chapter[] = [];

  for (const chapter of chapters) {
    const volumeId = chapter.volumeId ?? null;
    if (volumeId && volumeIds.has(volumeId)) {
      chaptersByVolume.set(volumeId, [...(chaptersByVolume.get(volumeId) ?? []), chapter]);
    } else {
      unassigned.push(chapter);
    }
  }

  const makeGroup = (volumeId: string | null, title: string, items: Chapter[]): ChapterGroup => {
    const sortedChapters = [...items].sort((a, b) => a.orderIndex - b.orderIndex || a.title.localeCompare(b.title, 'zh-CN'));
    return {
      volumeId,
      title,
      chapters: sortedChapters,
      withCurrent: sortedChapters.filter((chapter) => Boolean(chapter.currentVersionId)).length,
      blocked: sortedChapters.reduce((count, chapter) => count + (progress[chapter.id]?.hardBlockers.length ? 1 : 0), 0),
    };
  };

  const groups = sortedVolumes
    .map((volume) => makeGroup(volume.id, volume.title, chaptersByVolume.get(volume.id) ?? []))
    .filter((group) => group.chapters.length > 0);
  if (unassigned.length > 0) groups.push(makeGroup(null, '未分卷', unassigned));
  return groups;
}

function dotFor(count: number, total: number): ProgressDot {
  if (total === 0) return 'none';
  if (count >= total) return 'full';
  if (count > 0) return 'partial';
  return 'missing';
}

export function chapterProgressDots(chapter: Chapter, progress?: SceneProgress): [ProgressDot, ProgressDot, ProgressDot, ProgressDot] {
  const currentBody: ProgressDot = chapter.currentVersionId ? 'full' : 'none';
  if (!progress) return ['none', 'none', 'none', currentBody];
  return [
    dotFor(progress.currentVersionCount, progress.sceneCount),
    dotFor(progress.confirmedSummaryCount, progress.sceneCount),
    dotFor(progress.confirmedHandoffCount, progress.sceneCount),
    currentBody,
  ];
}

export function matchChapterQuery(chapter: Chapter, query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  if (/^\d+$/.test(trimmed)) {
    const numericQuery = Number(trimmed);
    const titleNumbers = [...`${chapter.title} ${chapter.plannedTitle ?? ''}`.matchAll(/\d+/g)].map((match) => Number(match[0]));
    return numericQuery === chapter.orderIndex || titleNumbers.includes(numericQuery);
  }
  return chapter.title.includes(trimmed) || (chapter.plannedTitle?.includes(trimmed) ?? false);
}

export function matchProjectSceneQuery(scene: Scene, chapter: Chapter | undefined, query: string): boolean {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return true;
  const fields = [
    scene.title,
    scene.goal,
    scene.storyTimeLabel,
    `#${scene.orderIndex}`,
    chapter?.title,
    chapter?.plannedTitle,
    chapter ? `第${chapter.orderIndex}章` : undefined,
    chapter ? `第 ${chapter.orderIndex} 章` : undefined,
  ];
  return fields.some((value) => value?.toLowerCase().includes(trimmed));
}

export function sortProjectScenes(scenes: Scene[], chapters: Chapter[]): Scene[] {
  const chapterOrder = new Map(chapters.map((chapter, index) => [chapter.id, { orderIndex: chapter.orderIndex, index }]));
  return [...scenes].sort((a, b) => {
    const ca = chapterOrder.get(a.chapterId);
    const cb = chapterOrder.get(b.chapterId);
    const chapterDiff = (ca?.orderIndex ?? Number.MAX_SAFE_INTEGER) - (cb?.orderIndex ?? Number.MAX_SAFE_INTEGER);
    if (chapterDiff !== 0) return chapterDiff;
    const indexDiff = (ca?.index ?? Number.MAX_SAFE_INTEGER) - (cb?.index ?? Number.MAX_SAFE_INTEGER);
    if (indexDiff !== 0) return indexDiff;
    return a.orderIndex - b.orderIndex || (a.title ?? '').localeCompare(b.title ?? '', 'zh-CN');
  });
}

export function sceneIndexStatusLabel(status: string): string {
  return ({ planned: '计划中', writing: '写作中', reviewing: '审阅中', done: '已收束' } as Record<string, string>)[status] ?? status;
}
