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
