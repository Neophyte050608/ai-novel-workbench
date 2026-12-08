import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { AiDraftsService } from './ai-drafts.service';

type AnyRecord = Record<string, any>;

function createChapterScenesApplyHarness(existingOrderIndexes: number[] = [0, 1]) {
  const createdScenes: AnyRecord[] = [];
  const createdPlans: AnyRecord[] = [];
  const activatedPlans: Array<{ sceneId: string; planId: string }> = [];
  const reads = { scenes: 0, characters: 0, locations: 0 };
  const draftState: AnyRecord = {
    id: 'draft-cs-1',
    projectId: 'proj-1',
    targetType: 'chapter_scenes',
    targetId: 'ch-1',
    draftType: 'generateChapterScenes',
    status: 'pending',
    sourceTaskId: null,
    sourceAttemptId: null,
    outputIndex: null,
    deletedAt: null,
    generationMetadata: { intent: 'chapter_scenes' },
    payload: {
      scenes: [
        {
          title: '雨夜接头',
          goal: '拿到密信',
          storyTimeLabel: '戌时三刻',
          povCharacterId: 'char-1',
          primaryLocationId: 'loc-deleted',
          outline: '茶馆后巷碰面',
          conflict: '暗哨逼近',
          nextHook: '密信缺了半页',
        },
        {
          title: '跳过这场',
          goal: '过渡',
          outline: '不采用',
        },
        {
          title: '码头对质',
          goal: '揭穿叛徒',
          outline: '在货栈内当面摊牌',
          consequence: '船队被迫提前起航',
        },
      ],
    },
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
        return where.id === 'ch-1' && where.projectId === 'proj-1' ? { id: 'ch-1', projectId: 'proj-1', status: 'writing', deletedAt: null } : null;
      },
    },
    character: {
      async findMany({ where }: AnyRecord) {
        reads.characters++;
        return where.projectId === 'proj-1' && where.id.in.includes('char-1') ? [{ id: 'char-1' }] : [];
      },
      async findFirst({ where }: AnyRecord) {
        return where.id === 'char-1' && where.projectId === 'proj-1' ? { id: 'char-1' } : null;
      },
    },
    location: {
      async findMany() { reads.locations++; return []; },
      async findFirst() {
        return null; // loc-deleted does not exist
      },
    },
    scene: {
      async findMany() {
        reads.scenes++;
        return existingOrderIndexes.map((orderIndex) => ({ orderIndex }));
      },
      async findFirst({ where, orderBy }: AnyRecord) {
        if (orderBy) {
          const max = existingOrderIndexes.length ? Math.max(...existingOrderIndexes) : null;
          return max === null ? null : { orderIndex: max };
        }
        return createdScenes.find((item) => item.id === where.id) ?? null;
      },
      async create({ data }: AnyRecord) {
        const row = { id: `scene-new-${createdScenes.length + 1}`, currentPlanId: null, ...data };
        createdScenes.push(row);
        return row;
      },
      async update({ where, data }: AnyRecord) {
        const row = createdScenes.find((item) => item.id === where.id);
        if (row) Object.assign(row, data);
        if (data.currentPlanId) activatedPlans.push({ sceneId: where.id, planId: data.currentPlanId });
        return row;
      },
    },
    scenePlan: {
      async findFirst({ where }: AnyRecord) {
        return createdPlans.find((item) => item.id === where.id) ?? null;
      },
      async create({ data }: AnyRecord) {
        const row = { id: `plan-new-${createdPlans.length + 1}`, ...data };
        createdPlans.push(row);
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
    draftState,
    createdScenes,
    createdPlans,
    activatedPlans,
    reads,
  };
}

test('applyDraft for chapter_scenes safely appends selected scenes after existing orderIndex and drops stale location ids', async () => {
  const { service, createdScenes, createdPlans, activatedPlans } = createChapterScenesApplyHarness([0, 1]);

  const applied = await service.applyDraft('proj-1', 'draft-cs-1', { selectedIndexes: [2, 0] });

  assert.equal(applied.status, 'applied');
  assert.equal(applied.appliedTargetType, 'chapter_scenes');
  assert.equal(applied.appliedTargetId, 'ch-1');
  assert.equal(createdScenes.length, 2);
  // Sorted ascending: index 0 then index 2, appended starting at orderIndex 2
  assert.equal(createdScenes[0].title, '雨夜接头');
  assert.equal(createdScenes[0].orderIndex, 2);
  assert.equal(createdScenes[0].povCharacterId, 'char-1');
  assert.equal(createdScenes[0].primaryLocationId, undefined);
  assert.equal(createdScenes[0].sourceType, 'generated_draft');
  assert.equal(createdScenes[0].sourceId, 'draft-cs-1');

  assert.equal(createdScenes[1].title, '码头对质');
  assert.equal(createdScenes[1].orderIndex, 3);

  assert.equal(createdPlans.length, 2);
  assert.equal(createdPlans[0].sourceType, 'generated_draft');
  assert.equal(createdPlans[0].sourceId, 'draft-cs-1');
  assert.equal(createdPlans[0].goal, '拿到密信');
  assert.equal(createdPlans[1].consequence, '船队被迫提前起航');

  assert.equal(activatedPlans.length, 2);
  assert.deepEqual((applied.generationMetadata as AnyRecord).appliedIndexes, [0, 2]);
  assert.deepEqual((applied.generationMetadata as AnyRecord).appliedSceneIds, ['scene-new-1', 'scene-new-2']);
});

test('applying many scene candidates reads ordering and optional endpoints once before writing', async () => {
  const f = createChapterScenesApplyHarness();
  f.draftState.payload.scenes = Array.from({ length: 12 }, (_, index) => ({
    title: `Scene ${index}`, povCharacterId: 'char-1', primaryLocationId: 'loc-deleted',
  }));
  await f.service.applyDraft('proj-1', 'draft-cs-1', {});
  assert.deepEqual(f.reads, { scenes: 1, characters: 1, locations: 1 });
  assert.equal(f.createdScenes.length, 12);
  assert.ok(f.createdScenes.every((scene) => scene.povCharacterId === 'char-1' && !scene.primaryLocationId));
});

test('applyDraft for chapter_scenes rejects empty or out-of-range selectedIndexes', async () => {
  const { service } = createChapterScenesApplyHarness([]);
  await assert.rejects(() => service.applyDraft('proj-1', 'draft-cs-1', { selectedIndexes: [] }), BadRequestException);
  await assert.rejects(() => service.applyDraft('proj-1', 'draft-cs-1', { selectedIndexes: [5] }), BadRequestException);
});
