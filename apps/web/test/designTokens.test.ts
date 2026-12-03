import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import { allStyles } from './styleSources';
const read=(p:string)=>readFileSync(new URL(`../src/${p}`,import.meta.url),'utf8');
test('palette and spacing have a single shared token file',()=>{
 const tokens=read('app/designTokens.css');
 assert.match(tokens,/--spirit-page-gutter:\s*32px/);
 assert.match(tokens,/--spirit-panel-padding:/);
 assert.match(tokens,/#f3eee5/);
 assert.match(tokens,/#1a1917/);
 assert.doesNotMatch(allStyles().replace(tokens, ''),/--spirit-(?:canvas|ink|page-gutter):/);
 assert.match(read('main.tsx'),/designTokens.css/);
});
test('page container padding has one owner rather than multiple overrides',()=>{
 const main=read('app/app.css');
 assert.equal((main.match(/\.book-spirit-content\s*\{[^}]*padding:/g)||[]).length,1);
});
