import './setupDom.ts';
import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { storyEntityRegistry, type StoryEntityKind } from '@ai-novel/shared-types';
import { useStoryEntityCompletion, type CharacterCompletionApi } from '../src/features/entities/useStoryEntityCompletion';
import type { EntityRecord } from '../src/features/entities/model';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';

afterEach(() => { cleanup(); mock.restoreAll(); });
const character: EntityRecord = { id: 'c1', name: '沈砚', updatedAt: 'baseline', fields: { name: '沈砚', motivation: null, canonStatus: 'confirmed' } };
const draft: GeneratedDraft = {
  id: 'draft', projectId: 'p', targetId: 'c1', targetType: 'story_character', draftType: 'update', status: 'pending',
  payload: { motivation: '找回自己的名字', fieldStatus: {} }, generationMetadata: { mode: 'complete', fieldKeys: ['motivation'], baselineUpdatedAt: 'baseline' }, createdAt: '', updatedAt: '',
};
function api(overrides: Partial<CharacterCompletionApi> = {}): CharacterCompletionApi {
  return { list: async () => [], generate: async () => [draft], update: async () => draft, apply: async () => draft, discard: async () => draft, ...overrides };
}
test('completion requests an existing character and only adopts after author review', async () => {
  const generate = mock.fn(async () => [draft]);
  const apply = mock.fn(async () => draft);
  const update = mock.fn(async () => draft);
  const refreshed = mock.fn(async () => {});
  const { result } = renderHook(() => useStoryEntityCompletion({ projectId: 'p', entity: character, api: api({ generate, apply, update }), onApplied: refreshed }));
  await act(() => result.current.generate());
  assert.deepEqual(generate.mock.calls[0].arguments[1].targetIds, ['c1']);
  assert.equal(generate.mock.calls[0].arguments[1].mode, 'complete');
  assert.equal(apply.mock.callCount(), 0);
  act(() => result.current.edit('motivation', '作者修订动机'));
  await act(() => result.current.apply());
  assert.deepEqual(update.mock.calls[0].arguments[2], { payload: { motivation: '作者修订动机', fieldStatus: {} } });
  assert.equal(apply.mock.callCount(), 1);
  assert.equal(refreshed.mock.callCount(), 1);
});
test('changed character baseline preserves completion and blocks adoption', async () => {
  const apply = mock.fn(async () => draft);
  const dependency = api({ apply });
  const { result, rerender } = renderHook((props) => useStoryEntityCompletion(props), {
    initialProps: { projectId: 'p', entity: character, api: dependency, onApplied: async () => {} },
  });
  await act(() => result.current.generate());
  rerender({ projectId: 'p', entity: { ...character, updatedAt: 'changed' }, api: dependency, onApplied: async () => {} });
  await act(() => result.current.apply());
  assert.equal(apply.mock.callCount(), 0);
  assert.match(result.current.error ?? '', /已修改/);
  assert.equal(result.current.values.motivation, '找回自己的名字');
});
test('completion failure keeps author edits and exposes retry', async () => {
  const dependency = api({ apply: async () => { throw new Error('采用失败'); } });
  const { result } = renderHook(() => useStoryEntityCompletion({ projectId: 'p', entity: character, api: dependency, onApplied: async () => {} }));
  await act(() => result.current.generate());
  act(() => result.current.edit('motivation', '仍然保留'));
  await act(() => result.current.apply());
  assert.equal(result.current.values.motivation, '仍然保留');
  assert.equal(result.current.error, '采用失败');
  assert.equal(result.current.busy, undefined);
});

test('late completion history cannot overwrite a newer generated and edited suggestion', async () => {
  let resolve!: (items: GeneratedDraft[]) => void;
  const history = new Promise<GeneratedDraft[]>((done) => { resolve = done; });
  const { result } = renderHook(() => useStoryEntityCompletion({ projectId: 'p', entity: character,
    api: api({ list: () => history }), onApplied: async () => {} }));
  await act(() => result.current.generate());
  act(() => result.current.edit('motivation', '新建议的作者编辑'));
  await act(async () => resolve([{ ...draft, id: 'old', payload: { motivation: '旧历史', fieldStatus: {} } }]));
  assert.equal(result.current.values.motivation, '新建议的作者编辑');
});

test('discarding edits when closing restores saved completion values', async () => {
  const { result } = renderHook(() => useStoryEntityCompletion({ projectId: 'p', entity: character, api: api(), onApplied: async () => {} }));
  await act(() => result.current.generate());
  act(() => result.current.edit('motivation', '要放弃的编辑'));
  mock.method(window, 'confirm', () => true);
  act(() => { result.current.close(); result.current.open(); });
  assert.equal(result.current.values.motivation, '找回自己的名字');
});

test('completion adopted before refresh failure cannot be adopted twice', async () => {
  const apply = mock.fn(async () => draft);
  const { result } = renderHook(() => useStoryEntityCompletion({ projectId: 'p', entity: character, api: api({ apply }),
    onApplied: async () => { throw new Error('refresh'); } }));
  await act(() => result.current.generate());
  await act(() => result.current.apply());
  assert.match(result.current.error ?? '', /已采用/);
  await act(() => result.current.apply());
  assert.equal(apply.mock.callCount(), 1);
});

test('location completion uses location draft scope and preserves unrelated fields', async () => {
  const locationDraft = { ...draft, targetType: 'story_location', targetId: 'l1',
    payload: { environment: '北风带来盐雾', fieldStatus: {} },
    generationMetadata: { mode: 'complete', fieldKeys: ['environment'], baselineUpdatedAt: 'baseline' } };
  const generate = mock.fn(async () => [locationDraft]);
  const list = mock.fn(async () => []);
  const update = mock.fn(async () => locationDraft);
  const apply = mock.fn(async () => locationDraft);
  const location = { ...character, id: 'l1', name: '望潮塔', fields: { name: '望潮塔', climate: '寒冷', environment: null } };
  const { result } = renderHook(() => useStoryEntityCompletion({ projectId: 'p', entity: location, kind: 'locations',
    api: api({ generate, list, update, apply }), onApplied: async () => {} }));
  await act(() => result.current.generate());
  assert.equal(generate.mock.calls[0].arguments[1].kind, 'locations');
  assert.equal(list.mock.calls[0].arguments[1].targetType, 'story_location');
  act(() => result.current.edit('environment', '作者修订环境'));
  await act(() => result.current.apply());
  assert.deepEqual(update.mock.calls[0].arguments[2], { payload: { environment: '作者修订环境', fieldStatus: {} } });
  assert.equal(location.fields.climate, '寒冷');
  assert.equal(apply.mock.callCount(), 1);
});

const newKinds = ['factions', 'species', 'world_rules', 'abilities', 'story_items'] as const;
for (const kind of newKinds) {
  const spec = storyEntityRegistry[kind];
  const entity: EntityRecord = { id: `${kind}-1`, name: '原档案', updatedAt: 'baseline',
    fields: { [spec.nameField]: '原档案', summary: null, canonStatus: 'confirmed', importance: 8 } };
  const suggestion: GeneratedDraft = { ...draft, targetId: entity.id, targetType: spec.targetType,
    payload: { summary: '补全概述', evidence: '草稿证据' },
    generationMetadata: { mode: 'complete', fieldKeys: ['summary', 'description', 'aliases', 'canonStatus'], baselineUpdatedAt: 'baseline' } };
  test(`${kind} completion uses real scope, partial fields, feedback and save-before-apply`, async () => {
    const events: string[] = [];
    const generate = mock.fn(async () => { events.push('generate'); return [suggestion]; });
    const list = mock.fn(async () => []);
    const update = mock.fn(async () => { events.push('save'); return suggestion; });
    const apply = mock.fn(async () => { events.push('apply'); return suggestion; });
    const refreshed = mock.fn(async () => { events.push('refresh'); });
    const { result } = renderHook(() => useStoryEntityCompletion({ projectId: 'p', entity, kind,
      api: api({ generate, list, update, apply }), onApplied: refreshed }));
    await act(() => result.current.generate());
    assert.deepEqual(list.mock.calls[0].arguments, ['p', { targetId: entity.id, targetType: spec.targetType, status: 'pending' }]);
    assert.equal(generate.mock.calls[0].arguments[1].kind, kind);
    assert.deepEqual(generate.mock.calls[0].arguments[1].targetIds, [entity.id]);
    assert.deepEqual(result.current.fields.map(field => field.key), ['summary']);
    assert.deepEqual(result.current.issues, []);
    act(() => { result.current.edit('summary', '作者概述'); result.current.edit('canonStatus', 'confirmed'); });
    assert.equal(result.current.values.canonStatus, undefined);
    act(() => result.current.setInstruction('保留作者概述，收紧措辞'));
    mock.method(window, 'confirm', () => true);
    await act(() => result.current.generate());
    assert.equal(generate.mock.calls[1].arguments[1].feedback, '保留作者概述，收紧措辞');
    assert.deepEqual(generate.mock.calls[1].arguments[1].sourceDraftIds, [suggestion.id]);
    assert.deepEqual(events, ['generate', 'save', 'generate']);
    await act(() => result.current.apply());
    await act(() => result.current.apply());
    assert.deepEqual(events.slice(-3), ['save', 'apply', 'refresh']);
    assert.equal(apply.mock.callCount(), 1);
    assert.equal(entity.fields.canonStatus, 'confirmed');
    assert.equal(entity.fields.importance, 8);
  });
  test(`${kind} baseline changes and failed regeneration retain edited pending draft`, async () => {
    const generate = mock.fn(async () => [suggestion]);
    const apply = mock.fn(async () => suggestion);
    const dependency = api({ generate, apply });
    const { result, rerender } = renderHook((props) => useStoryEntityCompletion(props), {
      initialProps: { projectId: 'p', entity, kind, api: dependency, onApplied: async () => {} },
    });
    await act(() => result.current.generate());
    act(() => result.current.edit('summary', '保留编辑'));
    mock.method(window, 'confirm', () => false);
    await act(() => result.current.generate());
    assert.equal(generate.mock.callCount(), 1);
    mock.method(window, 'confirm', () => true);
    generate.mock.mockImplementation(async () => { throw new Error('生成失败'); });
    await act(() => result.current.generate());
    assert.equal(result.current.values.summary, '保留编辑');
    assert.equal(result.current.draft?.id, suggestion.id);
    rerender({ projectId: 'p', entity: { ...entity, updatedAt: 'changed' }, kind, api: dependency, onApplied: async () => {} });
    await act(() => result.current.apply());
    assert.equal(apply.mock.callCount(), 0);
    assert.match(result.current.error ?? '', /已修改/);
  });
  test(`${kind} ignores wrong history scopes and late history, generation across project/entity changes`, async () => {
    let resolveHistory!: (items: GeneratedDraft[]) => void;
    let resolveGeneration!: (items: GeneratedDraft[]) => void;
    const history = new Promise<GeneratedDraft[]>(resolve => { resolveHistory = resolve; });
    const generation = new Promise<GeneratedDraft[]>(resolve => { resolveGeneration = resolve; });
    const dependency = api({ list: async projectId => projectId === 'p' ? history : [
      { ...suggestion, targetId: 'wrong' }, { ...suggestion, targetType: 'story_character' }, { ...suggestion, status: 'applied' },
    ].map(item => ({ ...item, projectId })), generate: () => generation });
    const { result, rerender } = renderHook((props: { projectId: string; entity: EntityRecord; kind: StoryEntityKind }) =>
      useStoryEntityCompletion({ ...props, api: dependency, onApplied: async () => {} }), { initialProps: { projectId: 'p', entity, kind } });
    act(() => { void result.current.generate(); });
    rerender({ projectId: 'other', entity, kind });
    await act(async () => { resolveHistory([suggestion]); resolveGeneration([suggestion]); });
    assert.equal(result.current.draft, undefined);
    assert.deepEqual(result.current.values, {});
    rerender({ projectId: 'other', entity: { ...entity, id: 'different' }, kind });
    await waitFor(() => assert.equal(result.current.busy, undefined));
    assert.equal(result.current.draft, undefined);
  });
  test(`${kind} delayed entity response and history cannot replace another entity or edited draft`, async () => {
    let resolve!: (items: GeneratedDraft[]) => void;
    const late = new Promise<GeneratedDraft[]>(done => { resolve = done; });
    const dependency = api({ list: () => late, generate: async () => [suggestion] });
    const { result, rerender } = renderHook((props: { entity: EntityRecord }) =>
      useStoryEntityCompletion({ projectId: 'p', kind, ...props, api: dependency, onApplied: async () => {} }), { initialProps: { entity } });
    await act(() => result.current.generate());
    act(() => result.current.edit('summary', '迟到历史之前编辑'));
    await act(async () => resolve([{ ...suggestion, payload: { summary: '旧稿' } }]));
    assert.equal(result.current.values.summary, '迟到历史之前编辑');
    rerender({ entity: { ...entity, id: 'another-entity' } });
    await act(async () => {});
    assert.equal(result.current.draft, undefined);
    assert.deepEqual(result.current.values, {});
  });
  test(`${kind} failed owner refresh after apply cannot apply again`, async () => {
    const apply = mock.fn(async () => suggestion);
    const { result } = renderHook(() => useStoryEntityCompletion({ projectId: 'p', entity, kind,
      api: api({ generate: async () => [suggestion], apply }), onApplied: async () => { throw new Error('refresh'); } }));
    await act(() => result.current.generate());
    await act(() => result.current.apply());
    assert.match(result.current.error ?? '', /已采用/);
    await act(() => result.current.apply());
    assert.equal(apply.mock.callCount(), 1);
  });
  test(`${kind} late generation for another entity cannot adopt or clear current history`, async () => {
    let resolve!: (items: GeneratedDraft[]) => void;
    const generation = new Promise<GeneratedDraft[]>(done => { resolve = done; });
    const nextEntity = { ...entity, id: 'next-entity' };
    const nextDraft = { ...suggestion, id: 'next-draft', targetId: nextEntity.id, payload: { summary: '当前待审' } };
    const dependency = api({ list: async (_projectId, query) => query.targetId === nextEntity.id ? [nextDraft] : [],
      generate: () => generation });
    const { result, rerender } = renderHook((props: { entity: EntityRecord }) =>
      useStoryEntityCompletion({ projectId: 'p', kind, ...props, api: dependency, onApplied: async () => {} }), { initialProps: { entity } });
    act(() => { void result.current.generate(); });
    rerender({ entity: nextEntity });
    await waitFor(() => assert.equal(result.current.draft?.id, nextDraft.id));
    act(() => result.current.edit('summary', '当前作者修改'));
    await act(async () => resolve([suggestion]));
    assert.equal(result.current.draft?.id, nextDraft.id);
    assert.equal(result.current.values.summary, '当前作者修改');
    assert.equal(result.current.busy, undefined);
  });
}

test('completion checks latest blocking state after save and keeps generated pending during manual editing', async () => {
  const entity: EntityRecord = { ...character, id: 'species', fields: { name: '物种', summary: null } };
  const suggestion = { ...draft, targetId: entity.id, targetType: 'story_species', payload: { summary: '新概述' },
    generationMetadata: { mode: 'complete', fieldKeys: ['summary'], baselineUpdatedAt: 'baseline' } };
  let resolveSave!: (value: GeneratedDraft) => void;
  let resolveGenerate!: (value: GeneratedDraft[]) => void;
  const dependency = api({ generate: () => new Promise(resolve => { resolveGenerate = resolve; }),
    update: () => new Promise(resolve => { resolveSave = resolve; }), apply: mock.fn(async () => suggestion) });
  const { result, rerender } = renderHook(({ disabled, entity }: { disabled: boolean; entity: EntityRecord }) =>
    useStoryEntityCompletion({ projectId: 'p', kind: 'species', entity, disabled, api: dependency, onApplied: async () => {} }),
  { initialProps: { disabled: false, entity } });
  act(() => { void result.current.generate(); });
  rerender({ disabled: true, entity });
  await act(async () => resolveGenerate([suggestion]));
  assert.equal(result.current.draft?.id, suggestion.id);
  await act(() => result.current.apply());
  assert.equal(result.current.values.summary, '新概述');
  rerender({ disabled: false, entity });
  act(() => { void result.current.apply(); });
  rerender({ disabled: false, entity: { ...entity, updatedAt: 'changed' } });
  await act(async () => resolveSave(suggestion));
  assert.match(result.current.error ?? '', /已修改/);
  assert.equal(result.current.draft?.id, suggestion.id);
  assert.equal(result.current.values.summary, '新概述');
  assert.equal((dependency.apply as ReturnType<typeof mock.fn>).mock.callCount(), 0);
});
