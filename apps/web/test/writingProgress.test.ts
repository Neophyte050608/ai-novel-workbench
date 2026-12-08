import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildSceneProgress, buildSceneProgressFromSummary, filterScenes, nextSuggestions, normalizeChapterInput, normalizeSummaryInput, resourceInitialValues } from '../src/features/chapters/writingModels';
import type { Chapter } from '../src/features/chapters/types';
import type { Scene, SceneProfile, SceneHandoff } from '../src/features/chapters/sceneTypes';
import { sceneResourceInput } from '../src/features/chapters/sceneResourceInputModel';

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

test('batch progress matches detailed blockers, warnings and counts for every readiness combination', () => {
  for (const currentVersionId of [null, 'v']) for (const valid of [false, true])
    for (const summary of [false, true]) for (const handoff of [false, true]) for (const chapterSummary of [false, true]) {
      const itemScene = { ...scene, title: null, currentVersionId };
      const known = {
        scene: itemScene, currentVersion: valid ? { id: 'v' } : null,
        latestSummary: summary ? { id: 'summary' } : null, latestHandoff: handoff ? { id: 'handoff' } : null,
      } as SceneProfile;
      const detail = buildSceneProgress([itemScene], { s: known }, chapterSummary);
      const batch = buildSceneProgressFromSummary({
        chapterId: 'c', hasConfirmedSummary: chapterSummary, sceneCount: 1,
        currentVersionCount: detail.currentVersionCount, confirmedSummaryCount: detail.confirmedSummaryCount,
        confirmedHandoffCount: detail.confirmedHandoffCount,
        scenes: [{ id: 's', title: null, orderIndex: 0, currentVersionId, hasValidCurrentVersion: Boolean(currentVersionId && valid), hasConfirmedSummary: summary, hasConfirmedHandoff: handoff }],
      });
      assert.deepEqual(batch, { ...detail, scenes: [], profiles: {} });
    }
  assert.deepEqual(buildSceneProgressFromSummary({
    chapterId: 'empty', hasConfirmedSummary: false, sceneCount: 0, currentVersionCount: 0,
    confirmedSummaryCount: 0, confirmedHandoffCount: 0, scenes: [],
  }), buildSceneProgress([], {}, false));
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
  const source = readFileSync(new URL('../src/features/chapters/ChapterWorkspace.tsx', import.meta.url), 'utf8');
  const lineCount = source.split('\n').length;
  assert.ok(lineCount <= 850, `ChapterWorkspace should stay below 850 lines, got ${lineCount}`);
  assert.match(source, /ChapterBodyEditorPane/);
  assert.match(readFileSync(new URL('../src/features/chapters/ChapterBodyEditorPane.tsx', import.meta.url), 'utf8'), /ChapterBodyPanel/);
  assert.match(source, /ChapterFlowPanel|WritingFlowPanel/);
  assert.match(source, /ChapterSummaryPanel/);
  assert.match(source, /ChapterVersionPanel/);
});

test('scene resource inputs preserve untouched structured values and explicitly clear edits', () => {
  const item = { id: 'h', readerKnows: ['见到灯'], actualChanges: { name: '失名' },
    openQuestions: '["这是一段原始字符串"]', promisesOpened: ['灯的来历'], riskNotes: ['旧风险'] } as SceneHandoff;
  const editing = { mode: 'edit' as const, kind: 'handoff' as const, sceneId: 's', item };
  const values = resourceInitialValues(editing);
  assert.deepEqual(sceneResourceInput(editing, { ...values, riskNotesText: '' }), {
    readerKnows: item.readerKnows, actualChanges: item.actualChanges, openQuestions: item.openQuestions,
    promisesOpened: item.promisesOpened, riskNotes: null,
  });
});

test('scene resource Select clearing sends null instead of silently restoring defaults', () => {
  const item = { id: 'h', sceneVersionId: 'v', nextSceneId: 'next' } as SceneHandoff;
  const editing = { mode: 'edit' as const, kind: 'handoff' as const, sceneId: 's', item };
  const values = resourceInitialValues(editing);
  assert.deepEqual(sceneResourceInput(editing, { ...values, sceneVersionId: undefined, nextSceneId: undefined }), {
    sceneVersionId: null, nextSceneId: null,
  });
  assert.deepEqual(sceneResourceInput({ mode: 'create', kind: 'handoff', sceneId: 's' }, { sceneVersionId: undefined }, 'v'), { sceneVersionId: null, createdBy: 'user' });
});
