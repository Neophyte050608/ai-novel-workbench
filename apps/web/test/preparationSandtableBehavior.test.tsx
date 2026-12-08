import './setupDom.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { afterEach } from 'node:test';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';
import type { Project } from '../src/features/projects/types';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@douyinfe/semi-illustrations') return {
      url: 'data:text/javascript,export const IllustrationNoContent=()=>null,IllustrationNoContentDark=()=>null;',
      shortCircuit: true,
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
    const result = nextLoad(url, context);
    return url.endsWith('/shared/api/client.ts') ? { ...result, source: String(result.source).replace('import.meta.env.VITE_API_BASE', 'undefined') } : result;
  },
});
Object.assign(globalThis, { React, requestAnimationFrame: (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0), cancelAnimationFrame: clearTimeout });
window.requestAnimationFrame = globalThis.requestAnimationFrame;
window.cancelAnimationFrame = globalThis.cancelAnimationFrame;
const originalCanvas = window.HTMLCanvasElement.prototype.getContext;
window.HTMLCanvasElement.prototype.getContext = (() => ({
  fillRect() {}, clearRect() {}, measureText: () => ({ width: 0 }),
})) as unknown as typeof originalCanvas;
const { StoryPreparationWorkspace } = await import('../src/features/story-preparation/StoryPreparationWorkspace');
const { preparationApi } = await import('../src/features/story-preparation/useStoryPreparation');
const bus = await import('../src/shared/book-spirit/bookSpiritBus');
window.HTMLCanvasElement.prototype.getContext = originalCanvas;
const project = { id: 'p1', title: '真实项目' } as Project;
const draft = (id: string, targetType: string, payload: Record<string, unknown>, sourceTaskId = 'round1'): GeneratedDraft => ({
  id, targetType, payload, projectId: 'p1', sourceTaskId, status: 'pending', draftType: 'story_entities',
  createdAt: '2026-12-08T00:00:00Z', updatedAt: '2026-12-08T00:00:00Z',
});
afterEach(() => { cleanup(); bus.resetBookSpiritBusForTests(); window.localStorage.clear(); });

function fixture(initial: GeneratedDraft[]) {
  let drafts = initial;
  const updates: unknown[] = [];
  const generated: unknown[] = [];
  const api = {
    ...preparationApi,
    listAiDrafts: async () => drafts,
    listCharacters: async () => [],
    listLocations: async () => [],
    updateAiDraft: async (_project: string, id: string, input: { payload?: unknown; review?: unknown }) => {
      updates.push({ id, input });
      const updated = { ...drafts.find((item) => item.id === id)!, payload: input.payload, generationMetadata: { review: input.review } };
      drafts = drafts.map((item) => item.id === id ? updated : item);
      return updated;
    },
    generateStoryEntities: async (_project: string, input: unknown) => {
      generated.push(input);
      const results = [draft('new-person', 'story_character', { key: 'new-key', name: '新人物' }, 'round2')];
      drafts = [...results, ...drafts];
      return results;
    },
  };
  return { api, updates, generated };
}

test('paper detail preserves dirty fields when flipping and drop only opens the real draft', async () => {
  const fixtureData = fixture([
    draft('a', 'story_character', { key: 'ka', name: '甲', motivation: '原动机' }),
    draft('b', 'story_character', { key: 'kb', name: '乙' }),
    draft('r', 'story_relationship', { sourceKey: 'ka', targetKey: 'kb', relationType: 'rival', label: '对峙' }),
  ]);
  const { container } = render(<StoryPreparationWorkspace project={project} api={fixtureData.api} onOpenDossier={() => undefined} />);
  await screen.findByRole('button', { name: '展卷细审 甲' });
  assert.equal(container.querySelector('.story-preparation-layout'), null);
  fireEvent.click(screen.getByRole('button', { name: '展卷细审 甲' }));
  fireEvent.click(screen.getByRole('button', { name: '原地微调' }));
  fireEvent.change(screen.getByLabelText('动机'), { target: { value: '保留这一笔' } });
  fireEvent.click(screen.getByRole('button', { name: '下一张' }));
  assert.ok(screen.getByText('这张灵稿有未保存修改。'));
  fireEvent.click(screen.getByRole('button', { name: '继续执笔' }));
  assert.equal((screen.getByLabelText('动机') as HTMLTextAreaElement).value, '保留这一笔');
  fireEvent.click(screen.getByRole('button', { name: '下一张' }));
  fireEvent.click(screen.getByRole('button', { name: '保存并翻卷' }));
  await waitFor(() => assert.equal(within(screen.getByRole('dialog', { name: '宣纸长卷细审' })).getByRole('heading', { level: 2 }).textContent, '乙'));
  assert.equal(fixtureData.updates.length, 1);
  fireEvent.click(screen.getByRole('button', { name: '收卷' }));
  act(() => bus.dispatchBookSpiritCommand('p1', { section: 'preparation', action: 'story-draft', draftId: 'r' }));
  assert.ok(screen.getByRole('dialog', { name: '宣纸长卷细审' }));
  assert.equal(fixtureData.generated.length, 0);
});

test('successful real generation evolves the skeleton view into returned entity papers', async () => {
  const fixtureData = fixture([draft('cast', 'story_cast', { cast: [
    { key: 'cast-key', name: '骨架人物', aliases: [], roleType: 'protagonist', evidence: '卷宗明确主角' },
  ] })]);
  render(<StoryPreparationWorkspace project={project} api={fixtureData.api} onOpenDossier={() => undefined} />);
  await screen.findByRole('checkbox', { name: '骨架人物' });
  fireEvent.click(screen.getByRole('button', { name: '识别演员表' }));
  fireEvent.submit(screen.getByRole('textbox', { name: '构思要求' }).closest('form')!);
  await waitFor(() => assert.equal(fixtureData.generated.length, 1));
  await screen.findByRole('button', { name: '展卷细审 新人物' });
});

test('opening a draft from another round keeps its detail open', async () => {
  const fixtureData = fixture([
    draft('current', 'story_character', { key: 'current-key', name: '本轮人物' }, 'round2'),
    draft('previous', 'story_character', { key: 'previous-key', name: '旧轮人物' }, 'round1'),
  ]);
  render(<StoryPreparationWorkspace project={project} api={fixtureData.api} onOpenDossier={() => undefined} />);
  await screen.findByRole('button', { name: '展卷细审 本轮人物' });
  act(() => bus.dispatchBookSpiritCommand('p1', { section: 'preparation', action: 'story-draft', draftId: 'previous' }));
  const detail = screen.getByRole('dialog', { name: '宣纸长卷细审' });
  assert.equal(within(detail).getByRole('heading', { level: 2 }).textContent, '旧轮人物');
  assert.equal(fixtureData.generated.length, 0);
});

test('canceling a cross-round draft request preserves the current dirty detail', async () => {
  const fixtureData = fixture([
    draft('current', 'story_character', { key: 'current-key', name: '本轮人物', motivation: '原动机' }, 'round2'),
    draft('previous', 'story_character', { key: 'previous-key', name: '旧轮人物' }, 'round1'),
  ]);
  render(<StoryPreparationWorkspace project={project} api={fixtureData.api} onOpenDossier={() => undefined} />);
  fireEvent.click(await screen.findByRole('button', { name: '展卷细审 本轮人物' }));
  fireEvent.click(screen.getByRole('button', { name: '原地微调' }));
  fireEvent.change(screen.getByLabelText('动机'), { target: { value: '尚未保存的动机' } });
  const originalConfirm = window.confirm;
  window.confirm = () => false;
  try {
    act(() => bus.dispatchBookSpiritCommand('p1', { section: 'preparation', action: 'story-draft', draftId: 'previous' }));
    assert.equal(within(screen.getByRole('dialog', { name: '宣纸长卷细审' })).getByRole('heading', { level: 2 }).textContent, '本轮人物');
    assert.equal((screen.getByLabelText('动机') as HTMLTextAreaElement).value, '尚未保存的动机');
  } finally {
    window.confirm = originalConfirm;
  }
});

test('letter avoidance ignores distant docks and stays within the desk when overlapping', async () => {
  const fixtureData = fixture([]);
  render(<StoryPreparationWorkspace project={project} api={fixtureData.api} onOpenDossier={() => undefined} />);
  await screen.findByRole('heading', { name: '为故事铺开群像与关系' });
  const letter = screen.getByRole('region', { name: '递给书灵的纸笺' });
  const desk = screen.getByRole('region', { name: '宣纸推演沙盘' });
  Object.defineProperty(letter, 'offsetParent', { configurable: true, value: desk });
  desk.getBoundingClientRect = () => new window.DOMRect(100, 100, 800, 600);
  letter.getBoundingClientRect = () => {
    const bottom = Number.parseFloat(letter.style.bottom) || 16;
    return new window.DOMRect(122, 700 - bottom - 130, 756, 130);
  };
  act(() => bus.publishBookSpiritDockRect({ left: 400, top: 20, width: 184, height: 228 }));
  assert.equal(letter.style.bottom, '');
  act(() => bus.publishBookSpiritDockRect({ left: 750, top: 550, width: 184, height: 228 }));
  assert.equal(letter.style.bottom, '160px');
  fireEvent.resize(window);
  fireEvent.scroll(window);
  assert.equal(letter.style.bottom, '160px');
  act(() => bus.publishBookSpiritDockRect({ left: 400, top: 20, width: 184, height: 228 }));
  assert.equal(letter.style.bottom, '');
  act(() => bus.publishBookSpiritDockRect({ left: 750, top: 0, width: 184, height: 800 }));
  assert.ok(letter.getBoundingClientRect().top >= desk.getBoundingClientRect().top + 10);
  assert.equal(screen.getByRole('textbox', { name: '构思要求' }).hasAttribute('disabled'), false);
});
