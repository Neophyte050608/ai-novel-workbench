import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const projectList = readFileSync(new URL('../src/features/projects/ProjectList.tsx', import.meta.url), 'utf8');
const aiWorkspace = readFileSync(new URL('../src/features/projects/ProjectProfileAiWorkspace.tsx', import.meta.url), 'utf8');
const aiCreatePanel = readFileSync(new URL('../src/features/projects/ProjectProfileAiCreatePanel.tsx', import.meta.url), 'utf8');
const appCss = readFileSync(new URL('../src/app/app.css', import.meta.url), 'utf8');

test('AI story draft workspace uses extracted review surfaces instead of legacy drawer or JSON review', () => {
  assert.match(projectList, /AI 故事雏形与基础草案工作区/);
  assert.match(projectList, /ProjectProfileAiWorkspace/);
  assert.match(projectList, /ProjectProfileAiCreatePanel/);
  assert.match(aiWorkspace, /ProjectProfileDraftReviewColumn/);
  assert.match(aiWorkspace, /ProjectProfileDraftPicker/);
  assert.match(aiCreatePanel, /生成故事雏形与基础草案/);
  assert.match(aiCreatePanel, /先生成完整故事雏形，再提炼小说基础草案/);
  assert.doesNotMatch(projectList, /draftPayloadText/);
  assert.doesNotMatch(`${projectList}\n${aiWorkspace}\n${aiCreatePanel}`, /<SideSheet[^>]+AI/);
});

test('AI review layout has explicit scroll containment and overflow protection', () => {
  assert.match(aiWorkspace, /gridTemplateColumns: '280px minmax\(0, 1fr\) 260px'/);
  assert.match(aiWorkspace, /height: '100%'/);
  assert.match(aiWorkspace, /overflow: 'hidden'/);
  assert.match(aiWorkspace, /overflowY: 'auto'/);
  assert.match(aiWorkspace, /overflowX: 'hidden'/);
  assert.match(aiWorkspace, /overflowWrap: 'anywhere'/);
  assert.match(appCss, /\.ai-create-workspace[\s\S]*height: calc\(100vh - 220px\)/);
  assert.match(appCss, /\.ai-create-workspace[\s\S]*overflow: hidden/);
  assert.match(appCss, /\.ai-create-review-pane[\s\S]*grid-template-rows: auto minmax\(0, 1fr\)/);
  assert.match(appCss, /\.ai-story-first-section/);
});

test('AI interactions expose guarded button states for generation, feedback, save, apply, discard, and create', () => {
  assert.match(projectList, /canCreateCandidate/);
  assert.match(projectList, /candidateTitle/);
  assert.match(aiCreatePanel, /disabled=\{!canCreateCandidate\}/);
  assert.match(projectList, /canRegenerateDraft/);
  assert.match(aiWorkspace, /disabled=\{!canRegenerate\}/);
  assert.match(projectList, /canSaveDraftEdit/);
  assert.match(projectList, /disabled=\{!canSaveDraftEdit\}/);
  assert.match(projectList, /canApplyDraft/);
  assert.match(projectList, /disabled=\{!canApplyDraft\}/);
  assert.match(projectList, /丢弃这个基础草案/);
  assert.match(projectList, /onConfirm=\{handleDiscardDraft\}/);
  assert.match(projectList, /getNextProjectProfileDraftIdAfterDiscard/);
  assert.match(projectList, /hasProjectProfileDraftSaveableContent/);
});

test('story-first review remains the first field group and compressed story is never sent raw to project DTO', () => {
  const reviewLogic = readFileSync(new URL('../src/features/projects/projectProfileDraftReview.ts', import.meta.url), 'utf8');
  assert.match(reviewLogic, /title: '0 完整故事雏形'/);
  assert.match(reviewLogic, /key: 'compressedStory'/);
  assert.match(reviewLogic, /delete payload\.compressedStory/);
  assert.match(reviewLogic, /payload\.mainPlot = compressedStory/);
});
