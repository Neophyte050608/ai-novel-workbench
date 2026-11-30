import { JSDOM } from 'jsdom';

const { window } = new JSDOM('', { url: 'http://localhost/' });

for (const key of ['window', 'document', 'navigator', 'localStorage', 'HTMLElement', 'Element', 'Node', 'Event', 'PopStateEvent', 'MutationObserver'] as const) {
  Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
}
