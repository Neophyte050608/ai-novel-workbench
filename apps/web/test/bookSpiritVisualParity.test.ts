import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allStyles, compactStyle, readStyle } from './styleSources';
const read=(p:string)=>readFileSync(new URL(`../src/${p}`,import.meta.url),'utf8');
test('runtime declares the paper & ink palette in both themes',()=>{
 const css=read('app/designTokens.css');
 for(const value of ['#f3eee5','#fbf8f1','#fdfaf4','#2b2a30','#b5473a','#1a1917','#26231f','#2a2722','#ece5d8']) assert.ok(css.includes(value),value);
 assert.ok(css.includes('#7358ad'),'#7358ad');
 assert.match(read('main.tsx'),/semiTheme.css/);
 assert.match(css,/--spirit-font-serif:/);
 assert.match(css,/--semi-color-primary:/);
});
test('reference shelf has no rotating orbital ornament',()=>{
 const css=compactStyle(readStyle('features/projects/shelf/shelfPaper.css'));
 assert.match(css,/\.spirit-shelf-orbit\{display:none/);
});
test('shelf restores reference welcome, real book spines and selected front page',()=>{
 const shelf=read('features/projects/shelf/ProjectShelf.tsx');
 assert.match(shelf,/spirit-library-welcome/);
 assert.match(shelf,/spirit-book-spine-title/);
 assert.match(shelf,/spirit-library-frontpage/);
});
test('bookshelf has one create entry, including when empty',()=>{
 const shelf=read('features/projects/shelf/ProjectShelf.tsx').split('export function ShelfDetail')[0];
 assert.equal((shelf.match(/onClick=\{onCreate\}/g)||[]).length,1);
 assert.doesNotMatch(shelf,/<ShelfDetail[^>]*onCreate=/);
});
test('visual alignment covers portal theme and shared paper surfaces',()=>{
 const css=compactStyle(allStyles());
 assert.match(css,/body\[theme-mode=dark\]/);
 assert.match(css,/--semi-color-default:/);
 assert.match(css,/--semi-color-tertiary:/);
 assert.match(css,/--semi-font-family:/);
 assert.match(css,/\.spirit-workbench-nav__item\.is-active/);
 assert.match(css,/\.semi-card[^}]*transform:none\s*!important/);
 assert.match(css,/\.spirit-project-ai-workspace__review/);
});
test('dossier has a single AI entry rather than repeated top and banner actions',()=>{
 const source=read('features/projects/dossier/ProjectDossier.tsx');
 const banner=source.split('<SheenCard className="spirit-dossier__banner">')[1].split('</SheenCard>')[0];
 assert.doesNotMatch(banner,/<Button/);
});
test('AI review portal uses paper colors without requiring the App ancestor',()=>{
 const css=readStyle('features/projects/aiFolioPaper.css');
 assert.match(css, /\.spirit-project-ai-workspace__review\s*\{\s*background:\s*var\(--spirit-paper\)\s*!important/);
});
