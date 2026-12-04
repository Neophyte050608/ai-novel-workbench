import './setupDom.ts';
import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useProjectNavigation } from '../src/features/projects/workspace/useProjectNavigation';
import { useUnsavedChangesGuard } from '../src/shared/hooks/useUnsavedChangesGuard';
import { hasUnsavedChanges } from '../src/shared/hooks/unsavedChangesRegistry';
import { requestWorkspaceDetailChange } from '../src/shared/navigation/workspaceNavigationEvents';

afterEach(() => { cleanup(); mock.restoreAll(); localStorage.clear(); window.history.replaceState(null, '', '/'); });
function setup(section = 'info') {
  window.history.replaceState(null, '', `/?view=workspace&projectId=p&section=${section}`);
  return renderHook(() => ({ navigation: useProjectNavigation(), first: useUnsavedChangesGuard(), second: useUnsavedChangesGuard() }));
}
test('all editor sessions block module navigation with a single prompt and acceptance clears registrations', () => {
  const { result, unmount } = setup();
  const confirm = mock.method(window, 'confirm', () => false);
  act(() => { result.current.first.markDirty('dossier'); result.current.second.markDirty('child'); });
  act(() => { result.current.navigation.openSection('planning'); });
  assert.equal(confirm.mock.callCount(), 1);
  assert.equal(result.current.navigation.location.section, 'info');
  assert.equal(hasUnsavedChanges(), true);
  confirm.mock.mockImplementation(() => true);
  act(() => { result.current.navigation.openShelf('p'); });
  assert.equal(result.current.navigation.location.view, 'shelf');
  assert.equal(hasUnsavedChanges(), false);
  unmount();
  assert.equal(hasUnsavedChanges(), false);
});
test('dirty editor cancels browser back and restores its URL without losing edits', () => {
  const { result } = setup();
  mock.method(window, 'confirm', () => false);
  act(() => result.current.first.markDirty());
  const before = window.location.href;
  window.history.replaceState(null, '', '/?view=shelf');
  act(() => window.dispatchEvent(new window.PopStateEvent('popstate')));
  assert.equal(window.location.href, before);
  assert.equal(result.current.navigation.location.section, 'info');
  assert.equal(result.current.first.isDirty(), true);
});
test('detail selection goes through coordinator while tabs keep dirty body intact', () => {
  const { result } = setup('chapters');
  mock.method(window, 'confirm', () => false);
  act(() => { result.current.navigation.navigate({ chapterId: 'a' }); });
  act(() => result.current.first.markDirty());
  let accepted = true;
  act(() => { accepted = requestWorkspaceDetailChange({ projectId: 'p', section: 'chapters', chapterId: 'b' }); });
  assert.equal(accepted, false);
  assert.equal(result.current.navigation.location.chapterId, 'a');
  act(() => { accepted = requestWorkspaceDetailChange({ chapterTab: 'versions' }); });
  assert.equal(accepted, true);
  assert.equal(result.current.first.isDirty(), true);
});
test('beforeunload is canceled only while a mounted session is dirty', () => {
  const { result, unmount } = setup();
  const before = new window.Event('beforeunload', { cancelable: true });
  window.dispatchEvent(before);
  assert.equal(before.defaultPrevented, false);
  act(() => result.current.first.markDirty());
  const dirtyEvent = new window.Event('beforeunload', { cancelable: true });
  window.dispatchEvent(dirtyEvent);
  assert.equal(dirtyEvent.defaultPrevented, true);
  unmount();
  const after = new window.Event('beforeunload', { cancelable: true });
  window.dispatchEvent(after);
  assert.equal(after.defaultPrevented, false);
});

test('dirty checks see changes synchronously before React rerenders', () => {
  const { result } = setup();
  const session = result.current.first;
  act(() => {
    session.markDirty('draft');
    assert.equal(session.isDirty('draft'), true);
    session.resetDirty('draft');
    assert.equal(session.isDirty('draft'), false);
  });
});
