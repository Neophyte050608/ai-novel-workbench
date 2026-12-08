import './setupDom.ts';
import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { act, cleanup, renderHook, waitFor } from './queryTestUtils';
import { useEntityModule, type EntityModuleDependencies } from '../src/features/entities/useEntityModule';
import { submitGenericRelationship } from '../src/features/entities/submitGenericRelationship';
import type { EntityRecord, ModuleKind } from '../src/features/entities/model';
import { readEntityModuleState, writeEntityModuleState } from '../src/shared/navigation/workspaceLocation';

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
