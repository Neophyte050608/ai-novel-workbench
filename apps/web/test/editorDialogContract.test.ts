import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
function sources(path: URL): string[] {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => entry.isDirectory()
    ? sources(new URL(`${entry.name}/`, path))
    : entry.name.endsWith('.tsx') ? [readFileSync(new URL(entry.name, path), 'utf8')] : []);
}
test('business editors use shared centered dialogs, never SideSheet or Drawer', () => {
  const source = sources(new URL('../src/features/', import.meta.url)).join('\n');
  assert.doesNotMatch(source, /\bSideSheet\b|<Drawer\b/);
  assert.equal((source.match(/<EditorDialog\b/g) ?? []).length, 12);
  assert.equal((source.match(/<SpiritTracingSheet\b/g) ?? []).length, 7);
  const chapterEditor = readFileSync(new URL('../src/features/chapters/ChapterWorkspace.tsx', import.meta.url), 'utf8');
  assert.match(chapterEditor, /InlinePaperEditor/);
});
test('editor CSS scrolls the actual Semi body with responsive viewport containment and quiet motion', () => {
  const css = readFileSync(new URL('../src/shared/ui/workbench/editorDialog.css', import.meta.url), 'utf8');
  assert.match(css, /\.semi-modal-body\s*\{[^}]*min-height: 0;[^}]*overflow-y: auto;/);
  assert.match(css, /max-height: calc\(100dvh - 48px\)/);
  assert.match(css, /@media \(max-width: 600px\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});
