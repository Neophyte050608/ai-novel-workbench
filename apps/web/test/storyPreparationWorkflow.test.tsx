import './setupDom.ts';
import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { useStoryPreparation, preparationApi, type PreparationApi } from '../src/features/story-preparation/useStoryPreparation';
import { defaultCount } from '../src/features/story-preparation/storyPreparationModel';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';
import type { Character } from '../src/features/entities/types';
import { storyEntityKinds, storyEntityRegistry } from '@ai-novel/shared-types';
import { commitNovelLocation, readUrlLocation, readStoredLocation } from '../src/shared/navigation/workspaceLocation';
import type { Project } from '../src/features/projects/types';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@douyinfe/semi-illustrations') return {
      url: 'data:text/javascript,export const IllustrationNoContent=()=>null,IllustrationNoContentDark=()=>null;', shortCircuit: true,
    };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    if (/\.(png|jpg|webp)$/.test(url)) return { format: 'module', source: 'export default "test-image"', shortCircuit: true };
    if (url.startsWith('file:') && /\.(js|cjs)$/.test(url)) {
      const source = readFileSync(new URL(url), 'utf8').replace(/import \{.*?\} from 'date-fns-tz';/,
        "import tz from 'date-fns-tz'; const { toDate, format: dateFnsFormat, utcToZonedTime: dateFnsUtcToZonedTime, zonedTimeToUtc: dateFnsZonedTimeToUtc } = tz;");
      return { format: /(^|\n)\s*(?:import\s|export\s)/.test(source) ? 'module' : 'commonjs', source, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
Object.assign(globalThis, { React, requestAnimationFrame: (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0), cancelAnimationFrame: clearTimeout });
Object.assign(globalThis, { ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } });
window.requestAnimationFrame = globalThis.requestAnimationFrame;
window.cancelAnimationFrame = globalThis.cancelAnimationFrame;
const originalCanvas = window.HTMLCanvasElement.prototype.getContext;
window.HTMLCanvasElement.prototype.getContext = (() => ({ fillRect() {}, clearRect() {}, measureText: () => ({ width: 0 }) })) as unknown as typeof originalCanvas;
const { StoryPreparationWorkspace } = await import('../src/features/story-preparation/StoryPreparationWorkspace');
window.HTMLCanvasElement.prototype.getContext = originalCanvas;
afterEach(() => { cleanup(); mock.restoreAll(); window.localStorage.clear(); });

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

test('seven preparation kinds round trip URL and storage with unknown kinds omitted', () => {
  for (const kind of storyEntityKinds) {
    commitNovelLocation({ projectId: 'p1', section: 'preparation', preparationKind: kind });
    assert.equal(readUrlLocation().preparationKind, kind);
    assert.equal(readStoredLocation().preparationKind, kind);
  }
  window.history.replaceState(null, '', '?section=preparation&preparationKind=worldRules');
  assert.equal(readUrlLocation().preparationKind, undefined);
  window.localStorage.clear();
});

for (const kind of storyEntityKinds.slice(2)) {
  test(`${kind} initial generation, preview, reviewed feedback and batch adoption stay scoped`, async () => {
    const { api } = fixture();
    const spec = storyEntityRegistry[kind];
    let drafts: GeneratedDraft[] = ['a', 'b'].map(id => ({
      id, projectId: 'p1', targetType: spec.targetType, draftType: 'story_entities',
      sourceTaskId: 'world-round', sourceAttemptId: 'world-attempt', status: 'pending',
      payload: { [spec.nameField]: id, summary: '原稿' },
      generationMetadata: { kind, mode: 'add', sourceRefs: [{ type: 'project', id: 'p1' }] },
      createdAt: '2026-12-13T00:00:00Z', updatedAt: '2026-12-13T00:00:00Z',
    }));
    api.listAiDrafts = async () => drafts;
    const writes: string[] = [];
    const inputs: any[] = [];
    api.generateStoryEntities = async (_project, input) => { inputs.push(input); return []; };
    api.previewStoryContext = async (_project, input) => { inputs.push(input); return { sourceRefs: [], payload: {} }; };
    api.updateAiDraft = async (_project, id, input) => {
      writes.push(`review:${id}`);
      const updated = { ...drafts.find(item => item.id === id)!, payload: input.payload,
        generationMetadata: { ...drafts.find(item => item.id === id)!.generationMetadata, review: input.review } };
      drafts = drafts.map(item => item.id === id ? updated : item); return updated;
    };
    let fail = true;
    api.applyAiDraft = async (project, id) => {
      assert.equal(project, 'p1'); writes.push(`apply:${id}`);
      if (fail && id === 'b') throw new Error('one failed');
      const updated = { ...drafts.find(item => item.id === id)!, status: 'applied', appliedTargetId: `saved-${id}` };
      drafts = drafts.map(item => item.id === id ? updated : item); return updated;
    };
    const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', initialKind: kind, api }));
    await waitFor(() => assert.equal(hook.result.current.loading, false));
    assert.equal(hook.result.current.counts[kind], 3);
    assert.equal(hook.result.current.pendingDrafts.length, 2);
    act(() => { hook.result.current.setInstruction('这一类构思'); hook.result.current.toggleReference('a'); });
    await act(() => hook.result.current.preview());
    assert.equal(inputs.at(-1).kind, kind); assert.equal(inputs.at(-1).mode, 'add');
    act(() => hook.result.current.changeField('a', { key: spec.nameField, label: '标题' }, '作者修订'));
    await act(() => hook.result.current.generate('增加代价'));
    assert.equal(inputs.at(-1).count, 2);
    assert.deepEqual(inputs.at(-1).sourceDraftIds, ['a', 'b']);
    assert.equal(drafts[0].payload[spec.nameField], '作者修订');
    assert.equal(drafts[0].sourceAttemptId, 'world-attempt');
    await act(() => hook.result.current.applySelected());
    assert.deepEqual(writes.slice(-4), ['review:a', 'review:b', 'apply:a', 'apply:b']);
    assert.match(hook.result.current.error, /已采用 1 项/);
    assert.deepEqual(hook.result.current.pendingDrafts.map(item => item.id), ['b']);
    fail = false;
    await act(() => hook.result.current.applySelected());
    assert.equal(hook.result.current.pendingDrafts.length, 0);
    act(() => hook.result.current.changeKind('characters'));
    assert.equal(hook.result.current.instruction, '');
    assert.deepEqual(hook.result.current.selectedDraftIds, []);
    act(() => hook.result.current.changeKind(kind));
    assert.equal(hook.result.current.instruction, '这一类构思');
    assert.deepEqual(hook.result.current.selectedDraftIds, ['a']);
  });
}

function worldFixture(kind: typeof storyEntityKinds[number]) {
  const { api } = fixture();
  api.listAiDrafts = async () => [];
  api.listSpecies = async () => [];
  api.listWorldRules = async () => [];
  api.listAbilities = async () => [];
  api.listStoryItems = async () => [];
  api.listFactions = async () => [];
  const project = { id: 'p1', title: '七类小说' } as Project;
  return { api, project, kind };
}

test('Faction catalog reads every page, deduplicates IDs and supports the old array response', async () => {
  const { api } = worldFixture('factions');
  const queries: unknown[] = [];
  const row = (id: string) => ({ id, projectId: 'p1', name: id, canonStatus: 'draft', importance: 3, createdAt: '', updatedAt: '' });
  api.listFactions = async (_project, query) => {
    queries.push(query);
    return { items: query?.page === 1 ? Array.from({ length: 50 }, (_, i) => row(`f${i}`)) : [row('f49'), row('f50')],
      page: query?.page ?? 1, pageSize: 50, total: 51 };
  };
  const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', initialKind: 'factions', api }));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  await act(() => hook.result.current.loadCurrentEntities());
  assert.equal(hook.result.current.currentEntities.length, 51);
  assert.equal(hook.result.current.currentEntities.at(-1)?.id, 'f50');
  assert.deepEqual(queries, [{ page: 1, pageSize: 100 }, { page: 2, pageSize: 100 }]);
  api.listFactions = async () => [row('legacy')];
  await act(() => hook.result.current.loadCurrentEntities());
  assert.deepEqual(hook.result.current.currentEntities.map(item => item.id), ['legacy']);
});

for (const failure of ['empty', 'repeat', 'request'] as const) {
  test(`Faction ${failure} page rejects an incomplete catalog without looping`, async () => {
    const { api } = worldFixture('factions');
    let calls = 0;
    api.listFactions = async (_project, query) => {
      calls++;
      if (calls > 1 && failure === 'request') throw new Error('page failed');
      return { items: calls === 1 || failure === 'repeat' ? [{ id: 'f', projectId: 'p1', name: '宗门', canonStatus: 'draft', importance: 3, createdAt: '', updatedAt: '' }] : [],
        page: query?.page ?? 1, pageSize: 1, total: 3 };
    };
    const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', initialKind: 'factions', api }));
    await waitFor(() => assert.equal(hook.result.current.loading, false));
    await act(async () => assert.rejects(hook.result.current.loadCurrentEntities(), /分页|page failed/));
    assert.equal(calls, 2); assert.deepEqual(hook.result.current.currentEntities, []);
  });
}

test('late entity reads cannot cross project or category sessions', async () => {
  const { api } = worldFixture('factions');
  let resolve!: (value: any) => void;
  api.listFactions = async () => new Promise(done => { resolve = done; });
  const hook = renderHook(({ projectId }) => useStoryPreparation({ projectId, initialKind: 'factions', api }), { initialProps: { projectId: 'p1' } });
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  let read!: Promise<void>;
  act(() => { read = hook.result.current.loadCurrentEntities(); });
  act(() => hook.result.current.changeKind('species'));
  act(() => hook.result.current.changeKind('factions'));
  await act(async () => { resolve([{ id: 'old', projectId: 'p1', name: '旧势力' }]); await read; });
  assert.deepEqual(hook.result.current.currentEntities, []);
  act(() => { read = hook.result.current.loadCurrentEntities(); });
  hook.rerender({ projectId: 'p2' });
  await act(async () => { resolve([{ id: 'old', projectId: 'p1', name: '旧势力' }]); await read; });
  assert.deepEqual(hook.result.current.currentEntities, []);
});

for (const kind of storyEntityKinds.slice(2)) {
  test(`${kind} Workspace offers add, complete and extract with its real category and title`, async () => {
    const { api, project } = worldFixture(kind);
    const spec = storyEntityRegistry[kind];
    const row: any = { id: 'target', projectId: 'p1', [spec.nameField]: '当前资料', canonStatus: 'confirmed', importance: 3 };
    const archived = { ...row, id: 'archived', [spec.nameField]: '已封存', canonStatus: 'archived' };
    const loaders = { factions: 'listFactions', species: 'listSpecies', world_rules: 'listWorldRules', abilities: 'listAbilities', story_items: 'listStoryItems' } as const;
    api[loaders[kind as keyof typeof loaders]] = async () => [row, archived];
    if (kind === 'factions') api.listFactions = async (_project, query) => ({
      items: query?.page === 1 ? Array.from({ length: 50 }, (_, i) => ({ ...row, id: `first-${i}`, name: `第一页${i}` })) : [row, archived],
      page: query?.page ?? 1, pageSize: 50, total: 52,
    });
    const inputs: any[] = [];
    api.generateStoryEntities = async (_project, input) => { inputs.push(input); return []; };
    const fetch = mock.method(globalThis, 'fetch', async (url: any) => new Response(JSON.stringify(
      String(url).endsWith('/scenes') ? [] : [{ id: 'chapter', projectId: 'p1', title: '原文章节' }]), { status: 200 }));
    const ui = render(<StoryPreparationWorkspace project={project} initialKind={kind} api={api} onOpenDossier={() => undefined} />);
    await screen.findByRole('button', { name: `推演${kind === 'world_rules' ? '' : '关键'}${spec.label}` });
    assert.equal(screen.queryByRole('button', { name: '识别演员表' }), null);
    assert.equal(ui.container.querySelector('svg.preparation-sand-threads'), null);
    assert.equal(screen.getAllByRole('button', { name: /^切换/ }).length, 7);
    fireEvent.click(screen.getByRole('button', { name: `推演${kind === 'world_rules' ? '' : '关键'}${spec.label}` }));
    await waitFor(() => assert.equal(inputs.length, 1));
    await waitFor(() => assert.equal((screen.getByRole('button', { name: `切换${spec.label}` }) as HTMLButtonElement).disabled, false));
    assert.equal(inputs[0].kind, kind); assert.equal(inputs[0].mode, 'add');
    fireEvent.click(screen.getByRole('button', { name: '整理与轮次 ▴' }));
    const details = screen.getByText('整理已有资料与创作中新增资料').closest('details')!;
    details.open = true; fireEvent(details, new window.Event('toggle'));
    await waitFor(() => assert.equal(screen.getByRole('combobox', { name: '选择待补全资料' }).getAttribute('aria-disabled'), 'false'));
    fireEvent.click(screen.getByRole('combobox', { name: '选择待补全资料' }));
    await screen.findByText(/^当前资料 · 缺/);
    assert.equal(screen.queryByText(/^已封存 · 缺/), null);
    fireEvent.click(screen.getByText(/^当前资料 · 缺/));
    fireEvent.click(screen.getByRole('button', { name: '生成补全建议' }));
    await waitFor(() => assert.equal(inputs.length, 2));
    assert.equal(inputs[1].kind, kind); assert.equal(inputs[1].mode, 'complete');
    assert.deepEqual(inputs[1].targetIds, ['target']);
    fireEvent.click(screen.getByRole('button', { name: '选择规划或正文来源' }));
    await screen.findByLabelText('资料来源章节');
    fireEvent.click(screen.getByLabelText('资料来源章节')); fireEvent.click(await screen.findByText('原文章节'));
    await waitFor(() => assert.equal((screen.getByRole('button', { name: '提取新增资料建议' }) as HTMLButtonElement).disabled, false));
    fireEvent.click(screen.getByRole('button', { name: '提取新增资料建议' }));
    await waitFor(() => assert.equal(inputs.length, 3));
    assert.equal(inputs[2].kind, kind); assert.equal(inputs[2].mode, 'extract');
    assert.equal(inputs[2].chapterId, 'chapter'); assert.equal(inputs[2].sourceType, 'manuscript');
    fetch.mock.restore();
  });
}

test('WorldRule Workspace keeps title in cards and single line review without aliases', async () => {
  const { api, project } = worldFixture('world_rules');
  const item: GeneratedDraft = { id: 'rule', projectId: 'p1', targetType: 'story_world_rule', draftType: 'story_entities', status: 'pending',
    sourceTaskId: 'round', sourceAttemptId: 'attempt', payload: { title: '潮汐法则', content: '长文\n'.repeat(200) }, createdAt: '', updatedAt: '' };
  api.listAiDrafts = async () => [item];
  render(<StoryPreparationWorkspace project={project} initialKind="world_rules" api={api} onOpenDossier={() => undefined} />);
  fireEvent.click(await screen.findByRole('button', { name: '展卷细审 潮汐法则' }));
  const dialog = screen.getByRole('dialog');
  assert.ok(within(dialog).getByRole('heading', { name: '潮汐法则' }));
  fireEvent.click(within(dialog).getByRole('button', { name: '原地微调' }));
  assert.ok(within(dialog).getByLabelText('标题') instanceof window.HTMLInputElement);
  assert.equal(within(dialog).queryByLabelText('别名'), null);
  fireEvent.change(within(dialog).getByLabelText('标题'), { target: { value: '作者法则' } });
  fireEvent.click(within(dialog).getByRole('button', { name: '收卷' }));
  assert.ok(screen.getByText('这张灵稿有未保存修改。'));
  fireEvent.click(screen.getByRole('button', { name: '放弃修改' }));
  assert.ok(screen.getByRole('button', { name: '展卷细审 潮汐法则' }));
});

for (const kind of storyEntityKinds.slice(2)) {
  test(`${kind} stream recovery uses persisted category and preview key`, async () => {
    const { api, project } = worldFixture(kind);
    const spec = storyEntityRegistry[kind];
    let emit!: (event: any) => void;
    class Source {
      addEventListener(_name: string, listener: (event: any) => void) { emit = listener; }
      close() {}
    }
    const previous = globalThis.EventSource;
    Object.defineProperty(globalThis, 'EventSource', { configurable: true, value: Source });
    window.localStorage.setItem('ai-novel-workbench.preparation-stream:p1', 'persisted');
    try {
      const ui = render(<StoryPreparationWorkspace project={project} api={api} onOpenDossier={() => undefined} />);
      await waitFor(() => assert.ok(emit));
      act(() => emit({ data: JSON.stringify({ taskId: 'persisted', sequence: 1, status: 'pending', startedAt: '', text: '' }) }));
      act(() => emit({ data: JSON.stringify({ taskId: 'persisted', sequence: 2, status: 'running', startedAt: '',
        text: JSON.stringify({ [spec.payloadKey]: [{ [spec.nameField]: '恢复名称', summary: '恢复概述' }] }),
        input: { request: { kind, mode: 'add', instruction: '恢复构思', count: 4 },
          confirmed: { [spec.payloadKey]: [{ id: 'confirmed', [spec.nameField]: '本类确认资料', summary: '具体背景' }] } } }) }));
      assert.equal(screen.getByRole('button', { name: `切换${spec.label}` }).getAttribute('aria-pressed'), 'true');
      assert.ok(screen.getByRole('heading', { name: '恢复名称' }));
      assert.equal((screen.getByLabelText('构思要求') as HTMLInputElement).value, '恢复构思');
      assert.equal(ui.container.querySelector('svg.preparation-sand-threads'), null);
      assert.equal((screen.getByRole('button', { name: '切换人物' }) as HTMLButtonElement).disabled, true);
      assert.ok(screen.getByText('本类确认资料'));
    } finally { Object.defineProperty(globalThis, 'EventSource', { configurable: true, value: previous }); }
  });
}

test('seven Workspace switches retain category rounds and refuse dirty navigation', async () => {
  const { api, project } = worldFixture('characters');
  api.listAiDrafts = async () => storyEntityKinds.map(kind => ({ id: kind, projectId: 'p1', targetType: storyEntityRegistry[kind].targetType,
    draftType: 'story_entities', status: 'pending', payload: { [storyEntityRegistry[kind].nameField]: `${kind}名称` },
    sourceTaskId: `${kind}-round`, createdAt: '', updatedAt: '' }));
  const ui = render(<StoryPreparationWorkspace project={project} api={api} onOpenDossier={() => undefined} />);
  await screen.findByRole('button', { name: '展卷细审 characters名称' });
  for (const kind of storyEntityKinds) {
    fireEvent.click(screen.getByRole('button', { name: `切换${storyEntityRegistry[kind].label}` }));
    assert.ok(screen.getByRole('button', { name: `展卷细审 ${kind}名称` }));
    assert.equal(ui.container.querySelectorAll('[data-sandtable-id]').length, 1);
    if (kind !== 'characters') assert.equal(ui.container.querySelector('svg.preparation-sand-threads'), null);
  }
  fireEvent.click(screen.getByLabelText('选择 story_items名称'));
  const confirm = mock.method(window, 'confirm', () => false);
  fireEvent.click(screen.getByRole('button', { name: '切换势力' }));
  assert.equal(confirm.mock.callCount(), 1);
  assert.equal(screen.getByRole('button', { name: '切换道具' }).getAttribute('aria-pressed'), 'true');
});

for (const kind of storyEntityKinds.slice(2)) {
  test(`${kind} saved completion feedback retains target and source provenance`, async () => {
    const { api } = worldFixture(kind);
    const spec = storyEntityRegistry[kind];
    let draft: GeneratedDraft = { id: 'complete', projectId: 'p1', targetType: spec.targetType, targetId: 'entity',
      draftType: 'story_entities', status: 'pending', sourceTaskId: 'task', sourceAttemptId: 'attempt', textPreview: '原名称',
      payload: { summary: '建议' }, generationMetadata: { kind, mode: 'complete', fieldKeys: ['summary'], baselineUpdatedAt: '2026-12-13T00:00:00.000Z' }, createdAt: '', updatedAt: '' };
    api.listAiDrafts = async () => [draft];
    api.updateAiDraft = async (_project, _id, input) => {
      draft = { ...draft, payload: input.payload, generationMetadata: { ...draft.generationMetadata, review: input.review } }; return draft;
    };
    let request: any;
    api.generateStoryEntities = async (_project, input) => { request = input; return []; };
    const hook = renderHook(() => useStoryPreparation({ projectId: 'p1', initialKind: kind, api }));
    await waitFor(() => assert.equal(hook.result.current.loading, false));
    act(() => hook.result.current.changeField('complete', { key: 'summary', label: '概述' }, '作者审阅'));
    await act(() => hook.result.current.save());
    hook.unmount();
    const resumed = renderHook(() => useStoryPreparation({ projectId: 'p1', initialKind: kind, api }));
    await waitFor(() => assert.equal(resumed.result.current.loading, false));
    assert.equal(resumed.result.current.reviews.complete.payload.summary, '作者审阅');
    await act(() => resumed.result.current.generate('补明代价'));
    assert.equal(request.kind, kind); assert.equal(request.mode, 'complete');
    assert.deepEqual(request.targetIds, ['entity']); assert.deepEqual(request.sourceDraftIds, ['complete']);
    assert.equal(draft.sourceAttemptId, 'attempt');
    assert.equal(draft.generationMetadata?.baselineUpdatedAt, '2026-12-13T00:00:00.000Z');
  });
}

test('Faction single argument and empty query keep the original API URL', async () => {
  const urls: string[] = [];
  mock.method(globalThis, 'fetch', async (url: any) => {
    urls.push(String(url)); return new Response('[]', { status: 200 });
  });
  await preparationApi.listFactions('p1');
  await preparationApi.listFactions('p1', {});
  await preparationApi.listFactions('p1', { page: 2, pageSize: 100 });
  assert.deepEqual(urls, ['/api/projects/p1/factions', '/api/projects/p1/factions', '/api/projects/p1/factions?page=2&pageSize=100']);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

async function openConcurrentTools() {
  const { api, project } = worldFixture('factions');
  const directories: ReturnType<typeof deferred<any[]>>[] = [];
  api.listFactions = async () => {
    const read = deferred<any[]>(); directories.push(read); return read.promise;
  };
  const ui = render(<StoryPreparationWorkspace project={project} initialKind="factions" api={api} onOpenDossier={() => undefined} />);
  await screen.findByRole('button', { name: '推演关键势力' });
  fireEvent.click(screen.getByRole('button', { name: '整理与轮次 ▴' }));
  const details = screen.getByText('整理已有资料与创作中新增资料').closest('details')!;
  async function toggle(open: boolean) {
    act(() => { details.open = open; });
    // Native details toggle is queued; allow it to arrive without bypassing any disabled control.
    await act(async () => { await new Promise(done => setTimeout(done, 5)); });
  }
  await toggle(true);
  await waitFor(() => assert.equal(directories.length, 1));
  await toggle(false); await toggle(true);
  await waitFor(() => assert.equal(directories.length, 2));
  await act(async () => directories[1].resolve([]));
  return { ui, project, api, directories, toggle };
}

test('older directory completion cannot unlock a newer Workspace chapter read', async () => {
  const chapters = deferred<any[]>();
  let requests = 0;
  mock.method(globalThis, 'fetch', async () => {
    requests++; return new Response(JSON.stringify(await chapters.promise), { status: 200 });
  });
  const { directories } = await openConcurrentTools();
  const button = screen.getByRole('button', { name: '选择规划或正文来源' }) as HTMLButtonElement;
  assert.equal(button.disabled, false);
  fireEvent.click(button);
  await waitFor(() => assert.equal(requests, 1));
  await act(async () => directories[0].resolve([]));
  assert.equal(button.disabled, true, 'the older directory must not unlock the pending chapter request');
  await act(async () => chapters.resolve([{ id: 'current', title: '当前章节' }]));
  assert.equal(button.disabled, false);
  fireEvent.click(screen.getByRole('combobox', { name: '资料来源章节' }));
  assert.ok(await screen.findByText('当前章节'));
});

test('Workspace source options preserve the latest normal read after directory responses arrive out of order', async () => {
  const reads: ReturnType<typeof deferred<any[]>>[] = [];
  mock.method(globalThis, 'fetch', async () => {
    const read = deferred<any[]>(); reads.push(read);
    return new Response(JSON.stringify(await read.promise), { status: 200 });
  });
  const { directories } = await openConcurrentTools();
  const button = screen.getByRole('button', { name: '选择规划或正文来源' }) as HTMLButtonElement;
  fireEvent.click(button);
  await waitFor(() => assert.equal(reads.length, 1));
  await act(async () => directories[0].resolve([]));
  assert.equal(button.disabled, true, 'a second normal source read must remain unavailable');
  assert.equal(reads.length, 1);
  await act(async () => reads[0].resolve([{ id: 'old', title: '旧来源' }]));
  assert.equal(button.disabled, false);
  fireEvent.click(button);
  await waitFor(() => assert.equal(reads.length, 2));
  await act(async () => reads[1].resolve([{ id: 'new', title: '最新来源' }]));
  fireEvent.click(screen.getByRole('combobox', { name: '资料来源章节' }));
  assert.ok(await screen.findByText('最新来源'));
  assert.equal(screen.queryByText('旧来源'), null);
});

test('directory toggles during a chapter read keep its busy ownership and still publish the chapter result', async () => {
  const chapters = deferred<any[]>();
  mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(await chapters.promise), { status: 200 }));
  const { directories, toggle } = await openConcurrentTools();
  const button = screen.getByRole('button', { name: '选择规划或正文来源' }) as HTMLButtonElement;
  fireEvent.click(button);
  await toggle(false); await toggle(true);
  await waitFor(() => assert.equal(directories.length, 3));
  await act(async () => directories[2].resolve([]));
  assert.equal(button.disabled, true, 'completing a different intent must not unlock chapters');
  await act(async () => chapters.resolve([{ id: 'chapter', title: '有效章节' }]));
  assert.equal(button.disabled, false);
  fireEvent.click(screen.getByRole('combobox', { name: '资料来源章节' }));
  assert.ok(await screen.findByText('有效章节'));
  await act(async () => directories[0].resolve([]));
});

test('chapter completion does not clear a newer directory read or leave tools busy after both finish', async () => {
  const chapters = deferred<any[]>();
  mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(await chapters.promise), { status: 200 }));
  const { directories, toggle } = await openConcurrentTools();
  const button = screen.getByRole('button', { name: '选择规划或正文来源' }) as HTMLButtonElement;
  fireEvent.click(button);
  await toggle(false); await toggle(true);
  await waitFor(() => assert.equal(directories.length, 3));
  await act(async () => chapters.resolve([{ id: 'chapter', title: '已读章节' }]));
  assert.equal(button.disabled, true);
  await act(async () => directories[2].resolve([]));
  assert.equal(button.disabled, false);
  fireEvent.click(screen.getByRole('combobox', { name: '资料来源章节' }));
  assert.ok(await screen.findByText('已读章节'));
  await act(async () => directories[0].reject(new Error('旧目录迟到错误')));
  assert.equal(screen.queryByRole('alert'), null);
  assert.equal(button.disabled, false);
});

test('older directory response cannot unlock scene loading or replace the selected chapter scene options', async () => {
  const scenes = deferred<any[]>();
  const urls: string[] = [];
  mock.method(globalThis, 'fetch', async (url: any) => {
    urls.push(String(url));
    return new Response(JSON.stringify(String(url).endsWith('/scenes') ? await scenes.promise
      : [{ id: 'chapter', title: '来源章节' }]), { status: 200 });
  });
  const { directories, toggle } = await openConcurrentTools();
  fireEvent.click(screen.getByRole('button', { name: '选择规划或正文来源' }));
  const chapters = await screen.findByRole('combobox', { name: '资料来源章节' });
  fireEvent.click(chapters); fireEvent.click(await screen.findByText('来源章节'));
  await waitFor(() => assert.equal(urls.length, 2));
  await act(async () => directories[0].resolve([]));
  assert.equal(chapters.getAttribute('aria-disabled'), 'true');
  await toggle(false); await toggle(true);
  await waitFor(() => assert.equal(directories.length, 3));
  await act(async () => directories[2].resolve([]));
  assert.equal(chapters.getAttribute('aria-disabled'), 'true');
  await act(async () => scenes.resolve([{ id: 'scene', title: '当前场景' }]));
  assert.equal(chapters.getAttribute('aria-disabled'), 'false');
  fireEvent.click(screen.getByRole('combobox', { name: '资料来源场景' }));
  assert.ok(await screen.findByText('当前场景'));
  assert.match(urls[1], /\/chapters\/chapter\/scenes$/);
});

test('chapter and scene responses from a previous Workspace project cannot overwrite the new source options', async () => {
  const { api, project } = worldFixture('factions');
  const oldChapters = deferred<any[]>();
  const oldScenes = deferred<any[]>();
  let chapterCalls = 0;
  mock.method(globalThis, 'fetch', async (url: any) => {
    const path = String(url);
    if (path.includes('/p2/')) return new Response(JSON.stringify(path.endsWith('/scenes')
      ? [{ id: 'new-scene', title: '新项目场景' }] : [{ id: 'new-chapter', title: '新项目章节' }]), { status: 200 });
    if (path.endsWith('/scenes')) return new Response(JSON.stringify(await oldScenes.promise), { status: 200 });
    chapterCalls++;
    return new Response(JSON.stringify(chapterCalls === 1 ? [{ id: 'old-chapter', title: '原项目章节' }]
      : await oldChapters.promise), { status: 200 });
  });
  const ui = render(<StoryPreparationWorkspace project={project} initialKind="factions" api={api} onOpenDossier={() => undefined} />);
  await screen.findByRole('button', { name: '推演关键势力' });
  fireEvent.click(screen.getByRole('button', { name: '整理与轮次 ▴' }));
  fireEvent.click(screen.getByRole('button', { name: '选择规划或正文来源' }));
  fireEvent.click(await screen.findByRole('combobox', { name: '资料来源章节' }));
  fireEvent.click(await screen.findByText('原项目章节'));
  ui.rerender(<StoryPreparationWorkspace project={{ ...project, id: 'p2' }} initialKind="factions" api={api} onOpenDossier={() => undefined} />);
  await screen.findByRole('button', { name: '推演关键势力' });
  fireEvent.click(screen.getByRole('button', { name: '选择规划或正文来源' }));
  fireEvent.click(await screen.findByRole('combobox', { name: '资料来源章节' }));
  fireEvent.click(await screen.findByText('新项目章节'));
  await waitFor(() => assert.equal(screen.getByRole('combobox', { name: '资料来源场景' }).getAttribute('aria-disabled'), 'false'));
  await act(async () => oldScenes.resolve([{ id: 'old-scene', title: '旧项目迟到场景' }]));
  fireEvent.click(screen.getByRole('combobox', { name: '资料来源场景' }));
  assert.ok(await screen.findByText('新项目场景'));
  assert.equal(screen.queryByText('旧项目迟到场景'), null);
  ui.rerender(<StoryPreparationWorkspace project={project} initialKind="factions" api={api} onOpenDossier={() => undefined} />);
  await screen.findByRole('button', { name: '推演关键势力' });
  fireEvent.click(screen.getByRole('button', { name: '选择规划或正文来源' }));
  await waitFor(() => assert.equal(chapterCalls, 2));
  ui.rerender(<StoryPreparationWorkspace project={{ ...project, id: 'p2' }} initialKind="factions" api={api} onOpenDossier={() => undefined} />);
  await screen.findByRole('button', { name: '推演关键势力' });
  fireEvent.click(screen.getByRole('button', { name: '选择规划或正文来源' }));
  await screen.findByRole('combobox', { name: '资料来源章节' });
  await act(async () => oldChapters.resolve([{ id: 'late', title: '旧项目迟到章节' }]));
  fireEvent.click(screen.getByRole('combobox', { name: '资料来源章节' }));
  assert.ok(await screen.findByText('新项目章节'));
  assert.equal(screen.queryByText('旧项目迟到章节'), null);
});

test('relationship reads keep busy across directory toggles and late category responses cannot repopulate tools', async () => {
  const { api, project } = worldFixture('characters');
  const reads: ReturnType<typeof deferred<any>>[] = [];
  mock.method(globalThis, 'fetch', async () => {
    const read = deferred<any>(); reads.push(read);
    return new Response(JSON.stringify(await read.promise), { status: 200 });
  });
  render(<StoryPreparationWorkspace project={project} api={api} onOpenDossier={() => undefined} />);
  await screen.findByRole('heading', { name: '为故事铺开群像与关系' });
  fireEvent.click(screen.getByRole('button', { name: '整理与轮次 ▴' }));
  const button = screen.getByRole('button', { name: '查看待分类人物关系' }) as HTMLButtonElement;
  fireEvent.click(button);
  await waitFor(() => assert.equal(reads.length, 1));
  const details = screen.getByText('整理已有资料与创作中新增资料').closest('details')!;
  act(() => { details.open = true; });
  await act(async () => { await new Promise(done => setTimeout(done, 5)); });
  assert.equal(button.disabled, true);
  await act(async () => reads[0].resolve({ items: [{ id: 'relation', projectId: 'p1', relationType: '未分类', label: '当前关系', canonStatus: 'draft' }],
    page: 1, pageSize: 100, total: 1 }));
  assert.equal(button.disabled, false);
  assert.ok(screen.getByText('当前关系'));
  fireEvent.click(button);
  await waitFor(() => assert.equal(reads.length, 2));
  fireEvent.click(screen.getByRole('button', { name: '切换势力' }));
  await act(async () => reads[1].resolve({ items: [{ id: 'old', projectId: 'p1', relationType: '未分类', label: '迟到关系' }],
    page: 1, pageSize: 100, total: 1 }));
  assert.equal(screen.queryByText('迟到关系'), null);
  fireEvent.click(screen.getByRole('button', { name: '切换人物' }));
  assert.equal(screen.queryByText('迟到关系'), null);
  fireEvent.click(screen.getByRole('button', { name: '查看待分类人物关系' }));
  await waitFor(() => assert.equal(reads.length, 3));
  await act(async () => reads[2].reject(new Error('关系读取失败')));
  assert.ok(screen.getByRole('alert'));
  assert.equal((screen.getByRole('button', { name: '查看待分类人物关系' }) as HTMLButtonElement).disabled, false);
});
