import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allStyles, readStyle } from './styleSources';

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('creation keeps its functional panel and separate draft review', () => {
  assert.match(source('features/projects/create/ProjectCreatePage.tsx'), /<ProjectProfileAiCreatePanel\b/);
  const panel = source('features/projects/ProjectProfileAiCreatePanel.tsx');
  assert.match(panel, /className="ai-create-workspace"/);
  assert.match(panel, /onClick=\{onGenerate\}/);
  assert.doesNotMatch(panel, /BookSpiritHeroArt|BookSpiritRitualStage/);
  const css = readStyle('features/projects/create/createPaper.css');
  assert.match(css, /\.project-create-page \.ai-create-workspace\s*\{/);
  assert.match(css, /grid-template-columns:\s*minmax\(320px, 0\.85fr\) minmax\(0, 1\.35fr\)/);
});

test('writing styles use explicit roots without probing unrelated DOM structure', () => {
  assert.match(source('features/chapters/ChapterWorkspace.tsx'), /className="chapter-workspace spirit-chapter-workspace"/);
  assert.match(source('features/scenes/SceneWorkspace.tsx'), /return <div className="spirit-scene-studio">/);
  assert.doesNotMatch(allStyles(), /div:not\(\[class\]\):has\(> \.semi-card \.semi-select\)/);
  for (const [path, scope] of [
    ['features/chapters/chapterWorkspace.css', 'spirit-chapter-workspace'],
    ['features/scenes/scenePaper.css', 'spirit-scene-studio'],
  ]) {
    const css = readStyle(path);
    assert.ok(css.includes(`.${scope} .book-spirit-avatar`));
    assert.match(css + readStyle('shared/ui/semi/semiTheme.css'), /transform:\s*none/);
    assert.match(css, /max-width:\s*34px/);
    assert.match(css, /max-height:\s*34px/);
    assert.match(css, /animation:\s*none/);
  }
});

test('finite confirmation motion and reduced-motion fallback remain shared', () => {
  const css = readStyle('shared/ui/book-spirit/bookSpiritMotion.css');
  assert.match(css, /@keyframes spirit-stamp-drop/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /animation:\s*none\s*!important/);
  assert.match(source('features/chapters/ChapterFlowPanel.tsx'), /SpiritLantern|SpiritSealTag/);
});
