import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { AiDraftsService } from './ai-drafts.service';

type AnyRecord = Record<string, any>;

function createRecapApplyHarness(draftOverride: AnyRecord) {
  const createdSummaries: AnyRecord[] = [];
  const createdHandoffs: AnyRecord[] = [];
  const createdChapterSummaries: AnyRecord[] = [];
  const draftState: AnyRecord = {
    id: 'draft-recap-1',
    projectId: 'proj-1',
    targetType: 'scene_summary',
    targetId: 'scene-1',
    draftType: 'summarizeScene',
    status: 'pending',
    sourceTaskId: null,
    sourceAttemptId: null,
    outputIndex: null,
    deletedAt: null,
    generationMetadata: { intent: 'scene_recap' },
    payload: {},
    ...draftOverride,
  };

  const prisma: AnyRecord = {
    async $queryRaw() { return []; },
    async $transaction(fn: (tx: AnyRecord) => Promise<unknown>) { return fn(prisma); },
    project: {
      async findFirst({ where }: AnyRecord) {
        return where.id === 'proj-1' ? { id: 'proj-1', deletedAt: null } : null;
      },
    },
    chapter: {
      async findFirst({ where }: AnyRecord) {
        return where.id === 'ch-1' && where.projectId === 'proj-1'
          ? { id: 'ch-1', projectId: 'proj-1', status: 'writing', deletedAt: null }
          : null;
      },
    },
    scene: {
      async findFirst({ where, orderBy }: AnyRecord) {
        if (orderBy && where.orderIndex?.gt === 0) {
          return { id: 'scene-2', projectId: 'proj-1', chapterId: 'ch-1', orderIndex: 1, canonStatus: 'draft', deletedAt: null };
        }
        if (where.id === 'scene-1') {
          return { id: 'scene-1', projectId: 'proj-1', chapterId: 'ch-1', orderIndex: 0, canonStatus: 'draft', deletedAt: null };
        }
        if (where.id === 'scene-2') {
          return { id: 'scene-2', projectId: 'proj-1', chapterId: 'ch-1', orderIndex: 1, canonStatus: 'draft', deletedAt: null };
        }
        return null;
      },
    },
    sceneVersion: {
      async findFirst({ where }: AnyRecord) {
        return where.id === 'ver-1' && where.sceneId === 'scene-1' ? { id: 'ver-1' } : null;
      },
    },
    sceneSummary: {
      async create({ data }: AnyRecord) {
        const row = { id: `sum-${createdSummaries.length + 1}`, ...data };
        createdSummaries.push(row);
        return row;
      },
    },
    sceneHandoff: {
      async create({ data }: AnyRecord) {
        const row = { id: `han-${createdHandoffs.length + 1}`, ...data };
        createdHandoffs.push(row);
        return row;
      },
    },
    chapterVersion: {
      async findFirst({ where }: AnyRecord) {
        return where.id === 'ch-ver-1' && where.chapterId === 'ch-1' ? { id: 'ch-ver-1' } : null;
      },
    },
    chapterSummary: {
      async create({ data }: AnyRecord) {
        const row = { id: `csum-${createdChapterSummaries.length + 1}`, ...data };
        createdChapterSummaries.push(row);
        return row;
      },
    },
    generatedDraft: {
      async findFirst({ where }: AnyRecord) {
        return where.id === draftState.id ? { ...draftState } : null;
      },
      async update({ data }: AnyRecord) {
        Object.assign(draftState, data);
        return { ...draftState };
      },
    },
  };

  return {
    service: new AiDraftsService(prisma as any),
    createdSummaries,
    createdHandoffs,
    createdChapterSummaries,
  };
}

test('applyDraft for scene_summary creates draft-status SceneSummary with provenance and never auto-confirms', async () => {
  const { service, createdSummaries } = createRecapApplyHarness({
    targetType: 'scene_summary',
    payload: {
      sceneVersionId: 'ver-1',
      summary: '林砚在雨夜码头查清货单编号并惊动暗哨。',
      keyEvents: ['核对货单', '铜钟拉响'],
      newFacts: ['编号 047 指向三年前沉船'],
    },
  });

  const applied = await service.applyDraft('proj-1', 'draft-recap-1', {});
  assert.equal(applied.status, 'applied');
  assert.equal(applied.appliedTargetType, 'scene_summary');
  assert.equal(createdSummaries.length, 1);
  assert.equal(createdSummaries[0].canonStatus, 'draft');
  assert.equal(createdSummaries[0].sceneVersionId, 'ver-1');
  assert.equal(createdSummaries[0].createdBy, 'ai');
  assert.equal(createdSummaries[0].sourceType, 'generated_draft');
  assert.equal(createdSummaries[0].sourceId, 'draft-recap-1');
});

test('applyDraft for scene_handoff creates draft-status SceneHandoff, auto-resolves nextSceneId, and drops deleted sceneVersionId', async () => {
  const { service, createdHandoffs } = createRecapApplyHarness({
    targetType: 'scene_handoff',
    payload: {
      sceneVersionId: 'ver-deleted',
      readerKnows: ['港口开始封锁'],
      nextSceneMust: ['写林砚甩脱追兵并接头'],
      riskNotes: ['勿提前暴露内线身份'],
    },
  });

  const applied = await service.applyDraft('proj-1', 'draft-recap-1', {});
  assert.equal(applied.status, 'applied');
  assert.equal(applied.appliedTargetType, 'scene_handoff');
  assert.equal(createdHandoffs.length, 1);
  assert.equal(createdHandoffs[0].canonStatus, 'draft');
  assert.equal(createdHandoffs[0].sceneVersionId, undefined);
  assert.equal(createdHandoffs[0].nextSceneId, 'scene-2');
  assert.equal(createdHandoffs[0].sourceType, 'generated_draft');
  assert.equal(createdHandoffs[0].sourceId, 'draft-recap-1');
});

test('applyDraft for scene_handoff rejects empty payload', async () => {
  const { service } = createRecapApplyHarness({
    targetType: 'scene_handoff',
    payload: { readerKnows: [], nextSceneMust: [] },
  });
  await assert.rejects(() => service.applyDraft('proj-1', 'draft-recap-1', {}), BadRequestException);
});

test('applyDraft for chapter_summary creates draft-status ChapterSummary with provenance and drops stale chapterVersionId', async () => {
  const { service, createdChapterSummaries } = createRecapApplyHarness({
    id: 'draft-csum-1',
    targetType: 'chapter_summary',
    targetId: 'ch-1',
    draftType: 'summarizeChapter',
    payload: {
      chapterVersionId: 'ch-ver-1',
      summary: '本章林砚在雨夜核对货单并退入旧灯塔与内线摊牌。',
      keyEvents: ['核对货单', '灯塔摊牌'],
      characterChanges: ['林砚确认内线动摇'],
      newFacts: ['047 号铁箱源自三年前沉船'],
    },
  });

  const applied = await service.applyDraft('proj-1', 'draft-csum-1', {});
  assert.equal(applied.status, 'applied');
  assert.equal(applied.appliedTargetType, 'chapter_summary');
  assert.equal(createdChapterSummaries.length, 1);
  assert.equal(createdChapterSummaries[0].canonStatus, 'draft');
  assert.equal(createdChapterSummaries[0].chapterVersionId, 'ch-ver-1');
  assert.equal(createdChapterSummaries[0].createdBy, 'ai_draft');
  assert.equal(createdChapterSummaries[0].sourceType, 'generated_draft');
  assert.equal(createdChapterSummaries[0].sourceId, 'draft-csum-1');

  const stale = createRecapApplyHarness({
    id: 'draft-csum-2',
    targetType: 'chapter_summary',
    targetId: 'ch-1',
    draftType: 'summarizeChapter',
    payload: {
      chapterVersionId: 'ch-ver-deleted',
      summary: '本章汇总摘要。',
      keyEvents: [],
    },
  });
  await stale.service.applyDraft('proj-1', 'draft-csum-2', {});
  assert.equal(stale.createdChapterSummaries[0].chapterVersionId, null);
  assert.equal(stale.createdChapterSummaries[0].canonStatus, 'draft');
});
