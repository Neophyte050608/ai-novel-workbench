import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { GenerationReferencesService } from './generation-references.service';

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
