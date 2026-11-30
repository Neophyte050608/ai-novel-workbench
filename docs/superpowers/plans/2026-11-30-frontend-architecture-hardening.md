# Frontend Architecture Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden the web frontend architecture by splitting large containers, moving request orchestration into domain hooks, clarifying module boundaries, separating styles, adding real lint checks, and adopting a scoped query cache.

**Architecture:** Keep the existing `app → pages → features → shared` structure. Make incremental, independently testable changes; every task must produce a working repository and an individual commit. Preserve current navigation, draft-first AI review, unsaved-edit protection, and API behavior.

**Tech Stack:** React 18, TypeScript, Vite, Semi Design, ESLint, TanStack Query, NestJS test runner via `tsx`, pnpm 9.15.0.

---

## File Structure

### New and modified files expected across the whole plan

- Modify: `apps/web/package.json` — replace placeholder lint script and add real lint/query dependencies as tasks require.
- Modify: `package.json` / `pnpm-lock.yaml` — dependency synchronization only through pnpm commands.
- Create: `apps/web/eslint.config.js` — web ESLint flat config.
- Create: `apps/web/scripts/check-architecture.mjs` — project-specific import/text boundary checks.
- Modify/Create tests under `apps/web/test/*.test.ts` and `apps/web/test/*.test.tsx` — regression and contract checks.
- Modify: `apps/web/src/app/App.tsx` — query provider setup when cache is introduced.
- Modify/Create: `apps/web/src/shared/query/*` — query client and query-key helpers.
- Modify/Create: `apps/web/src/features/chapters/*` — smaller chapter workspace components and tests.
- Modify/Create: `apps/web/src/features/scenes/*` — scene request hooks and components.
- Modify/Create: `apps/web/src/features/planning/*` — planning request hooks and components.
- Modify/Create: `apps/web/src/features/entities/*` and `apps/web/src/features/relationships/*` — boundary cleanup and query adoption.
- Modify: `apps/web/src/app/*.css` — reduce global style responsibility.
- Create/Modify: `apps/web/src/features/**/**/*.css` and `apps/web/src/shared/ui/**/*.css` — colocated component/feature styles.
- Modify: `CLAUDE.md`, `docs/development/ui-guidelines.md`, `docs/development/task-breakdown.md` — document final architecture state.
- Modify: `docs/superpowers/specs/2026-11-30-frontend-architecture-hardening-design.md` — mark final state if scope changes.

## Validation Commands

Use these repeatedly after each task, selecting the smallest useful subset first and the full set before committing:

```bash
pnpm --filter @ai-novel/web lint
pnpm typecheck
pnpm --filter @ai-novel/web exec tsc --noEmit --incremental false --noUnusedLocals --noUnusedParameters
pnpm --filter @ai-novel/api exec tsx --test /Users/bytedance/bits/My/ai-novel-workbench/apps/api/src/modules/*/*.spec.ts /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/*.test.ts /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/*.test.tsx
pnpm build
git diff --check
git diff --cached --check
```

Do not run the database-writing provider smoke test unless the user asks.

---

### Task 1: Real Web Lint and Architecture Checks

**Files:**
- Modify: `apps/web/package.json`
- Modify: `package.json`
- Modify: `pnpm-lock.yaml`
- Create: `apps/web/eslint.config.js`
- Create: `apps/web/scripts/check-architecture.mjs`
- Test: `apps/web/test/architectureChecks.test.ts`

- [ ] **Step 1: Install lint dependencies with pnpm**

Run:

```bash
pnpm add -D --filter @ai-novel/web eslint @eslint/js typescript-eslint eslint-plugin-react-hooks eslint-plugin-react-refresh globals
```

Expected: `apps/web/package.json` and `pnpm-lock.yaml` update. No source code changes yet.

- [ ] **Step 2: Write architecture check tests first**

Create `apps/web/test/architectureChecks.test.ts`:

```ts
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';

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
```

- [ ] **Step 3: Run test to verify it fails before implementation**

Run:

```bash
pnpm --filter @ai-novel/api exec tsx --test /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/architectureChecks.test.ts
```

Expected: FAIL because `apps/web/scripts/check-architecture.mjs` does not exist and lint script is still placeholder.

- [ ] **Step 4: Add ESLint config**

Create `apps/web/eslint.config.js`:

```js
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage', '*.tsbuildinfo'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}', 'test/**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser, ...globals.node },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      }],
    },
  },
);
```

- [ ] **Step 5: Add custom architecture checker**

Create `apps/web/scripts/check-architecture.mjs`:

```js
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, dirname, normalize } from 'node:path';

const root = process.cwd();
const srcRoot = join(root, 'apps/web/src');
const errors = [];

function walk(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) return walk(path);
    return /\.(ts|tsx|css)$/.test(path) ? [path] : [];
  });
}

function layerOf(file) {
  const rel = normalize(relative(srcRoot, file));
  if (rel.startsWith('app/')) return 'app';
  if (rel.startsWith('pages/')) return 'pages';
  if (rel.startsWith('features/')) return 'features';
  if (rel.startsWith('shared/')) return 'shared';
  return 'other';
}

function resolveImport(fromFile, specifier) {
  if (!specifier.startsWith('.')) return undefined;
  const target = normalize(join(dirname(fromFile), specifier));
  if (!target.startsWith(srcRoot)) return undefined;
  return target;
}

function report(file, message) {
  errors.push(`${relative(root, file)}: ${message}`);
}

for (const file of walk(srcRoot)) {
  const rel = relative(root, file);
  const source = readFileSync(file, 'utf8');
  const layer = layerOf(file);
  const importRegex = /import\s+(?:type\s+)?(?:[^'\"]+\s+from\s+)?['\"]([^'\"]+)['\"]/g;
  for (const match of source.matchAll(importRegex)) {
    const target = resolveImport(file, match[1]);
    if (!target) continue;
    const targetLayer = layerOf(target);
    if (layer === 'shared' && targetLayer === 'features') report(file, `shared must not import feature module: ${match[1]}`);
    if (layer === 'features' && (targetLayer === 'pages' || targetLayer === 'app')) report(file, `feature must not import ${targetLayer}: ${match[1]}`);
    if (layer === 'pages' && targetLayer === 'app') report(file, `page must not import app layer: ${match[1]}`);
  }
  if (/SideSheet|Drawer/.test(source) && /features\/.test(rel)) report(file, 'feature code must not reintroduce SideSheet/Drawer');
  if (/(刷新资料|重新加载|刷新数据)/.test(source)) report(file, 'business UI must not add permanent manual refresh copy');
  if (layer === 'pages' && /shared\/api|api(Get|Post|Patch|Delete)/.test(source)) report(file, 'pages must not call shared/api directly');
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

console.log('Architecture checks passed');
```

- [ ] **Step 6: Update web lint script**

Modify `apps/web/package.json` script:

```json
"lint": "eslint . && node scripts/check-architecture.mjs"
```

- [ ] **Step 7: Fix lint errors with minimal source changes**

Run:

```bash
pnpm --filter @ai-novel/web lint
```

Expected initially: either PASS or a finite list of unused imports / hook dependency issues. For each error, remove unused imports, add missing hook dependencies, or narrow types without changing behavior. Do not disable rules globally to hide real issues.

- [ ] **Step 8: Run task validation**

Run:

```bash
pnpm --filter @ai-novel/web lint
pnpm --filter @ai-novel/api exec tsx --test /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/architectureChecks.test.ts
git diff --check
```

Expected: all pass.

- [ ] **Step 9: Commit Task 1**

Run:

```bash
git add apps/web/package.json package.json pnpm-lock.yaml apps/web/eslint.config.js apps/web/scripts/check-architecture.mjs apps/web/test/architectureChecks.test.ts
git commit -m "chore: add frontend architecture lint checks"
```

---

### Task 2: Split Chapter Workspace Components

**Files:**
- Modify: `apps/web/src/features/chapters/ChapterWorkspace.tsx`
- Create: `apps/web/src/features/chapters/ChapterBodyPanel.tsx`
- Create: `apps/web/src/features/chapters/ChapterFlowPanel.tsx`
- Create: `apps/web/src/features/chapters/ChapterSummaryPanel.tsx`
- Create: `apps/web/src/features/chapters/ChapterVersionPanel.tsx`
- Create: `apps/web/src/features/chapters/ChapterEditorDialogs.tsx`
- Test: `apps/web/test/writingProgress.test.ts`
- Test: `apps/web/test/planningResourceBehavior.test.tsx`

- [ ] **Step 1: Add a container-size contract test**

Append to `apps/web/test/writingProgress.test.ts`:

```ts
import { readFileSync } from 'node:fs';

it('keeps ChapterWorkspace focused as a composition container', () => {
  const source = readFileSync('/Users/bytedance/bits/My/ai-novel-workbench/apps/web/src/features/chapters/ChapterWorkspace.tsx', 'utf8');
  const lineCount = source.split('\n').length;
  assert.ok(lineCount <= 850, `ChapterWorkspace should stay below 850 lines, got ${lineCount}`);
  assert.match(source, /ChapterBodyPanel/);
  assert.match(source, /ChapterFlowPanel/);
  assert.match(source, /ChapterSummaryPanel/);
  assert.match(source, /ChapterVersionPanel/);
});
```

If `assert` is not already imported in that file, add:

```ts
import assert from 'node:assert/strict';
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
pnpm --filter @ai-novel/api exec tsx --test /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/writingProgress.test.ts
```

Expected: FAIL because `ChapterWorkspace.tsx` is still above 850 lines and the new component names are absent.

- [ ] **Step 3: Extract body UI into `ChapterBodyPanel.tsx`**

Move only JSX and local presentational helpers related to chapter body editing from `ChapterWorkspace.tsx` into:

```tsx
import { Button, Card, Space, Typography } from '@douyinfe/semi-ui';
import type { ChapterBodySession } from './hooks/useChapterBodySession';

const { Text } = Typography;

export function ChapterBodyPanel({ bodySession }: { bodySession: ChapterBodySession }) {
  return (
    <Card className="spirit-workbench-card" title="章节正文">
      <Space vertical align="start" spacing={12} style={{ width: '100%' }}>
        <Text type="secondary">编辑正文、保存版本并按需激活为当前正文。</Text>
        <textarea
          className="chapter-body-editor"
          value={bodySession.bodyDraft}
          onChange={(event) => bodySession.updateBodyDraft(event.target.value)}
        />
        <Space>
          <Button theme="solid" onClick={() => void bodySession.saveBodyVersion()} loading={bodySession.savingBody}>
            保存正文版本
          </Button>
          <Button onClick={() => bodySession.resetBodyDraft()} disabled={!bodySession.isDirty}>
            放弃修改
          </Button>
        </Space>
      </Space>
    </Card>
  );
}
```

If the exact session property names differ, export a matching `ChapterBodySession` type from `useChapterBodySession.ts` and pass the existing methods without renaming behavior.

- [ ] **Step 4: Extract flow UI into `ChapterFlowPanel.tsx`**

Move scene list, scene-to-chapter assembly controls, and selected scene routing UI into `ChapterFlowPanel.tsx`. The component interface must be explicit:

```tsx
import type { ReactNode } from 'react';

export type ChapterFlowPanelProps = {
  sceneList: ReactNode;
  sceneResourcePanel: ReactNode;
  assemblyActions: ReactNode;
};

export function ChapterFlowPanel({ sceneList, sceneResourcePanel, assemblyActions }: ChapterFlowPanelProps) {
  return (
    <div className="chapter-flow-panel">
      <div className="chapter-flow-panel__scenes">{sceneList}</div>
      <div className="chapter-flow-panel__resources">{sceneResourcePanel}</div>
      <div className="chapter-flow-panel__actions">{assemblyActions}</div>
    </div>
  );
}
```

Do not move data fetching in this step; only move JSX composition.

- [ ] **Step 5: Extract summary and version panels**

Create `ChapterSummaryPanel.tsx` and `ChapterVersionPanel.tsx` as presentational wrappers around the existing summary and version JSX. Use explicit props and keep API calls in existing hooks.

- [ ] **Step 6: Extract editor dialogs**

Create `ChapterEditorDialogs.tsx` to group the existing `EditorDialog` instances for scene plan/version/summary/handoff editing. Keep all dirty guard callbacks and save handlers passed in from `ChapterWorkspace`.

- [ ] **Step 7: Replace inline JSX in `ChapterWorkspace.tsx`**

Import and use the new components. `ChapterWorkspace.tsx` should own orchestration only: selected ids, hook calls, navigation integration, and passing handlers.

- [ ] **Step 8: Run focused tests**

Run:

```bash
pnpm --filter @ai-novel/api exec tsx --test /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/writingProgress.test.ts /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/planningResourceBehavior.test.tsx
pnpm --filter @ai-novel/web lint
pnpm --filter @ai-novel/web exec tsc --noEmit --incremental false --noUnusedLocals --noUnusedParameters
```

Expected: all pass.

- [ ] **Step 9: Commit Task 2**

Run:

```bash
git add apps/web/src/features/chapters apps/web/test/writingProgress.test.ts apps/web/test/planningResourceBehavior.test.tsx
git commit -m "refactor: split chapter workspace panels"
```

---

### Task 3: Move Request Orchestration Into Domain Hooks

**Files:**
- Modify: `apps/web/src/features/scenes/SceneWorkspace.tsx`
- Create: `apps/web/src/features/scenes/useSceneWorkspace.ts`
- Modify: `apps/web/src/features/planning/PlanningWorkspace.tsx`
- Create: `apps/web/src/features/planning/usePlanningWorkspace.ts`
- Modify: `apps/web/src/features/entities/useEntityModule.ts`
- Test: `apps/web/test/queryRecovery.test.ts`
- Test: `apps/web/test/planningResourceBehavior.test.tsx`

- [ ] **Step 1: Add request-orchestration contract tests**

Append to `apps/web/test/queryRecovery.test.ts`:

```ts
import { readFileSync } from 'node:fs';

it('keeps SceneWorkspace free of direct request orchestration', () => {
  const source = readFileSync('/Users/bytedance/bits/My/ai-novel-workbench/apps/web/src/features/scenes/SceneWorkspace.tsx', 'utf8');
  assert.ok(source.split('\n').length <= 720, 'SceneWorkspace should be reduced after extracting request orchestration');
  assert.doesNotMatch(source, /Promise\.all|requestVersion|scopeEpoch/);
  assert.match(source, /useSceneWorkspace/);
});

it('keeps PlanningWorkspace delegated to a domain hook', () => {
  const source = readFileSync('/Users/bytedance/bits/My/ai-novel-workbench/apps/web/src/features/planning/PlanningWorkspace.tsx', 'utf8');
  assert.match(source, /usePlanningWorkspace/);
});
```

Ensure `assert` is imported:

```ts
import assert from 'node:assert/strict';
```

- [ ] **Step 2: Run tests to verify failure**

Run:

```bash
pnpm --filter @ai-novel/api exec tsx --test /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/queryRecovery.test.ts
```

Expected: FAIL because hooks do not exist or workspaces still contain request orchestration markers.

- [ ] **Step 3: Create `useSceneWorkspace.ts`**

Move scene workspace loading, selection, save/delete/apply synchronization, error state, and request-version protection into `useSceneWorkspace(projectId)`. Export a typed view model:

```ts
export type SceneWorkspaceState = {
  loading: boolean;
  error?: string;
  scenes: Scene[];
  selectedScene?: Scene;
  selectedSceneId?: string;
  selectScene: (sceneId: string) => void;
  retry: () => void;
};

export function useSceneWorkspace(projectId: string): SceneWorkspaceState {
  // Move existing SceneWorkspace state and effects here.
  // Keep current cancellation/version behavior unchanged.
}
```

Use the existing scene API module; do not create new backend endpoints.

- [ ] **Step 4: Replace orchestration in `SceneWorkspace.tsx`**

`SceneWorkspace.tsx` should call `useSceneWorkspace(projectId)` and render from the returned view model. It may keep local UI-only state such as dialog open/closed flags.

- [ ] **Step 5: Create `usePlanningWorkspace.ts`**

Move planning volume/plan loading, archive toggles, request scope, late-result rejection, mutation recovery, and selection logic into `usePlanningWorkspace(projectId)`. Return explicit commands such as `selectVolume`, `selectPlan`, `savePlan`, `createPlan`, `retry`.

- [ ] **Step 6: Replace orchestration in `PlanningWorkspace.tsx`**

Keep presentational layout in `PlanningWorkspace.tsx`; call `usePlanningWorkspace(projectId)` for all data and mutations.

- [ ] **Step 7: Run focused regression tests**

Run:

```bash
pnpm --filter @ai-novel/api exec tsx --test /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/queryRecovery.test.ts /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/planningResourceBehavior.test.tsx
pnpm --filter @ai-novel/web lint
pnpm --filter @ai-novel/web exec tsc --noEmit --incremental false --noUnusedLocals --noUnusedParameters
```

Expected: all pass; existing planning stale-result tests must remain green.

- [ ] **Step 8: Commit Task 3**

Run:

```bash
git add apps/web/src/features/scenes apps/web/src/features/planning apps/web/src/features/entities/useEntityModule.ts apps/web/test/queryRecovery.test.ts apps/web/test/planningResourceBehavior.test.tsx
git commit -m "refactor: move workspace requests into domain hooks"
```

---

### Task 4: Clarify Cross-Feature Boundaries

**Files:**
- Modify: `apps/web/scripts/check-architecture.mjs`
- Modify files reported by the checker under `apps/web/src/features/**`
- Test: `apps/web/test/architectureChecks.test.ts`

- [ ] **Step 1: Extend boundary checker for feature-to-feature internals**

Modify `apps/web/scripts/check-architecture.mjs` by adding feature namespace detection:

```js
function featureName(file) {
  const rel = normalize(relative(srcRoot, file));
  const parts = rel.split('/');
  return parts[0] === 'features' ? parts[1] : undefined;
}
```

Inside the import loop, add:

```js
const sourceFeature = featureName(file);
const targetFeature = target ? featureName(target) : undefined;
if (sourceFeature && targetFeature && sourceFeature !== targetFeature) {
  const allowed = new Set([
    'projects:workspace',
    'projects:shelf',
    'relationships:entities',
  ]);
  const key = `${sourceFeature}:${targetFeature}`;
  if (!allowed.has(key)) report(file, `unexpected cross-feature import into ${targetFeature}: ${match[1]}`);
}
```

- [ ] **Step 2: Run checker to find actual boundary violations**

Run:

```bash
node apps/web/scripts/check-architecture.mjs
```

Expected: likely FAIL with a finite list of cross-feature imports.

- [ ] **Step 3: Fix each violation by moving coordination upward or extracting neutral types**

For each reported violation:

1. If it is UI coordination, move the callback to `ProjectWorkspace.tsx` or the common parent.
2. If it is a shared type with no business behavior, move the type to a neutral `shared` or local domain contract only when both sides truly need it.
3. If it is a false positive legitimate workflow, add a specific allowed pair with a comment in the checker explaining the workflow.

Do not add barrel files that simply hide the original dependency.

- [ ] **Step 4: Run architecture test and lint**

Run:

```bash
pnpm --filter @ai-novel/api exec tsx --test /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/architectureChecks.test.ts
pnpm --filter @ai-novel/web lint
pnpm typecheck
```

Expected: all pass.

- [ ] **Step 5: Commit Task 4**

Run:

```bash
git add apps/web/scripts/check-architecture.mjs apps/web/src apps/web/test/architectureChecks.test.ts
git commit -m "refactor: enforce frontend feature boundaries"
```

---

### Task 5: Separate Global, Shared, and Feature Styles

**Files:**
- Modify: `apps/web/src/app/app.css`
- Modify: `apps/web/src/app/prototypeTheme.css`
- Modify: `apps/web/src/app/businessLayout.css`
- Create/Modify: `apps/web/src/shared/ui/workbench/*.css`
- Create/Modify: `apps/web/src/features/**/*.css`
- Test: `apps/web/test/editorDialogContract.test.ts`
- Test: `apps/web/test/architectureChecks.test.ts`

- [ ] **Step 1: Add CSS ownership contract test**

Append to `apps/web/test/architectureChecks.test.ts`:

```ts
import { readFileSync } from 'node:fs';

it('keeps global app.css below the global-style budget', () => {
  const source = readFileSync(`${root}/apps/web/src/app/app.css`, 'utf8');
  const lineCount = source.split('\n').length;
  assert.ok(lineCount <= 900, `app.css should stay below 900 lines after style ownership split, got ${lineCount}`);
});
```

- [ ] **Step 2: Run test to verify failure**

Run:

```bash
pnpm --filter @ai-novel/api exec tsx --test /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/architectureChecks.test.ts
```

Expected: FAIL because `app.css` is currently above the style budget.

- [ ] **Step 3: Move workbench shell styles**

Move `.workbench-*`, `.module-*`, and shared shell selectors from `apps/web/src/app/app.css` into existing or new files under `apps/web/src/shared/ui/workbench/`. Import them from the owning component or existing workbench index.

- [ ] **Step 4: Move feature styles**

Move selectors that clearly belong to chapters, scenes, planning, entities, relationships, settings, or project dossier into CSS files colocated with those features. Import the new CSS from the feature component entry file.

- [ ] **Step 5: Keep only global responsibilities in app styles**

After migration, `apps/web/src/app/app.css` should contain app shell, body/root defaults, global tokens usage, and truly global Semi corrections only.

- [ ] **Step 6: Run DOM and style contract tests**

Run:

```bash
pnpm --filter @ai-novel/api exec tsx --test /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/editorDialogContract.test.ts /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/architectureChecks.test.ts
pnpm --filter @ai-novel/web lint
pnpm build
```

Expected: all pass. Build CSS order must not produce missing-class errors.

- [ ] **Step 7: Manually smoke visual routes in browser**

Start dev server only if needed:

```bash
pnpm dev:web
```

Open the app and inspect: shelf, project dossier, planning, chapters, scenes, entities, relationships, settings. Record in the final reply whether real browser visual smoke was performed. Do not claim screenshot-perfect validation unless screenshots were actually compared.

- [ ] **Step 8: Commit Task 5**

Run:

```bash
git add apps/web/src/app apps/web/src/shared/ui apps/web/src/features apps/web/test/editorDialogContract.test.ts apps/web/test/architectureChecks.test.ts
git commit -m "refactor: split frontend style ownership"
```

---

### Task 6: Adopt Scoped Query Cache

**Files:**
- Modify: `apps/web/package.json`
- Modify: `pnpm-lock.yaml`
- Modify: `apps/web/src/app/App.tsx`
- Create: `apps/web/src/shared/query/client.tsx`
- Create: `apps/web/src/shared/query/keys.ts`
- Modify: selected feature hooks from Tasks 2-3
- Test: `apps/web/test/queryRecovery.test.ts`
- Test: `apps/web/test/planningResourceBehavior.test.tsx`

- [ ] **Step 1: Install query dependency**

Run:

```bash
pnpm add --filter @ai-novel/web @tanstack/react-query
```

Expected: `apps/web/package.json` and `pnpm-lock.yaml` update.

- [ ] **Step 2: Add query provider**

Create `apps/web/src/shared/query/client.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function AppQueryProvider({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

export { queryClient };
```

Modify `apps/web/src/app/App.tsx` to wrap the existing layout:

```tsx
import { AppQueryProvider } from '../shared/query/client';

export function App() {
  // existing hooks stay here
  return (
    <AppQueryProvider>
      <Layout className="book-spirit-app" data-spirit-theme={theme} style={{ minHeight: '100vh' }}>
        {/* existing content */}
      </Layout>
    </AppQueryProvider>
  );
}
```

- [ ] **Step 3: Add typed query keys**

Create `apps/web/src/shared/query/keys.ts`:

```ts
export const queryKeys = {
  projects: () => ['projects'] as const,
  project: (projectId: string) => ['projects', projectId] as const,
  planning: (projectId: string) => ['projects', projectId, 'planning'] as const,
  chapters: (projectId: string) => ['projects', projectId, 'chapters'] as const,
  scenes: (projectId: string) => ['projects', projectId, 'scenes'] as const,
  entities: (projectId: string, kind: string) => ['projects', projectId, 'entities', kind] as const,
  relationships: (projectId: string) => ['projects', projectId, 'relationships'] as const,
};
```

- [ ] **Step 4: Add cache-scope tests**

Append to `apps/web/test/queryRecovery.test.ts`:

```ts
import { queryKeys } from '../src/shared/query/keys';

it('scopes query keys by project and resource kind', () => {
  assert.notDeepEqual(queryKeys.chapters('project-a'), queryKeys.chapters('project-b'));
  assert.notDeepEqual(queryKeys.entities('project-a', 'characters'), queryKeys.entities('project-a', 'locations'));
  assert.deepEqual(queryKeys.relationships('project-a'), ['projects', 'project-a', 'relationships']);
});
```

- [ ] **Step 5: Migrate read-only lists first**

Start with low-risk reads: project collection list, entities lists, relationships list. Replace mount-time effects with `useQuery` while preserving explicit error UI and existing retry buttons. Do not let query data overwrite local dirty editor buffers.

- [ ] **Step 6: Migrate planning and scene hooks carefully**

Use `useQuery` for scoped reads and `useMutation` for saves/deletes/apply actions. On mutation success, update local selection consistently and invalidate only relevant keys, for example:

```ts
queryClient.invalidateQueries({ queryKey: queryKeys.planning(projectId) });
```

Keep existing request guards where they protect editor-local state; query cache does not replace dirty-edit protection.

- [ ] **Step 7: Run query regression tests**

Run:

```bash
pnpm --filter @ai-novel/api exec tsx --test /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/queryRecovery.test.ts /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/planningResourceBehavior.test.tsx
pnpm --filter @ai-novel/web lint
pnpm typecheck
```

Expected: all pass.

- [ ] **Step 8: Commit Task 6**

Run:

```bash
git add apps/web/package.json pnpm-lock.yaml apps/web/src/app/App.tsx apps/web/src/shared/query apps/web/src/features apps/web/test/queryRecovery.test.ts apps/web/test/planningResourceBehavior.test.tsx
git commit -m "feat: add scoped frontend query cache"
```

---

### Task 7: Documentation and Full Regression

**Files:**
- Modify: `CLAUDE.md`
- Modify: `docs/development/ui-guidelines.md`
- Modify: `docs/development/task-breakdown.md`
- Create: `docs/development/frontend-architecture-hardening.md`
- Modify: `docs/superpowers/specs/2026-11-30-frontend-architecture-hardening-design.md`
- Modify: `docs/superpowers/plans/2026-11-30-frontend-architecture-hardening.md`

- [ ] **Step 1: Write frontend hardening documentation**

Create `docs/development/frontend-architecture-hardening.md`:

```md
# 前端架构硬化

## 当前分层

前端保持 `app → pages → features → shared` 分层。`app` 负责应用外壳和全局 provider，`pages` 组合页面入口，`features` 拥有领域 UI、领域 Hook 和 API 调用，`shared` 只放跨领域基础设施和通用 UI。

## 导航和编辑保护

`features/projects/workspace/useProjectNavigation.ts` 统一协调书架、创建页、工作台栏目、URL/history 和未保存编辑保护。各编辑器通过 `shared/hooks/unsavedChangesRegistry.ts` 注册脏状态，导航协调器负责确认和丢弃。

## 数据读取和缓存

服务端读取使用 TanStack Query。查询键必须包含 projectId 和资源作用域。Query 缓存只保存服务端快照，不接管正文缓冲、AI 草稿编辑器或未保存保护。保存、应用和删除后由领域 Hook 失效相关查询。

## 领域边界

业务组件不得直接越过领域边界访问另一个 feature 的内部实现。跨领域跳转由 `ProjectWorkspace` 或明确 callback 协调。`shared` 不得导入 `features`。

## 样式归属

全局 CSS 只保留 app 外壳、基础主题和全局 Semi 修正。共享组件样式放在 `shared/ui`，领域样式放在对应 `features` 目录。

## 检查命令

- `pnpm --filter @ai-novel/web lint`
- `pnpm typecheck`
- `pnpm --filter @ai-novel/web exec tsc --noEmit --incremental false --noUnusedLocals --noUnusedParameters`
- API service specs 与全部 Web TS/TSX 测试
- `pnpm build`
```

- [ ] **Step 2: Update existing docs**

Update `CLAUDE.md` architecture section to mention the query cache, lint checks, and style ownership. Update `docs/development/ui-guidelines.md` to state that feature styles must be colocated. Update `docs/development/task-breakdown.md` under `P1：前端代码架构重组` with completed hardening tasks.

- [ ] **Step 3: Run full validation**

Run:

```bash
pnpm --filter @ai-novel/web lint
pnpm typecheck
pnpm --filter @ai-novel/web exec tsc --noEmit --incremental false --noUnusedLocals --noUnusedParameters
pnpm --filter @ai-novel/api exec tsx --test /Users/bytedance/bits/My/ai-novel-workbench/apps/api/src/modules/*/*.spec.ts /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/*.test.ts /Users/bytedance/bits/My/ai-novel-workbench/apps/web/test/*.test.tsx
pnpm build
git diff --check
git diff --cached --check
```

Expected: all pass. Existing build warnings may remain if they are unchanged and documented.

- [ ] **Step 4: Scan staged files for obvious secrets before final commit**

Run:

```bash
git diff --cached --name-only | grep -vE '(^|/)\.swp$|\.png$|\.jpg$|\.webp$' | xargs grep -nE 'BEGIN (RSA|OPENSSH|PRIVATE) KEY|ghp_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-proj-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}' || true
```

Expected: no secret-looking matches.

- [ ] **Step 5: Commit Task 7**

Run:

```bash
git add CLAUDE.md docs/development/ui-guidelines.md docs/development/task-breakdown.md docs/development/frontend-architecture-hardening.md docs/superpowers/specs/2026-11-30-frontend-architecture-hardening-design.md docs/superpowers/plans/2026-11-30-frontend-architecture-hardening.md
git commit -m "docs: document frontend architecture hardening"
```

---

## Final Response Checklist

After Task 7, report:

- Commit hashes for each task.
- Validation commands run and results.
- Whether real browser visual smoke was performed.
- Any remaining local untracked files, especially `.swp`.
- Whether changes were pushed; do not push unless the user explicitly asks.

## Execution Status

Implemented in separate commits through Task 7. Query cache adoption established provider, scoped keys, and project/taxonomy reads first; editor-local state remains outside cache.
