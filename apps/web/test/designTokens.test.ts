import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(new URL(`../src/${p}`,import.meta.url),'utf8');
test('palette and spacing have a single shared token file',()=>{
 const tokens=read('app/designTokens.css');
 assert.match(tokens,/--spirit-page-gutter:32px/);
 assert.match(tokens,/--spirit-panel-padding:/);
 assert.match(tokens,/#ece9f3/);
 assert.match(tokens,/#181622/);
 for(const p of ['app/app.css','app/completion.css','app/prototypeTheme.css']) assert.doesNotMatch(read(p),/--spirit-(?:canvas|ink|page-gutter):/);
 assert.match(read('main.tsx'),/designTokens.css/);
});
test('page container padding has one owner rather than multiple overrides',()=>{
 const main=read('app/prototypeTheme.css');
 assert.equal((main.match(/\.book-spirit-content\{[^}]*padding:/g)||[]).length,1);
 assert.doesNotMatch(read('app/completion.css'),/\.book-spirit-content\{[^}]*padding:/);
});
