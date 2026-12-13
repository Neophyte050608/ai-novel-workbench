import './setupDom.ts';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import test, { afterEach, mock } from 'node:test';
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from './queryTestUtils';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../src/shared/query/keys';
import type { SceneProfile } from '../src/features/chapters/sceneTypes';
import type { Chapter, ChapterProfile } from '../src/features/chapters/types';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';
import type { ChapterSceneAiDialogProps } from '../src/features/chapters/ChapterSceneAiDialog';
import type { ChapterChapterAiDialogProps } from '../src/features/chapters/ChapterChapterAiDialog';
import type { ChapterSceneBodyRecapDialogProps } from '../src/features/chapters/ChapterSceneBodyRecapDialog';

// Node does not apply Vite's stylesheet handling or import.meta.env transform.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@douyinfe/semi-illustrations') {
      return { url: 'data:text/javascript,export const IllustrationNoContent = () => null, IllustrationNoContentDark = () => null;', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    if (/\.(png|jpg|webp)$/.test(url)) return { format: 'module', source: 'export default "test-image";', shortCircuit: true };
    // Node 24 validates chained synchronous load hooks before accepting the
    // null source used by its CommonJS loader. Return bytes for those modules.
    if (url.startsWith('file:') && (url.endsWith('.js') || url.endsWith('.cjs'))) {
      const file = new URL(url);
      const raw = readFileSync(file, 'utf8');
      const source = file.pathname.endsWith('/utils/date-fns-extra.js')
        ? raw.replace(/import \{.*?\} from 'date-fns-tz';/, `import tz from 'date-fns-tz';
const { toDate, format: dateFnsFormat, utcToZonedTime: dateFnsUtcToZonedTime, zonedTimeToUtc: dateFnsZonedTimeToUtc } = tz;`) : raw;
      const format = /(^|\n)\s*(?:import\s|export\s)/.test(source) ? 'module' : 'commonjs';
      return { format, source: file.pathname.endsWith('/form/utils.js') ? source.replace("import AsyncValidator from 'async-validator';", "import AsyncValidatorModule from 'async-validator'; const AsyncValidator = AsyncValidatorModule.default ?? AsyncValidatorModule;") : source, shortCircuit: true };
    }
    const result = nextLoad(url, context);
    if (url.endsWith('/chapters/ChapterNavigator.tsx')) return { ...result, source: String(result.source)
      .replace(/const\s*\[query,\s*setQuery\]/, 'globalThis.__t06NavigatorRenders = (globalThis.__t06NavigatorRenders ?? 0) + 1; const [query, setQuery]') };
    if (url.endsWith('/chapters/ChapterWorkspace.tsx')) return { ...result, source: String(result.source)
      .replace(/const initialLocation\s*=/, 'globalThis.__t06WorkspaceRenders = (globalThis.__t06WorkspaceRenders ?? 0) + 1; const initialLocation =') };
    if (url.endsWith('/chapters/ChapterFlowPanel.tsx')) return { ...result, source: String(result.source)
      .replace(/(function WritingFlowPanel\d*\([\s\S]*?\)\s*\{)/, '$1 globalThis.__t06FlowRenders = (globalThis.__t06FlowRenders ?? 0) + 1;') };
    if (url.endsWith('/chapters/ChapterContextPanel.tsx')) return { ...result, source: String(result.source)
      .replace(/const next\s*=\s*nextSuggestions/, 'globalThis.__t06ContextRenders = (globalThis.__t06ContextRenders ?? 0) + 1; const next = nextSuggestions') };
    if (url.endsWith('/utils/date-fns-extra.js')) {
      return { ...result, source: String(result.source).replace(/import \{.*?\} from 'date-fns-tz';/, `import tz from 'date-fns-tz';
const { toDate, format: dateFnsFormat, utcToZonedTime: dateFnsUtcToZonedTime, zonedTimeToUtc: dateFnsZonedTimeToUtc } = tz;`) };
    }
    if (!new URL(url).pathname.endsWith('/shared/api/client.ts')) return result;
    return { ...result, source: String(result.source).replace('import.meta.env.VITE_API_BASE', 'undefined') };
  },
});
Object.assign(window, {
  requestAnimationFrame: (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 0),
  cancelAnimationFrame: (id: number) => window.clearTimeout(id),
});
Object.assign(window.Range.prototype, {
  getBoundingClientRect: () => new window.DOMRect(),
  getClientRects: () => [],
});
Object.assign(globalThis, {
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame,
  getComputedStyle: window.getComputedStyle.bind(window),
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  EventSource: class { addEventListener() {} close() {} },
  React,
});
const canvas = mock.method(window.HTMLCanvasElement.prototype, 'getContext', () => ({ fillRect() {} }));
const { ChapterWorkspace } = await import('../src/features/chapters/ChapterWorkspace');
const { WritingFlowPanel } = await import('../src/features/chapters/ChapterFlowPanel');
const { ChapterSummaryPanel } = await import('../src/features/chapters/ChapterSummaryPanel');
const { ChapterNavigator } = await import('../src/features/chapters/ChapterNavigator');
const { ChapterSceneAiDialog } = await import('../src/features/chapters/ChapterSceneAiDialog');
const { ChapterChapterAiDialog } = await import('../src/features/chapters/ChapterChapterAiDialog');
const { ChapterSceneBodyRecapDialog } = await import('../src/features/chapters/ChapterSceneBodyRecapDialog');
const { useProjectNavigation } = await import('../src/features/projects/workspace/useProjectNavigation');
const { useChapterSceneResources } = await import('../src/features/chapters/hooks/useChapterSceneResources');
const { useChapterWorkspaceReads } = await import('../src/features/chapters/hooks/useChapterWorkspaceReads');
const { useChapterSelection } = await import('../src/features/chapters/hooks/useChapterWorkspaceReads');
const { useUnsavedChangesGuard } = await import('../src/shared/hooks/useUnsavedChangesGuard');
const bookSpiritBus = await import('../src/shared/book-spirit/bookSpiritBus');
canvas.mock.restore();
hooks.deregister();

afterEach(() => {
  cleanup();
  mock.restoreAll();
  window.localStorage.clear();
});

const projectId = 'novel';
const chapters: Chapter[] = ['a', 'b'].map((id, orderIndex) => ({
  id, projectId, title: `Chapter ${id.toUpperCase()}`, orderIndex, status: 'draft', createdAt: '', updatedAt: '',
}));
const updatedAt = '2026-01-01T00:00:00.000Z';
function profile(chapter: Chapter, content = `Server ${chapter.id.toUpperCase()}`): ChapterProfile {
  const version = { id: `version-${chapter.id}`, chapterId: chapter.id, content, source: 'user', createdAt: updatedAt, updatedAt };
  return { chapter, currentVersion: version, versions: [version], scenes: [], summaries: [],
    stats: { currentWordCount: 1, versionCount: 1, sceneCount: 0, summaryCount: 0 },
    readiness: { hasCurrentVersion: true, canAssembleFromScenes: false } };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

const base = `/api/projects/${projectId}`;
const scene = { id: 'scene-a', projectId, chapterId: 'a', title: 'Scene A', orderIndex: 0, status: 'planned', createdAt: updatedAt, updatedAt };
const draft = { id: 'plan-draft', projectId, targetType: 'scene_plan', targetId: scene.id, draftType: 'create',
  payload: { goal: 'New scene goal' }, status: 'pending', createdAt: updatedAt, updatedAt };

function setup(options: {
  withoutChapterId?: boolean;
  getProfile?: (chapter: Chapter) => ChapterProfile | Promise<ChapterProfile>;
  save?: Promise<unknown>;
  activate?: () => unknown | Promise<unknown>;
  withDraft?: boolean;
  withNavigation?: boolean;
  secondScene?: boolean;
  sceneProfile?: () => unknown | Promise<unknown>;
  scenePlans?: unknown[];
  sceneCurrentPlanId?: string;
  aiDrafts?: unknown[];
  chapterItems?: Chapter[];
  progressError?: boolean;
  sceneSummaries?: unknown[];
  sceneHandoffs?: unknown[];
  sceneCurrentVersionId?: string;
} = {}) {
  window.history.replaceState(null, '', `/?view=workspace&projectId=${projectId}&section=chapters${options.withoutChapterId ? '' : '&chapterId=a'}&chapterTab=body`);
  const calls: { path: string; method: string; body?: unknown }[] = [];
  let applied = false;
  const originalFetch = globalThis.fetch;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const path = input.slice(base.length);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ path, method, body });
    const chapterItems = options.chapterItems ?? chapters;
    const chapter = chapterItems.find(({ id }) => path.startsWith(`/chapters/${id}/`));
    let data: unknown = [];
    if (path === '/chapters') data = chapterItems;
    else if (path === '/chapters/progress') {
      if (options.progressError) return Response.json({ message: 'progress unavailable' }, { status: 503 });
      data = { items: chapterItems.map(item => ({
        chapterId: item.id, hasConfirmedSummary: false, sceneCount: 0, currentVersionCount: 0,
        confirmedSummaryCount: 0, confirmedHandoffCount: 0, scenes: [],
      })) };
    }
    else if (chapter && path.endsWith('/profile')) data = await (options.getProfile?.(chapter) ?? profile(chapter, applied ? 'Refreshed server body' : undefined));
    else if (chapter && path.endsWith('/versions') && method === 'POST') data = options.save ? await options.save : { id: 'saved' };
    else if (chapter && path.endsWith('/activate')) data = options.activate ? await options.activate() : chapter;
    else if (path === '/chapters/a/scenes' && options.withDraft) data = options.secondScene ? [{ ...scene, currentVersionId: options.sceneCurrentVersionId }, { ...scene, id: 'scene-b', title: 'Scene B', orderIndex: 1 }] : [{ ...scene, currentPlanId: options.sceneCurrentPlanId, currentVersionId: options.sceneCurrentVersionId }];
    else if (path === '/scenes/scene-b/profile') data = { scene: { ...scene, id: 'scene-b', title: 'Scene B' } };
    else if (path === '/scenes/scene-a/profile') data = options.sceneProfile ? await options.sceneProfile() : { scene, currentPlan: applied ? { id: 'applied-plan', goal: 'New scene goal' } : null };
    else if (path === '/scenes/scene-a/plans') data = options.scenePlans ?? [];
    else if (path === '/scenes/scene-a/summaries') data = options.sceneSummaries ?? [];
    else if (path === '/scenes/scene-a/handoffs') data = options.sceneHandoffs ?? [];
    else if (path === '/ai-drafts?status=pending') data = options.aiDrafts ?? (options.withDraft && !applied ? [draft] : []);
    else if (path === '/ai-drafts/plan-draft/apply') { applied = true; data = draft; }
    if (!input.startsWith(base)) return originalFetch(input, init);
    return Response.json(data);
  });
  function NavigationHarness() {
    const navigation = useProjectNavigation();
    return <>
      <button onClick={() => navigation.openSection('info')}>Other module</button>
      <button onClick={() => navigation.openShelf(projectId)}>Shelf</button>
      {navigation.location.section === 'chapters' ? <ChapterWorkspace key={navigation.chapterHistoryKey} projectId={projectId} /> : null}
    </>;
  }
  render(options.withNavigation ? <NavigationHarness /> : <ChapterWorkspace projectId={projectId} />);
  return calls;
}

const body = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: '章节正文' });
const notes = () => screen.getByRole<HTMLInputElement>('textbox', { name: '版本说明（可选）' });
const save = () => fireEvent.click(screen.getByRole('button', { name: '保存为新章节版本' }));
const switchToB = () => fireEvent.click(screen.getByRole('button', { name: /Chapter B/ }));
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
const renderMetrics = globalThis as typeof globalThis & { __t06NavigatorRenders: number; __t06WorkspaceRenders: number; __t06FlowRenders: number; __t06ContextRenders: number };

// B3 exercises real UI and query composition with mock API responses, without HTTP/LLM/DB.
const recapScene = { ...scene, currentVersionId: 'scene-current' };
const confirmedSummary = { id: 'confirmed-summary', projectId, chapterId: 'a', sceneId: scene.id,
  summary: '已确认场景摘要', canonStatus: 'confirmed' as const, sceneVersionId: 'scene-old', createdAt: updatedAt, updatedAt };
const confirmedHandoff = { ...confirmedSummary, id: 'confirmed-handoff', readerKnows: ['已确认交接'] };
const recapProfile: SceneProfile = { scene: recapScene, latestSummary: confirmedSummary, latestHandoff: confirmedHandoff,
  summaryStale: true, handoffStale: true };
const recapSummaries = [
  { ...confirmedSummary, id: 'draft-first', summary: '较新的草稿', canonStatus: 'draft' as const },
  { ...confirmedSummary, id: 'archived-second', summary: '已归档摘要', canonStatus: 'archived' as const },
  { ...confirmedSummary, id: 'older-confirmed', summary: '更早的确认摘要' },
  confirmedSummary,
];
const recapHandoffs = recapSummaries.map(item => ({ ...item, id: item.id === confirmedSummary.id ? confirmedHandoff.id : item.id,
  readerKnows: [item.summary] }));
function flowProps(kind: 'summary' | 'handoff'): React.ComponentProps<typeof WritingFlowPanel> {
  return { loading: false, scenes: [recapScene], allScenes: [recapScene], profiles: { [scene.id]: recapProfile },
    selectedScene: recapScene, selectedSceneProfile: recapProfile, sceneTab: kind, setSceneTab: mock.fn(),
    sceneFilter: 'all', setSceneFilter: mock.fn(), plans: [], versions: [], summaries: recapSummaries, handoffs: recapHandoffs,
    onAiGenerateSceneRecap: mock.fn(), onSelectScene: mock.fn(), onCreateScene: mock.fn(), onEditScene: mock.fn(),
    onDeleteScene: mock.fn(), onCreateResource: mock.fn(), onEditResource: mock.fn(), onDeleteResource: mock.fn(),
    onActivateResource: mock.fn(), onLifecycle: mock.fn() };
}

for (const kind of ['summary', 'handoff'] as const) {
  const label = kind === 'summary' ? '摘要' : '交接';
  test(`B3 real scene ${kind} stale notice edits the authoritative confirmed record and opens one scoped AI action`, () => {
    const props = flowProps(kind);
    const ai = mock.fn(), edit = mock.fn(), lifecycle = mock.fn();
    const view = render(<WritingFlowPanel {...props} onAiGenerateSceneRecap={ai} onEditResource={edit} onLifecycle={lifecycle} />);
    const { container } = view;
    const detail = within(screen.getByRole('region', { name: '当前场景详情' }));
    const notice = detail.getByText(`当前正文已更新，已确认${label}基于旧版本`).closest('.paper-card--inset')!;
    assert.ok(notice);
    assert.ok(notice.compareDocumentPosition(container.querySelector('.spirit-memory-slip')!) & window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.equal(detail.getAllByRole('button', { name: 'AI 重新提炼' }).length, 1);
    assert.equal(detail.queryByRole('button', { name: `AI 提炼${label}` }), null);
    assert.equal(ai.mock.callCount(), 0);
    assert.equal(edit.mock.callCount(), 0);
    fireEvent.click(detail.getByRole('button', { name: 'AI 重新提炼' }));
    fireEvent.click(detail.getByRole('button', { name: '编辑当前记录' }));
    assert.deepEqual(ai.mock.calls.map(call => call.arguments), [[kind]]);
    assert.deepEqual(edit.mock.calls.map(call => call.arguments), [[kind, kind === 'summary' ? confirmedSummary : confirmedHandoff]]);
    const first = within(container.querySelector('.spirit-memory-slip') as HTMLElement);
    fireEvent.click(first.getByRole('button', { name: '编辑', exact: true }));
    fireEvent.click(first.getByRole('button', { name: '确认', exact: true }));
    assert.deepEqual(edit.mock.calls[1].arguments, [kind, kind === 'summary' ? recapSummaries[0] : recapHandoffs[0]]);
    assert.deepEqual(lifecycle.mock.calls[0].arguments, [kind, kind === 'summary' ? recapSummaries[0] : recapHandoffs[0], 'confirm']);
    assert.equal(container.querySelectorAll('.spirit-memory-slip.is-canon').length, 2);
    assert.ok(screen.getByRole('button', { name: '恢复', exact: true }));
    view.rerender(<WritingFlowPanel {...props} onAiGenerateSceneRecap={ai} onEditResource={edit} onLifecycle={lifecycle} hasPendingSceneSummaryDraft hasPendingSceneHandoffDraft />);
    assert.equal(detail.queryByRole('button', { name: 'AI 重新提炼' }), null);
    assert.equal(detail.getAllByRole('button', { name: `审阅${label}草案` }).length, 1);
    fireEvent.click(detail.getByRole('button', { name: `审阅${label}草案` }));
    assert.deepEqual(ai.mock.calls.map(call => call.arguments), [[kind], [kind]]);
    assert.ok(detail.getByRole('button', { name: '编辑当前记录' }));
  });

  test(`B3 real scene ${kind} only warns for strict stale true and uses the selected profile`, () => {
    for (const stale of [false, undefined]) {
      const props = flowProps(kind);
      render(<WritingFlowPanel {...props} selectedSceneProfile={{ ...recapProfile, summaryStale: stale, handoffStale: stale }} />);
      const detail = within(screen.getByRole('region', { name: '当前场景详情' }));
      assert.equal(detail.queryByText(`当前正文已更新，已确认${label}基于旧版本`), null);
      assert.equal(detail.queryByRole('button', { name: '编辑当前记录' }), null);
      assert.equal(detail.getAllByRole('button', { name: `AI 提炼${label}` }).length, 1);
      cleanup();
    }
  });

  test(`B3 real scene ${kind} version tags require both real version ids`, () => {
    for (const currentVersionId of ['scene-current', undefined]) {
      const props = flowProps(kind);
      const versions = ['scene-old', 'scene-current', undefined];
      const summaries = versions.map((sceneVersionId, i) => ({ ...confirmedSummary, id: `summary-${i}`, sceneVersionId }));
      const handoffs = versions.map((sceneVersionId, i) => ({ ...confirmedHandoff, id: `handoff-${i}`, sceneVersionId }));
      const { container } = render(<WritingFlowPanel {...props} summaries={summaries} handoffs={handoffs}
        selectedScene={{ ...recapScene, currentVersionId }}
        selectedSceneProfile={{ ...recapProfile, scene: { ...recapScene, currentVersionId }, summaryStale: false, handoffStale: false }} />);
      const articles = Array.from(container.querySelectorAll<HTMLElement>('.spirit-memory-slip'));
      assert.equal(articles.length, 3);
      articles.forEach((article, i) => assert.equal(within(article).queryAllByText('基于旧版正文').length, currentVersionId && i === 0 ? 1 : 0));
      cleanup();
    }
  });

  test(`B3 repair scene ${kind} preserves an explicit null profile version over the old list id`, () => {
    const props = flowProps(kind), ai = mock.fn(), edit = mock.fn();
    const nullProfile: SceneProfile = { ...recapProfile, scene: { ...recapScene, currentVersionId: null },
      currentVersion: null, summaryStale: false, handoffStale: false };
    const view = render(<WritingFlowPanel {...props} selectedSceneProfile={nullProfile}
      onAiGenerateSceneRecap={ai} onEditResource={edit} />);
    const detail = within(screen.getByRole('region', { name: '当前场景详情' }));
    assert.equal(detail.getAllByRole('button', { name: '编辑', exact: true }).length, 4);
    assert.equal(detail.queryByText(`当前正文已更新，已确认${label}基于旧版本`), null);
    assert.equal(detail.queryAllByText('基于旧版正文').length, 0);
    assert.equal(ai.mock.callCount() + edit.mock.callCount(), 0);
    view.rerender(<WritingFlowPanel {...props} selectedSceneProfile={undefined}
      onAiGenerateSceneRecap={ai} onEditResource={edit} />);
    assert.equal(detail.queryAllByText('基于旧版正文').length, 4, 'only an absent profile can fall back to the list version');
    assert.equal(ai.mock.callCount() + edit.mock.callCount(), 0);
  });

  test(`B3 real scene ${kind} pending draft keeps one review action and absent authority never edits an arbitrary record`, () => {
    const props = flowProps(kind), ai = mock.fn();
    render(<WritingFlowPanel {...props} onAiGenerateSceneRecap={ai}
      hasPendingSceneSummaryDraft hasPendingSceneHandoffDraft
      selectedSceneProfile={{ ...recapProfile, latestSummary: null, latestHandoff: null }} />);
    const detail = within(screen.getByRole('region', { name: '当前场景详情' }));
    assert.equal(detail.getAllByRole('button', { name: `审阅${label}草案` }).length, 1);
    assert.equal(detail.queryByRole('button', { name: 'AI 重新提炼' }), null);
    assert.equal(detail.queryByRole('button', { name: '编辑当前记录' }), null);
    fireEvent.click(detail.getByRole('button', { name: `审阅${label}草案` }));
    assert.deepEqual(ai.mock.calls.map(call => call.arguments), [[kind]]);
  });
}

const chapterSummary = { id: 'chapter-confirmed', chapterId: 'a', summary: '已确认章节摘要', canonStatus: 'confirmed' as const,
  chapterVersionId: 'chapter-old', createdAt: updatedAt, updatedAt };
function summaryProps(): React.ComponentProps<typeof ChapterSummaryPanel> {
  return { summaries: [chapterSummary], currentSummary: chapterSummary, currentVersionId: 'version-a', rollingUp: false,
    onOpenSummaryAi: mock.fn(), onRollup: mock.fn(), onCreate: mock.fn(), onEdit: mock.fn(), onAction: mock.fn() };
}

test('B3 real chapter summary stale actions are single, explicit and preserve loading and pending review', () => {
  const ai = mock.fn(), rollup = mock.fn();
  const props = summaryProps();
  const view = render(<ChapterSummaryPanel {...props} summaryStale onOpenSummaryAi={ai} onRollup={rollup} />);
  const notice = screen.getByText('当前正文已更新，已确认章节摘要基于旧版本').closest('.paper-card--inset')!;
  assert.ok(notice);
  assert.ok(notice.compareDocumentPosition(view.container.querySelector('article')!) & window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.equal(screen.getAllByRole('button', { name: 'AI 重新提炼' }).length, 1);
  assert.equal(screen.getAllByRole('button', { name: '重新从场景汇总' }).length, 1);
  assert.equal(screen.queryByRole('button', { name: 'AI 提炼章节摘要' }), null);
  assert.equal(screen.queryByRole('button', { name: '从场景摘要汇总', exact: true }), null);
  assert.equal(ai.mock.callCount() + rollup.mock.callCount(), 0);
  fireEvent.click(screen.getByRole('button', { name: 'AI 重新提炼' }));
  fireEvent.click(screen.getByRole('button', { name: '重新从场景汇总' }));
  assert.equal(ai.mock.callCount(), 1);
  assert.equal(rollup.mock.callCount(), 1);
  view.rerender(<ChapterSummaryPanel {...props} summaryStale rollingUp hasPendingSummaryDraft onOpenSummaryAi={ai} onRollup={rollup} />);
  assert.equal(screen.queryByRole('button', { name: 'AI 重新提炼' }), null);
  assert.equal(screen.getAllByRole('button', { name: '审阅摘要草案' }).length, 1);
  assert.ok(screen.getByRole('button', { name: '重新从场景汇总' }).classList.contains('semi-button-loading'));
  assert.equal(rollup.mock.callCount(), 1);
  fireEvent.click(screen.getByRole('button', { name: '审阅摘要草案' }));
  assert.equal(ai.mock.callCount(), 2);
});

test('B3 real chapter summary normal actions and per-record versions stay accurate with absent ids', () => {
  for (const summaryStale of [false, undefined]) {
    for (const currentVersionId of ['version-a', undefined]) {
      const props = summaryProps();
      const summaries = ['chapter-old', 'version-a', undefined].map((chapterVersionId, i) => ({ ...chapterSummary, id: `chapter-summary-${i}`, chapterVersionId }));
      const { container } = render(<ChapterSummaryPanel {...props} summaries={summaries} summaryStale={summaryStale} currentVersionId={currentVersionId} />);
      assert.equal(screen.queryByText('当前正文已更新，已确认章节摘要基于旧版本'), null);
      assert.equal(screen.getAllByRole('button', { name: 'AI 提炼章节摘要' }).length, 1);
      assert.equal(screen.getAllByRole('button', { name: '从场景摘要汇总', exact: true }).length, 1);
      const articles = Array.from(container.querySelectorAll<HTMLElement>('article'));
      articles.forEach((article, i) => assert.equal(within(article).queryAllByText('基于旧版正文').length, currentVersionId && i === 0 ? 1 : 0));
      assert.ok(within(articles[0]).getByText(/版本 chapter-/));
      assert.equal(within(articles[1]).queryAllByText('当前正文版本').length, currentVersionId ? 1 : 0);
      cleanup();
    }
  }
});

test('B3 real workspace carries chapter and selected scene flags and warning clicks focus the right tabs', async () => {
  const calls = setup({ withDraft: true, secondScene: true, sceneCurrentVersionId: recapScene.currentVersionId,
    sceneProfile: () => recapProfile, sceneSummaries: recapSummaries, sceneHandoffs: recapHandoffs,
    getProfile: chapter => chapter.id === 'a' ? { ...profile(chapter), currentSummary: chapterSummary, latestConfirmedSummary: chapterSummary,
      summaries: [chapterSummary], summaryStale: true } : profile(chapter) });
  await screen.findByRole('button', { name: /本章摘要落后于当前正文/ });
  fireEvent.click(screen.getByRole('button', { name: /本章摘要落后于当前正文/ }));
  assert.equal(screen.getByRole('tab', { name: '章节摘要' }).getAttribute('aria-selected'), 'true');
  assert.ok(screen.getByText('当前正文已更新，已确认章节摘要基于旧版本'));
  for (const [warning, label] of [['摘要落后于当前正文', '摘要'], ['交接落后于当前正文', '交接']] as const) {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`#0 Scene A：${warning}`) }));
    assert.equal(screen.getByRole('tab', { name: '写作流' }).getAttribute('aria-selected'), 'true');
    assert.equal(screen.getByRole('tab', { name: label, exact: true }).getAttribute('aria-selected'), 'true');
    await screen.findByText(`当前正文已更新，已确认${label}基于旧版本`);
  }
  fireEvent.click(screen.getByRole('button', { name: '编辑当前记录' }));
  await screen.findByRole('textbox', { name: '读者已知信息' });
  assert.deepEqual(JSON.parse(screen.getByRole<HTMLTextAreaElement>('textbox', { name: '读者已知信息' }).value), confirmedHandoff.readerKnows);
  fireEvent.click(screen.getByRole('button', { name: '取消', exact: true }));
  fireEvent.click(within(screen.getByRole('region', { name: '本章场景' })).getByRole('button', { name: '#1 Scene B', exact: true }));
  assert.equal(screen.queryByText('当前正文已更新，已确认交接基于旧版本'), null);
  switchToB();
  await waitFor(() => assert.equal(screen.queryByRole('button', { name: /本章摘要落后于当前正文/ }), null));
  assert.equal(calls.filter(call => call.method !== 'GET').length, 0);
});

test('B3 real reads recomputes selected chapter progress when only summaryStale changes', async () => {
  const stableProfile = { ...profile(chapters[0]), currentSummary: chapterSummary, latestConfirmedSummary: chapterSummary, summaryStale: false };
  mock.method(globalThis, 'fetch', async (input: string) => {
    if (input.endsWith('/chapters')) return Response.json(chapters);
    if (input.endsWith('/chapters/a/profile')) return Response.json(stableProfile);
    if (input.endsWith('/chapters/a/scenes')) return Response.json([recapScene]);
    if (input.endsWith('/scenes/scene-a/profile')) return Response.json(recapProfile);
    if (input.endsWith('/chapters/progress')) return Response.json({ items: [
      { chapterId: 'a', hasConfirmedSummary: true, isSummaryStale: true, scenes: [] },
      { chapterId: 'b', hasConfirmedSummary: true, isSummaryStale: true, scenes: [] },
    ] });
    return Response.json([]);
  });
  const { result } = renderHook(() => {
    const chapterScope = React.useRef({ id: 'a' }), selectedSceneRef = React.useRef<string>();
    const ignoreSelection = React.useCallback(() => {}, []);
    const client = useQueryClient();
    const reads = useChapterWorkspaceReads({ projectId, selectedChapterId: 'a', chapterScope, selectedSceneRef,
      setSelectedChapterId: ignoreSelection, setSelectedSceneId: ignoreSelection, hasDirtyBody: () => false });
    return { reads, client };
  });
  await waitFor(() => assert.equal(result.current.reads.list.chapterProgress.a?.sceneCount, 1));
  const original = result.current.reads;
  assert.equal(original.list.chapterProgress.a.softWarnings.some(item => item.key === 'chapter-summary-stale'), false);
  assert.ok(original.list.chapterProgress.b.softWarnings.some(item => item.key === 'chapter-summary-stale'));
  await act(async () => {
    result.current.client.setQueryData<ChapterProfile>(queryKeys.chapterProfile(projectId, 'a'), current => ({ ...current!, summaryStale: true }));
  });
  await waitFor(() => assert.ok(result.current.reads.list.chapterProgress.a.softWarnings.some(item => item.key === 'chapter-summary-stale')));
  assert.equal(result.current.reads.detail.profile?.currentSummary, original.detail.profile?.currentSummary);
  assert.equal(result.current.reads.detail.chapterScenes, original.detail.chapterScenes);
  assert.equal(result.current.reads.detail.sceneProfiles, original.detail.sceneProfiles);
  assert.ok(result.current.reads.list.chapterProgress.b.softWarnings.some(item => item.key === 'chapter-summary-stale'));
  await act(async () => {
    result.current.client.setQueryData<ChapterProfile>(queryKeys.chapterProfile(projectId, 'a'), current => ({ ...current!, summaryStale: false }));
  });
  await waitFor(() => assert.equal(result.current.reads.list.chapterProgress.a.softWarnings.some(item => item.key === 'chapter-summary-stale'), false));
});

test('B3 repair real workspace and reads preserve a null profile version despite the old scene list id', async () => {
  const nullProfile: SceneProfile = { ...recapProfile, scene: { ...recapScene, currentVersionId: null },
    currentVersion: null, summaryStale: false, handoffStale: false };
  const calls = setup({ withDraft: true, sceneCurrentVersionId: recapScene.currentVersionId, aiDrafts: [],
    sceneProfile: () => nullProfile, sceneSummaries: recapSummaries, sceneHandoffs: recapHandoffs });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  tab('写作流');
  await screen.findByRole('heading', { name: '#0 Scene A' });
  const counts: Record<string, number> = {};
  for (const label of ['摘要', '交接']) {
    tab(label);
    const detail = within(screen.getByRole('region', { name: '当前场景详情' }));
    await waitFor(() => assert.equal(detail.getAllByRole('button', { name: '编辑', exact: true }).length, 4));
    assert.equal(detail.queryByText(`当前正文已更新，已确认${label}基于旧版本`), null);
    counts[label] = detail.queryAllByText('基于旧版正文').length;
  }
  assert.equal(calls.filter(call => call.method !== 'GET').length, 0);
  assert.ok(calls.some(call => call.path === '/chapters/a/scenes'));
  assert.ok(calls.some(call => call.path === '/scenes/scene-a/profile'));
  assert.deepEqual(counts, { 摘要: 0, 交接: 0 });
});

const sceneCandidates = [
  { title: '雨夜归港', povCharacterId: 'lin', povCharacterName: '林砚', primaryLocationId: 'harbor', primaryLocationName: '旧码头', goal: '找到货单', outline: '循灯潜入。\n避开暗哨。' },
  { title: '钟楼对峙', povCharacterName: '沈微', primaryLocationName: '钟楼', goal: '揭开旧案', outline: '铜钟停摆，旧友现身。' },
  { title: '潮汐密约', goal: '约定退路', outline: '两人沿潮汐暗道撤离。' },
];
function setupSceneAi(overrides: Partial<ChapterSceneAiDialogProps> = {}) {
  const pendingDraft: GeneratedDraft = {
    id: 'scene-candidates', projectId, targetType: 'chapter_scenes', targetId: 'a', draftType: 'create',
    status: 'pending', payload: { scenes: sceneCandidates }, createdAt: updatedAt, updatedAt,
  };
  const props: ChapterSceneAiDialogProps = {
    visible: true, mode: 'chapter_scenes', projectId, chapter: chapters[0], existingSceneCount: 2,
    pendingDraft, characterOptions: [{ value: 'lin', label: '林砚' }], locationOptions: [{ value: 'harbor', label: '旧码头' }],
    onClose: mock.fn(), onDraftsChanged: mock.fn(async () => {}), onApplied: mock.fn(async () => {}), ...overrides,
  };
  const writes: Array<{ path: string; method: string; body: Record<string, unknown> }> = [];
  let saved = props.pendingDraft!;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const path = input.slice(base.length), method = init?.method ?? 'GET';
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    if (path.endsWith('/context')) return Response.json({ payload: {} });
    writes.push({ path, method, body });
    if (method === 'PATCH') saved = { ...saved, ...body, updatedAt: '2026-01-02T00:00:00.000Z' } as GeneratedDraft;
    if (path.endsWith('/stream')) return Response.json({ taskId: 'a1-stream' });
    return Response.json({ ...saved, status: path.endsWith('/apply') ? 'applied' : path.endsWith('/discard') ? 'discarded' : 'pending' });
  });
  const view = render(<ChapterSceneAiDialog {...props} />);
  return { ...view, props, writes, dialog: within(screen.getByRole('dialog')) };
}

function setupChapterAi(overrides: Partial<ChapterChapterAiDialogProps> = {}, failSave = false) {
  const versionDraft: GeneratedDraft = {
    id: 'chapter-version-draft', projectId, targetType: 'chapter_version', targetId: 'a', draftType: 'create',
    status: 'pending', payload: { content: '候选正文', changeSummary: '衔接转场' },
    generationMetadata: { mode: 'polish', targetWordCount: 2400 }, createdAt: updatedAt, updatedAt,
  };
  const summaryDraft: GeneratedDraft = {
    ...versionDraft, id: 'chapter-summary-draft', targetType: 'chapter_summary',
    payload: { summary: '候选摘要', keyEvents: ['追查货单'], characterChanges: ['林砚决定返港'], newFacts: ['暗号藏在灯塔'] },
  };
  const props: ChapterChapterAiDialogProps = {
    visible: true, mode: 'chapter_version', projectId, chapter: chapters[0],
    currentVersion: profile(chapters[0]).currentVersion, confirmedSceneSummaryCount: 1, hasDirtyBody: false,
    pendingVersionDraft: versionDraft, pendingSummaryDraft: summaryDraft,
    onClose: mock.fn(), onSwitchMode: mock.fn(), onDraftsChanged: mock.fn(async () => {}),
    onApplied: mock.fn(async () => {}), ...overrides,
  };
  const writes: Array<{ path: string; method: string; body: Record<string, unknown> }> = [];
  let saved = props.mode === 'chapter_version' ? props.pendingVersionDraft! : props.pendingSummaryDraft!;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    assert.ok(input.startsWith(base), `unexpected request: ${input}`);
    const path = input.slice(base.length), method = init?.method ?? 'GET';
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    if (path.endsWith('/context')) return Response.json({ payload: {} });
    if (method === 'GET') return Response.json({ taskId: 'a2-stream', status: 'running' });
    writes.push({ path, method, body });
    if (method === 'PATCH') {
      if (failSave) return Response.json({ message: 'mock save failed' }, { status: 500 });
      saved = { ...saved, ...body, updatedAt: '2026-01-02T00:00:00.000Z' } as GeneratedDraft;
    }
    if (path.endsWith('/stream')) return Response.json({ taskId: 'a2-stream' });
    return Response.json({ ...saved, status: path.endsWith('/apply') ? 'applied' : path.endsWith('/discard') ? 'discarded' : 'pending' });
  });
  const view = render(<React.StrictMode><ChapterChapterAiDialog {...props} /></React.StrictMode>);
  return { ...view, props, writes, dialog: within(screen.getByRole('dialog')) };
}

function setupBodyRecap(overrides: Partial<ChapterSceneBodyRecapDialogProps> = {}, failures: { save?: string; apply?: string } = {}) {
  const makeDraft = (kind: string, payload: unknown): GeneratedDraft => ({
    id: `body-${kind}`, projectId, targetType: `scene_${kind}`, targetId: scene.id, draftType: 'create',
    status: 'pending', payload, createdAt: updatedAt, updatedAt,
  });
  const props: ChapterSceneBodyRecapDialogProps = {
    visible: true, request: { mode: 'scene_recap', scope: 'both' }, projectId, chapter: chapters[0], scene, hasCurrentPlan: true,
    currentVersion: { id: 'scene-current', sceneId: scene.id, content: '已激活场景正文，雨夜入港寻找货单。', source: 'user', createdAt: updatedAt, updatedAt },
    pendingVersionDraft: makeDraft('version', { content: '候选场景正文，林砚沿着码头灯光寻找失踪的货单，最终发现钟楼暗号。' }),
    pendingSummaryDraft: makeDraft('summary', { summary: '候选场景摘要', keyEvents: ['查到货单'] }),
    pendingHandoffDraft: makeDraft('handoff', { nextSceneMust: ['下一场接住钟楼暗号'] }),
    onClose: mock.fn(), onSwitchRequest: mock.fn(), onDraftsChanged: mock.fn(async () => {}), onApplied: mock.fn(async () => {}),
    ...overrides,
  };
  const drafts = new Map([props.pendingVersionDraft, props.pendingSummaryDraft, props.pendingHandoffDraft]
    .filter((item): item is GeneratedDraft => Boolean(item)).map(item => [item.id, item]));
  const writes: Array<{ path: string; method: string; body: Record<string, unknown> }> = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    assert.ok(input.startsWith(base), `unexpected request: ${input}`);
    const path = input.slice(base.length), method = init?.method ?? 'GET';
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    if (path.endsWith('/context')) return Response.json({ payload: {} });
    if (method === 'GET') return Response.json({ taskId: 'a3-stream', status: 'running' });
    writes.push({ path, method, body });
    const id = path.split('/')[2], draft = drafts.get(id);
    if (method === 'PATCH') {
      if (id === failures.save) return Response.json({ message: 'mock save failed' }, { status: 500 });
      drafts.set(id, { ...draft!, ...body, updatedAt: '2026-01-02T00:00:00.000Z' } as GeneratedDraft);
    }
    if (path.endsWith('/apply') && id === failures.apply) return Response.json({ message: 'mock apply failed' }, { status: 500 });
    if (path.endsWith('/stream')) return Response.json({ taskId: 'a3-stream' });
    return Response.json({ ...drafts.get(id), status: path.endsWith('/apply') ? 'applied' : path.endsWith('/discard') ? 'discarded' : 'pending' });
  });
  const view = render(<React.StrictMode><ChapterSceneBodyRecapDialog {...props} /></React.StrictMode>);
  const rerenderProps = (next: Partial<ChapterSceneBodyRecapDialogProps>) => view.rerender(
    <React.StrictMode><ChapterSceneBodyRecapDialog {...props} {...next} /></React.StrictMode>);
  return { ...view, props, writes, rerenderProps, dialog: within(screen.getByRole('dialog')) };
}

test('A3 dual recap focuses one form, switches with edits intact and compares read-only before returning to fine editing', () => {
  const { dialog, writes } = setupBodyRecap();
  const index = within(dialog.getByRole('navigation', { name: '摘要与交接索引' }));
  assert.ok(dialog.getByRole('textbox', { name: '核心摘要 *' }));
  assert.equal(dialog.queryByRole('textbox', { name: '下一场必须接住（每行一条）' }), null);
  fireEvent.change(dialog.getByRole('textbox', { name: '核心摘要 *' }), { target: { value: '作者修订摘要' } });
  fireEvent.click(index.getByRole('button', { name: '下一场交接' }));
  fireEvent.change(dialog.getByRole('textbox', { name: '下一场必须接住（每行一条）' }), { target: { value: '作者修订交接' } });
  fireEvent.click(index.getByRole('button', { name: '双栏总览' }));
  const overview = dialog.getByRole('region', { name: '摘要与交接双栏总览' });
  assert.equal(overview.querySelectorAll('textarea').length, 0);
  assert.ok(within(overview).getByText('作者修订摘要'));
  assert.ok(within(overview).getByText('作者修订交接'));
  fireEvent.click(within(overview).getByRole('button', { name: '细修场景摘要' }));
  assert.equal(dialog.getByRole<HTMLTextAreaElement>('textbox', { name: '核心摘要 *' }).value, '作者修订摘要');
  fireEvent.click(index.getByRole('button', { name: '下一场交接' }));
  assert.equal(dialog.getByRole<HTMLTextAreaElement>('textbox', { name: '下一场必须接住（每行一条）' }).value, '作者修订交接');
  assert.equal(writes.length, 0);
});

test('A3 only Ribbon accepts feedback and both dirty forms save before regenerating from both sources', async () => {
  const { dialog, writes } = setupBodyRecap();
  assert.ok(!document.querySelector('.spirit-scene-ai-feedback-box'), 'only Ribbon should accept feedback');
  assert.equal(dialog.getAllByRole('textbox', { name: '重拟批注' }).length, 1);
  fireEvent.change(dialog.getByRole('textbox', { name: '核心摘要 *' }), { target: { value: '新摘要' } });
  fireEvent.click(dialog.getByRole('button', { name: '下一场交接' }));
  fireEvent.change(dialog.getByRole('textbox', { name: '下一场必须接住（每行一条）' }), { target: { value: '新交接' } });
  fireEvent.change(dialog.getByRole('textbox', { name: '重拟批注' }), { target: { value: '细化风险' } });
  fireEvent.click(dialog.getByRole('button', { name: '按批注重拟' }));
  await waitFor(() => assert.equal(writes.length, 3));
  assert.deepEqual(writes.map(item => item.method), ['PATCH', 'PATCH', 'POST']);
  assert.equal((writes[0].body.payload as { summary: string }).summary, '新摘要');
  assert.deepEqual((writes[1].body.payload as { nextSceneMust: string[] }).nextSceneMust, ['新交接']);
  assert.deepEqual(writes[2].body.sourceDraftIds, ['body-summary', 'body-handoff']);
  assert.equal(writes[2].body.scope, 'both');
  assert.equal(writes[2].body.feedback, '细化风险');
});

test('A3 dirty hidden recap survives parent refresh and disappearing pending drafts with close protection', () => {
  const { dialog, props, rerenderProps } = setupBodyRecap();
  fireEvent.change(dialog.getByRole('textbox', { name: '核心摘要 *' }), { target: { value: '未保存摘要' } });
  fireEvent.click(dialog.getByRole('button', { name: '下一场交接' }));
  fireEvent.change(dialog.getByRole('textbox', { name: '下一场必须接住（每行一条）' }), { target: { value: '未保存交接' } });
  rerenderProps({ pendingSummaryDraft: undefined, pendingHandoffDraft: { ...props.pendingHandoffDraft!, updatedAt: 'new', payload: { nextSceneMust: ['服务器旧交接'] } } });
  fireEvent.click(dialog.getByRole('button', { name: '场景摘要' }));
  assert.equal(dialog.getByRole<HTMLTextAreaElement>('textbox', { name: '核心摘要 *' }).value, '未保存摘要');
  fireEvent.click(dialog.getByRole('button', { name: '下一场交接' }));
  assert.equal(dialog.getByRole<HTMLTextAreaElement>('textbox', { name: '下一场必须接住（每行一条）' }).value, '未保存交接');
  fireEvent.click(dialog.getByRole('button', { name: '收起夹页' }));
  assert.ok(dialog.getByRole('alert').textContent?.includes('未保存修改'));
  fireEvent.click(dialog.getByRole('button', { name: '继续执笔' }));
  assert.equal((props.onClose as ReturnType<typeof mock.fn>).mock.callCount(), 0);
});

for (const kind of ['summary', 'handoff'] as const) {
  const label = kind === 'summary' ? '核心摘要 *' : '下一场必须接住（每行一条）';
  test(`A3 only ${kind} has no extra index and saves before feedback with its own source scope`, async () => {
    const { dialog, writes } = setupBodyRecap(kind === 'summary' ? { pendingHandoffDraft: undefined } : { pendingSummaryDraft: undefined });
    assert.equal(dialog.queryByRole('navigation', { name: '摘要与交接索引' }), null);
    fireEvent.change(dialog.getByRole('textbox', { name: label }), { target: { value: '独立修订' } });
    fireEvent.change(dialog.getByRole('textbox', { name: '重拟批注' }), { target: { value: '请补足依据' } });
    fireEvent.click(dialog.getByRole('button', { name: '按批注重拟' }));
    await waitFor(() => assert.equal(writes.length, 2));
    assert.equal(writes[0].path, `/ai-drafts/body-${kind}`);
    assert.deepEqual(writes[1].body.sourceDraftIds, [`body-${kind}`]);
    assert.equal(writes[1].body.scope, kind);
    assert.equal(writes[1].body.feedback, '请补足依据');
  });

  test(`A3 only ${kind} standalone save clears dirty and discard removes the last draft`, async () => {
    const { dialog, props, writes } = setupBodyRecap(kind === 'summary' ? { pendingHandoffDraft: undefined } : { pendingSummaryDraft: undefined });
    fireEvent.change(dialog.getByRole('textbox', { name: label }), { target: { value: '独立保存' } });
    fireEvent.click(dialog.getByRole('button', { name: '保存修改' }));
    await waitFor(() => assert.equal((dialog.getByRole('button', { name: '保存修改' }) as HTMLButtonElement).disabled, true));
    await waitFor(() => assert.ok(!dialog.queryByText('有未保存修改'), 'save clears dirty'));
    fireEvent.click(dialog.getByRole('button', { name: '丢弃' }));
    fireEvent.click(await screen.findByRole('button', { name: '确定' }));
    await waitFor(() => assert.ok(!dialog.queryByRole('textbox', { name: label }), 'discard removes editor'));
    assert.equal(dialog.queryByRole('navigation', { name: '摘要与交接索引' }), null);
    assert.deepEqual(writes.map(item => [item.method, item.path]), [
      ['PATCH', `/ai-drafts/body-${kind}`], ['POST', `/ai-drafts/body-${kind}/discard`],
    ]);
    assert.equal((props.onApplied as ReturnType<typeof mock.fn>).mock.callCount(), 0);
  });

  test(`A3 only ${kind} saves edits and adopts its own draft before closing`, async () => {
    const { dialog, writes, props } = setupBodyRecap(kind === 'summary' ? { pendingHandoffDraft: undefined } : { pendingSummaryDraft: undefined });
    fireEvent.change(dialog.getByRole('textbox', { name: label }), { target: { value: '单份采纳修订' } });
    fireEvent.click(dialog.getByRole('button', { name: kind === 'summary' ? '采纳摘要为草稿' : '采纳交接为草稿' }));
    await waitFor(() => assert.equal((props.onClose as ReturnType<typeof mock.fn>).mock.callCount(), 1));
    assert.deepEqual(writes.map(item => [item.method, item.path]), [
      ['PATCH', `/ai-drafts/body-${kind}`], ['POST', `/ai-drafts/body-${kind}/apply`],
    ]);
    assert.deepEqual(writes[1].body, {});
  });

  test(`A3 applying only ${kind} keeps the other dirty form after parent removes that pending draft`, async () => {
    const other = kind === 'summary' ? 'handoff' : 'summary';
    const otherLabel = other === 'summary' ? '核心摘要 *' : '下一场必须接住（每行一条）';
    const { dialog, props, writes, rerenderProps } = setupBodyRecap({
      onApplied: mock.fn(async () => { rerenderProps(kind === 'summary' ? { pendingSummaryDraft: undefined } : { pendingHandoffDraft: undefined }); }),
    });
    fireEvent.click(dialog.getByRole('button', { name: other === 'summary' ? '场景摘要' : '下一场交接' }));
    fireEvent.change(dialog.getByRole('textbox', { name: otherLabel }), { target: { value: '另一份未保存修改' } });
    fireEvent.click(dialog.getByRole('button', { name: kind === 'summary' ? '场景摘要' : '下一场交接' }));
    fireEvent.click(dialog.getByRole('button', { name: kind === 'summary' ? '仅采纳摘要' : '仅采纳交接' }));
    await waitFor(() => assert.ok(!dialog.queryByRole('navigation', { name: '摘要与交接索引' }), 'single draft removes index'));
    assert.equal(dialog.getByRole<HTMLTextAreaElement>('textbox', { name: otherLabel }).value, '另一份未保存修改');
    assert.equal((dialog.getByRole('button', { name: '保存修改' }) as HTMLButtonElement).disabled, false);
    assert.equal((props.onClose as ReturnType<typeof mock.fn>).mock.callCount(), 0);
    assert.deepEqual(writes.map(item => item.path), [`/ai-drafts/body-${kind}/apply`]);
  });

  test(`A3 discarding selected ${kind} falls back to the other dirty editor without an index`, async () => {
    const { dialog, writes } = setupBodyRecap();
    const otherLabel = kind === 'summary' ? '下一场必须接住（每行一条）' : '核心摘要 *';
    fireEvent.click(dialog.getByRole('button', { name: kind === 'summary' ? '下一场交接' : '场景摘要' }));
    fireEvent.change(dialog.getByRole('textbox', { name: otherLabel }), { target: { value: '保留另一份' } });
    fireEvent.click(dialog.getByRole('button', { name: kind === 'summary' ? '场景摘要' : '下一场交接' }));
    fireEvent.click(dialog.getByRole('button', { name: '丢弃' }));
    fireEvent.click(await screen.findByRole('button', { name: '确定' }));
    await waitFor(() => assert.ok(!dialog.queryByRole('navigation', { name: '摘要与交接索引' }), 'discard leaves one draft'));
    assert.equal(dialog.getByRole<HTMLTextAreaElement>('textbox', { name: otherLabel }).value, '保留另一份');
    assert.deepEqual(writes.map(item => item.path), [`/ai-drafts/body-${kind}/discard`]);
  });
}

test('A3 both dirty recap forms save then apply through the original per-draft API without confirmation', async () => {
  const { dialog, writes, props } = setupBodyRecap();
  fireEvent.change(dialog.getByRole('textbox', { name: '核心摘要 *' }), { target: { value: '已修订摘要' } });
  fireEvent.click(dialog.getByRole('button', { name: '下一场交接' }));
  fireEvent.change(dialog.getByRole('textbox', { name: '下一场必须接住（每行一条）' }), { target: { value: '已修订交接' } });
  fireEvent.click(dialog.getByRole('button', { name: '双栏总览' }));
  fireEvent.click(dialog.getByRole('button', { name: '全部采纳为草稿（摘要 + 交接）' }));
  await waitFor(() => assert.equal((props.onClose as ReturnType<typeof mock.fn>).mock.callCount(), 1));
  assert.deepEqual(writes.map(item => [item.method, item.path]), [
    ['PATCH', '/ai-drafts/body-summary'], ['PATCH', '/ai-drafts/body-handoff'],
    ['POST', '/ai-drafts/body-summary/apply'], ['POST', '/ai-drafts/body-handoff/apply'],
  ]);
  assert.deepEqual(writes[2].body, {});
  assert.deepEqual(writes[3].body, {});
  assert.equal(writes.some(item => item.path.includes('confirm')), false);
});

test('A3 second save failure blocks both apply and feedback stream while retaining the failed form and dirty close guard', async () => {
  const { dialog, writes, props } = setupBodyRecap({}, { save: 'body-handoff' });
  fireEvent.change(dialog.getByRole('textbox', { name: '核心摘要 *' }), { target: { value: '可保存摘要' } });
  fireEvent.click(dialog.getByRole('button', { name: '下一场交接' }));
  fireEvent.change(dialog.getByRole('textbox', { name: '下一场必须接住（每行一条）' }), { target: { value: '失败交接仍在' } });
  fireEvent.click(dialog.getByRole('button', { name: '全部采纳为草稿（摘要 + 交接）' }));
  await screen.findByText('批量采纳草案失败');
  fireEvent.change(dialog.getByRole('textbox', { name: '重拟批注' }), { target: { value: '重拟风险' } });
  fireEvent.click(dialog.getByRole('button', { name: '按批注重拟' }));
  await screen.findByText('提交反馈重新提炼失败');
  assert.deepEqual(writes.map(item => item.path), ['/ai-drafts/body-summary', '/ai-drafts/body-handoff', '/ai-drafts/body-handoff']);
  assert.equal(dialog.getByRole<HTMLTextAreaElement>('textbox', { name: '下一场必须接住（每行一条）' }).value, '失败交接仍在');
  assert.equal((props.onApplied as ReturnType<typeof mock.fn>).mock.callCount(), 0);
  fireEvent.click(dialog.getByRole('button', { name: '收起夹页' }));
  assert.ok(dialog.getByRole('alert').textContent?.includes('未保存修改'));
});

test('A3 second apply failure reports partial adoption and leaves a legal single handoff retry', async () => {
  const { dialog, writes, props } = setupBodyRecap({}, { apply: 'body-handoff' });
  fireEvent.click(dialog.getByRole('button', { name: '双栏总览' }));
  fireEvent.click(dialog.getByRole('button', { name: '全部采纳为草稿（摘要 + 交接）' }));
  await screen.findByText('批量采纳草案失败');
  assert.equal(dialog.queryByRole('navigation', { name: '摘要与交接索引' }), null);
  assert.ok(dialog.getByRole('textbox', { name: '下一场必须接住（每行一条）' }));
  assert.ok(dialog.getByRole('button', { name: '采纳交接为草稿' }));
  assert.equal((props.onApplied as ReturnType<typeof mock.fn>).mock.callCount(), 1);
  assert.equal((props.onClose as ReturnType<typeof mock.fn>).mock.callCount(), 0);
  assert.deepEqual(writes.map(item => item.path), ['/ai-drafts/body-summary/apply', '/ai-drafts/body-handoff/apply']);
});

for (const activate of [true, false]) {
  test(`A3 scene body apply preserves activation ${activate} and original comparison after editing`, async () => {
    const { dialog, writes, props } = setupBodyRecap({ request: { mode: 'scene_version' } });
    assert.ok(!document.querySelector('.spirit-scene-ai-feedback-box'));
    const field = dialog.getByRole<HTMLTextAreaElement>('textbox', { name: '场景正文（可直接修改后再写入）' });
    const content = '作者修订场景正文，林砚沿着码头灯光追踪货单，终于在旧钟楼找到暗号。';
    fireEvent.change(field, { target: { value: content } });
    field.setSelectionRange(3, 5);
    fireEvent.click(dialog.getByRole('button', { name: '对照原文' }));
    assert.ok(dialog.getByRole('complementary', { name: '原文对照' }).textContent?.includes(props.currentVersion!.content));
    assert.equal(field.selectionStart, 3);
    assert.equal(field.selectionEnd, 5);
    if (!activate) fireEvent.click(dialog.getByRole('checkbox', { name: '应用后设为当前正文' }));
    fireEvent.click(dialog.getByRole('button', { name: activate ? '写入并设为当前正文' : '写入为新版本' }));
    await waitFor(() => assert.equal((props.onApplied as ReturnType<typeof mock.fn>).mock.callCount(), 1));
    assert.deepEqual(writes.map(item => item.method), ['PATCH', 'POST']);
    assert.equal((writes[0].body.payload as { content: string }).content, content);
    assert.deepEqual(writes[1].body, { activate });
    if (activate) {
      fireEvent.click(await dialog.findByRole('button', { name: '继续：提炼摘要与交接草案' }));
      assert.deepEqual((props.onSwitchRequest as ReturnType<typeof mock.fn>).mock.calls[0].arguments, [{ mode: 'scene_recap', scope: 'both' }]);
    } else await waitFor(() => assert.equal((props.onClose as ReturnType<typeof mock.fn>).mock.callCount(), 1));
  });
}

test('A3 scene body failed save blocks apply and feedback stream and standalone save stays available', async () => {
  const { dialog, writes, props } = setupBodyRecap({ request: { mode: 'scene_version' } }, { save: 'body-version' });
  const field = dialog.getByRole('textbox', { name: '场景正文（可直接修改后再写入）' });
  fireEvent.change(field, { target: { value: '失败后保留的场景正文修订，林砚继续沿着灯光追踪雨夜货单的线索。' } });
  fireEvent.click(dialog.getByRole('button', { name: '写入并设为当前正文' }));
  await screen.findByText('写入场景正文失败');
  fireEvent.change(dialog.getByRole('textbox', { name: '重写批注' }), { target: { value: '强化雨夜' } });
  fireEvent.click(dialog.getByRole('button', { name: '按批注重写' }));
  await screen.findByText('提交反馈重写失败');
  assert.deepEqual(writes.map(item => item.method), ['PATCH', 'PATCH']);
  assert.equal((props.onApplied as ReturnType<typeof mock.fn>).mock.callCount(), 0);
  fireEvent.click(dialog.getByRole('button', { name: '收起夹页' }));
  assert.ok(dialog.getByRole('alert'));
  fireEvent.click(dialog.getByRole('button', { name: '继续执笔' }));
  assert.ok(dialog.getByRole('button', { name: '保存草案修改' }));
});

test('A3 scene body standalone save and discard preserve the original workflow', async () => {
  const { dialog, writes, props } = setupBodyRecap({ request: { mode: 'scene_version' } });
  fireEvent.change(dialog.getByRole('textbox', { name: '场景正文（可直接修改后再写入）' }),
    { target: { value: '单独保存的场景正文修改，林砚沿着雨夜灯光继续寻找失踪货单和钟楼暗号。' } });
  fireEvent.click(dialog.getByRole('button', { name: '保存草案修改' }));
  await waitFor(() => assert.ok(!dialog.queryByText('有未保存修改'), 'body save clears dirty'));
  fireEvent.click(dialog.getByRole('button', { name: '丢弃草案' }));
  fireEvent.click(await screen.findByRole('button', { name: '确定' }));
  await waitFor(() => assert.ok(!dialog.queryByRole('textbox', { name: '场景正文（可直接修改后再写入）' }), 'body discard removes review'));
  assert.deepEqual(writes.map(item => [item.method, item.path]), [
    ['PATCH', '/ai-drafts/body-version'], ['POST', '/ai-drafts/body-version/discard'],
  ]);
  assert.equal((props.onApplied as ReturnType<typeof mock.fn>).mock.callCount(), 0);
});

test('A3 scene body Ribbon saves the reviewed body before regenerating from its source', async () => {
  const { dialog, writes } = setupBodyRecap({ request: { mode: 'scene_version' } });
  const content = '按作者意见修订场景正文，林砚继续沿着雨中旧码头灯光追踪货单与钟楼暗号。';
  fireEvent.change(dialog.getByRole('textbox', { name: '场景正文（可直接修改后再写入）' }), { target: { value: content } });
  fireEvent.change(dialog.getByRole('textbox', { name: '重写批注' }), { target: { value: '强化收束' } });
  fireEvent.click(dialog.getByRole('button', { name: '按批注重写' }));
  await waitFor(() => assert.equal(writes.length, 2));
  assert.deepEqual(writes.map(item => item.method), ['PATCH', 'POST']);
  assert.equal((writes[0].body.payload as { content: string }).content, content);
  assert.equal(writes[1].body.sourceDraftId, 'body-version');
  assert.equal(writes[1].body.feedback, '强化收束');
});

test('A3 empty recap has no index and only offers generation in the Ribbon', () => {
  const { dialog, writes } = setupBodyRecap({ pendingSummaryDraft: undefined, pendingHandoffDraft: undefined });
  assert.equal(dialog.queryByRole('navigation', { name: '摘要与交接索引' }), null);
  assert.equal(dialog.getAllByRole('button', { name: '开始提炼摘要与交接' }).length, 1);
  assert.equal(dialog.queryByRole('textbox', { name: '核心摘要 *' }), null);
  assert.equal(writes.length, 0);
});

for (const mode of ['chapter_version', 'chapter_summary'] as const) {
  test(`A2 ${mode} has one ribbon feedback entry and saves edited text before regeneration`, async () => {
    const { dialog, writes } = setupChapterAi({ mode });
    assert.ok(!document.querySelector('.spirit-scene-ai-feedback-box'), 'review must only show the ribbon feedback input');
    assert.equal(dialog.getAllByRole('textbox', { name: /批注/ }).length, 1);
    const field = mode === 'chapter_version'
      ? dialog.getByRole('textbox', { name: '章节正文草案内容' }) : dialog.getByPlaceholderText('浓缩概括本章推进与结果');
    fireEvent.change(field, { target: { value: '本次审阅修订' } });
    fireEvent.change(dialog.getByRole('textbox', { name: /批注/ }), { target: { value: '强化收束节奏' } });
    fireEvent.click(dialog.getByRole('button', { name: mode === 'chapter_version' ? '按批注重写' : '按批注重拟' }));
    await waitFor(() => assert.ok(writes.some(({ path }) => path.endsWith('/stream'))));
    assert.deepEqual(writes.map(({ method }) => method), ['PATCH', 'POST']);
    assert.equal(writes[1].body.sourceDraftId, mode === 'chapter_version' ? 'chapter-version-draft' : 'chapter-summary-draft');
    assert.equal(writes[1].body.feedback, '强化收束节奏');
    assert.equal(writes[1].path, `/ai-drafts/generation/${mode.replace('_', '-')}/stream`);
    assert.equal((writes[0].body.payload as Record<string, unknown>)[mode === 'chapter_version' ? 'content' : 'summary'], '本次审阅修订');
    if (mode === 'chapter_version') {
      assert.equal(writes[1].body.mode, 'polish');
      assert.equal(writes[1].body.targetWordCount, 2400);
    }
  });

  test(`A2 ${mode} compose keeps a single ribbon generation trigger and a return-to-review link`, async () => {
    const { dialog, writes } = setupChapterAi({ mode });
    fireEvent.click(dialog.getByRole('button', { name: mode === 'chapter_version' ? '重新生成' : '重新提炼' }));
    const compose = document.querySelector('.spirit-scene-ai-compose')!;
    assert.equal(within(compose as HTMLElement).getAllByRole('button').length, 1, 'compose only offers returning to the pending draft');
    assert.equal(dialog.getAllByRole('button', { name: mode === 'chapter_version' ? '请书灵落笔' : '开始提炼章节摘要' }).length, 1);
    if (mode === 'chapter_version') {
      assert.equal(dialog.getAllByRole('radio').length, 4);
      fireEvent.click(dialog.getByRole('radio', { name: /按章纲起草/ }));
      assert.ok(dialog.getByText('目标字数'));
    }
    fireEvent.click(dialog.getByRole('button', { name: /返回已有待审/ }));
    assert.ok(dialog.getByRole('button', { name: mode === 'chapter_version' ? '采纳为新章节版本' : '采纳为章节摘要草稿' }));
    assert.equal(writes.length, 0);
    fireEvent.click(dialog.getByRole('button', { name: mode === 'chapter_version' ? '重新生成' : '重新提炼' }));
    fireEvent.click(dialog.getByRole('button', { name: mode === 'chapter_version' ? '请书灵落笔' : '开始提炼章节摘要' }));
    await waitFor(() => assert.ok(writes.some(({ path }) => path.endsWith('/stream'))));
    assert.equal(writes.length, 1);
    if (mode === 'chapter_version') assert.equal(writes[0].body.mode, 'draft');
  });

  test(`A2 ${mode} failed save blocks apply and feedback streaming, and keeps close protection`, async () => {
    const { dialog, writes, props } = setupChapterAi({ mode }, true);
    const field = mode === 'chapter_version'
      ? dialog.getByRole('textbox', { name: '章节正文草案内容' }) : dialog.getByPlaceholderText('浓缩概括本章推进与结果');
    fireEvent.change(field, { target: { value: '失败后保留本地修订' } });
    fireEvent.click(dialog.getByRole('button', { name: mode === 'chapter_version' ? '采纳为新章节版本' : '采纳为章节摘要草稿' }));
    await screen.findByText(mode === 'chapter_version' ? '采纳章节正文失败' : '采纳章节摘要失败');
    fireEvent.change(dialog.getByRole('textbox', { name: /批注/ }), { target: { value: '请重拟' } });
    fireEvent.click(dialog.getByRole('button', { name: mode === 'chapter_version' ? '按批注重写' : '按批注重拟' }));
    await screen.findByText('提交反馈重生成失败');
    assert.deepEqual(writes.map(({ method }) => method), ['PATCH', 'PATCH']);
    assert.equal((field as HTMLTextAreaElement).value, '失败后保留本地修订');
    fireEvent.click(dialog.getByRole('button', { name: '收起夹页' }));
    assert.ok(dialog.getByRole('alert').textContent?.includes('未保存修改'));
    fireEvent.click(dialog.getByRole('button', { name: '继续执笔' }));
    assert.equal((props.onClose as ReturnType<typeof mock.fn>).mock.callCount(), 0);
    fireEvent.click(dialog.getByRole('button', { name: '收起夹页' }));
    fireEvent.click(dialog.getByRole('button', { name: '放弃修改并收起' }));
    assert.equal((props.onClose as ReturnType<typeof mock.fn>).mock.callCount(), 1);
  });
}

test('A2 edited chapter body saves before apply, preserves activation choice and offers summary continuation', async () => {
  const applied = mock.fn(async () => {}), switched = mock.fn();
  const { dialog, writes } = setupChapterAi({ onApplied: applied, onSwitchMode: switched });
  const field = dialog.getByRole<HTMLTextAreaElement>('textbox', { name: '章节正文草案内容' });
  fireEvent.change(field, { target: { value: '修订后的正文与结尾' } });
  field.setSelectionRange(3, 5);
  fireEvent.click(dialog.getByRole('button', { name: '对照原文' }));
  assert.ok(dialog.getByRole('complementary', { name: '原文对照' }).textContent?.includes('Server A'));
  assert.equal(field.value, '修订后的正文与结尾');
  assert.equal(field.selectionStart, 3);
  assert.equal(field.selectionEnd, 5);
  fireEvent.click(dialog.getByRole('checkbox', { name: '采纳后设为当前章节正文' }));
  fireEvent.click(dialog.getByRole('button', { name: '采纳为新章节版本' }));
  await waitFor(() => assert.equal(applied.mock.callCount(), 1));
  assert.deepEqual(writes.map(({ method }) => method), ['PATCH', 'POST']);
  assert.deepEqual(writes[1].body, { activate: false });
  assert.equal((writes[0].body.payload as { content: string }).content, '修订后的正文与结尾');
  fireEvent.click(await dialog.findByRole('button', { name: '顺手 AI 提炼本章摘要' }));
  assert.deepEqual(switched.mock.calls[0].arguments, ['chapter_summary']);
});

test('A2 all summary fields save as draft payload before apply without confirming canon', async () => {
  const closed = mock.fn();
  const { dialog, writes } = setupChapterAi({ mode: 'chapter_summary', onClose: closed });
  const fields = document.querySelector('.spirit-scene-ai-review')!.querySelectorAll('textarea');
  assert.equal(fields.length, 4);
  ['摘要已修订', '事件一\n事件二', '人物决断', '事实一\n事实二'].forEach((value, index) => fireEvent.change(fields[index], { target: { value } }));
  fireEvent.click(dialog.getByRole('button', { name: '采纳为章节摘要草稿' }));
  await waitFor(() => assert.equal(closed.mock.callCount(), 1));
  assert.deepEqual(writes.map(({ method }) => method), ['PATCH', 'POST']);
  const payload = writes[0].body.payload as Record<string, unknown>;
  assert.equal(payload.summary, '摘要已修订');
  assert.deepEqual(payload.keyEvents, ['事件一', '事件二']);
  assert.deepEqual(payload.characterChanges, ['人物决断']);
  assert.deepEqual(payload.newFacts, ['事实一', '事实二']);
  assert.equal(payload.chapterVersionId, 'version-a');
  assert.deepEqual(writes[1].body, {});
  assert.equal('canonStatus' in payload, false);
  assert.equal(writes.some(({ path }) => path.includes('confirm')), false);
});

test('A2 standalone save clears dirty state and discard never writes a chapter version', async () => {
  const changed = mock.fn(async () => {});
  const { dialog, writes } = setupChapterAi({ onDraftsChanged: changed });
  fireEvent.change(dialog.getByRole('textbox', { name: '章节正文草案内容' }), { target: { value: '单独保存的修订' } });
  fireEvent.click(dialog.getByRole('button', { name: '保存修改' }));
  await waitFor(() => assert.equal(changed.mock.callCount(), 1));
  await waitFor(() => assert.equal(dialog.queryByRole('button', { name: '保存修改' }), null));
  fireEvent.click(dialog.getByRole('button', { name: '丢弃草案' }));
  await screen.findByText('确认丢弃这份章节正文草案？');
  fireEvent.click(screen.getByRole('button', { name: '确定' }));
  await waitFor(() => assert.equal(changed.mock.callCount(), 2));
  assert.deepEqual(writes.map(({ method, path }) => [method, path]), [
    ['PATCH', '/ai-drafts/chapter-version-draft'], ['POST', '/ai-drafts/chapter-version-draft/discard'],
  ]);
  assert.equal(dialog.queryByRole('textbox', { name: '章节正文草案内容' }), null);
});

test('A1 scene review indexes one focused editor and offers a read-only overview with direct editing jumps', async () => {
  const { dialog, writes } = setupSceneAi();
  assert.equal(dialog.getAllByRole('textbox', { name: '场景标题' }).length, 1);
  const index = within(dialog.getByRole('navigation', { name: '候选场景索引' }));
  assert.equal(index.getAllByRole('checkbox').length, 3);
  assert.ok(index.getByRole('checkbox', { name: '第 3 场' }));
  fireEvent.click(index.getByRole('button', { name: '钟楼对峙' }));
  assert.equal(dialog.getByRole<HTMLInputElement>('textbox', { name: '场景标题' }).value, '钟楼对峙');
  assert.equal(index.getByRole('button', { name: '钟楼对峙' }).getAttribute('aria-current'), 'true');
  fireEvent.change(dialog.getByRole('textbox', { name: '场景目标' }), { target: { value: '作者改过的旧案目标' } });
  fireEvent.click(dialog.getByRole('button', { name: '总览阅读' }));
  const overview = within(dialog.getByRole('region', { name: '候选场景总览' }));
  assert.equal(overview.queryAllByRole('textbox').length, 0);
  assert.equal(dialog.queryByRole('textbox', { name: '场景标题' }), null);
  assert.ok(overview.getByRole('heading', { name: '雨夜归港' }));
  assert.ok(overview.getByText(/林砚/));
  assert.ok(overview.getByText(/旧码头/));
  assert.ok(overview.getByText('作者改过的旧案目标', { exact: false }));
  assert.ok(overview.getByText('铜钟停摆，旧友现身。'));
  fireEvent.click(overview.getAllByRole('button', { name: '细修此场' })[2]);
  assert.equal(dialog.getByRole<HTMLInputElement>('textbox', { name: '场景标题' }).value, '潮汐密约');
  fireEvent.click(index.getByRole('button', { name: '钟楼对峙' }));
  assert.equal(dialog.getByRole<HTMLTextAreaElement>('textbox', { name: '场景目标' }).value, '作者改过的旧案目标');
  assert.equal(writes.length, 0, 'navigation and overview never apply or save an unreviewed draft');
});

test('A1 edited candidates save in full before applying only checked indexes', async () => {
  const applied = mock.fn(async () => {}), closed = mock.fn();
  const { dialog, writes } = setupSceneAi({ onApplied: applied, onClose: closed });
  const index = within(dialog.getByRole('navigation', { name: '候选场景索引' }));
  fireEvent.click(index.getByRole('checkbox', { name: '第 3 场' }));
  fireEvent.change(dialog.getByRole('textbox', { name: '场景标题' }), { target: { value: '雨夜归港修订' } });
  fireEvent.click(index.getByRole('button', { name: '钟楼对峙' }));
  fireEvent.change(dialog.getByRole('textbox', { name: '情节大纲' }), { target: { value: '作者修订钟楼大纲' } });
  fireEvent.click(dialog.getByRole('button', { name: '应用所选 2 场到本章' }));
  await waitFor(() => assert.equal(applied.mock.callCount(), 1));
  assert.deepEqual(writes.map(({ path, method }) => [method, path]), [
    ['PATCH', '/ai-drafts/scene-candidates'], ['POST', '/ai-drafts/scene-candidates/apply'],
  ]);
  const payload = writes[0].body.payload as { scenes: typeof sceneCandidates };
  assert.equal(payload.scenes.length, 3);
  assert.equal(payload.scenes[0].title, '雨夜归港修订');
  assert.equal(payload.scenes[1].outline, '作者修订钟楼大纲');
  assert.deepEqual(writes[1].body, { selectedIndexes: [1, 2] });
  assert.equal(closed.mock.callCount(), 1);
});

test('A1 ribbon is the only feedback entry and saves edits before feedback regeneration', async () => {
  mock.method(globalThis, 'EventSource', class { addEventListener() {} close() {} } as unknown as typeof EventSource);
  const { dialog, writes } = setupSceneAi();
  assert.equal(dialog.queryByRole('button', { name: '按反馈重新生成' }), null);
  assert.equal(dialog.queryByRole('textbox', { name: /不满意/ }), null);
  assert.equal(document.querySelector('.spirit-scene-ai-feedback-box'), null);
  assert.equal(dialog.getAllByRole('textbox', { name: '重拟批注' }).length, 1);
  fireEvent.change(dialog.getByRole('textbox', { name: '场景标题' }), { target: { value: '作者修改雨夜' } });
  fireEvent.change(dialog.getByRole('textbox', { name: '重拟批注' }), { target: { value: '加强暗哨压迫感' } });
  fireEvent.click(dialog.getByRole('button', { name: '按批注重拟' }));
  await waitFor(() => assert.ok(writes.some(({ path }) => path.endsWith('/stream'))));
  assert.deepEqual(writes.map(({ method, path }) => [method, path]), [
    ['PATCH', '/ai-drafts/scene-candidates'], ['POST', '/ai-drafts/generation/chapter-scenes/stream'],
  ]);
  assert.equal((writes[0].body.payload as { scenes: typeof sceneCandidates }).scenes[0].title, '作者修改雨夜');
  assert.equal(writes[1].body.sourceDraftId, 'scene-candidates');
  assert.equal(writes[1].body.feedback, '加强暗哨压迫感');
  assert.equal(writes[1].body.count, 3);
});

test('A1 add and remove keep focus and checked candidate indexes aligned, including an empty draft', async () => {
  const { dialog, writes, props, rerender } = setupSceneAi();
  const index = within(dialog.getByRole('navigation', { name: '候选场景索引' }));
  fireEvent.click(index.getByRole('checkbox', { name: '第 3 场' }));
  fireEvent.click(index.getByRole('button', { name: '潮汐密约' }));
  fireEvent.click(dialog.getByRole('button', { name: '移除当前场景' }));
  assert.equal(dialog.getByRole<HTMLInputElement>('textbox', { name: '场景标题' }).value, '钟楼对峙');
  fireEvent.click(index.getByRole('button', { name: '雨夜归港' }));
  fireEvent.click(dialog.getByRole('button', { name: '移除当前场景' }));
  assert.equal(index.getAllByRole('checkbox').length, 1);
  assert.equal((index.getByRole('checkbox', { name: '第 3 场' }) as HTMLInputElement).checked, true);
  fireEvent.click(dialog.getByRole('button', { name: '总览阅读' }));
  fireEvent.click(dialog.getByRole('button', { name: '补加一场' }));
  assert.equal(dialog.getByRole<HTMLInputElement>('textbox', { name: '场景标题' }).value, '新增场景 2');
  assert.equal((index.getByRole('checkbox', { name: '第 4 场' }) as HTMLInputElement).checked, true);
  fireEvent.click(dialog.getByRole('button', { name: '应用所选 2 场到本章' }));
  await waitFor(() => assert.ok(writes.some(({ path }) => path.endsWith('/apply'))));
  assert.deepEqual(writes.find(({ path }) => path.endsWith('/apply'))!.body, { selectedIndexes: [0, 1] });
  rerender(<ChapterSceneAiDialog {...props} chapter={{ ...props.chapter, id: 'empty-chapter' }}
    pendingDraft={{ ...props.pendingDraft!, targetId: 'empty-chapter', payload: { scenes: [] } }} />);
  const emptyDialog = within(screen.getByRole('dialog'));
  assert.equal(emptyDialog.queryByRole('textbox', { name: '场景标题' }), null);
  assert.ok(emptyDialog.getByText('暂无候选场景，可补加一场。'));
  assert.equal((emptyDialog.getByRole('button', { name: '应用所选 0 场到本章' }) as HTMLButtonElement).disabled, true);
  fireEvent.click(emptyDialog.getByRole('button', { name: '补加一场' }));
  assert.equal(emptyDialog.getByRole<HTMLInputElement>('textbox', { name: '场景标题' }).value, '新增场景 1');
});

test('A1 focus and overview switches preserve the original unsaved-close protection', async () => {
  const closed = mock.fn();
  const { dialog, writes } = setupSceneAi({ onClose: closed });
  fireEvent.change(dialog.getByRole('textbox', { name: '场景目标' }), { target: { value: '未保存的场景目标' } });
  fireEvent.click(dialog.getByRole('button', { name: '总览阅读' }));
  fireEvent.click(dialog.getByRole('button', { name: '收起夹页' }));
  assert.equal(closed.mock.callCount(), 0);
  assert.ok(dialog.getByRole('alert').textContent?.includes('未保存修改'));
  fireEvent.click(dialog.getByRole('button', { name: '继续执笔' }));
  fireEvent.click(dialog.getByRole('button', { name: '逐条细修' }));
  assert.equal(dialog.getByRole<HTMLTextAreaElement>('textbox', { name: '场景目标' }).value, '未保存的场景目标');
  assert.equal(writes.length, 0);
  fireEvent.click(dialog.getByRole('button', { name: '稍后处理' }));
  fireEvent.click(dialog.getByRole('button', { name: '放弃修改并收起' }));
  assert.equal(closed.mock.callCount(), 1);
});

test('A1 single scene plan keeps comparison, save-before-apply, and activate selection', async () => {
  const { dialog, writes } = setupSceneAi({
    mode: 'scene_plan', scene, currentPlan: { id: 'current-plan', goal: '当前计划目标', outline: '原稿大纲' } as ChapterSceneAiDialogProps['currentPlan'],
    pendingDraft: { ...draft, payload: { goal: '候选计划目标', outline: '候选计划大纲' } },
  });
  assert.equal(dialog.queryByRole('textbox', { name: /不满意/ }), null);
  fireEvent.change(dialog.getByRole('textbox', { name: '场景目标' }), { target: { value: '新计划目标' } });
  fireEvent.click(dialog.getByRole('button', { name: '对照原文' }));
  assert.ok(dialog.getByRole('complementary', { name: '原文对照' }).textContent?.includes('原稿大纲'));
  assert.equal(dialog.getByRole<HTMLTextAreaElement>('textbox', { name: '场景目标' }).value, '新计划目标');
  fireEvent.click(dialog.getByRole('checkbox', { name: '应用后设为当前计划' }));
  fireEvent.click(dialog.getByRole('button', { name: '应用到本场计划' }));
  await waitFor(() => assert.ok(writes.some(({ path }) => path.endsWith('/apply'))));
  assert.deepEqual(writes.map(({ method, path }) => [method, path]), [
    ['PATCH', '/ai-drafts/plan-draft'], ['POST', '/ai-drafts/plan-draft/apply'],
  ]);
  assert.equal((writes[0].body.payload as { goal: string }).goal, '新计划目标');
  assert.deepEqual(writes[1].body, { activate: false });
});

test('A1 previous and next navigation preserve edits, and zero checked candidates cannot apply', async () => {
  const { dialog, writes } = setupSceneAi();
  assert.equal((dialog.getByRole('button', { name: '上一场' }) as HTMLButtonElement).disabled, true);
  fireEvent.change(dialog.getByRole('textbox', { name: '场景标题' }), { target: { value: '雨夜归港保留修改' } });
  fireEvent.click(dialog.getByRole('button', { name: '下一场' }));
  assert.equal(dialog.getByRole<HTMLInputElement>('textbox', { name: '场景标题' }).value, '钟楼对峙');
  fireEvent.click(dialog.getByRole('button', { name: '下一场' }));
  assert.equal((dialog.getByRole('button', { name: '下一场' }) as HTMLButtonElement).disabled, true);
  fireEvent.click(dialog.getByRole('button', { name: '上一场' }));
  fireEvent.click(dialog.getByRole('button', { name: '上一场' }));
  assert.equal(dialog.getByRole<HTMLInputElement>('textbox', { name: '场景标题' }).value, '雨夜归港保留修改');
  const index = within(dialog.getByRole('navigation', { name: '候选场景索引' }));
  for (const checkbox of index.getAllByRole('checkbox')) fireEvent.click(checkbox);
  const apply = dialog.getByRole<HTMLButtonElement>('button', { name: '应用所选 0 场到本章' });
  assert.equal(apply.disabled, true);
  fireEvent.click(apply);
  assert.equal(writes.length, 0);
});

test('A1 standalone save keeps skipped candidates, and discard never applies the draft', async () => {
  const changed = mock.fn(async () => {}), closed = mock.fn();
  const { dialog, writes } = setupSceneAi({ onDraftsChanged: changed, onClose: closed });
  const index = within(dialog.getByRole('navigation', { name: '候选场景索引' }));
  fireEvent.click(index.getByRole('checkbox', { name: '第 3 场' }));
  fireEvent.change(dialog.getByRole('textbox', { name: '场景目标' }), { target: { value: '未勾选场景也保留修订' } });
  fireEvent.click(dialog.getByRole('button', { name: '保存草案修改' }));
  await waitFor(() => assert.equal(changed.mock.callCount(), 1));
  assert.equal((writes[0].body.payload as { scenes: typeof sceneCandidates }).scenes[0].goal, '未勾选场景也保留修订');
  await waitFor(() => assert.equal((dialog.getByRole('button', { name: '保存草案修改' }) as HTMLButtonElement).disabled, true));
  assert.equal((index.getByRole('checkbox', { name: '第 3 场' }) as HTMLInputElement).checked, false);
  await waitFor(() => assert.equal((dialog.getByRole('button', { name: '丢弃草案' }) as HTMLButtonElement).disabled, false));
  fireEvent.click(dialog.getByRole('button', { name: '丢弃草案' }));
  await screen.findByText('确认丢弃这份草案？');
  fireEvent.click(screen.getByRole('button', { name: '确定' }));
  await waitFor(() => assert.equal(changed.mock.callCount(), 2));
  assert.deepEqual(writes.map(({ method, path }) => [method, path]), [
    ['PATCH', '/ai-drafts/scene-candidates'], ['POST', '/ai-drafts/scene-candidates/discard'],
  ]);
  assert.equal(dialog.queryByRole('button', { name: /应用所选/ }), null);
  assert.equal(closed.mock.callCount(), 0);
});

test('T06 memo panels skip unrelated modal state but react to selection and new resource writes', async () => {
  const calls = setup({ withDraft: true, secondScene: true, sceneCurrentPlanId: 'memo-ready',
    scenePlans: [{ id: 'memo-ready', sceneId: scene.id, goal: 'Memo resources settled', canonStatus: 'draft', createdAt: updatedAt, updatedAt }] });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  tab('写作流');
  await screen.findAllByText('Memo resources settled');
  assert.ok(renderMetrics.__t06FlowRenders > 0 && renderMetrics.__t06ContextRenders > 0);
  const before = { flow: renderMetrics.__t06FlowRenders, context: renderMetrics.__t06ContextRenders };
  fireEvent.click(screen.getByRole('button', { name: '编辑元信息' }));
  const dialog = await screen.findByRole('dialog', { name: '编辑章节' });
  fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
  assert.equal(renderMetrics.__t06FlowRenders - before.flow, 0);
  assert.equal(renderMetrics.__t06ContextRenders - before.context, 0);
  fireEvent.click(screen.getAllByRole('button', { name: /Scene B/ })[0]);
  await waitFor(() => assert.ok(calls.some(call => call.path === '/scenes/scene-b/plans')));
  assert.ok(renderMetrics.__t06FlowRenders > before.flow, 'memo responds to the current selected scene');
  fireEvent.click(screen.getByRole('button', { name: /新增计划/ }));
  const editor = await screen.findByRole('region', { name: '新增场景计划' });
  fireEvent.change(within(editor).getByLabelText('目标'), { target: { value: 'Scene B latest plan' } });
  fireEvent.click(within(editor).getByRole('button', { name: '保存' }));
  await waitFor(() => assert.ok(calls.some(call => call.method === 'POST' && call.path === '/scenes/scene-b/plans')));
  assert.equal(calls.some(call => call.method === 'POST' && call.path === '/scenes/scene-a/plans'), false);
  tab('章节正文');
  await screen.findByRole('textbox', { name: '章节正文' });
  const stable = { navigator: renderMetrics.__t06NavigatorRenders, context: renderMetrics.__t06ContextRenders };
  for (let index = 0; index < 10; index++) fireEvent.change(body(), { target: { value: `latest body ${index}` } });
  assert.equal(renderMetrics.__t06NavigatorRenders, stable.navigator);
  assert.equal(renderMetrics.__t06ContextRenders, stable.context);
  console.log('T06 memo actual renders: modal Flow=0 Context=0; scene selection updates Flow; new plan writes scene-b; ten inputs Navigator=0 Context=0');
});

test('T06 stable selection callbacks read the newest committed tab and unsaved guard', async () => {
  let latest!: ReturnType<typeof useChapterSelection>;
  const onTab = mock.fn();
  const confirm = mock.method(window, 'confirm', () => false);
  function Harness({ tab }: { tab: 'flow' | 'body' }) {
    const guard = useUnsavedChangesGuard();
    latest = useChapterSelection({ activeTab: tab, sceneTab: 'plan', selectedChapterId: 'a', selectedSceneId: 'scene-a',
      unsavedGuard: guard, setActiveTabLocal: onTab, setSceneTabLocal: () => {}, setSelectedChapterId: () => {},
      setSelectedSceneId: () => {}, setSceneFilter: () => {}, closeInlineResource: () => {}, closeInlineSummary: () => {} });
    return <button onClick={() => guard.markDirty('scene-resource')}>dirty selection</button>;
  }
  const { rerender } = render(<Harness tab="body" />);
  const action = latest.setActiveTab;
  rerender(<Harness tab="flow" />);
  assert.equal(latest.setActiveTab, action);
  fireEvent.click(screen.getByRole('button', { name: 'dirty selection' }));
  assert.equal(action('body'), false);
  assert.equal(confirm.mock.callCount(), 1);
  assert.equal(onTab.mock.callCount(), 0);
});

test('T06 ten body edits render only the body subtree and returning chapters hits the cached profile', async () => {
  const calls = setup();
  await waitFor(() => assert.equal(body().value, 'Server A'));
  await waitFor(() => assert.equal(calls.filter(call => call.path === '/chapters/a/scenes').length, 1));
  switchToB();
  await waitFor(() => assert.equal(body().value, 'Server B'));
  fireEvent.click(screen.getByRole('button', { name: /Chapter A/ }));
  await waitFor(() => assert.equal(body().value, 'Server A'));
  assert.equal(calls.filter(call => call.path === '/chapters/a/profile').length, 1);
  assert.equal(calls.filter(call => call.path === '/chapters/b/profile').length, 1);
  assert.ok(renderMetrics.__t06NavigatorRenders > 0, 'the actual Navigator function is instrumented');
  assert.ok(renderMetrics.__t06WorkspaceRenders > 0, 'the actual workspace function is instrumented');
  const before = { navigator: renderMetrics.__t06NavigatorRenders, workspace: renderMetrics.__t06WorkspaceRenders };
  for (let index = 1; index <= 10; index++) fireEvent.change(body(), { target: { value: `Server A${'字'.repeat(index)}` } });
  assert.equal(body().value, `Server A${'字'.repeat(10)}`);
  assert.equal(renderMetrics.__t06NavigatorRenders - before.navigator, 0);
  assert.equal(renderMetrics.__t06WorkspaceRenders - before.workspace, 0);
  console.log('T06 actual render counters: ten inputs Navigator=0 Workspace=0; A→B→A profiles A=1 B=1');
});

test('T06 scene visits load only visible history and revisiting cached scenes makes no request', async () => {
  const calls = setup({ withDraft: true, secondScene: true });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  tab('写作流');
  await waitFor(() => assert.ok(calls.some(call => call.path === '/scenes/scene-a/plans')));
  const before = calls.length;
  fireEvent.click(screen.getAllByRole('button', { name: /Scene B/ })[0]);
  await waitFor(() => assert.ok(calls.some(call => call.path === '/scenes/scene-b/plans')));
  assert.ok(calls.length - before <= 2, `scene first visit made ${calls.length - before} requests`);
  const cached = calls.length;
  fireEvent.click(screen.getAllByRole('button', { name: /Scene A/ })[0]);
  await waitFor(() => assert.ok(screen.getAllByText('Scene A').length));
  assert.equal(calls.length - cached, 0);
  console.log(`T06 scene visible-tab HTTP: first B=${cached - before}, cached A=0; chapter preload profiles counted separately=${calls.filter(call => /\/scenes\/.*\/profile$/.test(call.path)).length}`);
});

test('T06 failed chapter activation keeps body and retry reuses the saved version', async () => {
  let attempts = 0;
  const calls = setup({ activate: () => { if (++attempts === 1) throw new Error('activation unavailable'); return chapters[0]; } });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  fireEvent.change(body(), { target: { value: 'Persistent local body' } });
  save();
  await screen.findAllByText('activation unavailable');
  assert.equal(body().value, 'Persistent local body');
  save();
  await waitFor(() => assert.equal(attempts, 2));
  assert.equal(calls.filter(call => call.method === 'POST' && call.path === '/chapters/a/versions').length, 1);
});

test('T06 failed chapter snapshot exposes error-only retry and recovers server body', async () => {
  let fail = true;
  setup({ getProfile: chapter => { if (fail) throw new Error('profile unavailable'); return profile(chapter); } });
  await screen.findByRole('button', { name: '重试章节读取' });
  fail = false;
  fireEvent.click(screen.getByRole('button', { name: '重试章节读取' }));
  await waitFor(() => assert.equal(body().value, 'Server A'));
  assert.equal(screen.queryByRole('button', { name: '重试章节读取' }), null);
});

test('T06 successful save retains its new body across failed profile sync and retries without another version', async () => {
  let saved = false, failSync = true;
  const nextVersion = { id: 'saved-new', chapterId: 'a', content: '作者已保存新正文', source: 'user', createdAt: updatedAt, updatedAt };
  const calls = setup({ save: Promise.resolve(nextVersion), activate: () => { saved = true; return chapters[0]; },
    getProfile: chapter => {
      if (chapter.id !== 'a' || !saved) return profile(chapter);
      if (failSync) throw new Error('independent refresh failure');
      return { ...profile(chapter), currentVersion: nextVersion, versions: [nextVersion] };
    } });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  fireEvent.change(body(), { target: { value: nextVersion.content } });
  save();
  await screen.findByRole('button', { name: '重试章节读取' });
  assert.equal(body().value, nextVersion.content);
  failSync = false;
  save();
  await waitFor(() => assert.equal(calls.filter(call => call.path === '/chapters/a/profile').length, 3));
  assert.equal(calls.filter(call => call.method === 'POST' && call.path === '/chapters/a/versions').length, 1);
  assert.equal(calls.filter(call => call.method === 'POST' && call.path.endsWith('/activate')).length, 1);
  assert.equal(body().value, nextVersion.content);
});

test('T06 failed post-save sync preserves later edits and they create the next version', async () => {
  const persisted = deferred<unknown>();
  let activated = false, failSync = true;
  const calls = setup({ save: persisted.promise, withNavigation: true, activate: () => { activated = true; return chapters[0]; },
    getProfile: chapter => { if (activated && failSync) throw new Error('post-save sync unavailable'); return profile(chapter); } });
  const confirm = mock.method(window, 'confirm', () => false);
  await waitFor(() => assert.equal(body().value, 'Server A'));
  fireEvent.change(body(), { target: { value: 'submitted body' } });
  save();
  await waitFor(() => assert.equal(calls.filter(call => call.path === '/chapters/a/versions').length, 1));
  fireEvent.change(body(), { target: { value: 'later body' } });
  await act(async () => persisted.resolve({ id: 'saved-new', chapterId: 'a', content: 'submitted body' }));
  await screen.findAllByText('章节正文已保存，资料同步失败');
  assert.equal(body().value, 'later body');
  switchToB();
  assert.equal(confirm.mock.callCount(), 1);
  assert.equal(body().value, 'later body');
  failSync = false;
  save();
  await waitFor(() => assert.equal(calls.filter(call => call.path === '/chapters/a/versions').length, 2));
  assert.equal(calls.filter(call => call.path === '/chapters/a/versions')[1].body && (calls.filter(call => call.path === '/chapters/a/versions')[1].body as { content: string }).content, 'later body');
});

test('closing a fragment sheet clears its instruction before resuming an existing draft', async () => {
  setup({ aiDrafts: [{ ...draft, id: 'body-draft', targetType: 'chapter_version', targetId: 'a',
    payload: { content: '已保存的正文候选', changeSummary: '待审版本' } }] });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  act(() => bookSpiritBus.dispatchBookSpiritCommand(projectId, {
    section: 'chapters', action: 'chapter-ai', mode: 'chapter_version', chapterId: 'a',
    instruction: '只润色窗边那一段', originalText: '旧选区原文', writeMode: 'polish',
  }));
  assert.equal(screen.getByRole<HTMLTextAreaElement>('textbox', { name: '写作与润色要求（可选）' }).value, '只润色窗边那一段');
  fireEvent.click(screen.getByRole('button', { name: '收起夹页' }));
  fireEvent.click(screen.getByRole('button', { name: '查看草稿' }));
  fireEvent.click(await screen.findByRole('button', { name: '审阅编辑' }));
  assert.equal(screen.getByRole<HTMLTextAreaElement>('textbox', { name: '章节正文草案内容' }).value, '已保存的正文候选');
  assert.equal(screen.queryByText('旧选区原文'), null);
});

test('switching from a fragment summary request to body drafting clears its scope', async () => {
  setup({ getProfile: chapter => ({ ...profile(chapter), currentVersion: null, versions: [] }) });
  await waitFor(() => assert.equal(body().value, ''));
  act(() => bookSpiritBus.dispatchBookSpiritCommand(projectId, {
    section: 'chapters', action: 'chapter-ai', mode: 'chapter_summary', chapterId: 'a',
    instruction: '仅总结所选片段', originalText: '上一项的原文',
  }));
  assert.equal(screen.getByRole<HTMLTextAreaElement>('textbox', { name: '提炼侧重点（可选）' }).value, '仅总结所选片段');
  fireEvent.click(screen.getByRole('button', { name: '先去 AI 起草章节正文' }));
  assert.equal(screen.getByRole<HTMLTextAreaElement>('textbox', { name: '写作与润色要求（可选）' }).value, '');
  assert.equal(screen.queryByText('上一项的原文'), null);
});

test('automatic first-chapter selection retains progress for other chapters', async () => {
  const delayed = deferred<ChapterProfile>();
  setup({ withoutChapterId: true, getProfile: chapter => chapter.id === 'b' ? delayed.promise : profile(chapter) });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  await act(async () => { delayed.resolve(profile(chapters[1])); });
  await waitFor(() => assert.ok(screen.getByRole('button', { name: /Chapter B/ }).classList.contains('is-blocked')));
  fireEvent.click(screen.getAllByRole('button', { name: '有阻塞' })[0]);
  assert.ok(screen.getByRole('button', { name: /Chapter B/ }));
});

test('three chapters use one progress request and load real scenes and profiles only for the selected chapter', async () => {
  const calls = setup({ chapterItems: [...chapters, { ...chapters[1], id: 'c', title: 'Chapter C', orderIndex: 2 }], withDraft: true });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  assert.equal(calls.filter(call => /\/(plans|versions|summaries|handoffs)$/.test(call.path)).length, 0);
  tab('写作流');
  await waitFor(() => assert.ok(calls.some(call => call.path === '/scenes/scene-a/plans')));
  assert.equal(calls.filter(call => call.path === '/chapters/progress').length, 1);
  assert.equal(calls.filter(call => /^\/chapters\/[bc]\/(profile|scenes)$/.test(call.path)).length, 0);
  assert.equal(calls.filter(call => call.path === '/chapters/a/scenes').length, 1);
  assert.equal(calls.filter(call => call.path === '/scenes/scene-a/profile').length, 1);
  console.log(`T01 three-chapter UI HTTP: total=${calls.length}, progress=1, nonselected profiles/scenes=0, selected scenes=1, selected scene profile=1`);
});

test('failed batch progress leaves other chapters unknown', async () => {
  const calls = setup({ progressError: true });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  await waitFor(() => assert.equal(calls.filter(call => call.path === '/chapters/progress').length, 1));
  assert.equal(screen.getByRole('button', { name: /Chapter B/ }).classList.contains('is-blocked'), false);
});

test('failed progress refresh preserves loaded data and failed selected scenes remain unknown', async () => {
  let fail = false;
  mock.method(globalThis, 'fetch', async (input: string) => {
    if (input.endsWith('/chapters/progress')) {
      return fail ? Response.json({ message: 'unavailable' }, { status: 503 }) : Response.json({ items: [{
        chapterId: 'b', hasConfirmedSummary: true, sceneCount: 2, currentVersionCount: 2,
        confirmedSummaryCount: 2, confirmedHandoffCount: 2, scenes: [],
      }] });
    }
    if (input.endsWith('/chapters/a/scenes')) return Response.json({ message: 'unavailable' }, { status: 503 });
    return Response.json([]);
  });
  function ReadHarness() {
    const chapterScope = React.useRef({ id: 'a' });
    const selectedSceneRef = React.useRef<string>();
    const ignoreSelection = React.useCallback(() => {}, []);
    const reads = useChapterWorkspaceReads({
      projectId, selectedChapterId: 'a', chapterScope, selectedSceneRef,
      setSelectedChapterId: ignoreSelection, setSelectedSceneId: ignoreSelection, hasDirtyBody: () => false,
    });
    return <>
      <output data-testid="read-progress">{JSON.stringify(reads.list.chapterProgress)}</output>
      <button onClick={() => reads.actions.refreshAllChapterProgress()}>Test progress refresh</button>
      <button onClick={() => reads.actions.refreshSelectedChapterScenes('a')}>Test scenes refresh</button>
    </>;
  }
  render(<ReadHarness />);
  await waitFor(() => assert.equal(JSON.parse(screen.getByTestId('read-progress').textContent!).b?.sceneCount, 2));
  const original = screen.getByTestId('read-progress').textContent;
  fail = true;
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Test progress refresh' })); });
  assert.equal(screen.getByTestId('read-progress').textContent, original);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Test scenes refresh' })); });
  assert.equal(screen.getByTestId('read-progress').textContent, original);
  assert.equal(JSON.parse(original!).a, undefined);
});

test('chapter summary keeps edits made during save and next save updates the created summary', async () => {
  const calls = setup();
  const existingFetch = globalThis.fetch;
  const pending = deferred<unknown>();
  const writes: { method: string; path: string }[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if ((input.endsWith('/summaries') || input.includes('/chapter-summaries/')) && (init?.method === 'POST' || init?.method === 'PATCH')) {
      writes.push({ method: init.method, path: input });
      return Response.json(writes.length === 1 ? await pending.promise : { id: 'saved-summary', summary: '新摘要' });
    }
    return existingFetch(input, init);
  });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  tab('章节摘要');
  fireEvent.click(screen.getByRole('button', { name: /新增章节摘要/ }));
  const textarea = await screen.findByRole('textbox', { name: '章节摘要' });
  fireEvent.change(textarea, { target: { value: '提交摘要' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.equal(writes.length, 1));
  fireEvent.change(textarea, { target: { value: '新摘要' } });
  await act(async () => { pending.resolve({ id: 'saved-summary', summary: '提交摘要' }); });
  assert.equal(screen.getByRole('textbox', { name: '章节摘要' }), textarea);
  assert.equal((textarea as HTMLTextAreaElement).value, '新摘要');
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.equal(writes.length, 2));
  assert.deepEqual(writes.map(write => write.method), ['POST', 'PATCH']);
  assert.ok(writes[1].path.endsWith('/chapter-summaries/saved-summary'));
  assert.ok(calls.length > 0);
});

test('chapter scene resource preserves later edits and updates its created plan', async () => {
  setup({ withDraft: true });
  const existingFetch = globalThis.fetch;
  const pending = deferred<unknown>();
  const writes: { method: string; path: string }[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if ((input.endsWith('/scenes/scene-a/plans') || input.endsWith('/scene-plans/saved-plan'))
      && (init?.method === 'POST' || init?.method === 'PATCH')) {
      writes.push({ method: init.method, path: input });
      return Response.json(writes.length === 1 ? await pending.promise : { id: 'saved-plan', goal: '新目标' });
    }
    return existingFetch(input, init);
  });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  tab('写作流');
  fireEvent.click(screen.getByRole('button', { name: /新增计划/ }));
  const textarea = await screen.findByRole('textbox', { name: '目标' });
  fireEvent.change(textarea, { target: { value: '提交目标' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.equal(writes.length, 1));
  fireEvent.change(textarea, { target: { value: '新目标' } });
  await act(async () => { pending.resolve({ id: 'saved-plan', goal: '提交目标' }); });
  assert.equal(screen.getByRole('textbox', { name: '目标' }), textarea);
  assert.equal((textarea as HTMLTextAreaElement).value, '新目标');
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.equal(writes.length, 2));
  assert.deepEqual(writes.map(write => write.method), ['POST', 'PATCH']);
  assert.ok(writes[1].path.endsWith('/scene-plans/saved-plan'));
});

test('late summary create cannot adopt a newly opened summary session', async () => {
  setup();
  const existingFetch = globalThis.fetch;
  const pending = deferred<unknown>();
  let submitted = false;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (input.endsWith('/summaries') && init?.method === 'POST') {
      submitted = true;
      return Response.json(await pending.promise);
    }
    return existingFetch(input, init);
  });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  tab('章节摘要');
  fireEvent.click(screen.getByRole('button', { name: /新增章节摘要/ }));
  fireEvent.change(await screen.findByRole('textbox', { name: '章节摘要' }), { target: { value: '第一份' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.ok(submitted));
  mock.method(window, 'confirm', () => true);
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByRole('button', { name: '放弃修改' }));
  assert.equal(screen.queryByRole('textbox', { name: '章节摘要' }), null);
  fireEvent.click(screen.getByRole('button', { name: /新增章节摘要/ }));
  const next = await screen.findByRole('textbox', { name: '章节摘要' });
  fireEvent.change(next, { target: { value: '独立的新摘要' } });
  await act(async () => { pending.resolve({ id: 'first-summary', summary: '第一份' }); });
  assert.ok(screen.getByRole('region', { name: '新增章节摘要' }));
  assert.equal(screen.getByRole('textbox', { name: '章节摘要' }), next);
  assert.equal((next as HTMLTextAreaElement).value, '独立的新摘要');
});

test('current scene plan exposes every writing field without changing saved records', async () => {
  const fields = {
    goal: '追到钟楼',
    outline: '沿着钟声寻找失踪人',
    conflict: '守夜人阻拦',
    choice: '放下证据去救人',
    consequence: '电报被潮水浸没',
    readerPromise: '父亲留下的信号',
    readerPayoff: '钟芯上刻着名字',
    nextHook: '下一声钟响来自海底',
  };
  const calls = setup({
    withDraft: true,
    scenePlans: [{ id: 'plan-a', title: '钟楼计划', ...fields }],
    sceneCurrentPlanId: 'plan-a',
    sceneProfile: () => ({
      scene: { ...scene, currentPlanId: 'plan-a', goal: fields.goal },
      currentPlan: { id: 'plan-a', title: '钟楼计划', ...fields },
    }),
  });
  await screen.findByRole('tab', { name: '写作流' });
  tab('写作流');
  const plan = await screen.findByRole('article', { name: '当前场景计划' });
  for (const value of Object.values(fields)) assert.ok(plan.textContent?.includes(value));
  assert.equal(calls.some((call) => call.method !== 'GET'), false);
  fireEvent.click(plan.querySelector('button')!);
  await screen.findByRole('region', { name: '编辑场景计划' });
  assert.equal(screen.queryByRole('dialog', { name: '编辑场景计划' }), null);
  assert.equal((screen.getByLabelText('目标') as HTMLTextAreaElement).value, fields.goal);
});

test('inline scene resource exit keeps the same input until discard is accepted', async () => {
  setup({ withDraft: true });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  tab('写作流');
  fireEvent.click(screen.getByRole('button', { name: /新增计划/ }));
  const goal = await screen.findByRole('textbox', { name: '目标' });
  fireEvent.change(goal, { target: { value: '保留这场的计划' } });
  assert.equal(screen.queryByRole('dialog', { name: '新增场景计划' }), null);
  assert.ok(screen.getByRole('region', { name: '新增场景计划' }));
  assert.ok(document.querySelector('aside.spirit-chapter-nav-card'));
  assert.ok(screen.getAllByRole('button', { name: /#0 Scene A/ }).some(button => button.classList.contains('spirit-scene-slip')));
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  assert.ok(screen.getByText('这份纸页有未保存的修改。'));
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
  assert.equal(screen.getByRole('textbox', { name: '目标' }), goal);
  assert.equal((goal as HTMLTextAreaElement).value, '保留这场的计划');
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByRole('button', { name: '放弃修改' }));
  assert.equal(screen.queryByRole('textbox', { name: '目标' }), null);
});

test('scene body revision creates a new version and can leave current body active', async () => {
  setup({ withDraft: true });
  const existingFetch = globalThis.fetch;
  const originalVersion = { id: 'original-version', content: '原始场景正文', source: 'user', sceneId: scene.id };
  const writes: { path: string; method: string; body?: Record<string, unknown> }[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') {
      writes.push({ path: input, method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined });
      return Response.json({ id: 'revision-version', content: '修订场景正文' });
    }
    if (input.endsWith('/scenes/scene-a/versions')) return Response.json([originalVersion]);
    return existingFetch(input, init);
  });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  tab('写作流');
  fireEvent.click(screen.getByRole('tab', { name: '正文' }));
  fireEvent.click(await screen.findByRole('button', { name: '修订为新版本' }));
  const content = screen.getByRole('textbox', { name: '正文' });
  assert.equal((content as HTMLTextAreaElement).value, originalVersion.content);
  fireEvent.change(content, { target: { value: '修订场景正文' } });
  fireEvent.click(screen.getByRole('checkbox', { name: '保存后设为当前场景正文' }));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.equal(writes.length, 1));
  assert.equal(writes[0].method, 'POST');
  assert.ok(writes[0].path.endsWith('/scenes/scene-a/versions'));
  assert.equal(writes[0].body?.basedOnVersionId, originalVersion.id);
  assert.equal(writes[0].body?.content, '修订场景正文');
  assert.equal('setCurrent' in writes[0].body!, false);
  await act(async () => { await Promise.resolve(); });
  assert.equal(writes.length, 1);
});

test('accepted chapter switch clears guarding for the discarded inline resource', async () => {
  setup({ withDraft: true, withNavigation: true });
  const confirm = mock.method(window, 'confirm', () => true);
  await waitFor(() => assert.equal(body().value, 'Server A'));
  tab('写作流');
  fireEvent.click(screen.getByRole('button', { name: /新增计划/ }));
  fireEvent.change(await screen.findByRole('textbox', { name: '目标' }), { target: { value: '丢弃的 A 计划' } });
  switchToB();
  await screen.findByRole('heading', { name: /Chapter B/ });
  assert.equal(confirm.mock.callCount(), 1);
  tab('章节正文');
  fireEvent.click(screen.getByRole('button', { name: 'Other module' }));
  assert.equal(confirm.mock.callCount(), 1);
});

function ResourceSessionHarness({ validate, sceneId = scene.id }: { validate: () => Promise<Record<string, unknown>>; sceneId?: string }) {
  const guard = useUnsavedChangesGuard();
  const chapterScope = React.useRef({ id: 'a' });
  const selectedSceneRef = React.useRef(sceneId);
  const [saving, setSaving] = React.useState(false);
  const session = useChapterSceneResources({
    projectId, selectedChapterId: 'a', selectedSceneId: sceneId, selectedScene: { ...scene, id: sceneId },
    chapterScope, selectedSceneRef, unsavedGuard: guard, setSaving,
    onProfileLoaded: () => undefined, refreshAfterSceneChange: async () => undefined,
  });
  return <div>
    <span data-testid="resource-saving">{String(saving)}</span>
    <button onClick={() => {
      session.setEditingSceneResource({ kind: 'plan', mode: 'create', sceneId, formKey: 'old' });
      session.setResourceFormApi({ getValues: () => ({ goal: '旧目标' }), validate } as never);
    }}>打开会话</button>
    <button onClick={session.saveSceneResource}>保存会话</button>
    <button onClick={() => session.setEditingSceneResource({ kind: 'plan', mode: 'create', sceneId: scene.id, formKey: 'new' })}>替换会话</button>
  </div>;
}

test('scene resource ignores late validation and locks duplicate submissions synchronously', async () => {
  const validation = deferred<Record<string, unknown>>();
  const writes: string[] = [];
  let validations = 0;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'POST') writes.push(input);
    return Response.json(input.endsWith('/profile') ? { scene } : []);
  });
  render(<ResourceSessionHarness validate={() => { validations++; return validation.promise; }} />);
  fireEvent.click(screen.getByRole('button', { name: '打开会话' }));
  fireEvent.click(screen.getByRole('button', { name: '保存会话' }));
  fireEvent.click(screen.getByRole('button', { name: '保存会话' }));
  assert.equal(validations, 1);
  fireEvent.click(screen.getByRole('button', { name: '替换会话' }));
  await act(async () => { validation.resolve({ goal: '旧目标' }); });
  assert.deepEqual(writes, []);
});

test('switching scenes releases the old saving indicator and old completion cannot lock the new scene', async () => {
  const validation = deferred<Record<string, unknown>>();
  mock.method(globalThis, 'fetch', async (input: string) => Response.json(input.endsWith('/profile') ? { scene } : []));
  const { rerender } = render(<ResourceSessionHarness validate={() => validation.promise} />);
  fireEvent.click(screen.getByRole('button', { name: '打开会话' }));
  fireEvent.click(screen.getByRole('button', { name: '保存会话' }));
  assert.equal(screen.getByTestId('resource-saving').textContent, 'true');
  rerender(<ResourceSessionHarness validate={async () => ({})} sceneId="scene-b" />);
  assert.equal(screen.getByTestId('resource-saving').textContent, 'false');
  await act(async () => { validation.resolve({ goal: '旧目标' }); });
  assert.equal(screen.getByTestId('resource-saving').textContent, 'false');
});

test('later scene body edits save another version with independent activation', async () => {
  setup({ withDraft: true });
  const existingFetch = globalThis.fetch;
  const pending = deferred<unknown>();
  const writes: string[] = [];
  let creates = 0;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'POST' || init?.method === 'PATCH') {
      writes.push(`${init.method} ${input}`);
      if (input.endsWith('/versions')) return Response.json(++creates === 1 ? await pending.promise : { id: 'body-two', content: '后续正文' });
      return Response.json(scene);
    }
    return existingFetch(input, init);
  });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  tab('写作流');
  fireEvent.click(screen.getByRole('tab', { name: '正文' }));
  fireEvent.click(screen.getByRole('button', { name: /写场景正文/ }));
  const content = screen.getByRole('textbox', { name: '正文' });
  fireEvent.change(content, { target: { value: '首次正文' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.equal(creates, 1));
  fireEvent.change(content, { target: { value: '后续正文' } });
  fireEvent.click(screen.getByRole('checkbox', { name: '保存后设为当前场景正文' }));
  await act(async () => { pending.resolve({ id: 'body-one', content: '首次正文' }); });
  assert.equal(screen.getByRole('textbox', { name: '正文' }), content);
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.equal(creates, 2));
  assert.equal(writes.filter(path => path.endsWith('/activate')).length, 1);
  assert.equal(writes.some(path => path.startsWith('PATCH')), false);
});

test('activation retry updates the saved plan without creating another record', async () => {
  setup({ withDraft: true });
  const existingFetch = globalThis.fetch;
  const writes: string[] = [];
  let activations = 0;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'POST' || init?.method === 'PATCH') {
      writes.push(`${init.method} ${input}`);
      if (input.endsWith('/activate')) {
        activations++;
        if (activations === 1) return Response.json({ message: '激活失败' }, { status: 500 });
        return Response.json(scene);
      }
      return Response.json({ id: 'saved-plan', goal: '已保存目标' });
    }
    return existingFetch(input, init);
  });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  tab('写作流');
  fireEvent.click(screen.getByRole('button', { name: /新增计划/ }));
  fireEvent.change(await screen.findByRole('textbox', { name: '目标' }), { target: { value: '已保存目标' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByRole('region', { name: '编辑场景计划' });
  await waitFor(() => assert.ok(screen.getByRole('region', { name: '编辑场景计划' }).textContent?.includes('激活失败')));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.equal(activations, 2));
  assert.deepEqual(writes.map(write => write.split(' ')[0]), ['POST', 'POST', 'POST']);
});

test('sample novel default chapter appears through the normal chapter API path without demo controls', async () => {
  window.history.replaceState(null, '', `/?view=workspace&projectId=${projectId}&section=chapters`);
  const defaultChapter = { ...chapters[0], id: 'sample-fog-harbor-c01', title: '第1章 失踪灯塔守夜人', goal: '雾港凌晨出现无人值守的红灯，林砚接到父亲十年前留下的同频电报。' };
  const laterChapter = { ...chapters[1], id: 'sample-fog-harbor-c04', title: '第4章 雾钟敲响十三次', goal: '林砚在救人和保留证据之间做第一次不可逆选择。', orderIndex: 4 };
  const sampleScenes = ['归港红灯', '钟房盐花', '潮汐簿暗格', '守夜人来信'].map((title, index) => ({ ...scene, id: `sample-fog-harbor-c01-s${index + 1}`, chapterId: defaultChapter.id, title, orderIndex: index + 1, currentPlanId: `sample-plan-${index + 1}`, currentVersionId: `sample-version-${index + 1}` }));
  const calls: { path: string; method: string }[] = [];
  const originalFetch = globalThis.fetch;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (!input.startsWith(base)) return originalFetch(input, init);
    const path = input.slice(base.length);
    const method = init?.method ?? 'GET';
    calls.push({ path, method });
    let data: unknown = [];
    if (path === '/chapters') data = [defaultChapter, laterChapter];
    else if (path === '/chapters/sample-fog-harbor-c01/profile') data = { ...profile(defaultChapter, '林砚回到雾港时，灯塔红灯还亮着。'), currentSummary: { id: 'chapter-summary', summary: '林砚返乡并找到潮汐簿暗格。', canonStatus: 'confirmed' }, summaries: [{ id: 'chapter-summary', summary: '林砚返乡并找到潮汐簿暗格。', canonStatus: 'confirmed' }] };
    else if (path === '/chapters/sample-fog-harbor-c01/scenes') data = sampleScenes;
    else if (path.startsWith('/scenes/sample-fog-harbor-c01-s') && path.endsWith('/profile')) {
      const sampleScene = sampleScenes.find((item) => path.startsWith(`/scenes/${item.id}/`)) ?? sampleScenes[0];
      data = { scene: sampleScene, currentPlan: { id: sampleScene.currentPlanId, goal: sampleScene.goal }, currentVersion: { id: sampleScene.currentVersionId, content: '样章正文' }, latestSummary: { id: `${sampleScene.id}-summary`, summary: `${sampleScene.title}已形成确认摘要。`, canonStatus: 'confirmed' }, latestHandoff: { id: `${sampleScene.id}-handoff`, canonStatus: 'confirmed' } };
    } else if (path.includes('/plans')) data = [{ id: 'sample-plan', goal: '推进灯塔守夜人失踪案。', canonStatus: 'confirmed' }];
    else if (path.includes('/versions')) data = [{ id: 'sample-version', content: '样章正文' }];
    else if (path.includes('/summaries')) data = [{ id: 'sample-summary', summary: '林砚确认灯塔红灯异常。', canonStatus: 'confirmed' }];
    else if (path.includes('/handoffs')) data = [{ id: 'sample-handoff', readerKnows: ['读者知道灯塔异常。'], canonStatus: 'confirmed' }];
    return Response.json(data);
  });

  const { container } = render(<ChapterWorkspace projectId={projectId} />);

  assert.ok(await screen.findByRole('button', { name: /第1章 失踪灯塔守夜人/ }));
  assert.ok((await screen.findAllByText(/归港红灯/)).length >= 1);
  assert.match(container.textContent ?? '', /当前正文\s*已装配/);
  assert.ok(container.querySelector('.spirit-chapter-paper-head'));
  assert.ok(container.querySelector('.spirit-module-note'));
  assert.ok(container.querySelector('aside.spirit-chapter-nav-card'));
  assert.ok(container.querySelector('main.spirit-chapter-main-card'));
  assert.equal(container.querySelector('.spirit-chapter-main-card.semi-card'), null);
  assert.ok(container.querySelector('.spirit-writing-progress'));
  assert.ok(container.querySelector('.spirit-scene-workbench'));
  assert.ok(container.querySelector('.spirit-scene-paper-detail'));
  assert.equal(screen.queryByText(/sample-f/), null);
  assert.equal(screen.queryByText(/本章还没有已确认章节摘要/), null);
  assert.equal(screen.queryByRole('button', { name: '查看测试小说' }), null);
  assert.equal(screen.queryByRole('button', { name: '返回真实章节' }), null);
  assert.equal(screen.queryByText(/演示数据|fixture|只读/), null);
  assert.equal(new URL(window.location.href).searchParams.get('chapterDemo'), null);
  assert.ok(calls.some(({ path }) => path === '/chapters'));
  assert.ok(calls.some(({ path }) => path === '/chapters/sample-fog-harbor-c01/profile'));
  assert.ok(calls.some(({ path }) => path === '/chapters/sample-fog-harbor-c01/scenes'));
});

test('archived scene and chapter canon records are labeled as archived rather than draft', async () => {
  const archivedSummaryChapter = { ...chapters[0], id: 'archived-chapter', title: '归档章' };
  const archivedScene = { ...scene, id: 'archived-scene', chapterId: archivedSummaryChapter.id, currentPlanId: 'archived-plan', currentVersionId: 'archived-version' };
  const originalFetch = globalThis.fetch;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (!input.startsWith(base)) return originalFetch(input, init);
    const path = input.slice(base.length);
    let data: unknown = [];
    if (path === '/chapters') data = [archivedSummaryChapter];
    else if (path === '/chapters/archived-chapter/profile') data = { ...profile(archivedSummaryChapter), summaries: [{ id: 'archived-chapter-summary', summary: '旧版摘要', canonStatus: 'archived', createdAt: updatedAt, updatedAt }] };
    else if (path === '/chapters/archived-chapter/scenes') data = [archivedScene];
    else if (path === '/scenes/archived-scene/profile') data = { scene: archivedScene, currentPlan: { id: 'archived-plan', goal: '旧计划' }, currentVersion: { id: 'archived-version', content: '旧正文' }, latestSummary: { id: 'archived-summary', summary: '旧摘要', canonStatus: 'archived' }, latestHandoff: { id: 'archived-handoff', readerKnows: ['旧交接'], canonStatus: 'archived' } };
    else if (path.includes('/summaries')) data = [{ id: 'archived-summary', summary: '旧摘要', canonStatus: 'archived' }];
    else if (path.includes('/handoffs')) data = [{ id: 'archived-handoff', readerKnows: ['旧交接'], canonStatus: 'archived' }];
    else if (path.includes('/plans')) data = [];
    else if (path.includes('/versions')) data = [];
    return Response.json(data);
  });

  render(<ChapterWorkspace projectId={projectId} />);
  await screen.findByText('归档章');
  await waitFor(() => assert.ok(screen.getByRole('tab', { name: '章节摘要' })));
  tab('章节摘要');
  assert.ok(await screen.findByText('归档'));
  assert.equal(screen.queryByText('草稿'), null);

  tab('写作流');
  await waitFor(() => assert.ok(screen.getByRole('tab', { name: '摘要' })));
  fireEvent.click(screen.getByRole('tab', { name: '摘要' }));
  await screen.findAllByText('旧摘要');
  const flowPanel = screen.getByRole('tabpanel', { name: /摘要/ });
  assert.ok(flowPanel.textContent?.includes('归档'));
  assert.equal(flowPanel.textContent?.includes('草稿'), false);
  fireEvent.click(screen.getByRole('tab', { name: '交接' }));
  await waitFor(() => assert.ok(screen.getByRole('tabpanel', { name: /交接/ }).textContent?.includes('归档')));
  assert.equal(screen.getByRole('tabpanel', { name: /交接/ }).textContent?.includes('草稿'), false);
});

test('chapter filter keeps volume header statistics on the full volume while showing only visible rows', async () => {
  render(<ChapterNavigator
    chapters={[
      { ...chapters[0], volumeId: 'v1', currentVersionId: 'version-a', orderIndex: 1, title: 'Chapter A' },
      { ...chapters[1], volumeId: 'v1', orderIndex: 2, title: 'Chapter B' },
    ]}
    volumes={[{ id: 'v1', title: '上卷', orderIndex: 1 }]}
    progress={{
      a: { scenes: [], profiles: {}, sceneCount: 1, currentVersionCount: 1, confirmedSummaryCount: 1, confirmedHandoffCount: 1, unknownSceneIds: [], hardBlockers: [], softWarnings: [] },
      b: { scenes: [], profiles: {}, sceneCount: 1, currentVersionCount: 0, confirmedSummaryCount: 0, confirmedHandoffCount: 0, unknownSceneIds: [], hardBlockers: [], softWarnings: [] },
    }}
    selectedChapterId="a"
    loading={false}
    onSelectChapter={() => undefined}
    onCreateChapter={() => undefined}
  />);

  fireEvent.click(screen.getByRole('button', { name: '未完成' }));

  assert.ok(screen.getByText('第 1–2 章 · 当前正文 1/2 · 0 阻塞'));
  assert.equal(screen.queryByRole('button', { name: /Chapter A/ }), null);
  assert.ok(screen.getByRole('button', { name: /Chapter B/ }));
});

test('a late A profile cannot replace B’s editor or be saved into B', async () => {
  const lateA = deferred<ChapterProfile>();
  const calls = setup({ getProfile: (chapter) => chapter.id === 'a' ? lateA.promise : profile(chapter) });
  await screen.findByRole('button', { name: /Chapter B/ });
  switchToB();
  await waitFor(() => assert.equal(body().value, 'Server B'));
  await act(async () => { lateA.resolve(profile(chapters[0])); });
  assert.equal(body().value, 'Server B');
  save();
  await waitFor(() => assert.deepEqual(calls.find(({ method }) => method === 'POST'), {
    path: '/chapters/b/versions', method: 'POST', body: { content: 'Server B', source: 'user' },
  }));
});

test('applying a scene plan draft refreshes server data without replacing unsaved chapter fields', async () => {
  const calls = setup({ withDraft: true });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  fireEvent.change(body(), { target: { value: 'Local body' } });
  fireEvent.change(notes(), { target: { value: 'Local notes' } });
  tab('写作流');
  fireEvent.click(await screen.findByRole('button', { name: '查看草稿' }));
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: '应用' })); });
  assert.ok(calls.some(({ path, method }) => path === '/ai-drafts/plan-draft/apply' && method === 'POST'));
  tab('章节正文');
  assert.equal(body().value, 'Local body');
  assert.equal(notes().value, 'Local notes');
});

test('canceling a chapter switch keeps selection and unsaved fields', async () => {
  setup({ withNavigation: true });
  const confirm = mock.method(window, 'confirm', () => false);
  await waitFor(() => assert.equal(body().value, 'Server A'));
  fireEvent.change(body(), { target: { value: 'Local body' } });
  fireEvent.change(notes(), { target: { value: 'Local notes' } });
  await act(async () => { switchToB(); });
  assert.equal(confirm.mock.callCount(), 1);
  assert.equal(new URLSearchParams(window.location.search).get('chapterId'), 'a');
  assert.equal(body().value, 'Local body');
  assert.equal(notes().value, 'Local notes');
});

test('canceling module navigation, shelf return, or browser back keeps the chapter draft', async () => {
  setup({ withNavigation: true });
  const confirm = mock.method(window, 'confirm', () => false);
  await waitFor(() => assert.equal(body().value, 'Server A'));
  fireEvent.change(notes(), { target: { value: 'Unsaved notes' } });
  for (const name of ['Other module', 'Shelf']) {
    fireEvent.click(screen.getByRole('button', { name }));
    assert.equal(notes().value, 'Unsaved notes');
  }
  const before = window.location.href;
  window.history.replaceState(null, '', `/?view=workspace&projectId=${projectId}&section=info`);
  act(() => { window.dispatchEvent(new window.PopStateEvent('popstate')); });
  assert.equal(confirm.mock.callCount(), 3);
  assert.equal(window.location.href, before);
  assert.equal(notes().value, 'Unsaved notes');
});

test('save completion preserves and continues guarding edits made after submission', async () => {
  const pending = deferred<unknown>();
  const calls = setup({ save: pending.promise, withNavigation: true });
  const confirm = mock.method(window, 'confirm', () => false);
  await waitFor(() => assert.equal(body().value, 'Server A'));
  fireEvent.change(body(), { target: { value: 'Submitted body' } });
  save();
  fireEvent.change(body(), { target: { value: 'Newer body' } });
  fireEvent.change(notes(), { target: { value: 'Newer notes' } });
  await act(async () => { pending.resolve({ id: 'saved' }); });
  assert.deepEqual(calls.find(({ method }) => method === 'POST')?.body, { content: 'Submitted body', source: 'user' });
  assert.equal(body().value, 'Newer body');
  assert.equal(notes().value, 'Newer notes');
  switchToB();
  assert.equal(confirm.mock.callCount(), 1);
  assert.equal(body().value, 'Newer body');
});


test('a coordinator cancellation leaves chapter URL and local selection unchanged', async () => {
  setup();
  await waitFor(() => assert.equal(body().value, 'Server A'));
  const cancel = (event: Event) => { (event as CustomEvent).detail.accepted = false; };
  window.addEventListener('ai-novel:workspace-detail-change', cancel);
  try {
    switchToB();
    assert.equal(body().value, 'Server A');
    assert.equal(new URL(window.location.href).searchParams.get('chapterId'), 'a');
  } finally { window.removeEventListener('ai-novel:workspace-detail-change', cancel); }
});

test('scene profile failures are unknown, are retryable, and never imply hard missing-body blockers', async () => {
  let failing = true;
  setup({ withDraft: true, sceneProfile: () => {
    if (failing) throw new Error('Scene connection failed');
    return { scene, currentVersion: { id: 'scene-version', content: 'Scene body' } };
  } });
  await screen.findByRole('button', { name: '重试场景进度' });
  tab('写作流');
  await screen.findByText('正文未知');
  assert.equal(screen.queryByText(/当前正文版本不可用/), null);
  assert.equal(screen.queryByText(/缺少当前正文/), null);
  tab('章节正文');
  failing = false;
  fireEvent.click(screen.getByRole('button', { name: '重试场景进度' }));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)); });
  assert.equal(screen.queryByRole('button', { name: '重试场景进度' }), null);
});

test('late body save for A never selects A again or clears B edits', async () => {
  const pending = deferred<unknown>();
  setup({ save: pending.promise });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  fireEvent.change(body(), { target: { value: 'Submitted A' } });
  save();
  mock.method(window, 'confirm', () => true);
  switchToB();
  await waitFor(() => assert.equal(body().value, 'Server B'));
  fireEvent.change(body(), { target: { value: 'Unsaved B' } });
  await act(async () => { pending.resolve({ id: 'saved-a' }); });
  assert.equal(body().value, 'Unsaved B');
});


test('chapter navigator all-book scene search locates cross-chapter scenes, keeps input on empty search, and respects unsaved guard', async () => {
  const sceneA = { ...scene, id: 'scene-a', chapterId: 'a', title: '码头暗哨', goal: '截获货单', storyTimeLabel: '第一夜', orderIndex: 0 };
  const sceneB = { ...scene, id: 'scene-b', chapterId: 'b', title: '钟楼对峙', goal: '揭开真相', storyTimeLabel: '第三夜', orderIndex: 0 };
  window.history.replaceState(null, '', `/?view=workspace&projectId=${projectId}&section=chapters&chapterId=a&chapterTab=body`);
  mock.method(globalThis, 'fetch', async (input: string) => {
    const path = input.slice(base.length);
    if (path === '/chapters') return Response.json(chapters);
    if (path === '/chapters/a/profile') return Response.json(profile(chapters[0]));
    if (path === '/chapters/b/profile') return Response.json(profile(chapters[1]));
    if (path === '/chapters/a/scenes') return Response.json([sceneA]);
    if (path === '/chapters/b/scenes') return Response.json([sceneB]);
    if (path === '/scenes/scene-a/profile') return Response.json({ scene: sceneA });
    if (path === '/scenes/scene-b/profile') return Response.json({ scene: sceneB });
    return Response.json([]);
  });
  function Harness() {
    const navigation = useProjectNavigation();
    return navigation.location.section === 'chapters' ? <ChapterWorkspace key={navigation.chapterHistoryKey} projectId={projectId} /> : null;
  }
  render(<Harness />);
  await waitFor(() => assert.equal(body().value, 'Server A'));
  fireEvent.change(body(), { target: { value: 'Unsaved Chapter A Body' } });

  const nav = within(screen.getByRole('navigation', { name: '章节导航' }));
  fireEvent.click(nav.getByRole('tab', { name: '全书场景' }));
  await nav.findByRole('button', { name: /钟楼对峙/ });

  const search = nav.getByRole('textbox', { name: '检索全书场景' });
  fireEvent.change(search, { target: { value: '不存在的关键词' } });
  await nav.findByText(/当前检索无结果/);
  assert.equal(body().value, 'Unsaved Chapter A Body');

  fireEvent.change(search, { target: { value: '第三夜' } });
  assert.equal(nav.queryByRole('button', { name: /码头暗哨/ }), null);
  const matchB = await nav.findByRole('button', { name: /钟楼对峙/ });

  const cancel = mock.method(window, 'confirm', () => false);
  fireEvent.click(matchB);
  assert.equal(cancel.mock.callCount(), 1);
  assert.equal(body().value, 'Unsaved Chapter A Body');
  cancel.mock.restore();

  // Same-chapter scene jump opens flow tab without discarding chapter body draft
  fireEvent.change(search, { target: { value: '货单' } });
  const matchA = await nav.findByRole('button', { name: /码头暗哨/ });
  const sameChapterConfirm = mock.method(window, 'confirm', () => true);
  fireEvent.click(matchA);
  assert.equal(sameChapterConfirm.mock.callCount(), 0);
  await screen.findByRole('heading', { name: '#0 码头暗哨' });
  tab('章节正文');
  assert.equal(body().value, 'Unsaved Chapter A Body');
  sameChapterConfirm.mock.restore();

  // Confirmed cross-chapter scene jump switches to Chapter B flow and selects scene B
  fireEvent.change(search, { target: { value: '第三夜' } });
  const confirmJump = mock.method(window, 'confirm', () => true);
  fireEvent.click(await nav.findByRole('button', { name: /钟楼对峙/ }));
  assert.equal(confirmJump.mock.callCount(), 1);
  await screen.findByRole('heading', { name: '#0 钟楼对峙' });
  assert.equal(new URLSearchParams(window.location.search).get('chapterId'), 'b');
  assert.equal(new URLSearchParams(window.location.search).get('sceneId'), 'scene-b');
  assert.equal(new URLSearchParams(window.location.search).get('chapterTab'), 'flow');
});

test('chapter navigator all-book scene index exposes retry on failure and recovers cleanly', async () => {
  const sceneB = { ...scene, id: 'scene-b', chapterId: 'b', title: '雨夜归港', orderIndex: 0 };
  let failSceneB = true;
  window.history.replaceState(null, '', `/?view=workspace&projectId=${projectId}&section=chapters&chapterId=a&chapterTab=flow`);
  mock.method(globalThis, 'fetch', async (input: string) => {
    const path = input.slice(base.length);
    if (path === '/chapters') return Response.json(chapters);
    if (path === '/chapters/a/profile') return Response.json(profile(chapters[0]));
    if (path === '/chapters/a/scenes') return Response.json([scene]);
    if (path === '/chapters/b/scenes') {
      if (failSceneB) return new Response(JSON.stringify({ message: 'scene index offline' }), { status: 500 });
      return Response.json([sceneB]);
    }
    if (path === '/scenes/scene-a/profile') return Response.json({ scene });
    return Response.json([]);
  });
  render(<ChapterWorkspace projectId={projectId} />);
  await screen.findByRole('heading', { name: '#0 Scene A' });
  fireEvent.click(screen.getByRole('tab', { name: '全书场景' }));
  const retry = await screen.findByRole('button', { name: '重试全书场景' });
  failSceneB = false;
  fireEvent.click(retry);
  await screen.findByRole('button', { name: /雨夜归港/ });
  assert.equal(screen.queryByRole('button', { name: '重试全书场景' }), null);
});


test('chapter scene navigation preserves chapter draft guarding and prompts only for displaced resources', async () => {
  setup({ withDraft: true, secondScene: true, withNavigation: true });
  const confirm = mock.method(window, 'confirm', () => true);
  await waitFor(() => assert.equal(body().value, 'Server A'));
  fireEvent.change(body(), { target: { value: 'Keep chapter draft' } });
  tab('写作流');
  fireEvent.click((await screen.findAllByRole('button', { name: /#1 Scene B/ })).find(button => button.classList.contains('spirit-scene-slip'))!);
  assert.equal(confirm.mock.callCount(), 0, 'same-chapter scene switch must not discard chapter body');
  fireEvent.click(screen.getByRole('button', { name: /新增计划/  }));
  const goal = await screen.findByRole('textbox', { name: '目标' });
  fireEvent.change(goal, { target: { value: 'Local scene plan' } });
  fireEvent.click(screen.getAllByRole('button', { name: /#0 Scene A/ }).find(button => button.classList.contains('spirit-scene-slip'))!);
  assert.equal(confirm.mock.callCount(), 1, 'only scene resource gets one prompt, not two');
  tab('章节正文');
  assert.equal(body().value, 'Keep chapter draft');
  confirm.mock.restore();
  const cancel = mock.method(window, 'confirm', () => false);
  fireEvent.click(screen.getByRole('button', { name: 'Other module' }));
  assert.equal(cancel.mock.callCount(), 1, 'chapter body remains globally guarded after scene discard');
  assert.equal(body().value, 'Keep chapter draft');
});
