import './setupDom.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { act, renderHook, cleanup } from '@testing-library/react';

test('system theme follows preference changes and restores Semi body mode on unmount', async () => {
  const module = await import('../src/shared/hooks/useSystemTheme');
  let listener: (() => void) | undefined;
  const media = { matches: true, addEventListener: (_: string, cb: () => void) => { listener = cb; }, removeEventListener: () => { listener = undefined; } };
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => media });
  const { result, unmount } = renderHook(() => module.useSystemTheme());
  assert.equal(result.current, 'dark');
  assert.equal(document.body.getAttribute('theme-mode'), 'dark');
  act(() => { media.matches = false; listener?.(); });
  assert.equal(result.current, 'light');
  assert.equal(document.body.hasAttribute('theme-mode'), false);
  unmount();
  assert.equal(listener, undefined);
  cleanup();
});
