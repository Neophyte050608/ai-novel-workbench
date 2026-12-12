import './setupDom.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { afterEach } from 'node:test';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';
import type { Chapter, ChapterVersion } from '../src/features/chapters/types';
import type { Scene, SceneVersion } from '../src/features/chapters/sceneTypes';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@douyinfe/semi-illustrations') return {
      url: 'data:text/javascript,export const IllustrationNoContent=()=>null,IllustrationNoContentDark=()=>null;',
      shortCircuit: true,
    };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    if (/\.(png|jpg|webp)$/.test(url)) return { format: 'module', source: 'export default "test-image";', shortCircuit: true };
    if (url.startsWith('file:') && /\.(js|cjs)$/.test(url)) {
      const source = readFileSync(new URL(url), 'utf8').replace(/import \{.*?\} from 'date-fns-tz';/,
        `import tz from 'date-fns-tz'; const { toDate, format: dateFnsFormat, utcToZonedTime: dateFnsUtcToZonedTime, zonedTimeToUtc: dateFnsZonedTimeToUtc }=tz;`);
      return { format: /(^|\n)\s*(?:import\s|export\s)/.test(source) ? 'module' : 'commonjs', source, shortCircuit: true };
    }
    const result = nextLoad(url, context);
    if (url.startsWith('file:') && url.endsWith('/shared/api/client.ts')) {
      return { ...result, source: String(result.source).replace('import.meta.env.VITE_API_BASE', 'undefined') };
    }
    return result;
  },
});
Object.assign(globalThis, { React });
Object.assign(globalThis, { ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } });
Object.assign(globalThis, { EventSource: class { addEventListener() {} close() {} } });
const bus = await import('../src/shared/book-spirit/bookSpiritBus');

const originalFetch = globalThis.fetch;
afterEach(() => { cleanup(); bus.resetBookSpiritBusForTests(); window.localStorage.clear(); globalThis.fetch = originalFetch; });

test('co-writing coordinates dock outside the sheet on desktop and stay inside narrow viewports', async () => {
  const { resolveBookSpiritCoWritingPosition, resolveBookSpiritCoWritingSize } = await import('../src/shared/book-spirit/bookSpiritCoWritingModel');
  for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 640 }, { width: 320, height: 240 }]) {
    const size = { width: 90, height: 120 };
    const position = resolveBookSpiritCoWritingPosition(
      { left: 24, top: 24, width: viewport.width - 48, height: viewport.height - 48 }, size, viewport,
    );
    assert.ok(position.x >= 12 && position.y >= 12);
    assert.ok(position.x + size.width <= viewport.width - 12);
    assert.ok(position.y + size.height <= viewport.height - 12);
  }
  const desktopSheet = { left: 230, top: 70, width: 980, height: 740 };
  const desktopPos = resolveBookSpiritCoWritingPosition(desktopSheet, { width: 184, height: 228 }, { width: 1440, height: 900 });
  assert.deepEqual(desktopPos, { x: 1222, y: 590 });
  assert.ok(desktopPos.x >= desktopSheet.left + desktopSheet.width + 12);

  const laptopSheet = { left: 150, top: 56, width: 980, height: 688 };
  const laptopSize = resolveBookSpiritCoWritingSize(laptopSheet, { width: 184, height: 228, scale: 1 }, { width: 1280, height: 800 });
  const laptopPos = resolveBookSpiritCoWritingPosition(laptopSheet, laptopSize, { width: 1280, height: 800 });
  assert.equal(laptopSize.width, 126);
  assert.ok(laptopPos.x >= laptopSheet.left + laptopSheet.width + 12);
  assert.ok(laptopPos.x + laptopSize.width <= 1280 - 12);
});

test('ordinary workspace budgets do not change the active sheet size or position algorithm', async () => {
  const { bookSpiritDockSize, resolveWorkspaceCompanionSize } = await import('../src/features/projects/workspace/bookSpiritCompanionModel');
  const { resolveBookSpiritCoWritingSize, resolveBookSpiritCoWritingPosition } = await import('../src/shared/book-spirit/bookSpiritCoWritingModel');
  const viewport = { width: 1280, height: 800 };
  const sheet = { left: 150, top: 56, width: 980, height: 688 };
  assert.equal(resolveWorkspaceCompanionSize(viewport, false).width, 184);
  const active = resolveBookSpiritCoWritingSize(sheet, bookSpiritDockSize(viewport, false), viewport);
  assert.equal(active.width, 126);
  assert.deepEqual(resolveBookSpiritCoWritingPosition(sheet, active, viewport),
    resolveBookSpiritCoWritingPosition(sheet, { width: 126, height: 228 * 126 / 184, scale: 126 / 184 }, viewport));
  assert.equal(resolveWorkspaceCompanionSize({ width: 390, height: 844 }, false).mode, 'slot');
  assert.equal(resolveWorkspaceCompanionSize({ width: 390, height: 844 }, true).width, 48);
});

test('co-writing bus keeps project scope and restores the previous sheet when the top sheet unmounts', () => {
  const a = { open: true as const, sheetId: 'a', projectId: 'p1', streaming: false, label: '卷纲',
    sheetRect: { left: 100, top: 80, width: 980, height: 700 } };
  bus.publishBookSpiritCoWritingState(a);
  bus.publishBookSpiritCoWritingState({ ...a, sheetId: 'b', label: '正文', streaming: true });
  assert.equal(bus.getBookSpiritCoWritingState('p1')?.sheetId, 'b');
  assert.equal(bus.getBookSpiritCoWritingState('p2'), undefined);
  bus.publishBookSpiritCoWritingState({ open: false, sheetId: 'b', projectId: 'p1' });
  assert.equal(bus.getBookSpiritCoWritingState('p1')?.sheetId, 'a');
  bus.publishBookSpiritCoWritingState({ open: false, sheetId: 'a', projectId: 'p1' });
  assert.equal(bus.getBookSpiritCoWritingState('p1'), undefined);
});

test('tracing sheet keeps edited content mounted when comparison toggles and protects active generation', async () => {
  const canvasContext = window.HTMLCanvasElement.prototype.getContext;
  window.HTMLCanvasElement.prototype.getContext = (() => ({ fillRect() {}, clearRect() {} })) as unknown as typeof canvasContext;
  const { SpiritTracingSheet } = await import('../src/shared/ui/workbench/SpiritTracingSheet');
  window.HTMLCanvasElement.prototype.getContext = canvasContext;
  let closed = 0;
  const props = { visible: true, projectId: 'p1', title: '灵光夹页测试', onCancel: () => { closed++; },
    compareSlot: <p>已保存原文</p> };
  const { rerender } = render(<SpiritTracingSheet {...props}><textarea aria-label="灵稿" defaultValue="初稿" /></SpiritTracingSheet>);
  assert.ok(screen.getByRole('dialog', { name: '灵光夹页测试' }));
  const input = screen.getByRole('textbox', { name: '灵稿' });
  fireEvent.change(input, { target: { value: '作者修改' } });
  assert.equal(screen.queryByText('已保存原文'), null);
  fireEvent.click(screen.getByRole('button', { name: '对照原文' }));
  assert.ok(screen.getByText('已保存原文'));
  assert.equal(screen.getByRole('textbox', { name: '灵稿' }), input);
  assert.equal((input as HTMLTextAreaElement).value, '作者修改');
  rerender(<SpiritTracingSheet {...props} streaming><textarea aria-label="灵稿" defaultValue="初稿" /></SpiritTracingSheet>);
  fireEvent.click(screen.getByRole('button', { name: '收起夹页' }));
  assert.equal(closed, 0);
  assert.equal(bus.getBookSpiritCoWritingState('p1')?.streaming, true);
  rerender(<SpiritTracingSheet {...props}><textarea aria-label="灵稿" defaultValue="初稿" /></SpiritTracingSheet>);
  fireEvent.click(screen.getByRole('button', { name: '收起夹页' }));
  assert.equal(closed, 1);
  act(() => rerender(<SpiritTracingSheet {...props} visible={false}><span /></SpiritTracingSheet>));
  assert.equal(bus.getBookSpiritCoWritingState('p1'), undefined);
});

test('tracing sheet asks before closing dirty content and reports resize and unmount without clearing another sheet', async () => {
  const { SpiritTracingSheet } = await import('../src/shared/ui/workbench/SpiritTracingSheet');
  let closed = 0;
  const { container, unmount } = render(<SpiritTracingSheet visible title="保护灵稿" projectId="p1"
    dirty onCancel={() => { closed++; }}><input aria-label="编辑内容" defaultValue="未保存" /></SpiritTracingSheet>);
  const paper = document.querySelector('.spirit-tracing-sheet__paper') as HTMLElement;
  paper.getBoundingClientRect = () => ({ left: 120, top: 60, width: 980, height: 700 } as DOMRect);
  fireEvent(window, new Event('resize'));
  assert.equal(bus.getBookSpiritCoWritingState('p1')?.sheetRect.left, 120);
  fireEvent.click(screen.getByRole('button', { name: '收起夹页' }));
  assert.equal(closed, 0);
  assert.ok(screen.getByRole('alert'));
  fireEvent.click(screen.getByRole('button', { name: '继续执笔' }));
  assert.equal((screen.getByRole('textbox', { name: '编辑内容' }) as HTMLInputElement).value, '未保存');
  fireEvent.click(screen.getByRole('button', { name: '收起夹页' }));
  fireEvent.click(screen.getByRole('button', { name: '放弃修改并收起' }));
  assert.equal(closed, 1);
  assert.ok(container);
  unmount();
  assert.equal(bus.getBookSpiritCoWritingState('p1'), undefined);
});

test('AI shells migrate to tracing sheets while ordinary record editors keep their own shell', () => {
  for (const name of ['planning/PlanningAiDialog', 'chapters/ChapterChapterAiDialog',
    'chapters/ChapterSceneAiDialog', 'chapters/ChapterSceneBodyRecapDialog', 'projects/dossier/ProjectDossier']) {
    const source = readFileSync(new URL(`../src/features/${name}.tsx`, import.meta.url), 'utf8');
    assert.match(source, /(?:SpiritTracingSheet|AiWorkflowSheet)/);
    assert.doesNotMatch(source, /SideSheet|Drawer/);
  }
  const source = readFileSync(new URL('../src/shared/ui/workbench/SpiritTracingSheet.tsx', import.meta.url), 'utf8');
  const workflow = readFileSync(new URL('../src/shared/ui/workbench/AiWorkflowSheet.tsx', import.meta.url), 'utf8');
  assert.match(workflow, /<SpiritTracingSheet/);
  assert.doesNotMatch(workflow, /SideSheet|Drawer|features\//);
  assert.doesNotMatch(source, /SideSheet|Drawer/);
  assert.match(source, /<Modal/);
});

test('all writing review modes preserve draft editors inside tracing sheets and compare real saved text', async () => {
  const { ChapterSceneAiDialog } = await import('../src/features/chapters/ChapterSceneAiDialog');
  const { ChapterChapterAiDialog } = await import('../src/features/chapters/ChapterChapterAiDialog');
  const { ChapterSceneBodyRecapDialog } = await import('../src/features/chapters/ChapterSceneBodyRecapDialog');
  globalThis.fetch = (async () => new Response(JSON.stringify({ payload: {} }), { status: 200 })) as typeof fetch;
  const chapter = { id: 'ch1', projectId: 'p1', title: '码头', orderIndex: 1, status: 'draft', createdAt: '', updatedAt: '' } as Chapter;
  const scene = { id: 's1', projectId: 'p1', chapterId: 'ch1', title: '雨夜', orderIndex: 1, status: 'draft', createdAt: '', updatedAt: '' } as Scene;
  const draft = (targetType: string, payload: Record<string, unknown>): GeneratedDraft => ({
    id: `d-${targetType}`, projectId: 'p1', targetType, targetId: targetType.startsWith('chapter') ? 'ch1' : 's1',
    draftType: 'create', payload, status: 'pending', createdAt: '', updatedAt: '',
  });
  const props = { visible: true, projectId: 'p1', chapter, onClose: () => undefined,
    onDraftsChanged: async () => undefined, onApplied: async () => undefined };
  const saved = '已保存的原文：船舷灯光映着雨水，主角等待渡口最后一班船。';
  const currentVersion = { id: 'v1', content: saved, wordCount: saved.length } as ChapterVersion & SceneVersion;
  const cases = [
    <ChapterSceneAiDialog {...props} mode="scene_plan" scene={scene} existingSceneCount={1}
      characterOptions={[]} locationOptions={[]} pendingDraft={draft('scene_plan', { goal: '草稿场景目标', outline: '草稿展开' })}
      currentPlan={{ id: 'plan1', goal: '已保存计划目标', outline: saved } as import('../src/features/chapters/sceneTypes').ScenePlan} />,
    <ChapterChapterAiDialog {...props} mode="chapter_version" currentVersion={currentVersion}
      confirmedSceneSummaryCount={1} hasDirtyBody={false} onSwitchMode={() => undefined}
      pendingVersionDraft={draft('chapter_version', { content: '章节草稿内容，需要审阅后再采纳。' })} />,
    <ChapterChapterAiDialog {...props} mode="chapter_summary" currentVersion={currentVersion}
      confirmedSceneSummaryCount={1} hasDirtyBody={false} onSwitchMode={() => undefined}
      pendingSummaryDraft={draft('chapter_summary', { summary: '章节摘要草稿' })} />,
    <ChapterSceneBodyRecapDialog {...props} request={{ mode: 'scene_version' }} scene={scene} hasCurrentPlan
      currentVersion={currentVersion} onSwitchRequest={() => undefined}
      pendingVersionDraft={draft('scene_version', { content: '场景草稿内容，需要核对雨夜环境和人物动作后再正式采纳。' })} />,
    <ChapterSceneBodyRecapDialog {...props} request={{ mode: 'scene_recap', scope: 'both' }} scene={scene} hasCurrentPlan
      currentVersion={currentVersion} onSwitchRequest={() => undefined}
      pendingSummaryDraft={draft('scene_summary', { summary: '场景摘要草稿' })}
      pendingHandoffDraft={draft('scene_handoff', { nextSceneMust: ['交接草稿待核对'] })} />,
  ];
  for (const component of cases) {
    const { unmount } = render(component);
    assert.ok(screen.getByRole('dialog'));
    const editor = screen.getAllByRole('textbox').find((input) => input.tagName === 'TEXTAREA' && !(input as HTMLTextAreaElement).placeholder.includes('交代'));
    assert.ok(editor);
    fireEvent.click(screen.getByRole('button', { name: '对照原文' }));
    assert.ok(screen.getByRole('complementary', { name: '原文对照' }).textContent?.includes(saved));
    assert.ok(screen.getAllByRole('textbox').includes(editor));
    fireEvent.click(screen.getByRole('button', { name: '收起对照' }));
    assert.ok(screen.getAllByRole('textbox').includes(editor));
    unmount();
    assert.equal(bus.getBookSpiritCoWritingState('p1'), undefined);
  }
});

test('fragment intent pre-fills chapter and scene sheets with original comparison and no generation request', async () => {
  const { ChapterChapterAiDialog } = await import('../src/features/chapters/ChapterChapterAiDialog');
  const { ChapterSceneBodyRecapDialog } = await import('../src/features/chapters/ChapterSceneBodyRecapDialog');
  const { writingInputForSelection } = await import('../src/shared/book-spirit/bookSpiritSelection');
  const requests: string[] = [];
  globalThis.fetch = (async (input) => {
    requests.push(String(input));
    return new Response(JSON.stringify({ payload: {} }), { status: 200 });
  }) as typeof fetch;
  const chapter = { id: 'ch1', projectId: 'p1', title: '码头', orderIndex: 1, status: 'draft', createdAt: '', updatedAt: '' } as Chapter;
  const scene = { id: 's1', projectId: 'p1', chapterId: 'ch1', title: '雨夜', orderIndex: 1, status: 'planned', createdAt: '', updatedAt: '' } as Scene;
  const saved = '船舷灯光映着雨水，主角等待渡口最后一班船。';
  const currentVersion = { id: 'v1', content: saved } as ChapterVersion & SceneVersion;
  const props = { visible: true, projectId: 'p1', chapter, currentVersion,
    writingInput: writingInputForSelection('润色', '主角等待渡口最后一班船', saved),
    onClose: () => {}, onDraftsChanged: async () => {}, onApplied: async () => {} };
  for (const component of [
    <ChapterChapterAiDialog {...props} mode="chapter_version" confirmedSceneSummaryCount={1} hasDirtyBody={false} onSwitchMode={() => {}} />,
    <ChapterSceneBodyRecapDialog {...props} scene={scene} request={{ mode: 'scene_version' }} hasCurrentPlan onSwitchRequest={() => {}}
      pendingVersionDraft={{ id: 'old-draft', projectId: 'p1', targetType: 'scene_version', targetId: 's1',
        draftType: 'create', payload: { content: '已有待审初稿' }, status: 'pending', createdAt: '', updatedAt: '',
        generationMetadata: { mode: 'draft' } }} />,
  ]) {
    const { unmount } = render(component);
    assert.ok(screen.getAllByRole('textbox').some((input) => (input as HTMLTextAreaElement).value.includes('针对以下片段')));
    assert.ok(screen.getByRole('complementary', { name: '原文对照' }).textContent?.includes(saved));
    assert.ok(screen.getByRole('radio', { name: /通篇润色|润色打磨/ }).getAttribute('aria-checked') === 'true');
    unmount();
  }
  assert.ok(requests.every((url) => url.endsWith('/context')));
});

test('edited planning drafts still save before applying selected indexes through the existing API', async () => {
  const { PlanningAiDialog } = await import('../src/features/planning/PlanningAiDialog');
  const draft: GeneratedDraft = { id: 'd-volumes', projectId: 'p1', targetType: 'volumes', targetId: 'p1',
    draftType: 'create', status: 'pending', payload: { volumes: [{ title: '原始卷名', goal: '原目标', summary: '原卷纲' }] },
    createdAt: '', updatedAt: '' };
  const requests: Array<{ url: string; method?: string; body?: Record<string, unknown> }> = [];
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    if (!url.endsWith('/context') && (init?.method === 'PATCH' || init?.method === 'POST')) requests.push({ url, method: init.method, body });
    return new Response(JSON.stringify(url.endsWith('/context') ? { payload: {} }
      : { ...draft, payload: body?.payload ?? draft.payload, status: url.endsWith('/apply') ? 'applied' : 'pending' }), { status: 200 });
  }) as typeof fetch;
  let applied = 0;
  render(<PlanningAiDialog visible mode="volumes" projectId="p1" existingVolumeCount={2} existingPlanCount={0}
    pendingDraft={draft} onClose={() => undefined} onDraftsChanged={async () => undefined}
    onApplied={async () => { applied++; }} />);
  fireEvent.change(screen.getByDisplayValue('原始卷名'), { target: { value: '作者改过的卷名' } });
  fireEvent.click(screen.getByRole('button', { name: '追加写入选中分卷（1）' }));
  await waitFor(() => assert.equal(applied, 1));
  assert.deepEqual(requests.map((request) => [request.method, request.url]), [
    ['PATCH', '/api/projects/p1/ai-drafts/d-volumes'],
    ['POST', '/api/projects/p1/ai-drafts/d-volumes/apply'],
  ]);
  assert.deepEqual(requests[1]?.body, { selectedIndexes: [0] });
  const payload = requests[0]?.body?.payload as { volumes: Array<{ title: string }> };
  assert.equal(payload.volumes[0].title, '作者改过的卷名');
});

test('planning batch review uses indexed focus, overview reading mode, and a single ribbon feedback entry', async () => {
  const { PlanningAiDialog } = await import('../src/features/planning/PlanningAiDialog');
  const draft: GeneratedDraft = {
    id: 'd-vol-batch', projectId: 'p1', targetType: 'volumes', targetId: 'p1',
    draftType: 'create', status: 'pending',
    payload: {
      volumes: [
        { title: '第一卷 潮起', goal: '开局立意', summary: '主角入港。' },
        { title: '第二卷 暗涌', goal: '冲突升级', summary: '线索收束。' },
        { title: '第三卷 决潮', goal: '高潮对决', summary: '终局揭晓。' },
      ],
    },
    createdAt: '', updatedAt: '',
  };
  const writes: Array<{ url: string; body: Record<string, unknown> }> = [];
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    if (!url.endsWith('/context')) writes.push({ url, body });
    return new Response(JSON.stringify(url.endsWith('/context') ? { payload: {} } : url.endsWith('/stream')
      ? { taskId: 'vol-task' } : { ...draft, payload: body.payload ?? draft.payload, feedback: body.feedback }), { status: 200 });
  }) as typeof fetch;

  render(<PlanningAiDialog visible mode="volumes" projectId="p1" existingVolumeCount={0} existingPlanCount={0}
    pendingDraft={draft} onClose={() => undefined} onDraftsChanged={async () => undefined} onApplied={async () => undefined} />);

  // Only one volume editor is mounted at a time (no vertical waterfall of stacked forms)
  assert.ok(screen.getByDisplayValue('第一卷 潮起'));
  assert.equal(screen.queryByDisplayValue('第二卷 暗涌'), null);
  assert.equal(screen.queryByRole('button', { name: '按反馈重新生成' }), null);

  // Switch via index strip / next button
  fireEvent.click(screen.getByRole('button', { name: '下一卷' }));
  assert.ok(screen.getByDisplayValue('第二卷 暗涌'));
  assert.equal(screen.queryByDisplayValue('第一卷 潮起'), null);

  // Switch to read-only overview mode and jump directly to volume 3
  fireEvent.click(screen.getByRole('button', { name: '总览全卷' }));
  assert.equal(screen.queryByDisplayValue('第二卷 暗涌'), null);
  assert.ok(screen.getByText('主角入港。'));
  assert.ok(screen.getByText('终局揭晓。'));
  fireEvent.click(screen.getAllByRole('button', { name: '细修此卷' })[2]);
  assert.ok(screen.getByDisplayValue('第三卷 决潮'));

  // Single top ribbon feedback entry saves edits and regenerates
  fireEvent.change(screen.getByDisplayValue('第三卷 决潮'), { target: { value: '第三卷 潮落' } });
  fireEvent.change(screen.getByRole('textbox', { name: '修改意见' }), { target: { value: '拉大第二卷和第三卷矛盾' } });
  fireEvent.click(screen.getByRole('button', { name: '按意见重拟' }));
  await waitFor(() => assert.equal(writes.length, 2));
  assert.equal((writes[0].body.payload as { volumes: Array<{ title: string }> }).volumes[2].title, '第三卷 潮落');
  assert.equal(writes[1].body.sourceDraftId, 'd-vol-batch');
  assert.equal(writes[1].body.feedback, '拉大第二卷和第三卷矛盾');
});

test('chapter feedback regeneration saves edited prose before using the same draft as its source', async () => {
  const { ChapterChapterAiDialog } = await import('../src/features/chapters/ChapterChapterAiDialog');
  const chapter = { id: 'ch1', projectId: 'p1', title: '码头', orderIndex: 1 } as Chapter;
  const draft: GeneratedDraft = { id: 'chapter-draft', projectId: 'p1', targetType: 'chapter_version',
    targetId: 'ch1', draftType: 'create', status: 'pending', payload: { content: '原始正文' }, createdAt: '', updatedAt: '' };
  const writes: Array<{ url: string; body: Record<string, unknown> }> = [];
  globalThis.fetch = (async (input, init) => {
    const url = String(input), body = JSON.parse(String(init?.body ?? '{}'));
    if (!url.endsWith('/context')) writes.push({ url, body });
    return new Response(JSON.stringify(url.endsWith('/context') ? { payload: {} } : url.endsWith('/stream')
      ? { taskId: 'chapter-task' } : { ...draft, payload: body.payload, feedback: body.feedback }));
  }) as typeof fetch;
  render(<ChapterChapterAiDialog visible mode="chapter_version" projectId="p1" chapter={chapter}
    confirmedSceneSummaryCount={0} hasDirtyBody={false} pendingVersionDraft={draft}
    onClose={() => {}} onSwitchMode={() => {}} onDraftsChanged={async () => {}} onApplied={async () => {}} />);
  fireEvent.change(screen.getByRole('textbox', { name: '章节正文草案内容' }), { target: { value: '作者修订后的正文' } });
  fireEvent.change(screen.getByRole('textbox', { name: '重写批注' }), { target: { value: '加强留白' } });
  fireEvent.click(screen.getByRole('button', { name: '按批注重写' }));
  await waitFor(() => assert.equal(writes.length, 2));
  assert.deepEqual(writes[0].body.payload && (writes[0].body.payload as { content: string }).content, '作者修订后的正文');
  assert.equal(writes[1].body.sourceDraftId, draft.id);
  assert.equal(writes[1].body.feedback, '加强留白');
  assert.match(String(writes[1].body.requestKey), /^[\da-f-]{36}$/);
});

test('recap feedback preserves both edited forms and passes both draft sources with both scope', async () => {
  const { ChapterSceneBodyRecapDialog } = await import('../src/features/chapters/ChapterSceneBodyRecapDialog');
  const chapter = { id: 'ch1', projectId: 'p1' } as Chapter;
  const scene = { id: 's1', projectId: 'p1', chapterId: 'ch1', title: '雨夜', orderIndex: 1 } as Scene;
  const draft = (kind: string, payload: unknown): GeneratedDraft => ({
    id: kind, projectId: 'p1', targetType: `scene_${kind}`, targetId: 's1',
    draftType: 'create', status: 'pending', payload, createdAt: '', updatedAt: '',
  });
  const summary = draft('summary', { summary: '旧摘要' });
  const handoff = draft('handoff', { nextSceneMust: ['旧交接'] });
  const writes: Array<{ url: string; body: Record<string, unknown> }> = [];
  globalThis.fetch = (async (input, init) => {
    const url = String(input), body = JSON.parse(String(init?.body ?? '{}'));
    if (!url.endsWith('/context')) writes.push({ url, body });
    return new Response(JSON.stringify(url.endsWith('/context') ? { payload: {} } : url.endsWith('/stream')
      ? { taskId: 'recap-task' } : { ...(url.endsWith('/summary') ? summary : handoff), payload: body.payload, feedback: body.feedback }));
  }) as typeof fetch;
  render(<ChapterSceneBodyRecapDialog visible projectId="p1" chapter={chapter} scene={scene} hasCurrentPlan
    request={{ mode: 'scene_recap', scope: 'both' }} currentVersion={{ id: 'v1', content: '已激活正文' } as SceneVersion}
    pendingSummaryDraft={summary} pendingHandoffDraft={handoff} onClose={() => {}} onSwitchRequest={() => {}}
    onDraftsChanged={async () => {}} onApplied={async () => {}} />);
  fireEvent.change(screen.getByRole('textbox', { name: '核心摘要 *' }), { target: { value: '新摘要' } });
  fireEvent.click(screen.getByRole('button', { name: '下一场交接' }));
  fireEvent.change(screen.getByRole('textbox', { name: '下一场必须接住（每行一条）' }), { target: { value: '新交接' } });
  fireEvent.change(screen.getByRole('textbox', { name: '重拟批注' }),
    { target: { value: '细化风险' } });
  fireEvent.click(screen.getByRole('button', { name: '按批注重拟' }));
  await waitFor(() => assert.equal(writes.length, 3));
  assert.equal((writes[0].body.payload as { summary: string }).summary, '新摘要');
  assert.deepEqual((writes[1].body.payload as { nextSceneMust: string[] }).nextSceneMust, ['新交接']);
  assert.deepEqual(writes[2].body.sourceDraftIds, ['summary', 'handoff']);
  assert.equal(writes[2].body.scope, 'both');
  assert.equal(writes[2].body.feedback, '细化风险');
});

test('partial recap adoption removes the applied summary and preserves a failed handoff for retry', async () => {
  const { ChapterSceneBodyRecapDialog } = await import('../src/features/chapters/ChapterSceneBodyRecapDialog');
  const draft = (kind: string, payload: unknown): GeneratedDraft => ({
    id: kind, projectId: 'p1', targetType: `scene_${kind}`, targetId: 's1',
    draftType: 'create', status: 'pending', payload, createdAt: '', updatedAt: '',
  });
  let applied = 0;
  let closed = 0;
  globalThis.fetch = (async (input) => {
    const url = String(input);
    if (url.endsWith('/handoff/apply')) return new Response(JSON.stringify({ message: '交接暂时失败' }), { status: 500 });
    return new Response(JSON.stringify(url.endsWith('/context') ? { payload: {} } : { ...draft('summary', {}), status: 'applied' }));
  }) as typeof fetch;
  render(<ChapterSceneBodyRecapDialog visible projectId="p1" chapter={{ id: 'ch1' } as Chapter}
    scene={{ id: 's1', title: '雨夜', orderIndex: 1 } as Scene} hasCurrentPlan request={{ mode: 'scene_recap', scope: 'both' }}
    currentVersion={{ id: 'v1', content: '正文' } as SceneVersion} pendingSummaryDraft={draft('summary', { summary: '摘要' })}
    pendingHandoffDraft={draft('handoff', { nextSceneMust: ['交接'] })} onClose={() => { closed++; }}
    onSwitchRequest={() => {}} onDraftsChanged={async () => {}} onApplied={async () => { applied++; }} />);
  fireEvent.click(screen.getByRole('button', { name: '全部采纳为草稿（摘要 + 交接）' }));
  await waitFor(() => assert.equal(applied, 1));
  await waitFor(() => assert.equal(screen.queryByRole('heading', { name: '场景摘要草案' }), null));
  assert.ok(screen.getByRole('heading', { name: '场景交接草案' }));
  await waitFor(() => assert.equal((screen.getByRole('button', { name: '采纳交接为草稿' }) as HTMLButtonElement).disabled, false));
  assert.equal(closed, 0);
});
