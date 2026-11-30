import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const projectPage = readFileSync(new URL('../src/pages/NovelWorkspacePage.tsx', import.meta.url), 'utf8');
const dossier = readFileSync(new URL('../src/features/projects/dossier/ProjectDossier.tsx', import.meta.url), 'utf8');
const createPage = readFileSync(new URL('../src/features/projects/create/ProjectCreatePage.tsx', import.meta.url), 'utf8');
const aiWorkspace = readFileSync(new URL('../src/features/projects/ProjectProfileAiWorkspace.tsx', import.meta.url), 'utf8');
const aiCreatePanel = readFileSync(new URL('../src/features/projects/ProjectProfileAiCreatePanel.tsx', import.meta.url), 'utf8');
const appCss = readFileSync(new URL('../src/app/app.css', import.meta.url), 'utf8') + readFileSync(new URL('../src/features/projects/projectSurfaces.css', import.meta.url), 'utf8');

test('AI story draft workspace uses extracted review surfaces instead of legacy drawer or JSON review', () => {
  assert.match(projectPage, /<ProjectCreatePage\b/);
  assert.match(dossier, /<Modal\s+title="AI 故事雏形与基础草案工作区"/);
  assert.match(dossier, /ProjectProfileAiWorkspace/);
  assert.match(createPage, /ProjectProfileAiCreatePanel/);
  assert.match(aiWorkspace, /ProjectProfileDraftReviewColumn/);
  assert.match(aiWorkspace, /ProjectProfileDraftPicker/);
  assert.match(aiCreatePanel, /生成故事雏形与基础草案/);
  assert.match(aiCreatePanel, /先生成完整故事雏形，再提炼小说基础草案/);
  assert.doesNotMatch(`${dossier}\n${createPage}`, /draftPayloadText/);
  assert.doesNotMatch(`${dossier}\n${createPage}\n${aiWorkspace}\n${aiCreatePanel}`, /<SideSheet[^>]+AI/);
});

test('AI review layout has explicit scroll containment and overflow protection', () => {
  assert.match(aiWorkspace, /gridTemplateColumns: 'minmax\(300px, 0\.82fr\) minmax\(0, 1\.35fr\) minmax\(260px, 0\.7fr\)'/);
  assert.match(aiWorkspace, /height: '100%'/);
  assert.match(aiWorkspace, /overflow: 'hidden'/);
  assert.match(aiWorkspace, /overflowY: 'auto'/);
  assert.match(aiWorkspace, /overflowX: 'hidden'/);
  assert.match(aiWorkspace, /overflowWrap: 'anywhere'/);
  assert.match(aiWorkspace, /spirit-project-ai-workspace/);
  assert.match(aiWorkspace, /spirit-project-ai-workspace__console/);
  assert.match(aiWorkspace, /spirit-project-ai-workspace__review/);
  assert.match(aiWorkspace, /spirit-project-ai-workspace__queue/);
  assert.match(appCss, /\.spirit-project-ai-workspace__console \.spirit-ritual-stage/);
  assert.match(appCss, /\.spirit-project-ai-workspace__review-header/);
  assert.match(appCss, /\.ai-story-first-section/);
});

test('AI feedback is guarded and review exposes separate save, discard, and apply actions', () => {
  assert.match(aiWorkspace, /disabled=\{!canRegenerate\}/);
  assert.match(dossier, /onClick=\{handleSaveDraftEdit\}/);
  assert.match(dossier, /onConfirm=\{handleDiscardDraft\}/);
  assert.match(dossier, /onClick=\{handleApplyDraft\}/);
});

test('story-first review remains the first field group and compressed story is never sent raw to project DTO', () => {
  const reviewLogic = readFileSync(new URL('../src/features/projects/projectProfileDraftReview.ts', import.meta.url), 'utf8');
  assert.match(reviewLogic, /title: '0 完整故事雏形'/);
  assert.match(reviewLogic, /key: 'compressedStory'/);
  assert.match(reviewLogic, /delete payload\.compressedStory/);
  assert.match(reviewLogic, /payload\.mainPlot = compressedStory/);
});
