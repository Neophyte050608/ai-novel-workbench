import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { GenerationReferencesService } from './generation-references.service';
import { storyEntityRegistry, type StoryEntityKind } from '@ai-novel/shared-types';

for (const kind of ['factions', 'species', 'world_rules', 'abilities', 'story_items'] as StoryEntityKind[]) {
  test(`${kind}: real source validation requires exact category, scoped snapshot, frozen task and attempt`, async () => {
    const task: Record<string, any> = { id: 'task', projectId: 'p', type: 'generateStoryEntities', status: 'succeeded',
      inputFrozenAt: new Date(), contextSnapshotId: 'snapshot', input: { request: { mode: 'complete', kind } } };
    const attempt = { id: 'attempt', taskId: 'task', projectId: 'p', status: 'succeeded' };
    const snapshot = { id: 'snapshot', projectId: 'p', payload: { completionTargets: [{ targetId: 'target' }] } };
    const lookup = (row: Record<string, any>, where: Record<string, any>) =>
      Object.entries(where).every(([key, value]) => row[key] === value) ? row : null;
    const service = new GenerationReferencesService({
      generationTask: { findFirst: async ({ where }: any) => lookup(task, where) },
      generationTaskAttempt: { findFirst: async ({ where }: any) => lookup(attempt, where) },
      contextSnapshot: { findFirst: async ({ where }: any) => lookup(snapshot, where) },
    } as any);
    const source = { sourceTaskId: 'task', sourceAttemptId: 'attempt', outputIndex: 0, targetType: storyEntityRegistry[kind].targetType, targetId: 'target' };
    await service.validateDraftSource('p', source);
    for (const patch of [{ targetType: 'story_location' }, { targetType: 'story_unknown' }, { targetId: 'other' }, { targetId: null },
      { sourceAttemptId: 'wrong' }, { sourceAttemptId: null }, { outputIndex: -1 }, { outputIndex: 0.5 }, { sourceTaskId: 'wrong' }]) {
      await assert.rejects(service.validateDraftSource('p', { ...source, ...patch }));
    }
    await assert.rejects(service.validateDraftSource('other', source), /project/);
    for (const property of ['projectId', 'taskId', 'status'] as const) {
      const before = attempt[property]; attempt[property] = 'wrong';
      await assert.rejects(service.validateDraftSource('p', source), /attempt/); attempt[property] = before;
    }
    snapshot.projectId = 'other';
    await assert.rejects(service.validateDraftSource('p', source), /target/); snapshot.projectId = 'p';
    task.inputFrozenAt = null;
    await assert.rejects(service.validateDraftSource('p', source), /task/); task.inputFrozenAt = new Date();
    task.status = 'running';
    await assert.rejects(service.validateDraftSource('p', source), /task/);
    attempt.status = 'running';
    await service.validateDraftSource('p', source, true);
    task.status = attempt.status = 'succeeded';
    for (const mode of ['cast', 'prepare', 'classify', 'unknown']) {
      task.input.request.mode = mode;
      await assert.rejects(service.validateDraftSource('p', { ...source, targetId: null }), /category|mode/);
    }
    task.input.request.mode = 'add';
    await service.validateDraftSource('p', { ...source, targetId: null });
    await assert.rejects(service.validateDraftSource('p', source), /target/);
    task.input.request.mode = 'extract';
    await service.validateDraftSource('p', { ...source, targetId: null });
    for (const invalid of ['invalid', '__proto__', 'toString', '', null, undefined]) {
      task.input.request.kind = invalid;
      await assert.rejects(service.validateDraftSource('p', { ...source, targetId: null }), /category|kind/);
    }
  });
}

test('extract adoption rejects switched, edited and archived manuscript sources', async () => {
  const updatedAt = new Date('2026-12-05T00:00:00Z');
  const profile = { chapter: { id: 'ch', status: 'writing' }, currentVersion: { id: 'v1', updatedAt } };
  const service = new GenerationReferencesService({ $queryRaw: async () => [] } as any, {} as any, {
    getProfile: async () => profile,
  } as any);
  const material = { type: 'chapter_version', chapterId: 'ch', id: 'v1', updatedAt: updatedAt.toISOString() };
  await service.validateStoryMaterial('p', material);
  profile.currentVersion.id = 'v2';
  await assert.rejects(() => service.validateStoryMaterial('p', material), /切换版本/);
  profile.currentVersion.id = 'v1';
  profile.currentVersion.updatedAt = new Date('2026-12-06T00:00:00Z');
  await assert.rejects(() => service.validateStoryMaterial('p', material), /已修改/);
  profile.chapter.status = 'archived';
  await assert.rejects(() => service.validateStoryMaterial('p', material), /不可用/);
});

test('extract adoption verifies scene ownership and source type', async () => {
  const updatedAt = new Date('2026-12-05T00:00:00Z');
  const profile = { scene: { id: 's1', chapterId: 'other', canonStatus: 'confirmed' }, currentPlan: { id: 'plan', updatedAt } };
  const service = new GenerationReferencesService({ $queryRaw: async () => [] } as any, {
    getProfile: async () => profile,
  } as any, {
    getChapter: async () => ({ status: 'writing' }),
  } as any);
  const material = { type: 'scene_plan', chapterId: 'ch', sceneId: 's1', id: 'plan', updatedAt: updatedAt.toISOString() };
  await assert.rejects(() => service.validateStoryMaterial('p', material), /不可用/);
  await assert.rejects(() => service.validateStoryMaterial('p', { ...material, type: 'arbitrary' }), /无效/);
});

test('story revision sources require the exact snapshot target and category', async () => {
  const task = { id: 'task', projectId: 'p', type: 'generateStoryEntities', status: 'succeeded',
    inputFrozenAt: new Date(), contextSnapshotId: 'snapshot',
    input: { request: { mode: 'complete', kind: 'characters' } },
  };
  const service = new GenerationReferencesService({
    generationTask: { findFirst: async () => task },
    generationTaskAttempt: { findFirst: async () => ({ status: 'succeeded' }) },
    contextSnapshot: { findFirst: async () => ({ payload: { completionTargets: [{ targetId: 'c1' }] } }) },
  } as any);
  const source = { sourceTaskId: 'task', sourceAttemptId: 'attempt', outputIndex: 0, targetType: 'story_character', targetId: 'c1' };
  await service.validateDraftSource('p', source);
  await assert.rejects(() => service.validateDraftSource('p', { ...source, targetId: 'other' }), /target/);
  await assert.rejects(() => service.validateDraftSource('p', { ...source, targetId: null }), /requires a target/);
  await assert.rejects(() => service.validateDraftSource('p', { ...source, targetType: 'story_location' }), /category/);
});

test('scene extraction rejects an archived parent chapter even when the scene is active', async () => {
  const updatedAt = new Date('2026-12-05T00:00:00Z');
  const service = new GenerationReferencesService({ $queryRaw: async () => [] } as any, {
    getProfile: async () => ({ scene: { chapterId: 'ch', canonStatus: 'confirmed' }, currentVersion: { id: 'v', updatedAt } }),
  } as any, {
    getChapter: async () => ({ status: 'archived' }),
  } as any);
  await assert.rejects(() => service.validateStoryMaterial('p', {
    type: 'scene_version', chapterId: 'ch', sceneId: 'scene', id: 'v', updatedAt: updatedAt.toISOString(),
  }), /章节不可用/);
});

test('extraction source identity cannot pair a chapter source type with a scene', async () => {
  const service = new GenerationReferencesService({ $queryRaw: async () => [] } as any, {
    getProfile: async () => ({ scene: { chapterId: 'ch', canonStatus: 'confirmed' }, currentVersion: { id: 'v', updatedAt: new Date() } }),
  } as any, {
    getChapter: async () => ({ status: 'writing' }),
  } as any);
  await assert.rejects(() => service.validateStoryMaterial('p', {
    type: 'chapter_version', chapterId: 'ch', sceneId: 'scene', id: 'v', updatedAt: new Date().toISOString(),
  }), /无效/);
});
