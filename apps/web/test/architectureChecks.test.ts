import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkImportBoundary, checkGlobalStyles, importTargets } from '../scripts/architectureRules.mjs';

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
