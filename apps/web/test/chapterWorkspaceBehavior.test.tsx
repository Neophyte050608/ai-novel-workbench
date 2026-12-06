import './setupDom.ts';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import test, { afterEach, mock } from 'node:test';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Chapter, ChapterProfile } from '../src/features/chapters/types';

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
  React,
});
const canvas = mock.method(window.HTMLCanvasElement.prototype, 'getContext', () => ({ fillRect() {} }));
const { ChapterWorkspace } = await import('../src/features/chapters/ChapterWorkspace');
const { ChapterNavigator } = await import('../src/features/chapters/ChapterNavigator');
const { SceneWorkspace } = await import('../src/features/scenes/SceneWorkspace');
const { useSceneChildSession } = await import('../src/features/scenes/useSceneChildSession');
const { childConfigs } = await import('../src/features/scenes/sceneWorkspaceModel');
const { useProjectNavigation } = await import('../src/features/projects/workspace/useProjectNavigation');
const { useChapterSceneResources } = await import('../src/features/chapters/hooks/useChapterSceneResources');
const { useUnsavedChangesGuard } = await import('../src/shared/hooks/useUnsavedChangesGuard');
const { SceneChildSection } = await import('../src/features/scenes/SceneChildSection');
const { useSceneWorkspace, allSceneChapters } = await import('../src/features/scenes/useSceneWorkspace');
canvas.mock.restore();
hooks.deregister();

afterEach(() => {
  cleanup();
  mock.restoreAll();
  window.localStorage.clear();
});

function ChildSessionHarness({ sceneId = 'scene-a' }: { sceneId?: string }) {
  const [content, setContent] = React.useState('提交正文');
  const session = useSceneChildSession({
    projectId: 'novel', sceneId, scenes: [], config: childConfigs.versions, onChanged: () => undefined,
  });
  return <div>
    <div data-testid="child-rows">{session.list.items.map(item => item.id).join(',')}</div>
    <div data-testid="child-dirty">{String(session.editor.unsavedGuard.isDirty('versions'))}</div>
    <div data-testid="child-editing">{String(Boolean(session.editor.editingItem))}</div>
    <button onClick={() => {
      session.editor.setEditingItem({ item: { id: 'local-new', fields: {} }, projectId: 'novel', sceneId, kind: 'versions' });
      session.editor.setFormApi({ validate: async () => ({ content, source: 'user' }) });
    }}>打开子资源</button>
    <input aria-label="子资源正文" value={content} onChange={event => {
      setContent(event.target.value);
      session.actions.markChanged({ content: event.target.value });
    }} />
    <button onClick={session.actions.saveItem}>提交子资源</button>
  </div>;
}

test('scene child session ignores prior-scene list responses', async () => {
  const old = deferred<unknown>();
  mock.method(globalThis, 'fetch', async (input: string) => new Response(JSON.stringify(
    input.includes('scene-a') ? await old.promise : [{ id: 'version-b', content: 'B' }],
  )));
  const { rerender } = render(<ChildSessionHarness />);
  rerender(<ChildSessionHarness sceneId="scene-b" />);
  await waitFor(() => assert.equal(screen.getByTestId('child-rows').textContent, 'version-b'));
  await act(async () => { old.resolve([{ id: 'version-a', content: 'A' }]); });
  assert.equal(screen.getByTestId('child-rows').textContent, 'version-b');
});

test('scene child save keeps later edits open and dirty', async () => {
  const pending = deferred<unknown>();
  let submitted = false;
  mock.method(globalThis, 'fetch', async (_input: string, init?: RequestInit) => {
    if (init?.method === 'POST') { submitted = true; return new Response(JSON.stringify(await pending.promise)); }
    return new Response('[]');
  });
  render(<ChildSessionHarness />);
  fireEvent.click(screen.getByRole('button', { name: '打开子资源' }));
  fireEvent.click(screen.getByRole('button', { name: '提交子资源' }));
  await waitFor(() => assert.ok(submitted));
  fireEvent.change(screen.getByLabelText('子资源正文'), { target: { value: '提交之后的新修改' } });
  await act(async () => { pending.resolve({ id: 'saved-version' }); });
  assert.equal(screen.getByTestId('child-editing').textContent, 'true');
  assert.equal(screen.getByTestId('child-dirty').textContent, 'true');
  assert.equal((screen.getByLabelText('子资源正文') as HTMLInputElement).value, '提交之后的新修改');
});

test('saving scene body after later edits creates another version based on the saved body', async () => {
  const pending = deferred<unknown>();
  const writes: { method: string; path: string }[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'POST' || init?.method === 'PATCH') {
      writes.push({ method: init.method, path: input });
      return Response.json(writes.length === 1 ? await pending.promise : { id: 'saved-version', content: '更新正文' });
    }
    return Response.json([]);
  });
  render(<ChildSessionHarness />);
  fireEvent.click(screen.getByRole('button', { name: '打开子资源' }));
  fireEvent.click(screen.getByRole('button', { name: '提交子资源' }));
  await waitFor(() => assert.equal(writes.length, 1));
  fireEvent.change(screen.getByLabelText('子资源正文'), { target: { value: '更新正文' } });
  await act(async () => { pending.resolve({ id: 'saved-version', content: '提交正文' }); });
  fireEvent.click(screen.getByRole('button', { name: '提交子资源' }));
  await waitFor(() => assert.equal(writes.length, 2));
  assert.deepEqual(writes.map(write => write.method), ['POST', 'POST']);
  assert.ok(writes[1].path.endsWith('/scenes/scene-a/versions'));
});

test('scene studio edits base fields on paper and preserves input through the inline exit guard', async () => {
  setupSceneProfiles(id => ({ scene: { ...scene, id } }));
  await screen.findByRole('heading', { name: 'Scene A' });
  fireEvent.click(screen.getByRole('button', { name: /编辑$/ }));
  const title = await screen.findByRole('textbox', { name: '场景标题' });
  assert.equal(screen.queryByRole('dialog', { name: '编辑场景' }), null);
  assert.ok(document.querySelector('.spirit-scene-library-list'));
  fireEvent.change(title, { target: { value: '仍在原位的场景' } });
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
  assert.equal(screen.getByRole('textbox', { name: '场景标题' }), title);
  assert.equal((title as HTMLInputElement).value, '仍在原位的场景');
});

test('scene studio resource edit is inline and canon confirmation uses its own endpoint', async () => {
  const summary = { id: 'saved-summary', summary: '追到钟楼', keyEvents: [{ event: '钟声三响' }], canonStatus: 'draft', createdBy: 'ai' };
  const writes: string[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'POST') { writes.push(input); return Response.json({ ...summary, canonStatus: 'confirmed' }); }
    return Response.json(input.endsWith('/summaries') ? [summary] : []);
  });
  render(<SceneChildSection projectId="novel" sceneId="scene-a" scenes={[]} config={childConfigs.summaries} onChanged={() => undefined} />);
  fireEvent.click(await screen.findByRole('button', { name: /编辑场景摘要/ }));
  assert.equal(screen.queryByRole('dialog'), null);
  const text = screen.getByRole('textbox', { name: '摘要' });
  fireEvent.change(text, { target: { value: '保留新摘要' } });
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
  assert.equal(screen.getByRole('textbox', { name: '摘要' }), text);
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByRole('button', { name: '放弃修改' }));
  fireEvent.click(screen.getByRole('button', { name: '确认为正史' }));
  await waitFor(() => assert.deepEqual(writes, ['/api/projects/novel/scene-summaries/saved-summary/confirm']));
});

test('scene studio base save keeps later input and search never unmounts the editor', async () => {
  const pending = deferred<unknown>();
  setupSceneProfiles(id => ({ scene: { ...scene, id } }));
  const previousFetch = globalThis.fetch;
  let writing = false;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { writing = true; return Response.json(await pending.promise); }
    return previousFetch(input, init);
  });
  await screen.findByRole('heading', { name: 'Scene A' });
  fireEvent.click(screen.getByRole('button', { name: /编辑$/ }));
  const title = screen.getByRole('textbox', { name: '场景标题' });
  fireEvent.change(title, { target: { value: '提交标题' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.ok(writing));
  fireEvent.change(title, { target: { value: '稍后输入的新标题' } });
  fireEvent.change(screen.getByRole('textbox', { name: '检索场景' }), { target: { value: '无结果' } });
  await act(async () => { pending.resolve({ ...scene, title: '提交标题' }); });
  assert.equal(screen.getByRole('textbox', { name: '场景标题' }), title);
  assert.equal((title as HTMLInputElement).value, '稍后输入的新标题');
});

function SceneIndexHarness() {
  const workspace = useSceneWorkspace({ projectId, normalizeSceneInput: values => values });
  return <div>
    <button onClick={() => workspace.selectChapter(allSceneChapters)}>全书场景</button>
    <button onClick={() => workspace.setSelectedSceneId('scene-b')}>选择 B 场景</button>
    <span data-testid="scene-index">{workspace.scenes.map(scene => scene.id).join(',')}</span>
    <span data-testid="scene-index-profile">{workspace.profile?.scene.id}</span>
    <span data-testid="scene-index-error">{workspace.listError}</span>
  </div>;
}

test('scene studio all-chapter index reads both chapters and accepts a profile in the second chapter', async () => {
  window.history.replaceState(null, '', `/?projectId=${projectId}&section=scenes&chapterId=a`);
  const readChapters = new Set<string>();
  mock.method(globalThis, 'fetch', async (input: string) => {
    const path = input.slice(base.length);
    if (path === '/chapters') return Response.json(chapters);
    if (path === '/chapters/a/scenes' || path === '/chapters/b/scenes') {
      readChapters.add(path);
      return Response.json([{ ...scene, id: path.includes('/b/') ? 'scene-b' : 'scene-a', chapterId: path.includes('/b/') ? 'b' : 'a' }]);
    }
    if (path === '/scenes/scene-b/profile') return Response.json({ scene: { ...scene, id: 'scene-b', chapterId: 'b' } });
    if (path === '/scenes/scene-a/profile') return Response.json({ scene });
    return Response.json([]);
  });
  render(<SceneIndexHarness />);
  await waitFor(() => assert.equal(screen.getByTestId('scene-index').textContent, 'scene-a'));
  fireEvent.click(screen.getByRole('button', { name: '全书场景' }));
  await waitFor(() => assert.equal(screen.getByTestId('scene-index').textContent, 'scene-a,scene-b'));
  fireEvent.click(screen.getByRole('button', { name: '选择 B 场景' }));
  await waitFor(() => assert.equal(screen.getByTestId('scene-index-profile').textContent, 'scene-b'));
  assert.ok(readChapters.has('/chapters/b/scenes'));
  cleanup();
  window.history.replaceState(null, '', `/?projectId=${projectId}&section=scenes&chapterId=${allSceneChapters}&sceneId=scene-b`);
  render(<SceneIndexHarness />);
  await waitFor(() => assert.equal(screen.getByTestId('scene-index').textContent, 'scene-a,scene-b'));
  await waitFor(() => assert.equal(screen.getByTestId('scene-index-profile').textContent, 'scene-b'));
});

test('scene studio resource validation cannot write after its editor has been replaced', async () => {
  const validation = deferred<unknown>();
  const writes: string[] = [];
  function Harness() {
    const session = useSceneChildSession({ projectId, sceneId: scene.id, scenes: [], config: childConfigs.plans, onChanged: () => undefined });
    return <div>
      <button onClick={() => {
        session.editor.setEditingItem({ item: { id: 'local-one', fields: {} }, projectId, sceneId: scene.id, kind: 'plans', formKey: 'one' });
        session.editor.setFormApi({ getValues: () => ({ goal: '旧计划' }), validate: () => validation.promise });
      }}>打开计划会话</button>
      <button onClick={session.actions.saveItem}>保存计划会话</button>
      <button onClick={() => session.editor.setEditingItem(undefined)}>关闭计划会话</button>
    </div>;
  }
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'POST') writes.push(input);
    return Response.json([]);
  });
  render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: '打开计划会话' }));
  fireEvent.click(screen.getByRole('button', { name: '保存计划会话' }));
  fireEvent.click(screen.getByRole('button', { name: '关闭计划会话' }));
  await act(async () => { validation.resolve({ goal: '旧计划' }); });
  assert.deepEqual(writes, []);
});

test('scene studio late body creation never activates after the editor unmounts', async () => {
  const pending = deferred<unknown>();
  const writes: string[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      writes.push(input);
      return Response.json(await pending.promise);
    }
    return Response.json([]);
  });
  const { unmount } = render(<SceneChildSection projectId={projectId} sceneId={scene.id} scenes={[]}
    config={childConfigs.versions} onChanged={() => undefined} />);
  fireEvent.click(screen.getByRole('button', { name: /新增正文版本/ }));
  fireEvent.change(screen.getByRole('textbox', { name: '正文' }), { target: { value: '旧请求正文' } });
  fireEvent.click(screen.getByRole('checkbox', { name: '保存后设为当前正文' }));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.equal(writes.length, 1));
  unmount();
  await act(async () => { pending.resolve({ id: 'late-version', content: '旧请求正文' }); });
  assert.equal(writes.length, 1);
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
  withDraft?: boolean;
  withNavigation?: boolean;
  secondScene?: boolean;
  sceneProfile?: () => unknown | Promise<unknown>;
  scenePlans?: unknown[];
  sceneCurrentPlanId?: string;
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
    const chapter = chapters.find(({ id }) => path.startsWith(`/chapters/${id}/`));
    let data: unknown = [];
    if (path === '/chapters') data = chapters;
    else if (chapter && path.endsWith('/profile')) data = await (options.getProfile?.(chapter) ?? profile(chapter, applied ? 'Refreshed server body' : undefined));
    else if (chapter && path.endsWith('/versions') && method === 'POST') data = options.save ? await options.save : { id: 'saved' };
    else if (chapter && path.endsWith('/activate')) data = chapter;
    else if (path === '/chapters/a/scenes' && options.withDraft) data = options.secondScene ? [scene, { ...scene, id: 'scene-b', title: 'Scene B', orderIndex: 1 }] : [{ ...scene, currentPlanId: options.sceneCurrentPlanId }];
    else if (path === '/scenes/scene-b/profile') data = { scene: { ...scene, id: 'scene-b', title: 'Scene B' } };
    else if (path === '/scenes/scene-a/profile') data = options.sceneProfile ? await options.sceneProfile() : { scene, currentPlan: applied ? { id: 'applied-plan', goal: 'New scene goal' } : null };
    else if (path === '/scenes/scene-a/plans') data = options.scenePlans ?? [];
    else if (path === '/ai-drafts?status=pending' && options.withDraft && !applied) data = [draft];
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

test('automatic first-chapter selection retains progress for other chapters', async () => {
  const delayed = deferred<ChapterProfile>();
  setup({ withoutChapterId: true, getProfile: chapter => chapter.id === 'b' ? delayed.promise : profile(chapter) });
  await waitFor(() => assert.equal(body().value, 'Server A'));
  await act(async () => { delayed.resolve(profile(chapters[1])); });
  await waitFor(() => assert.ok(screen.getByRole('button', { name: /Chapter B/ }).classList.contains('is-blocked')));
  fireEvent.click(screen.getAllByRole('button', { name: '有阻塞' })[0]);
  assert.ok(screen.getByRole('button', { name: /Chapter B/ }));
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


function setupSceneProfiles(load: (id: string) => unknown | Promise<unknown>) {
  window.history.replaceState(null, '', `/?view=workspace&projectId=${projectId}&section=scenes&chapterId=a&sceneId=scene-a`);
  const second = { ...scene, id: 'scene-b', title: 'Scene B', orderIndex: 1 };
  mock.method(globalThis, 'fetch', async (input: string) => {
    const path = input.slice(base.length);
    let data: unknown = [];
    if (path === '/chapters') data = chapters;
    else if (path === '/chapters/a/scenes') data = [scene, second];
    else if (path.endsWith('/profile')) data = await load(path.includes('scene-b') ? 'scene-b' : 'scene-a');
    return Response.json(data);
  });
  render(<SceneWorkspace projectId={projectId} />);
  return second;
}

test('standalone scene detail failure preserves unknown state and exposes retry', async () => {
  let failing = true;
  setupSceneProfiles((id) => {
    if (failing) throw new Error('Offline scene');
    return { scene: { ...scene, id }, currentVersion: { id: 'v', content: 'Recovered scene' } };
  });
  await screen.findByRole('button', { name: '重试场景详情' });
  failing = false;
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '重试场景详情' }));
    await new Promise(resolve => setTimeout(resolve, 100));
  });
  assert.equal(screen.queryByRole('button', { name: '重试场景详情' }), null);
});

test('standalone scene selection is cancellable before clearing its known profile', async () => {
  setupSceneProfiles((id) => ({ scene: { ...scene, id } }));
  await screen.findByRole('button', { name: /Scene B/ });
  const cancel = (event: Event) => { (event as CustomEvent).detail.accepted = false; };
  window.addEventListener('ai-novel:workspace-detail-change', cancel);
  try {
    fireEvent.click(screen.getByRole('button', { name: /Scene B/ }));
    assert.equal(screen.getByRole('heading', { name: 'Scene A' }).textContent, 'Scene A');
  } finally { window.removeEventListener('ai-novel:workspace-detail-change', cancel); }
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
