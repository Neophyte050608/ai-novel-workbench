import './setupDom.ts';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { afterEach } from 'node:test';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from './queryTestUtils';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@douyinfe/semi-illustrations') {
      return { url: 'data:text/javascript,export const IllustrationNoContent = () => null, IllustrationNoContentDark = () => null;', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    if (/\.(png|jpg|webp)$/.test(url)) return { format: 'module', source: 'export default "test-image";', shortCircuit: true };
    if (url.startsWith('file:') && /\.(js|cjs)$/.test(url)) {
      const file = new URL(url);
      const source = readFileSync(file, 'utf8').replace(
        /import \{.*?\} from 'date-fns-tz';/,
        `import tz from 'date-fns-tz';
const { toDate, format: dateFnsFormat, utcToZonedTime: dateFnsUtcToZonedTime, zonedTimeToUtc: dateFnsZonedTimeToUtc } = tz;`,
      );
      return { format: /(^|\n)\s*(?:import\s|export\s)/.test(source) ? 'module' : 'commonjs', source, shortCircuit: true };
    }
    const result = nextLoad(url, context);
    if (url.endsWith('/projects/workspace/ProjectWorkspace.tsx')) return { ...result, source: String(result.source)
      .replace(/const projectId\s*=/, 'globalThis.__t06ProjectRenders = (globalThis.__t06ProjectRenders ?? 0) + 1; const projectId =') };
    if (!url.startsWith('file:')) return result;
    if (new URL(url).pathname.endsWith('/shared/api/client.ts')) {
      return { ...result, source: String(result.source).replace('import.meta.env.VITE_API_BASE', 'undefined') };
    }
    return result;
  },
});

Object.assign(globalThis, { React, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } });
Object.assign(window, {
  requestAnimationFrame: (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 0),
  cancelAnimationFrame: (id: number) => window.clearTimeout(id),
});
Object.assign(window.Range.prototype, {
  getBoundingClientRect: () => new window.DOMRect(),
  getClientRects: () => [],
});
Object.assign(globalThis, { getComputedStyle: window.getComputedStyle.bind(window) });

const bus = await import('../src/shared/book-spirit/bookSpiritBus');
const model = await import('../src/features/projects/workspace/bookSpiritCompanionModel');
const live2dLoader = await import('../src/shared/ui/book-spirit/live2dLoader');
// Semi's animation module creates a canvas during import; restore before testing Live2D fallback.
const originalCanvasContext = window.HTMLCanvasElement.prototype.getContext;
window.HTMLCanvasElement.prototype.getContext = (() => ({
  fillRect() {}, clearRect() {}, measureText: () => ({ width: 0 }),
})) as unknown as typeof originalCanvasContext;
const { BookSpiritDeskCompanion } = await import('../src/features/projects/workspace/BookSpiritDeskCompanion');
const { BookSpiritRailStatus } = await import('../src/features/projects/workspace/BookSpiritRailStatus');
const { ProjectWorkspace } = await import('../src/features/projects/workspace/ProjectWorkspace');
window.HTMLCanvasElement.prototype.getContext = originalCanvasContext;

function makeDraft(overrides: Partial<GeneratedDraft>): GeneratedDraft {
  return {
    id: overrides.id ?? 'draft-1',
    projectId: overrides.projectId ?? 'proj-1',
    targetType: overrides.targetType ?? 'volumes',
    targetId: overrides.targetId ?? 'proj-1',
    draftType: overrides.draftType ?? 'create',
    payload: overrides.payload ?? {},
    textPreview: overrides.textPreview ?? '草案预览',
    status: overrides.status ?? 'pending',
    createdAt: '2026-12-08T00:00:00.000Z',
    updatedAt: '2026-12-08T00:00:00.000Z',
    generationMetadata: overrides.generationMetadata,
  };
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  cleanup();
  bus.resetBookSpiritBusForTests();
  window.localStorage.clear();
  globalThis.fetch = originalFetch;
});

test('ordinary workspace budgets reserve real side space and retain mobile content width', () => {
  for (const width of [1440, 1280, 1081, 1080, 1024, 981, 980, 390]) {
    const size = model.resolveWorkspaceCompanionSize({ width, height: 900 }, false);
    const expectedWidth = width >= 1280 ? 184 : width > 980 ? 104 : 84;
    assert.equal(size.width, expectedWidth);
    assert.equal(size.height, expectedWidth * 228 / 184);
    assert.equal(size.mode, width > 980 ? 'gutter' : 'slot');
    assert.equal(size.reserve, width > 980 ? expectedWidth + 12 : 0);
    const minimized = model.resolveWorkspaceCompanionSize({ width, height: 900 }, true);
    assert.equal(minimized.width, 48);
    assert.equal(minimized.height, 48);
    assert.equal(minimized.reserve, width > 980 ? 60 : 0);
  }
  const short = model.resolveWorkspaceCompanionSize({ width: 320, height: 100 }, false);
  assert.ok(short.width <= 84 && short.height <= 70);
  assert.equal(short.scale, short.width / 184);
});

test('workspace gutters keep safe custom coordinates and temporarily clamp dangerous left and right choices', () => {
  const viewport = { width: 1440, height: 900 };
  const size = { width: 184, height: 228 };
  for (const gutter of [{ left: 1224, right: 1408 }, { left: 32, right: 216 }]) {
    const preferred = { x: 688, y: 140 };
    const position = model.resolveWorkspaceCompanionPosition(preferred, size, viewport, gutter);
    assert.equal(position.x, gutter.left);
    assert.equal(position.y, preferred.y);
    assert.deepEqual(preferred, { x: 688, y: 140 });
    assert.deepEqual(model.resolveWorkspaceCompanionPosition(position, size, viewport, gutter), position);
  }
  assert.deepEqual(model.resolveWorkspaceCompanionPosition({ x: 120, y: 500 },
    { width: 48, height: 48 }, viewport, { left: 32, right: 216 }), { x: 120, y: 500 });
});

test('ordinary clearance preserves stored preferences through resize, slot and co-writing without remounting', async () => {
  globalThis.fetch = (async () => Response.json([])) as typeof fetch;
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const stored = '{"minimized":false,"side":"left","position":{"x":688,"y":700}}';
  window.localStorage.setItem('ai-novel-workbench.book-spirit-dock.v1', stored);
  const host = document.createElement('div');
  host.getBoundingClientRect = () => new window.DOMRect(32, 80, window.innerWidth - 64, 1400);
  Object.assign(window, { innerWidth: 1440, innerHeight: 900 });
  try {
    const { container } = render(<BookSpiritDeskCompanion projectId="proj-1" activeSection="info" open={false}
      clearanceHost={{ current: host }} onOpenChange={() => undefined} onNavigateAndDispatch={() => undefined} />);
    const dock = container.querySelector('.spirit-desk-dock') as HTMLElement;
    const stage = container.querySelector('.spirit-desk-stage-btn');
    assert.equal(dock.style.left, '32px');
    assert.equal(host.style.getPropertyValue('--spirit-companion-reserve'), '196px');
    Object.assign(window, { innerWidth: 390, innerHeight: 844 });
    fireEvent(window, new Event('resize'));
    assert.equal(dock.style.position, 'relative');
    assert.equal(dock.style.left, '');
    assert.equal(dock.style.top, '');
    assert.equal(dock.style.right, '');
    assert.equal(dock.style.bottom, '');
    assert.equal(dock.style.width, '84px');
    act(() => bus.publishBookSpiritCoWritingState({ open: true, projectId: 'proj-1', sheetId: 'clearance-sheet',
      sheetRect: { left: 16, top: 20, width: 358, height: 800 }, streaming: true, label: '伴写' }));
    assert.equal(dock.style.position, 'fixed');
    assert.equal(dock.getAttribute('data-book-spirit-cowriting'), 'true');
    act(() => bus.publishBookSpiritCoWritingState({ open: false, projectId: 'proj-1', sheetId: 'clearance-sheet' }));
    assert.equal(dock.style.position, 'relative');
    Object.assign(window, { innerWidth: 1440, innerHeight: 900 });
    fireEvent(window, new Event('resize'));
    assert.equal(dock.style.left, '32px');
    assert.equal(container.querySelector('.spirit-desk-stage-btn'), stage);
    assert.equal(window.localStorage.getItem('ai-novel-workbench.book-spirit-dock.v1'), stored);
    act(() => bus.notifyBookSpiritHappy('proj-1'));
    await waitFor(() => assert.equal(dock.getAttribute('data-book-spirit-mood'), 'happy'));
    assert.equal(container.querySelector('.spirit-desk-whisper'), null);
    assert.equal(window.localStorage.getItem('ai-novel-workbench.book-spirit-dock.v1'), stored);
  } finally { Object.assign(window, { innerWidth: viewport.width, innerHeight: viewport.height }); }
});

test('dock bus publishes the measured slot rectangle, coalesces scroll and cleans up its frame and listener', async () => {
  globalThis.fetch = (async () => Response.json([])) as typeof fetch;
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  Object.assign(window, { innerWidth: 390, innerHeight: 844 });
  const host = document.createElement('div');
  host.getBoundingClientRect = () => new window.DOMRect(16, 80, 358, 1400);
  const originalFrame = window.requestAnimationFrame, originalCancel = window.cancelAnimationFrame;
  const frames = new Map<number, FrameRequestCallback>();
  let sequence = 0, reads = 0;
  window.requestAnimationFrame = callback => { frames.set(++sequence, callback); return sequence; };
  window.cancelAnimationFrame = id => { frames.delete(id); };
  const rects: unknown[] = [];
  const unsubscribe = bus.subscribeBookSpiritDockRect(rect => rects.push(rect));
  const flush = () => act(() => { const scheduled = [...frames.values()]; frames.clear(); scheduled.forEach(cb => cb(16)); });
  try {
    const { container, unmount } = render(<BookSpiritDeskCompanion projectId="proj-1" activeSection="info" open={false}
      clearanceHost={{ current: host }} onOpenChange={() => undefined} onNavigateAndDispatch={() => undefined} />);
    const dock = container.querySelector('.spirit-desk-dock') as HTMLElement;
    let y = 460;
    dock.getBoundingClientRect = () => { reads++; return new window.DOMRect(38, y, 84, 104); };
    flush();
    assert.deepEqual(rects.at(-1), { left: 38, top: 460, width: 84, height: 104 });
    const initial = rects.length, measured = reads;
    for (let i = 0; i < 20; i++) fireEvent(window, new Event('scroll'));
    assert.equal(frames.size, 1);
    flush();
    assert.equal(reads - measured, 1);
    assert.equal(rects.length, initial);
    y = 120;
    fireEvent(window, new Event('scroll'));
    flush();
    assert.deepEqual(rects.at(-1), { left: 38, top: 120, width: 84, height: 104 });
    y = 80;
    fireEvent(dock, new Event('transitionend'));
    flush();
    assert.deepEqual(rects.at(-1), { left: 38, top: 80, width: 84, height: 104 });
    fireEvent(window, new Event('scroll'));
    unmount();
    assert.equal(frames.size, 0);
    assert.equal(rects.at(-1), undefined);
    fireEvent(window, new Event('scroll'));
    assert.equal(frames.size, 0);
  } finally {
    unsubscribe();
    window.requestAnimationFrame = originalFrame; window.cancelAnimationFrame = originalCancel;
    Object.assign(window, { innerWidth: viewport.width, innerHeight: viewport.height });
  }
});

test('clearance drag stores only the explicit release once and returns to its normal-flow slot', async () => {
  globalThis.fetch = (async () => Response.json([])) as typeof fetch;
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  Object.assign(window, { innerWidth: 390, innerHeight: 844 });
  const host = document.createElement('div');
  host.getBoundingClientRect = () => new window.DOMRect(16, 80, 358, 1400);
  const originalSet = window.Storage.prototype.setItem;
  let writes = 0;
  window.Storage.prototype.setItem = function (key, value) { writes++; originalSet.call(this, key, value); };
  try {
    const { container } = render(<React.StrictMode><BookSpiritDeskCompanion projectId="proj-1" activeSection="info" open={false}
      clearanceHost={{ current: host }} onOpenChange={() => undefined} onNavigateAndDispatch={() => undefined} /></React.StrictMode>);
    const dock = container.querySelector('.spirit-desk-dock') as HTMLElement;
    dock.getBoundingClientRect = () => new window.DOMRect(38, 460, 84, 104);
    fireEvent.pointerDown(screen.getByRole('button', { name: '唤醒书灵灵签' }), { button: 0, clientX: 70, clientY: 490 });
    fireEvent.pointerMove(window, { clientX: 170, clientY: 590 });
    await waitFor(() => assert.equal(dock.classList.contains('is-dragging'), true));
    assert.equal(dock.style.position, 'fixed');
    assert.equal(writes, 0);
    fireEvent.pointerUp(window, { clientX: 170, clientY: 590 });
    assert.equal(writes, 1);
    assert.deepEqual(model.readBookSpiritPrefs().position, { x: 138, y: 560 });
    assert.equal(dock.style.position, 'relative');
    assert.equal(dock.style.left, '');
    assert.equal(dock.style.top, '');
    assert.equal(dock.style.transform, '');
  } finally {
    window.Storage.prototype.setItem = originalSet;
    Object.assign(window, { innerWidth: viewport.width, innerHeight: viewport.height });
  }
});

test('T06 mood and pending count updates never render the main workspace children', async () => {
  let renders = 0;
  let drafts: GeneratedDraft[] = [];
  globalThis.fetch = (async () => Response.json(drafts)) as typeof fetch;
  function MainContent() { renders++; return <div>Stable main workspace</div>; }
  render(<BookSpiritRailStatus projectId="proj-1" activeKey="chapters" groups={[]} title="Render isolation"
    onSelect={() => undefined} onBack={() => undefined} onSectionChange={() => undefined}><MainContent /></BookSpiritRailStatus>);
  await waitFor(() => assert.ok(screen.getByText('Stable main workspace')));
  const before = renders;
  act(() => bus.notifyBookSpiritHappy('proj-1'));
  await waitFor(() => assert.ok(document.querySelector('[data-book-spirit-mood="happy"]')));
  drafts = [makeDraft({ id: 'pending-isolation' })];
  act(() => bus.notifyBookSpiritDraftsChanged('proj-1'));
  await waitFor(() => assert.ok(screen.getByText(/1 笺待审/)));
  assert.equal(renders - before, 0);
  console.log('T06 rail mood/pending actual child renders=0');
});

test('T06 ProjectWorkspace remains outside its companion mood state updates', async () => {
  globalThis.fetch = (async () => Response.json([])) as typeof fetch;
  const project = { id: 'proj-1', title: 'Project isolation' } as React.ComponentProps<typeof ProjectWorkspace>['project'];
  render(<ProjectWorkspace project={project} activeSection="chapters" chapterHistoryKey={0}
    onSectionChange={() => undefined} onBack={() => undefined} onProjectUpdate={async () => undefined}
    onProjectApplied={async () => undefined} onDelete={() => undefined} />);
  const metrics = globalThis as typeof globalThis & { __t06ProjectRenders: number };
  await waitFor(() => assert.ok(metrics.__t06ProjectRenders > 0));
  const before = metrics.__t06ProjectRenders;
  act(() => bus.notifyBookSpiritHappy('proj-1'));
  await waitFor(() => assert.ok(document.querySelector('[data-book-spirit-mood="happy"]')));
  assert.equal(metrics.__t06ProjectRenders - before, 0);
});

test('T06 twenty pointer moves share one frame, avoid layout reads, and persist the latest clamped position', async () => {
  globalThis.fetch = (async () => Response.json([])) as typeof fetch;
  const { container } = render(<BookSpiritDeskCompanion projectId="proj-1" activeSection="info" open={false}
    onOpenChange={() => undefined} onNavigateAndDispatch={() => undefined} />);
  const dock = container.querySelector('.spirit-desk-dock') as HTMLElement;
  let reads = 0;
  dock.getBoundingClientRect = () => { reads++; return new window.DOMRect(100, 100, 184, 228); };
  const originalFrame = window.requestAnimationFrame, originalCancel = window.cancelAnimationFrame;
  const frames = new Map<number, FrameRequestCallback>();
  let sequence = 0;
  window.requestAnimationFrame = callback => { frames.set(++sequence, callback); return sequence; };
  window.cancelAnimationFrame = id => { frames.delete(id); };
  try {
    fireEvent.pointerDown(screen.getByRole('button', { name: '唤醒书灵灵签' }), { button: 0, clientX: 140, clientY: 140 });
    const measured = reads;
    for (let index = 0; index < 20; index++) fireEvent.pointerMove(window, { clientX: 300 + index, clientY: 240 + index });
    assert.equal(frames.size, 1);
    assert.equal(dock.style.transform, '');
    act(() => { const scheduled = [...frames.values()]; frames.clear(); scheduled.forEach(callback => callback(16)); });
    assert.equal(dock.style.transform, 'translate(179px, 119px)');
    assert.equal(reads - measured, 0);
    fireEvent.pointerUp(window, { clientX: 319, clientY: 259 });
    assert.deepEqual(model.readBookSpiritPrefs().position, { x: 279, y: 219 });
    assert.equal(dock.style.transform, '');
  } finally {
    window.requestAnimationFrame = originalFrame;
    window.cancelAnimationFrame = originalCancel;
  }
});

test('Live2D Cubism 4.2 bundle and local runtime files are bundled under public/live2d', () => {
  const required = [
    '../public/live2d/cubism/live2dcubismcore.min.js',
    '../public/live2d/book-spirit/book-spirit.model3.json',
    '../public/live2d/book-spirit/book-spirit.moc3',
    '../public/live2d/book-spirit/book-spirit.cdi3.json',
    '../public/live2d/book-spirit/book-spirit.physics3.json',
    '../public/live2d/book-spirit/textures/texture_00.png',
    '../public/live2d/book-spirit/fallback-portrait.png',
    '../public/live2d/book-spirit/expressions/idle.exp3.json',
    '../public/live2d/book-spirit/expressions/writing.exp3.json',
    '../public/live2d/book-spirit/expressions/draft.exp3.json',
    '../public/live2d/book-spirit/expressions/happy.exp3.json',
    '../public/live2d/book-spirit/motions/idle.motion3.json',
    '../public/live2d/book-spirit/motions/writing.motion3.json',
    '../public/live2d/book-spirit/motions/draft.motion3.json',
    '../public/live2d/book-spirit/motions/happy.motion3.json',
  ];
  for (const rel of required) {
    assert.equal(existsSync(new URL(rel, import.meta.url)), true, `missing asset ${rel}`);
  }
  const modelJson = JSON.parse(readFileSync(new URL('../public/live2d/book-spirit/book-spirit.model3.json', import.meta.url), 'utf8'));
  assert.equal(modelJson.Version, 3);
  assert.equal(modelJson.FileReferences.Moc, 'book-spirit.moc3');
  assert.deepEqual(
    Object.keys(modelJson.FileReferences.Motions).sort(),
    ['Draft', 'Happy', 'Idle', 'Writing'],
  );
});

test('bookSpiritBus delivers queued commands when target section mounts later and tracks streams', async () => {
  const delivered = bus.dispatchBookSpiritCommand('proj-1', {
    section: 'planning',
    action: 'planning-ai',
    mode: 'chapter_plans',
    volumeId: 'vol-2',
  });
  assert.equal(delivered, false);

  const received: unknown[] = [];
  const unsub = bus.subscribeBookSpiritCommand('proj-1', 'planning', (cmd) => received.push(cmd));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(received.length, 1);
  assert.deepEqual(received[0], {
    section: 'planning',
    action: 'planning-ai',
    mode: 'chapter_plans',
    volumeId: 'vol-2',
  });

  const immediate = bus.dispatchBookSpiritCommand('proj-1', {
    section: 'planning',
    action: 'planning-ai',
    mode: 'volumes',
  });
  assert.equal(immediate, true);
  assert.equal(received.length, 2);
  unsub();

  bus.notifyBookSpiritStreamState('stream-a', true);
  assert.equal(bus.getActiveBookSpiritStreamCount(), 1);
  bus.notifyBookSpiritStreamState('stream-a', false);
  assert.equal(bus.getActiveBookSpiritStreamCount(), 0);
});

test('bookSpiritCompanionModel recommends contextual next steps and maps pending drafts', () => {
  const chapterActions = model.buildContextualActions(
    'chapters',
    {
      section: 'chapters',
      chapterId: 'ch-1',
      chapterTitle: '夜雨登船',
      sceneCount: 2,
      sceneId: 'sc-1',
      sceneTitle: '码头初遇',
      hasScenePlan: true,
      hasSceneBody: false,
      hasSceneSummary: false,
      hasSceneHandoff: false,
      hasChapterBody: false,
    },
    [],
  );
  assert.equal(chapterActions[0]?.id, 'chapters-scene-version');
  assert.equal(chapterActions[0]?.recommended, true);
  assert.equal(chapterActions[0]?.badge, '建议下一步');

  const planningNoPlan = model.buildContextualActions(
    'planning',
    { section: 'planning', volumeId: 'vol-1', volumeTitle: '第一卷' },
    [],
  );
  const singlePlanAction = planningNoPlan.find((item) => item.id === 'planning-single-plan');
  assert.ok(singlePlanAction?.disabledReason);

  const completeCharDraft = model.describePendingDraft(
    makeDraft({
      id: 'd-char-complete',
      targetType: 'story_character',
      targetId: 'char-7',
      payload: { name: '沈默' },
      generationMetadata: { mode: 'complete' },
    }),
    'proj-1',
  );
  assert.equal(completeCharDraft.section, 'characters');
  assert.deepEqual(completeCharDraft.command, { section: 'characters', action: 'entity-complete', targetId: 'char-7' });

  const planningDraft = model.describePendingDraft(
    makeDraft({
      id: 'd-plans',
      targetType: 'chapter_plans',
      targetId: 'vol-3',
      payload: { plans: [{ title: '风起青萍' }, { title: '孤舟入雾' }] },
    }),
    'proj-1',
  );
  assert.equal(planningDraft.section, 'planning');
  assert.deepEqual(planningDraft.jumpPatch, { volumeId: 'vol-3' });
  assert.match(planningDraft.preview, /含 2 章/);

  const catalog = model.buildFullAiCatalog();
  assert.equal(catalog.length, 4);
  const totalCatalogActions = catalog.reduce((sum, group) => sum + group.actions.length, 0);
  assert.equal(totalCatalogActions, 15);
});

test('BookSpiritDeskCompanion renders three orbital slips, collapsible pending drafts, catalog and persisted prefs', async () => {
  const pendingDrafts: GeneratedDraft[] = [
    makeDraft({
      id: 'draft-vol',
      targetType: 'volumes',
      targetId: 'proj-1',
      payload: { volumes: [{ title: '卷一·雾起' }] },
      textPreview: '卷一·雾起',
    }),
  ];

  globalThis.fetch = (async () => new Response(JSON.stringify(pendingDrafts), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })) as typeof fetch;

  const dispatched: Array<{ section: string; command: unknown; jumpPatch: unknown }> = [];

  function Harness() {
    const [open, setOpen] = React.useState(false);
    return (
      <BookSpiritDeskCompanion
        projectId="proj-1"
        activeSection="planning"
        open={open}
        onOpenChange={setOpen}
        onNavigateAndDispatch={(section, command, jumpPatch) => {
          dispatched.push({ section, command, jumpPatch });
        }}
      />
    );
  }

  const { container } = render(<Harness />);

  // JSDOM has no WebGL, so Live2D stage gracefully falls back to portrait image.
  const stage = container.querySelector('[data-live2d-status="fallback"]');
  assert.ok(stage);
  assert.ok(container.querySelector('img.spirit-live2d-stage__fallback'));

  // Wait for pending drafts fetch -> mood becomes 'draft' and pill shows count.
  await waitFor(() => {
    assert.equal(container.querySelector('.spirit-desk-dock')?.getAttribute('data-book-spirit-mood'), 'draft');
    assert.ok(screen.getByText('1 笺待审'));
  });

  // Stream activity switches mood to 'writing'.
  act(() => {
    bus.notifyBookSpiritStreamState('test-stream', true);
  });
  assert.equal(container.querySelector('.spirit-desk-dock')?.getAttribute('data-book-spirit-mood'), 'writing');
  assert.ok(screen.getByText('执笔推演中…'));
  act(() => {
    bus.notifyBookSpiritStreamState('test-stream', false);
  });

  // Ctrl+K opens the command popover.
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  const dialog = await screen.findByRole('dialog', { name: '书灵环身灵签' });
  assert.ok(dialog);
  assert.equal(container.querySelectorAll('[data-book-spirit-slip]').length, 3);
  assert.equal(screen.queryByText('分卷规划草案'), null);
  fireEvent.click(screen.getByRole('button', { name: /全书待审灵签 · 1 份/ }));
  assert.ok(screen.getByText('分卷规划草案'));

  // Expand full AI catalog and click an action.
  fireEvent.click(screen.getByRole('button', { name: /全部能力/ }));
  fireEvent.click(screen.getByRole('button', { name: /AI 拆解本章场景/ }));
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0]?.section, 'chapters');
  assert.deepEqual(dispatched[0]?.command, { section: 'chapters', action: 'chapter-ai', mode: 'chapter_scenes' });
  assert.equal(screen.queryByRole('dialog', { name: '书灵环身灵签' }), null);

  // Switch dock side & minimize to seal -> persisted to localStorage.
  fireEvent.click(screen.getByRole('button', { name: '移到左下角' }));
  assert.ok(container.querySelector('.spirit-desk-dock.is-left'));
  fireEvent.click(screen.getByRole('button', { name: '收起为灵印' }));
  assert.ok(screen.getByRole('button', { name: '展开书灵灵签' }));
  assert.deepEqual(model.readBookSpiritPrefs(), { minimized: true, side: 'left' });
});

test('BookSpiritDeskCompanion supports free dragging anywhere on screen without accidentally opening popover', async () => {
  globalThis.fetch = (async () => new Response(JSON.stringify([]), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })) as typeof fetch;

  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });

  function DragHarness() {
    const [open, setOpen] = React.useState(false);
    return (
      <BookSpiritDeskCompanion
        projectId="proj-1"
        activeSection="chapters"
        open={open}
        onOpenChange={setOpen}
        onNavigateAndDispatch={() => undefined}
      />
    );
  }

  const { container } = render(<DragHarness />);
  const dock = container.querySelector('.spirit-desk-dock') as HTMLElement;
  dock.getBoundingClientRect = () => ({
    left: 1000,
    top: 560,
    right: 1184,
    bottom: 780,
    width: 184,
    height: 220,
    x: 1000,
    y: 560,
    toJSON: () => ({}),
  });

  const stageBtn = screen.getByRole('button', { name: '唤醒书灵灵签' });

  // Drag the companion toward top-left of viewport.
  fireEvent.pointerDown(stageBtn, { button: 0, clientX: 1080, clientY: 660 });
  fireEvent.pointerMove(window, { clientX: 280, clientY: 160 });
  await waitFor(() => assert.equal(dock.classList.contains('is-dragging'), true));
  fireEvent.pointerUp(window, { clientX: 280, clientY: 160 });
  // Release click right after drag must NOT toggle the popover open.
  fireEvent.click(stageBtn);
  assert.equal(screen.queryByRole('dialog', { name: '书灵环身灵签' }), null);

  assert.equal(dock.getAttribute('data-book-spirit-positioned'), 'custom');
  assert.equal(dock.style.left, '200px');
  assert.equal(dock.style.top, '60px');
  assert.deepEqual(model.readBookSpiritPrefs(), {
    minimized: false,
    side: 'left',
    position: { x: 200, y: 60 },
  });

  // A normal click (without dragging) opens the popover below when anchored near the top edge.
  await new Promise((resolve) => setTimeout(resolve, 10));
  fireEvent.click(stageBtn);
  const dialog = await screen.findByRole('dialog', { name: '书灵环身灵签' });
  assert.ok(dialog.classList.contains('is-v-below'));
  assert.ok(dialog.classList.contains('is-h-right'));

  // Clicking corner-dock button snaps back and clears custom position.
  fireEvent.click(screen.getByRole('button', { name: '移到右下角' }));
  assert.equal(dock.getAttribute('data-book-spirit-positioned'), 'docked');
  assert.deepEqual(model.readBookSpiritPrefs(), { minimized: false, side: 'right' });
});

test('clampBookSpiritPosition, popover placement, and head-tilt dampening stay within safe bounds', () => {
  assert.deepEqual(
    model.clampBookSpiritPosition({ x: -100, y: 999 }, { width: 184, height: 220 }, { width: 1200, height: 800 }),
    { x: 12, y: 568 },
  );

  const topPlacement = model.resolveBookSpiritPopoverPlacement(
    { left: 40, top: 24, width: 184, height: 220 },
    { width: 1280, height: 800 },
    'left',
  );
  assert.equal(topPlacement.vertical, 'below');
  assert.equal(topPlacement.horizontal, 'left');

  const bottomPlacement = model.resolveBookSpiritPopoverPlacement(
    { left: 1050, top: 550, width: 184, height: 220 },
    { width: 1280, height: 800 },
    'right',
  );
  assert.equal(bottomPlacement.vertical, 'above');
  assert.equal(bottomPlacement.horizontal, 'right');

  // Head-tilt dampening caps extreme ParamAngleZ values cleanly without re-exporting moc3.
  assert.equal(live2dLoader.dampenBookSpiritHeadTilt(30), 6.5);
  assert.equal(live2dLoader.dampenBookSpiritHeadTilt(-30), -6.5);
  assert.equal(live2dLoader.dampenBookSpiritHeadTilt(6), 3);

  const params: Record<string, number> = { ParamAngleZ: 24 };
  const listeners: Record<string, () => void> = {};
  const breathParams = [
    { parameterId: 'ParamAngleX', peak: 15 },
    { parameterId: 'ParamAngleY', peak: 8 },
    { parameterId: 'ParamAngleZ', peak: 10 },
    { parameterId: 'ParamBodyAngleX', peak: 4 },
  ];
  const fakeInternal: Parameters<typeof live2dLoader.tuneBookSpiritInternalModel>[0] = {
    coreModel: {
      getParameterValueById: (id) => params[id] ?? 0,
      setParameterValueById: (id, value) => { params[id] = value; },
      addParameterValueById: (id, value) => { params[id] = (params[id] ?? 0) + value; },
    },
    focusController: { x: -0.65, y: 0.55, focus: () => undefined },
    breath: { getParameters: () => breathParams },
    on: (event, fn) => { listeners[event] = fn; },
    off: (event) => { delete listeners[event]; },
  };

  const cleanupTuning = live2dLoader.tuneBookSpiritInternalModel(fakeInternal);
  assert.equal(breathParams.find((p) => p.parameterId === 'ParamAngleZ')?.peak, 2.8);

  params.ParamAngleZ = 0;
  fakeInternal.updateFocus?.();
  assert.ok(Math.abs(params.ParamAngleZ) < 3, `expected gentle focus tilt, got ${params.ParamAngleZ}`);

  params.ParamAngleZ = 25;
  listeners.beforeModelUpdate?.();
  assert.equal(params.ParamAngleZ, 6.5);

  cleanupTuning();
  assert.equal(listeners.beforeModelUpdate, undefined);
});

test('orbital actions keep the current scene first, cap at three and match real commands', () => {
  const context = {
    section: 'chapters' as const, chapterId: 'ch-1', sceneId: 'sc-1',
    sceneCount: 2, hasScenePlan: true, hasSceneBody: false,
  };
  const slips = model.buildOrbitSlips('chapters', context, []);
  assert.equal(slips.length, 3);
  assert.equal(slips[0]?.id, 'chapters-scene-version');
  assert.deepEqual(slips[0]?.command, {
    section: 'chapters', action: 'chapter-ai', mode: 'scene_version', chapterId: 'ch-1', sceneId: 'sc-1',
  });
  assert.equal(model.resolveBookSpiritPrompt('提炼本场摘要与交接', 'chapters', { ...context, hasSceneBody: true }, [])?.id, 'chapters-scene-recap');
  assert.equal(model.resolveBookSpiritPrompt('排卷', 'chapters', context, [])?.command.action, 'planning-ai');
  assert.equal(model.resolveBookSpiritPrompt('给人物补一些细节', 'characters', {
    section: 'characters', entityId: 'char-2', canAiComplete: true,
  }, [])?.command.action, 'entity-complete');
  assert.equal(model.resolveBookSpiritPrompt('润色正文', 'chapters', undefined, []), undefined);
  assert.equal(model.resolveBookSpiritPrompt('世界法则势力因果包', 'info', undefined, []), undefined);
  assert.equal(model.resolveBookSpiritPrompt('核查本章设定冲突', 'chapters', context, []), undefined);
  assert.equal(model.resolveBookSpiritPrompt('随便一句话', 'info', undefined, []), undefined);
  assert.equal(model.resolveBookSpiritPrompt('  ', 'info', undefined, []), undefined);
});

test('dragging onto a declared target dispatches once and preserves the original dock preference', async () => {
  const { spiritDropAttributes } = await import('../src/shared/book-spirit/bookSpiritDrop');
  globalThis.fetch = (async () => new Response('[]', { status: 200 })) as typeof fetch;
  const preferences = { minimized: false, side: 'left' as const, position: { x: 60, y: 80 } };
  model.writeBookSpiritPrefs(preferences);
  const commands: unknown[] = [];
  const unsubscribe = bus.subscribeBookSpiritCommand('proj-1', 'info', (command) => commands.push(command));
  const target = document.createElement('section');
  for (const [key, value] of Object.entries(spiritDropAttributes('proj-1', 'dossier-field', '补写核心创意', {
    section: 'info', action: 'dossier-field', fieldKey: 'coreIdea',
  }))) target.setAttribute(key, value);
  document.body.append(target);
  const previous = document.elementsFromPoint;
  document.elementsFromPoint = () => [target];
  try {
    const { container } = render(<BookSpiritDeskCompanion projectId="proj-1" activeSection="info" open={false}
      onOpenChange={() => undefined} onNavigateAndDispatch={() => undefined} />);
    const stage = screen.getByRole('button', { name: '唤醒书灵灵签' });
    fireEvent.pointerDown(stage, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 400, clientY: 300 });
    await waitFor(() => assert.ok(target.classList.contains('is-spirit-drop-active')));
    assert.ok(screen.getByText('松手 · 补写核心创意'));
    fireEvent.pointerUp(window, { clientX: 400, clientY: 300 });
    assert.deepEqual(commands, [{ section: 'info', action: 'dossier-field', fieldKey: 'coreIdea' }]);
    assert.deepEqual(model.readBookSpiritPrefs(), preferences);
    assert.equal(target.classList.contains('is-spirit-drop-active'), false);
    assert.equal(container.querySelector('.is-dragging'), null);
    fireEvent.pointerDown(stage, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 400, clientY: 300 });
    fireEvent.pointerCancel(window, { clientX: 400, clientY: 300 });
    assert.equal(commands.length, 1);
    assert.deepEqual(model.readBookSpiritPrefs(), preferences);
  } finally {
    document.elementsFromPoint = previous;
    target.remove();
    unsubscribe();
  }
});

test('selection toolbar preserves textarea text and hides on empty selection, blur and Escape', async () => {
  const { SpiritSelectionSurface } = await import('../src/shared/ui/book-spirit/SpiritSelectionSurface');
  const inputs: unknown[] = [];
  const content = '雨落在旧书上，窗边的灯一直亮着。';
  render(<SpiritSelectionSurface originalText={content} onPolish={(input) => inputs.push(input)} onSummary={() => undefined}>
    <textarea aria-label="测试正文" defaultValue={content} />
  </SpiritSelectionSurface>);
  const textarea = screen.getByRole('textbox', { name: '测试正文' }) as HTMLTextAreaElement;
  fireEvent.focus(textarea);
  textarea.focus();
  textarea.setSelectionRange(7, 16);
  fireEvent.select(textarea);
  const bar = screen.getByRole('toolbar', { name: '书灵划词微修' });
  assert.ok(bar);
  fireEvent.mouseDown(screen.getByRole('button', { name: '请书灵润色这段' }));
  fireEvent.click(screen.getByRole('button', { name: '请书灵润色这段' }));
  assert.equal(textarea.value, content);
  assert.match((inputs[0] as { instruction: string }).instruction, /窗边的灯一直亮着/);
  fireEvent.select(textarea);
  assert.equal(screen.queryByRole('toolbar'), null);
  fireEvent.pointerDown(textarea);
  fireEvent.select(textarea);
  fireEvent.keyDown(textarea, { key: 'Escape' });
  assert.equal(screen.queryByRole('toolbar'), null);
  fireEvent.select(textarea);
  fireEvent.blur(textarea);
  assert.equal(screen.queryByRole('toolbar'), null);
  textarea.setSelectionRange(0, 0);
  fireEvent.select(textarea);
  assert.equal(screen.queryByRole('toolbar'), null);
});

test('orbit placement flips toward the viewport interior and clamps measured expanded content', () => {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 375, height: 420 }, { width: 320, height: 240 }]) {
    for (const left of [12, viewport.width - 196]) {
      for (const top of [12, viewport.height - 232]) {
        for (const height of [280, 650]) {
          const placement = model.resolveBookSpiritOrbitPlacement(
            { left, top, width: 184, height: 220 }, viewport, { width: 316, height },
          );
          assert.equal(placement.horizontal, left + 92 < viewport.width / 2 ? 'right' : 'left');
          assert.equal(placement.vertical, top + 110 < viewport.height / 2 ? 'below' : 'above');
          assert.ok(placement.left >= 12);
          assert.ok(placement.top >= 12);
          assert.ok(placement.left + placement.width <= viewport.width - 12);
          assert.ok(placement.top + placement.maxHeight <= viewport.height - 12);
        }
      }
    }
  }
});

test('workspace keeps preparation navigation with a single companion and no duplicate topbar entry', () => {
  const source = readFileSync(new URL('../src/features/projects/workspace/ProjectWorkspace.tsx', import.meta.url), 'utf8')
    + readFileSync(new URL('../src/features/projects/workspace/BookSpiritRailStatus.tsx', import.meta.url), 'utf8');
  const nav = readFileSync(new URL('../src/features/projects/workspace/workspaceNavigation.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /BookSpiritAvatar|topbarExtra=|书灵指令台/);
  assert.equal((source.match(/<BookSpiritDeskCompanion\b/g) ?? []).length, 1);
  assert.match(source, /归位/);
  assert.match(nav, /preparation/);
});

test('pending slips route every draft to its real review page and whisper opens a newly created draft', async () => {
  let drafts = [makeDraft({ id: 'd-profile', targetType: 'project_profile' })];
  const reads: string[] = [];
  globalThis.fetch = (async (input) => {
    reads.push(String(input));
    return new Response(JSON.stringify(drafts), { status: 200 });
  }) as typeof fetch;
  const navigations: unknown[] = [];
  const counts: number[] = [];
  function Harness() {
    const [open, setOpen] = React.useState(false);
    return <BookSpiritDeskCompanion projectId="proj-1" activeSection="info" open={open}
      onOpenChange={setOpen} onPendingCountChange={(count) => counts.push(count)}
      onNavigateAndDispatch={(section, command, patch) => navigations.push({ section, command, patch })} />;
  }
  const { container } = render(<Harness />);
  await waitFor(() => assert.equal(counts.at(-1), 1));
  assert.ok(reads.every((url) => url.endsWith('/projects/proj-1/ai-drafts?status=pending')));
  fireEvent.keyDown(window, { key: 'k', metaKey: true });
  fireEvent.click(await screen.findByRole('button', { name: /全书待审灵签 · 1 份/ }));
  fireEvent.click(screen.getByRole('button', { name: /卷宗补全 \/ 修改灵稿/ }));
  assert.deepEqual(navigations[0], {
    section: 'info', command: { section: 'info', action: 'dossier-ai', draftId: 'd-profile' }, patch: undefined,
  });
  drafts = [...drafts, makeDraft({ id: 'd-new', targetType: 'chapter_plans', targetId: 'vol-7' })];
  act(() => bus.notifyBookSpiritDraftsChanged('proj-1'));
  await waitFor(() => assert.equal(counts.at(-1), 2));
  const whisper = await screen.findByRole('button', { name: /新灵稿待审/ });
  assert.equal(container.querySelectorAll('.spirit-desk-whisper').length, 1);
  fireEvent.click(whisper);
  assert.deepEqual(navigations[1], {
    section: 'planning',
    command: { section: 'planning', action: 'planning-ai', mode: 'chapter_plans', volumeId: 'vol-7' },
    patch: { volumeId: 'vol-7' },
  });
  drafts = [...drafts, makeDraft({ id: 'd-discard', targetType: 'project_profile' })];
  act(() => bus.notifyBookSpiritDraftsChanged('proj-1'));
  await screen.findByRole('button', { name: /新灵稿待审/ });
  drafts = drafts.filter((draft) => draft.id !== 'd-discard');
  act(() => bus.notifyBookSpiritDraftsChanged('proj-1'));
  await waitFor(() => assert.ok(!container.querySelector('.spirit-desk-whisper')));
});

test('movement under six pixels stays a click and command capsule routes on Enter', async () => {
  globalThis.fetch = (async () => new Response('[]', { status: 200 })) as typeof fetch;
  const commands: unknown[] = [];
  function Harness() {
    const [open, setOpen] = React.useState(false);
    return <BookSpiritDeskCompanion projectId="proj-1" activeSection="info" open={open}
      onOpenChange={setOpen} onNavigateAndDispatch={(_section, command) => commands.push(command)} />;
  }
  const { container } = render(<Harness />);
  const stage = screen.getByRole('button', { name: '唤醒书灵灵签' });
  fireEvent.pointerDown(stage, { button: 0, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(window, { clientX: 105, clientY: 100 });
  assert.equal(container.querySelector('.is-dragging'), null);
  fireEvent.pointerUp(window);
  fireEvent.click(stage);
  assert.ok(screen.getByRole('dialog', { name: '书灵环身灵签' }));
  fireEvent.change(screen.getByRole('textbox', { name: '交代书灵一句' }), { target: { value: '核查世界法则因果包' } });
  fireEvent.submit(screen.getByRole('form', { name: '书灵交代条' }));
  assert.equal(commands.length, 0);
  assert.equal((screen.getByRole('textbox', { name: '交代书灵一句' }) as HTMLInputElement).value, '核查世界法则因果包');
  assert.ok(screen.getByText(/选择可用能力/));
  fireEvent.change(screen.getByRole('textbox', { name: '交代书灵一句' }), { target: { value: '排卷' } });
  fireEvent.submit(screen.getByRole('form', { name: '书灵交代条' }));
  assert.deepEqual(commands[0], { section: 'planning', action: 'planning-ai', mode: 'volumes' });
});

test('project changes discard stale pending reads and home operation restores the single stage', async () => {
  const requests: Array<{ url: string; resolve: (response: Response) => void }> = [];
  globalThis.fetch = ((input) => new Promise<Response>((resolve) => {
    requests.push({ url: String(input), resolve });
  })) as typeof fetch;
  model.writeBookSpiritPrefs({ minimized: true, side: 'left', position: { x: 100, y: 100 } });
  const counts: number[] = [];
  const props = {
    activeSection: 'info' as const, open: false, onOpenChange: () => undefined,
    onNavigateAndDispatch: () => undefined, onPendingCountChange: (count: number) => counts.push(count),
  };
  const { container, rerender } = render(<BookSpiritDeskCompanion {...props} projectId="proj-1" />);
  rerender(<BookSpiritDeskCompanion {...props} projectId="proj-2" homeToken={1} />);
  assert.deepEqual(model.readBookSpiritPrefs(), { minimized: false, side: 'right' });
  assert.equal(container.querySelectorAll('.spirit-live2d-stage').length, 1);
  assert.equal(screen.queryByRole('button', { name: '展开书灵灵签' }), null);
  await act(async () => {
    for (const request of requests.filter((item) => item.url.includes('proj-2'))) {
      request.resolve(new Response('[]', { status: 200 }));
    }
    await Promise.resolve();
  });
  await act(async () => {
    for (const request of requests.filter((item) => item.url.includes('proj-1'))) {
      request.resolve(new Response(JSON.stringify([makeDraft({ id: 'stale' })]), { status: 200 }));
    }
    await Promise.resolve();
  });
  assert.equal(counts.at(-1), 0);
  assert.equal(container.querySelector('.spirit-desk-dock')?.getAttribute('data-book-spirit-mood'), 'idle');
});

test('short viewports scale the dock to fit before positioning default and saved anchors', () => {
  const box = model.bookSpiritDockSize({ width: 320, height: 240 }, false);
  assert.ok(box.height <= 216);
  assert.ok(box.width <= 296);
  assert.equal(model.bookSpiritDockSize({ width: 1440, height: 900 }, false).height, 228);
  assert.equal(model.bookSpiritDockSize({ width: 320, height: 240 }, true).height, 48);
});

test('co-writing temporarily moves a minimized companion and returns to its saved free position without persisting the sheet position', async () => {
  globalThis.fetch = (async () => new Response('[]', { status: 200 })) as typeof fetch;
  model.writeBookSpiritPrefs({ minimized: true, side: 'left', position: { x: 120, y: 80 } });
  const { container } = render(<BookSpiritDeskCompanion projectId="proj-1" activeSection="info" open={false}
    onOpenChange={() => undefined} onNavigateAndDispatch={() => undefined} />);
  const dock = container.querySelector('.spirit-desk-dock') as HTMLElement;
  act(() => bus.publishBookSpiritCoWritingState({ open: true, sheetId: 'sheet', projectId: 'proj-1',
    label: '卷宗', streaming: true, sheetRect: { left: 150, top: 60, width: 980, height: 660 } }));
  assert.equal(dock.getAttribute('data-book-spirit-cowriting'), 'true');
  assert.equal(dock.getAttribute('data-book-spirit-mood'), 'writing');
  assert.notEqual(dock.style.left, '120px');
  assert.equal(container.querySelectorAll('.spirit-live2d-stage').length, 1);
  assert.deepEqual(model.readBookSpiritPrefs(), { minimized: true, side: 'left', position: { x: 120, y: 80 } });
  act(() => bus.publishBookSpiritCoWritingState({ open: false, sheetId: 'sheet', projectId: 'proj-1' }));
  assert.equal(dock.style.left, '120px');
  assert.equal(dock.style.top, '80px');
  assert.ok(screen.getByRole('button', { name: '展开书灵灵签' }));
});

test('story_cast catalog drafts do not trigger pending draft reminders or badges', async () => {
  const drafts = [
    makeDraft({ id: 'cast-1', targetType: 'story_cast', payload: { cast: [{ key: 'c1', name: '陈默' }] } }),
    makeDraft({ id: 'cast-2', targetType: 'story_cast', payload: { cast: [{ key: 'c2', name: '林小满' }] } }),
  ];
  globalThis.fetch = (async () => Response.json(drafts)) as typeof fetch;
  const counts: number[] = [];
  function Harness() {
    const [open, setOpen] = React.useState(false);
    return <BookSpiritDeskCompanion projectId="proj-1" activeSection="preparation" open={open}
      onOpenChange={setOpen} onPendingCountChange={(count) => counts.push(count)}
      onNavigateAndDispatch={() => undefined} />;
  }
  const { container } = render(<Harness />);
  await waitFor(() => assert.equal(counts.at(-1), 0));
  assert.equal(container.querySelector('.spirit-desk-dock')?.getAttribute('data-book-spirit-mood'), 'idle');
  assert.equal(screen.queryByText(/笺待审/), null);
  fireEvent.click(screen.getByRole('button', { name: '唤醒书灵灵签' }));
  assert.equal(screen.queryByText(/全书待审灵签/), null);
  assert.equal(screen.queryByText(/待审 2/), null);
});

test('left-docked Book Spirit clears desktop workbench rail and orbit stays clear of the avatar and bottom dock', () => {
  const leftDocked = model.resolveDockedBookSpiritPosition('left', { width: 184, height: 228 }, { width: 1440, height: 900 }, 240);
  assert.equal(leftDocked.x, 254);
  const orbit = model.resolveBookSpiritOrbitPlacement(
    { left: 254, top: 652, width: 184, height: 228 },
    { width: 1440, height: 900 },
    { width: 316, height: 320 },
  );
  assert.equal(orbit.horizontal, 'right');
  assert.ok(orbit.left >= 254 + 184 + 6);
  assert.ok(orbit.top + orbit.maxHeight <= 652 + Math.round(228 * 0.48));
});

test('drag release avoids glide snap-back, drop sense stays outside transformed dock, and side flip glides', async () => {
  const { spiritDropAttributes } = await import('../src/shared/book-spirit/bookSpiritDrop');
  globalThis.fetch = (async () => Response.json([])) as typeof fetch;
  const target = document.createElement('section');
  for (const [key, value] of Object.entries(spiritDropAttributes('proj-1', 'dossier-field', '润色简介', {
    section: 'info', action: 'dossier-field', fieldKey: 'summary',
  }))) target.setAttribute(key, value);
  document.body.append(target);
  const previous = document.elementsFromPoint;
  document.elementsFromPoint = () => [target];
  try {
    const { container } = render(<BookSpiritDeskCompanion projectId="proj-1" activeSection="info" open={false}
      onOpenChange={() => undefined} onNavigateAndDispatch={() => undefined} />);
    const dock = container.querySelector('.spirit-desk-dock') as HTMLElement;
    dock.getBoundingClientRect = () => new window.DOMRect(400, 300, 184, 228);
    const stage = screen.getByRole('button', { name: '唤醒书灵灵签' });
    fireEvent.pointerDown(stage, { button: 0, clientX: 440, clientY: 340 });
    fireEvent.pointerMove(window, { clientX: 520, clientY: 420 });
    await waitFor(() => assert.ok(screen.getByText('松手 · 润色简介')));
    const sense = screen.getByText('松手 · 润色简介');
    assert.equal(dock.contains(sense), false);
    document.elementsFromPoint = () => [];
    fireEvent.pointerUp(window, { clientX: 520, clientY: 420 });
    assert.equal(dock.classList.contains('is-gliding'), false);
    assert.equal(dock.style.transform, '');
    assert.equal(dock.style.left, '480px');
    assert.equal(dock.style.top, '380px');
    fireEvent.click(screen.getByRole('button', { name: '移到右下角' }));
    assert.equal(dock.classList.contains('is-gliding'), true);
  } finally {
    document.elementsFromPoint = previous;
    target.remove();
  }
});

