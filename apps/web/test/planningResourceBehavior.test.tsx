import './setupDom.ts';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import test, { afterEach, mock } from 'node:test';
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from './queryTestUtils';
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
window.HTMLElement.prototype.scrollIntoView ??= () => undefined;
const canvas = mock.method(window.HTMLCanvasElement.prototype, 'getContext', () => ({ fillRect() {} }));
const { EditorDialog } = await import('../src/shared/ui/workbench/EditorDialog');
const { useUnsavedChangesGuard } = await import('../src/shared/hooks/useUnsavedChangesGuard');
const { PlanningWorkspace } = await import('../src/features/planning/PlanningWorkspace');
const { usePlanningWorkspace } = await import('../src/features/planning/usePlanningWorkspace');
const { hasUnsavedChanges } = await import('../src/shared/hooks/unsavedChangesRegistry');
const { SubResourceSections } = await import('../src/features/entities/SubResourceSection');
const { EntityRelationsPanel } = await import('../src/features/entities/EntityRelationsPanel');
const { EntityModule } = await import('../src/features/entities/EntityModule');
const { moduleConfigs } = await import('../src/features/entities/config');
const { ProjectCreatePage } = await import('../src/features/projects/create/ProjectCreatePage');
const { ProjectDossier } = await import('../src/features/projects/dossier/ProjectDossier');
const { StreamingPreview } = await import('../src/shared/ui/workbench/StreamingPreview');
const { GenerationSources } = await import('../src/shared/ui/workbench/GenerationSources');
const { StoryPreparationWorkspace } = await import('../src/features/story-preparation/StoryPreparationWorkspace');
const { preparationApi } = await import('../src/features/story-preparation/useStoryPreparation');
const { useRelationshipWorkspace } = await import('../src/features/relationships/useRelationshipWorkspace');
const { RelationshipLedger } = await import('../src/features/relationships/RelationshipLedger');
const { RelationshipWorkspace } = await import('../src/features/relationships/RelationshipWorkspace');
const { RelationshipEvidenceButton } = await import('../src/features/relationships/RelationshipEvidenceButton');
const { relationshipEditorInput, relationshipStages } = await import('../src/features/relationships/relationshipEditorModel');
canvas.mock.restore();
hooks.deregister();

afterEach(() => { cleanup(); mock.restoreAll(); window.localStorage.clear(); });

test('faction paper editing keeps the organization tree and excludes descendants from parent choices', async () => {
  const factions = [
    { id: 'faction-root', projectId: 'novel', name: '夜巡司', ideology: '守护城池', importance: 8, canonStatus: 'confirmed' },
    { id: 'faction-child', projectId: 'novel', name: '内城分署', parentId: 'faction-root', importance: 6, canonStatus: 'draft' },
    { id: 'faction-other', projectId: 'novel', name: '暗潮社', importance: 7, canonStatus: 'draft' },
  ];
  const writes: { path: string; body: unknown }[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body));
      writes.push({ path: input, body });
      return reply({ ...factions[0], ...body });
    }
    if (input.endsWith('/factions')) return reply(factions);
    if (input.includes('/faction-root/profile')) return reply({ faction: factions[0] });
    return reply([]);
  });
  render(<EntityModule projectId="novel" config={moduleConfigs.factions} />);
  await screen.findByRole('heading', { name: '夜巡司' });
  fireEvent.click(screen.getByRole('button', { name: '修改核心理念' }));
  const input = await screen.findByRole('textbox', { name: '核心理念' });
  assert.ok(document.querySelector('.spirit-entity-list'));
  fireEvent.change(input, { target: { value: ' ' } });
  fireEvent.click(screen.getByRole('button', { name: '保存此项' }));
  await waitFor(() => assert.equal(writes.length, 1));
  assert.deepEqual(writes[0].body, { ideology: null });
  fireEvent.click(screen.getByRole('button', { name: /整页执笔态/ }));
  const parent = screen.getByRole('combobox', { name: '上级势力' });
  fireEvent.click(parent);
  const options = screen.getAllByRole('option').map(option => option.textContent);
  assert.ok(options.some(text => text?.includes('暗潮社')));
  assert.equal(options.some(text => text?.includes('夜巡司') || text?.includes('内城分署')), false);
});

test('new faction uses a blank centered form and keeps linked summaries out of the editable fields', async () => {
  mock.method(globalThis, 'fetch', async (input: string) => input.endsWith('/factions')
    ? reply([{ id: 'root', name: '夜巡司', importance: 8, canonStatus: 'confirmed' }])
    : input.includes('/root/profile') ? reply({ faction: { id: 'root', name: '夜巡司', importance: 8, canonStatus: 'confirmed' } })
      : reply([]));
  render(<EntityModule projectId="novel" config={moduleConfigs.factions} />);
  await screen.findByRole('heading', { name: '夜巡司' });
  fireEvent.click(screen.getByRole('button', { name: /新增势力/ }));
  const dialog = await screen.findByRole('dialog', { name: '新增势力' });
  assert.equal((within(dialog).getByRole('textbox', { name: '势力名' }) as HTMLInputElement).value, '');
  assert.equal(within(dialog).queryByRole('textbox', { name: /成员|相关规则|备注/ }), null);
  fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
  assert.ok(screen.getByRole('heading', { name: '夜巡司' }));
});

test('faction state save updates the current stage and base-save reload keeps the same tree', async () => {
  const faction = { id: 'root', projectId: 'novel', name: '夜巡司', goal: '基础目标', ideology: '旧理念', importance: 8, canonStatus: 'confirmed' };
  let stage = { id: 'state-one', factionId: 'root', stage: '雾夜', goal: '旧阶段目标', orderIndex: 1 };
  let stateSaved = false;
  let baseSaved = false;
  const list = deferred<unknown>();
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH' && input.endsWith('/states/state-one')) {
      stage = { ...stage, ...JSON.parse(String(init.body)) };
      stateSaved = true;
      return reply(stage);
    }
    if (init?.method === 'PATCH' && input.endsWith('/factions/root')) {
      baseSaved = true;
      return reply({ ...faction, ...JSON.parse(String(init.body)) });
    }
    if (input.endsWith('/factions')) return reply(baseSaved ? await list.promise : [faction]);
    if (input.endsWith('/factions/root/profile')) return reply({ faction, latestState: stage });
    if (input.endsWith('/factions/root/states')) return reply([stage]);
    return reply([]);
  });
  render(<EntityModule projectId="novel" config={moduleConfigs.factions} />);
  const stagePanel = await screen.findByRole('region', { name: '当前势力阶段' });
  fireEvent.click(screen.getByRole('button', { name: /编辑势力状态/ }));
  const dialog = await screen.findByRole('dialog', { name: '编辑势力状态' });
  fireEvent.change(within(dialog).getByRole('textbox', { name: '目标' }), { target: { value: '新的阶段目标' } });
  fireEvent.click(within(dialog).getByRole('button', { name: '保存' }));
  await waitFor(() => assert.ok(stateSaved));
  await waitFor(() => assert.ok(stagePanel.textContent?.includes('新的阶段目标')));
  const tree = document.querySelector('.spirit-entity-tree');
  fireEvent.click(screen.getByRole('button', { name: '修改核心理念' }));
  fireEvent.change(await screen.findByRole('textbox', { name: '核心理念' }), { target: { value: '新理念' } });
  fireEvent.click(screen.getByRole('button', { name: '保存此项' }));
  await waitFor(() => assert.ok(baseSaved));
  assert.equal(document.querySelector('.spirit-entity-tree'), tree);
  await act(async () => { list.resolve([faction]); });
});

const relation = { id: 'relation-one', projectId: 'novel', sourceType: 'character', sourceId: 'a', targetType: 'character', targetId: 'b',
  relationType: 'ally', label: '同行', description: '一起追查', isCurrent: true, importance: 5, strength: 7, canonStatus: 'draft', createdAt: '', updatedAt: '' } as const;

test('relationship inline patch preserves endpoints and deliberate text clearing', () => {
  const input = relationshipEditorInput({ relationType: 'ally', label: '', description: '新说明', direction: 'bidirectional',
    startsAt: '', endsAt: '第 8 章', strength: 8, importance: 4, isCurrent: false }, false);
  assert.equal(input.label, '');
  assert.equal(input.startsAt, '');
  assert.equal(input.description, '新说明');
  assert.equal('sourceId' in input, false);
  assert.equal('canonStatus' in input, false);
  assert.deepEqual(relationshipStages([relation, { ...relation, id: 'reverse', sourceId: 'b', targetId: 'a', isCurrent: false }], relation)
    .map(item => item.id), ['reverse', 'relation-one']);
});

test('relationship save keeps later input and selection after the old request finishes', async () => {
  const pending = deferred<unknown>();
  const writes: any[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { writes.push(JSON.parse(String(init.body))); return reply(await pending.promise); }
    if (input.endsWith('/characters')) return reply(['a', 'b'].map(id => ({ id, projectId: 'novel', name: id })));
    return reply({ items: [relation], page: 1, pageSize: 100, total: 1 });
  });
  const { result } = renderHook(() => useRelationshipWorkspace('novel'));
  await waitFor(() => assert.equal(result.current.loading, false));
  act(() => result.current.openEditor(relation));
  let values = { ...relation, label: '提交标签', direction: 'bidirectional' };
  act(() => result.current.setFormApi({ getValues: () => values, validate: async () => values } as never));
  act(() => { void result.current.save(); });
  await waitFor(() => assert.equal(writes.length, 1));
  values = { ...values, label: '保存中的新标签' };
  act(() => result.current.markDirty());
  await act(async () => { pending.resolve({ ...relation, label: '提交标签' }); });
  assert.ok(result.current.editor);
  assert.equal(result.current.guard.isDirty('relationship'), true);
  assert.equal(result.current.data.relationships[0].label, '提交标签');
  assert.equal(writes[0].label, '提交标签');
  assert.equal('sourceId' in writes[0], false);
});

test('relationship ledger exposes full descriptions and opens the selected relation', () => {
  const selected = mock.fn();
  render(<RelationshipLedger relationships={[relation]} characterById={new Map([
    ['a', { id: 'a', name: '甲' } as any], ['b', { id: 'b', name: '乙' } as any],
  ])} onSelect={selected} />);
  assert.ok(screen.getByText('一起追查'));
  fireEvent.click(screen.getByRole('button', { name: '查看并编辑' }));
  assert.equal(selected.mock.calls[0].arguments[0], 'relation-one');
});

test('relationship workspace ledger opens an inline editor and cancel preserves the same input', async () => {
  mock.method(globalThis, 'fetch', async (input: string) => input.endsWith('/characters')
    ? reply(['a', 'b'].map(id => ({ id, projectId: 'novel', name: id, importance: 5 })))
    : reply({ items: [relation], page: 1, pageSize: 100, total: 1 }));
  render(<RelationshipWorkspace projectId="novel" onOpenCharacter={() => undefined} />);
  fireEvent.click(screen.getByRole('radio', { name: '关系台账' }));
  fireEvent.click(await screen.findByRole('button', { name: '查看并编辑' }));
  fireEvent.click(screen.getByRole('button', { name: '原地编辑' }));
  const editor = screen.getByRole('region', { name: '原地编辑关系' });
  assert.equal(screen.queryByRole('dialog'), null);
  const label = within(editor).getByRole('textbox', { name: '具体称谓 / 标签' });
  fireEvent.change(label, { target: { value: '未保存的牵连' } });
  fireEvent.click(within(editor).getByRole('button', { name: '取消' }));
  fireEvent.click(within(editor).getByRole('button', { name: '继续编辑' }));
  assert.equal(within(editor).getByRole('textbox', { name: '具体称谓 / 标签' }), label);
  fireEvent.change(screen.getByRole('textbox', { name: '检索关系' }), { target: { value: '没有结果' } });
  assert.equal(within(editor).getByRole('textbox', { name: '具体称谓 / 标签' }), label);
});

test('relationship late validation cannot write after a different editor opens', async () => {
  const validation = deferred<Record<string, unknown>>();
  let writes = 0;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') writes++;
    return input.endsWith('/characters') ? reply([])
      : reply({ items: [], page: 1, pageSize: 100, total: 0 });
  });
  const { result } = renderHook(() => useRelationshipWorkspace('novel'));
  await waitFor(() => assert.equal(result.current.loading, false));
  act(() => {
    result.current.openEditor(relation);
    result.current.setFormApi({ getValues: () => ({ ...relation, direction: 'bidirectional' }), validate: () => validation.promise } as never);
  });
  act(() => { void result.current.save(); });
  act(() => result.current.openEditor({ ...relation, id: 'second' }));
  await act(async () => { validation.resolve({ ...relation, direction: 'bidirectional' }); });
  assert.equal(writes, 0);
  assert.equal(result.current.editor?.item?.id, 'second');
});

test('relationship lifecycle blocks overlapping saves and leaves a newer editor open', async () => {
  const pending = deferred<unknown>();
  const writes: string[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'POST') { writes.push('POST'); return reply(await pending.promise); }
    if (init?.method === 'PATCH') { writes.push('PATCH'); return reply(relation); }
    return input.endsWith('/characters') ? reply([])
      : reply({ items: [relation], page: 1, pageSize: 100, total: 1 });
  });
  const { result } = renderHook(() => useRelationshipWorkspace('novel'));
  await waitFor(() => assert.equal(result.current.loading, false));
  act(() => {
    result.current.openEditor(relation);
    result.current.setFormApi({ getValues: () => ({ ...relation, direction: 'bidirectional' }), validate: async () => relation } as never);
    void result.current.lifecycle(relation, 'confirm');
  });
  act(() => { void result.current.save(); });
  assert.deepEqual(writes, ['POST']);
  act(() => result.current.openEditor({ ...relation, id: 'newer-editor' }));
  await act(async () => { pending.resolve({ ...relation, canonStatus: 'confirmed' }); });
  assert.equal(result.current.editor?.item?.id, 'newer-editor');
});

test('relationship chapter evidence rejects an unavailable source and late scene evidence does not navigate', async () => {
  const pending = deferred<unknown>();
  const onOpen = mock.fn();
  mock.method(globalThis, 'fetch', async (input: string) => input.includes('/chapters/')
    ? reply({ id: 'chapter', projectId: 'other' }) : reply(await pending.promise));
  const chapter = render(<RelationshipEvidenceButton projectId="novel" type="chapter" id="chapter" onOpen={onOpen} />);
  fireEvent.click(screen.getByRole('button', { name: '回到来源章节 / 场景' }));
  await screen.findByText('来源章节已不可用');
  assert.equal(onOpen.mock.callCount(), 0);
  chapter.unmount();
  const scene = render(<RelationshipEvidenceButton projectId="novel" type="scene" id="scene" onOpen={onOpen} />);
  fireEvent.click(screen.getByRole('button', { name: '回到来源章节 / 场景' }));
  scene.unmount();
  await act(async () => { pending.resolve({ id: 'scene', projectId: 'novel', chapterId: 'chapter' }); });
  assert.equal(onOpen.mock.callCount(), 0);
});

test('preparation ruler keeps the same instruction through source disclosure and routes planning', async () => {
  const onOpenStage = mock.fn();
  render(<StoryPreparationWorkspace project={{ id: 'p1', title: '雾港', status: 'planning', createdAt: '', updatedAt: '' }}
    onOpenDossier={() => undefined} onOpenStage={onOpenStage}
    api={{ ...preparationApi, listCharacters: async () => [], listLocations: async () => [], listAiDrafts: async () => [] }} />);
  await screen.findByRole('navigation', { name: '推演墨尺' });
  const input = screen.getByRole('textbox', { name: '构思要求' });
  fireEvent.change(input, { target: { value: '保留港口冲突' } });
  fireEvent.click(screen.getByRole('button', { name: /金线参考/ }));
  assert.equal(screen.getByRole('textbox', { name: '构思要求' }), input);
  assert.equal((input as HTMLTextAreaElement).value, '保留港口冲突');
  fireEvent.click(screen.getByText('全书脉络 ▾'));
  fireEvent.click(screen.getByRole('button', { name: '卷章规划 →' }));
  assert.deepEqual(onOpenStage.mock.calls[0].arguments, ['planning']);
});

test('preparation inline card exit retains its input and save only updates that card', async () => {
  let drafts = ['one', 'two'].map((id, index) => ({
    id, projectId: 'p1', targetType: 'story_character', draftType: 'story_entities', sourceTaskId: 'round',
    status: 'pending', payload: { key: id, name: `人物${index + 1}`, motivation: '寻找线索' }, createdAt: '', updatedAt: '',
  }));
  const writes: string[] = [];
  render(<StoryPreparationWorkspace project={{ id: 'p1', title: '雾港', status: 'planning', createdAt: '', updatedAt: '' }}
    onOpenDossier={() => undefined} api={{ ...preparationApi, listCharacters: async () => [], listLocations: async () => [],
      listAiDrafts: async () => drafts,
      updateAiDraft: async (_project, id, input) => {
        writes.push(id);
        const saved = { ...drafts.find(draft => draft.id === id)!, payload: input.payload, generationMetadata: { review: input.review } };
        drafts = drafts.map(draft => draft.id === id ? saved : draft);
        return saved;
      },
    }} />);
  fireEvent.click(await screen.findByRole('button', { name: '展卷细审 人物1' }));
  const card = screen.getByRole('article', { name: '人物1建议卡' });
  fireEvent.click(within(card).getByRole('button', { name: '原地微调' }));
  const input = within(card).getByRole('textbox', { name: '动机' });
  fireEvent.change(input, { target: { value: '新的追查动机' } });
  fireEvent.click(within(card).getByRole('button', { name: '退出编辑' }));
  fireEvent.click(within(card).getByRole('button', { name: '继续编辑' }));
  assert.equal(within(card).getByRole('textbox', { name: '动机' }), input);
  fireEvent.click(within(card).getByRole('button', { name: '保存这张修改' }));
  await waitFor(() => assert.deepEqual(writes, ['one']));
  assert.ok(screen.getByRole('button', { name: '展卷细审 人物2' }));
});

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
  assert.match(within(screen.getByRole('region', { name: '地点建议生成预览' })).getByRole('alert').textContent ?? '', /模型连接断开/);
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

test('source board supports category stamp filtering, relationship link slips, and bookmark wall spotlight', () => {
  const longBio = '主角 · 嘴贫、算得精、认死理；对每一平米的用途有近乎偏执的专业直觉，穷怕了所以习惯性先压缩自己，心里把账算得极清。';
  const sources = [
    { id: 'project:p1', kind: '小说卷宗', name: '方寸返现', note: '八平米隔断房里的空间返现故事。' },
    { id: 'character:c1', kind: '人物', name: '陈默', note: longBio },
    { id: 'character:c2', kind: '人物', name: '陆维亭', note: '对手 · 表面温文克制，实则精于算计。' },
    { id: 'relationship:r1', kind: '人物关系', name: '陈默 ↔ 陆维亭 · 商业死敌（敌对）', note: '两人在拆迁补偿方案上针锋相对。' },
  ];
  const view = render(<GenerationSources sources={sources} />);
  fireEvent.click(view.container.querySelector('summary')!);

  assert.equal(view.container.querySelectorAll('li').length, 4);
  assert.ok(view.container.querySelector('[data-archetype="anchor"]'));
  assert.ok(view.container.querySelector('.generation-source-thread__tag'));
  assert.ok(screen.getByText('商业死敌（敌对）'));

  // Filter to relationships only
  fireEvent.click(screen.getByRole('button', { name: /人物关系/ }));
  assert.equal(view.container.querySelectorAll('li').length, 1);

  // Switch back to all and unfold long slip
  fireEvent.click(screen.getByRole('button', { name: /全部/ }));
  assert.equal(view.container.querySelectorAll('li').length, 4);
  const expandBtn = screen.getByRole('button', { name: '展读' });
  fireEvent.click(expandBtn);
  assert.equal(screen.getByRole('button', { name: '收起' }).getAttribute('aria-expanded'), 'true');

  // Switch to bookmark wall + spotlight stepper
  fireEvent.click(screen.getByRole('button', { name: '书签墙' }));
  const spotlight = screen.getByRole('region', { name: '当前选中资料详情' });
  assert.match(spotlight.textContent ?? '', /方寸返现/);
  fireEvent.click(screen.getByRole('button', { name: '下一项参考资料' }));
  assert.match(spotlight.textContent ?? '', /陈默/);
});

test('source board folds large sets progressively instead of nesting scrollboxes, and page scrollMode avoids inner scroll controls', () => {
  const manySources = [
    { id: 'project:p1', kind: '小说卷宗', name: '方寸返现', note: '主线设定。' },
    ...Array.from({ length: 11 }, (_, idx) => ({
      id: `relationship:r${idx + 1}`, kind: '人物关系',
      name: `角色${idx + 1} ↔ 陈默 · 同盟`, note: `第 ${idx + 1} 条已确认关系说明。`,
    })),
  ];
  const view = render(<GenerationSources sources={manySources} />);
  fireEvent.click(view.container.querySelector('summary')!);
  assert.equal(view.container.querySelectorAll('li').length, 9);
  fireEvent.click(screen.getByRole('button', { name: /展开其余 3 项参考资料/ }));
  assert.equal(view.container.querySelectorAll('li').length, 12);
  fireEvent.click(screen.getByRole('button', { name: /收起部分纸笺/ }));
  assert.equal(view.container.querySelectorAll('li').length, 9);

  const pagePreview = render(<StreamingPreview title="地点建议" taskId="p1" status="failed" hasText scrollMode="page"
    groups={[{ fields: [{ label: '环境', value: '城中村临街第一排。' }] }]} />);
  assert.equal(pagePreview.container.querySelector('.streaming-preview')?.getAttribute('data-scroll-mode'), 'page');
  assert.ok(screen.getByText('内容已保留，随页面继续浏览'));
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
  const onSave = mock.fn(() => pending.promise);
  render(<ProjectDossier project={{ id: 'audit', title: '卷宗', status: 'planning', genres: [], tags: [], createdAt: '', updatedAt: '' }}
    onSave={onSave} onProjectApplied={async () => {}} onDelete={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: /整页执笔态/ }));
  const title = screen.getByRole('textbox', { name: /小说名/ });
  fireEvent.change(title, { target: { value: '提交时标题' } });
  fireEvent.click(screen.getByRole('button', { name: '保存全部改动' }));
  await waitFor(() => assert.equal(onSave.mock.callCount(), 1));
  fireEvent.change(title, { target: { value: '保存中继续修改' } });
  await act(async () => pending.resolve());
  assert.equal((screen.getByRole('textbox', { name: /小说名/ }) as HTMLInputElement).value, '保存中继续修改');
  assert.equal(hasUnsavedChanges(), true);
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
    await waitFor(() => assert.equal(patches.filter((patch) => patch.planId === 'b').length, 1, 'no effect repeats rejected navigation'));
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
  fireEvent.click(screen.getByRole('button', { name: /整页执笔态/ }));
  const select = document.querySelector('#volumeId')?.closest('.semi-select');
  assert.ok(select);
  fireEvent.mouseEnter(select);
  const clear = select.querySelector('.semi-select-clear');
  assert.ok(clear);
  fireEvent.click(clear);
  fireEvent.click(screen.getByRole('button', { name: '保存全部改动' }));
  await waitFor(() => assert.equal(writes.length, 1));
  assert.equal(writes[0].volumeId, null);
});

test('planning edits a single field inline without submitting unrelated constraints or volume', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a');
  const original = { ...plan('a'), volumeId: 'a', goal: '原目标', constraints: [{ avoid: '不要改写人物身份' }] };
  const patches: unknown[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const patch = JSON.parse(String(init.body)); patches.push(patch);
      return reply({ ...original, ...patch });
    }
    return reply(input.endsWith('/volumes') ? [volume('a')] : [original]);
  });
  render(<PlanningWorkspace projectId="novel" />);
  await screen.findByRole('heading', { name: 'Plan a' });
  fireEvent.click(screen.getByRole('button', { name: '修改章节目标' }));
  const input = screen.getByRole('textbox', { name: '章节目标' });
  fireEvent.change(input, { target: { value: '单项新目标' } });
  assert.equal(screen.queryByRole('dialog'), null);
  fireEvent.click(screen.getByRole('button', { name: '保存此项' }));
  await waitFor(() => assert.deepEqual(patches, [{ goal: '单项新目标' }]));
});

test('planning inline guard keeps input mounted and save retains later edits', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a');
  const pending = deferred<unknown>();
  const patches: unknown[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { patches.push(JSON.parse(String(init.body))); return reply(await pending.promise); }
    return reply(input.endsWith('/volumes') ? [volume('a')] : [{ ...plan('a'), volumeId: 'a', outline: '原大纲' }]);
  });
  render(<PlanningWorkspace projectId="novel" />);
  await screen.findByRole('heading', { name: 'Plan a' });
  fireEvent.click(screen.getByRole('button', { name: '修改章节大纲' }));
  const input = screen.getByRole('textbox', { name: '章节大纲' });
  fireEvent.change(input, { target: { value: '提交大纲' } });
  fireEvent.click(screen.getByRole('button', { name: '退出执笔' }));
  fireEvent.click(screen.getByRole('button', { name: '继续执笔' }));
  assert.equal(screen.getByRole('textbox', { name: '章节大纲' }), input);
  fireEvent.click(screen.getByRole('button', { name: '保存此项' }));
  await waitFor(() => assert.equal(patches.length, 1));
  fireEvent.change(input, { target: { value: '保存中继续输入' } });
  await act(async () => pending.resolve({ ...plan('a'), volumeId: 'a', outline: '提交大纲' }));
  assert.equal(screen.getByRole('textbox', { name: '章节大纲' }), input);
  assert.equal((input as HTMLTextAreaElement).value, '保存中继续输入');
});

test('planning full edit retains structured constraint arrays on save', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a');
  const constraints = [{ rule: '港口禁止点灯' }, { role: '保持主角身份' }];
  const patches: Record<string, unknown>[] = [];
  const original = { ...plan('a'), volumeId: 'a', constraints };
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { const patch = JSON.parse(String(init.body)); patches.push(patch); return reply({ ...original, ...patch }); }
    return reply(input.endsWith('/volumes') ? [volume('a')] : [original]);
  });
  render(<PlanningWorkspace projectId="novel" />);
  await screen.findByRole('heading', { name: 'Plan a' });
  fireEvent.click(screen.getByRole('button', { name: /整页执笔态/ }));
  fireEvent.change(screen.getByRole('textbox', { name: '计划标题' }), { target: { value: '新标题' } });
  fireEvent.click(screen.getByRole('button', { name: '保存全部改动' }));
  await waitFor(() => assert.equal(patches.length, 1));
  assert.deepEqual(patches[0].constraints, constraints);
});

test('planning rejects a dirty volume switch without unmounting the plan input', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a');
  mock.method(window, 'confirm', () => false);
  mock.method(globalThis, 'fetch', async (input: string) => reply(input.endsWith('/volumes')
    ? [volume('a'), volume('b')] : [{ ...plan('a'), volumeId: 'a', goal: '原目标' }]));
  render(<PlanningWorkspace projectId="novel" />);
  await screen.findByRole('heading', { name: 'Plan a' });
  fireEvent.click(screen.getByRole('button', { name: '修改章节目标' }));
  const input = screen.getByRole('textbox', { name: '章节目标' });
  fireEvent.change(input, { target: { value: '未保存目标' } });
  fireEvent.click(screen.getByRole('button', { name: /^Volume b/ }));
  assert.equal(screen.getByRole('textbox', { name: '章节目标' }), input);
  assert.equal((input as HTMLTextAreaElement).value, '未保存目标');
  assert.equal(screen.getByRole('button', { name: /^Volume a/ }).getAttribute('aria-pressed'), 'true');
});

test('a failed inline plan save shows the reason and retains input for retry', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a');
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') return reply({ message: '计划保存断线' }, 500);
    return reply(input.endsWith('/volumes') ? [volume('a')] : [{ ...plan('a'), goal: '原目标' }]);
  });
  render(<PlanningWorkspace projectId="novel" />);
  await screen.findByRole('heading', { name: 'Plan a' });
  fireEvent.click(screen.getByRole('button', { name: '修改章节目标' }));
  fireEvent.change(screen.getByRole('textbox', { name: '章节目标' }), { target: { value: '失败后保留' } });
  fireEvent.click(screen.getByRole('button', { name: '保存此项' }));
  await waitFor(() => assert.match(document.querySelector('.spirit-planning-detail-paper [role="alert"]')?.textContent ?? '', /计划保存断线/));
  assert.equal((screen.getByRole('textbox', { name: '章节目标' }) as HTMLTextAreaElement).value, '失败后保留');
});

test('planning full save preserves a JSON-looking string constraint as a string', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a');
  const original = { ...plan('a'), constraints: '["keep it as text"]' };
  const writes: Record<string, unknown>[] = [];
  mock.method(globalThis, 'fetch', async (path: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { const patch = JSON.parse(String(init.body)); writes.push(patch); return reply({ ...original, ...patch }); }
    return reply(path.endsWith('/volumes') ? [volume('a')] : [original]);
  });
  render(<PlanningWorkspace projectId="novel" />);
  await screen.findByRole('heading', { name: 'Plan a' });
  fireEvent.click(screen.getByRole('button', { name: /整页执笔态/ }));
  fireEvent.change(screen.getByRole('textbox', { name: '计划标题' }), { target: { value: '改标题' } });
  fireEvent.click(screen.getByRole('button', { name: '保存全部改动' }));
  await waitFor(() => assert.equal(writes.length, 1));
  assert.equal(writes[0].constraints, original.constraints);
});

test('planning ignores validation that completes after its editor was replaced', async () => {
  const validation = deferred<unknown>();
  const writes: string[] = [];
  mock.method(globalThis, 'fetch', async (path: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') writes.push(path);
    return reply(path.endsWith('/volumes') ? [volume('a')] : [plan('a')]);
  });
  const { result } = renderHook(() => usePlanningWorkspace({
    projectId: 'novel', planFormApi: { validate: () => validation.promise },
    normalizeVolumeInput: (values) => values, normalizePlanInput: (values) => values,
  }));
  await waitFor(() => assert.equal(result.current.loading, false));
  act(() => result.current.setEditingPlan({ mode: 'edit', plan: plan('a') }));
  let saving!: Promise<void>;
  act(() => { saving = result.current.savePlan(); });
  act(() => result.current.setEditingPlan({ mode: 'edit', plan: plan('b') }));
  await act(async () => { validation.resolve({ title: '旧编辑' }); await saving; });
  assert.deepEqual(writes, []);
  assert.equal(result.current.editingPlan?.mode === 'edit' && result.current.editingPlan.plan.id, 'b');
});

test('planning single-field clear submits null instead of an empty request', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a');
  const writes: unknown[] = [];
  mock.method(globalThis, 'fetch', async (path: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { const patch = JSON.parse(String(init.body)); writes.push(patch); return reply({ ...plan('a'), ...patch }); }
    return reply(path.endsWith('/volumes') ? [volume('a')] : [{ ...plan('a'), goal: '原目标' }]);
  });
  render(<PlanningWorkspace projectId="novel" />);
  await screen.findByRole('heading', { name: 'Plan a' });
  fireEvent.click(screen.getByRole('button', { name: '修改章节目标' }));
  fireEvent.change(screen.getByRole('textbox', { name: '章节目标' }), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: '保存此项' }));
  await waitFor(() => assert.equal(writes.length, 1));
  assert.deepEqual(writes, [{ goal: null }]);
});

test('planning retains dirty protection when navigation rejects an approved discard', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a');
  mock.method(window, 'confirm', () => true);
  mock.method(globalThis, 'fetch', async (path: string) => reply(path.endsWith('/volumes')
    ? [volume('a'), volume('b')] : [{ ...plan('a'), goal: '原目标' }]));
  const cancel = (event: Event) => { (event as CustomEvent).detail.accepted = false; };
  render(<PlanningWorkspace projectId="novel" />);
  await screen.findByRole('heading', { name: 'Plan a' });
  fireEvent.click(screen.getByRole('button', { name: '修改章节目标' }));
  fireEvent.change(screen.getByRole('textbox', { name: '章节目标' }), { target: { value: '仍需保护' } });
  window.addEventListener('ai-novel:workspace-detail-change', cancel);
  try {
    fireEvent.click(screen.getByRole('button', { name: /^Volume b/ }));
    assert.equal(hasUnsavedChanges(), true);
    assert.equal((screen.getByRole('textbox', { name: '章节目标' }) as HTMLTextAreaElement).value, '仍需保护');
  } finally { window.removeEventListener('ai-novel:workspace-detail-change', cancel); }
});

test('saving plan membership follows the destination volume and keeps the saved plan selected', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a');
  const original = { ...plan('a'), volumeId: 'a' };
  let saved = original;
  const requests: string[] = [];
  mock.method(globalThis, 'fetch', async (path: string, init?: RequestInit) => {
    requests.push(path);
    if (init?.method === 'PATCH') {
      saved = { ...original, ...JSON.parse(String(init.body)) };
      return reply(saved);
    }
    if (path.endsWith('/volumes')) return reply([volume('a'), volume('b')]);
    return reply(path.includes('volumeId=b') ? [saved] : [original]);
  });
  render(<PlanningWorkspace projectId="novel" />);
  await screen.findByRole('heading', { name: 'Plan a' });
  fireEvent.click(screen.getByRole('button', { name: /整页执笔态/ }));
  fireEvent.click(screen.getByRole('combobox', { name: '所属分卷' }));
  fireEvent.click(await screen.findByText('Volume b', { selector: '.semi-select-option-text' }));
  fireEvent.click(screen.getByRole('button', { name: '保存全部改动' }));
  await waitFor(() => assert.equal(screen.getByRole('button', { name: /^Volume b/ }).getAttribute('aria-pressed'), 'true'));
  assert.ok(requests.some((path) => path.includes('volumeId=b')));
  assert.ok(screen.getByRole('heading', { name: 'Plan a' }));
});

test('planning volume validation cannot write after a new volume editor is opened', async () => {
  const validation = deferred<unknown>();
  const writes: string[] = [];
  mock.method(globalThis, 'fetch', async (path: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') writes.push(path);
    return reply(path.endsWith('/volumes') ? [volume('a')] : []);
  });
  const { result } = renderHook(() => usePlanningWorkspace({
    projectId: 'novel', volumeFormApi: { validate: () => validation.promise },
    normalizeVolumeInput: (values) => values, normalizePlanInput: (values) => values,
  }));
  await waitFor(() => assert.equal(result.current.loading, false));
  act(() => result.current.setEditingVolume({ mode: 'edit', volume: volume('a') }));
  let saving!: Promise<void>;
  act(() => { saving = result.current.saveVolume(); });
  act(() => result.current.setEditingVolume({ mode: 'create' }));
  await act(async () => { validation.resolve({ title: '旧分卷' }); await saving; });
  assert.deepEqual(writes, []);
  assert.equal(result.current.editingVolume?.mode, 'create');
});

test('planning exposes AI entry buttons, resumes pending drafts, and applies selected volume draft items', async () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=novel&section=planning&volumeId=a');
  let volumesData = [volume('a')];
  let pendingDrafts: Record<string, unknown>[] = [
    {
      id: 'draft-vol-1',
      projectId: 'novel',
      targetType: 'volumes',
      targetId: 'novel',
      status: 'pending',
      payload: {
        volumes: [
          { title: '第二卷：暗潮渐起', goal: '追查沉船幕后', summary: '线索指向海事会。' },
          { title: '第三卷：雾海决战', goal: '揭晓真相并决战', summary: '各方齐聚雾港。' },
        ],
      },
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    },
    {
      id: 'draft-plan-1',
      projectId: 'novel',
      targetType: 'chapter_plan',
      targetId: 'a',
      status: 'pending',
      payload: { title: '第一章补写', goal: '补写目标', outline: '补写大纲', pov: '林砚', constraints: ['保留线索'] },
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    },
  ];
  const appliedBodies: Array<{ path: string; body: unknown }> = [];
  mock.method(globalThis, 'fetch', async (path: string, init?: RequestInit) => {
    if (path.includes('/ai-drafts/generation/volumes/context')) return reply({ payload: { project: { title: '雾港潮声' } } });
    if (path.includes('/ai-drafts/draft-vol-1/apply') && init?.method === 'POST') {
      appliedBodies.push({ path, body: JSON.parse(String(init.body)) });
      volumesData = [...volumesData, { ...volume('b'), title: '第二卷：暗潮渐起', orderIndex: 2 }];
      pendingDrafts = pendingDrafts.filter((draft) => draft.id !== 'draft-vol-1');
      return reply({
        id: 'draft-vol-1',
        projectId: 'novel',
        targetType: 'volumes',
        targetId: 'novel',
        status: 'applied',
        appliedTargetId: 'b',
        payload: {},
        createdAt: '2026-12-06T00:00:00.000Z',
        updatedAt: '2026-12-06T00:00:01.000Z',
      });
    }
    if (path.includes('/ai-drafts')) return reply(pendingDrafts);
    if (path.endsWith('/volumes')) return reply(volumesData);
    return reply([plan('a')]);
  });

  render(<PlanningWorkspace projectId="novel" onOpenPreparation={() => undefined} />);
  await screen.findByRole('heading', { name: 'Plan a' });
  assert.equal(screen.queryByRole('button', { name: '去书灵推演台' }), null);
  assert.ok(screen.getByRole('button', { name: '请书灵补写章纲' }));
  const bus = await import('../src/shared/book-spirit/bookSpiritBus');
  act(() => { bus.dispatchBookSpiritCommand('novel', { section: 'planning', action: 'planning-ai', mode: 'volumes' }); });

  const dialog = await screen.findByRole('dialog');
  assert.ok(within(dialog).getByText('书灵排卷 · 规划分卷结构'));
  const secondCheckbox = within(dialog).getByRole('checkbox', { name: /第 2 卷/ });
  fireEvent.click(secondCheckbox);
  fireEvent.click(within(dialog).getByRole('button', { name: '追加写入选中分卷（1）' }));

  await waitFor(() => assert.equal(appliedBodies.length, 1));
  assert.deepEqual(appliedBodies[0]?.body, { selectedIndexes: [0] });
  await waitFor(() => assert.ok(screen.getByRole('button', { name: /请书灵/ })));
  assert.ok(await screen.findByText('第二卷：暗潮渐起'));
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
  fireEvent.click(screen.getByRole('button', { name: '整页执笔态', exact: true }));
  fireEvent.click(screen.getByRole('combobox'));
  fireEvent.click(await screen.findByText('顶层地点'));
  fireEvent.click(screen.getByRole('button', { name: '保存全部改动' }));
  await waitFor(() => assert.equal(screen.getByRole('navigation', { name: '层级路径' }).textContent, '望潮塔'));
  assert.ok(screen.getByText(/又名 北钟楼/));
});

test('character inline edit keeps roster and saves only the selected field', async () => {
  Object.assign(window.HTMLElement.prototype, { scrollIntoView() {} });
  const character = { id: 'character-inline', name: '沈砚', personality: '谨慎', motivation: '找回名字', importance: 9, lifeStatus: 'alive', canonStatus: 'confirmed', updatedAt: 'baseline' };
  const patches: Record<string, unknown>[] = [];
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const patch = JSON.parse(String(init.body));
      patches.push(patch); Object.assign(character, patch);
      return reply(character);
    }
    return reply(input.endsWith('/characters') ? [character] : []);
  });
  render(<EntityModule projectId="inline-novel" config={moduleConfigs.characters} />);
  await screen.findByRole('heading', { name: '沈砚' });
  fireEvent.click(screen.getByRole('button', { name: '修改动机' }));
  const input = screen.getByRole('textbox', { name: '动机' });
  fireEvent.change(input, { target: { value: '新的动机' } });
  fireEvent.click(screen.getByRole('button', { name: '退出执笔' }));
  fireEvent.click(screen.getByRole('button', { name: '继续执笔' }));
  assert.equal(screen.getByRole('textbox', { name: '动机' }), input);
  assert.equal((input as HTMLTextAreaElement).value, '新的动机');
  fireEvent.click(screen.getByRole('button', { name: '保存此项' }));
  await waitFor(() => assert.deepEqual(patches, [{ motivation: '新的动机' }]));
  assert.equal(character.personality, '谨慎');
});

test('new character opens a blank centered form and abandoning it returns to existing roster', async () => {
  Object.assign(window.HTMLElement.prototype, { scrollIntoView() {} });
  mock.method(globalThis, 'fetch', async (input: string) => reply(input.endsWith('/characters') ? [{ id: 'existing', name: '旧人物', importance: 5, canonStatus: 'draft' }] : []));
  render(<EntityModule projectId="create-novel" config={moduleConfigs.characters} />);
  await screen.findByRole('heading', { name: '旧人物' });
  fireEvent.click(screen.getByRole('button', { name: /新增人物/ }));
  const dialog = await screen.findByRole('dialog');
  assert.ok(dialog.closest('.semi-modal-wrap-center'));
  const input = within(dialog).getByRole('textbox', { name: '人物名' });
  assert.equal((input as HTMLInputElement).value, '');
  fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); });
  assert.equal(document.querySelector('[role="dialog"]'), null);
  assert.ok(screen.getByRole('heading', { name: '旧人物' }));
});

test('character field remains mounted when a delayed save changes empty state', async () => {
  Object.assign(window.HTMLElement.prototype, { scrollIntoView() {} });
  const character = { id: 'crossing', name: '沈砚', motivation: null as string | null, importance: 9, canonStatus: 'confirmed', updatedAt: 'baseline' };
  const saving = deferred<unknown>();
  const patches: Record<string, unknown>[] = [];
  mock.method(globalThis, 'fetch', async (path: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      patches.push(JSON.parse(String(init.body)));
      return reply(await saving.promise);
    }
    return reply(path.endsWith('/characters') ? [character] : []);
  });
  render(<EntityModule projectId="crossing-novel" config={moduleConfigs.characters} />);
  await screen.findByRole('heading', { name: '沈砚' });
  const missing = document.querySelector('.spirit-empty-fold')!;
  fireEvent.click(missing.querySelector('summary')!);
  fireEvent.click(screen.getByRole('button', { name: '补写动机' }));
  const input = screen.getByRole('textbox', { name: '动机' });
  fireEvent.change(input, { target: { value: '提交动机' } });
  fireEvent.click(screen.getByRole('button', { name: '保存此项' }));
  await waitFor(() => assert.equal(patches.length, 1));
  fireEvent.change(input, { target: { value: '保存中继续输入' } });
  await act(async () => saving.resolve({ ...character, motivation: '提交动机' }));
  assert.equal(screen.getByRole('textbox', { name: '动机' }), input);
  assert.equal((input as HTMLTextAreaElement).value, '保存中继续输入');
});

test('location inline editing preserves tree selection and sends only the selected patch', async () => {
  const location = { id: 'inline-location', name: '望潮塔', environment: '潮湿', climate: '寒冷',
    parentId: 'region', canonStatus: 'confirmed', importance: 8, updatedAt: 'baseline' };
  const records = [{ id: 'region', name: '北境', canonStatus: 'confirmed' }, location];
  const patches: Record<string, unknown>[] = [];
  mock.method(globalThis, 'fetch', async (path: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const patch = JSON.parse(String(init.body));
      patches.push(patch); Object.assign(location, patch); return reply(location);
    }
    return reply(path.endsWith('/locations') ? records : []);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><EntityModule projectId="location-inline" config={moduleConfigs.locations} /></QueryClientProvider>);
  await screen.findByRole('heading', { name: '北境' });
  fireEvent.click(screen.getByRole('button', { name: /望潮塔/ }));
  fireEvent.click(screen.getByRole('button', { name: '修改环境' }));
  const input = screen.getByRole('textbox', { name: '环境' });
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: '退出执笔' }));
  fireEvent.click(screen.getByRole('button', { name: '继续执笔' }));
  assert.equal(screen.getByRole('textbox', { name: '环境' }), input);
  fireEvent.click(screen.getByRole('button', { name: '保存此项' }));
  await waitFor(() => assert.deepEqual(patches, [{ environment: null }]));
  assert.equal(location.climate, '寒冷');
  assert.equal(location.parentId, 'region');
});

test('new location uses a blank centered editor and excludes itself from parent choices', async () => {
  mock.method(globalThis, 'fetch', async (path: string) => reply(path.endsWith('/locations')
    ? [{ id: 'root', name: '雾港', locationType: 'region', canonStatus: 'confirmed' }] : []));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><EntityModule projectId="new-location" config={moduleConfigs.locations} /></QueryClientProvider>);
  await screen.findByRole('heading', { name: '雾港' });
  fireEvent.click(screen.getByRole('button', { name: '新增地点' }));
  const dialog = await screen.findByRole('dialog');
  assert.ok(dialog.closest('.semi-modal-wrap-center'));
  const name = within(dialog).getByRole('textbox', { name: '地点名' });
  assert.equal((name as HTMLInputElement).value, '');
  fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); });
  assert.equal(document.querySelector('[role="dialog"]'), null);
  assert.ok(screen.getByRole('heading', { name: '雾港' }));
});

test('location saving across empty state keeps later input and rejecting a tree switch keeps its editor', async () => {
  const location = { id: 'location-crossing', name: '望潮塔', environment: null as string | null,
    canonStatus: 'confirmed', importance: 8, updatedAt: 'baseline' };
  const records = [location, { id: 'other-location', name: '旧码头', canonStatus: 'confirmed' }];
  const saving = deferred<unknown>();
  let submitted = false;
  mock.method(globalThis, 'fetch', async (path: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { submitted = true; return reply(await saving.promise); }
    return reply(path.endsWith('/locations') ? records : []);
  });
  mock.method(window, 'confirm', () => false);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><EntityModule projectId="location-crossing" config={moduleConfigs.locations} /></QueryClientProvider>);
  await screen.findByRole('heading', { name: '望潮塔' });
  fireEvent.click(document.querySelector('.spirit-empty-fold summary')!);
  fireEvent.click(screen.getByRole('button', { name: '补写环境' }));
  const input = screen.getByRole('textbox', { name: '环境' });
  fireEvent.change(input, { target: { value: '提交环境' } });
  fireEvent.click(screen.getByRole('button', { name: /旧码头/ }));
  assert.equal(screen.getByRole('textbox', { name: '环境' }), input);
  fireEvent.click(screen.getByRole('button', { name: '保存此项' }));
  await waitFor(() => assert.equal(submitted, true));
  fireEvent.change(input, { target: { value: '保存中继续输入的环境' } });
  await act(async () => saving.resolve({ ...location, environment: '提交环境' }));
  assert.equal(screen.getByRole('textbox', { name: '环境' }), input);
  assert.equal((input as HTMLTextAreaElement).value, '保存中继续输入的环境');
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
