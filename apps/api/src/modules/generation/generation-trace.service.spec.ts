import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generationRequestHash } from './generation-input';
import { GenerationTraceService } from './generation-trace.service';

type Row = Record<string, any>;

function createTraceFixture() {
  const now = new Date('2026-12-20T00:00:00.000Z');
  const state = {
    project: { id: 'p1', deletedAt: null } as Row,
    chapters: new Map<string, Row>([
      ['ch1', { id: 'ch1', projectId: 'p1', title: '第一章', status: 'draft', deletedAt: null }],
      ['ch2', { id: 'ch2', projectId: 'p1', title: '第二章', status: 'draft', deletedAt: null }],
    ]),
    scenes: new Map<string, Row>([
      ['sc1', { id: 'sc1', projectId: 'p1', chapterId: 'ch1', title: '场景一', canonStatus: 'draft', deletedAt: null }],
      ['sc2', { id: 'sc2', projectId: 'p1', chapterId: 'ch2', title: '场景二', canonStatus: 'draft', deletedAt: null }],
    ]),
    tasks: [] as Row[],
    attempts: [] as Row[],
    drafts: [] as Row[],
    renders: new Map<string, Row>(),
    snapshots: new Map<string, Row>(),
  };

  const references = {
    async ensureProject(projectId: string) {
      assert.equal(projectId, state.project.id);
    },
    async task(projectId: string | null, taskId: string) {
      const found = state.tasks.find((row) => row.id === taskId && row.projectId === projectId);
      assert.ok(found, `task ${taskId} exists`);
      return found;
    },
    async historyScene(projectId: string, sceneId: string) {
      const scene = state.scenes.get(sceneId);
      return scene && scene.projectId === projectId ? scene : null;
    },
    async historyChapter(projectId: string, chapterId: string) {
      const chapter = state.chapters.get(chapterId);
      return chapter && chapter.projectId === projectId ? chapter : null;
    },
    async auditResultPage() {
      return [];
    },
    async historyResult() {
      return null;
    },
  };

  const drafts = {
    async listTaskDrafts(projectId: string | null, taskId: string) {
      return state.drafts.filter((row) => row.projectId === projectId && row.sourceTaskId === taskId);
    },
    async auditPage(projectId: string, cursor?: string) {
      const rows = state.drafts
        .filter((row) => row.projectId === projectId)
        .sort((a, b) => a.id.localeCompare(b.id));
      return cursor ? rows.filter((row) => row.id > cursor) : rows;
    },
    async getHistoricalDraft(projectId: string, draftId: string) {
      const found = state.drafts.find((row) => row.id === draftId && row.projectId === projectId);
      assert.ok(found, `draft ${draftId} exists`);
      return found;
    },
  };

  const prompts = {
    async getRender(taskId: string) {
      return state.renders.get(taskId) ?? null;
    },
  };

  const context = {
    async getTraceSnapshot(projectId: string | null, snapshotId: string) {
      const snap = state.snapshots.get(snapshotId);
      return snap && snap.projectId === projectId ? snap : null;
    },
  };

  const prisma = {
    generationTask: {
      async findUnique({ where }: Row) {
        return state.tasks.find((row) => row.id === where.id) ?? null;
      },
      async findMany({ where }: Row) {
        const rows = state.tasks
          .filter((row) => row.projectId === where.projectId)
          .sort((a, b) => a.id.localeCompare(b.id));
        return where.id?.gt ? rows.filter((row) => row.id > where.id.gt) : rows;
      },
    },
    generationTaskAttempt: {
      async findUnique({ where }: Row) {
        return state.attempts.find((row) => row.id === where.id) ?? null;
      },
      async findMany({ where }: Row) {
        if (where.taskId) {
          return state.attempts
            .filter((row) => row.taskId === where.taskId)
            .sort((a, b) => a.attemptNo - b.attemptNo);
        }
        const rows = state.attempts
          .filter((row) => row.projectId === where.projectId)
          .sort((a, b) => a.id.localeCompare(b.id));
        return where.id?.gt ? rows.filter((row) => row.id > where.id.gt) : rows;
      },
    },
  };

  const service = new GenerationTraceService(
    prisma as any,
    references as any,
    drafts as any,
    prompts as any,
    context as any,
  );

  function addReviewTask(options: {
    taskId: string;
    chapterId: string | null;
    sceneId: string | null;
    draftId?: string;
    draftTargetType?: string;
    draftTargetId?: string | null;
    draftType?: string;
    sourceDraftId?: string | null;
    status?: string;
    error?: string | null;
  }) {
    const snapshotId = `snap-${options.taskId}`;
    const attemptId = `att-${options.taskId}`;
    const effectiveConfig = { model: 'mock-critic', temperature: 0.25 };
    const snapshotPayload = {
      targetKind: options.sceneId ? 'scene' : 'chapter',
      chapterId: options.chapterId,
      sceneId: options.sceneId,
    };
    const renderedSystem = 'critic system';
    const renderedUser = 'critic user';
    const hash = generationRequestHash({
      messages: [
        { role: 'system', content: renderedSystem },
        { role: 'user', content: renderedUser },
      ],
      config: effectiveConfig,
      context: snapshotPayload,
    });

    state.snapshots.set(snapshotId, {
      id: snapshotId,
      projectId: 'p1',
      purpose: 'review_writing',
      sourceRefs: [],
      tokenEstimate: 120,
      payload: snapshotPayload,
    });
    state.renders.set(options.taskId, {
      id: `render-${options.taskId}`,
      generationTaskId: options.taskId,
      promptVersionId: 'pv-1',
      renderedSystem,
      renderedUser,
      renderedHash: hash,
    });
    state.tasks.push({
      id: options.taskId,
      projectId: 'p1',
      chapterId: options.chapterId,
      sceneId: options.sceneId,
      type: 'reviewWriting',
      status: options.status ?? 'succeeded',
      previousTaskId: null,
      sourceDraftId: options.sourceDraftId ?? null,
      inputFrozenAt: now,
      contextSnapshotId: snapshotId,
      promptVersionId: 'pv-1',
      providerId: 'prov-1',
      effectiveConfig,
      input: {},
      error: options.error ?? null,
    });
    state.attempts.push({
      id: attemptId,
      projectId: 'p1',
      taskId: options.taskId,
      attemptNo: 1,
      status: options.status === 'failed' ? 'failed' : 'succeeded',
      requestHash: hash,
      rawOutputText: '{"summary":"ok","issues":[]}',
      outputPayload: {},
    });
    if (options.draftId) {
      state.drafts.push({
        id: options.draftId,
        projectId: 'p1',
        targetType: options.draftTargetType ?? 'writing_review',
        targetId: options.draftTargetId !== undefined ? options.draftTargetId : (options.sceneId ?? options.chapterId),
        draftType: options.draftType ?? 'reviewWriting',
        status: 'pending',
        sourceTaskId: options.taskId,
        sourceAttemptId: attemptId,
        appliedTargetType: null,
        appliedTargetId: null,
        payload: { summary: 'ok', issues: [] },
      });
    }
  }

  return { state, service, addReviewTask };
}

test('GenerationTraceService traces scene-level and chapter-level reviewWriting tasks with zero warnings and exposes task errors', async () => {
  const f = createTraceFixture();

  f.state.drafts.push({
    id: 'draft-prev-scene',
    projectId: 'p1',
    targetType: 'writing_review',
    targetId: 'sc1',
    draftType: 'reviewWriting',
    status: 'superseded',
    sourceTaskId: null,
    sourceAttemptId: null,
    appliedTargetType: null,
    appliedTargetId: null,
    payload: { summary: 'old', issues: [] },
  });
  f.addReviewTask({
    taskId: 'task-scene',
    chapterId: 'ch1',
    sceneId: 'sc1',
    draftId: 'draft-scene',
    sourceDraftId: 'draft-prev-scene',
  });
  f.addReviewTask({
    taskId: 'task-chapter',
    chapterId: 'ch1',
    sceneId: null,
    draftId: 'draft-chapter',
  });
  f.addReviewTask({
    taskId: 'task-failed',
    chapterId: 'ch1',
    sceneId: null,
    status: 'failed',
    error: 'LLM output must be valid JSON',
  });

  const sceneTrace = await f.service.getTrace('p1', 'task-scene', true);
  assert.deepEqual(sceneTrace.warnings, []);
  assert.equal(sceneTrace.task.type, 'reviewWriting');
  assert.equal(sceneTrace.target?.id, 'sc1');
  assert.equal(sceneTrace.drafts.length, 1);

  const chapterTrace = await f.service.getTrace('p1', 'task-chapter', true);
  assert.deepEqual(chapterTrace.warnings, []);
  assert.equal(chapterTrace.target, null);
  assert.equal(chapterTrace.drafts.length, 1);

  const failedTrace = await f.service.getTrace('p1', 'task-failed');
  assert.equal(failedTrace.task.error, 'LLM output must be valid JSON');
  assert.deepEqual(failedTrace.warnings, []);

  // Only valid references exist (note: draft-prev-scene has no sourceTaskId, so no sourceAttemptId check)
  assert.deepEqual(await f.service.auditReferences('p1'), []);
});

test('GenerationTraceService reports target_unavailable when reviewWriting chapter or scene is archived', async () => {
  const f = createTraceFixture();
  f.addReviewTask({ taskId: 'task-ch', chapterId: 'ch1', sceneId: null, draftId: 'draft-ch' });
  f.addReviewTask({ taskId: 'task-sc', chapterId: 'ch2', sceneId: 'sc2', draftId: 'draft-sc' });

  f.state.chapters.get('ch1')!.status = 'archived';
  f.state.scenes.get('sc2')!.canonStatus = 'archived';

  const chTrace = await f.service.getTrace('p1', 'task-ch');
  assert.deepEqual(chTrace.warnings, [{ code: 'target_unavailable', id: 'ch1' }]);

  const scTrace = await f.service.getTrace('p1', 'task-sc');
  assert.deepEqual(scTrace.warnings, [{ code: 'target_unavailable', id: 'sc2' }]);
});

test('GenerationTraceService.auditReferences reports target_mismatch for invalid reviewWriting drafts and sourceDraftId links', async () => {
  const f = createTraceFixture();

  // Bad draft: scene-level reviewWriting task pointing at chapterId instead of sceneId
  f.addReviewTask({
    taskId: 'task-bad-target-id',
    chapterId: 'ch1',
    sceneId: 'sc1',
    draftId: 'draft-wrong-id',
    draftTargetId: 'ch1',
  });

  // Bad draft: wrong targetType
  f.addReviewTask({
    taskId: 'task-bad-target-type',
    chapterId: 'ch1',
    sceneId: null,
    draftId: 'draft-wrong-type',
    draftTargetType: 'chapter_version',
  });

  // Bad sourceDraftId: chapter-level task referencing a scene-level writing_review draft
  f.state.drafts.push({
    id: 'draft-scene-source',
    projectId: 'p1',
    targetType: 'writing_review',
    targetId: 'sc1',
    draftType: 'reviewWriting',
    status: 'superseded',
    sourceTaskId: null,
    sourceAttemptId: null,
    appliedTargetType: null,
    appliedTargetId: null,
    payload: {},
  });
  f.addReviewTask({
    taskId: 'task-bad-source',
    chapterId: 'ch1',
    sceneId: null,
    sourceDraftId: 'draft-scene-source',
  });

  const issues = await f.service.auditReferences('p1');
  assert.ok(issues.some((issue) => issue.code === 'target_mismatch' && issue.id === 'draft-wrong-id'));
  assert.ok(issues.some((issue) => issue.code === 'target_mismatch' && issue.id === 'draft-wrong-type'));
  assert.ok(
    issues.some(
      (issue) =>
        issue.code === 'target_mismatch' && issue.id === 'task-bad-source' && issue.field === 'sourceDraftId',
    ),
  );
});
