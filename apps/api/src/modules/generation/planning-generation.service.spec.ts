import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { PlanningGenerationService } from './planning-generation.service';

type AnyRecord = Record<string, any>;

for (const [generate, preview, target] of [
  ['generateVolumes', 'previewVolumes', { count: 2 }],
  ['generateChapterPlans', 'previewChapterPlans', { volumeId: 'vol-1' }],
  ['generateChapterPlan', 'previewChapterPlan', { planId: 'plan-1' }],
] as const) {
  test(`MEM-3.2 ${generate} legal exclusions normalize through every path and fingerprint replay`, async () => {
    const f = createFixture('');
    f.execution.execute = async (input: AnyRecord) => { f.execution.inputs.push(input); return input; };
    const dto = { ...target, excludedMemoryIds: [' b ', 'a', 'b'] };
    const original = structuredClone(dto);
    await (f.service as any)[generate]('proj-1', dto);
    const context = await (f.service as any)[preview]('proj-1', dto);
    if (generate === 'generateVolumes') assert.equal(Object.hasOwn(context.payload, 'memory'), false);
    let fingerprint: string | undefined;
    let completed = false;
    f.execution.findReplay = async (_p, _t, _k, hash) => {
      if (fingerprint && hash !== fingerprint) throw new ConflictException('changed fingerprint');
      fingerprint = hash;
      return completed ? { taskId: 'completed', created: false } : undefined;
    };
    await (f.service as any)[generate]('proj-1', { ...dto, requestKey: 'key' }, true);
    completed = true;
    const before = f.contextBuilder.previewCalls.length;
    assert.equal((await (f.service as any)[generate]('proj-1', { ...target, requestKey: 'key', excludedMemoryIds: ['a', 'b'] }, true)).created, false);
    assert.equal(f.contextBuilder.previewCalls.length, before);
    await assert.rejects(() => (f.service as any)[generate]('proj-1', { ...target, requestKey: 'key', excludedMemoryIds: ['a'] }, true), ConflictException);
    for (const call of f.contextBuilder.previewCalls) assert.deepEqual(call.dto.excludedMemoryIds, ['a', 'b']);
    assert.deepEqual(dto, original);
    for (const value of [null, [''], [1], {}, Array.from({ length: 101 }, (_, i) => `${i}`)]) {
      await assert.rejects(() => (f.service as any)[generate]('proj-1', { ...target, excludedMemoryIds: value }), BadRequestException);
    }
  });
}

function createFixture(providerText: string, sourceDraft?: AnyRecord) {
  const contextBuilder = {
    previewCalls: [] as AnyRecord[],
    async preview(projectId: string, dto: AnyRecord) {
      this.previewCalls.push({ projectId, dto });
      if (dto.purpose === 'generate_volume') {
        return {
          projectId,
          purpose: dto.purpose,
          targetType: 'project',
          targetId: projectId,
          payload: {
            project: { id: projectId, title: '雾港' },
            existingVolumes: [],
            request: { count: dto.count ?? 3, userGuidance: dto.userGuidance ?? null },
          },
          sourceRefs: [{ type: 'project', id: projectId }],
          tokenEstimate: 100,
          metadata: {},
          builderVersion: 'context-builder-p1',
        };
      }
      if (dto.planId) {
        return {
          projectId,
          purpose: dto.purpose,
          targetType: 'chapter_plan',
          targetId: dto.planId,
          payload: {
            project: { id: projectId, title: '雾港' },
            targetPlan: { id: dto.planId, title: '旧标题', volumeId: 'vol-1' },
            request: { planId: dto.planId, volumeId: 'vol-1', userGuidance: dto.userGuidance ?? null },
          },
          sourceRefs: [{ type: 'project', id: projectId }, { type: 'chapter_plan', id: dto.planId }],
          tokenEstimate: 120,
          metadata: {},
          builderVersion: 'context-builder-p1',
        };
      }
      return {
        projectId,
        purpose: dto.purpose,
        targetType: dto.volumeId ? 'volume' : 'project',
        targetId: dto.volumeId ?? projectId,
        payload: {
          project: { id: projectId, title: '雾港' },
          volume: dto.volumeId ? { id: dto.volumeId, title: '第一卷' } : null,
          existingPlans: [],
          request: { volumeId: dto.volumeId ?? null, count: dto.count ?? 5, userGuidance: dto.userGuidance ?? null },
        },
        sourceRefs: [{ type: 'project', id: projectId }, ...(dto.volumeId ? [{ type: 'volume', id: dto.volumeId }] : [])],
        tokenEstimate: 140,
        metadata: {},
        builderVersion: 'context-builder-p1',
      };
    },
  };

  const drafts = {
    async getSourceDraftsBatch(projectId: string, ids: string[]) {
      return sourceDraft && ids.includes(sourceDraft.id) ? [{ projectId, deletedAt: null, ...sourceDraft }] : [];
    },
  };

  const replayMap = new Map<string, { taskId: string; created: boolean }>();
  const execution = {
    inputs: [] as AnyRecord[],
    async findReplay(_projectId: string, type: string, requestKey: string, fingerprint: string) {
      const hit = replayMap.get(`${type}:${requestKey}`);
      if (!hit) return undefined;
      if ((hit as AnyRecord).fingerprint !== fingerprint) throw new BadRequestException('requestKey mismatch');
      return { taskId: hit.taskId, created: false };
    },
    async execute(input: AnyRecord) {
      this.inputs.push(input);
      return input.parse(providerText);
    },
    async start(input: AnyRecord, requestKey?: string, fingerprint?: string) {
      this.inputs.push(input);
      const taskId = `task-${this.inputs.length}`;
      if (requestKey) replayMap.set(`${input.taskType}:${requestKey}`, { taskId, created: false, fingerprint } as any);
      return { taskId, created: true };
    },
  };

  return {
    service: new PlanningGenerationService(contextBuilder as any, drafts as any, execution as any),
    contextBuilder,
    execution,
  };
}

test('generateVolumes builds generate_volume context, parses volumes, and replays idempotently by requestKey', async () => {
  const { service, contextBuilder, execution } = createFixture(JSON.stringify({
    volumes: [{ title: '第一卷 潮起', goal: '确立矛盾', summary: '开篇卷纲' }],
  }));

  const parsed = await service.generateVolumes('proj-1', { count: 2, instruction: '两卷起势' });
  assert.equal(contextBuilder.previewCalls[0].dto.purpose, 'generate_volume');
  assert.equal(execution.inputs[0].taskType, 'generateVolumes');
  assert.equal(((parsed as AnyRecord).payload.volumes as AnyRecord[]).length, 1);

  const first = await service.generateVolumes('proj-1', { count: 2, requestKey: 'vol-req-1' }, true);
  const second = await service.generateVolumes('proj-1', { count: 2, requestKey: 'vol-req-1' }, true);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(second.taskId, first.taskId);
});

test('generateChapterPlans supports both volume-scoped and unassigned modes with feedback supersession', async () => {
  const pendingDraft = {
    id: 'draft-cp-1',
    status: 'pending',
    targetType: 'chapter_plans',
    targetId: 'vol-1',
    payload: { volumeId: 'vol-1', plans: [{ title: '旧章纲', goal: '旧目标' }] },
    updatedAt: new Date('2026-12-06T00:00:00.000Z'),
  };
  const { service, execution } = createFixture(
    JSON.stringify({ plans: [{ title: '新章纲一', goal: '推进调查', outline: '码头暗查', pov: '林砚', constraints: ['保留悬念'] }] }),
    pendingDraft,
  );

  await service.generateChapterPlans('proj-1', {
    volumeId: 'vol-1',
    count: 4,
    sourceDraftId: 'draft-cp-1',
    feedback: '加强悬疑转折',
  });
  assert.equal(execution.inputs[0].taskType, 'generateChapterPlans');
  assert.equal(execution.inputs[0].volumeId, 'vol-1');
  assert.equal(execution.inputs[0].sourceDraftId, 'draft-cp-1');
  assert.equal(execution.inputs[0].sourceDrafts[0].supersede, true);

  await service.generateChapterPlans('proj-1', { volumeId: null, count: 3 });
  assert.equal(execution.inputs[1].volumeId, undefined);
});

test('generateChapterPlan validates planId, feedback, count bounds, and sourceDraft target matching', async () => {
  const appliedDraft = {
    id: 'draft-applied',
    status: 'applied',
    targetType: 'chapter_plan',
    targetId: 'plan-1',
    payload: {},
    updatedAt: new Date(),
  };
  const { service } = createFixture(
    JSON.stringify({ title: '补写标题', goal: '补写目标', outline: '细化大纲', pov: '林砚', constraints: [] }),
    appliedDraft,
  );

  await assert.rejects(() => service.generateVolumes('proj-1', { count: 7 }), BadRequestException);
  await assert.rejects(() => service.generateChapterPlans('proj-1', { count: 13 }), BadRequestException);
  await assert.rejects(() => service.generateChapterPlan('proj-1', { planId: '' }), BadRequestException);
  await assert.rejects(() => service.generateChapterPlan('proj-1', { planId: 'plan-1', feedback: '改写' }), BadRequestException);
  await assert.rejects(() => service.generateChapterPlan('proj-1', { planId: 'plan-1', sourceDraftId: 'draft-applied' }), ConflictException);
});

test('planning tasks scale maxTokens with count while keeping a generous floor and safe ceiling', async () => {
  const volumesFixture = createFixture(JSON.stringify({
    volumes: [{ title: '第一卷 潮起', goal: '确立矛盾', summary: '开篇卷纲' }],
  }));
  await volumesFixture.service.generateVolumes('proj-1', { count: 2 });
  await volumesFixture.service.generateVolumes('proj-1', { count: 3 });
  await volumesFixture.service.generateVolumes('proj-1', { count: 6 });
  assert.deepEqual(volumesFixture.execution.inputs.map((item) => item.maxTokens), [6000, 7200, 8192]);

  const plansFixture = createFixture(JSON.stringify({
    plans: [{ title: '第一章', goal: '开篇', outline: '大纲', pov: null, constraints: [] }],
  }));
  await plansFixture.service.generateChapterPlans('proj-1', { count: 5 });
  await plansFixture.service.generateChapterPlans('proj-1', { count: 6 });
  await plansFixture.service.generateChapterPlans('proj-1', { count: 10 });
  assert.deepEqual(plansFixture.execution.inputs.map((item) => item.maxTokens), [6000, 7200, 8192]);

  const planFixture = createFixture(JSON.stringify({
    title: '第一章', goal: '补写目标', outline: '补写大纲', pov: null, constraints: [],
  }));
  await planFixture.service.generateChapterPlan('proj-1', { planId: 'plan-1' });
  assert.equal(planFixture.execution.inputs[0].maxTokens, 6000);
  assert.equal(volumesFixture.execution.inputs[0].toolExecution?.profileKey, 'planning.structure');
  assert.equal(plansFixture.execution.inputs[0].toolExecution?.profileKey, 'planning.structure');
  assert.equal(planFixture.execution.inputs[0].toolExecution?.profileKey, 'planning.structure');
});
