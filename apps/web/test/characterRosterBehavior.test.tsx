import './setupDom.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { afterEach } from 'node:test';
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { EntityRecord, RosterSort } from '../src/features/entities/model';

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@douyinfe/semi-illustrations') {
      return { url: 'data:text/javascript,export const IllustrationNoContent = () => null, IllustrationNoContentDark = () => null;', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('/shared/api/client.ts')) {
      return { format: 'module', source: 'export const apiGet = () => { throw new Error("unexpected request"); }; export const apiPost = apiGet; export const apiPatch = apiGet; export const apiDelete = apiGet;', shortCircuit: true };
    }
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    if (/\.(png|jpg|jpeg|webp|gif|svg)$/.test(url)) return { format: 'module', source: 'export default "";', shortCircuit: true };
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
const { CharacterRoster, GenericEntityRoster } = await import('../src/features/entities/CharacterRoster');
const { CharacterOverview } = await import('../src/features/entities/EntityModule');
canvasMock.mock.restore();
hooks.deregister();

afterEach(() => {
  cleanup();
});

function rosterRecord(id: string, name: string, importance: number): EntityRecord {
  return {
    id,
    name,
    type: '人物',
    importance,
    updatedAt: '2026-12-01T00:00:00.000Z',
    fields: { name, role: '角色', lifeStatus: 'alive', canonStatus: 'draft', importance },
  };
}

function RosterHarness({ sort = 'importance', view }: { sort?: RosterSort; view?: 'list' | 'grid' }) {
  const records = [
    rosterRecord('core', '甲核心', 9),
    rosterRecord('major', '乙要角', 6),
    rosterRecord('minor', '丙配角', 2),
    rosterRecord('extra', '丁路人', 0),
  ];
  const [selectedId, setSelectedId] = useState('core');
  return <CharacterRoster records={records} selectedId={selectedId} query="" hasActiveFilter={false} totalCount={records.length} sort={sort} view={view} onSelect={setSelectedId} onClear={() => {}} />;
}

test('character cards select the same persisted character and expose a readable summary', () => {
  const rendered = render(<RosterHarness view="grid" />);
  assert.ok(rendered.container.querySelector('.spirit-character-cards'));
  fireEvent.click(screen.getByRole('button', { name: /乙要角/ }));
  assert.equal(screen.getByRole('button', { name: /乙要角/ }).getAttribute('aria-pressed'), 'true');
});

test('character overview retains JSON string and array current states', () => {
  const record = rosterRecord('state', '林砚', 9);
  const rendered = render(<CharacterOverview selected={{ ...record, fields: { ...record.fields, currentState: '正在等候潮汐' } }} />);
  assert.ok(screen.getByText('当前状态'));
  assert.ok(screen.getByText('正在等候潮汐'));
  rendered.rerender(<CharacterOverview selected={{ ...record, fields: { ...record.fields, currentState: ['等待潮汐', '留意钟声'] } }} />);
  assert.ok(screen.getByText('等待潮汐、留意钟声'));
});

test('character overview safely renders nested JSON state and position values', () => {
  const record = rosterRecord('state', '林砚', 9);
  const rendered = render(<CharacterOverview selected={{ ...record, fields: { ...record.fields, currentState: { location: { name: '雾港码头' }, goal: ['找回潮汐簿', '查明钟声'], empty: '' } } }} />);
  assert.equal(screen.getAllByText(/雾港码头/).length, 2);
  assert.ok(screen.getByText('找回潮汐簿、查明钟声'));
  assert.doesNotMatch(rendered.container.textContent ?? '', /\[object Object\]/);
  assert.equal(screen.queryByText('empty'), null);
});


test('generic entity roster renders real canon stamps including legacy record.status fallback without inventing draft', () => {
  const records: EntityRecord[] = [
    { id: 'legacy-confirmed', name: '旧地点', type: '地点', status: '已确认', importance: 5, fields: { name: '旧地点' } },
    { id: 'real-draft', name: '草稿规则', type: '规则', status: '进行中', importance: 4, fields: { name: '草稿规则', canonStatus: 'draft', status: 'active' } },
    { id: 'archived-item', name: '归档道具', type: '道具', status: '进行中', importance: 3, fields: { name: '归档道具', canonStatus: 'archived', lifecycleStatus: 'active' } },
    { id: 'business-only', name: '隐藏势力', type: '势力', status: '隐藏', importance: 2, fields: { name: '隐藏势力', status: 'hidden' } },
  ];
  render(<GenericEntityRoster records={records} selectedId="legacy-confirmed" query="" sort="importance" onSelect={() => {}} />);

  assert.equal(screen.getByLabelText('已确认').textContent, '确');
  assert.equal(screen.getByLabelText('草稿').textContent, '稿');
  assert.equal(screen.getByLabelText('归档').textContent, '档');
  const businessRow = screen.getByRole('button', { name: /隐藏势力/ });
  assert.match(businessRow.textContent ?? '', /隐藏/);
  assert.equal(businessRow.querySelector('.spirit-canon'), null);
});

test('keyboard selection expands a collapsed tier and scrolls the newly mounted selected row into view', async () => {
  const scrollCalls: string[] = [];
  const originalScrollIntoView = window.HTMLElement.prototype.scrollIntoView;
  window.HTMLElement.prototype.scrollIntoView = function scrollIntoViewSpy(this: HTMLElement) {
    scrollCalls.push(this.textContent ?? '');
  };
  try {
    const rendered = render(<RosterHarness />);
    const roster = rendered.container.querySelector('.spirit-character-roster') as HTMLElement;
    roster.focus();

    fireEvent.keyDown(roster, { key: 'ArrowDown' });
    fireEvent.keyDown(roster, { key: 'ArrowDown' });
    fireEvent.keyDown(roster, { key: 'ArrowDown' });

    await waitFor(() => assert.equal(screen.getByRole('button', { name: /路人重要度 0–0 · 1 位/ }).getAttribute('aria-expanded'), 'true'));
    await waitFor(() => assert.ok(screen.getByRole('button', { name: /丁路人/ }).className.includes('is-selected')));
    assert.ok(scrollCalls.some((text) => text.includes('丁路人')), `expected selected collapsed-tier row to be scrolled after mount, got ${JSON.stringify(scrollCalls)}`);
  } finally {
    if (originalScrollIntoView) window.HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    else delete (window.HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
  }
});
