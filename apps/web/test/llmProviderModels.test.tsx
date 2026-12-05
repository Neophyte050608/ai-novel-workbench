import './setupDom.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { afterEach, mock } from 'node:test';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@douyinfe/semi-illustrations') {
      return { url: 'data:text/javascript,export const IllustrationNoContent = () => null, IllustrationNoContentDark = () => null;', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    if (url.startsWith('file:') && (url.endsWith('.js') || url.endsWith('.cjs'))) {
      const source = url.endsWith('/utils/date-fns-extra.js')
        ? readFileSync(new URL(url), 'utf8').replace(/import \{.*?\} from 'date-fns-tz';/, `import tz from 'date-fns-tz';
const { toDate, format: dateFnsFormat, utcToZonedTime: dateFnsUtcToZonedTime, zonedTimeToUtc: dateFnsZonedTimeToUtc } = tz;`)
        : readFileSync(new URL(url), 'utf8');
      return { format: /(^|\n)\s*(?:import\s|export\s)/.test(source) ? 'module' : 'commonjs', source, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
Object.assign(globalThis, { React });
class ResizeObserverMock { observe() {} unobserve() {} disconnect() {} }
Object.assign(globalThis, { ResizeObserver: ResizeObserverMock });
Object.assign(window, { ResizeObserver: ResizeObserverMock });
const requestAnimationFrameMock = (callback: FrameRequestCallback) => setTimeout(() => callback(Date.now()), 0);
const cancelAnimationFrameMock = (id: number) => clearTimeout(id);
Object.assign(globalThis, { requestAnimationFrame: requestAnimationFrameMock, cancelAnimationFrame: cancelAnimationFrameMock });
Object.assign(window, { requestAnimationFrame: requestAnimationFrameMock, cancelAnimationFrame: cancelAnimationFrameMock });
const canvasMock = mock.method(window.HTMLCanvasElement.prototype, 'getContext', () => ({
  fillRect() {}, clearRect() {}, getImageData: () => ({ data: [] }), putImageData() {},
  createImageData: () => [], setTransform() {}, drawImage() {}, save() {}, restore() {},
  beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, translate() {},
  scale() {}, rotate() {}, arc() {}, fill() {}, measureText: () => ({ width: 0 }),
  transform() {}, rect() {}, clip() {},
}));
const { LlmProviderSettings } = await import('../src/features/llm-provider/LlmProviderSettings');
const { hasUnsavedChanges } = await import('../src/shared/hooks/unsavedChangesRegistry');
canvasMock.mock.restore();
hooks.deregister();

afterEach(() => { cleanup(); mock.restoreAll(); });

test('model settings protect unsaved connection edits', async () => {
  mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify([])));
  render(<LlmProviderSettings />);
  await waitFor(() => assert.equal((screen.getByText('获取模型列表').closest('button') as HTMLButtonElement).disabled, false));
  fireEvent.change(screen.getByRole('textbox', { name: 'API 代理端点' }), { target: { value: 'http://127.0.0.1:3426/v1' } });
  assert.equal(hasUnsavedChanges(), true);
});

test('models fetched after mounting render in the searchable selector', async () => {
  const requests: Array<{ url: string; body?: any }> = [];
  mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    requests.push({ url: String(url), body: options?.body ? JSON.parse(String(options.body)) : undefined });
    const data = String(url).endsWith('/magpie/models')
      ? { baseUrl: 'http://127.0.0.1:3425/v1', models: [{ id: 'model-alpha' }, { id: 'model-beta' }], count: 2 }
      : [];
    return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
  });
  render(<LlmProviderSettings />);
  await waitFor(() => assert.equal((screen.getByText('获取模型列表').closest('button') as HTMLButtonElement).disabled, false));
  fireEvent.click(screen.getByText('获取模型列表'));
  await screen.findByText(/已获取 2 个模型/);
  fireEvent.click(document.getElementById('magpie-model')!);
  await screen.findByRole('option', { name: /model-alpha/ });
  fireEvent.click(screen.getByRole('option', { name: /model-beta/ }));
  await waitFor(() => assert.equal(document.getElementById('magpie-model')?.textContent?.includes('model-beta'), true));
  assert.equal(requests.filter((request) => request.url.endsWith('/magpie/models')).length, 1);
});
