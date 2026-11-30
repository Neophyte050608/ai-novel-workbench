# Book Spirit Workbench Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the current web UI into a book-spirit-themed AI novel workbench with cleaner page structure, grouped workspace navigation, richer empty/generation/review states, and documented design rules.

**Architecture:** Add reusable book-spirit/workbench primitives first, then migrate the project shelf, creation flow, workspace shell, dossier, planning/chapter/scene surfaces, entity modules, and settings. Keep API contracts, database behavior, and draft-first AI flow unchanged.

**Tech Stack:** React 18, TypeScript, Vite, Semi Design, CSS variables, node:test UI contract tests.

---

## Files

### Create

- `apps/web/src/shared/ui/book-spirit/BookSpiritPrimitives.tsx` — book-spirit visual primitives.
- `apps/web/src/shared/ui/book-spirit/index.ts` — primitive exports.
- `apps/web/src/shared/ui/workbench/WorkbenchShell.tsx` — grouped workspace shell.
- `apps/web/src/shared/ui/workbench/index.ts` — workbench exports.
- `apps/web/test/bookSpiritUiContract.test.ts` — source-level UI contract tests.

### Modify

- `.gitignore` — ignore `.superpowers/` and `.playwright-mcp/`.
- `AGENT.md` — already updated with book-spirit design-system rules.
- `apps/web/src/app/App.tsx` — brand shell.
- `apps/web/src/app/app.css` — tokens, layouts, motion, responsive rules.
- `apps/web/src/shared/i18n/zh-CN.ts` — product and nav copy.
- `apps/web/src/features/projects/ProjectList.tsx` — shelf, create, workspace, dossier, entity shell.
- `apps/web/src/features/projects/ProjectProfileAiCreatePanel.tsx` — AI creation ritual surface.
- `apps/web/src/features/projects/ProjectProfileAiWorkspace.tsx` — draft review copy and styling hooks.
- `apps/web/src/features/planning/PlanningWorkspace.tsx` — planning axis styling hooks.
- `apps/web/src/features/chapters/ChapterWorkspace.tsx` — chapter writing surface styling hooks.
- `apps/web/src/features/scenes/SceneWorkspace.tsx` — scene studio styling hooks.
- `apps/web/src/features/settings/SettingsPage.tsx` — 灵枢 settings shell.
- `apps/web/src/features/llm-provider/LlmProviderSettings.tsx` — Magpie gateway panel styling hooks.

---

## Task 1: Hygiene and Contract Tests

**Files:**
- Modify: `.gitignore`
- Create: `apps/web/test/bookSpiritUiContract.test.ts`

- [ ] Add local artifact ignores to `.gitignore`:

```gitignore

# Local visual brainstorming and Playwright captures
.superpowers/
.playwright-mcp/
```

- [ ] Create `apps/web/test/bookSpiritUiContract.test.ts`:

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const appCss = readFileSync(new URL('../src/app/app.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/app/App.tsx', import.meta.url), 'utf8');
const i18n = readFileSync(new URL('../src/shared/i18n/zh-CN.ts', import.meta.url), 'utf8');
const projectList = readFileSync(new URL('../src/features/projects/ProjectList.tsx', import.meta.url), 'utf8');
const aiCreatePanel = readFileSync(new URL('../src/features/projects/ProjectProfileAiCreatePanel.tsx', import.meta.url), 'utf8');
const planningWorkspace = readFileSync(new URL('../src/features/planning/PlanningWorkspace.tsx', import.meta.url), 'utf8');
const chapterWorkspace = readFileSync(new URL('../src/features/chapters/ChapterWorkspace.tsx', import.meta.url), 'utf8');
const sceneWorkspace = readFileSync(new URL('../src/features/scenes/SceneWorkspace.tsx', import.meta.url), 'utf8');
const settingsPage = readFileSync(new URL('../src/features/settings/SettingsPage.tsx', import.meta.url), 'utf8');
const llmProviderSettings = readFileSync(new URL('../src/features/llm-provider/LlmProviderSettings.tsx', import.meta.url), 'utf8');

test('book-spirit design tokens, motion, and dark theme are centralized in app css', () => {
  assert.match(appCss, /--spirit-canvas/);
  assert.match(appCss, /--spirit-cinnabar/);
  assert.match(appCss, /--spirit-gold/);
  assert.match(appCss, /\[data-spirit-theme='dark'\]/);
  assert.match(appCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(appCss, /\.spirit-sheen-card::before/);
  assert.match(appCss, /@keyframes spirit-flow-dash/);
  assert.match(appCss, /@keyframes spirit-stamp-drop/);
});

test('top-level branding presents the product as a book-spirit workbench', () => {
  assert.match(i18n, /书灵 · AI 小说工作台/);
  assert.match(app, /book-spirit-app/);
  assert.match(app, /data-spirit-theme/);
});

test('shelf layer remains project-only and does not expose project resource shortcuts', () => {
  assert.match(projectList, /BookSpiritEmptyState/);
  assert.match(projectList, /spirit-shelf-stage/);
  assert.match(projectList, /进入小说工作台/);
  assert.doesNotMatch(projectList, /onSectionEnter=\{handleEnterWorkspace\}/);
  assert.doesNotMatch(projectList, /开始第一章/);
  assert.doesNotMatch(projectList, /继续写作/);
  assert.doesNotMatch(projectList, /spirit-desk__stat/);
});

test('workspace navigation is grouped by creative responsibility', () => {
  assert.match(projectList, /执笔创作/);
  assert.match(projectList, /世界脉络/);
  assert.match(projectList, /法度器物/);
  assert.match(projectList, /WorkbenchShell/);
  assert.match(projectList, /BookSpiritCompanionCard/);
});

test('project dossier collapses empty fields instead of rendering all missing values', () => {
  assert.match(projectList, /小说卷宗/);
  assert.match(projectList, /UnfilledFieldDrawer/);
  assert.match(projectList, /getFilledProjectDossierItems/);
  assert.match(projectList, /getUnfilledProjectDossierItems/);
});

test('AI create and AI review remain draft-first and use book-spirit draft slips', () => {
  assert.match(aiCreatePanel, /唤灵开卷/);
  assert.match(aiCreatePanel, /草案签/);
  assert.match(aiCreatePanel, /BookSpiritCompanionCard/);
  assert.match(aiCreatePanel, /ProjectProfileDraftReviewColumn/);
  assert.match(aiCreatePanel, /disabled=\{!canCreateCandidate\}/);
});

test('planning, chapter, scene, and settings pages use the new book-spirit surfaces', () => {
  assert.match(planningWorkspace, /spirit-plan-axis/);
  assert.match(planningWorkspace, /落印化章/);
  assert.match(chapterWorkspace, /spirit-scene-slip/);
  assert.match(chapterWorkspace, /书灵旁注/);
  assert.match(sceneWorkspace, /spirit-scene-studio/);
  assert.match(settingsPage, /灵枢设置/);
  assert.match(llmProviderSettings, /spirit-provider-gateway/);
});
```

- [ ] Run the new test and expect it to fail before implementation:

```sh
pnpm --filter @ai-novel/api exec tsx --test ../web/test/bookSpiritUiContract.test.ts
```

Expected: FAIL on missing classes/copy.

---

## Task 2: Shared Primitives and Theme Tokens

**Files:**
- Create: `apps/web/src/shared/ui/book-spirit/BookSpiritPrimitives.tsx`
- Create: `apps/web/src/shared/ui/book-spirit/index.ts`
- Modify: `apps/web/src/app/app.css`

- [ ] Create book-spirit primitives with these exports: `BookSpiritAvatar`, `SpiritSealTag`, `SpiritStamp`, `SheenCard`, `BookSpiritEmptyState`, `BookSpiritCompanionCard`, `SpiritSectionHeader`, `UnfilledFieldDrawer`, `BookSpiritHeroArt`, `SpiritPrimaryButton`.

- [ ] Use asset imports from `../../../assets/book-spirit/book-spirit-hero-1.png` and `../../../assets/book-spirit/book-spirit-hero-2.png`.

- [ ] Create `index.ts` exporting `BookSpiritPrimitives`.

- [ ] Add CSS variables and classes: `--spirit-canvas`, `--spirit-cinnabar`, `--spirit-gold`, `[data-spirit-theme='dark']`, `.spirit-sheen-card::before`, `.book-spirit-empty`, `.book-spirit-companion-card`, `.spirit-unfilled-drawer`, `@keyframes spirit-flow-dash`, `@keyframes spirit-stamp-drop`, and `@media (prefers-reduced-motion: reduce)`.

- [ ] Run:

```sh
pnpm --filter @ai-novel/web typecheck
```

Expected: PASS after local compile fixes.

---

## Task 3: Workbench Shell and App Brand

**Files:**
- Create: `apps/web/src/shared/ui/workbench/WorkbenchShell.tsx`
- Create: `apps/web/src/shared/ui/workbench/index.ts`
- Modify: `apps/web/src/app/App.tsx`
- Modify: `apps/web/src/shared/i18n/zh-CN.ts`
- Modify: `apps/web/src/app/app.css`

- [ ] Create `WorkbenchShell.tsx` exporting `WorkbenchShell`, `WorkbenchNavGroup`, and `WorkbenchNavItem`. It must render grouped nav with `spirit-workbench-nav__group-title`, nav items, glyphs, optional counts, back button, companion slot, and content slot.

- [ ] Export it from `shared/ui/workbench/index.ts`.

- [ ] Change app name in `zh-CN.ts` to `书灵 · AI 小说工作台`.

- [ ] Add `data-spirit-theme="light"` to the root `<Layout className="book-spirit-app">` in `App.tsx`.

- [ ] Replace the brand icon button content with a seal-style brand:

```tsx
<button type="button" onClick={() => setView('shelf')} className="book-spirit-brand">
  <span className="book-spirit-brand__seal">灵</span>
  <Text strong className="book-spirit-brand__name">{t('app.name')}</Text>
</button>
```

- [ ] Add `.spirit-workbench-*` CSS for grouped nav and responsive rail.

- [ ] Run:

```sh
pnpm --filter @ai-novel/web typecheck
```

Expected: PASS.

---

## Task 4: Shelf Layer

**Files:**
- Modify: `apps/web/src/features/projects/ProjectList.tsx`
- Modify: `apps/web/src/app/app.css`

- [ ] Import book-spirit primitives in `ProjectList.tsx`.

- [ ] Remove `onSectionEnter` from `ShelfDetail` props and call sites.

- [ ] Replace the no-project branch with `BookSpiritEmptyState` and a `唤灵开卷 · 新建小说` action.

- [ ] Replace `ProjectShelfSummary` so it only renders project-level information and actions: status, genre, tags, title, summary, `进入小说工作台`, delete, project-level metrics, and writing style.

- [ ] Ensure the file no longer contains `onSectionEnter={handleEnterWorkspace}`, `开始第一章`, `继续写作`, or `spirit-desk__stat`.

- [ ] Add shelf classes in CSS: `.spirit-shelf-stage`, `.spirit-shelf-hero`, `.spirit-shelf-hero__copy`, `.spirit-shelf-hero__art`, `.spirit-shelf-whisper`, `.spirit-shelf-bento`, and `.spirit-flow-line`.

- [ ] Run:

```sh
pnpm --filter @ai-novel/api exec tsx --test ../web/test/bookSpiritUiContract.test.ts --test-name-pattern 'shelf layer'
pnpm --filter @ai-novel/web typecheck
```

Expected: PASS.

---

## Task 5: Grouped Workspace Navigation

**Files:**
- Modify: `apps/web/src/features/projects/ProjectList.tsx`
- Modify: `apps/web/src/shared/i18n/zh-CN.ts`

- [ ] Add `workspaceNavGroups` with three group titles: `执笔创作`, `世界脉络`, `法度器物`.

- [ ] Group sections as:
  - 执笔创作: `info`, `planning`, `chapters`, `scenes`
  - 世界脉络: `characters`, `factions`, `locations`, `species`
  - 法度器物: `rules`, `worldItems`, `assets`

- [ ] Update nav labels in i18n: `小说卷宗`, `卷章规划`, `章节执笔`, `场景工坊`, `人物档案`, `势力关系`, `地点风物`, `物种谱系`, `世界规则`, `通用设定`, `能力与道具`.

- [ ] Replace the `Workspace` component's card/sidebar markup with `WorkbenchShell` and a `BookSpiritCompanionCard`.

- [ ] Keep existing active section rendering exactly: `ProjectInfoPanel`, `PlanningWorkspace`, `ChapterWorkspace`, `SceneWorkspace`, `AssetsModule`, and `EntityModule`.

- [ ] Run:

```sh
pnpm --filter @ai-novel/api exec tsx --test ../web/test/bookSpiritUiContract.test.ts --test-name-pattern 'workspace navigation'
pnpm --filter @ai-novel/web typecheck
```

Expected: PASS.

---

## Task 6: Project Dossier

**Files:**
- Modify: `apps/web/src/features/projects/ProjectList.tsx`
- Modify: `apps/web/src/app/app.css`

- [ ] Add helper functions `getProjectDossierItems`, `getFilledProjectDossierItems`, `getUnfilledProjectDossierItems`, and `hasDisplayValue`.

- [ ] Replace read-only `GroupedDetails` in `ProjectInfoPanel` with `ProjectDossierReadOnly`.

- [ ] Implement `ProjectDossierReadOnly` using `SheenCard`, `SpiritStamp`, `SpiritSealTag`, `BookSpiritEmptyState`, and `UnfilledFieldDrawer`.

- [ ] Change the module title from `小说信息` to `小说卷宗` and use description `查看、补全和审核这部小说的基础卷宗。`.

- [ ] Add `.spirit-dossier*` CSS classes.

- [ ] Run:

```sh
pnpm --filter @ai-novel/api exec tsx --test ../web/test/bookSpiritUiContract.test.ts --test-name-pattern 'project dossier'
pnpm --filter @ai-novel/web typecheck
```

Expected: PASS.

---

## Task 7: AI Create and Draft Review Styling

**Files:**
- Modify: `apps/web/src/features/projects/ProjectProfileAiCreatePanel.tsx`
- Modify: `apps/web/src/features/projects/ProjectProfileAiWorkspace.tsx`
- Modify: `apps/web/src/app/app.css`

- [ ] Add `BookSpiritCompanionCard`, `SheenCard`, `SpiritSealTag`, and `SpiritStamp` imports to `ProjectProfileAiCreatePanel.tsx`.

- [ ] Add class `spirit-ai-create` to the outer `ai-create-workspace` wrapper and add `is-writing` when `busy` is true.

- [ ] Add a `BookSpiritCompanionCard` at the top of the input column with title `唤灵开卷`.

- [ ] Change the generate button label to `✦ 唤起书灵生成草案签`.

- [ ] Replace the right review header with a `SheenCard` that contains `草案签`, selected field count, and the create button label `朱砂落印 · 创建小说`.

- [ ] Add copy to `ProjectProfileAiWorkspace.tsx`: `草案签会先进入审核态，应用后才写入正式卷宗。`

- [ ] Add `.spirit-ai-create*` CSS classes.

- [ ] Run:

```sh
pnpm --filter @ai-novel/api exec tsx --test ../web/test/bookSpiritUiContract.test.ts --test-name-pattern 'AI create'
pnpm --filter @ai-novel/api exec tsx --test ../web/test/projectAiUiContract.test.ts
pnpm --filter @ai-novel/web typecheck
```

Expected: PASS.

---

## Task 8: Entity Module Surface

**Files:**
- Modify: `apps/web/src/features/projects/ProjectList.tsx`
- Modify: `apps/web/src/app/app.css`

- [ ] Replace entity filter/list/detail cards with `SheenCard` wrappers and classes: `spirit-entity-filter`, `spirit-entity-layout`, `spirit-entity-list`, `spirit-entity-detail`.

- [ ] In relation tab, render a `spirit-relationship-map-shell` heading with `书灵墨线关系图` and explanatory copy: `金线表示羁绊，朱砂线表示冲突；关系仍来自正式 Relationship 记录。`

- [ ] Keep `EntityRelationsPanel`, `ReadonlyRelationSummary`, and sub-resource sections behavior unchanged.

- [ ] Add entity CSS classes.

- [ ] Run:

```sh
pnpm --filter @ai-novel/web typecheck
```

Expected: PASS.

---

## Task 9: Planning, Chapter, Scene, and Settings Styling Hooks

**Files:**
- Modify: `apps/web/src/features/planning/PlanningWorkspace.tsx`
- Modify: `apps/web/src/features/chapters/ChapterWorkspace.tsx`
- Modify: `apps/web/src/features/scenes/SceneWorkspace.tsx`
- Modify: `apps/web/src/features/settings/SettingsPage.tsx`
- Modify: `apps/web/src/features/llm-provider/LlmProviderSettings.tsx`
- Modify: `apps/web/src/app/app.css`

- [ ] Add `spirit-planning-workspace` to PlanningWorkspace root.

- [ ] Add `spirit-plan-axis` around the chapter plan list.

- [ ] Change planning action label `创建正式章节` to `落印化章`.

- [ ] Add `spirit-chapter-workspace` to ChapterWorkspace root.

- [ ] Add `spirit-scene-slip-list` to scene list container and `spirit-scene-slip` to scene items.

- [ ] Change chapter context panel title `上下文 / 下一步` to `书灵旁注`.

- [ ] Add `spirit-scene-studio` to SceneWorkspace root.

- [ ] Change SettingsPage heading to `灵枢设置` and main heading to `灵枢模型接入`.

- [ ] Wrap LlmProviderSettings root with class `spirit-provider-gateway` and add heading `Magpie 本地灵枢`.

- [ ] Add corresponding CSS classes for planning axis, scene slips, scene studio, settings layout, and provider gateway.

- [ ] Run:

```sh
pnpm --filter @ai-novel/api exec tsx --test ../web/test/bookSpiritUiContract.test.ts --test-name-pattern 'planning, chapter, scene, and settings'
pnpm --filter @ai-novel/web typecheck
```

Expected: PASS.

---

## Task 10: Full Verification

**Files:**
- Modify as needed: all changed files.

- [ ] Remove unused imports and obsolete CSS references.

- [ ] Run all web helper/UI contract tests:

```sh
pnpm --filter @ai-novel/api exec tsx --test ../web/test/*.test.ts
```

Expected: PASS.

- [ ] Run web typecheck:

```sh
pnpm --filter @ai-novel/web typecheck
```

Expected: PASS.

- [ ] Run web build:

```sh
pnpm --filter @ai-novel/web build
```

Expected: PASS.

- [ ] Manual smoke test at `http://localhost:5173`:
  1. Brand reads `书灵 · AI 小说工作台`.
  2. Shelf only shows project-level actions and `进入小说工作台`.
  3. Workspace nav groups into `执笔创作`, `世界脉络`, and `法度器物`.
  4. `小说卷宗` uses filled cards and an unfilled drawer.
  5. AI create still requires draft review before creation.
  6. Planning shows `落印化章`.
  7. Chapter context panel says `书灵旁注`.
  8. Settings says `灵枢模型接入`.

## Self-Review

- Spec coverage: The plan covers visual tokens, dark theme, reduced-motion, shelf IA, AI create, workspace grouping, dossier, entity surface, planning, chapter, scene, settings, tests, and documentation.
- Placeholder scan: No task uses TBD/TODO/fill-in language. Every task names concrete files, strings, classes, commands, and expected results.
- Type consistency: Shared primitive names match later imports. `WorkbenchShell` supports `WorkspaceSection` keys. Contract tests assert the same class names and labels used by tasks.
