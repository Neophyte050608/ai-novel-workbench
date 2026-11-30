import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const root = '/Users/bytedance/bits/My/ai-novel-workbench';

function runArchitectureCheck() {
  return execFileSync('node', ['apps/web/scripts/check-architecture.mjs'], {
    cwd: root,
    encoding: 'utf8',
  });
}

describe('frontend architecture checks', () => {
  it('exposes a real web lint script', () => {
    const pkg = JSON.parse(readFileSync(`${root}/apps/web/package.json`, 'utf8')) as { scripts: Record<string, string> };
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
  const source = readFileSync(`${root}/apps/web/src/app/app.css`, 'utf8');
  const lineCount = source.split('\n').length;
  assert.ok(lineCount <= 900, `app.css should stay below 900 lines after style ownership split, got ${lineCount}`);
});
