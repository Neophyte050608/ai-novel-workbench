# Frontend Architecture Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the frontend's oversized project and chapter components into focused pages, domain workflows, pure adapters, and presentational components without changing existing product behavior.

**Architecture:** Preserve the current book-spirit UI and API contracts. Add behavior tests before each migration, move ownership out of `ProjectList.tsx` and `ChapterWorkspace.tsx`, then converge URL/history writes in one project navigation coordinator. Use React hooks for local domain state; do not add a router or global store in this phase.

**Tech Stack:** React 18, TypeScript, Vite 6, Semi Design, node:test through tsx, React Testing Library, jsdom, CSS custom properties.

---

## Read first and working-tree contract

Read before changing code:

- `AGENT.md`, especially frontend, documentation, and interaction rules.
- `docs/development/interaction-principles.md`.
- `docs/superpowers/specs/2026-11-28-frontend-architecture-refactor-design.md`.
- `docs/superpowers/specs/2026-11-28-book-spirit-workbench-redesign.md` for the already-approved visual direction.
- `docs/development/task-breakdown.md`.
- `apps/web/src/shared/navigation/workspaceLocation.ts`.
- `apps/web/src/shared/hooks/useUnsavedChangesGuard.ts`.

The working tree already contains the user's uncommitted book-spirit redesign. Treat the **current files**, not `HEAD`, as the behavior baseline. Never use `git reset`, `git checkout --`, `git restore`, `git clean`, or a whole-file overwrite to discard an existing change. Read a target before editing or moving it. Use exact scoped `git add` paths; never `git add .`.

The baseline was measured on 2026-11-28:

- `pnpm typecheck`: PASS for API and web.
- `(cd apps/api && pnpm exec tsx --test ../web/test/*.test.ts)`: PASS, 33 tests.
- `pnpm build`: PASS; existing Vite warnings report a JS chunk larger than 500 kB. Bundle optimization is outside this plan.
- Browser verification has not been performed yet; do not describe the UI as browser-verified.
- The build touched tracked `apps/web/tsconfig.tsbuildinfo`. Leave it uncommitted unless its owner explicitly chooses otherwise.

The ten tasks form three independently verifiable batches: 1–3 (baseline and page shell), 4–6 (entity and project flows), and 7–10 (writing and final cleanup). Pause between batches to review behavior and diffs. Commit commands are examples for an authorized baseline and authorized implementation commits only.

Every task ends with its named tests and `pnpm --filter @ai-novel/web typecheck`. A task that changes application entry points, shared styles, or cross-domain behavior also runs `pnpm build` and the entire frontend suite: use `../web/test/*.test.ts` until the first `.test.tsx` is added, then include both globs. Do not commit if any newly introduced check fails. Do not claim a skipped browser check passed.

## Locked file map

### New files

- `apps/web/test/setupDom.ts` — initialize a local jsdom document for node:test.
- `apps/web/test/projectNavigation.test.ts` — location merge, restoration, and browser history behavior.
- `apps/web/test/entityAdapters.test.ts` — existing entity-to-record and form-to-DTO behavior.
- `apps/web/test/entityModuleBehavior.test.tsx` — entity selection, dirty-edit protection, and stale-load protection.
- `apps/web/test/projectDraftWorkflow.test.tsx` — real generation/apply request order using injected feature APIs.
- `apps/web/test/writingRules.test.ts` — scene progress, filters, draft scope, and structured field conversion.
- `apps/web/test/chapterSceneBehavior.test.tsx` — chapter/scene selection and preservation of unsaved text.
- `apps/web/test/architectureBoundaries.test.ts` — module dependency and no-legacy-giant-file checks.
- `apps/web/src/pages/NovelWorkspacePage.tsx` — choose shelf/create/workspace and coordinate project navigation.
- `apps/web/src/pages/SettingsRoutePage.tsx` — page-level wrapper for the existing settings feature.
- `apps/web/src/features/projects/workspace/navigation.ts` — typed `WorkspaceSection`, domain location patches, and pure merge functions.
- `apps/web/src/features/projects/workspace/useProjectNavigation.ts` — sole project-level URL/history/popstate coordinator.
- `apps/web/src/features/projects/workspace/workspaceNavigation.ts` — existing three nav groups and count decoration.
- `apps/web/src/features/projects/workspace/ProjectWorkspace.tsx` — compose project modules inside `WorkbenchShell`.
- `apps/web/src/features/projects/shelf/ProjectShelf.tsx` — project list and current-project display.
- `apps/web/src/features/projects/useProjectCollection.ts` — project and taxonomy requests, mutations, and refresh.
- `apps/web/src/features/projects/create/ProjectCreatePage.tsx` — existing manual/AI creation container.
- `apps/web/src/features/projects/create/projectCreateInput.ts` — pure creation DTO normalization.
- `apps/web/src/features/projects/dossier/ProjectDossier.tsx` — project edit surface and AI modal composition.
- `apps/web/src/features/projects/dossier/projectDossierModel.ts` — field groups and filled/unfilled projection.
- `apps/web/src/features/projects/dossier/useProjectProfileDrafts.ts` — existing-project draft generation, editing, selection, apply, and discard.
- `apps/web/src/features/projects/ProjectProfileAiWorkspace.tsx` — retained review components; move their imports with dossier/create owners, not merely to satisfy a directory tree.
- `apps/web/src/features/projects/ProjectProfileAiCreatePanel.tsx` — retained AI creation view; move its imports with the creation workflow, not merely to satisfy a directory tree.
- `apps/web/src/features/entities/types.ts` — entity/relationship DTOs moved out of project types.
- `apps/web/src/features/entities/api.ts` — existing entity/relationship endpoints moved verbatim from projects.
- `apps/web/src/features/entities/model.ts` — shared detail/filter/form view model.
- `apps/web/src/features/entities/adapters.ts` — entity/profile/form transformations.
- `apps/web/src/features/entities/config.ts` — existing module, field, and subresource configuration.
- `apps/web/src/features/entities/relationships.ts` — target types, dedicated-route rules, and display projections.
- `apps/web/src/features/entities/useEntityModule.ts` — list/detail selection and edit-session workflow.
- `apps/web/src/features/entities/EntityModule.tsx` — entity archive composition.
- `apps/web/src/features/entities/SubResourceSection.tsx` — existing subresource editor.
- `apps/web/src/features/entities/EntityRelationsPanel.tsx` — existing generic relationship editor.
- `apps/web/src/features/entities/GroupedFields.tsx` — entity `GroupedForm` and `GroupedDetails`. The shared `ModuleShell` lives in `apps/web/src/shared/ui/workbench/ModuleShell.tsx`.
- `apps/web/src/features/ai-drafts/draftReview.ts` — pure draft scope, JSON object parsing, and preview helpers.
- `apps/web/src/features/scenes/sceneResourceModel.ts` — shared scene resource types, initial values, and form-to-input conversion.
- `apps/web/src/features/scenes/SceneResourcePanels.tsx` — plan/version/summary/handoff panels and shared item rendering.
- `apps/web/src/features/scenes/SceneResourceForm.tsx` — existing four scene resource forms.
- `apps/web/src/features/chapters/chapterWritingRules.ts` — scene progress, filters, next suggestions, and chapter form conversion.
- `apps/web/src/features/chapters/useChapterCollection.ts` — chapter list/selection/profile plus request sequencing.
- `apps/web/src/features/chapters/useChapterSceneFlow.ts` — selected chapter's scenes/resources plus request sequencing.
- `apps/web/src/features/chapters/ChapterBodyPanel.tsx` — existing body/version save controls.
- `apps/web/src/features/chapters/ChapterSummaryPanel.tsx` — existing chapter summary list.
- `apps/web/src/features/chapters/ChapterWritingFlowPanel.tsx` — existing scene list/detail composition.
- `apps/web/src/features/chapters/ChapterContextPanel.tsx` — existing blockers, warnings, and next-action panel.
- `apps/web/src/features/chapters/ChapterEditorSheets.tsx` — chapter/scene metadata and summary SideSheets.
- `apps/web/src/features/chapters/ChapterAiDraftSheets.tsx` — existing draft queue and JSON editor, backed by shared draft helpers.
- `apps/web/src/features/chapters/useChapterDraftReview.ts` — chapter-scoped draft requests and review session.
- `apps/web/src/features/chapters/useChapterBody.ts` — chapter text editing, version operations, and assembly.
- `apps/web/src/features/chapters/useChapterSummary.ts` — chapter summary edit and lifecycle.
- `apps/web/src/app/styles.css` — import shared, project, entity, chapter, scene, planning, and settings styles for the application entry only.
- `apps/web/src/app/styles/tokens.css` — existing spirit variables and shared primitives.
- `apps/web/src/app/styles/shell.css` — existing app/workbench shells and responsive rules.
- `apps/web/src/features/projects/project.css` — existing shelf/create/dossier/project-AI styles.
- `apps/web/src/features/entities/entities.css` — existing entity/asset styles.
- `apps/web/src/features/chapters/chapters.css` — existing chapter writing styles.
- `apps/web/src/features/scenes/scenes.css` — existing scene workspace styles.
- `docs/development/frontend-architecture-refactor-baseline-2026-11-28.md` — baseline evidence and manual regression checklist.

### Files eventually removed

- `apps/web/src/features/projects/ProjectList.tsx` after `App.tsx` imports `NovelWorkspacePage` and all source-matching tests point to actual owners.
- `apps/web/src/app/app.css` only after all rules have moved to the listed stylesheets and `app/styles.css` imports them.
- Compatibility re-exports from `features/projects/api.ts` and `types.ts` after every entity consumer imports `features/entities` directly.

### Existing files preserved as behavioral sources

Move, do not rewrite from memory, the current contents of `ProjectList.tsx`, `ChapterWorkspace.tsx`, `SceneWorkspace.tsx`, `PlanningWorkspace.tsx`, `projectProfileDraftReview.ts`, `ProjectProfileAiWorkspace.tsx`, and `ProjectProfileAiCreatePanel.tsx`. The plan's interfaces define the seams; the current implementations remain the source of field labels, validation, status rules, CSS classes, and notifications.

---

### Task 1: Establish an owned baseline and a DOM test runner

**Files:**
- Modify: `apps/web/package.json`
- Modify: `pnpm-lock.yaml`
- Create: `apps/web/test/setupDom.ts`
- Create: `apps/web/test/navigationProbe.test.ts`
- Modify: `docs/development/task-breakdown.md`
- Create: `docs/development/frontend-architecture-refactor-baseline-2026-11-28.md`

- [ ] **Step 1: Inventory and stop for the baseline ownership decision**

Run `git status --short` and `git diff --stat`. Compare with the initial inventory. Ask the user to choose one of these actions before the first commit that touches already-modified UI files:

1. Commit the complete existing book-spirit redesign first as a separate baseline commit, including its intentionally tracked assets/tests/docs and excluding unrelated local artifacts.
2. Keep it uncommitted and have the user commit/save it independently before migration.
3. Explicitly allow mixed baseline-and-refactor commits, with a commit message that acknowledges both.

Do not choose on the user's behalf. Do not stash uncommitted work automatically. After a baseline commit, record its SHA in the baseline document. If the user chooses mixed commits, stage only intentional paths and list baseline content in the commit body.

- [ ] **Step 2: Record evidence and the manual regression contract**

Create the baseline document with the measured results above, current branch `book-spirit-workbench-redesign`, and this checklist:

```md
## Manual checks (run against current data, record actual results)

- [ ] Empty shelf and an existing project shelf render; no project-resource shortcut appears on the shelf.
- [ ] Manual creation selects Genre/Tag values; AI creation returns a reviewable candidate before project creation.
- [ ] Dossier edit preserves values; empty AI fields are not applied; selected edited fields are applied only after confirmation.
- [ ] Entity search/filter/select/create/edit/delete, dirty-edit cancel, subresources, and generic relationships retain behavior.
- [ ] Chapter and scene selection survives refresh; forward/back restores project/section/chapter/scene/tab.
- [ ] Scene plan/version activation, summary/handoff confirm/archive/restore retain their current meanings.
- [ ] Chapter save creates a new version; activate is separate; assembly respects hard blockers; summary rollup creates a draft summary.
- [ ] Relevant pending AI drafts can be edited/applied/discarded; generic regeneration remains a mock.
- [ ] Reduced-motion styles, keyboard tabs, and skip-to-content link remain present.

Record URL, test data names, observed result, and any pre-existing failure. Never apply, delete, or regenerate a user's real draft solely to obtain a screenshot; use a disposable local project.
```

Append a new `# P1：前端代码架构重组` section to `task-breakdown.md` with this exact initial task table and a scope note that it changes code ownership only:

```md
| 编号 | 任务 | 状态 | 验收标准 |
|---|---|---|---|
| FE-ARCH-1 | 基线与行为测试 | 进行中 | 记录真实基线；导航、实体、草案、章节规则有针对性测试 |
| FE-ARCH-2 | 页面与导航协调器 | 待做 | 页面独立于 ProjectList；URL/history 写入由协调器管理 |
| FE-ARCH-3 | 实体领域迁移 | 待做 | 实体 API、类型、转换、档案、子资源和关系迁出 projects |
| FE-ARCH-4 | 创建、卷宗与项目草案 | 待做 | 两条创建路径和草案审核行为不变 |
| FE-ARCH-5 | 章节与场景工作流 | 待做 | 选中状态、编辑会话、正文版本和草稿职责分离 |
| FE-ARCH-6 | 样式、文档与清理 | 待做 | 无巨型兼容入口；测试、类型检查、构建和可用浏览器检查有结果 |
```

- [ ] **Step 3: Install a small DOM test adapter**

Run from the repository root:

```sh
pnpm --filter @ai-novel/web add -D jsdom @testing-library/dom @testing-library/react @testing-library/user-event
```

Check the resolved packages’ Node engines and React 18 peer dependencies before accepting the lockfile. Use jsdom with default script/resource settings, never with script execution or external resource loading enabled. Do not add Jest, Vitest, a second React copy, or a global state library.

Create `setupDom.ts`:

```ts
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'navigator', 'localStorage', 'HTMLElement', 'Element', 'Node', 'Event', 'PopStateEvent', 'MutationObserver'] as const) {
  Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
}
```

Create `navigationProbe.test.ts` to prove the current location contract. Seed storage through the public API, then set the conflicting URL:

```ts
import './setupDom.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readInitialNovelLocation, resetToShelf, updateNovelLocation } from '../src/shared/navigation/workspaceLocation.ts';

test('existing URL parameters take precedence over stored project navigation', () => {
  localStorage.clear();
  updateNovelLocation({ app: 'shelf', view: 'workspace', projectId: 'stored-project', section: 'info' });
  window.history.replaceState(null, '', '/?view=workspace&projectId=url-project&section=chapters');
  const location = readInitialNovelLocation();
  assert.equal(location.projectId, 'url-project');
  assert.equal(location.section, 'chapters');
  resetToShelf('url-project');
});
```

- [ ] **Step 4: Run the probe and checks**

```sh
(cd apps/api && pnpm exec tsx --test ../web/test/navigationProbe.test.ts ../web/test/projectProfileDraftReview.test.ts)
pnpm --filter @ai-novel/web typecheck
```

Expected: PASS. The probe must leave shelf state in its test DOM. In TSX test files, import `./setupDom.ts` first, and register Testing Library `cleanup` with `afterEach` from `node:test`. Record missing browser APIs if they block a test; stub only those APIs, not the production behavior under test.

- [ ] **Step 5: Commit only after baseline ownership is resolved**

```sh
git add apps/web/package.json pnpm-lock.yaml apps/web/test/setupDom.ts apps/web/test/navigationProbe.test.ts docs/development/task-breakdown.md docs/development/frontend-architecture-refactor-baseline-2026-11-28.md
git commit -m "test: establish frontend architecture refactor baseline"
```

Do not stage `apps/web/tsconfig.tsbuildinfo`.

---

### Task 2: Create the project navigation coordinator before moving pages

**Files:**
- Modify: `apps/web/src/shared/navigation/workspaceLocation.ts`
- Create: `apps/web/src/features/projects/workspace/navigation.ts`
- Create: `apps/web/src/features/projects/workspace/useProjectNavigation.ts`
- Rename test: `apps/web/test/navigationProbe.test.ts` -> `apps/web/test/projectNavigation.test.ts`
- Extend: `apps/web/test/projectNavigation.test.ts`

- [ ] **Step 1: Write failing merge and stale-history tests**

Export `WorkspaceSection` from `shared/navigation/workspaceLocation.ts` and remove duplicate local declarations when consumers migrate. Add tests:

```ts
import { mergeProjectLocation, type ProjectLocation } from '../src/features/projects/workspace/navigation.ts';

test('a tab patch preserves the chapter and scene selection', () => {
  const current: ProjectLocation = { app: 'shelf', view: 'workspace', projectId: 'p1', section: 'chapters', chapterId: 'c1', chapterTab: 'flow', sceneId: 's1', sceneTab: 'version' };
  assert.deepEqual(mergeProjectLocation(current, { chapterTab: 'body' }), { ...current, chapterTab: 'body' });
});

test('switching projects cannot carry chapter or scene IDs across projects', () => {
  const current: ProjectLocation = { app: 'shelf', view: 'workspace', projectId: 'p1', section: 'chapters', chapterId: 'c1', sceneId: 's1' };
  assert.deepEqual(mergeProjectLocation(current, { projectId: 'p2', section: 'chapters' }), { app: 'shelf', view: 'workspace', projectId: 'p2', section: 'chapters' });
});

test('leaving the workspace clears all project-resource location fields', () => {
  const current: ProjectLocation = { app: 'shelf', view: 'workspace', projectId: 'p1', section: 'chapters', chapterId: 'c1', sceneId: 's1', volumeId: 'v1', planId: 'plan1' };
  assert.deepEqual(mergeProjectLocation(current, { view: 'shelf' }), { app: 'shelf', view: 'shelf', projectId: 'p1' });
});
```

Add a hook test for same-section history restoration:

```ts
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useProjectNavigation } from '../src/features/projects/workspace/useProjectNavigation.ts';
import { afterEach } from 'node:test';

afterEach(cleanup);
test('back restores the earlier chapter without writing a new history entry', async () => {
  localStorage.clear();
  window.history.replaceState(null, '', '/?view=workspace&projectId=p1&section=chapters&chapterId=c1');
  const { result } = renderHook(useProjectNavigation);
  act(() => result.current.navigate({ chapterId: 'c2' }, 'push'));
  assert.equal(result.current.location.chapterId, 'c2');
  const length = window.history.length;
  await act(async () => {
    const popped = new Promise<void>((done) => window.addEventListener('popstate', () => done(), { once: true }));
    window.history.back();
    await popped;
  });
  await waitFor(() => assert.equal(result.current.location.chapterId, 'c1'));
  assert.equal(window.history.length, length);
});
```

Run:

```sh
(cd apps/api && pnpm exec tsx --test ../web/test/projectNavigation.test.ts)
```

Expected: FAIL because `navigation.ts` and `useProjectNavigation.ts` do not exist. Do not add code to the old `ProjectList` to make these tests pass.

- [ ] **Step 2: Implement the typed pure merge contract**

Define:

```ts
import type { NovelLocationState } from '../../../shared/navigation/workspaceLocation';

export type ProjectLocation = Required<Pick<NovelLocationState, 'app' | 'view'>> & Omit<NovelLocationState, 'app' | 'view'>;
export type ProjectLocationPatch = Partial<NovelLocationState>;

export function mergeProjectLocation(current: ProjectLocation, patch: ProjectLocationPatch): ProjectLocation {
  const switchedProject = 'projectId' in patch && patch.projectId !== current.projectId;
  const switchedSection = 'section' in patch && patch.section !== current.section;
  const previous = switchedProject || switchedSection
    ? { app: current.app, view: current.view, projectId: current.projectId, section: current.section }
    : current;
  const next = { ...previous, ...patch, app: patch.app ?? current.app, view: patch.view ?? current.view };
  if (next.view !== 'workspace' || next.app === 'settings') return { app: next.app, view: next.view, projectId: next.projectId };
  if (next.section === 'chapters') return { app: next.app, view: next.view, projectId: next.projectId, section: next.section, chapterId: next.chapterId, chapterTab: next.chapterTab, sceneId: next.sceneId, sceneTab: next.sceneTab };
  if (next.section === 'scenes') return { app: next.app, view: next.view, projectId: next.projectId, section: next.section, chapterId: next.chapterId, sceneId: next.sceneId };
  if (next.section === 'planning') return { app: next.app, view: next.view, projectId: next.projectId, section: next.section, volumeId: next.volumeId, planId: next.planId, includeArchived: next.includeArchived };
  return { app: next.app, view: next.view, projectId: next.projectId, section: next.section };
}
```

Keep the patch-based `updateNovelLocation` for transitional callers. Add a full-replacement writer to `workspaceLocation.ts`, which persists the normalized snapshot without merging it back into storage:

```ts
export function commitNovelLocation(value: NovelLocationState, history: 'push' | 'replace' = 'replace') {
  const next = normalizeLocation(value);
  writeStoredLocation(next);
  writeUrlLocation(next, history);
}
```

Use `commitNovelLocation` in the coordinator, so omitted keys stay cleared. Export the existing URL parser for the `popstate` listener; reading a history entry must not write it back. Keep the current URL keys and the `view=create` encoding.

- [ ] **Step 3: Implement the single coordinator hook**

Expose this interface:

```ts
export function useProjectNavigation(): {
  location: ProjectLocation;
  navigate: (patch: ProjectLocationPatch, history?: 'push' | 'replace') => void;
  openShelf: (projectId?: string) => void;
  openCreate: () => void;
  openWorkspace: (projectId: string, section?: NovelLocationState['section']) => void;
  openSection: (section: NonNullable<NovelLocationState['section']>, patch?: ProjectLocationPatch) => void;
};
```

Initialize from `readInitialNovelLocation()` once, defaulting `app` to `shelf` and `view` to `workspace` when a project ID exists, otherwise to `shelf`. Keep the latest snapshot in a ref as well as React state so consecutive patches merge synchronously, and never perform history writes inside a state updater. `navigate` merges against the ref, calls `commitNovelLocation(next, history)`, and updates the ref and React state. The single `popstate` listener derives the next snapshot from the URL alone and updates the ref and React state without writing history; remove the listener on unmount. Preserve existing history modes: entering the workspace and selecting a workspace section push; shelf/create/settings transitions and domain detail changes replace unless the browser baseline documents otherwise.

Mount the coordinator in `App.tsx` above the settings/novel branch, and pass its return value to `NovelWorkspacePage`. Settings retains the same header and view but uses coordinator actions; there is no parallel App effect writing navigation. In Task 3 the legacy children still write scoped detail positions: before a coordinator transition during that slice, read the live URL as the current snapshot. Remove that compatibility read in Task 8 once all children are controlled.

The feature hook owns project location state and browser events. The existing shared module continues to own serialization and storage. Do not put project/entity API calls in either module.

- [ ] **Step 4: Verify merge and actual browser events**

```sh
(cd apps/api && pnpm exec tsx --test ../web/test/projectNavigation.test.ts ../web/test/bookSpiritUiContract.test.ts)
pnpm --filter @ai-novel/web typecheck
```

Expected: PASS. Confirm one `push` per explicit project/section navigation and no effect that immediately overwrites a popstate with stale state.

- [ ] **Step 5: Commit the isolated coordinator**

```sh
git add apps/web/src/shared/navigation/workspaceLocation.ts apps/web/src/features/projects/workspace/navigation.ts apps/web/src/features/projects/workspace/useProjectNavigation.ts apps/web/test/navigationProbe.test.ts apps/web/test/projectNavigation.test.ts
git commit -m "refactor: add project navigation coordinator"
```

---

### Task 3: Move page composition out of ProjectList without changing its rendering

**Files:**
- Create: `apps/web/src/pages/NovelWorkspacePage.tsx`
- Create: `apps/web/src/pages/SettingsRoutePage.tsx`
- Create: `apps/web/src/features/projects/workspace/workspaceNavigation.ts`
- Create: `apps/web/src/features/projects/workspace/ProjectWorkspace.tsx`
- Create: `apps/web/src/features/projects/shelf/ProjectShelf.tsx`
- Create: `apps/web/src/features/projects/useProjectCollection.ts`
- Modify: `apps/web/src/app/App.tsx`
- Modify: `apps/web/src/features/projects/ProjectList.tsx`
- Modify: `apps/web/test/bookSpiritUiContract.test.ts`
- Modify: `apps/web/test/projectAiUiContract.test.ts`

- [ ] **Step 1: Update source-level assertions to target owners before moving code**

Replace `readFileSync('../src/features/projects/ProjectList.tsx')` with a helper that reads an explicit list of real page/feature files:

```ts
function readSources(...paths: string[]) {
  return paths.map((path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')).join('\n');
}
```

For this transitional task include the old file plus new page/shelf/workspace paths. Keep assertions for shelf-only entry, three creative navigation groups, AI review modal, reduced motion, and existing CSS classes. Remove assertions that depend on the old component's variable names (`canApplyDraft`, `canCreateCandidate`); replace them in Task 6 with rendered disabled-state tests. Run the two UI contract suites now and expect FAIL for missing new modules.

- [ ] **Step 2: Move presentation components verbatim**

Move the shelf markup, `ShelfDetail`, `ProjectShelfSummary`, and `primaryGenre` to `ProjectShelf.tsx`. Keep `TaxonomyChoiceGroup` with creation. Pass the already selected project from the coordinator; keep the existing fallback to the first project during a stale/unknown ID, and render the empty state only when there is no project. Its public props are:

```ts
export function ProjectShelf(props: {
  projects: Project[];
  selectedProject?: Project;
  loading: boolean;
  onSelect: (projectId: string) => void;
  onEnter: () => void;
  onCreate: () => void;
  onDelete: (projectId: string) => void;
}): React.JSX.Element;
```

Move the existing `Workspace` switch and `workspaceNavGroups` to `ProjectWorkspace.tsx`. It receives `project`, `activeSection`, `onSectionChange`, `onBack`, `onProjectUpdate`, `onProjectApplied`, and `onDelete` with the current signatures. Use `WorkbenchShell` unchanged. Leave `ProjectInfoPanel`, `EntityModule`, and `ManualCreate` temporarily exported from `ProjectList.tsx` so this task moves composition without rewriting domain behavior.

- [ ] **Step 3: Compose `NovelWorkspacePage` with the coordinator**

Use the coordinator passed by `App` in `NovelWorkspacePage`; do not mount another hook instance. Move project/taxonomy loading and CRUD callbacks into `apps/web/src/features/projects/useProjectCollection.ts`, then call that hook from the page. The feature owns requests and refresh; the page owns composition and location actions. Do not add a second `viewMode` state or `popstate` listener. Render:

```tsx
if (location.view === 'workspace') return <ProjectWorkspace project={selectedProject} activeSection={location.section ?? 'info'} {...workspaceActions} />;
if (location.view === 'manual-create') return <ManualCreate {...createProps} onBack={() => openShelf(selectedProject?.id)} />;
return <ProjectShelf {...shelfProps} />;
```

Pass the current `genres`, `tags`, form API setter, creating flag, create callbacks, and callbacks that call `createProject`/`updateProject`/`deleteProject` through the current `shared/api` feature functions. Preserve `refresh(nextSelectedId)`, fallback selection, and current notifications. After create/delete/apply, update location through the coordinator only. Retain the baseline fallback to the first loaded project when the requested ID is not in the list.

`SettingsRoutePage.tsx` contains only `return <SettingsPage />`. In `App.tsx`, replace `ProjectList` with `NovelWorkspacePage` and `SettingsPage` with the wrapper. Preserve `book-spirit-app`, the skip link, brand, settings button, and `data-spirit-theme`.

- [ ] **Step 4: Verify migrated composition and all current UI contracts**

```sh
(cd apps/api && pnpm exec tsx --test ../web/test/projectNavigation.test.ts ../web/test/bookSpiritUiContract.test.ts ../web/test/projectAiUiContract.test.ts ../web/test/projectProfileDraftReview.test.ts)
pnpm --filter @ai-novel/web typecheck
pnpm build
```

Expected: PASS. `ProjectList.tsx` is now a transitional domain/compatibility module, not the page coordinator. Browser-check shelf -> workspace -> settings -> shelf and back/forward using a local project; record actual results in the baseline document.

- [ ] **Step 5: Commit page composition**

```sh
git add apps/web/src/app/App.tsx apps/web/src/features/projects/useProjectCollection.ts apps/web/src/pages apps/web/src/features/projects/ProjectList.tsx apps/web/src/features/projects/shelf apps/web/src/features/projects/workspace apps/web/test/bookSpiritUiContract.test.ts apps/web/test/projectAiUiContract.test.ts docs/development/frontend-architecture-refactor-baseline-2026-11-28.md
git commit -m "refactor: separate novel page composition"
```

---

### Task 4: Move entity contracts, requests, and pure transformations

**Files:**
- Create: `apps/web/src/features/entities/types.ts`
- Create: `apps/web/src/features/entities/api.ts`
- Create: `apps/web/src/features/entities/model.ts`
- Create: `apps/web/src/features/entities/adapters.ts`
- Create: `apps/web/src/features/entities/config.ts`
- Create: `apps/web/src/features/entities/relationships.ts`
- Create: `apps/web/src/shared/api/types.ts`
- Modify: `apps/web/src/features/projects/ProjectList.tsx`
- Modify: `apps/web/src/features/projects/types.ts`
- Modify: `apps/web/src/features/projects/api.ts`
- Modify: `apps/web/src/features/chapters/ChapterWorkspace.tsx`
- Modify: `apps/web/src/features/scenes/SceneWorkspace.tsx`
- Create: `apps/web/test/entityAdapters.test.ts`

- [ ] **Step 1: Pin current adapter behavior with failing imports**

Write tests importing `characterToRecord`, `locationToRecord`, `recordToWorldItemInput`, `parseSubResourceInput`, `filterEntityRecords`, and `buildRelationshipInput` from the new pure modules. Use minimal typed fixtures, not `as any` throughout:

```ts
const character: Character = {
  id: 'char-1', projectId: 'p1', name: '沈砚', importance: 7, canonStatus: 'draft', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
};

test('character adapter preserves editable fields and structured display text', () => {
  const result = characterToRecord({ ...character, role: 'protagonist', relationshipMap: { ally: '阿岚' } });
  assert.equal(result.name, '沈砚');
  assert.equal(result.fields.role, 'protagonist');
  assert.match(String(result.fields.relationshipMap), /阿岚/);
});

test('world item edit omits an unchanged legacy type but preserves explicit null on the wire', () => {
  const input = recordToWorldItemInput({ name: '潮汐历法', type: 'legacy', summary: null }, 'legacy');
  assert.deepEqual(JSON.parse(JSON.stringify(input)), { name: '潮汐历法', summary: null });
});
```

Add cases for profile-latest-state precedence, blank create fields omitted, persisted-id recognition, relationship direction reversal, dedicated-route rejection, and type/status/importance filtering. Run and expect FAIL for missing exports.

- [ ] **Step 2: Move DTOs and endpoint functions without changing URLs**

Cut entity-related exports at `projects/types.ts:74-585` and entity request functions at `projects/api.ts:93` onward into `entities/types.ts` and `entities/api.ts`. Keep `TaxonomyItem`, `ProjectCounts`, `Project`, `CreateProjectInput`, and `UpdateProjectInput` in projects. Move `PaginatedResponse<T>` to `apps/web/src/shared/api/types.ts` and import it as a type from both API modules.

`projects/api.ts` must contain only project and taxonomy requests after all callers migrate. Update `ChapterWorkspace` and `SceneWorkspace` to import `listCharacters`, `listLocations`, `Character`, and `Location` from entities. Entity adapters import entity types directly. Do not leave an entity request implementation behind a project re-export at the end of this task.

- [ ] **Step 3: Move configuration and pure functions**

Move `moduleConfigs`, `subResourceConfigs`, relationship route tables, `ModuleKind`, `EntityRecord`, `DetailGroup`, `SubResourceConfig`, and their helpers into the new modules. Preserve all labels and the relationship type options. `adapters.ts` owns DTO-to-record and record-to-DTO transforms. `relationships.ts` owns target option and relationship display/input transforms. `model.ts` owns filtering and shared display helpers; it must not call an API.

Export `filterEntityRecords(records, query, filter)` and `buildRelationshipInput(args)` with argument types defined beside them. Use the current filter rules, including high importance at `>= 7`, and current source/target reversal for `to_current`. Reject a dedicated relation before calling the API.

- [ ] **Step 4: Run adapter and regression tests**

```sh
(cd apps/api && pnpm exec tsx --test ../web/test/entityAdapters.test.ts ../web/test/projectProfileDraftReview.test.ts)
pnpm --filter @ai-novel/web typecheck
```

Expected: PASS. Check `rg -n "from ['\"].*projects/(api|types)" apps/web/src/features/chapters apps/web/src/features/scenes` returns no entity imports. `ProjectList` may temporarily import from entities until the next task removes its implementation.

- [ ] **Step 5: Commit entity data boundaries**

```sh
git add apps/web/src/shared/api/types.ts apps/web/src/features/projects/ProjectList.tsx apps/web/src/features/entities apps/web/src/features/projects/api.ts apps/web/src/features/projects/types.ts apps/web/src/features/chapters/ChapterWorkspace.tsx apps/web/src/features/scenes/SceneWorkspace.tsx apps/web/test/entityAdapters.test.ts
git commit -m "refactor: extract entity contracts and adapters"
```

---

### Task 5: Extract the entity archive, subresources, and relationships

**Files:**
- Create: `apps/web/src/features/entities/useEntityModule.ts`
- Create: `apps/web/src/features/entities/EntityModule.tsx`
- Create: `apps/web/src/features/entities/SubResourceSection.tsx`
- Create: `apps/web/src/features/entities/EntityRelationsPanel.tsx`
- Create: `apps/web/src/features/entities/GroupedFields.tsx`
- Create: `apps/web/src/shared/ui/workbench/ModuleShell.tsx`
- Modify: `apps/web/src/features/projects/ProjectList.tsx`
- Modify: `apps/web/src/features/projects/workspace/ProjectWorkspace.tsx`
- Create: `apps/web/test/entityModuleBehavior.test.tsx`
- Modify: `apps/web/test/bookSpiritUiContract.test.ts`

- [ ] **Step 1: Write failing interaction and stale-response tests**

Render the new `EntityModule` with an injected `loadRecords` dependency. Its default value points to `adapters`/feature API functions; tests supply a local stub. Use two deferred promises:

```ts
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
```

Write these tests with `@testing-library/react` and `userEvent.setup()`:

1. Selecting another record while clean updates the detail; while dirty it opens a confirmation, and cancellation keeps the original editor. Stub `window.confirm` with `mock.method(window, 'confirm', () => false)` and restore with `mock.restoreAll()` after each test.
2. Creating an entity uses a local id and does not issue a delete request when cancelling the unsaved local record.
3. An old list/profile response cannot replace the newly selected record. Resolve the second request first, then the first; assert the displayed name remains the second.
4. Failed saves keep the editor and its typed value visible.
5. The relations panel rejects a dedicated character/faction relation without calling the create API.

Run and expect FAIL for missing component/hook files.

- [ ] **Step 2: Extract the entity workflow without one giant controller**

`useEntityModule({ projectId, kind, loadRecords, loadProfile })` owns only entity records, selection, query/filter/detail tab, editing/saving/formApi, and errors. Return named groups:

```ts
return {
  list: { records, visibleRecords, loading, loadError, query, filter, selectedId },
  selection: { selected, detailTab },
  editor: { editing, saving, formApi },
  actions: { setQuery, setFilter, selectRecord, openCreate, openEdit, cancelEdit, save, remove, retry },
};
```

Preserve `readEntityModuleState`/`writeEntityModuleState` keys. Add monotonically increasing list and profile request counters like the current `SceneWorkspace` protection; capture `projectId`, `kind`, and selected id in each request. Increment counters and ignore results after selection or project changes. Do not clear `formApi` values on load/save failure. The guard uses the current `useUnsavedChangesGuard` key `entity-detail`.

`EntityModule.tsx` moves the current archive JSX and class names. `AssetsModule` is a thin two-kind switch in the same feature. `SubResourceSection.tsx` moves existing list/form/dirty handling and lookup loading. `EntityRelationsPanel.tsx` moves existing filtering, creation, and deletion. `GroupedFields.tsx` contains shared read/edit fields, not API calls.

- [ ] **Step 3: Wire the workspace to the new owner and delete old implementations**

In `ProjectWorkspace`, render `EntityModule`/`AssetsModule` from `features/entities`. Remove their implementations, entity helpers, unused imports, and old domain types from `ProjectList.tsx`. Keep `ProjectInfoPanel` and `ManualCreate` temporarily. Point book-spirit source assertions to `features/entities/EntityModule.tsx` for archive and relation classes. Do not change visible labels or current form grouping.

- [ ] **Step 4: Verify entity behavior and the entire frontend**

```sh
(cd apps/api && pnpm exec tsx --test ../web/test/entityAdapters.test.ts ../web/test/entityModuleBehavior.test.tsx ../web/test/bookSpiritUiContract.test.ts ../web/test/projectAiUiContract.test.ts)
pnpm --filter @ai-novel/web typecheck
pnpm build
```

Expected: PASS. Browser-check one character and one faction, including dirty cancellation, a character-state subresource, and a generic non-dedicated relation; use disposable local data and record results.

- [ ] **Step 5: Commit the extracted entity domain**

```sh
git add apps/web/src/shared/ui/workbench/ModuleShell.tsx apps/web/src/features/entities apps/web/src/features/projects/ProjectList.tsx apps/web/src/features/projects/workspace/ProjectWorkspace.tsx apps/web/test/entityAdapters.test.ts apps/web/test/entityModuleBehavior.test.tsx apps/web/test/bookSpiritUiContract.test.ts docs/development/frontend-architecture-refactor-baseline-2026-11-28.md
git commit -m "refactor: extract entity archive workflows"
```

---

### Task 6: Extract creation, dossier, and project-profile draft workflows

**Files:**
- Create: `apps/web/src/features/projects/create/ProjectCreatePage.tsx`
- Create: `apps/web/src/features/projects/create/projectCreateInput.ts`
- Create: `apps/web/src/features/projects/dossier/ProjectDossier.tsx`
- Create: `apps/web/src/features/projects/dossier/projectDossierModel.ts`
- Create: `apps/web/src/features/projects/dossier/useProjectProfileDrafts.ts`
- Modify: `apps/web/src/features/projects/ProjectProfileAiWorkspace.tsx`
- Modify: `apps/web/src/features/projects/ProjectProfileAiCreatePanel.tsx`
- Modify: `apps/web/src/pages/NovelWorkspacePage.tsx`
- Modify: `apps/web/src/features/projects/ProjectList.tsx`
- Create: `apps/web/test/projectDraftWorkflow.test.tsx`
- Modify: `apps/web/test/projectAiUiContract.test.ts`

- [ ] **Step 1: Pin request ordering and review-state behavior with tests**

Write component tests against `ProjectDossier` and `ProjectCreatePage`, injecting API functions through a single optional `draftApi` prop whose default is the existing `ai-drafts/api` module. Keep the public UI and API URLs unchanged.

Cover:

1. Existing-project generation sends `idea`, built `userGuidance`, and the active draft id in `selectedDraftIds`; the returned draft becomes active.
2. Editing a suggestion and clicking Apply sends only selected edited fields and then calls apply with `{ activate: true }` before `onProjectApplied`. Do not expose a separate save button that is absent from the baseline.
3. Empty suggestions remain `keep_current`; selecting an empty field does not enable apply.
4. Keep the existing unit test for `getNextProjectProfileDraftIdAfterDiscard`; do not add a discard action to the dossier modal, which currently does not render one.
5. A failed apply leaves the edited review values and AI workspace open.
6. AI creation does not call `createProject` before the user clicks create; a blank generated title disables creation; explicit `mainPlot` wins over compressed-story mapping.
7. Manual creation still sends trimmed title/summary/writingStyle, `status: 'planning'`, selected genre/tag ids, and the first genre as `primaryGenreId`.

Reuse the existing pure review tests; do not reimplement their logic in the test. Run the new suite and expect FAIL for missing components.

- [ ] **Step 2: Move creation and pure project mapping**

Move `ManualCreate` to `ProjectCreatePage.tsx`. Preserve both mode buttons, existing props for taxonomy/form callbacks, candidate conversion, and `ProjectProfileAiCreatePanel`. Move `normalizeInput` to `projectCreateInput.ts` and export `buildProjectCreateInput(values)`. Call it from the manual submission path. For the AI path, characterize the actual baseline request separately: it currently also passes through the common `normalizeInput`, which keeps only a subset of project fields. Do not silently fix or freeze that discrepancy as a product requirement; record it for separate approval. Keep the pure `compressedStory`/`mainPlot` regression tests.

Move dossier groups and filled/unfilled projections to `projectDossierModel.ts`. Export `buildProjectUpdateInput(values)` using the existing nullable-field behavior. Move `ProjectDossierReadOnly` and `ProjectInfoPanel` into `ProjectDossier.tsx`, renaming only the exported container. Preserve modal title, footer, button states, field keys, and `projectProfileDraftReview.ts` imports.

- [ ] **Step 3: Move existing-project draft state to a focused hook**

`useProjectProfileDrafts({ project, visible, onProjectApplied })` owns input/guidance/feedback, generation parameters/scopes, pending drafts, active id, editor state, busy state, and actions. Return `activeDraft`, `selectedFieldCount`, `canApplyDraft`, `canRegenerateDraft`, `canSaveDraftEdit`, and named event handlers required by the current `ProjectProfileAiWorkspace` and modal footer.

The hook must not fetch when `visible` is false. On project change, invalidate prior requests and reset the active draft/editor to the new project. Keep the existing generation and apply request order. Do not route this project-specific generation through the generic mock regeneration endpoint. Preserve `updateAiDraft` before `applyAiDraft`, and only close the workspace after both succeed and `onProjectApplied` resolves.

- [ ] **Step 4: Remove the transitional ProjectList implementation**

Update `NovelWorkspacePage` and `ProjectWorkspace` to import `ProjectCreatePage` and `ProjectDossier`. Delete `ProjectList.tsx` when no runtime or test import remains. Use `apps/web/src/shared/ui/workbench/ModuleShell.tsx` for the moved shell. The dossier form keeps its own field config and does not import entity adapters or entity API. Preserve existing grouped form rendering through a domain-neutral shared form component or the current project-only branch of the form. Update source-level UI tests to read actual create/dossier files. Keep actual behavior tests for disabled buttons rather than asserting private variable names.

Run:

```sh
rg -n "ProjectList" apps/web/src apps/web/test
(cd apps/api && pnpm exec tsx --test ../web/test/projectDraftWorkflow.test.tsx ../web/test/projectProfileDraftReview.test.ts ../web/test/projectAiUiContract.test.ts ../web/test/bookSpiritUiContract.test.ts)
pnpm --filter @ai-novel/web typecheck
pnpm build
```

Expected: `rg` finds no import or source-read dependency (the baseline document may retain the historical name); all checks PASS.

- [ ] **Step 5: Commit project workflows**

```sh
git add apps/web/src/pages/NovelWorkspacePage.tsx apps/web/src/features/projects apps/web/test/projectDraftWorkflow.test.tsx apps/web/test/projectAiUiContract.test.ts apps/web/test/bookSpiritUiContract.test.ts
git commit -m "refactor: extract project creation and dossier workflows"
```

---

### Task 7: Extract chapter writing rules and async request boundaries

**Files:**
- Create: `apps/web/src/features/chapters/chapterWritingRules.ts`
- Create: `apps/web/src/features/chapters/useChapterCollection.ts`
- Create: `apps/web/src/features/chapters/useChapterSceneFlow.ts`
- Create: `apps/web/src/features/scenes/sceneResourceModel.ts`
- Create: `apps/web/src/features/ai-drafts/draftReview.ts`
- Modify: `apps/web/src/features/chapters/ChapterWorkspace.tsx`
- Create: `apps/web/test/writingRules.test.ts`
- Create: `apps/web/test/chapterSceneBehavior.test.tsx`

- [ ] **Step 1: Write failing tests for current writing invariants**

Import and test pure functions with explicit fixtures:

```ts
test('only missing current scene bodies are hard blockers', () => {
  const scene = { id: 's1', projectId: 'p1', chapterId: 'c1', orderIndex: 0, status: 'planned', createdAt: '', updatedAt: '' } satisfies Scene;
  const progress = buildSceneProgress([scene], { s1: undefined }, false);
  assert.deepEqual(progress.hardBlockers.map((issue) => issue.key), ['s1:missing-version']);
  assert.deepEqual(progress.softWarnings.map((issue) => issue.key), ['s1:summary', 's1:handoff', 'chapter-summary']);
});

test('draft scope includes only current chapter or selected scene pending drafts', () => {
  const drafts = [draft('d1', 'chapter_version', 'c1'), draft('d2', 'chapter_version', 'c2'), draft('d3', 'scene_version', 's1')];
  assert.deepEqual(filterRelevantDrafts(drafts, 'c1', 's1').map((item) => item.id), ['d1', 'd3']);
});
```

Define the local `draft` fixture with all required `GeneratedDraft` fields. Add tests for: no scenes hard blocker; `currentVersionId` with missing profile remains a blocker; filters for body/summary/handoff; next suggestion ordering; summary and handoff current-version fallback; multiline structured-field parsing as the existing JSON-or-text behavior; JSON object rejection for arrays/null; chapter empty-title validation; save-and-activate ordering. Run and expect FAIL for missing new pure modules.

- [ ] **Step 2: Move pure writing and draft rules**

Move `buildSceneProgress`, `filterScenes`, `nextSuggestions`, `normalizeChapterInput`, `normalizeSummaryInput`, `saveResource`'s input conversion, and `resourceInitialValues` to the listed domain modules. `saveSceneResource` API dispatch stays in scenes or the calling hook; a pure converter must not issue a request. Export the existing `SceneProgress`, `WritingIssue`, `NextSuggestion`, and editing-state types from their proper owners.

Move `filterRelevantDrafts`, `parseJsonObject`, `safeStringify`, `draftPayloadPreview`, and `draftTargetLabel` to `ai-drafts/draftReview.ts`. Keep JSON parsing explicit; never silently turn malformed JSON into `{}` for saving. Retain the existing mock-regeneration copy and behavior.

- [ ] **Step 3: Separate chapter collection and selected-scene workflows**

`useChapterCollection(projectId, initialLocation)` owns chapters, selected chapter id/tab, profile, chapter metadata editor, and chapter-only loading/error state. `useChapterSceneFlow({ projectId, chapterId, initialSceneId, initialSceneTab, hasCurrentSummary })` owns chapter scenes, selected scene id/tab/filter, scene profile and four resource arrays, and scene/resource editor state. Each hook captures request identity and increments its request counter when project/selection changes or on cleanup. Old responses must not set state.

In this slice, `ChapterWorkspace` composes these hooks and retains its baseline location adapter. In Task 8, replace that adapter with domain-only patches wired to the coordinator:

```ts
onLocationChange({ chapterId: selectedChapterId, chapterTab: activeTab });
onLocationChange({ sceneId: selectedSceneId, sceneTab });
```

Do not write `app`, `view`, `projectId`, or `section` inside chapters. The project coordinator supplies the surrounding location. Do not remount the chapter workspace on each tab or selection change; preserve editor/dirty state and current navigation keys.

Move character/location options loading to the scene metadata editor's workflow. It imports entities directly. Keep current aggregate chapter progress loading; do not add a server aggregation endpoint in this refactor.

- [ ] **Step 4: Test selection, stale requests, and unsaved text**

Render a chapter-flow harness with deferred API stubs. Cover:

1. Select chapter B before chapter A's profile resolves; A's late response does not overwrite B's title/body.
2. Select scene 2 before scene 1's resources resolve; scene 1's late plans/versions do not appear under scene 2.
3. Typing unsaved chapter body text and changing a tab preserves the text. A failed save preserves the text and shows the existing inline error.
4. A saved version without activation calls only create; with activation calls create then activate.
5. A hard blocker prevents assembly; a soft warning does not.
6. In Task 8, add a test that applying a scene-version draft refreshes pending drafts and affected chapter/scene data.

Run:

```sh
(cd apps/api && pnpm exec tsx --test ../web/test/writingRules.test.ts ../web/test/chapterSceneBehavior.test.tsx ../web/test/projectNavigation.test.ts)
pnpm --filter @ai-novel/web typecheck
```

Expected: PASS. Do not proceed until the two stale-response tests pass.

- [ ] **Step 5: Commit workflow and rule extraction**

```sh
git add apps/web/src/features/chapters apps/web/src/features/scenes/sceneResourceModel.ts apps/web/src/features/ai-drafts/draftReview.ts apps/web/test/writingRules.test.ts apps/web/test/chapterSceneBehavior.test.tsx
git commit -m "refactor: separate chapter writing workflows"
```

---

### Task 8: Split chapter and scene presentation without losing behavior

**Files:**
- Create: `apps/web/src/features/chapters/ChapterWritingFlowPanel.tsx`
- Create: `apps/web/src/features/chapters/ChapterBodyPanel.tsx`
- Create: `apps/web/src/features/chapters/ChapterSummaryPanel.tsx`
- Create: `apps/web/src/features/chapters/ChapterContextPanel.tsx`
- Create: `apps/web/src/features/chapters/ChapterEditorSheets.tsx`
- Create: `apps/web/src/features/chapters/ChapterAiDraftSheets.tsx`
- Create: `apps/web/src/features/chapters/useChapterDraftReview.ts`
- Create: `apps/web/src/features/chapters/useChapterBody.ts`
- Create: `apps/web/src/features/chapters/useChapterSummary.ts`
- Create: `apps/web/src/features/scenes/SceneResourcePanels.tsx`
- Create: `apps/web/src/features/scenes/SceneResourceForm.tsx`
- Modify: `apps/web/src/features/chapters/ChapterWorkspace.tsx`
- Modify: `apps/web/src/features/scenes/SceneWorkspace.tsx`
- Modify: `apps/web/src/features/planning/PlanningWorkspace.tsx`
- Modify: `apps/web/src/features/projects/workspace/ProjectWorkspace.tsx`
- Extend: `apps/web/test/chapterSceneBehavior.test.tsx`
- Modify: `apps/web/test/bookSpiritUiContract.test.ts`

- [ ] **Step 1: Add failing ownership and navigation tests**

Extend rendered chapter/scene tests to assert that chapter and scene tabs retain ARIA relationships, selecting “版本记录” shows versions, and scene summary confirmation retains its existing callback arguments. Add a scene-to-chapter test: clicking `去章节写作继续写本章` invokes the workspace's section callback with `{ chapterId, sceneId, chapterTab: 'flow', sceneTab: 'version' }`; the chapter component receives those ids without immediately replacing them with a stale initial selection. Run and expect FAIL until the new components/coordinator props are wired.

- [ ] **Step 2: Move presentation by ownership**

Move the current components, not simplified substitutes:

- `WritingFlowPanel`, `SceneCard`, and `InfoTag` to `ChapterWritingFlowPanel.tsx`.
- `BodyPanel`, `VersionsPanel`, and `OverviewPanel` to `ChapterBodyPanel.tsx` (export separately even if one file contains the three related views).
- `SummariesPanel` to `ChapterSummaryPanel.tsx`.
- `ContextPanel` and `IssueList` to `ChapterContextPanel.tsx`.
- Chapter/scene metadata and chapter-summary SideSheets to `ChapterEditorSheets.tsx`.
- `AiDraftEntry`, `AiDraftPanel`, queue SideSheet, and JSON edit SideSheet to `ChapterAiDraftSheets.tsx`.
- `ScenePlanPanel`, `SceneVersionPanel`, `SceneSummaryPanel`, `SceneHandoffPanel`, `ResourcePanel`, `ResourceItem`, and `LifecycleButtons` to scenes for reuse.
- `SceneResourceForm` to scenes, using `sceneResourceModel.ts` and existing Semi props.

Move the state and actions as well as JSX: `useChapterBody` owns body text and version/assembly actions; `useChapterSummary` owns summary form state and lifecycle; `useChapterDraftReview` owns the queue, editor, and draft actions. Pass each hook a scoped `onChanged` refresh callback. Only reset body text when changing chapter, previewing a version, or successfully performing an explicit version action, not when a background profile response lands. Use typed props and domain actions. Avoid passing an entire hook return through every component; each panel receives only its data and actions. `ChapterWorkspace.tsx` remains the composition root for chapter state, but no longer contains resource form definitions or generic draft JSON helpers.

- [ ] **Step 3: Remove direct navigation writes from domain modules**

Make domain positions controlled props, not mount-time defaults. `PlanningWorkspace` receives `Pick<ProjectLocation, 'volumeId' | 'planId' | 'includeArchived'>`; `SceneWorkspace` receives `Pick<ProjectLocation, 'chapterId' | 'sceneId'>`; `ChapterWorkspace` receives `Pick<ProjectLocation, 'chapterId' | 'chapterTab' | 'sceneId' | 'sceneTab'>`. Give each an `onLocationChange` typed to the matching partial shape. `ProjectWorkspace` forwards these props; the coordinator verifies the originating project and section before accepting a child patch. User actions publish patches; effects read the props and load data, and only publish a fallback after the matching list has loaded and the provided ID is absent or invalid. On a same-section `popstate`, the controls follow the new props without a remount or an effect echoing the old selection. Remove all legacy URL writers and the transitional URL read from Task 2.

For scene-to-chapter navigation, the workspace coordinator performs one `openSection('chapters', patch)` push. For selection edits, use replace. Confirm back/forward does not remount the entire page or lose unrelated domain fields.

- [ ] **Step 4: Run all behavior and UI checks**

```sh
(cd apps/api && pnpm exec tsx --test ../web/test/*.test.ts ../web/test/*.test.tsx)
pnpm --filter @ai-novel/web typecheck
pnpm build
```

Expected: PASS. Browser-check chapter tabs, scene resource editing, version preview, hard-blocked assembly, summary actions, pending draft application, and scene-to-chapter navigation. Do not call the generic mock “real AI”.

- [ ] **Step 5: Commit the presentation split**

```sh
git add apps/web/src/features/chapters apps/web/src/features/scenes apps/web/src/features/planning/PlanningWorkspace.tsx apps/web/src/features/projects/workspace apps/web/test/chapterSceneBehavior.test.tsx apps/web/test/bookSpiritUiContract.test.ts docs/development/frontend-architecture-refactor-baseline-2026-11-28.md
git commit -m "refactor: split chapter and scene writing surfaces"
```

---

### Task 9: Move styles with their owners and preserve visual contracts

**Files:**
- Create: `apps/web/src/app/styles.css`
- Create: `apps/web/src/app/styles/tokens.css`
- Create: `apps/web/src/app/styles/shell.css`
- Create: `apps/web/src/features/projects/project.css`
- Create: `apps/web/src/features/entities/entities.css`
- Create: `apps/web/src/features/chapters/chapters.css`
- Create: `apps/web/src/features/scenes/scenes.css`
- Modify: `apps/web/src/main.tsx`
- Modify: `apps/web/src/features/projects/ProjectProfileAiWorkspace.tsx`
- Modify: `apps/web/src/features/chapters/ChapterBodyPanel.tsx`
- Modify: `apps/web/src/features/scenes/SceneResourcePanels.tsx`
- Delete after migration: `apps/web/src/app/app.css`
- Modify: `apps/web/test/bookSpiritUiContract.test.ts`
- Modify: `apps/web/test/projectAiUiContract.test.ts`

- [ ] **Step 1: Inventory selectors and write failing ownership tests**

For every selector in `app.css`, run `rg` against `apps/web/src` to find actual use. Keep shared tokens, dark theme, motion/reduced-motion, book-spirit primitives, and workbench shell in `app/styles`. Move project/entity/chapter/scene-only rules to the named feature CSS files. Keep planning/settings rules in `app/styles/shell.css` unless their scope warrants a same-feature CSS file; do not move a shared selector merely because its first usage appears in one feature.

Add a test for stylesheet imports and retained reduced-motion rules/keyframes. Legitimate repeated selectors at base and responsive breakpoints must remain; compare cascade order where selectors overlap, and rebase image URLs relative to each new stylesheet. Update source assertions to stop looking for `height: '100%'` and other inline-style literals; instead assert the retained CSS grid and overflow rules. Run and expect FAIL while styles are still in the old file.

- [ ] **Step 2: Move CSS without changing declarations**

Move the current rules and their media queries verbatim first. Use this aggregator:

```css
@import './app.css';
```

Replace that interim import with explicit imports after moving all rules:

```css
@import './styles/tokens.css';
@import './styles/shell.css';
@import '../features/projects/project.css';
@import '../features/entities/entities.css';
@import '../features/chapters/chapters.css';
@import '../features/scenes/scenes.css';
```

Replace the existing `./app/app.css` import wherever it is declared; load `./app/styles.css` from `main.tsx` after the Semi base CSS and before rendering. Preserve the existing cascade order across imports and media queries. Do not import CSS from node:test-rendered components; only the application entry loads the full stylesheet.

Convert `aiWorkspaceShellStyle`, column styles, and other domain-owned inline layout declarations into existing semantic classes while preserving the computed values. Keep dynamic CSS custom properties such as `--spirit-sheen-x` in the pointer handler. Preserve `minmax(0, ...)`, overflow containment, long-text wrapping, and responsive layouts. Remove dead inline-style constants only after no consumer references them.

- [ ] **Step 3: Verify computed structure and browser layout**

```sh
(cd apps/api && pnpm exec tsx --test ../web/test/*.test.ts ../web/test/*.test.tsx)
pnpm --filter @ai-novel/web typecheck
pnpm build
```

Expected: PASS. At 1440 px, 1080 px, and 760 px widths, inspect shelf, AI review, entity detail, chapter editor, and scene panels. Confirm no horizontal overflow in the AI three-column review and no overlay on readable content. Test `prefers-reduced-motion: reduce`; continuous effects must be disabled. Record actual screenshots or limitations in the baseline document, not in the product UI.

- [ ] **Step 4: Commit style ownership migration**

```sh
git add apps/web/src/main.tsx apps/web/src/app apps/web/src/features/projects apps/web/src/features/entities apps/web/src/features/chapters apps/web/src/features/scenes apps/web/test/bookSpiritUiContract.test.ts apps/web/test/projectAiUiContract.test.ts docs/development/frontend-architecture-refactor-baseline-2026-11-28.md
git commit -m "refactor: organize styles by frontend ownership"
```

Review the staged diff to ensure no pre-existing user file outside this task is included.

---

### Task 10: Enforce boundaries, update records, and run final verification

**Files:**
- Create: `apps/web/test/architectureBoundaries.test.ts`
- Modify: `docs/development/task-breakdown.md`
- Modify: `docs/development/frontend-architecture-refactor-baseline-2026-11-28.md`
- Create: `docs/adr/0007-frontend-page-and-feature-boundaries.md` (use the next free number if occupied). Preserve the previous book-spirit spec as historical context.
- Delete any remaining temporary compatibility re-export files after imports migrate.

- [ ] **Step 1: Write and run failing architecture checks**

Create a small recursive source collector using `node:fs` and tests that assert:

```ts
test('legacy giant containers and cross-domain API shortcuts are gone', () => {
  assert.equal(existsSync('apps/web/src/features/projects/ProjectList.tsx'), false);
  assert.doesNotMatch(sourceOf('apps/web/src/features/chapters'), /from ['"][^'"]*projects\/(?:api|types)['"]/);
  assert.doesNotMatch(sourceOf('apps/web/src/features/scenes'), /from ['"][^'"]*projects\/(?:api|types)['"]/);
  assert.doesNotMatch(sourceOf('apps/web/src/shared'), /from ['"][^'"]*features\//);
  assert.doesNotMatch(sourceOf('apps/web/src/features'), /from ['"][^'"]*pages\//);
});

test('only the project navigation coordinator writes project URL state', () => {
  const writers = collectMatches('apps/web/src', /(?:commitNovelLocation|updateNovelLocation|resetToShelf|resetToSettings)\(/).filter((file) => !file.endsWith('shared/navigation/workspaceLocation.ts'));
  assert.deepEqual(writers, ['apps/web/src/features/projects/workspace/useProjectNavigation.ts']);
});
```

Resolve test paths relative to the repository or `import.meta.url`; do not depend on an undocumented current working directory. Allow the pure `mergeProjectLocation` module to compute state but not call `updateNovelLocation`. Run and fix remaining imports until PASS. Do not make the test bless a leftover compatibility barrel.

- [ ] **Step 2: Review the final dependency and state ownership manually**

Verify:

- `pages` composes features; feature code does not import pages.
- `shared` does not import features.
- `entities` owns entity/relationship API and DTOs.
- `projects/api.ts` contains only project/taxonomy endpoints.
- `ChapterWorkspace` composes focused workflows rather than owning every scene resource and draft field.
- `PlanningWorkspace`, `ChapterWorkspace`, and `SceneWorkspace` do not write URL state directly.
- AI candidates/drafts are not automatically confirmed or applied.
- No React Query cache and handwritten state manage the same records.
- No new executable control advertises unimplemented generation/SSE capability.

- [ ] **Step 3: Update the task record and evidence**

Write the ADR with context (`ProjectList` mixed page composition, API operations and forms), decision (pages compose features, features own workflows and API, coordinator owns location), alternatives (rewrite vs. JSX-only split), and consequences (preserved URL/API compatibility and incremental migration). Change FE-ARCH rows to `已做` only when their actual acceptance checks are complete. Add a final section to the evidence document with each command's result, browser routes tested, data used, remaining pre-existing warnings, and skipped checks. Do not change unrelated historical task statuses merely because the code moved. If an item remains incomplete, leave it `部分已做` and state the exact reason.

- [ ] **Step 4: Run full verification from a clean dependency state**

```sh
pnpm install --frozen-lockfile
pnpm typecheck
(cd apps/api && pnpm exec tsx --test ../web/test/*.test.ts ../web/test/*.test.tsx)
pnpm build
```

Expected: PASS for all commands; the known Vite large-chunk warning may remain and must be reported as a warning, not a failure. Check `git diff --check` and `git status --short`. Confirm no generated `dist`, test screenshots, `.env`, or `tsconfig.tsbuildinfo` was accidentally staged.

- [ ] **Step 5: Commit final architecture checks and documentation**

```sh
git add apps/web/test/architectureBoundaries.test.ts docs/adr/0007-frontend-page-and-feature-boundaries.md docs/development/task-breakdown.md docs/development/frontend-architecture-refactor-baseline-2026-11-28.md
git commit -m "test: enforce frontend architecture boundaries"
```

Then report exact commits, checks, browser verification performed, and any remaining baseline changes not owned by this refactor. Do not merge, push, or open a PR without a separate user request.

---

## Final self-review against the approved specification

- Spec sections 3-4 map to Tasks 3-9 and the boundary checks in Task 10.
- Navigation ownership maps to Tasks 2, 3, and 8; URL keys and popstate are explicitly tested.
- Request error and stale-response requirements map to Tasks 5, 6, and 7.
- Draft-first, current-version, and canon invariants map to Tasks 6-8 and existing pure-function tests.
- Style ownership and reduced motion map to Task 9.
- Baseline, testing, documentation, and final acceptance map to Tasks 1 and 10.
- No task adds backend APIs, a router, a global store, real generation, or a visual redesign.
- Existing uncommitted work requires an explicit user ownership decision before the first overlapping commit; the plan never silently discards or absorbs it.
