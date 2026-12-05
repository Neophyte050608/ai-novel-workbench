import './setupDom.ts';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import test, { afterEach, mock } from 'node:test';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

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
const { EditorDialog } = await import('../src/shared/ui/workbench/EditorDialog');
const { useUnsavedChangesGuard } = await import('../src/shared/hooks/useUnsavedChangesGuard');
const { PlanningWorkspace } = await import('../src/features/planning/PlanningWorkspace');
const { SubResourceSections } = await import('../src/features/entities/SubResourceSection');
const { EntityRelationsPanel } = await import('../src/features/entities/EntityRelationsPanel');
const { EntityModule } = await import('../src/features/entities/EntityModule');
const { moduleConfigs } = await import('../src/features/entities/config');
const { SceneChildSection } = await import('../src/features/scenes/SceneChildSection');
const { childConfigs } = await import('../src/features/scenes/sceneWorkspaceModel');
const { ProjectCreatePage } = await import('../src/features/projects/create/ProjectCreatePage');
const { hasUnsavedChanges } = await import('../src/shared/hooks/unsavedChangesRegistry');
const { ProjectDossier } = await import('../src/features/projects/dossier/ProjectDossier');
const { StreamingPreview } = await import('../src/shared/ui/workbench/StreamingPreview');
const { GenerationSources } = await import('../src/shared/ui/workbench/GenerationSources');
canvas.mock.restore();
hooks.deregister();

afterEach(() => { cleanup(); mock.restoreAll(); window.localStorage.clear(); });

test('generation preview distinguishes finished suggestions from adopted story content', () => {
  const view = render(<StreamingPreview title="人物建议" status="running" hasText={false} groups={[]} />);
  assert.ok(screen.getByRole('status').textContent?.includes('等待模型返回'));
  view.rerender(<StreamingPreview title="人物建议" status="running" hasText groups={[{ fields: [{ label: '姓名', value: '砾' }] }]} />);
  assert.ok(screen.getByRole('status').textContent?.includes('正在构思'));
  assert.ok(screen.getByText('1 项已展开'));
  view.rerender(<StreamingPreview title="人物建议" status="succeeded" hasText groups={[{ fields: [{ label: '姓名', value: '砾' }] }]} />);
  assert.ok(screen.getByRole('status').textContent?.includes('生成完成'));
  assert.ok(screen.getByText(/审阅后再采用/));
  assert.equal(screen.queryByRole('button', { name: '停止生成' }), null);
});

test('generation preview retains failed content and exposes the return action instead of stop', () => {
  const onReturn = mock.fn();
  render(<StreamingPreview title="地点建议" status="failed" hasText error="模型连接断开"
    onStop={() => {}} onReturn={onReturn} groups={[{ fields: [{ label: '名称', value: '旧城' }] }]} />);
  assert.match(screen.getByRole('alert').textContent ?? '', /模型连接断开/);
  assert.ok(screen.getByText('旧城'));
  assert.equal(screen.queryByRole('button', { name: '停止生成' }), null);
  fireEvent.click(screen.getByRole('button', { name: '返回待审建议' }));
  assert.equal(onReturn.mock.callCount(), 1);
});

test('source disclosure preserves distinct source types and clearly identifies candidate references', () => {
  const sources = [
    { id: 'character:1', name: '砾', kind: '人物' },
    { id: 'character_candidate:1', name: '砾的草稿', kind: '人物草稿', note: '尚未确认为正史' },
  ];
  const view = render(<GenerationSources sources={[...sources, sources[0]]} />);
  assert.ok(screen.getByText('2 项'));
  const disclosure = view.container.querySelector('details')!;
  assert.equal(disclosure.open, false);
  fireEvent.click(view.container.querySelector('summary')!);
  assert.ok(view.container.querySelector('ul'));
  assert.ok(screen.getByText('尚未确认为正史'));
  assert.equal(view.container.querySelectorAll('li').length, 2);
});

test('generation preview stops following when the author scrolls up and resumes on request', () => {
  const groups = [{ fields: [{ label: '简介', value: '正文' }] }];
  const view = render(<StreamingPreview title="方案" taskId="one" status="running" hasText groups={groups} />);
  const region = screen.getByRole('region', { name: '生成内容' });
  Object.defineProperties(region, { scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 200 } });
  region.scrollTop = 100;
  fireEvent.scroll(region);
  view.rerender(<StreamingPreview title="方案" taskId="one" status="running" hasText groups={[{ fields: [{ label: '简介', value: '正文继续展开' }] }]} />);
  assert.equal(region.scrollTop, 100);
  fireEvent.click(screen.getByRole('button', { name: '回到最新内容' }));
  assert.equal(region.scrollTop, 1000);
  assert.equal(screen.queryByRole('button', { name: '回到最新内容' }), null);
});

test('a restored terminal preview never reports time elapsed since the old task started', () => {
  render(<StreamingPreview title="旧方案" taskId="old" status="failed" hasText startedAt="2020-01-01T00:00:00Z" groups={[]} />);
  assert.equal(screen.queryByText(/已耗时/), null);
  assert.ok(screen.getByText('本次没有可展示的字段内容。'));
});

test('elapsed time freezes on completion and stays out of the status announcement', () => {
  let now = Date.parse('2026-12-05T00:01:00Z');
  mock.method(Date, 'now', () => now);
  const props = { title: '方案', taskId: 'same', hasText: true, startedAt: '2026-12-05T00:00:00Z', groups: [] };
  const view = render(<StreamingPreview {...props} status="running" />);
  assert.ok(screen.getByText('已耗时 1 分 0 秒'));
  assert.equal(screen.getByRole('status').textContent?.includes('秒'), false);
  now += 5000;
  view.rerender(<StreamingPreview {...props} status="succeeded" />);
  assert.ok(screen.getByText('已耗时 1 分 5 秒'));
  now += 60000;
  view.rerender(<StreamingPreview {...props} status="succeeded" />);
  assert.ok(screen.getByText('已耗时 1 分 5 秒'));
});

test('manual new-book input survives switching to AI and back, and protects navigation', async () => {
  render(<ProjectCreatePage genres={[]} tags={[]} creating={false} setFormApi={() => undefined}
    onBack={() => undefined} onCreate={() => undefined} onCreateFromInput={() => undefined} />);
  const title = screen.getByRole('textbox', { name: /小说名/ });
  fireEvent.change(title, { target: { value: '尚未创建的小说' } });
  assert.equal(hasUnsavedChanges(), true);
  fireEvent.click(screen.getByRole('button', { name: 'AI 构思新书' }));
  fireEvent.click(screen.getByRole('button', { name: '手动创建' }));
  assert.equal((screen.getByRole('textbox', { name: /小说名/ }) as HTMLInputElement).value, '尚未创建的小说');
});

test('failed new-book creation restores the unsaved input guard', async () => {
  const create = deferred<boolean>();
  render(<ProjectCreatePage genres={[]} tags={[]} creating={false} setFormApi={() => undefined}
    onBack={() => undefined} onCreate={() => create.promise} onCreateFromInput={() => undefined} />);
  fireEvent.change(screen.getByRole('textbox', { name: /小说名/ }), { target: { value: '尚未创建的小说' } });
  fireEvent.click(screen.getByRole('button', { name: /创建并进入/ }));
  assert.equal(hasUnsavedChanges(), false);
  await act(async () => create.resolve(false));
  assert.equal(hasUnsavedChanges(), true);
  assert.equal((screen.getByRole('textbox', { name: /小说名/ }) as HTMLInputElement).value, '尚未创建的小说');
});

test('dossier save preserves edits typed while the request is in flight', async () => {
  const pending = deferred<void>();
  render(<ProjectDossier project={{ id: 'audit', title: '卷宗', status: 'planning', genres: [], tags: [], createdAt: '', updatedAt: '' }}
    onSave={() => pending.promise} onProjectApplied={async () => {}} onDelete={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: /编辑/ }));
  const title = screen.getByRole('textbox', { name: /小说名/ });
  fireEvent.change(title, { target: { value: '提交时标题' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.ok(screen.getByRole('button', { name: '保存' }).className.includes('loading')));
  fireEvent.change(title, { target: { value: '保存中继续修改' } });
  await act(async () => pending.resolve());
  assert.equal((screen.getByRole('textbox', { name: /小说名/ }) as HTMLInputElement).value, '保存中继续修改');
  assert.equal(hasUnsavedChanges(), true);
});

test('new scene version keeps its live form after create and updates the same record on next save', async () => {
  const first = deferred<unknown>();
  const writes: { method: string; path: string; body: { content?: string } }[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'POST' || init?.method === 'PATCH') {
      writes.push({ method: init.method, path: input, body: JSON.parse(String(init.body)) });
      return reply(writes.length === 1 ? await first.promise : { id: 'saved-version', content: '之后的新正文' });
    }
    return reply([]);
  });
  render(<SceneChildSection projectId="novel" sceneId="scene-a" scenes={[]} config={childConfigs.versions} onChanged={() => undefined} />);
  fireEvent.click(screen.getByRole('button', { name: /新增正文版本/ }));
  const textarea = await screen.findByRole('textbox', { name: '正文' });
  fireEvent.change(textarea, { target: { value: '第一次提交正文' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.equal(writes.length, 1));
  fireEvent.change(textarea, { target: { value: '之后的新正文' } });
  await act(async () => { first.resolve({ id: 'saved-version', content: '第一次提交正文' }); });
  assert.equal(screen.getByRole('textbox', { name: '正文' }), textarea, 'the editor must not remount');
  assert.equal((textarea as HTMLTextAreaElement).value, '之后的新正文');
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.equal(writes.length, 2));
  assert.deepEqual(writes.map(write => write.method), ['POST', 'PATCH']);
  assert.ok(writes[1].path.endsWith('/scene-versions/saved-version'));
  assert.equal(writes[1].body.content, '之后的新正文');
});

function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((res) => { resolve = res; }); return { promise, resolve }; }
function reply(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status }); }
const volume = (id: string) => ({ id, projectId: 'novel', title: `Volume ${id}`, orderIndex: 0 });
const plan = (id: string) => ({ id, projectId: 'novel', title: `Plan ${id}`, orderIndex: 0, status: 'planned', canonStatus: 'draft' });

test('Planning ignores a late prior-volume response and cancelled navigation leaves selection intact', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a');
  const old = deferred<unknown>();
  mock.method(globalThis, 'fetch', async (input: string) => {
    if (input.endsWith('/volumes')) return reply([volume('a'), volume('b')]);
    if (input.includes('volumeId=a')) return reply(await old.promise);
    return reply([plan('b')]);
  });
  render(<PlanningWorkspace projectId="novel" />);
  fireEvent.click(await screen.findByRole('button', { name: /^Volume b/ }));
  await screen.findAllByText('Plan b');
  await act(async () => { old.resolve([plan('a')]); });
  assert.equal(screen.queryByText('Plan a'), null);
  assert.equal(screen.getByRole('button', { name: /^Volume b/ }).getAttribute('aria-pressed'), 'true');
  const cancel = (event: Event) => { (event as CustomEvent).detail.accepted = false; };
  window.addEventListener('ai-novel:workspace-detail-change', cancel);
  fireEvent.click(screen.getByRole('button', { name: /^Volume a/ }));
  assert.equal(screen.getByRole('button', { name: /^Volume b/ }).getAttribute('aria-pressed'), 'true');
  window.removeEventListener('ai-novel:workspace-detail-change', cancel);
});

test('volume switch clears plan in its request and a rejected automatic fallback never becomes local selection', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a&planId=a');
  const next = deferred<unknown>();
  const patches: Record<string, unknown>[] = [];
  const rejectFallback = (event: Event) => {
    const detail = (event as CustomEvent).detail;
    patches.push(detail.patch);
    if (detail.patch.planId === 'b') detail.accepted = false;
  };
  window.addEventListener('ai-novel:workspace-detail-change', rejectFallback);
  try {
    mock.method(globalThis, 'fetch', async (input: string) => {
      if (input.endsWith('/volumes')) return reply([volume('a'), volume('b')]);
      return reply(input.includes('volumeId=a') ? [plan('a')] : await next.promise);
    });
    render(<PlanningWorkspace projectId="novel" />);
    await screen.findAllByText('Plan a');
    fireEvent.click(screen.getByRole('button', { name: /^Volume b/ }));
    const volumeRequest = patches.find((patch) => patch.volumeId === 'b');
    assert.ok(volumeRequest && 'planId' in volumeRequest);
    assert.equal(volumeRequest.planId, undefined);
    await act(async () => { next.resolve([plan('b')]); });
    assert.equal(screen.queryByRole('heading', { name: 'Plan b' }), null);
    assert.equal(patches.filter((patch) => patch.planId === 'b').length, 1, 'no effect repeats rejected navigation');
  } finally {
    window.removeEventListener('ai-novel:workspace-detail-change', rejectFallback);
  }
});

test('late planning mutation does not select its original plan after a newer choice', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a');
  const mutation = deferred<unknown>();
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'POST') return reply(await mutation.promise);
    if (input.endsWith('/volumes')) return reply([volume('a')]);
    return reply([plan('a'), plan('b')]);
  });
  render(<PlanningWorkspace projectId="novel" />);
  await screen.findAllByText('Plan a');
  fireEvent.click(screen.getByRole('button', { name: '确认' }));
  fireEvent.click(screen.getByRole('button', { name: /^Plan b/ }));
  await act(async () => { mutation.resolve(plan('a')); });
  assert.equal(screen.getByRole('button', { name: /^Plan b/ }).getAttribute('aria-pressed'), 'true');
  assert.equal(screen.getByRole('heading', { name: 'Plan b' }).textContent, 'Plan b');
});

test('clearing a chapter plans volume saves it as unassigned', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a');
  const writes: Record<string, unknown>[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      writes.push(JSON.parse(String(init.body)));
      return reply({ ...plan('a'), volumeId: null });
    }
    if (input.endsWith('/volumes')) return reply([volume('a')]);
    return reply([{ ...plan('a'), volumeId: 'a' }]);
  });
  render(<PlanningWorkspace projectId="novel" />);
  await screen.findByRole('heading', { name: 'Plan a' });
  fireEvent.click(screen.getByRole('button', { name: /编辑$/ }));
  const dialog = await screen.findByRole('dialog');
  const select = dialog.querySelector('#volumeId')?.closest('.semi-select');
  assert.ok(select);
  fireEvent.mouseEnter(select);
  const clear = select.querySelector('.semi-select-clear');
  assert.ok(clear);
  fireEvent.click(clear);
  fireEvent.click(within(dialog).getByRole('button', { name: '保存' }));
  await waitFor(() => assert.equal(writes.length, 1));
  assert.equal(writes[0].volumeId, null);
});

test('relationship panel retains rows on failed create sync and retries only in the error state', async () => {
  const relation = { id: 'r1', projectId: 'novel', sourceType: 'character', sourceId: 'character-a', targetType: 'character', targetId: 'character-b', relationType: 'related_to', canonStatus: 'draft', isCurrent: true };
  let failed = false;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (input.includes('/relationships') && init?.method === 'POST') { failed = true; return reply(relation); }
    if (input.includes('/relationships')) return failed ? reply({ message: '关系断线' }, 500) : reply({ items: [relation], total: 1, page: 1, pageSize: 100 });
    if (input.endsWith('/characters')) return reply([{ id: 'character-a', name: '甲' }, { id: 'character-b', name: '乙' }]);
    return reply([]);
  });
  render(<EntityRelationsPanel projectId="novel" entityType="character" entityId="character-a" entityName="甲" />);
  await screen.findByText('共 1 条关联');
  assert.equal(screen.queryByRole('button', { name: '重试' }), null);
  fireEvent.click(screen.getByRole('button', { name: /新增关系/ }));
  fireEvent.click(await screen.findByRole('button', { name: '保存' }));
  await screen.findByText(/关系加载失败：关系断线/);
  assert.ok(screen.getByText('共 1 条关联'));
  assert.ok(screen.getByRole('button', { name: '删除关系 乙' }));
  failed = false;
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  await waitFor(() => assert.equal(screen.queryByText(/关系加载失败/), null));
  assert.equal(screen.queryByRole('button', { name: '重试' }), null);
});

test('Subresource save followed by failed sync retains saved data and error-only retry restores healthy state', async () => {
  const config = { kind: 'characterIdentities', title: '人物身份', addLabel: '新增身份', parentIdName: 'characterId', titleField: 'title', metaFields: [], fields: [{ key: 'title', label: '名称' }] } as const;
  let failed = false;
  let saved = false;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (input.endsWith('/identities') && init?.method === 'POST') { saved = true; failed = true; return reply({ id: 'identity-new', title: '保存身份' }); }
    if (input.endsWith('/identities')) return failed ? reply({ message: '身份加载断线' }, 500) : reply(saved ? [{ id: 'identity-new', title: '保存身份' }] : [{ id: 'identity-existing', title: '已有身份' }]);
    return reply([]);
  });
  render(<SubResourceSections projectId="novel" parentId="character-a" configs={[config as any]} />);
  await screen.findByText('已有身份');
  assert.equal(screen.queryByRole('button', { name: '重试' }), null);
  fireEvent.click(screen.getByRole('button', { name: /新增身份/ }));
  fireEvent.change(await screen.findByLabelText('名称'), { target: { value: '保存身份' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByText(/人物身份加载失败/);
  assert.ok(screen.getByText('保存身份'));
  assert.ok(screen.getByText('已有身份'));
  failed = false;
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  await waitFor(() => assert.equal(screen.queryByText(/人物身份加载失败/), null));
  assert.ok(screen.getByText('保存身份'));
  assert.equal(screen.queryByRole('button', { name: '重试' }), null);
});

test('location map preserves the ancestor path and loads real state records in their own tab', async () => {
  const locations = [
    { id: 'harbor', name: '雾港', narrativeRole: 'main_stage', locationType: 'region', canonStatus: 'confirmed' },
    { id: 'city', parentId: 'harbor', name: '雾港城', locationType: 'city', canonStatus: 'confirmed' },
    { id: 'tower', parentId: 'city', name: '望潮塔', aliases: ['北钟楼'], locationType: 'building', dangerLevel: 'high', visibility: 'secret', canonStatus: 'draft' },
    { id: 'other', name: '北境', locationType: 'region', canonStatus: 'confirmed' },
  ];
  let states = [
    { id: 'before', stage: '开放', orderIndex: 0, lifecycleStatus: 'active' },
    { id: 'after', stage: '封锁', orderIndex: 1, lifecycleStatus: 'sealed', controlSummary: '巡夜司', eventSummary: '潮门已经关闭' },
  ];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (input.endsWith('/locations')) return reply(locations);
    if (input.endsWith('/locations/tower') && init?.method === 'PATCH') {
      const tower = locations.find(({ id }) => id === 'tower')!;
      Object.assign(tower, JSON.parse(String(init.body)));
      return reply(tower);
    }
    if (input.endsWith('/tower/states') && init?.method === 'POST') {
      const next = { id: 'state-created', ...JSON.parse(String(init.body)) };
      states = [...states, next];
      return reply(next);
    }
    if (input.endsWith('/tower/states')) return reply(states);
    return reply([]);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><EntityModule projectId="novel" config={moduleConfigs.locations} /></QueryClientProvider>);
  await screen.findByRole('heading', { name: '雾港', exact: true });
  const search = screen.getByRole('textbox', { name: '搜索地点或别名' });
  fireEvent.change(search, { target: { value: '北钟楼' } });
  assert.ok(screen.getByText('命中 1 处'));
  assert.ok(screen.getByRole('button', { name: /^雾港城/, pressed: false }));
  assert.equal(screen.queryByRole('button', { name: '北境' }), null);
  fireEvent.click(screen.getByRole('button', { name: /^望潮塔/, pressed: false }));
  fireEvent.change(search, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: '收起', exact: true }));
  assert.ok(screen.getByRole('button', { name: /^望潮塔/, pressed: true }));
  const breadcrumb = screen.getByRole('navigation', { name: '层级路径' });
  fireEvent.click(within(breadcrumb).getByRole('button', { name: '雾港城' }));
  fireEvent.click(within(screen.getByRole('tabpanel', { name: '概览' })).getByRole('button', { name: /^望潮塔/ }));
  fireEvent.click(await screen.findByRole('tab', { name: '地点状态 2' }));
  const timeline = screen.getByRole('tabpanel', { name: '地点状态 2' });
  assert.match(within(timeline).getAllByRole('article')[0].textContent ?? '', /封锁.*巡夜司.*潮门已经关闭/);
  fireEvent.click(within(timeline).getByRole('button', { name: /新增状态/ }));
  const editor = await screen.findByRole('dialog');
  fireEvent.change(within(editor).getByLabelText('阶段'), { target: { value: '解封' } });
  fireEvent.click(within(editor).getByRole('button', { name: '保存' }));
  assert.ok(await screen.findByRole('tab', { name: '地点状态 3' }));
  assert.ok(screen.getByText('解封'));
  fireEvent.click(screen.getByRole('button', { name: '编辑', exact: true }));
  fireEvent.click(screen.getByRole('combobox'));
  fireEvent.click(await screen.findByText('顶层地点'));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => assert.equal(screen.getByRole('navigation', { name: '层级路径' }).textContent, '望潮塔'));
  assert.ok(screen.getByText(/又名 北钟楼/));
});

test('shared editor is a centered dialog with explicit footer and no accidental mask dismissal', async () => {
  const onCancel = mock.fn();
  const { rerender } = render(<EditorDialog title="编辑窗口样例" visible onCancel={onCancel} footer={<button>保存样例</button>}><input aria-label="样例输入" /></EditorDialog>);
  const dialog = await screen.findByRole('dialog');
  assert.ok(dialog.closest('.spirit-editor-dialog--standard'));
  assert.ok(dialog.closest('.semi-modal-wrap-center'));
  assert.ok(dialog.querySelector('.semi-modal-footer'));
  assert.ok(dialog.querySelector('.semi-modal-body'));
  fireEvent.click(document.querySelector('.semi-modal-mask')!);
  assert.equal(onCancel.mock.callCount(), 0);
  fireEvent.click(dialog.querySelector('.semi-modal-close')!);
  assert.equal(onCancel.mock.callCount(), 1);
  rerender(<EditorDialog title="长内容样例" size="reading" visible onCancel={onCancel}><textarea aria-label="正文样例" /></EditorDialog>);
  assert.ok(screen.getByRole('dialog').closest('.spirit-editor-dialog--reading'));
  assert.equal(screen.queryByText('保存样例'), null);
});

test('dialog close preserves dirty content on cancellation and accepts deliberate discard', async () => {
  const onClosed = mock.fn();
  function Harness() {
    const guard = useUnsavedChangesGuard();
    const close = () => { guard.guard('editor', onClosed); };
    return <EditorDialog title="受保护编辑" visible onCancel={close} footer={<button onClick={close}>取消编辑</button>}><input aria-label="受保护输入" onChange={() => guard.markDirty('editor')} /></EditorDialog>;
  }
  const confirm = mock.method(window, 'confirm', () => false);
  render(<Harness />);
  const input = await screen.findByRole('textbox', { name: '受保护输入' });
  fireEvent.change(input, { target: { value: '未保存的内容' } });
  fireEvent.click(screen.getByRole('dialog').querySelector('.semi-modal-close')!);
  assert.equal(confirm.mock.callCount(), 1);
  assert.equal((input as HTMLInputElement).value, '未保存的内容');
  assert.ok(screen.getByRole('dialog'));
  confirm.mock.mockImplementation(() => true);
  fireEvent.click(screen.getByRole('button', { name: '取消编辑' }));
  await waitFor(() => assert.equal(onClosed.mock.callCount(), 1));
});
