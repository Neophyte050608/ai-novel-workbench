import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getFilledProjectDossierItems, getUnfilledProjectDossierItems, projectInfoGroups } from '../src/features/projects/dossier/projectDossierModel';
import type { Project } from '../src/features/projects/types';
const source=()=>readFileSync(new URL('../src/features/projects/dossier/ProjectDossier.tsx',import.meta.url),'utf8');
test('every editable dossier field appears inline with ReadingField empty actions',()=>{
 const project={title:'测试',estimatedChapters:0,mainPlot:'长剧情\n'.repeat(60),language:'zh-CN'} as Project;
 const filled=getFilledProjectDossierItems(project),empty=getUnfilledProjectDossierItems(project);
 assert.deepEqual([...filled,...empty].map(x=>x.key).sort(),projectInfoGroups.flatMap(g=>g.fields.map(f=>f.key)).sort());
 assert.ok(filled.some(x=>x.key==='estimatedChapters'));
 assert.match(source(),/<ReadingField/);
 assert.match(source(),/emptyActions=/);
 assert.match(source(),/补写/);
 assert.doesNotMatch(source(),/<details className="spirit-dossier__missing"/);
});
test('read-only dossier does not truncate filled text',()=>{
 const readonly=source().split('function ProjectDossierReadOnly')[1];
 assert.doesNotMatch(readonly,/ellipsis=/);
});

test('read-only dossier follows prototype paper layout instead of a nested card shell',()=>{
 const dossierSource=source();
 const css=readFileSync(new URL('../src/features/projects/dossier/dossier.css',import.meta.url),'utf8');
 const tocSource=readFileSync(new URL('../src/features/projects/dossier/DossierToc.tsx',import.meta.url),'utf8');
 assert.match(dossierSource,/请书灵补全卷宗/);
 assert.doesNotMatch(dossierSource,/规模策略/);
 assert.match(dossierSource,/spirit-dossier__banner-top/);
 assert.match(dossierSource,/<dl className="spirit-dossier__metadata"/);
 assert.match(tocSource,/spirit-dossier-toc__head/);
 assert.match(css,/\.spirit-dossier \{[^}]*grid-template-columns: 210px minmax\(0, 1fr\)/s);
 assert.match(css,/\.spirit-dossier__banner \{[^}]*padding: 24px 32px/s);
 assert.match(css,/\.spirit-dossier__banner h2 \{[^}]*display: flex/s);
 assert.match(dossierSource,/spirit-dossier__subtitle/);
 assert.match(css,/\.spirit-dossier__metadata \{[^}]*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/s);
 assert.match(css,/\.spirit-dossier__group-card \{[^}]*padding: 18px 32px 8px/s);
});
test('workspace shares fluid outer boundaries with the bookshelf',()=>{
 const css=readFileSync(new URL('../src/app/app.css',import.meta.url),'utf8');
 assert.match(css,/book-spirit-content\s*\{\s*max-width:\s*none/);
});
