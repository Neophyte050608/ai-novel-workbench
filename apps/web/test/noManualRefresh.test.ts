import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
function sources(directory: URL): string[] {
 return readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?sources(new URL(`${entry.name}/`,directory)): /\.(tsx?|css)$/.test(entry.name)?[readFileSync(new URL(entry.name,directory),'utf8')]:[]);
}
test('business UI does not expose routine manual refresh controls',()=>{
 for(const source of sources(new URL('../src/',import.meta.url))) {
  assert.doesNotMatch(source,/>\s*刷新(?:资料|数据|列表|页面)?\s*</);
  assert.doesNotMatch(source,/IconRefresh|IconReload|actions\.refresh/);
 }
});
test('relationship reload remains an error-only retry rather than a header action',()=>{
 const source=readFileSync(new URL('../src/features/relationships/RelationshipWorkspace.tsx',import.meta.url),'utf8');
 const shell=source.match(/return <ModuleShell[^>]+>/)![0];
 assert.doesNotMatch(shell,/action=/);
 assert.match(source,/error \? <div role="alert"/);
 assert.match(source,/>重试<\/Button>/);
});
