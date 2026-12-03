import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
test('shell follows system theme rather than forcing light and exposes active navigation', () => {
  assert.doesNotMatch(source('app/App.tsx'), /data-spirit-theme="light"/);
  assert.match(source('app/App.tsx'), /useSystemTheme/);
  assert.match(source('shared/ui/workbench/WorkbenchShell.tsx'), /aria-current=/);
});
test('shelf task count does not claim to count drafts', () => {
  assert.doesNotMatch(source('features/projects/shelf/ProjectShelf.tsx'), /\{aiTaskCount\}<\/strong> 草稿/);
  assert.match(source('features/projects/shelf/ProjectShelf.tsx'), /aria-pressed=\{active\}/);
});
test('standalone scene has explicit quiet writing scope and draft copy remains truthful', () => {
  assert.match(source('features/scenes/SceneWorkspace.tsx'), /return <div className="spirit-scene-studio">/);
  const chapters = source('features/chapters/ChapterWorkspace.tsx') + source('features/chapters/ChapterContextPanel.tsx') + source('features/chapters/ChapterSummaryPanel.tsx');
  assert.doesNotMatch(chapters, /P1|新草稿 mock/);
  assert.match(chapters, /不会调用 AI|未调用 AI/);
});
test('app stylesheet provides keyboard focus and small screen containment', () => {
  assert.match(source('main.tsx'), /app.css/);
  const css = source('app/app.css');
  assert.match(css, /focus-visible/);
  assert.match(css, /max-width:600px/);
  assert.match(css, /prefers-reduced-motion/);
});

test('mobile rail can shrink so its horizontal nav scroll is reachable', () => {
  const css = source('shared/ui/workbench/workbenchShell.css');
  assert.match(css, /spirit-workbench-rail[^}]*min-width:\s*0/);
  assert.match(css, /spirit-workbench-nav[^}]*max-width:\s*100%/);
});
