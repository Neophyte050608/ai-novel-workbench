import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { GenerationReferencesService } from './generation-references.service';

type Row = Record<string, any>;

function createReferencesFixture(overrides: {
  task?: Partial<Row>;
  attempt?: Partial<Row>;
  chapter?: Partial<Row>;
  scene?: Partial<Row>;
} = {}) {
  const now = new Date('2026-12-20T00:00:00.000Z');
  const task: Row = {
    id: 'task-1',
    projectId: 'p1',
    chapterId: 'ch1',
    sceneId: 'sc1',
    type: 'reviewWriting',
    status: 'running',
    inputFrozenAt: now,
    ...overrides.task,
  };
  const attempt: Row = {
    id: 'att-1',
    taskId: task.id,
    projectId: task.projectId,
    status: 'running',
    ...overrides.attempt,
  };
  const chapter: Row = {
    id: 'ch1',
    projectId: 'p1',
    status: 'draft',
    deletedAt: null,
    ...overrides.chapter,
  };
  const scene: Row = {
    id: 'sc1',
    projectId: 'p1',
    chapterId: 'ch1',
    canonStatus: 'draft',
    deletedAt: null,
    ...overrides.scene,
  };

  const prisma = {
    generationTask: {
      async findFirst({ where }: Row) {
        return where.id === task.id && where.projectId === task.projectId ? task : null;
      },
    },
    generationTaskAttempt: {
      async findFirst({ where }: Row) {
        return where.id === attempt.id && where.taskId === attempt.taskId && where.projectId === attempt.projectId
          ? attempt
          : null;
      },
    },
  };

  const scenes = {
    async getScene(projectId: string, sceneId: string) {
      assert.equal(projectId, scene.projectId);
      assert.equal(sceneId, scene.id);
      return scene;
    },
  };

  const chapters = {
    async getChapter(projectId: string, chapterId: string) {
      assert.equal(projectId, chapter.projectId);
      assert.equal(chapterId, chapter.id);
      return chapter;
    },
  };

  const service = new GenerationReferencesService(
    prisma as any,
    scenes as any,
    chapters as any,
    {} as any,
    {} as any,
  );

  return { service, task, attempt, chapter, scene };
}

test('GenerationReferencesService.validateDraftSource accepts valid scene-level and chapter-level reviewWriting drafts', async () => {
  // Scene-level completing (running)
  const sceneCompleting = createReferencesFixture();
  await sceneCompleting.service.validateDraftSource(
    'p1',
    {
      sourceTaskId: 'task-1',
      sourceAttemptId: 'att-1',
      outputIndex: 0,
      targetType: 'writing_review',
      targetId: 'sc1',
    },
    true,
  );

  // Scene-level post-completion (succeeded)
  const sceneSucceeded = createReferencesFixture({
    task: { status: 'succeeded' },
    attempt: { status: 'succeeded' },
  });
  await sceneSucceeded.service.validateDraftSource(
    'p1',
    {
      sourceTaskId: 'task-1',
      sourceAttemptId: 'att-1',
      outputIndex: 0,
      targetType: 'writing_review',
      targetId: 'sc1',
    },
    false,
  );

  // Chapter-level completing & post-completion
  const chapterCompleting = createReferencesFixture({
    task: { sceneId: null, status: 'running' },
    attempt: { status: 'running' },
  });
  await chapterCompleting.service.validateDraftSource(
    'p1',
    {
      sourceTaskId: 'task-1',
      sourceAttemptId: 'att-1',
      outputIndex: 0,
      targetType: 'writing_review',
      targetId: 'ch1',
    },
    true,
  );

  const chapterSucceeded = createReferencesFixture({
    task: { sceneId: null, status: 'succeeded' },
    attempt: { status: 'succeeded' },
  });
  await chapterSucceeded.service.validateDraftSource(
    'p1',
    {
      sourceTaskId: 'task-1',
      sourceAttemptId: 'att-1',
      outputIndex: 0,
      targetType: 'writing_review',
      targetId: 'ch1',
    },
    false,
  );
});

test('GenerationReferencesService.validateDraftSource rejects mismatched reviewWriting targets, statuses, indices, and archived resources', async () => {
  const validDraft = {
    sourceTaskId: 'task-1',
    sourceAttemptId: 'att-1',
    outputIndex: 0,
    targetType: 'writing_review',
    targetId: 'sc1',
  };

  // Mismatched targetType
  await assert.rejects(
    createReferencesFixture().service.validateDraftSource(
      'p1',
      { ...validDraft, targetType: 'scene_version' },
      true,
    ),
    /draft target does not match writing review generation task/,
  );

  // Scene-level task with chapterId as draft.targetId
  await assert.rejects(
    createReferencesFixture().service.validateDraftSource(
      'p1',
      { ...validDraft, targetId: 'ch1' },
      true,
    ),
    /draft target does not match writing review generation task/,
  );

  // Chapter-level task with wrong targetId
  await assert.rejects(
    createReferencesFixture({ task: { sceneId: null } }).service.validateDraftSource(
      'p1',
      { ...validDraft, targetId: 'sc1' },
      true,
    ),
    /draft target does not match writing review generation task/,
  );

  // Non-zero outputIndex
  await assert.rejects(
    createReferencesFixture().service.validateDraftSource(
      'p1',
      { ...validDraft, outputIndex: 1 },
      true,
    ),
    /draft target does not match writing review generation task/,
  );

  // Missing inputFrozenAt
  await assert.rejects(
    createReferencesFixture({ task: { inputFrozenAt: null } }).service.validateDraftSource('p1', validDraft, true),
    /draft target does not match writing review generation task/,
  );

  // Missing chapterId
  await assert.rejects(
    createReferencesFixture({ task: { chapterId: null } }).service.validateDraftSource('p1', validDraft, true),
    /draft target does not match writing review generation task/,
  );

  // Task status mismatch (succeeded while completing=true)
  await assert.rejects(
    createReferencesFixture({ task: { status: 'succeeded' } }).service.validateDraftSource('p1', validDraft, true),
    /draft target does not match writing review generation task/,
  );

  // Global projectId = null rejected
  await assert.rejects(
    createReferencesFixture({ task: { projectId: null }, attempt: { projectId: null } }).service.validateDraftSource(
      null,
      validDraft,
      true,
    ),
    /draft target does not match writing review generation task/,
  );

  // Archived scene rejected
  await assert.rejects(
    createReferencesFixture({ scene: { canonStatus: 'archived' } }).service.validateDraftSource(
      'p1',
      validDraft,
      true,
    ),
    BadRequestException,
  );

  // Scene belonging to another chapter rejected
  await assert.rejects(
    createReferencesFixture({ scene: { chapterId: 'ch-other' } }).service.validateDraftSource(
      'p1',
      validDraft,
      true,
    ),
    /scene target does not belong to chapter\/project/,
  );

  // Archived chapter rejected for chapter-level review
  await assert.rejects(
    createReferencesFixture({
      task: { sceneId: null },
      chapter: { status: 'archived' },
    }).service.validateDraftSource('p1', { ...validDraft, targetId: 'ch1' }, true),
    /target_unavailable/,
  );
});
