import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getFilledProjectDossierItems, getUnfilledProjectDossierItems, projectInfoGroups } from '../src/features/projects/dossier/projectDossierModel';
import type { Project } from '../src/features/projects/types';
const source=()=>readFileSync(new URL('../src/features/projects/dossier/ProjectDossier.tsx',import.meta.url),'utf8');
test('every editable dossier field belongs to the filled or expandable empty display',()=>{
 const project={title:'测试',estimatedChapters:0,mainPlot:'长剧情\n'.repeat(60),language:'zh-CN'} as Project;
 const filled=getFilledProjectDossierItems(project),empty=getUnfilledProjectDossierItems(project);
 assert.deepEqual([...filled,...empty].map(x=>x.key).sort(),projectInfoGroups.flatMap(g=>g.fields.map(f=>f.key)).sort());
 assert.ok(filled.some(x=>x.key==='estimatedChapters'));
 assert.match(source(),/<details className="spirit-dossier__missing"/);
 assert.match(source(),/unfilledItems.map/);
});
test('read-only dossier does not truncate filled text',()=>{
 const readonly=source().split('function ProjectDossierReadOnly')[1];
 assert.doesNotMatch(readonly,/ellipsis=/);
});
test('workspace shares fluid outer boundaries with the bookshelf',()=>{
 const css=readFileSync(new URL('../src/app/prototypeTheme.css',import.meta.url),'utf8');
 assert.match(css,/book-spirit-content\{max-width:none/);
});
