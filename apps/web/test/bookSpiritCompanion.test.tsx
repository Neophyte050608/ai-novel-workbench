import './setupDom.ts';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { afterEach } from 'node:test';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    if (/\.(png|jpg|webp)$/.test(url)) return { format: 'module', source: 'export default "test-image";', shortCircuit: true };
    const result = nextLoad(url, context);
    if (!url.startsWith('file:')) return result;
    if (new URL(url).pathname.endsWith('/shared/api/client.ts')) {
      return { ...result, source: String(result.source).replace('import.meta.env.VITE_API_BASE', 'undefined') };
    }
    return result;
  },
});

Object.assign(globalThis, { React });

const bus = await import('../src/shared/book-spirit/bookSpiritBus');
const model = await import('../src/features/projects/workspace/bookSpiritCompanionModel');
const live2dLoader = await import('../src/shared/ui/book-spirit/live2dLoader');
const { BookSpiritDeskCompanion } = await import('../src/features/projects/workspace/BookSpiritDeskCompanion');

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

test('BookSpiritDeskCompanion renders fallback portrait, opens popover via click & Ctrl+K, reacts to streams/drafts, and persists dock prefs', async () => {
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
  const dialog = await screen.findByRole('dialog', { name: '书灵指令台' });
  assert.ok(dialog);
  assert.ok(screen.getByText('分卷规划草案'));

  // Expand full AI catalog and click an action.
  fireEvent.click(screen.getByRole('button', { name: /全书 AI 地图/ }));
  fireEvent.click(screen.getByRole('button', { name: /AI 拆解本章场景/ }));
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0]?.section, 'chapters');
  assert.deepEqual(dispatched[0]?.command, { section: 'chapters', action: 'chapter-ai', mode: 'chapter_scenes' });
  assert.equal(screen.queryByRole('dialog', { name: '书灵指令台' }), null);

  // Switch dock side & minimize to seal -> persisted to localStorage.
  fireEvent.click(screen.getByRole('button', { name: '移到左下角' }));
  assert.ok(container.querySelector('.spirit-desk-dock.is-left'));
  fireEvent.click(screen.getByRole('button', { name: '收起为灵印' }));
  assert.ok(screen.getByRole('button', { name: '展开书灵指令台' }));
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

  const stageBtn = screen.getByRole('button', { name: '唤醒书灵指令台' });

  // Drag the companion toward top-left of viewport.
  fireEvent.pointerDown(stageBtn, { button: 0, clientX: 1080, clientY: 660 });
  fireEvent.pointerMove(window, { clientX: 280, clientY: 160 });
  assert.equal(dock.classList.contains('is-dragging'), true);
  fireEvent.pointerUp(window, { clientX: 280, clientY: 160 });
  // Release click right after drag must NOT toggle the popover open.
  fireEvent.click(stageBtn);
  assert.equal(screen.queryByRole('dialog', { name: '书灵指令台' }), null);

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
  const dialog = await screen.findByRole('dialog', { name: '书灵指令台' });
  assert.ok(dialog.classList.contains('is-v-below'));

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
