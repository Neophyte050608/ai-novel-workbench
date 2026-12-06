import './setupDom.ts';
import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useStoryPreparation, preparationApi, type PreparationApi } from '../src/features/story-preparation/useStoryPreparation';
import { defaultCount } from '../src/features/story-preparation/storyPreparationModel';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';
import type { Character } from '../src/features/entities/types';

afterEach(() => { cleanup(); mock.restoreAll(); });

function fixture() {
  const now = '2026-12-04T00:00:00Z';
  let drafts: GeneratedDraft[] = [
    { id: 'c1', projectId: 'p1', targetType: 'story_character', draftType: 'story_entities', sourceTaskId: 'round1', status: 'pending', payload: { key: 'key1', name: '林砚' }, createdAt: now, updatedAt: now },
    { id: 'c2', projectId: 'p1', targetType: 'story_character', draftType: 'story_entities', sourceTaskId: 'round1', status: 'pending', payload: { key: 'key2', name: '周渡' }, createdAt: now, updatedAt: now },
    { id: 'r1', projectId: 'p1', targetType: 'story_relationship', draftType: 'story_entities', sourceTaskId: 'round1', status: 'pending', payload: { sourceKey: 'key1', targetKey: 'key2', relationType: '对手' }, createdAt: now, updatedAt: now },
  ];
  const characters: Character[] = [];
  const applied: string[] = [];
  let failSecond = false;
  const api: PreparationApi = {
    ...preparationApi,
    listAiDrafts: async () => [...drafts],
    listCharacters: async () => [...characters],
    listLocations: async () => [],
    updateAiDraft: async (_project, id, input) => {
      const draft = drafts.find((item) => item.id === id)!;
      const updated = { ...draft, payload: input.payload ?? draft.payload, generationMetadata: { review: input.review } };
      drafts = drafts.map((item) => item.id === id ? updated : item);
      return updated;
    },
    applyAiDraft: async (_project, id, input) => {
      if (failSecond && id === 'c2') throw new Error('temporary failure');
      applied.push(id);
      const draft = drafts.find((item) => item.id === id)!;
      const targetId = `saved-${id}`;
      if (id === 'r1') assert.deepEqual(input?.endpointMap, { 'saved-c1': 'saved-c1', key1: 'saved-c1', key2: 'saved-c2' });
      else characters.push({ id: targetId, projectId: 'p1', name: id, importance: 0, canonStatus: 'confirmed', createdAt: now, updatedAt: now });
      const updated = { ...draft, status: 'applied', appliedTargetId: targetId };
      drafts = drafts.map((item) => item.id === id ? updated : item);
      return updated;
    },
  };
  return { api, applied, fail: (value: boolean) => { failSecond = value; } };
}

test('defaults supplement confirmed records and quick entry requests one', () => {
  assert.equal(defaultCount('characters', 0), 5);
  assert.equal(defaultCount('characters', 2), 3);
  assert.equal(defaultCount('characters', 8), 1);
  assert.equal(defaultCount('locations', 2), 1);
  assert.equal(defaultCount('locations', 0, true), 1);
});

test('cast defaults select missing core roles and extra count is independent', async () => {
  const { api } = fixture();
  const now = '2026-12-05T00:00:00Z';
  const original = api.listAiDrafts;
  api.listAiDrafts = async (id) => [{
    id: 'cast1', projectId: 'p1', targetType: 'story_cast', draftType: 'story_entities', status: 'pending',
    payload: { cast: [
      { key: 'r1', name: '砾', aliases: [], roleType: 'protagonist', evidence: '砾' },
      { key: 'r2', name: '小七', aliases: ['昴宿七号'], roleType: 'supporting', evidence: '小七' },
      { key: 'r3', name: '林砚', aliases: [], roleType: 'supporting', pendingDraftId: 'c1', evidence: '林砚' },
    ] }, createdAt: now, updatedAt: now,
  }, ...await original(id)];
  let generated: any;
  api.generateStoryEntities = async (_id, input) => { generated = input; return []; };
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.cast.length, 3));
  assert.deepEqual(hook.result.current.selectedCastKeys, ['r1', 'r2']);
  assert.equal(hook.result.current.newCount, 2);
  await act(() => hook.result.current.generate());
  assert.equal(generated.mode, 'prepare');
  assert.equal(generated.castDraftId, 'cast1');
  assert.deepEqual(generated.selectedCastKeys, ['r1', 'r2']);
  assert.equal(generated.newCount, 2);
});

test('unselected character defers its relationship and partial apply can be retried', async () => {
  const { api, applied } = fixture();
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  act(() => hook.result.current.selectDraft('c2', false));
  assert.deepEqual(hook.result.current.selected.map((draft) => draft.id), ['c1']);
  await act(() => hook.result.current.applySelected());
  assert.deepEqual(applied, ['c1']);
  act(() => hook.result.current.selectDraft('c2', true));
  await act(() => hook.result.current.applySelected());
  assert.deepEqual(applied, ['c1', 'c2', 'r1']);
});

test('failed batch keeps completed adoption and retries only pending drafts', async () => {
  const { api, applied, fail } = fixture();
  fail(true);
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  await act(() => hook.result.current.applySelected());
  assert.match(hook.result.current.error, /已采用 1 项/);
  assert.deepEqual(applied, ['c1']);
  fail(false);
  await act(() => hook.result.current.applySelected());
  assert.deepEqual(applied, ['c1', 'c2', 'r1']);
});

test('edited payload and selection are restored from saved review', async () => {
  const { api } = fixture();
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  act(() => {
    hook.result.current.changeField('c1', { key: 'motivation', label: '动机' }, '查明父亲下落');
    hook.result.current.selectDraft('c2', false);
  });
  await act(() => hook.result.current.save());
  hook.unmount();
  const resumed = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(resumed.result.current.loading, false));
  assert.equal(resumed.result.current.reviews.c1.payload.motivation, '查明父亲下落');
  assert.equal(resumed.result.current.reviews.c2.selected, false);
});

test('generation failures preserve requirements and pending suggestions', async () => {
  const { api } = fixture();
  api.generateStoryEntities = async () => { throw new Error('generation failed'); };
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  act(() => hook.result.current.setInstruction('重点构思主角的阻力'));
  await act(() => hook.result.current.generate());
  assert.equal(hook.result.current.instruction, '重点构思主角的阻力');
  assert.equal(hook.result.current.pendingDrafts.length, 3);
  assert.match(hook.result.current.error, /generation failed/);
});

test('leaving during adoption stops subsequent writes and refreshes', async () => {
  const { api, applied } = fixture();
  let resolve!: (draft: GeneratedDraft) => void;
  api.applyAiDraft = async (_project, id) => {
    applied.push(id);
    return new Promise((done) => { resolve = done; });
  };
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  let pending!: Promise<void>;
  act(() => { pending = hook.result.current.applySelected(); });
  await waitFor(() => assert.deepEqual(applied, ['c1']));
  hook.unmount();
  await act(async () => {
    resolve({ id: 'c1', projectId: 'p1', status: 'applied', targetType: 'story_character', draftType: 'story_entities', payload: {}, appliedTargetId: 'saved-c1', createdAt: '', updatedAt: '' });
    await pending;
  });
  assert.deepEqual(applied, ['c1']);
});

test('feedback can adjust relationships after every character has been adopted', async () => {
  const { api } = fixture();
  const drafts = await api.listAiDrafts('p1');
  api.listAiDrafts = async () => drafts.map((draft) => draft.targetType === 'story_character'
    ? { ...draft, status: 'applied', appliedTargetId: `saved-${draft.id}` } : draft);
  let input: any;
  api.generateStoryEntities = async (_project, request) => { input = request; return []; };
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  await act(() => hook.result.current.generate('说明两人的立场'));
  assert.equal(input.count, 0);
  assert.deepEqual(input.sourceDraftIds, ['r1']);
});

test('a live catalog becomes selectable after its originally mapped suggestion is discarded', async () => {
  const { api } = fixture();
  const now = '2026-12-05T00:00:00Z';
  api.listAiDrafts = async () => [{
    id: 'cast', projectId: 'p1', targetType: 'story_cast', draftType: 'story_entities', status: 'pending',
    payload: { cast: [{ key: 'r1', name: '砾', aliases: [], roleType: 'protagonist', evidence: '砾', pendingDraftId: 'discarded' }] },
    createdAt: now, updatedAt: now,
  }];
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.cast.length, 1));
  assert.deepEqual(hook.result.current.selectedCastKeys, ['r1']);
});

test('editing catalog identity updates selected keys and invalidates the old context preview', async () => {
  const { api } = fixture();
  const now = '2026-12-05T00:00:00Z';
  const catalog: GeneratedDraft = {
    id: 'cast', projectId: 'p1', targetType: 'story_cast', draftType: 'story_entities', status: 'pending',
    payload: { cast: [{ key: 'r1', name: '砾', aliases: [], roleType: 'protagonist', evidence: '砾' }] },
    createdAt: now, updatedAt: now,
  };
  api.listAiDrafts = async () => [catalog];
  api.listCharacters = async () => [{ id: 'existing', projectId: 'p1', name: '老铆', importance: 5, canonStatus: 'confirmed', createdAt: now, updatedAt: now }];
  api.updateAiDraft = async (_project, _id, request) => ({ ...catalog, payload: request.payload });
  api.previewStoryContext = async () => ({ sourceRefs: [], payload: {} });
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.selectedCastKeys.length, 1));
  await act(() => hook.result.current.preview());
  await act(() => hook.result.current.editCast('r1', { name: '老铆' }));
  assert.deepEqual(hook.result.current.selectedCastKeys, []);
  assert.equal(hook.result.current.context, undefined);
});

test('saving one preparation card preserves the other card edits and unsaved guard', async () => {
  const { api } = fixture();
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  act(() => {
    hook.result.current.changeField('c1', { key: 'motivation', label: '动机' }, '先查父亲');
    hook.result.current.changeField('c2', { key: 'motivation', label: '动机' }, '保留另一个动机');
  });
  await act(() => hook.result.current.saveDraft('c1'));
  assert.equal(hook.result.current.reviews.c2.payload.motivation, '保留另一个动机');
  assert.equal(hook.result.current.isDraftDirty('c1'), false);
  assert.equal(hook.result.current.isDraftDirty('c2'), true);
  const confirm = mock.method(window, 'confirm', () => false);
  act(() => hook.result.current.changeKind('locations'));
  assert.equal(confirm.mock.callCount(), 1);
  assert.equal(hook.result.current.kind, 'characters');
});

test('single card adoption defers unresolved relationship without adopting its other cards', async () => {
  const { api, applied } = fixture();
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  await act(() => hook.result.current.applyDraft('r1'));
  assert.deepEqual(applied, []);
  assert.match(hook.result.current.error, /关联人物/);
  await act(() => hook.result.current.applyDraft('c1'));
  assert.deepEqual(applied, ['c1']);
  assert.ok(hook.result.current.pendingDrafts.some(draft => draft.id === 'c2'));
});

test('discarding one preparation card never clears a different unsaved payload', async () => {
  const { api } = fixture();
  const discarded: string[] = [];
  api.discardAiDraft = async (_project, id) => {
    discarded.push(id);
    return { ...(await api.listAiDrafts('p1')).find(draft => draft.id === id)!, status: 'discarded' };
  };
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  act(() => hook.result.current.changeField('c2', { key: 'motivation', label: '动机' }, '尚未保存'));
  await act(() => hook.result.current.discardDraft('c1'));
  assert.deepEqual(discarded, ['c1']);
  assert.equal(hook.result.current.reviews.c2.payload.motivation, '尚未保存');
  assert.equal(hook.result.current.isDraftDirty('c2'), true);
});

test('existing relationship classification can be selected and adopted without new endpoint keys', async () => {
  const { api } = fixture();
  const draft = { ...(await api.listAiDrafts('p1'))[2], targetId: 'existing-relation',
    payload: { targetId: 'existing-relation', relationType: 'ally', label: '同行' },
    generationMetadata: { mode: 'classify' } };
  api.listAiDrafts = async () => [draft];
  const applied: string[] = [];
  api.applyAiDraft = async (_project, id) => { applied.push(id); return { ...draft, status: 'applied' }; };
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  assert.deepEqual(hook.result.current.selected.map(draft => draft.id), ['r1']);
  await act(() => hook.result.current.applySelected());
  assert.deepEqual(applied, ['r1']);
});

test('partial round discard retains dirty protection for the failed remaining card', async () => {
  const { api } = fixture();
  let drafts = await api.listAiDrafts('p1');
  api.listAiDrafts = async () => drafts;
  api.discardAiDraft = async (_project, id) => {
    if (id === 'c2') throw new Error('第二张丢弃失败');
    const discarded = { ...drafts.find(draft => draft.id === id)!, status: 'discarded' };
    drafts = drafts.map(draft => draft.id === id ? discarded : draft);
    return discarded;
  };
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  act(() => hook.result.current.changeField('c2', { key: 'motivation', label: '动机' }, '保留未保存动机'));
  await act(() => hook.result.current.discardRound());
  assert.equal(hook.result.current.isDraftDirty('c2'), true);
  assert.equal(hook.result.current.reviews.c2.payload.motivation, '保留未保存动机');
  assert.match(hook.result.current.error, /第二张丢弃失败/);
});

test('partial preparation save clears only successful cards and preserves failed edits', async () => {
  const { api } = fixture();
  const update = api.updateAiDraft;
  api.updateAiDraft = async (project, id, input) => {
    if (id === 'c2') throw new Error('第二张保存失败');
    return update(project, id, input);
  };
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  act(() => {
    hook.result.current.changeField('c1', { key: 'motivation', label: '动机' }, '先保存这张');
    hook.result.current.changeField('c2', { key: 'motivation', label: '动机' }, '失败仍需保留');
  });
  await act(() => hook.result.current.save());
  assert.equal(hook.result.current.isDraftDirty('c1'), false);
  assert.equal(hook.result.current.isDraftDirty('c2'), true);
  assert.equal(hook.result.current.reviews.c2.payload.motivation, '失败仍需保留');
  assert.match(hook.result.current.error, /第二张保存失败/);
});

test('single preparation adoption refresh preserves another card unsaved input', async () => {
  const { api, applied } = fixture();
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  act(() => hook.result.current.changeField('c2', { key: 'motivation', label: '动机' }, '另一张仍在执笔'));
  await act(() => hook.result.current.applyDraft('c1'));
  assert.deepEqual(applied, ['c1']);
  assert.equal(hook.result.current.reviews.c2.payload.motivation, '另一张仍在执笔');
  assert.equal(hook.result.current.isDraftDirty('c2'), true);
});
