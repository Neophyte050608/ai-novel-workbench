import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkImportBoundary, checkGlobalStyles, importTargets, publicTargets } from '../scripts/architectureRules.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));

function runArchitectureCheck() {
  return execFileSync('node', ['apps/web/scripts/check-architecture.mjs'], {
    cwd: root,
    encoding: 'utf8',
  });
}

describe('frontend architecture checks', () => {
  it('exposes a real web lint script', () => {
    const pkg = JSON.parse(readFileSync(path.join(root, 'apps/web/package.json'), 'utf8')) as { scripts: Record<string, string> };
    assert.notEqual(pkg.scripts.lint, 'echo "TODO: configure eslint for web"');
    assert.match(pkg.scripts.lint, /eslint/);
    assert.match(pkg.scripts.lint, /check-architecture/);
  });

  it('passes custom import and interaction boundary checks', () => {
    const output = runArchitectureCheck();
    assert.match(output, /Architecture checks passed/);
  });
});

it('keeps global app.css below the global-style budget', () => {
  const source = readFileSync(path.join(root, 'apps/web/src/app/app.css'), 'utf8');
  const lineCount = source.split('\n').length;
  assert.ok(lineCount <= 900, `app.css should stay below 900 lines after style ownership split, got ${lineCount}`);
});

it('allows scoped resource APIs and workspace composition, while rejecting internals and cross-feature CSS', () => {
  assert.equal(checkImportBoundary('features/relationships/RelationshipEvidenceButton.tsx', 'features/chapters/sceneApi'), undefined);
  assert.equal(checkImportBoundary('features/story-preparation/PreparationActions.tsx', 'features/chapters/sceneApi'), undefined);
  assert.equal(checkImportBoundary('features/projects/workspace/ProjectWorkspace.tsx', 'features/chapters/ChapterWorkspace'), undefined);
  assert.equal(checkImportBoundary('features/chapters/chapterNavigatorModel.ts', 'features/chapters/sceneTypes', true), undefined);
  assert.match(checkImportBoundary('features/relationships/Example.tsx', 'features/scenes/api')!, /internal/);
  assert.match(checkImportBoundary('features/story-preparation/Example.tsx', 'features/scenes/api')!, /internal/);
  assert.match(checkImportBoundary('features/planning/PlanningWorkspace.tsx', 'features/chapters/writingModels')!, /internal/);
  assert.match(checkImportBoundary('features/projects/workspace/ProjectWorkspace.tsx', 'features/entities/entityPaper.css')!, /stylesheet/);
  assert.match(checkImportBoundary('features/projects/shelf/ProjectShelf.tsx', 'features/chapters/ChapterWorkspace')!, /composition/);
  assert.match(checkImportBoundary('shared/ui/Example.tsx', 'features/chapters/sceneApi')!, /shared/);
  assert.match(checkImportBoundary('features/planning/Example.tsx', 'features/chapters/types')!, /import type/);
});

it('checks re-exports and dynamic imports using the same boundaries', () => {
  const source = `export { useChapterWorkspaceReads } from '../chapters/hooks/useChapterWorkspaceReads';
    const api = import('../chapters/api');
    import type { Chapter } from '../chapters/types';`;
  const targets = importTargets(source, 'features/planning/example.ts', '/web/src');
  assert.equal(targets.length, 3);
  assert.ok(targets.some(({ target, typeOnly }) => target.endsWith('/types') && typeOnly));
  assert.equal(targets.filter(({ target, typeOnly }) => checkImportBoundary('features/planning/example.ts', target, typeOnly)).length, 1);
});

it('rejects business layout and token definitions in global patches', () => {
  assert.match(checkGlobalStyles('app/new.css', '.spirit-chapter-layout { display: grid; }')!, /feature/);
  assert.match(checkGlobalStyles('app/app.css', ':root { --spirit-canvas: red; }')!, /designTokens/);
  assert.equal(checkGlobalStyles('app/app.css', '.book-spirit-header { display: flex; }'), undefined);
});

it('handles comments, import options and type-only named specifiers without false positives', () => {
  const source = `import { /* 'reads' */ useChapterWorkspaceReads } from '../chapters/hooks/useChapterWorkspaceReads';
    const api = import(/* async */ '../chapters/api', { with: { type: 'json' } });
    import { type Chapter } from '../chapters/types';
    // import { internal } from '../chapters/ignored';
    const copy = "import('../chapters/also-ignored')";`;
  const targets = importTargets(source, 'features/planning/example.ts', '/web/src');
  assert.equal(targets.length, 3);
  assert.ok(targets.some(({ target, typeOnly }) => target.endsWith('/types') && typeOnly));
  assert.equal(targets.filter(({ target, typeOnly }) => checkImportBoundary('features/planning/example.ts', target, typeOnly)).length, 1);
});

it('enforces CSS imports and all global spirit token definitions', () => {
  for (const source of [
    `@import url('../chapters/chapterWorkspace.css');`,
    `@import /* shared? */ "../chapters/chapterWorkspace.css" screen;`,
  ]) {
    const targets = importTargets(source, 'features/planning/example.css', '/web/src');
    assert.equal(targets.length, 1);
    assert.match(checkImportBoundary('features/planning/example.css', targets[0].target)!, /stylesheet/);
  }
  assert.match(checkGlobalStyles('app/new.css', ':root { --spirit-paper: red; }')!, /designTokens/);
  assert.match(checkGlobalStyles('app/new.css', '.spirit-relation-board { display: grid; }')!, /feature/);
});

it('rejects feature imports of global shared styles, including dynamic imports and CSS url imports', () => {
  for (const target of [
    'shared/ui/workbench/workbenchShell.css',
    'shared/ui/semi/semiTheme.css',
    'shared/ui/paper/paperPrimitives.css',
  ]) {
    assert.match(checkImportBoundary('features/planning/Example.tsx', target)!, /global shared stylesheet/);
  }
  assert.equal(checkImportBoundary('main.tsx', 'shared/ui/paper/paperPrimitives.css'), undefined);
  assert.equal(checkImportBoundary('features/planning/Example.tsx', 'features/planning/planningPaper.css'), undefined);
});

it('checks real file budgets and rejects stale public entry targets in an isolated source tree', () => {
  const fixture = mkdtempSync(path.join(tmpdir(), 't10-architecture-'));
  const src = path.join(fixture, 'apps/web/src');
  const script = path.join(root, 'apps/web/scripts/check-architecture.mjs');
  function run() {
    return execFileSync('node', [script], { cwd: fixture, encoding: 'utf8', stdio: 'pipe' });
  }
  try {
    mkdirSync(path.join(src, 'features/planning'), { recursive: true });
    assert.throws(run, /public entry does not exist/);
    for (const [edge, entries] of Object.entries(publicTargets) as [string, string[]][]) {
      for (const entry of entries) {
        const file = path.join(src, 'features', edge.split(':')[1], `${entry}.ts`);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, 'export {};\n');
      }
    }
    writeFileSync(path.join(src, 'features/planning/Example.tsx'), '\n'.repeat(549));
    writeFileSync(path.join(src, 'features/planning/example.css'), '\n'.repeat(749));
    assert.match(run(), /Architecture checks passed/);
    writeFileSync(path.join(src, 'features/planning/Example.tsx'), '\n'.repeat(550));
    assert.throws(run, /550.*shared components/);
    writeFileSync(path.join(src, 'features/planning/Example.tsx'), 'export {};');
    writeFileSync(path.join(src, 'features/planning/example.css'), '\n'.repeat(750));
    assert.throws(run, /750.*paperPrimitives/);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

it('loads each global shared stylesheet once and migrates the existing paper and form styles', () => {
  const src = path.join(root, 'apps/web/src');
  function files(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const file = path.join(dir, entry.name);
      return entry.isDirectory() ? files(file) : /\.(tsx?|css)$/.test(file) ? [file] : [];
    });
  }
  const imports = files(src).flatMap(file => importTargets(readFileSync(file, 'utf8'), path.relative(src, file), src));
  for (const name of ['semiTheme', 'workbenchShell', 'paperPrimitives', 'bookSpiritMotion', 'bookSpiritPrimitives', 'editorDialog', 'streamingPreview']) {
    assert.equal(imports.filter(({ target }) => target.endsWith(`/${name}.css`)).length, 1, name);
  }
  assert.equal(existsSync(path.join(src, 'shared/ui/book-spirit/paperPrimitives.css')), false);
  assert.equal(existsSync(path.join(src, 'shared/ui/workbench/formLayout.css')), false);
  const paper = readFileSync(path.join(src, 'shared/ui/paper/paperPrimitives.css'), 'utf8');
  assert.ok(paper.split(/\r?\n/).length <= 350);
  for (const rule of ['spirit-canon', 'spirit-reading', 'spirit-version-source', 'spirit-form-grid', 'paper-split', 'paper-card', 'paper-header', 'paper-list', 'paper-empty', 'paper-form-grid']) {
    assert.match(paper, new RegExp(`\\.${rule}(?:[^\\w-]|$)`), rule);
  }
});
