import './setupDom.ts';
import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from './queryTestUtils';
import React from 'react';
import { onlineManager } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { storyEntityRegistry } from '@ai-novel/shared-types';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';
import { useEntityModule, type EntityModuleDependencies } from '../src/features/entities/useEntityModule';
import { submitGenericRelationship } from '../src/features/entities/submitGenericRelationship';
import type { EntityRecord, ModuleKind } from '../src/features/entities/model';
import { readEntityModuleState, writeEntityModuleState } from '../src/shared/navigation/workspaceLocation';

// Apply the same stylesheet/CJS interop handling as the existing real-component tests.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@douyinfe/semi-illustrations') return {
      url: 'data:text/javascript,export const IllustrationNoContent=()=>null,IllustrationNoContentDark=()=>null;', shortCircuit: true,
    };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    if (/\.(png|jpg|webp)$/.test(url)) return { format: 'module', source: 'export default "test-image"', shortCircuit: true };
    if (url.startsWith('file:') && /\.(js|cjs)$/.test(url)) {
      const source = readFileSync(new URL(url), 'utf8')
        .replace(/import \{.*?\} from 'date-fns-tz';/, "import tz from 'date-fns-tz'; const { toDate, format: dateFnsFormat, utcToZonedTime: dateFnsUtcToZonedTime, zonedTimeToUtc: dateFnsZonedTimeToUtc } = tz;")
        .replace("import AsyncValidator from 'async-validator';", "import AsyncValidatorModule from 'async-validator'; const AsyncValidator = AsyncValidatorModule.default ?? AsyncValidatorModule;");
      return { format: /(^|\n)\s*(?:import\s|export\s)/.test(source) ? 'module' : 'commonjs', source, shortCircuit: true };
    }
    return next(url, context);
  },
});
Object.assign(globalThis, { React, getComputedStyle: window.getComputedStyle.bind(window),
  requestAnimationFrame: (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0), cancelAnimationFrame: clearTimeout,
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } });
window.requestAnimationFrame = globalThis.requestAnimationFrame;
window.cancelAnimationFrame = globalThis.cancelAnimationFrame;
window.HTMLElement.prototype.scrollIntoView ??= () => undefined;
const canvas = mock.method(window.HTMLCanvasElement.prototype, 'getContext', () => ({ fillRect() {}, clearRect() {}, measureText: () => ({ width: 0 }) }));
const { EntityModule } = await import('../src/features/entities/EntityModule');
const { AssetsModule } = await import('../src/features/entities/AssetsModule');
const { ProjectWorkspace } = await import('../src/features/projects/workspace/ProjectWorkspace');
const { moduleConfigs } = await import('../src/features/entities/config');
const { StoryEntityCompletionPanel } = await import('../src/features/entities/StoryEntityCompletionPanel');
const adapters = await import('../src/features/entities/adapters');
canvas.mock.restore();

afterEach(() => {
  cleanup();
  mock.restoreAll();
  localStorage.clear();
});

const record = (id: string, name: string): EntityRecord => ({ id, name, fields: { name } });
const first = record('first', '甲');
const second = record('second', '乙');

test('restores a location tab and visible map filters without applying the old generic filters', () => {
  writeEntityModuleState('novel-a', 'locations', {
    detailTab: 'locationRules',
    filter: { highDanger: true, nonPublic: true, canonStatus: 'draft', type: 'legacy' },
  });
  const { result, rerender } = setup();
  rerender({ projectId: 'novel-a', kind: 'locations' });
  assert.equal(result.current.selection.detailTab, 'locationRules');
  assert.deepEqual(result.current.list.filter, { highDanger: true, nonPublic: true, canonStatus: 'draft' });
});

test('faction single-field save preserves later edits and protects selection', async () => {
  const pending = deferred<EntityRecord>();
  const saveField = mock.fn(() => pending.promise);
  const confirm = mock.method(window, 'confirm', () => false);
  const { result, rerender } = setup({ saveField });
  rerender({ projectId: 'novel-a', kind: 'factions' });
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));
  act(() => result.current.actions.openField('ideology'));
  assert.equal(result.current.editor.fieldKey, 'ideology');
  let values = { ideology: '守护城池' };
  act(() => result.current.editor.setFormApi({ getValues: () => values, validate: async () => values } as never));
  act(() => result.current.editor.markDirty());
  act(() => { void result.current.actions.save(); });
  await waitFor(() => assert.equal(saveField.mock.callCount(), 1));
  values = { ideology: '保存后继续执笔' };
  act(() => result.current.editor.markDirty());
  await act(async () => pending.resolve({ ...first, fields: { ...first.fields, ideology: '守护城池' } }));
  assert.equal(result.current.editor.editing, true);
  assert.deepEqual(saveField.mock.calls[0].arguments[3], { ideology: '守护城池' });
  act(() => result.current.actions.selectRecord(second.id));
  assert.equal(confirm.mock.callCount(), 1);
  assert.equal(result.current.selection.selected?.id, first.id);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function setup(overrides: Partial<EntityModuleDependencies> = {}, options: { onRecordsChanged?: () => void | Promise<void> } = {}) {
  const dependencies = {
    loadRecords: async () => [first, second],
    loadProfile: async () => undefined,
    saveRecord: async () => first,
    saveField: async () => first,
    deleteRecord: async () => {},
    ...overrides,
  } satisfies EntityModuleDependencies;
  return renderHook(({ projectId, kind }: { projectId: string; kind: ModuleKind }) => useEntityModule({ projectId, kind, ...dependencies, ...options }), {
    initialProps: { projectId: 'novel-a', kind: 'characters' },
  });
}

test('selects while clean and keeps the original editor when dirty selection is declined', async () => {
  const confirm = mock.method(window, 'confirm', () => false);
  const { result } = setup();
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));
  act(() => result.current.actions.selectRecord(second.id));
  assert.equal(result.current.selection.selected?.id, second.id);
  assert.equal(confirm.mock.callCount(), 0);

  act(() => result.current.actions.openEdit());
  act(() => result.current.editor.markDirty());
  act(() => result.current.actions.selectRecord(first.id));
  assert.equal(confirm.mock.callCount(), 1);
  assert.equal(result.current.selection.selected?.id, second.id);
  assert.equal(result.current.editor.editing, true);
});

test('declining cancellation keeps a dirty local entity, then accepting removes it without DELETE', async () => {
  const confirm = mock.method(window, 'confirm', () => false);
  const deleteRecord = mock.fn(async () => {});
  const { result } = setup({ deleteRecord });
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));
  act(() => result.current.actions.openCreate());
  const localId = result.current.selection.selected?.id ?? '';
  assert.match(localId, /^local-/);
  act(() => result.current.editor.markDirty());
  act(() => result.current.actions.cancelEdit());
  assert.equal(result.current.selection.selected?.id, localId);

  confirm.mock.mockImplementation(() => true);
  act(() => result.current.actions.cancelEdit());
  assert.equal(result.current.selection.selected?.id, first.id);
  assert.equal(result.current.list.records.some(({ id }) => id === localId), false);
  assert.equal(deleteRecord.mock.callCount(), 0);
});

test('a previous project list cannot overwrite the new scope or its saved navigation', async () => {
  const old = deferred<EntityRecord[]>();
  const current = deferred<EntityRecord[]>();
  writeEntityModuleState('novel-a', 'characters', { query: 'old query' });
  writeEntityModuleState('novel-b', 'factions', { selectedId: second.id, query: 'new query', detailTab: 'relations' });
  const { result, rerender } = setup({ loadRecords: (projectId) => projectId === 'novel-a' ? old.promise : current.promise });
  rerender({ projectId: 'novel-b', kind: 'factions' });
  await act(async () => current.resolve([second]));
  await act(async () => old.resolve([first]));
  await waitFor(() => assert.equal(result.current.selection.selected?.name, second.name));
  assert.equal(result.current.selection.detailTab, 'relations');
  assert.equal(result.current.list.query, 'new query');
  assert.equal(readEntityModuleState('novel-a', 'characters').query, 'old query');
  assert.equal(readEntityModuleState('novel-b', 'factions').selectedId, second.id);
});

test('ignores old list retries and profiles after selection changes', async () => {
  const oldProfile = deferred<EntityRecord>();
  const newProfile = deferred<EntityRecord>();
  const oldRetry = deferred<EntityRecord[]>();
  const newRetry = deferred<EntityRecord[]>();
  let listCalls = 0;
  const { result } = setup({
    loadRecords: () => [Promise.resolve([first, second]), oldRetry.promise, newRetry.promise][listCalls++]!,
    loadProfile: (_projectId, _kind, id) => id === first.id ? oldProfile.promise : newProfile.promise,
  });
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));
  act(() => { void result.current.actions.retry(); });
  act(() => result.current.actions.selectRecord(second.id));
  await act(async () => newRetry.resolve([first, second]));
  await act(async () => newProfile.resolve(record(second.id, '乙 · 档案')));
  await act(async () => oldProfile.resolve(record(first.id, '甲 · 旧档案')));
  await act(async () => oldRetry.resolve([first]));
  await waitFor(() => assert.equal(result.current.selection.selected?.name, '乙 · 档案'));
  assert.equal(result.current.list.records.find(({ id }) => id === first.id)?.name, first.name);
});

test('a previous kind profile is ignored even if the new kind selects the same id', async () => {
  const old = deferred<EntityRecord>();
  const current = deferred<EntityRecord>();
  const loadProfile = mock.fn((_projectId: string, kind: ModuleKind) => kind === 'characters' ? old.promise : current.promise);
  const { result, rerender } = setup({ loadProfile });
  await waitFor(() => assert.equal(loadProfile.mock.callCount(), 1));
  rerender({ projectId: 'novel-a', kind: 'factions' });
  await waitFor(() => assert.equal(loadProfile.mock.callCount(), 2));
  await act(async () => current.resolve(record(first.id, '新档案')));
  await act(async () => old.resolve(record(first.id, '旧档案')));
  await waitFor(() => assert.equal(result.current.selection.selected?.name, '新档案'));
});

test('a profile resolved after a save cannot overwrite the saved record', async () => {
  const before = deferred<EntityRecord>();
  const after = deferred<EntityRecord>();
  const refreshed = deferred<EntityRecord[]>();
  const saved = record(first.id, '已保存');
  const loadRecords = mock.fn(async () => [first, second]);
  loadRecords.mock.mockImplementationOnce(() => refreshed.promise, 1);
  const loadProfile = mock.fn(() => before.promise);
  loadProfile.mock.mockImplementationOnce(() => after.promise, 1);
  const { result } = setup({ loadRecords, loadProfile, saveRecord: async () => saved });
  await waitFor(() => assert.equal(loadProfile.mock.callCount(), 1));
  act(() => result.current.actions.openEdit());
  act(() => result.current.editor.setFormApi({ validate: async () => saved.fields }));
  await act(async () => result.current.actions.save());
  await act(async () => before.resolve(record(first.id, '保存前的档案')));
  assert.equal(result.current.selection.selected?.name, saved.name);
  await act(async () => refreshed.resolve([saved, second]));
  await act(async () => after.resolve(saved));
  assert.equal(result.current.editor.editing, false);
  assert.equal(result.current.selection.selected?.name, saved.name);
});

test('failed save retains the form API, typed value, editor and dirty guard', async () => {
  const submitted = mock.fn(async () => { throw new Error('save unavailable'); });
  const confirm = mock.method(window, 'confirm', () => false);
  const { result } = setup({ saveRecord: submitted });
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));
  act(() => result.current.actions.openEdit());
  const values = { name: '未保存的修改' };
  const formApi = { validate: async () => values };
  act(() => {
    result.current.editor.setFormApi(formApi);
    result.current.editor.markDirty();
  });
  await act(async () => result.current.actions.save());
  assert.deepEqual(submitted.mock.calls[0]?.arguments, ['novel-a', 'characters', first, values]);
  assert.equal(result.current.editor.editing, true);
  assert.equal(result.current.editor.saving, false);
  assert.equal(result.current.editor.formApi, formApi);
  assert.deepEqual(await result.current.editor.formApi?.validate(), values);
  assert.equal(result.current.editor.error, 'save unavailable');
  act(() => result.current.actions.selectRecord(second.id));
  assert.equal(confirm.mock.callCount(), 1);
  assert.equal(result.current.selection.selected?.id, first.id);
});

test('character single-field editing submits only that value and supports nullable clear', async () => {
  const saveField = mock.fn(async () => ({ ...first, fields: { ...first.fields, motivation: null } }));
  const { result } = setup({ saveField });
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));
  act(() => result.current.actions.openField('motivation'));
  act(() => {
    result.current.editor.setFormApi({ validate: async () => ({ motivation: '' }) });
    result.current.editor.markDirty();
  });
  await act(() => result.current.actions.save());
  assert.deepEqual(saveField.mock.calls[0].arguments, ['novel-a', 'characters', first, { motivation: '' }]);
  assert.equal(result.current.editor.editing, false);
});

test('character cancel asks inline and continuing keeps the live form', async () => {
  const { result } = setup();
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));
  act(() => result.current.actions.openField('motivation'));
  const api = { validate: async () => ({ motivation: '尚未保存' }) };
  act(() => { result.current.editor.setFormApi(api); result.current.editor.markDirty(); result.current.actions.requestCancel(); });
  assert.equal(result.current.editor.confirming, true);
  act(() => result.current.actions.stayEditing());
  assert.equal(result.current.editor.formApi, api);
  assert.equal(result.current.editor.fieldKey, 'motivation');
  act(() => { result.current.actions.requestCancel(); result.current.actions.discardEditing(); });
  assert.equal(result.current.editor.editing, false);
});

test('character save keeps subsequent edits and duplicate saves do not submit twice', async () => {
  const pending = deferred<EntityRecord>();
  const saveField = mock.fn(() => pending.promise);
  const { result } = setup({ saveField });
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));
  act(() => result.current.actions.openField('motivation'));
  act(() => {
    result.current.editor.setFormApi({ validate: async () => ({ motivation: '第一次输入' }) });
    result.current.editor.markDirty();
  });
  let saving!: Promise<void>;
  act(() => { saving = result.current.actions.save(); });
  await waitFor(() => assert.equal(saveField.mock.callCount(), 1));
  act(() => { result.current.editor.markDirty(); void result.current.actions.save(); });
  await act(async () => { pending.resolve(first); await saving; });
  assert.equal(saveField.mock.callCount(), 1);
  assert.equal(result.current.editor.editing, true);
  assert.equal(result.current.editor.fieldKey, 'motivation');
});

test('late character save preserves a newer unsaved local character', async () => {
  const pending = deferred<EntityRecord>();
  const { result } = setup({ saveRecord: () => pending.promise });
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));
  act(() => result.current.actions.openEdit());
  act(() => result.current.editor.setFormApi({ validate: async () => ({ name: '已保存甲' }) }));
  let saving!: Promise<void>;
  act(() => { saving = result.current.actions.save(); });
  await waitFor(() => assert.equal(result.current.editor.saving, true));
  act(() => { result.current.actions.cancelEdit(); result.current.actions.openCreate(); });
  const localId = result.current.selection.selected!.id;
  await act(async () => { pending.resolve(first); await saving; });
  assert.equal(result.current.selection.selected?.id, localId);
  assert.equal(result.current.editor.creating, true);
});

test('new character retains later edits and the next save updates its persisted record', async () => {
  const pending = deferred<EntityRecord>();
  const saved = record('created-character', '提交姓名');
  const saveRecord = mock.fn((_project: string, _kind: ModuleKind, selected: EntityRecord) => selected.id === saved.id ? Promise.resolve(saved) : pending.promise);
  const { result } = setup({ saveRecord });
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));
  act(() => result.current.actions.openCreate());
  const initial = result.current.editor.initialValues;
  let values = { name: '提交姓名' };
  act(() => { result.current.editor.setFormApi({ validate: async () => values }); result.current.editor.markDirty(); });
  let saving!: Promise<void>;
  act(() => { saving = result.current.actions.save(); });
  await waitFor(() => assert.equal(saveRecord.mock.callCount(), 1));
  values = { name: '保存后继续输入' };
  act(() => result.current.editor.markDirty());
  await act(async () => { pending.resolve(saved); await saving; });
  assert.equal(result.current.selection.selected?.id, saved.id);
  assert.equal(result.current.editor.creating, true);
  assert.equal(result.current.editor.initialValues, initial);
  await act(() => result.current.actions.save());
  assert.equal(saveRecord.mock.calls[1].arguments[2].id, saved.id);
  assert.equal(result.current.editor.editing, false);
});

test('location single-field editing preserves later edits and only submits that field', async () => {
  const pending = deferred<EntityRecord>();
  const saveField = mock.fn(() => pending.promise);
  const { result, rerender } = setup({ saveField });
  rerender({ projectId: 'location-novel', kind: 'locations' });
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));
  act(() => result.current.actions.openField('environment'));
  act(() => {
    result.current.editor.setFormApi({ validate: async () => ({ environment: '提交环境', name: '不应提交' }) });
    result.current.editor.markDirty();
  });
  let saving!: Promise<void>;
  act(() => { saving = result.current.actions.save(); });
  await waitFor(() => assert.equal(saveField.mock.callCount(), 1));
  act(() => result.current.editor.markDirty());
  await act(async () => { pending.resolve(first); await saving; });
  assert.deepEqual(saveField.mock.calls[0].arguments[3], { environment: '提交环境' });
  assert.equal(result.current.editor.fieldKey, 'environment');
  assert.equal(result.current.editor.editing, true);
});

test('a save completed after selecting another record updates the list without closing its editor', async () => {
  const pending = deferred<EntityRecord>();
  const saveRecord = mock.fn(() => pending.promise);
  const notify = mock.fn();
  const { result } = setup({ saveRecord, notify });
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));
  act(() => result.current.actions.openEdit());
  act(() => result.current.editor.setFormApi({ validate: async () => ({ name: '已保存甲' }) }));
  let saving!: Promise<void>;
  act(() => { saving = result.current.actions.save(); });
  await waitFor(() => assert.equal(saveRecord.mock.callCount(), 1));
  act(() => result.current.actions.selectRecord(second.id));
  act(() => result.current.actions.openEdit());
  await act(async () => { pending.resolve(record(first.id, '已保存甲')); await saving; });
  assert.equal(result.current.list.records.find(({ id }) => id === first.id)?.name, '已保存甲');
  assert.equal(result.current.selection.selected?.id, second.id);
  assert.equal(result.current.editor.editing, true);
  assert.equal(notify.mock.calls.at(-1)?.arguments[0].type, 'success');
});

test('a delete completed after selecting another record removes only the deleted record', async () => {
  const pending = deferred<void>();
  const deleteRecord = mock.fn(() => pending.promise);
  const { result } = setup({ deleteRecord });
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));
  let deleting!: Promise<void>;
  act(() => { deleting = result.current.actions.remove(); });
  act(() => result.current.actions.selectRecord(second.id));
  await act(async () => { pending.resolve(); await deleting; });
  assert.equal(result.current.list.records.some(({ id }) => id === first.id), false);
  assert.equal(result.current.selection.selected?.id, second.id);
});

test('accepted profile enrichment remains searchable after selecting another record', async () => {
  const { result } = setup({ loadProfile: async (_project, _kind, id) => id === first.id ? record(first.id, '甲 · 档案备注') : undefined });
  await waitFor(() => assert.equal(result.current.selection.selected?.name, '甲 · 档案备注'));
  act(() => result.current.actions.selectRecord(second.id));
  act(() => result.current.actions.setQuery('档案备注'));
  assert.deepEqual(result.current.list.visibleRecords.map(({ id }) => id), [first.id]);
});

test('resource mutations notify the project shell to refresh sidebar counts', async () => {
  const onRecordsChanged = mock.fn();
  const pendingDelete = deferred<void>();
  const { result } = setup({ saveRecord: async () => record('third', '丙'), deleteRecord: () => pendingDelete.promise }, { onRecordsChanged });
  await waitFor(() => assert.equal(result.current.selection.selected?.id, first.id));

  act(() => result.current.actions.openCreate());
  act(() => result.current.editor.setFormApi({ validate: async () => ({ name: '丙' }) }));
  await act(async () => result.current.actions.save());
  assert.equal(onRecordsChanged.mock.callCount(), 1);

  let deleting!: Promise<void>;
  act(() => { deleting = result.current.actions.remove(); });
  act(() => result.current.actions.selectRecord(first.id));
  await act(async () => { pendingDelete.resolve(); await deleting; });
  assert.equal(onRecordsChanged.mock.callCount(), 2);
});

test('generic relationship submission rejects dedicated character/faction relations before invoking create', async () => {
  const create = mock.fn(async () => {});
  const input = { entityType: 'character', entityId: 'character-1', targetType: 'faction', targetId: 'faction-1', relationType: 'related_to', direction: 'to_current', description: '', startsAt: '', endsAt: '', canonStatus: 'draft', strength: 50 } as const;
  await assert.rejects(submitGenericRelationship('novel-a', input, create), /势力成员/);
  assert.equal(create.mock.callCount(), 0);
  await submitGenericRelationship('novel-a', { ...input, targetType: 'character', targetId: 'character-2' }, create);
  assert.equal(create.mock.callCount(), 1);
});

const completionKinds = ['factions', 'species', 'world_rules', 'abilities', 'story_items'] as const;
const moduleKind = { factions: 'factions', species: 'species', world_rules: 'rules', abilities: 'abilities', story_items: 'storyItems' } as const;
const profileKey = { factions: 'faction', species: 'species', world_rules: 'worldRule', abilities: 'ability', story_items: 'storyItem' } as const;
function completionFixture(kind: typeof completionKinds[number], missing = true) {
  const spec = storyEntityRegistry[kind];
  const row: Record<string, unknown> & { id: string; projectId: string; updatedAt: string; canonStatus: string } = { ...Object.fromEntries(spec.fields.map(field => [field.key, field.numeric ? 7 : field.list ? [] : `${field.label}原文`])),
    id: `${kind}-record`, projectId: 'novel', createdAt: 'baseline', updatedAt: 'baseline', canonStatus: 'confirmed' };
  if (missing) row.summary = null;
  const draft: GeneratedDraft = { id: `${kind}-draft`, projectId: 'novel', targetId: row.id, targetType: spec.targetType,
    status: 'pending', draftType: 'story_entities', payload: { summary: '补全概述', evidence: '草稿证据', fieldStatus: {} },
    generationMetadata: { mode: 'complete', fieldKeys: ['summary'], baselineUpdatedAt: 'baseline' }, createdAt: '', updatedAt: '' };
  return { spec, row, draft };
}
function mockCompletion(kind: typeof completionKinds[number], options: { missing?: boolean; pending?: boolean; fail?: boolean } = {}) {
  const fixture = completionFixture(kind, options.missing ?? true);
  const events: string[] = [];
  const requests: { path: string; method?: string; body?: Record<string, unknown> }[] = [];
  let row = fixture.row;
  mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const path = String(input); const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ path, method: init?.method, body });
    if (path.endsWith('/generation/story-entities')) { events.push('generate'); return jsonReply([fixture.draft]); }
    if (path.endsWith('/apply')) {
      events.push('apply');
      if (options.fail) return jsonReply({ message: '采用失败' }, 500);
      row = { ...row, summary: '作者概述', updatedAt: 'applied' };
      return jsonReply({ ...fixture.draft, status: 'applied' });
    }
    if (init?.method === 'PATCH' && path.includes('/ai-drafts/')) { events.push('save'); return jsonReply({ ...fixture.draft, payload: body.payload }); }
    if (path.includes('/ai-drafts?')) return jsonReply(options.pending ? [{ ...fixture.draft, projectId: path.split('/')[3] }] : []);
    if (path.endsWith('/profile')) { events.push('profile'); return jsonReply({ [profileKey[kind]]: row }); }
    if (path.endsWith(`/${kind === 'world_rules' ? 'world-rules' : kind === 'story_items' ? 'story-items' : kind}`)) {
      events.push('list'); return jsonReply([row]);
    }
    return jsonReply([]);
  });
  return { ...fixture, events, requests };
}
function jsonReply(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
}
for (const kind of completionKinds) {
  test(`${kind} real dossier generates, saves reviewed draft then applies and reloads owner data`, async () => {
    const { spec, row, requests, events } = mockCompletion(kind);
    const changed = mock.fn(async () => {});
    render(<EntityModule projectId="novel" config={moduleConfigs[moduleKind[kind]]} onRecordsChanged={changed} />);
    const panel = await screen.findByRole('region', { name: `${spec.label}缺失字段补全` });
    assert.equal(requests.some(request => request.path.endsWith('/generation/story-entities')), false);
    fireEvent.click(within(panel).getByRole('button', { name: '请书灵补全缺失字段' }));
    const input = await within(panel).findByRole('textbox', { name: '概述补全建议' });
    assert.equal(requests.find(request => request.path.endsWith('/generation/story-entities'))?.body?.kind, kind);
    assert.deepEqual(requests.find(request => request.path.endsWith('/generation/story-entities'))?.body?.targetIds, [row.id]);
    assert.equal(events.includes('apply'), false);
    fireEvent.change(input, { target: { value: '作者概述' } });
    fireEvent.click(within(panel).getByRole('button', { name: '落墨采用补全' }));
    await waitFor(() => assert.equal(changed.mock.callCount(), 1));
    assert.deepEqual(events.filter(event => ['generate', 'save', 'apply'].includes(event)), ['generate', 'save', 'apply']);
    await waitFor(() => assert.ok(events.lastIndexOf('profile') > events.indexOf('apply')));
    await waitFor(() => assert.equal(screen.queryByRole('region', { name: `${spec.label}缺失字段补全` }), null));
    assert.equal(row.canonStatus, 'confirmed');
  });
  test(`${kind} complete dossier hides panel, pending history stays reviewable`, async () => {
    const { spec } = mockCompletion(kind, { missing: false });
    const view = render(<EntityModule projectId="novel" config={moduleConfigs[moduleKind[kind]]} />);
    await screen.findByRole('heading', { name: `${spec.nameField === 'title' ? '标题' : '名称'}原文` });
    assert.equal(screen.queryByRole('region', { name: `${spec.label}缺失字段补全` }), null);
    view.unmount();
    mockCompletion(kind, { missing: false, pending: true });
    render(<EntityModule projectId="pending-novel" config={moduleConfigs[moduleKind[kind]]} />);
    const panel = await screen.findByRole('region', { name: `${spec.label}缺失字段补全` });
    fireEvent.click(await within(panel).findByRole('button', { name: '查看待审补全' }));
    assert.ok(within(panel).getByRole('textbox', { name: '概述补全建议' }));
  });
  test(`${kind} failed apply keeps editable pending content and no owner refresh`, async () => {
    const { spec, events } = mockCompletion(kind, { fail: true });
    render(<EntityModule projectId="novel" config={moduleConfigs[moduleKind[kind]]} />);
    const panel = await screen.findByRole('region', { name: `${spec.label}缺失字段补全` });
    fireEvent.click(within(panel).getByRole('button', { name: '请书灵补全缺失字段' }));
    const input = await within(panel).findByRole('textbox', { name: '概述补全建议' });
    fireEvent.change(input, { target: { value: '失败仍保留' } });
    fireEvent.click(within(panel).getByRole('button', { name: '落墨采用补全' }));
    await within(panel).findByRole('alert');
    assert.equal((input as HTMLTextAreaElement).value, '失败仍保留');
    assert.equal(events.slice(events.indexOf('apply') + 1).includes('profile'), false);
  });
}
test('world rule title is a single-line suggestion and unknown aliases are not editable', async () => {
  const { row, draft } = completionFixture('world_rules');
  mock.method(globalThis, 'fetch', async () => jsonReply([{ ...draft, payload: { title: '新规则', aliases: ['不合法'], content: '长文'.repeat(200) },
    generationMetadata: { ...draft.generationMetadata, fieldKeys: ['title', 'aliases', 'content'] } }]));
  const entity = adapters.worldRuleToRecord(row as unknown as import('../src/features/entities/types').WorldRule);
  render(<StoryEntityCompletionPanel projectId="novel" entity={entity} kind="world_rules" disabled={false} onApplied={async () => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: '查看待审补全' }));
  assert.equal(screen.getByRole('textbox', { name: '标题补全建议' }).tagName, 'INPUT');
  assert.equal(screen.queryByLabelText('别名补全建议'), null);
  assert.equal(screen.getByRole('textbox', { name: '内容补全建议' }).tagName, 'TEXTAREA');
});
for (const [kind, convert] of [
  ['species', adapters.speciesToRecord], ['abilities', adapters.abilityToRecord], ['story_items', adapters.storyItemToRecord],
] as const) {
  test(`${kind} actual adapter preserves aliases bytes, baseline and complete-panel visibility`, async () => {
    const { row, spec } = completionFixture(kind, false);
    const toRecord = convert as (row: never) => EntityRecord;
    const aliases = ['  别称 原字节  ', '另一个名字'];
    const entity = toRecord({ ...row, aliases } as never);
    assert.deepEqual(entity.fields.aliases, aliases);
    assert.equal(entity.updatedAt, 'baseline');
    assert.equal(entity.fields.canonStatus, 'confirmed');
    mock.method(globalThis, 'fetch', async () => jsonReply([]));
    const view = render(<StoryEntityCompletionPanel projectId="novel" entity={toRecord({ ...row, aliases: [] } as never)} kind={kind} disabled={false} onApplied={async () => {}} />);
    await act(async () => {});
    assert.equal(screen.queryByRole('region', { name: `${spec.label}缺失字段补全` }), null);
    view.rerender(<StoryEntityCompletionPanel projectId="novel" entity={{ ...entity, fields: { ...entity.fields, summary: null } }} kind={kind} disabled={false} onApplied={async () => {}} />);
    assert.ok(screen.getByRole('region', { name: `${spec.label}缺失字段补全` }));
  });
}
for (const kind of completionKinds) {
  test(`${kind} real project shell top button carries preparation navigation patch`, async () => {
    mockCompletion(kind);
    const jump = mock.fn();
    render(<ProjectWorkspace project={{ id: 'novel', title: '测试小说' } as React.ComponentProps<typeof ProjectWorkspace>['project']}
      activeSection={kind === 'story_items' || kind === 'abilities' ? 'assets' : moduleKind[kind] as 'factions' | 'species' | 'rules'}
      chapterHistoryKey={0} onSectionChange={jump} onBack={() => {}} onProjectUpdate={async () => {}}
      onProjectApplied={async () => {}} onDelete={() => {}} />);
    if (kind === 'abilities') fireEvent.click(await screen.findByRole('button', { name: '技能/能力' }));
    fireEvent.click(await screen.findByRole('button', { name: '去书灵推演台 →' }));
    assert.deepEqual(jump.mock.calls.at(-1)?.arguments, ['preparation', { preparationKind: kind }]);
  });
}
test('Assets switching retains completion edits when navigation is declined', async () => {
  mockCompletion('story_items');
  const confirm = mock.method(window, 'confirm', () => false);
  render(<AssetsModule projectId="novel" />);
  fireEvent.click(await screen.findByRole('button', { name: '请书灵补全缺失字段' }));
  const input = await screen.findByRole('textbox', { name: '概述补全建议' });
  fireEvent.change(input, { target: { value: '道具未保存编辑' } });
  fireEvent.click(screen.getByRole('button', { name: '技能/能力' }));
  assert.equal(confirm.mock.callCount(), 1);
  assert.equal((input as HTMLTextAreaElement).value, '道具未保存编辑');
  assert.ok(screen.getByRole('region', { name: '道具缺失字段补全' }));
});
for (const kind of completionKinds) {
  test(`${kind} manual editing retains pending draft and blocks generation and apply`, async () => {
    const { spec, requests } = mockCompletion(kind, { pending: true });
    const jump = mock.fn();
    const confirm = mock.method(window, 'confirm', () => false);
    render(<EntityModule projectId="novel" config={moduleConfigs[moduleKind[kind]]} onOpenPreparation={jump} />);
    const panel = await screen.findByRole('region', { name: `${spec.label}缺失字段补全` });
    fireEvent.click(await within(panel).findByRole('button', { name: '查看待审补全' }));
    const input = within(panel).getByRole('textbox', { name: '概述补全建议' });
    fireEvent.change(input, { target: { value: '未保存补全' } });
    fireEvent.click(screen.getByRole('button', { name: '去书灵推演台 →' }));
    assert.equal(jump.mock.callCount(), 0);
    assert.equal(confirm.mock.callCount(), 1);
    assert.equal((input as HTMLTextAreaElement).value, '未保存补全');
    confirm.mock.mockImplementation(() => true);
    fireEvent.click(screen.getByRole('button', { name: kind === 'factions' ? /整页执笔态/ : /编辑/ }));
    assert.equal(screen.getByRole('region', { name: `${spec.label}缺失字段补全` }), panel);
    assert.equal((input as HTMLTextAreaElement).value, '未保存补全');
    assert.equal(within(panel).getByRole('button', { name: '落墨采用补全' }).getAttribute('aria-disabled'), 'true');
    fireEvent.click(within(panel).getByRole('button', { name: '落墨采用补全' }));
    assert.equal(requests.some(request => request.path.endsWith('/apply')), false);
  });
  test(`${kind} archived and temporary targets cannot generate or apply but retain valid pending`, async () => {
    const { row, draft, spec } = completionFixture(kind);
    mock.method(globalThis, 'fetch', async () => jsonReply([draft]));
    const entity: EntityRecord = { id: row.id, name: '归档', updatedAt: 'baseline', fields: { ...row, canonStatus: 'archived' } };
    const view = render(<StoryEntityCompletionPanel projectId="novel" entity={entity} kind={kind} disabled={false} onApplied={async () => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: '查看待审补全' }));
    const panel = screen.getByRole('region', { name: `${spec.label}缺失字段补全` });
    assert.equal(within(panel).getByRole('button', { name: '落墨采用补全' }).getAttribute('aria-disabled'), 'true');
    view.rerender(<StoryEntityCompletionPanel projectId="novel" entity={{ ...entity, id: 'local-new' }} kind={kind} disabled={false} onApplied={async () => {}} />);
    assert.equal(screen.getByRole('button', { name: '请书灵补全缺失字段' }).getAttribute('aria-disabled'), 'true');
    assert.equal(screen.queryByRole('button', { name: '查看待审补全' }), null);
  });
}
test('worldItems has no completion or new-kind preparation entry', async () => {
  mock.method(globalThis, 'fetch', async () => jsonReply([{ id: 'setting', name: '旧世界观', updatedAt: 'baseline', importance: 7 }]));
  render(<EntityModule projectId="novel" config={moduleConfigs.worldItems} onOpenPreparation={() => {}} />);
  await screen.findByRole('heading', { name: '旧世界观' });
  assert.equal(screen.queryByRole('button', { name: '去书灵推演台 →' }), null);
  assert.equal(screen.queryByRole('button', { name: '请书灵补全缺失字段' }), null);
});

test('completion draft save finishing during actual manual editing does not apply the entity', async () => {
  const { row, draft } = completionFixture('species');
  const saved = deferred<Response>();
  const events: string[] = [];
  let savedPayload: unknown;
  mock.method(globalThis, 'fetch', async (input, init) => {
    const path = String(input);
    if (path.includes('/ai-drafts?')) return jsonReply([draft]);
    if (path.endsWith('/apply')) { events.push('apply'); return jsonReply({ ...draft, status: 'applied' }); }
    if (path.includes('/ai-drafts/') && init?.method === 'PATCH') {
      events.push('save'); savedPayload = JSON.parse(String(init.body)).payload;
      return events.filter(event => event === 'save').length === 1 ? saved.promise : jsonReply({ ...draft, payload: savedPayload });
    }
    if (path.endsWith('/profile')) return jsonReply({ species: row });
    return jsonReply(path.endsWith('/species') ? [row] : []);
  });
  render(<EntityModule projectId="novel" config={moduleConfigs.species} />);
  fireEvent.click(await screen.findByRole('button', { name: '查看待审补全' }));
  const panel = screen.getByRole('region', { name: '物种缺失字段补全' });
  const input = within(panel).getByRole('textbox', { name: '概述补全建议' });
  fireEvent.change(input, { target: { value: '保存中的作者概述' } });
  fireEvent.click(within(panel).getByRole('button', { name: '落墨采用补全' }));
  await waitFor(() => assert.deepEqual(events, ['save']));
  mock.method(window, 'confirm', () => true);
  fireEvent.click(screen.getByRole('button', { name: /编辑/ }));
  assert.ok(screen.getByRole('button', { name: '保存' }));
  assert.equal(screen.getByRole('region', { name: '物种缺失字段补全' }), panel);
  await act(async () => saved.resolve(jsonReply({ ...draft, payload: savedPayload })));
  assert.deepEqual(events, ['save']);
  assert.equal((input as HTMLTextAreaElement).value, '保存中的作者概述');
  assert.deepEqual(savedPayload, { summary: '保存中的作者概述', evidence: '草稿证据', fieldStatus: {} });
  assert.match((await within(panel).findByRole('alert')).textContent ?? '', /执笔|编辑/);
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(within(panel).getByRole('button', { name: '收起建议' }));
  fireEvent.click(within(panel).getByRole('button', { name: '查看待审补全' }));
  assert.equal((within(panel).getByRole('textbox', { name: '概述补全建议' }) as HTMLTextAreaElement).value, '保存中的作者概述');
  fireEvent.click(within(panel).getByRole('button', { name: '落墨采用补全' }));
  await waitFor(() => assert.deepEqual(events, ['save', 'save', 'apply']));
});

for (const kind of completionKinds) {
  test(`${kind} actual profile failure stays visible and retry only synchronizes adopted data`, async () => {
    const { row, draft, spec } = completionFixture(kind);
    const endpoint = kind === 'world_rules' ? 'world-rules' : kind === 'story_items' ? 'story-items' : kind;
    const events: string[] = [];
    let applied = false;
    let fail = true;
    const profileRefresh = deferred<Response>();
    mock.method(globalThis, 'fetch', async (input, init) => {
      const path = String(input);
      if (path.includes('/ai-drafts?')) return jsonReply(applied ? [] : [draft]);
      if (path.endsWith('/apply')) { applied = true; events.push('apply'); return jsonReply({ ...draft, status: 'applied' }); }
      if (init?.method === 'PATCH' && path.includes('/ai-drafts/')) { events.push('save'); return jsonReply(draft); }
      if (path.endsWith('/profile')) {
        if (applied) {
          events.push('profile-refresh');
          return fail ? profileRefresh.promise : jsonReply({ [profileKey[kind]]: { ...row, summary: '采用后的概述', updatedAt: 'adopted' } });
        }
        return jsonReply({ [profileKey[kind]]: row });
      }
      if (path.endsWith(`/${endpoint}`)) { if (applied) events.push('records-refresh'); return jsonReply([row]); }
      return jsonReply([]);
    });
    const counts = mock.fn(async () => { events.push('counts'); });
    render(<EntityModule projectId="novel" config={moduleConfigs[moduleKind[kind]]} onRecordsChanged={counts} />);
    fireEvent.click(await screen.findByRole('button', { name: '查看待审补全' }));
    const panel = screen.getByRole('region', { name: `${spec.label}缺失字段补全` });
    fireEvent.click(within(panel).getByRole('button', { name: '落墨采用补全' }));
    await waitFor(() => assert.ok(events.includes('profile-refresh')));
    assert.ok(within(panel).getByRole('button', { name: '收起建议' }));
    assert.equal(counts.mock.callCount(), 0);
    await act(async () => profileRefresh.resolve(jsonReply({ message: 'owner profile unavailable' }, 500)));
    assert.match((await within(panel).findByRole('alert')).textContent ?? '', /补全已采用.*资料刷新失败/);
    assert.equal(within(panel).queryByRole('button', { name: '落墨采用补全' }), null);
    assert.equal(within(panel).queryByRole('button', { name: /重试补全|按要求调整/ }), null);
    fail = false;
    fireEvent.click(within(panel).getByRole('button', { name: '重试资料同步' }));
    await waitFor(() => assert.ok(!screen.queryByRole('region', { name: `${spec.label}缺失字段补全` })));
    assert.equal(events.filter(event => event === 'apply').length, 1);
    assert.equal(events.filter(event => event === 'save').length, 1);
    assert.equal(counts.mock.callCount(), 1);
    assert.ok(events.lastIndexOf('profile-refresh') < events.indexOf('counts'));
  });
}

for (const pauseAt of ['apply', 'records'] as const) {
  test(`offline at ${pauseAt} response retains adopted review until actual records and profile synchronization`, async () => {
    const { row, draft } = completionFixture('species');
    const wasOnline = onlineManager.isOnline();
    const events: string[] = [];
    let applied = false;
    let paused = false;
    let failProfile = false;
    const counts = mock.fn(async () => { events.push('counts'); });
    const offline = () => {
      paused = true;
      window.dispatchEvent(new window.Event('offline'));
    };
    try {
      window.dispatchEvent(new window.Event('online'));
      mock.method(globalThis, 'fetch', async (input, init) => {
        const path = String(input);
        if (path.includes('/ai-drafts?')) return jsonReply(applied ? [] : [draft]);
        if (path.endsWith('/apply')) {
          applied = true; events.push('apply');
          if (pauseAt === 'apply') offline();
          return jsonReply({ ...draft, status: 'applied' });
        }
        if (init?.method === 'PATCH' && path.includes('/ai-drafts/')) {
          events.push('save'); return jsonReply(draft);
        }
        if (path.endsWith('/species')) {
          if (applied) {
            events.push('records');
            if (pauseAt === 'records' && !paused) offline();
          }
          return jsonReply([row]);
        }
        if (path.endsWith('/profile')) {
          if (applied) {
            events.push('profile');
            if (failProfile) return jsonReply({ message: 'profile unavailable' }, 500);
          }
          return jsonReply({ species: applied ? { ...row, summary: '同步后的资料', updatedAt: 'synchronized' } : row });
        }
        return jsonReply([]);
      });
      render(<EntityModule projectId="novel" config={moduleConfigs.species} onRecordsChanged={counts} />);
      fireEvent.click(await screen.findByRole('button', { name: '查看待审补全' }));
      const panel = screen.getByRole('region', { name: '物种缺失字段补全' });
      fireEvent.click(within(panel).getByRole('button', { name: '落墨采用补全' }));
      await waitFor(() => assert.ok(paused));
      assert.equal(onlineManager.isOnline(), false);
      await within(panel).findByRole('alert');
      assert.equal(counts.mock.callCount(), 0);
      assert.equal(events.filter(event => event === 'profile').length, 0);
      assert.ok(within(panel).getByRole('button', { name: '重试资料同步' }));
      assert.equal(within(panel).queryByRole('button', { name: '落墨采用补全' }), null);
      fireEvent.click(within(panel).getByRole('button', { name: '重试资料同步' }));
      await waitFor(() => assert.equal(within(panel).getByRole('button', { name: '重试资料同步' }).getAttribute('aria-disabled'), 'false'));
      assert.equal(counts.mock.callCount(), 0);
      assert.equal(events.filter(event => event === 'profile').length, 0);
      // A failed real profile read after reconnect is also a synchronization failure.
      failProfile = true;
      window.dispatchEvent(new window.Event('online'));
      fireEvent.click(within(panel).getByRole('button', { name: '重试资料同步' }));
      await waitFor(() => assert.ok(events.includes('profile')));
      await waitFor(() => assert.equal(within(panel).getByRole('button', { name: '重试资料同步' }).getAttribute('aria-disabled'), 'false'));
      assert.equal(counts.mock.callCount(), 0);
      failProfile = false;
      fireEvent.click(within(panel).getByRole('button', { name: '重试资料同步' }));
      await waitFor(() => assert.ok(!screen.queryByRole('region', { name: '物种缺失字段补全' })));
      assert.equal(events.filter(event => event === 'save').length, 1);
      assert.equal(events.filter(event => event === 'apply').length, 1);
      assert.equal(counts.mock.callCount(), 1);
      assert.ok(events.lastIndexOf('records') < events.lastIndexOf('profile'));
      assert.ok(events.lastIndexOf('profile') < events.indexOf('counts'));
    } finally {
      cleanup();
      window.dispatchEvent(new window.Event('online'));
      onlineManager.setOnline(wasOnline);
    }
  });
}

test('completion synchronization finishing after owner switch cannot refresh the old profile or close the new draft', async () => {
  const { row, draft } = completionFixture('species');
  const records = deferred<Response>();
  const events: string[] = [];
  let applied = false;
  const counts = mock.fn();
  mock.method(globalThis, 'fetch', async (input, init) => {
    const path = String(input);
    const nextOwner = path.includes('/next-novel/');
    if (path.includes('/ai-drafts?')) return jsonReply([{ ...draft, projectId: nextOwner ? 'next-novel' : 'novel' }]);
    if (path.endsWith('/apply')) { applied = true; return jsonReply({ ...draft, status: 'applied' }); }
    if (init?.method === 'PATCH') return jsonReply(draft);
    if (path.endsWith('/profile')) {
      if (applied && !nextOwner) events.push('old-profile');
      return jsonReply({ species: row });
    }
    if (path.endsWith('/species')) {
      if (applied && !nextOwner) { events.push('old-records'); return records.promise; }
      return jsonReply([row]);
    }
    return jsonReply([]);
  });
  const view = render(<EntityModule projectId="novel" config={moduleConfigs.species} onRecordsChanged={counts} />);
  fireEvent.click(await screen.findByRole('button', { name: '查看待审补全' }));
  fireEvent.click(screen.getByRole('button', { name: '落墨采用补全' }));
  await waitFor(() => assert.ok(events.includes('old-records')));
  view.rerender(<EntityModule projectId="next-novel" config={moduleConfigs.species} onRecordsChanged={counts} />);
  fireEvent.click(await screen.findByRole('button', { name: '查看待审补全' }));
  const input = screen.getByRole('textbox', { name: '概述补全建议' }) as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value: '新项目作者内容' } });
  await act(async () => records.resolve(jsonReply([row])));
  assert.equal(events.includes('old-profile'), false);
  assert.equal(counts.mock.callCount(), 0);
  assert.equal(input.value, '新项目作者内容');
});

test('StrictMode completion textareas remeasure real nodes after width and content changes and clean up', async () => {
  const { row, draft } = completionFixture('world_rules');
  mock.method(globalThis, 'fetch', async () => jsonReply([{ ...draft, payload: { content: '长文'.repeat(100) },
    generationMetadata: { ...draft.generationMetadata, fieldKeys: ['content'] } }]));
  let width = 800;
  const widthDescriptor = Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, 'clientWidth');
  const heightDescriptor = Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, 'scrollHeight');
  const observers: { callback: ResizeObserverCallback; nodes: Set<Element>; disconnected: boolean }[] = [];
  Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
  Object.defineProperty(window.HTMLElement.prototype, 'scrollHeight', { configurable: true, get() {
    return this instanceof window.HTMLTextAreaElement ? Math.max(60, Math.ceil(this.value.length / (width / 10)) * 30) : 0;
  } });
  const originalObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    entry: typeof observers[number];
    constructor(callback: ResizeObserverCallback) { this.entry = { callback, nodes: new Set(), disconnected: false }; observers.push(this.entry); }
    observe(node: Element) { this.entry.disconnected = false; this.entry.nodes.add(node); }
    unobserve(node: Element) { this.entry.nodes.delete(node); }
    disconnect() { this.entry.disconnected = true; this.entry.nodes.clear(); }
  } as unknown as typeof ResizeObserver;
  const resize = () => observers.filter(entry => !entry.disconnected && entry.callback.length === 0)
    .forEach(entry => entry.callback([], {} as ResizeObserver));
  try {
    const view = render(<React.StrictMode><StoryEntityCompletionPanel projectId="novel" kind="world_rules"
      entity={adapters.worldRuleToRecord(row as unknown as import('../src/features/entities/types').WorldRule)}
      disabled={false} onApplied={async () => {}} /></React.StrictMode>);
    fireEvent.click(await screen.findByRole('button', { name: '查看待审补全' }));
    const content = screen.getByRole('textbox', { name: '内容补全建议' }) as HTMLTextAreaElement;
    const instruction = screen.getByRole('textbox', { name: '世界规则补全调整要求' }) as HTMLTextAreaElement;
    await waitFor(() => assert.ok(parseFloat(content.style.height) >= content.scrollHeight));
    const wideHeight = parseFloat(content.style.height);
    width = 280;
    act(resize);
    assert.ok(parseFloat(content.style.height) > wideHeight);
    assert.ok(parseFloat(content.style.height) >= content.scrollHeight);
    fireEvent.change(instruction, { target: { value: '修改要求'.repeat(80) } });
    assert.ok(parseFloat(instruction.style.height) >= instruction.scrollHeight);
    const narrowHeight = parseFloat(content.style.height);
    width = 800;
    act(resize);
    assert.ok(parseFloat(content.style.height) < narrowHeight);
    fireEvent.change(content, { target: { value: '短文' } });
    assert.ok(parseFloat(content.style.height) < wideHeight);
    assert.equal(content.value, '短文');
    const editorObservers = observers.filter(entry => entry.callback.length === 0
      && [...entry.nodes].some(node => node instanceof window.HTMLTextAreaElement && node.hasAttribute('aria-label')));
    assert.ok(editorObservers.length >= 2);
    // Let Semi's own 10ms input throttle settle before removing its real node.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    view.unmount();
    assert.ok(editorObservers.every(entry => entry.disconnected));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  } finally {
    cleanup();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    globalThis.ResizeObserver = originalObserver;
    if (widthDescriptor) Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', widthDescriptor);
    else delete (window.HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
    if (heightDescriptor) Object.defineProperty(window.HTMLElement.prototype, 'scrollHeight', heightDescriptor);
    else delete (window.HTMLElement.prototype as unknown as Record<string, unknown>).scrollHeight;
  }
});
