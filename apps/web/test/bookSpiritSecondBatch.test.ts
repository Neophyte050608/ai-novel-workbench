import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function source(path: string) {
  return readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
}
const css = source('app/app.css') + source('features/projects/projectSurfaces.css') + source('features/entities/entitySurfaces.css') + source('features/scenes/sceneWorkspace.css');
const overrides = css.split('/* Book spirit second batch: function-first creation and quiet writing. */')[1] ?? '';
const writingScope = ':is(.spirit-chapter-workspace, .spirit-scene-studio, .spirit-workbench-content > div:not([class]):has(> .semi-card .semi-select))';
const creationScope = ':is(.project-create-page, .spirit-project-ai-workspace__console)';

function rule(selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const baseOverrides = overrides.split('@media')[0];
  const matches = [...baseOverrides.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'g'))];
  assert.equal(matches.length, 1, `Expected one explicit override for ${selector}`);
  return matches[0][1];
}

test('creation keeps its real functional panel and bounds ritual artwork to 120–150px', () => {
  assert.match(source('features/projects/create/ProjectCreatePage.tsx'), /<ProjectProfileAiCreatePanel\b/);
  const panel = source('features/projects/ProjectProfileAiCreatePanel.tsx');
  assert.match(panel, /className="ai-create-workspace"/);
  assert.match(panel, /onClick=\{onGenerate\}/);
  assert.doesNotMatch(panel, /BookSpiritHeroArt|BookSpiritRitualStage/);
  assert.match(source('features/projects/ProjectProfileAiWorkspace.tsx'), /className="spirit-project-ai-workspace__console"/);
  const art = rule(`${creationScope} .spirit-ritual-character`);
  for (const dimension of ['width', 'height']) {
    const size = Number(art.match(new RegExp(`(?:^|\\s)${dimension}:\\s*(\\d+)px`))?.[1]);
    assert.ok(size >= 120 && size <= 150, `${dimension} must stay between 120 and 150px`);
  }
  assert.match(art, /object-fit:\s*contain/);
  assert.match(rule(`${creationScope} .spirit-ritual-stage`), /min-height:\s*0/);
  assert.match(rule('.project-create-page .ai-create-workspace'), /grid-template-columns:\s*minmax\(320px, 0\.85fr\) minmax\(0, 1\.35fr\)/);
});

test('writing scopes cover chapter and the explicit standalone scene root', () => {
  assert.match(source('features/chapters/ChapterWorkspace.tsx'), /className="chapter-workspace spirit-chapter-workspace"/);
  // Error feedback may precede the hero; the writing root remains explicit.
  assert.match(source('features/scenes/SceneWorkspace.tsx'), /return <div className="spirit-scene-studio">/);
  assert.match(source('shared/ui/workbench/WorkbenchShell.tsx'), /<main className="spirit-workbench-content">\{children\}/);
  assert.ok(overrides.includes(writingScope));
  // Entity and relationship roots are also unclassed ModuleShells: never match
  // those merely by their lack of class. The scene's direct Semi selector card
  // is required, unlike their SheenCard filters.
  assert.ok(writingScope.includes(':has(> .semi-card .semi-select)'));
  assert.doesNotMatch(source('features/entities/EntityModule.tsx'), /<Card\b/);
  assert.doesNotMatch(source('features/relationships/RelationshipWorkspace.tsx'), /<Card\b/);
});

test('writing cards are upright at rest and on hover with no pointer-following sheen', () => {
  for (const state of ['', ':hover']) {
    const card = rule(`${writingScope} :is(.semi-card, .spirit-sheen-card, .spirit-chapter-tab, .spirit-scene-slip, .spirit-memory-slip)${state}`);
    assert.match(card, /transform:\s*none/);
    assert.doesNotMatch(card, /transition:[^;]*transform|rotate\(|scale\(/);
  }
  assert.match(rule(`${writingScope} .spirit-sheen-card::before`), /display:\s*none/);
});

test('writing has small avatars and static threads, not large portraits or glowing motes', () => {
  assert.match(rule(`${writingScope} :is(.book-spirit-empty__art, .book-spirit-hero-art, .spirit-ritual-motes, .spirit-ritual-halo, .spirit-ink-drop)`), /display:\s*none/);
  const avatar = rule(`${writingScope} .book-spirit-avatar`);
  assert.match(avatar, /max-width:\s*34px/);
  assert.match(avatar, /max-height:\s*34px/);
  assert.match(avatar, /animation:\s*none/);
  assert.match(rule(`${writingScope} .spirit-flow-line`), /animation:\s*none/);
  assert.match(rule(`${writingScope} .spirit-lantern__dot`), /box-shadow:\s*none/);
  assert.match(rule(`${writingScope} .book-spirit-inline-empty__halo`), /background:\s*none/);
  // State labels, editing actions and finite stamp feedback remain in the original sources.
  assert.match(source('features/chapters/ChapterFlowPanel.tsx'), /SpiritLantern|SpiritSealTag/);
  assert.match(css, /@keyframes spirit-stamp-drop/);
});

test('creation and writing surfaces use existing theme tokens without pale inline backgrounds', () => {
  for (const selector of [
    '.project-create-page .spirit-create-desk',
    '.spirit-project-ai-workspace',
    ':is(.project-create-page .ai-create-workspace > section, .spirit-project-ai-workspace > section)',
    ':is(.project-create-page, .spirit-project-ai-workspace) .spirit-project-ai-workspace__review-header',
  ]) {
    assert.match(rule(selector), /background:\s*var\(--spirit-(?:canvas|surface)\)\s*!important/);
  }
  assert.match(rule(`${creationScope} .spirit-ritual-stage`), /var\(--spirit-lilac-soft\)/);
  assert.match(source('shared/ui/book-spirit/BookSpiritPrimitives.tsx'), /book-spirit-character-portrait\.png/);
  assert.doesNotMatch(overrides, /#[\da-f]{3,8}\b|rgba?\(/i);
});

test('reduced motion explicitly stops persistent decorative motion in both batches', () => {
  const reduced = overrides.split('@media (prefers-reduced-motion: reduce)')[1] ?? '';
  for (const selector of ['.spirit-ritual-motes span', '.spirit-ritual-halo', '.spirit-ink-drop', '.spirit-flow-line', '.book-spirit-avatar', '.spirit-draft-slip']) {
    assert.ok(reduced.includes(selector), `Missing reduced motion fallback for ${selector}`);
  }
  assert.match(reduced, /animation:\s*none\s*!important/);
});
