import test from 'node:test';
import assert from 'node:assert/strict';
import { getDossierCompleteness, getDossierTocGroups } from '../src/features/projects/dossier/projectDossierModel';
import type { Project } from '../src/features/projects/types';

const baseProject = {
  id: 'p1',
  title: '纸上灯',
  status: 'planning',
  language: 'zh-CN',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  genres: [],
  tags: [],
  _count: { chapters: 0, characters: 0, worldItems: 0, generationTasks: 0 },
} satisfies Project;

test('dossier toc contains all 20 fields in three groups', () => {
  const groups = getDossierTocGroups(baseProject);
  const items = groups.flatMap((group) => group.items);

  assert.equal(groups.length, 3);
  assert.equal(items.length, 20);
  assert.deepEqual(items.map((item) => item.key), [
    'title', 'subtitle', 'status', 'logline', 'summary',
    'premise', 'coreIdea', 'mainPlot', 'intro', 'storySeed', 'worldview', 'eraBackground',
    'targetLength', 'estimatedChapters', 'wordsPerChapter', 'language', 'writingStyle', 'tone', 'pov', 'protagonist',
  ]);
  assert.deepEqual(groups.map((group) => group.total), [5, 7, 8]);
});

test('dossier toc marks six banner targets', () => {
  const bannerKeys = getDossierTocGroups(baseProject).flatMap((group) => group.items).filter((item) => item.target === 'banner').map((item) => item.key);
  assert.deepEqual(bannerKeys, ['title', 'subtitle', 'status', 'estimatedChapters', 'wordsPerChapter', 'language']);
});

test('dossier completeness treats empty strings as unfilled and zero as filled', () => {
  const project = { ...baseProject, title: '', estimatedChapters: 0, wordsPerChapter: 0, logline: '一句话' } as Project;
  const completeness = getDossierCompleteness(project);
  const groups = getDossierTocGroups(project);
  const byKey = Object.fromEntries(groups.flatMap((group) => group.items).map((item) => [item.key, item.filled]));

  assert.equal(completeness.total, 20);
  assert.equal(byKey.title, false);
  assert.equal(byKey.estimatedChapters, true);
  assert.equal(byKey.wordsPerChapter, true);
  assert.equal(byKey.logline, true);
  assert.equal(completeness.filled, 5);
});

test('dossier toc counts chars only for long fields', () => {
  const project = { ...baseProject, title: '四字标题', logline: '开篇\n线索', targetLength: '二十万字', writingStyle: '细腻'.repeat(3) } as Project;
  const byKey = Object.fromEntries(getDossierTocGroups(project).flatMap((group) => group.items).map((item) => [item.key, item.chars]));

  assert.equal(byKey.title, 0);
  assert.equal(byKey.targetLength, 0);
  assert.equal(byKey.logline, 5);
  assert.equal(byKey.writingStyle, 6);
});
