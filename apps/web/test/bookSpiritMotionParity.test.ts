import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import { compactStyle, readStyle } from './styleSources';
test('selection motion follows prototype and stops under reduced motion',()=>{
 const css=compactStyle(readStyle('features/projects/shelf/shelfPaper.css') + readStyle('shared/ui/book-spirit/bookSpiritMotion.css'));
 assert.match(css,/@keyframes spirit-page-land/);
 assert.match(css,/\.spirit-library-frontpage\{[^}]*animation:spirit-page-land/);
 assert.match(css,/prefers-reduced-motion:reduce/);
 assert.match(css,/\.spirit-project-pill:not\(\.is-active\):hover/);
 const shelf=readFileSync(new URL('../src/features/projects/shelf/ProjectShelf.tsx',import.meta.url),'utf8');
 assert.match(shelf,/<ProjectShelfSummary key=\{project.id\}/);
});
