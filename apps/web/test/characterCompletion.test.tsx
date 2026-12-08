import './setupDom.ts';
import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { act, cleanup, renderHook } from '@testing-library/react';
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
