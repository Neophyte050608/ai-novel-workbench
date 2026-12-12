import './setupDom.ts';
import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import React, { type ComponentProps } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { buildSceneProgress, buildSceneProgressFromSummary, filterScenes, nextSuggestions, normalizeChapterInput, normalizeSummaryInput, resourceInitialValues } from '../src/features/chapters/writingModels';
import type { Chapter } from '../src/features/chapters/types';
import type { Scene, SceneProfile, SceneHandoff } from '../src/features/chapters/sceneTypes';
import { sceneResourceInput } from '../src/features/chapters/sceneResourceInputModel';

const scene: Scene = { id: 's', projectId: 'p', chapterId: 'c', title: 'Scene', status: 'planned', orderIndex: 0, createdAt: '', updatedAt: '', currentVersionId: 'v' };
const chapter = { id: 'c', projectId: 'p' } as Chapter;

// Keep the real flow/card/lantern components; adapt Vite assets and Semi's
// CommonJS dependencies to the same Node loader used by workspace UI tests.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@douyinfe/semi-illustrations') return { url: 'data:text/javascript,export const IllustrationNoContent = () => null, IllustrationNoContentDark = () => null;', shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    if (/\.(png|jpg|webp)$/.test(url)) return { format: 'module', source: 'export default "test-image";', shortCircuit: true };
    if (url.startsWith('file:') && (url.endsWith('.js') || url.endsWith('.cjs'))) {
      let source = readFileSync(new URL(url), 'utf8');
      if (url.endsWith('/utils/date-fns-extra.js')) source = source.replace(/import \{.*?\} from 'date-fns-tz';/, "import tz from 'date-fns-tz'; const { toDate, format: dateFnsFormat, utcToZonedTime: dateFnsUtcToZonedTime, zonedTimeToUtc: dateFnsZonedTimeToUtc } = tz;");
      if (url.endsWith('/form/utils.js')) source = source.replace("import AsyncValidator from 'async-validator';", "import AsyncValidatorModule from 'async-validator'; const AsyncValidator = AsyncValidatorModule.default ?? AsyncValidatorModule;");
      return { format: /(^|\n)\s*(?:import\s|export\s)/.test(source) ? 'module' : 'commonjs', source, shortCircuit: true };
    }
    const result = nextLoad(url, context);
    if (new URL(url).pathname.endsWith('/shared/api/client.ts')) return { ...result, source: String(result.source).replace('import.meta.env.VITE_API_BASE', 'undefined') };
    return result;
  },
});
Object.assign(globalThis, { React });
const canvas = mock.method(window.HTMLCanvasElement.prototype, 'getContext', () => ({ fillRect() {} }));
const { WritingFlowPanel } = await import('../src/features/chapters/ChapterFlowPanel');
canvas.mock.restore();
hooks.deregister();
afterEach(cleanup);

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
    for (const summary of [false, true]) for (const handoff of [false, true]) for (const chapterSummary of [false, true])
      for (const summaryStale of [undefined, false, true]) for (const handoffStale of [undefined, false, true])
        for (const chapterSummaryStale of [undefined, false, true]) {
      const itemScene = { ...scene, title: null, currentVersionId };
      const known = {
        scene: itemScene, currentVersion: valid ? { id: 'v' } : null,
        latestSummary: summary ? { id: 'summary' } : null, latestHandoff: handoff ? { id: 'handoff' } : null,
        summaryStale, handoffStale,
      } as SceneProfile;
      const detail = buildSceneProgress([itemScene], { s: known }, chapterSummary, chapterSummaryStale);
      const batch = buildSceneProgressFromSummary({
        chapterId: 'c', hasConfirmedSummary: chapterSummary, isSummaryStale: chapterSummaryStale, sceneCount: 1,
        currentVersionCount: detail.currentVersionCount, confirmedSummaryCount: detail.confirmedSummaryCount,
        confirmedHandoffCount: detail.confirmedHandoffCount,
        scenes: [{ id: 's', title: null, orderIndex: 0, currentVersionId, hasValidCurrentVersion: Boolean(currentVersionId && valid), hasConfirmedSummary: summary, hasConfirmedHandoff: handoff, isSummaryStale: summaryStale, isHandoffStale: handoffStale }],
      });
      assert.deepEqual(batch, { ...detail, scenes: [], profiles: {} });
      assert.equal(new Set(detail.softWarnings.map(issue => issue.key)).size, detail.softWarnings.length);
    }
  assert.deepEqual(buildSceneProgressFromSummary({
    chapterId: 'empty', hasConfirmedSummary: false, sceneCount: 0, currentVersionCount: 0,
    confirmedSummaryCount: 0, confirmedHandoffCount: 0, scenes: [],
  }), buildSceneProgress([], {}, false));
});

test('stale confirmed scene and chapter records warn at their own targets without losing counts or canon', () => {
  const known = {
    scene, currentVersion: { id: 'v' }, latestSummary: { id: 'summary', canonStatus: 'confirmed' },
    latestHandoff: { id: 'handoff', canonStatus: 'confirmed' }, summaryStale: true, handoffStale: true,
  } as SceneProfile;
  const batchItem = {
    chapterId: 'c', hasConfirmedSummary: true, isSummaryStale: true, sceneCount: 1,
    currentVersionCount: 1, confirmedSummaryCount: 1, confirmedHandoffCount: 1,
    scenes: [{ id: 's', title: 'Scene', orderIndex: 0, currentVersionId: 'v', hasValidCurrentVersion: true,
      hasConfirmedSummary: true, hasConfirmedHandoff: true, isSummaryStale: true, isHandoffStale: true }],
  };
  const before = JSON.stringify({ known, batchItem });
  for (const progress of [buildSceneProgress([scene], { s: known }, true, true), buildSceneProgressFromSummary(batchItem)]) {
    assert.deepEqual(progress.softWarnings, [
      { key: 's:summary-stale', sceneId: 's', target: 'summary', message: '#0 Scene：摘要落后于当前正文' },
      { key: 's:handoff-stale', sceneId: 's', target: 'handoff', message: '#0 Scene：交接落后于当前正文' },
      { key: 'chapter-summary-stale', target: 'summaries', message: '本章摘要落后于当前正文' },
    ]);
    assert.deepEqual(progress.hardBlockers, []);
    assert.equal(progress.currentVersionCount, 1);
    assert.equal(progress.confirmedSummaryCount, 1);
    assert.equal(progress.confirmedHandoffCount, 1);
  }
  assert.equal(JSON.stringify({ known, batchItem }), before);
  for (const filter of ['blocked', 'no-body', 'no-summary', 'no-handoff'] as const) assert.deepEqual(filterScenes([scene], { s: known }, filter), []);
  assert.deepEqual(filterScenes([scene], { s: known }, 'all'), [scene]);
});

test('stale warnings preserve input order and missing-record warnings without duplicate keys', () => {
  const missing = { ...scene, id: 'missing', title: null, orderIndex: 3, currentVersionId: null };
  const known = {
    scene, currentVersion: { id: 'v' }, latestSummary: { id: 'summary' }, latestHandoff: null,
    summaryStale: true, handoffStale: true,
  } as SceneProfile;
  const absent = { scene: missing, summaryStale: true, handoffStale: true } as SceneProfile;
  const detail = buildSceneProgress([missing, scene], { missing: absent, s: known }, false, true);
  const batch = buildSceneProgressFromSummary({
    chapterId: 'c', hasConfirmedSummary: false, isSummaryStale: true, sceneCount: 2,
    currentVersionCount: 1, confirmedSummaryCount: 1, confirmedHandoffCount: 0,
    scenes: [
      { id: 'missing', title: null, orderIndex: 3, currentVersionId: null, hasValidCurrentVersion: false, hasConfirmedSummary: false, hasConfirmedHandoff: false, isSummaryStale: true, isHandoffStale: true },
      { id: 's', title: 'Scene', orderIndex: 0, currentVersionId: 'v', hasValidCurrentVersion: true, hasConfirmedSummary: true, hasConfirmedHandoff: false, isSummaryStale: true, isHandoffStale: true },
    ],
  });
  for (const progress of [detail, batch]) {
    assert.deepEqual(progress.softWarnings, [
      { key: 'missing:summary', sceneId: 'missing', target: 'summary', message: '#3 未命名场景：摘要未 confirmed' },
      { key: 'missing:handoff', sceneId: 'missing', target: 'handoff', message: '#3 未命名场景：缺少交接' },
      { key: 's:handoff', sceneId: 's', target: 'handoff', message: '#0 Scene：缺少交接' },
      { key: 's:summary-stale', sceneId: 's', target: 'summary', message: '#0 Scene：摘要落后于当前正文' },
      { key: 'chapter-summary', target: 'summaries', message: '本章还没有已确认章节摘要' },
    ]);
    assert.deepEqual(progress.hardBlockers, [
      { key: 'missing:missing-version', sceneId: 'missing', target: 'version', message: '#3 未命名场景：缺少当前正文' },
    ]);
  }
  assert.deepEqual(batch, { ...detail, scenes: [], profiles: {} });
});

test('omitted or false stale flags keep legacy behavior with and without confirmed records', () => {
  for (const stale of [undefined, false]) for (const present of [false, true]) {
    const known = { scene, currentVersion: { id: 'v' }, latestSummary: present ? { id: 'summary' } : null,
      latestHandoff: present ? { id: 'handoff' } : null, summaryStale: stale, handoffStale: stale } as SceneProfile;
    const detail = buildSceneProgress([scene], { s: known }, present, stale);
    const batch = buildSceneProgressFromSummary({
      chapterId: 'c', hasConfirmedSummary: present, isSummaryStale: stale, sceneCount: 1,
      currentVersionCount: 1, confirmedSummaryCount: Number(present), confirmedHandoffCount: Number(present),
      scenes: [{ id: 's', title: 'Scene', orderIndex: 0, currentVersionId: 'v', hasValidCurrentVersion: true,
        hasConfirmedSummary: present, hasConfirmedHandoff: present, isSummaryStale: stale, isHandoffStale: stale }],
    });
    for (const progress of [detail, batch]) assert.deepEqual(progress.softWarnings.map(issue => issue.key), present ? [] : ['s:summary', 's:handoff', 'chapter-summary']);
  }
  assert.deepEqual(buildSceneProgress([scene], {}, true, true).softWarnings, [
    { key: 'chapter-summary-stale', target: 'summaries', message: '本章摘要落后于当前正文' },
  ]);
});

function flowProps(item: Scene, profile?: SceneProfile): ComponentProps<typeof WritingFlowPanel> {
  return {
    loading: false, scenes: [item], allScenes: [item], profiles: { [item.id]: profile },
    selectedScene: item, selectedSceneProfile: profile, sceneTab: 'plan', setSceneTab: () => {},
    sceneFilter: 'all', setSceneFilter: () => {}, plans: [], versions: [], summaries: [], handoffs: [],
    onSelectScene: () => {}, onCreateScene: () => {}, onEditScene: () => {}, onDeleteScene: () => {},
    onCreateResource: () => {}, onEditResource: () => {}, onDeleteResource: () => {},
    onActivateResource: () => {}, onLifecycle: () => {},
  };
}

test('SceneCard renders each stale lantern as draft and keeps selection and click behavior', () => {
  for (const flags of [
    { summaryStale: true, handoffStale: false, labels: ['摘要待更新', '交接'], states: ['draft', 'canon'] },
    { summaryStale: false, handoffStale: true, labels: ['摘要', '交接待更新'], states: ['canon', 'draft'] },
    { summaryStale: true, handoffStale: true, labels: ['摘要待更新', '交接待更新'], states: ['draft', 'draft'] },
  ]) {
    const profile = { scene, currentVersion: { id: 'v' }, latestSummary: { id: 'summary', canonStatus: 'confirmed' },
      latestHandoff: { id: 'handoff', canonStatus: 'confirmed' }, ...flags } as SceneProfile;
    const selected: string[] = [];
    render(React.createElement(WritingFlowPanel, { ...flowProps(scene, profile), onSelectScene: id => selected.push(id) }));
    const card = screen.getByRole('button', { name: '#0 Scene' });
    assert.ok(card.classList.contains('is-draft'));
    assert.ok(!card.classList.contains('is-canon'));
    assert.ok(card.classList.contains('is-active'));
    flags.labels.forEach((label, index) => assert.ok(within(card).getByText(label).closest('.spirit-lantern')?.classList.contains(`spirit-lantern--${flags.states[index]}`)));
    fireEvent.click(card);
    assert.deepEqual(selected, ['s']);
    assert.equal(profile.latestSummary?.canonStatus, 'confirmed');
    assert.equal(profile.latestHandoff?.canonStatus, 'confirmed');
    cleanup();
  }
});

test('SceneCard preserves unknown, missing body and missing record priority for optional stale flags', () => {
  const records = { latestSummary: { id: 'summary' }, latestHandoff: { id: 'handoff' } };
  for (const fixture of [
    { profile: undefined, item: scene, status: 'is-draft', labels: ['正文未知', '缺摘要', '缺交接'], states: ['draft', 'draft', 'draft'] },
    { profile: { scene, currentVersion: { id: 'v' }, ...records }, item: scene, status: 'is-canon', labels: ['正文', '摘要', '交接'], states: ['canon', 'canon', 'canon'] },
    { profile: { scene, currentVersion: { id: 'v' }, ...records, summaryStale: false, handoffStale: false }, item: scene, status: 'is-canon', labels: ['正文', '摘要', '交接'], states: ['canon', 'canon', 'canon'] },
    { profile: { scene, currentVersion: null, ...records, summaryStale: true, handoffStale: true }, item: scene, status: 'is-blocked', labels: ['缺正文', '摘要待更新', '交接待更新'], states: ['blocked', 'draft', 'draft'] },
    { profile: { scene, currentVersion: { id: 'v' }, ...records, summaryStale: true, handoffStale: true }, item: { ...scene, currentVersionId: null }, status: 'is-blocked', labels: ['缺正文', '摘要待更新', '交接待更新'], states: ['blocked', 'draft', 'draft'] },
    { profile: { scene, currentVersion: { id: 'v' }, summaryStale: true, handoffStale: true }, item: scene, status: 'is-draft', labels: ['正文', '缺摘要', '缺交接'], states: ['canon', 'draft', 'draft'] },
  ]) {
    render(React.createElement(WritingFlowPanel, flowProps(fixture.item, fixture.profile as SceneProfile | undefined)));
    const card = screen.getByRole('button', { name: '#0 Scene' });
    assert.ok(card.classList.contains(fixture.status));
    fixture.labels.forEach((label, index) => assert.ok(within(card).getByText(label).closest('.spirit-lantern')?.classList.contains(`spirit-lantern--${fixture.states[index]}`)));
    cleanup();
  }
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
