import './setupDom.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { afterEach } from 'node:test';
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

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
      const file = new URL(url);
      const source = file.pathname.endsWith('/utils/date-fns-extra.js')
        ? readFileSync(file, 'utf8').replace(/import \{.*?\} from 'date-fns-tz';/, `import tz from 'date-fns-tz';
const { toDate, format: dateFnsFormat, utcToZonedTime: dateFnsUtcToZonedTime, zonedTimeToUtc: dateFnsZonedTimeToUtc } = tz;`)
        : readFileSync(file, 'utf8');
      const format = /(^|\n)\s*(?:import\s|export\s)/.test(source) ? 'module' : 'commonjs';
      return { format, source: file.pathname.endsWith('/form/utils.js') ? source.replace("import AsyncValidator from 'async-validator';", "import AsyncValidatorModule from 'async-validator'; const AsyncValidator = AsyncValidatorModule.default ?? AsyncValidatorModule;") : source, shortCircuit: true };
    }
    const result = nextLoad(url, context);
    if (url.endsWith('/utils/date-fns-extra.js')) {
      return { ...result, source: String(result.source).replace(/import \{.*?\} from 'date-fns-tz';/, `import tz from 'date-fns-tz';
const { toDate, format: dateFnsFormat, utcToZonedTime: dateFnsUtcToZonedTime, zonedTimeToUtc: dateFnsZonedTimeToUtc } = tz;`) };
    }
    return result;
  },
});

Object.assign(globalThis, { React });
const canvasMock = await import('node:test').then(({ mock }) => mock.method(window.HTMLCanvasElement.prototype, 'getContext', () => ({ fillRect() {}, clearRect() {}, getImageData: () => ({ data: [] }), putImageData() {}, createImageData: () => [], setTransform() {}, drawImage() {}, save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, translate() {}, scale() {}, rotate() {}, arc() {}, fill() {}, measureText: () => ({ width: 0 }), transform() {}, rect() {}, clip() {} })));
const { CanonMark, EmptyFieldsFold, ImportanceTicks, ReadingField, replayPageTurn } = await import('../src/shared/ui/book-spirit/PaperPrimitives');
canvasMock.mock.restore();
hooks.deregister();

afterEach(() => {
  cleanup();
});

test('CanonMark renders status classes and full aria labels', () => {
  const confirmed = render(<CanonMark status="confirmed" />);
  assert.ok(confirmed.container.querySelector('.spirit-canon.spirit-canon--confirmed'));
  assert.equal(screen.getByLabelText('正史').textContent, '印');
  confirmed.unmount();

  const archived = render(<CanonMark status="archived" withLabel />);
  assert.ok(archived.container.querySelector('.spirit-canon.spirit-canon--archived'));
  assert.equal(screen.getByLabelText('归档').textContent, '归档');
  archived.unmount();

  const draft = render(<CanonMark status="draft" withLabel />);
  assert.ok(draft.container.querySelector('.spirit-canon.spirit-canon--draft'));
  assert.equal(screen.getByLabelText('草稿').textContent, '草稿');
  draft.unmount();

  const fallback = render(<CanonMark status={null} />);
  assert.ok(fallback.container.querySelector('.spirit-canon.spirit-canon--draft'));
  assert.equal(screen.getByLabelText('草稿').textContent, '稿');
});

test('ImportanceTicks clamps values and marks active ticks', () => {
  const over = render(<ImportanceTicks value={12} />);
  assert.equal(over.container.querySelectorAll('.spirit-ticks i').length, 10);
  assert.equal(over.container.querySelectorAll('.spirit-ticks i.is-on').length, 10);
  assert.equal(screen.getByLabelText('重要度 10').getAttribute('title'), '重要度 10');
  over.unmount();

  const under = render(<ImportanceTicks value={-1} />);
  assert.equal(under.container.querySelectorAll('.spirit-ticks i.is-on').length, 0);
  assert.equal(screen.getByLabelText('重要度 0').getAttribute('title'), '重要度 0');
  under.unmount();

  const exact = render(<ImportanceTicks value={3} />);
  assert.equal(exact.container.querySelectorAll('.spirit-ticks i.is-on').length, 3);
});

test('ReadingField distinguishes empty values, zero, folding, and controlled expanded state', () => {
  const empty = render(<ReadingField label="简介" value="   " />);
  assert.ok(screen.getByText('未落笔'));
  assert.ok(empty.container.querySelector('.spirit-reading.spirit-reading--empty'));
  empty.unmount();

  const nil = render(<ReadingField label="简介" value={null} />);
  assert.ok(screen.getByText('未落笔'));
  nil.unmount();

  const zero = render(<ReadingField label="数字" value={0} />);
  assert.equal(screen.queryByText('未落笔'), null);
  assert.ok(screen.getByText('0'));
  zero.unmount();

  const longText = '字'.repeat(300);
  const folded = render(<ReadingField label="长文" value={longText} />);
  const foldedRoot = folded.container.querySelector('.spirit-reading');
  assert.ok(foldedRoot?.classList.contains('is-folded'));
  fireEvent.click(screen.getByRole('button', { name: '展开全文 · 300 字' }));
  assert.equal(foldedRoot?.classList.contains('is-folded'), false);
  assert.ok(screen.getByRole('button', { name: '收起' }));
  folded.unmount();

  const shortText = '短'.repeat(100);
  const short = render(<ReadingField label="短文" value={shortText} />);
  assert.equal(short.container.querySelector('.spirit-reading')?.classList.contains('is-folded'), false);
  assert.equal(screen.queryByRole('button'), null);
  short.unmount();

  const controlled = render(<ReadingField label="受控" value={longText} expanded />);
  assert.equal(controlled.container.querySelector('.spirit-reading')?.classList.contains('is-folded'), false);
});

test('EmptyFieldsFold renders nothing for no labels and uses a native details disclosure for missing labels', () => {
  const empty = render(<EmptyFieldsFold labels={[]} />);
  assert.equal(empty.container.firstChild, null);
  empty.unmount();

  const folded = render(<EmptyFieldsFold labels={['甲', '乙', '丙']}><p>待补</p></EmptyFieldsFold>);
  assert.equal(screen.getByText('未填写 3 项 · 甲、乙、丙').tagName, 'SUMMARY');
  assert.ok(folded.container.querySelector('details.spirit-empty-fold'));
  assert.ok(screen.getByText('待补'));
});

test('page turn adds one decorative sweep and cleans it up on interruption', () => {
  const page = document.createElement('div');
  document.body.appendChild(page);
  const cancel = replayPageTurn(page);
  assert.ok(page.classList.contains('spirit-anim-page-turn'));
  assert.equal(page.querySelector('.spirit-page-sweep')?.getAttribute('aria-hidden'), 'true');
  const cancelNext = replayPageTurn(page);
  assert.equal(page.querySelectorAll('.spirit-page-sweep').length, 1);
  cancel();
  assert.equal(page.querySelectorAll('.spirit-page-sweep').length, 1);
  cancelNext();
  assert.equal(page.querySelectorAll('.spirit-page-sweep').length, 0);
  page.remove();
});

test('page turn does not add motion or sweep under reduced motion', () => {
  const previous = window.matchMedia;
  window.matchMedia = (() => ({ matches: true })) as typeof window.matchMedia;
  try {
    const page = document.createElement('div');
    replayPageTurn(page)();
    assert.equal(page.classList.contains('spirit-anim-page-turn'), false);
    assert.equal(page.children.length, 0);
  } finally {
    window.matchMedia = previous;
  }
});
