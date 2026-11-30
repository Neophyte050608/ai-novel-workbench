import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=()=>readFileSync(new URL('../src/app/prototypeTheme.css',import.meta.url),'utf8');
test('all pages share fluid outer boundaries without section-specific width caps',()=>{
 assert.doesNotMatch(css(),/max-width:(1360|1800)px/);
 assert.match(readFileSync(new URL('../src/app/designTokens.css',import.meta.url),'utf8'),/--spirit-page-gutter:/);
 assert.match(css(),/padding:var\(--spirit-page-padding-block\) var\(--spirit-page-gutter\)/);
});
test('selected book front page receives a proportional column instead of 340px',()=>{
 assert.match(css(),/grid-template-columns:minmax\(0,1\.35fr\) minmax\(0,1fr\)/);
});
