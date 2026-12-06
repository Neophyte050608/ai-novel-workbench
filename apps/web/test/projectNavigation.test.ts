import { requestWorkspaceDetailChange } from '../src/shared/navigation/workspaceNavigationEvents';
import './setupDom.ts';
import test, { afterEach } from 'node:test';
import { act, cleanup, renderHook } from '@testing-library/react';
import { mergeProjectLocation, type ProjectLocation } from '../src/features/projects/workspace/navigation.ts';
import { useProjectNavigation } from '../src/features/projects/workspace/useProjectNavigation.ts';
import assert from 'node:assert/strict';
import { readInitialNovelLocation, commitNovelLocation, updateNovelLocation } from '../src/shared/navigation/workspaceLocation.ts';

test('existing URL parameters take precedence over stored project navigation', (context) => {
  context.after(() => commitNovelLocation({ app: 'shelf', view: 'shelf', projectId: 'url-project' }));
  localStorage.clear();
  updateNovelLocation({ app: 'shelf', view: 'workspace', projectId: 'stored-project', section: 'info' });
  const stored = localStorage.getItem('ai-novel-workbench.location.v1');
  assert.ok(stored);
  const { projectId, section } = JSON.parse(stored);
  assert.deepEqual({ projectId, section }, { projectId: 'stored-project', section: 'info' });
  window.history.replaceState(null, '', '/?view=workspace&projectId=url-project&section=chapters');

  const location = readInitialNovelLocation();
  assert.equal(location.projectId, 'url-project');
  assert.equal(location.section, 'chapters');
});

const chapters: ProjectLocation = {
  app: 'shelf', view: 'workspace', projectId: 'p1', section: 'chapters',
  chapterId: 'c1', chapterTab: 'flow', sceneId: 's1', sceneTab: 'version',
};
const workspaceUrl = '/?view=workspace&projectId=p1&section=chapters&chapterId=c1';
const storageKey = 'ai-novel-workbench.location.v1';

afterEach(() => {
  cleanup();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

test('AI creation retains preparation entry on a new project and leaving drops its options', () => {
  const entered = mergeProjectLocation({ app: 'shelf', view: 'manual-create' }, {
    app: 'shelf', view: 'workspace', projectId: 'new', section: 'preparation', preparationFromAiCreate: true,
  });
  assert.equal(entered.preparationFromAiCreate, true);
  commitNovelLocation({ ...entered, preparationKind: 'locations', preparationQuickEntry: true });
  const restored = readInitialNovelLocation();
  assert.equal(restored.preparationKind, 'locations');
  assert.equal(restored.preparationQuickEntry, true);
  assert.equal(mergeProjectLocation(entered, { section: 'info' }).preparationFromAiCreate, undefined);
});

test('a tab patch preserves its chapter and scene scope', () => {
  assert.deepEqual(mergeProjectLocation(chapters, { chapterTab: 'body', planId: 'not-a-chapter-field' }), {
    ...chapters, chapterTab: 'body',
  });
  assert.deepEqual(mergeProjectLocation(chapters, { sceneId: undefined }), {
    app: 'shelf', view: 'workspace', projectId: 'p1', section: 'chapters',
    chapterId: 'c1', chapterTab: 'flow', sceneTab: 'version',
  });
});

test('switching projects drops scoped details even if the patch supplies them', () => {
  assert.deepEqual(mergeProjectLocation(chapters, { projectId: 'p2', chapterId: 'c2', sceneId: 's2' }), {
    app: 'shelf', view: 'workspace', projectId: 'p2', section: 'chapters',
  });
});

test('switching sections within a project keeps only explicit destination details', () => {
  assert.deepEqual(mergeProjectLocation(chapters, { section: 'planning', volumeId: 'v2', planId: 'plan2', includeArchived: true }), {
    app: 'shelf', view: 'workspace', projectId: 'p1', section: 'planning', volumeId: 'v2', planId: 'plan2', includeArchived: true,
  });
  assert.deepEqual(mergeProjectLocation(chapters, { section: 'planning' }), {
    app: 'shelf', view: 'workspace', projectId: 'p1', section: 'planning',
  });
  assert.deepEqual(mergeProjectLocation(chapters, { section: 'preparation', preparationKind: 'locations', chapterId: 'c2' }), {
    app: 'shelf', view: 'workspace', projectId: 'p1', section: 'preparation', preparationKind: 'locations',
  });
});

test('each section retains only its own detail fields', () => {
  const base = { app: 'shelf', view: 'workspace', projectId: 'p1' } as const;
  assert.deepEqual(mergeProjectLocation({ ...base, section: 'planning' }, chapters), chapters);
  assert.deepEqual(mergeProjectLocation({ ...base, section: 'planning', volumeId: 'v1' }, {
    includeArchived: false, planId: 'plan1', chapterId: 'c1',
  }), { ...base, section: 'planning', volumeId: 'v1', planId: 'plan1', includeArchived: false });
  assert.deepEqual(mergeProjectLocation({ ...chapters, section: 'info' }, {}), { ...base, section: 'info' });
});

test('legacy scenes URLs and stored locations transparently redirect to chapters flow while preserving selection', () => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=p1&section=scenes&chapterId=c2&sceneId=s2');
  const fromUrl = readInitialNovelLocation();
  assert.equal(fromUrl.section, 'chapters');
  assert.equal(fromUrl.chapterId, 'c2');
  assert.equal(fromUrl.sceneId, 's2');
  assert.equal(fromUrl.chapterTab, 'flow');

  window.history.replaceState(null, '', '/');
  localStorage.setItem(storageKey, JSON.stringify({
    app: 'shelf', view: 'workspace', projectId: 'p1', section: 'scenes', chapterId: '__all_scene_chapters__', sceneId: 's2',
  }));
  const fromStorage = readInitialNovelLocation();
  assert.equal(fromStorage.section, 'chapters');
  assert.equal(fromStorage.chapterId, undefined);
  assert.equal(fromStorage.sceneId, 's2');
  assert.equal(fromStorage.chapterTab, 'flow');
});

test('leaving the workspace clears section and all detail fields', () => {
  assert.deepEqual(mergeProjectLocation({ ...chapters, volumeId: 'v1', planId: 'plan1', includeArchived: false }, { view: 'shelf' }), {
    app: 'shelf', view: 'shelf', projectId: 'p1',
  });
});

async function traverseHistory(direction: 'back' | 'forward') {
  await act(async () => {
    const popped = new Promise<void>((resolve) => window.addEventListener('popstate', () => resolve(), { once: true }));
    window.history[direction]();
    await popped;
  });
}

test('actual back and forward restore same-section entries from URL alone without writing', { timeout: 3000 }, async (context) => {
  window.history.replaceState(null, '', workspaceUrl);
  const { result } = renderHook(useProjectNavigation);
  const push = context.mock.method(window.history, 'pushState');
  const replace = context.mock.method(window.history, 'replaceState');
  const store = context.mock.method(window.Storage.prototype, 'setItem');
  const initialLength = window.history.length;

  act(() => result.current.navigate({ chapterId: 'c2', sceneId: 's2' }, 'push'));
  assert.equal(result.current.location.chapterId, 'c2');
  assert.equal(push.mock.callCount(), 1);
  assert.equal(replace.mock.callCount(), 0);
  assert.equal(store.mock.callCount(), 1);
  assert.equal(window.history.length, initialLength + 1);
  const stored = localStorage.getItem(storageKey);

  await traverseHistory('back');
  assert.equal(window.location.search, new URL(workspaceUrl, window.location.href).search);
  assert.equal(result.current.location.chapterId, 'c1');
  assert.equal(result.current.location.sceneId, undefined);
  assert.equal(localStorage.getItem(storageKey), stored);
  assert.equal(push.mock.callCount(), 1);
  assert.equal(replace.mock.callCount(), 0);
  assert.equal(store.mock.callCount(), 1);

  await traverseHistory('forward');
  assert.equal(result.current.location.chapterId, 'c2');
  assert.equal(result.current.location.sceneId, 's2');
  assert.equal(push.mock.callCount(), 1);
  assert.equal(replace.mock.callCount(), 0);
  assert.equal(store.mock.callCount(), 1);
  assert.equal(window.history.length, initialLength + 1);
});

test('workspace and section transitions push once; create, shelf and detail edits replace', (context) => {
  window.history.replaceState(null, '', '/?unrelated=keep#anchor');
  const { result } = renderHook(useProjectNavigation);
  const { navigate, openShelf, openCreate, openWorkspace, openSection } = result.current;
  const push = context.mock.method(window.history, 'pushState');
  const replace = context.mock.method(window.history, 'replaceState');
  assert.deepEqual(result.current.location, { app: 'shelf', view: 'shelf' });

  act(() => {
    openWorkspace('p1');
    openSection('chapters');
    navigate({ chapterId: 'c1' });
    navigate({ projectId: 'p2' });
    navigate({ section: 'planning' });
  });
  assert.deepEqual(result.current.location, { app: 'shelf', view: 'workspace', projectId: 'p2', section: 'planning' });
  assert.equal(push.mock.callCount(), 4);
  assert.equal(replace.mock.callCount(), 1);
  act(openCreate);
  assert.equal(new URLSearchParams(window.location.search).get('view'), 'create');
  act(() => openShelf('p2'));
  assert.deepEqual(result.current.location, { app: 'shelf', view: 'shelf', projectId: 'p2' });
  assert.deepEqual(JSON.parse(localStorage.getItem(storageKey)!), result.current.location);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(window.location.search)), {
    unrelated: 'keep', view: 'shelf', projectId: 'p2',
  });
  assert.equal(window.location.hash, '#anchor');
  assert.equal(push.mock.callCount(), 4);
  assert.equal(replace.mock.callCount(), 3);
  assert.equal(result.current.navigate, navigate);
  assert.equal(result.current.openShelf, openShelf);
  assert.equal(result.current.openCreate, openCreate);
  assert.equal(result.current.openWorkspace, openWorkspace);
  assert.equal(result.current.openSection, openSection);
});

test('openSection pushes an explicit jump to chapters with all four destination details', (context) => {
  window.history.replaceState(null, '', '/?view=workspace&projectId=p1&section=relationships');
  const { result } = renderHook(useProjectNavigation);
  const push = context.mock.method(window.history, 'pushState');
  const details = { chapterId: 'c1', sceneId: 's1', chapterTab: 'flow', sceneTab: 'version' } as const;

  act(() => result.current.openSection('chapters', details));

  const destination = { view: 'workspace', projectId: 'p1', section: 'chapters', ...details };
  assert.deepEqual(result.current.location, { app: 'shelf', ...destination });
  assert.deepEqual(Object.fromEntries(new URLSearchParams(window.location.search)), destination);
  assert.equal(push.mock.callCount(), 1);
});

test('openSection from the shelf keeps explicit destination details for the same project', (context) => {
  window.history.replaceState(null, '', '/?view=shelf&projectId=p1&chapterId=stale&sceneId=stale');
  const { result } = renderHook(useProjectNavigation);
  const push = context.mock.method(window.history, 'pushState');

  act(() => result.current.openSection('chapters', { chapterId: 'c1', chapterTab: 'body', planId: 'not-a-chapter-field' }));

  const destination = { view: 'workspace', projectId: 'p1', section: 'chapters', chapterId: 'c1', chapterTab: 'body' };
  assert.deepEqual(result.current.location, { app: 'shelf', ...destination });
  assert.deepEqual(Object.fromEntries(new URLSearchParams(window.location.search)), destination);
  assert.equal(push.mock.callCount(), 1);
});

test('domain requests update only same-scope details including intentional clears', () => {
  window.history.replaceState(null, '', workspaceUrl);
  const { result } = renderHook(useProjectNavigation);
  const navigate = result.current.navigate;
  act(() => {
    navigate({ sceneId: 's1' });
    requestWorkspaceDetailChange({ app: 'shelf', view: 'workspace', projectId: 'p1', section: 'chapters', chapterId: 'c2', sceneId: undefined, planId: 'stale' });
    navigate({ chapterTab: 'body' });
  });
  assert.deepEqual(result.current.location, {
    app: 'shelf', view: 'workspace', projectId: 'p1', section: 'chapters', chapterId: 'c2', chapterTab: 'body',
  });
  act(() => {
    requestWorkspaceDetailChange({ projectId: 'p2', chapterId: 'other-project' });
    navigate({ sceneTab: 'summary' });
    requestWorkspaceDetailChange({ section: 'planning', chapterId: 'other-section' });
    navigate({ sceneId: 's2' });
  });
  assert.deepEqual(result.current.location, {
    app: 'shelf', view: 'workspace', projectId: 'p1', section: 'chapters', chapterId: 'c2', chapterTab: 'body', sceneTab: 'summary', sceneId: 's2',
  });
});

test('consecutive coordinator patches retain accumulated details', () => {
  window.history.replaceState(null, '', '/?projectId=p1&section=chapters');
  const { result } = renderHook(useProjectNavigation);
  assert.equal(result.current.location.view, 'workspace');
  const navigate = result.current.navigate;
  act(() => {
    navigate({ chapterId: ' c2 ' });
    navigate({ chapterTab: 'body' });
  });
  assert.equal(result.current.location.chapterId, ' c2 ');
  assert.equal(result.current.location.chapterTab, 'body');
  assert.equal(new URLSearchParams(window.location.search).get('chapterId'), 'c2');
});

test('independent relationship section survives URL state and clears chapter scope', () => {
  updateNovelLocation({ app: 'shelf', view: 'workspace', projectId: 'p1', section: 'relationships' });
  assert.equal(readInitialNovelLocation().section, 'relationships');
  assert.deepEqual(mergeProjectLocation(chapters, { section: 'relationships' }), {
    app: 'shelf', view: 'workspace', projectId: 'p1', section: 'relationships',
  });
});

test('character filters and detail tabs persist independently per project', async () => {
  const { readEntityModuleState, writeEntityModuleState } = await import('../src/shared/navigation/workspaceLocation.ts');
  writeEntityModuleState('p1', 'characters', { filter: { status: 'alive', canonStatus: 'draft' }, detailTab: 'identities' });
  assert.equal(readEntityModuleState('p1', 'characters').filter?.canonStatus, 'draft');
  assert.equal(readEntityModuleState('p1', 'characters').filter?.status, 'alive');
  assert.equal(readEntityModuleState('p1', 'characters').detailTab, 'identities');
  assert.equal(readEntityModuleState('p2', 'characters').detailTab, undefined);
  writeEntityModuleState('p1', 'characters', { detailTab: 'states' });
  assert.equal(readEntityModuleState('p1', 'characters').detailTab, 'states');
});
