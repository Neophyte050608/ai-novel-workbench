import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { AiDraftsService } from './ai-drafts.service';

test('draft apply rolls back formal data when final status write fails', async () => {
  const state: any = { draft: { id: 'd', projectId: 'p', targetType: 'project_profile', targetId: 'p', payload: { title: 'new' }, status: 'pending', deletedAt: null }, project: { id: 'p', title: 'old', deletedAt: null } };
  const prisma: any = {
    project: { findFirst: async () => state.project, update: async ({ data }: any) => Object.assign(state.project, data) },
    generatedDraft: { findFirst: async () => state.draft, update: async () => { throw new Error('injected final write failure'); } },
    $queryRaw: async () => [{ id: 'd' }],
    $transaction: async (fn: any) => {
      const saved = structuredClone(state);
      try { return await fn(prisma); } catch (error) { Object.assign(state, saved); throw error; }
    },
  };
  await assert.rejects(new AiDraftsService(prisma).applyDraft('p', 'd'));
  assert.equal(state.project.title, 'old');
  assert.equal(state.draft.status, 'pending');
});

test('draft lifecycle checks pending after entering the transaction', async () => {
  const draft: any = { id: 'd', projectId: 'p', targetType: 'project_profile', targetId: 'p', payload: { title: 'new' }, status: 'pending', deletedAt: null };
  let writes = 0;
  const prisma: any = {
    project: { findFirst: async () => ({ id: 'p', deletedAt: null }), update: async () => { writes++; return {}; } },
    generatedDraft: { findFirst: async () => ({ ...draft }), update: async () => ({}) },
    $queryRaw: async () => [{ id: 'd' }],
    $transaction: async (fn: any) => { draft.status = 'discarded'; return fn(prisma); },
  };
  await assert.rejects(new AiDraftsService(prisma).applyDraft('p', 'd'), /pending/);
  assert.equal(writes, 0);
});

test('createDraft rejects manual sourceTaskId binding for standard generation task types', async () => {
  const prisma: any = {
    project: { findFirst: async () => ({ id: 'p', deletedAt: null }) },
    generationTask: {
      findFirst: async () => ({ id: 't', projectId: 'p', type: 'generateScenePlan', status: 'pending', inputFrozenAt: null }),
    },
    generatedDraft: { create: async () => { throw new Error('should not create'); } },
    $queryRaw: async () => [{ id: 'p' }],
    $transaction: async (fn: any) => fn(prisma),
  };
  await assert.rejects(
    new AiDraftsService(prisma).createDraft('p', {
      targetType: 'scene_plan',
      draftType: 'generateScenePlan',
      payload: { goal: 'test' },
      sourceTaskId: 't',
    }),
    /standard generated drafts must be created by generation completion/,
  );
});

test('applyDraft rejects archived chapter and scene targets even without sourceAttemptId', async () => {
  const chapterPrisma: any = {
    project: { findFirst: async () => ({ id: 'p', deletedAt: null }) },
    chapter: { findFirst: async () => ({ id: 'ch', projectId: 'p', status: 'archived', deletedAt: null }) },
    generatedDraft: {
      findFirst: async () => ({
        id: 'd', projectId: 'p', targetType: 'chapter_summary', targetId: 'ch',
        payload: { summary: 'test' }, status: 'pending', sourceAttemptId: null, deletedAt: null,
      }),
    },
    $queryRaw: async () => [{ id: 'd' }],
    $transaction: async (fn: any) => fn(chapterPrisma),
  };
  await assert.rejects(new AiDraftsService(chapterPrisma).applyDraft('p', 'd'), /target_unavailable/);

  const scenePrisma: any = {
    project: { findFirst: async () => ({ id: 'p', deletedAt: null }) },
    scene: { findFirst: async () => ({ id: 's', projectId: 'p', chapterId: 'ch', canonStatus: 'archived', deletedAt: null }) },
    chapter: { findFirst: async () => ({ id: 'ch', projectId: 'p', status: 'draft', deletedAt: null }) },
    generatedDraft: {
      findFirst: async () => ({
        id: 'd2', projectId: 'p', targetType: 'scene_summary', targetId: 's',
        payload: { summary: 'test' }, status: 'pending', sourceAttemptId: null, deletedAt: null,
      }),
    },
    $queryRaw: async () => [{ id: 'd2' }],
    $transaction: async (fn: any) => fn(scenePrisma),
  };
  await assert.rejects(new AiDraftsService(scenePrisma).applyDraft('p', 'd2'), /target_unavailable/);
});
