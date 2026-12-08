import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const projectPage = readFileSync(new URL('../src/pages/NovelWorkspacePage.tsx', import.meta.url), 'utf8');
const dossier = readFileSync(new URL('../src/features/projects/dossier/ProjectDossier.tsx', import.meta.url), 'utf8');
const createPage = readFileSync(new URL('../src/features/projects/create/ProjectCreatePage.tsx', import.meta.url), 'utf8');
const aiWorkspace = readFileSync(new URL('../src/features/projects/ProjectProfileAiWorkspace.tsx', import.meta.url), 'utf8');
const aiCreatePanel = readFileSync(new URL('../src/features/projects/ProjectProfileAiCreatePanel.tsx', import.meta.url), 'utf8');
const appCss = readFileSync(new URL('../src/features/projects/profile-ai/profileAi.css', import.meta.url), 'utf8');
const parts = readFileSync(new URL('../src/features/projects/profile-ai/ProfileAiParts.tsx', import.meta.url), 'utf8');

test('AI story draft workspace uses extracted review surfaces instead of legacy drawer or JSON review', () => {
  assert.match(projectPage, /<ProjectCreatePage\b/);
  assert.match(dossier, /<SpiritTracingSheet title=\{`AI 补全 \/ 修改卷宗/);
  assert.match(dossier, /ProjectProfileAiWorkspace/);
  assert.match(createPage, /ProjectProfileAiCreatePanel/);
  assert.match(aiWorkspace, /ProjectProfileDraftReviewColumn/);
  assert.match(aiWorkspace, /ProjectProfileDraftPicker/);
  assert.match(aiCreatePanel, /生成新书方案/);
  assert.match(aiCreatePanel, /mode="create"/);
  assert.doesNotMatch(`${dossier}\n${createPage}`, /draftPayloadText/);
  assert.doesNotMatch(`${dossier}\n${createPage}\n${aiWorkspace}\n${aiCreatePanel}`, /<SideSheet[^>]+AI/);
});

test('AI review layout has explicit scroll containment and overflow protection', () => {
  assert.match(appCss, /grid-template-columns: minmax\(280px, \.8fr\) minmax\(0, 1\.3fr\)/);
  assert.match(appCss, /height: 100%/);
  assert.match(appCss, /overflow: hidden/);
  assert.match(appCss, /overflow-y: auto/);
  assert.match(appCss, /overflow-wrap: anywhere/);
  assert.match(aiWorkspace, /spirit-project-ai-workspace/);
  assert.match(aiWorkspace, /spirit-project-ai-workspace__console/);
  assert.match(parts, /spirit-project-ai-workspace__review/);
  assert.match(parts, /profile-ai-picker/);
  assert.match(appCss, /\.profile-ai-review-head/);
});

test('AI feedback is guarded and review exposes separate save, discard, and apply actions', () => {
  assert.match(aiWorkspace, /!props.canRegenerate/);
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
