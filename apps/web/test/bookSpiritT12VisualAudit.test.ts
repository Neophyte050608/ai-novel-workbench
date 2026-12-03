import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allStyles, compactStyle } from './styleSources';

function source(path: string) {
  return readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
}

const allCss = allStyles();

const createPage = source('features/projects/create/ProjectCreatePage.tsx');
const aiCreatePanel = source('features/projects/ProjectProfileAiCreatePanel.tsx');
const aiWorkspace = source('features/projects/ProjectProfileAiWorkspace.tsx');
const dossier = source('features/projects/dossier/ProjectDossier.tsx');
const shelf = source('features/projects/shelf/ProjectShelf.tsx');

test('T12 defines a dedicated spirit AI button and uses it for AI entry actions', () => {
  assert.match(allCss, /\.spirit-ai-button\.semi-button/);
  assert.match(allCss, /linear-gradient\([^}]*var\(--spirit-lilac\)[^}]*var\(--spirit-lilac-2\)/s);
  assert.match(createPage, /className=\{mode === 'ai' \? 'spirit-ai-button' : undefined\}/);
  assert.match(aiCreatePanel, /className="spirit-ai-button"[^>]*>生成故事雏形与基础草案/);
  assert.match(aiWorkspace, /className="spirit-ai-button"[^>]*>生成\/补全故事雏形与基础草案/);
  assert.match(dossier, /className="spirit-ai-button"[^\n]*>请书灵补全卷宗/);
  const header = dossier.split('function ProjectDossierFields')[0];
  assert.equal((header.match(/className="spirit-ai-button"/g) ?? []).length, 1);
});

test('T12 destructive confirmation buttons are cinnabar outline actions', () => {
  assert.match(allCss, /\.book-spirit-app \.semi-button-danger\.semi-button-light/);
  assert.match(allCss, /border-color:\s*var\(--spirit-cinnabar-border\)/);
  assert.doesNotMatch(shelf, /theme="light" type="danger"/);
  assert.match(shelf, /theme="outline" type="danger"/);
});

test('T12 reduced motion disables all looping book-spirit animations', () => {
  const reducedBlocks = [...allCss.matchAll(/@media\s*\([^)]*prefers-reduced-motion:\s*reduce[^)]*\)\s*\{([\s\S]*?)\n\}/g)].map((match) => match[1]).join('\n');
  for (const selector of ['.spirit-condense', '.book-spirit-avatar', '.spirit-flow-line', '.spirit-shelf-orbit']) {
    assert.ok(reducedBlocks.includes(selector), `Missing reduced-motion coverage for ${selector}`);
  }
  assert.match(reducedBlocks, /animation:\s*none\s*!important/);
});

test('T12 mobile viewport guards against full-page horizontal overflow', () => {
  assert.match(allCss, /html:has\(\.book-spirit-app\)/);
  assert.match(allCss, /body:has\(\.book-spirit-app\)/);
  assert.match(allCss, /overflow-x:\s*clip/);
  assert.match(allCss, /@media\s*\(max-width:\s*600px\)/);
  assert.match(compactStyle(allCss), /\.book-spirit-content\{[^}]*max-width:\s*100vw/s);
  assert.match(compactStyle(allCss), /\.project-create-page \.ai-create-workspace\{[^}]*overflow-x:\s*clip/s);
});
