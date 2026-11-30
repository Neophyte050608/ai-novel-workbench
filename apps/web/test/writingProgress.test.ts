import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildSceneProgress, filterScenes, nextSuggestions, normalizeChapterInput, normalizeSummaryInput, resourceInitialValues } from '../src/features/chapters/writingModels';
import type { Chapter } from '../src/features/chapters/types';
import type { Scene, SceneProfile } from '../src/features/scenes/types';

const scene: Scene = { id: 's', projectId: 'p', chapterId: 'c', title: 'Scene', status: 'planned', orderIndex: 0, createdAt: '', updatedAt: '', currentVersionId: 'v' };
const chapter = { id: 'c', projectId: 'p' } as Chapter;

test('unknown profile is neither a missing-body blocker nor a missing canon warning', () => {
  const progress = buildSceneProgress([scene], {}, true);
  assert.deepEqual(progress.unknownSceneIds, ['s']);
  assert.deepEqual(progress.hardBlockers, []);
  assert.deepEqual(progress.softWarnings, []);
  assert.deepEqual(filterScenes([scene], {}, 'no-body'), []);
  assert.deepEqual(filterScenes([scene], {}, 'no-summary'), []);
  assert.deepEqual(nextSuggestions(chapter, undefined, progress), []);
});

test('known invalid current version remains a hard blocker, confirmed assets count independently', () => {
  const known = { scene, currentVersion: null, latestSummary: { id: 'summary' }, latestHandoff: { id: 'handoff' } } as SceneProfile;
  const progress = buildSceneProgress([scene], { s: known }, true);
  assert.deepEqual(progress.unknownSceneIds, []);
  assert.deepEqual(progress.hardBlockers.map(issue => issue.key), ['s:invalid-version']);
  assert.equal(progress.confirmedSummaryCount, 1);
  assert.equal(progress.confirmedHandoffCount, 1);
  assert.deepEqual(filterScenes([scene], { s: known }, 'blocked'), [scene]);
});

test('empty scene collection is a real blocker, not unknown', () => {
  const progress = buildSceneProgress([], {}, true);
  assert.deepEqual(progress.unknownSceneIds, []);
  assert.equal(progress.hardBlockers[0].key, 'no-scenes');
});

test('conversion preserves clearing semantics without promoting summaries to canon', () => {
  assert.deepEqual(normalizeChapterInput({ title: '  title  ', goal: ' ', orderIndex: 0 }, false), { title: 'title', plannedTitle: undefined, goal: null, orderIndex: 0, status: undefined });
  assert.equal('goal' in normalizeChapterInput({ title: 'title', goal: ' ' }, true), false);
  const input = normalizeSummaryInput({ summary: ' text ', keyEventsText: 'free form' });
  assert.equal(input.summary, 'text');
  assert.equal(input.keyEvents, 'free form');
  assert.equal('canonStatus' in input, false);
  assert.deepEqual(resourceInitialValues({ mode: 'create', kind: 'summary', sceneId: 'original' }, 'original-version'), { sceneVersionId: 'original-version' });
});

test('keeps ChapterWorkspace focused as a composition container', () => {
  const source = readFileSync('/Users/bytedance/bits/My/ai-novel-workbench/apps/web/src/features/chapters/ChapterWorkspace.tsx', 'utf8');
  const lineCount = source.split('\n').length;
  assert.ok(lineCount <= 850, `ChapterWorkspace should stay below 850 lines, got ${lineCount}`);
  assert.match(source, /ChapterBodyPanel/);
  assert.match(source, /ChapterFlowPanel|WritingFlowPanel/);
  assert.match(source, /ChapterSummaryPanel/);
  assert.match(source, /ChapterVersionPanel/);
});
