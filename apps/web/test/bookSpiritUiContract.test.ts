import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const appCss = readFileSync(new URL('../src/app/designTokens.css', import.meta.url), 'utf8')
  + readFileSync(new URL('../src/app/app.css', import.meta.url), 'utf8')
  + readFileSync(new URL('../src/shared/ui/workbench/workbenchShell.css', import.meta.url), 'utf8')
  + readFileSync(new URL('../src/features/projects/projectSurfaces.css', import.meta.url), 'utf8')
  + readFileSync(new URL('../src/features/entities/entitySurfaces.css', import.meta.url), 'utf8')
  + readFileSync(new URL('../src/features/scenes/sceneWorkspace.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/app/App.tsx', import.meta.url), 'utf8');
const i18n = readFileSync(new URL('../src/shared/i18n/zh-CN.ts', import.meta.url), 'utf8');
function readSources(...paths: string[]) {
  return paths.map((path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')).join('\n');
}

const dossier = readSources('features/projects/dossier/ProjectDossier.tsx');
const createPage = readSources('features/projects/create/ProjectCreatePage.tsx');
const entityModule = readSources('features/entities/EntityModule.tsx');
const assetsModule = readSources('features/entities/AssetsModule.tsx');
const shelf = readSources('features/projects/shelf/ProjectShelf.tsx');
const workspace = readSources('features/projects/workspace/ProjectWorkspace.tsx', 'features/projects/workspace/workspaceNavigation.ts');
const projectPage = readSources('pages/NovelWorkspacePage.tsx');
const _aiCreatePanel = readFileSync(new URL('../src/features/projects/ProjectProfileAiCreatePanel.tsx', import.meta.url), 'utf8');
const aiWorkspace = readFileSync(new URL('../src/features/projects/ProjectProfileAiWorkspace.tsx', import.meta.url), 'utf8');
const planningWorkspace = readFileSync(new URL('../src/features/planning/PlanningWorkspace.tsx', import.meta.url), 'utf8');
const planningWorkspaceCss = readFileSync(new URL('../src/features/planning/planningPaper.css', import.meta.url), 'utf8');
const chapterWorkspace = readSources('features/chapters/ChapterWorkspace.tsx', 'features/chapters/ChapterFlowPanel.tsx', 'features/chapters/ChapterContextPanel.tsx');
const chapterWorkspaceCss = readFileSync(new URL('../src/features/chapters/chapterWorkspace.css', import.meta.url), 'utf8');
const sceneWorkspace = readFileSync(new URL('../src/features/scenes/SceneWorkspace.tsx', import.meta.url), 'utf8');
const settingsPage = readFileSync(new URL('../src/features/settings/SettingsPage.tsx', import.meta.url), 'utf8');
const llmProviderSettings = readFileSync(new URL('../src/features/llm-provider/LlmProviderSettings.tsx', import.meta.url), 'utf8');
const bookSpiritPrimitives = readFileSync(new URL('../src/shared/ui/book-spirit/BookSpiritPrimitives.tsx', import.meta.url), 'utf8');
const workbenchShell = readFileSync(new URL('../src/shared/ui/workbench/WorkbenchShell.tsx', import.meta.url), 'utf8');

test('book-spirit design tokens, motion, and dark theme are centralized in app css', () => {
  assert.match(appCss, /--spirit-canvas/);
  assert.match(appCss, /--spirit-cinnabar/);
  assert.match(appCss, /--spirit-gold/);
  assert.match(appCss, /\[data-spirit-theme=dark\]/);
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

test('the app shell owns navigation across the novel and settings routes', () => {
  assert.equal(app.match(/\buseProjectNavigation\(\)/g)?.length, 1);
  assert.match(app, /<SettingsRoutePage\s*\/>/);
  assert.match(app, /<NovelWorkspacePage\b/);
  assert.doesNotMatch(projectPage, /popstate|\buseProjectNavigation\(\)/);
});

test('shelf layer remains project-only and does not expose project resource shortcuts', () => {
  assert.match(shelf, /BookSpiritEmptyState/);
  assert.match(shelf, /spirit-shelf-stage/);
  assert.match(projectPage, /<ProjectShelf\b[^>]*\bonEnter=\{/);
  assert.match(shelf, /onClick=\{onEnter\}>进入小说工作台/);
  assert.doesNotMatch(shelf, /\b(?:WorkbenchShell|WorkspaceSection|useProjectNavigation|openSection|onSectionChange|onSectionEnter)\b/);
  assert.doesNotMatch(shelf, /开始第一章/);
  assert.doesNotMatch(shelf, /继续写作/);
  assert.doesNotMatch(shelf, /spirit-desk__stat/);
});

test('workspace navigation is grouped by creative responsibility without the bottom companion entry', () => {
  assert.match(workspace, /执笔创作/);
  assert.match(workspace, /世界脉络/);
  assert.match(workspace, /法度器物/);
  assert.match(workspace, /WorkbenchShell/);
  assert.doesNotMatch(workspace, /BookSpiritCompanionCard/);
  assert.doesNotMatch(workbenchShell, /book-spirit-companion-card/);
});

test('entity archive, relation map, and assets keep their book-spirit surfaces', () => {
  assert.match(workspace, /<EntityModule\b/);
  assert.match(workspace, /<AssetsModule\b/);
  for (const surface of ['filter', 'layout', 'list', 'detail']) {
    assert.ok(entityModule.includes(`className="spirit-entity-${surface}"`));
  }
  assert.match(entityModule, /spirit-relationship-map-shell/);
  assert.match(entityModule, /<EntityRelationsPanel\b/);
  assert.match(entityModule, /名录策略/);
  assert.match(entityModule, /BookSpiritInlineEmpty/);
  assert.match(assetsModule, /spirit-assets-module/);
  assert.match(appCss, /\.spirit-entity-layout \{[^}]*grid-template-columns: 380px minmax\(0, 1fr\)/s);
  assert.doesNotMatch(dossier, /spirit-entity-layout|spirit-relationship-map-shell/);
});

test('project dossier collapses empty fields without rendering the unfilled prompt bar', () => {
  assert.match(dossier, /小说卷宗/);
  assert.doesNotMatch(dossier, /UnfilledFieldDrawer/);
  assert.match(dossier, /getFilledProjectDossierItems/);
  assert.match(dossier, /getUnfilledProjectDossierItems/);
  assert.doesNotMatch(dossier, /用 AI 生成草案/);
});

test('project dossier AI workspace is the redesigned entry for existing novels', () => {
  assert.match(appCss, /\.spirit-project-ai-workspace__console \.spirit-ritual-stage/);
  assert.match(appCss, /\.spirit-project-ai-workspace__review-header/);
  assert.match(appCss, /\.spirit-project-ai-workspace__queue-head/);
});

test('book-spirit motion is implemented as visible interaction structures, not static hooks', () => {
  assert.match(bookSpiritPrimitives, /onPointerMove/);
  assert.match(bookSpiritPrimitives, /--spirit-sheen-x/);
  assert.match(bookSpiritPrimitives, /BookSpiritRitualStage/);
  assert.match(bookSpiritPrimitives, /spirit-ritual-thread/);
  assert.match(appCss, /radial-gradient\(320px circle at var\(--spirit-sheen-x/);
  assert.match(appCss, /@keyframes spirit-ink-drop/);
  assert.match(appCss, /@keyframes spirit-slip-unfurl/);
  assert.match(aiWorkspace, /BookSpiritRitualStage/);
  assert.match(aiWorkspace, /spirit-project-ai-workspace__console/);
});

test('book-spirit images avoid blurry oversized background crops', () => {
  assert.doesNotMatch(appCss, /background-size:\s*255%/);
  assert.match(appCss, /image-rendering:\s*auto/);
});

test('book-spirit hero uses the generated character visual as the enlarged display source', () => {
  assert.match(bookSpiritPrimitives, /book-spirit-character-hero\.png/);
  assert.match(appCss, /\.book-spirit-hero-art \{[^}]*object-fit:\s*cover/s);
  assert.doesNotMatch(appCss, /background-size:\s*255%/);
});

test('book-spirit visuals use semantic generated assets by UI role without old hero leftovers', () => {
  assert.match(bookSpiritPrimitives, /book-spirit-character-hero\.png/);
  assert.match(bookSpiritPrimitives, /book-spirit-character-portrait\.png/);
  assert.match(appCss, /book-spirit-character-avatar\.png/);
  assert.match(appCss, /book-spirit-character-empty\.png/);
  assert.doesNotMatch(`${dossier}\n${createPage}\n${shelf}`, /book-spirit-hero-[12]\.png/);
});

test('shelf hero does not draw fixed flow lines across the character art', () => {
  assert.doesNotMatch(shelf, /<svg viewBox="0 0 420 280"/);
  assert.doesNotMatch(shelf, /className="spirit-flow-line"/);
  assert.match(appCss, /\.spirit-shelf-hero__art::after/);
});

test('AI create ritual shows the generated character artwork and keeps the thread low', () => {
  assert.match(bookSpiritPrimitives, /spirit-ritual-character/);
  assert.match(bookSpiritPrimitives, /bookSpiritPortrait/);
  assert.match(appCss, /\.spirit-ritual-thread \{[^}]*bottom:/s);
  assert.doesNotMatch(appCss, /\.spirit-ritual-thread \{[^}]*grid-column:/s);
});

test('create page does not place a standalone character image beside the header controls', () => {
  assert.doesNotMatch(createPage, /spirit-create-character-card/);
  assert.doesNotMatch(createPage, /<BookSpiritHeroArt variant="avatar"/);
  assert.doesNotMatch(appCss, /\.spirit-create-character-card/);
});

test('create page is aligned as one book-spirit desk without oversized outer margins', () => {
  assert.match(createPage, /spirit-create-desk/);
  assert.match(createPage, /spirit-create-header/);
  assert.match(createPage, /spirit-create-mode-switch/);
  assert.match(createPage, /spirit-create-manual-panel/);
  assert.match(appCss, /\.project-create-inner \{\s*width: 100%;\s*margin: 0;\s*padding: 0;/);
  assert.match(appCss, /\.project-create-form-card \{\s*width: 100%;\s*margin: 0;/);
  assert.match(appCss, /\.project-create-page \.ai-create-workspace/);
  assert.doesNotMatch(appCss, /\.project-create-form-card \{[^}]*margin: 18px auto 0;/s);
});

test('workbench uses a canvas shell and item seals without an extra rail thread', () => {
  assert.doesNotMatch(workbenchShell, /spirit-workbench-thread/);
  assert.match(workbenchShell, /spirit-workbench-nav__item/);
  assert.match(workbenchShell, /spirit-workbench-current-book/);
  assert.doesNotMatch(workbenchShell, /spirit-workbench-focus-card/);
  assert.match(workspace, /spirit-workbench-companion/);
  assert.doesNotMatch(appCss, /\.spirit-workbench-thread/);
  assert.match(appCss, /\.spirit-workbench-shell \{[\s\S]*?var\(--spirit-canvas\)/);
  assert.match(appCss, /\.spirit-workbench-content \{[^}]*background:\s*transparent/);
  assert.doesNotMatch(appCss, /\.spirit-workbench-shell \{[\s\S]*?box-shadow:\s*var\(--spirit-shadow-md\)/);
  assert.match(appCss, /\.spirit-module-head/);
});

test('planning, chapter, scene, and settings pages use the new book-spirit surfaces', () => {
  assert.match(planningWorkspace, /spirit-plan-axis/);
  assert.match(planningWorkspace, /落印化章/);
  assert.match(planningWorkspace, /spirit-module-head__kicker/);
  assert.match(planningWorkspace, /spirit-planning-volume-paper/);
  assert.match(planningWorkspace, /<main className="planning-workspace__card spirit-planning-paper spirit-planning-detail-paper/);
  assert.doesNotMatch(planningWorkspace, /<Card className="planning-workspace__card/);
  assert.match(planningWorkspaceCss, /\.spirit-planning-layout\{[^}]*grid-template-columns:minmax\(190px,240px\) minmax\(250px,320px\) minmax\(0,1fr\)/);
  assert.match(chapterWorkspace, /spirit-scene-slip/);
  assert.match(chapterWorkspace, /书灵旁注/);
  assert.match(chapterWorkspace, /spirit-module-head__kicker/);
  assert.match(chapterWorkspace, /<main className="spirit-chapter-main-card/);
  assert.doesNotMatch(chapterWorkspace, /<Card className="spirit-chapter-main-card/);
  assert.match(sceneWorkspace, /spirit-scene-studio/);
  assert.match(settingsPage, /灵枢设置/);
  assert.match(llmProviderSettings, /spirit-provider-gateway/);
});

test('chapter workspace local grid neutralizes legacy app grid areas', () => {
  assert.match(chapterWorkspaceCss, /\.spirit-chapter-layout\s*\{[^}]*grid-template-columns:\s*290px minmax\(0, 1fr\) 280px/s);
  assert.match(chapterWorkspaceCss, /\.spirit-chapter-filter-chips/);
  assert.match(chapterWorkspaceCss, /\.spirit-scene-slip\s*\{[^}]*flex:\s*1 1 170px/s);
  assert.doesNotMatch(chapterWorkspaceCss, /\.spirit-chapter-main-card\s*\{[^}]*overflow:\s*hidden/s);
  assert.match(chapterWorkspaceCss, /\.spirit-chapter-main-card \.spirit-manuscript-sheet\s*\{[^}]*padding:\s*36px 52px 20px/s);
  assert.match(chapterWorkspaceCss, /\.spirit-chapter-layout > \.chapter-workspace__chapters,[\s\S]*?grid-area:\s*auto/);
  assert.doesNotMatch(chapterWorkspaceCss, /\.spirit-chapter-aside\s*\{[^}]*grid-column:\s*2/s);
});
