import test from 'node:test';
import assert from 'node:assert/strict';
import type { Chapter } from '../src/features/chapters/types';
import type { SceneProgress } from '../src/features/chapters/writingModels';
import { chapterProgressDots, groupChaptersByVolume, matchChapterQuery } from '../src/features/chapters/chapterNavigatorModel';

const baseChapter = (id: string, orderIndex: number, volumeId?: string | null): Chapter => ({
  id,
  projectId: 'novel',
  title: `第${orderIndex}章 云中灯`,
  orderIndex,
  volumeId,
  status: 'draft',
  createdAt: '',
  updatedAt: '',
});

const progress = (overrides: Partial<SceneProgress>): SceneProgress => ({
  scenes: [],
  profiles: {},
  sceneCount: 0,
  currentVersionCount: 0,
  confirmedSummaryCount: 0,
  confirmedHandoffCount: 0,
  unknownSceneIds: [],
  hardBlockers: [],
  softWarnings: [],
  ...overrides,
});

test('groups chapters by sorted volumes and puts unassigned or unknown volumes last', () => {
  const chapters = [
    baseChapter('c5', 5, 'missing'),
    baseChapter('c2', 2, 'v2'),
    baseChapter('c1', 1, 'v1'),
    baseChapter('c4', 4, null),
    { ...baseChapter('c3', 3, 'v2'), currentVersionId: 'version-c3' },
  ];
  const groups = groupChaptersByVolume(chapters, [
    { id: 'v2', title: '下卷', orderIndex: 2 },
    { id: 'v1', title: '上卷', orderIndex: 1 },
  ], {
    c1: progress({ sceneCount: 1, hardBlockers: [{ key: 'b', message: 'blocked', target: 'flow' }] }),
    c2: progress({ sceneCount: 2, currentVersionCount: 1 }),
    c3: progress({ sceneCount: 1, currentVersionCount: 1 }),
  });

  assert.deepEqual(groups.map((group) => group.title), ['上卷', '下卷', '未分卷']);
  assert.deepEqual(groups.map((group) => group.chapters.map((chapter) => chapter.id)), [['c1'], ['c2', 'c3'], ['c4', 'c5']]);
  assert.equal(groups[0].blocked, 1);
  assert.equal(groups[1].withCurrent, 1);
  assert.equal(groups[2].volumeId, null);
});

test('withCurrent only counts chapters with current chapter versions, not scene current versions', () => {
  const chapters = [
    baseChapter('scene-only', 1, 'v1'),
    { ...baseChapter('chapter-current', 2, 'v1'), currentVersionId: 'chapter-version' },
  ];
  const groups = groupChaptersByVolume(chapters, [{ id: 'v1', title: '正卷', orderIndex: 1 }], {
    'scene-only': progress({ sceneCount: 3, currentVersionCount: 3 }),
    'chapter-current': progress({ sceneCount: 2, currentVersionCount: 0 }),
  });

  assert.equal(groups[0].withCurrent, 1);
});

test('computes four progress dots for zero, partial, complete, and missing progress', () => {
  assert.deepEqual(chapterProgressDots({ ...baseChapter('empty', 1), currentVersionId: 'version' }, progress({ sceneCount: 0 })), ['none', 'none', 'none', 'full']);
  assert.deepEqual(chapterProgressDots(baseChapter('partial', 2), progress({ sceneCount: 4, currentVersionCount: 2, confirmedSummaryCount: 0, confirmedHandoffCount: 4 })), ['partial', 'missing', 'full', 'none']);
  assert.deepEqual(chapterProgressDots({ ...baseChapter('full', 3), currentVersionId: 'version' }, progress({ sceneCount: 3, currentVersionCount: 3, confirmedSummaryCount: 3, confirmedHandoffCount: 3 })), ['full', 'full', 'full', 'full']);
  assert.deepEqual(chapterProgressDots(baseChapter('unknown', 4), undefined), ['none', 'none', 'none', 'none']);
});

test('matches numeric queries by stored order number and explicit title number', () => {
  const chapter = { ...baseChapter('c47', 46), title: '第47章 云中灯', plannedTitle: '云中灯' };
  assert.equal(matchChapterQuery(chapter, '47'), true);
  assert.equal(matchChapterQuery(chapter, '047'), true);
  assert.equal(matchChapterQuery(chapter, '46'), true);
  assert.equal(matchChapterQuery(chapter, '4'), false);
  assert.equal(matchChapterQuery(chapter, '云中'), true);
  assert.equal(matchChapterQuery(chapter, '不存在'), false);
  assert.equal(matchChapterQuery(chapter, '   '), true);
});

test('numeric lookup does not include or scroll toward the preceding chapter', () => {
  const chapters = [baseChapter('c3', 3), baseChapter('c4', 4), baseChapter('c5', 5)];
  assert.deepEqual(chapters.filter(chapter => matchChapterQuery(chapter, '4')).map(chapter => chapter.id), ['c4']);
  assert.equal(chapters.find(chapter => matchChapterQuery(chapter, '004'))?.id, 'c4');
  assert.equal(matchChapterQuery({ ...baseChapter('untitled-number', 3), title: '云中灯' }, '4'), false);
});
