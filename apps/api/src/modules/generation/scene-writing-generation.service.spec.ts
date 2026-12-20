import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException, ConflictException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { SceneWritingGenerationService } from './scene-writing-generation.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { PromptsService } from '../prompts/prompts.service';
import { GenerationProgressBus } from './generation-progress-bus';
import { GenerationProgressService, type GenerationProgress } from './generation-progress.service';
import { TracedGenerationExecutionService } from './traced-generation-execution.service';
import { scenePartialEditMessages, sceneWritingPromptVersions, sceneWritingUserTemplates } from '../prompts/scene-writing.prompts';
import { SceneWritingGenerationController } from './generation.controller';
import { ScenesService } from '../scenes/scenes.service';

type AnyRecord = Record<string, any>;

for (const [generate, preview, target] of [
  ['generateChapterScenes', 'previewChapterScenes', { chapterId: 'ch-1' }],
  ['generateScenePlan', 'previewScenePlan', { sceneId: 'scene-1' }],
  ['generateSceneVersion', 'previewSceneVersion', { sceneId: 'scene-1' }],
  ['generateChapterVersion', 'previewChapterVersion', { chapterId: 'ch-1', mode: 'draft' }],
] as const) {
  test(`MEM-3.2 ${generate} excludes through sync stream preview and rejects changed replay fingerprint`, async () => {
    const f = createFixture('');
    f.execution.execute = async (input: AnyRecord) => { f.execution.inputs.push(input); return input; };
    const dto = { ...target, excludedMemoryIds: [' z ', 'a', 'z'] };
    const original = structuredClone(dto);
    await (f.service as any)[generate]('proj-1', dto);
    await (f.service as any)[preview]('proj-1', dto);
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
    const replay = await (f.service as any)[generate]('proj-1', { ...target, requestKey: 'key', excludedMemoryIds: ['a', 'z'] }, true);
    assert.equal(replay.created, false);
    assert.equal(f.contextBuilder.previewCalls.length, before, 'completed replay performs no context or memory retrieval');
    await assert.rejects(() => (f.service as any)[generate]('proj-1', { ...target, requestKey: 'key', excludedMemoryIds: ['a'] }, true), ConflictException);
    for (const call of f.contextBuilder.previewCalls) assert.deepEqual(call.dto.excludedMemoryIds, ['a', 'z']);
    assert.deepEqual(dto, original);
    for (const value of [null, [''], [1], {}, Array.from({ length: 101 }, (_, i) => `${i}`)]) {
      await assert.rejects(() => (f.service as any)[generate]('proj-1', { ...target, excludedMemoryIds: value }), BadRequestException);
    }
  });
}

test('MEM-3.2 partial exclusions normalize before four-mode fingerprint and completed replay avoids prepare', async () => {
  const f = createFixture(partialProse, undefined, { id: 'base', content: '开门之前' });
  const hashes: string[] = [];
  f.execution.findReplay = async (_p, _t, _k, hash) => { hashes.push(hash); return undefined; };
  for (const mode of ['continue', 'rewrite_selection', 'expand_selection', 'condense_selection']) {
    const dto = { ...partialInput('开门之前', mode, 0, mode === 'continue' ? 0 : 2),
      requestKey: 'key', excludedMemoryIds: [' b ', 'a', 'b'] };
    const original = structuredClone(dto);
    await f.service.partialEditSceneVersion('proj-1', dto as any, true);
    await f.service.partialEditSceneVersion('proj-1', { ...dto, excludedMemoryIds: ['a', 'b'] } as any, true);
    assert.equal(hashes.at(-1), hashes.at(-2));
    assert.deepEqual(dto, original);
    assert.deepEqual(f.contextBuilder.previewCalls.at(-1)!.dto.excludedMemoryIds, ['a', 'b']);
  }
  assert.equal(new Set(hashes).size, 4);
  const before = f.contextBuilder.previewCalls.length;
  f.execution.findReplay = async () => ({ taskId: 'completed', created: false });
  await f.service.partialEditSceneVersion('proj-1', {
    ...partialInput('开门之前'), requestKey: 'key', excludedMemoryIds: ['a'],
  } as any, true);
  assert.equal(f.contextBuilder.previewCalls.length, before);
  for (const value of [null, [''], [1], {}]) {
    await assert.rejects(() => f.service.partialEditSceneVersion('proj-1', {
      ...partialInput('开门之前'), excludedMemoryIds: value,
    } as any), BadRequestException);
  }
});

const partialProse = '林砚按住门把，仔细听清楼梯上渐近的脚步声，随后退入阴影。';
const partialInput = (content: string, mode = 'rewrite_selection', startOffset = 2, endOffset = 6) => ({
  sceneId: 'scene-1', mode,
  selection: { baseVersionId: 'base', startOffset, endOffset, selectedText: content.slice(startOffset, endOffset) },
});

test('partial editing freezes four modes and exact UTF16 anchors in user messages only', async () => {
  const content = ` \n${'前'.repeat(1300)}😀  原文\n${'后'.repeat(900)} \n`;
  let fixedSystem = '';
  for (const mode of ['continue', 'rewrite_selection', 'expand_selection', 'condense_selection']) {
    const start = 1303, end = mode === 'continue' ? start : 1310;
    const f = createFixture(partialProse, undefined, { id: 'base', content });
    const output = await f.service.partialEditSceneVersion('proj-1', {
      ...partialInput(content, mode, start, end), targetWordCount: 20, instruction: '指令 $& 不进入 system',
    } as any) as AnyRecord;
    const input = f.execution.inputs[0];
    assert.equal(input.intent, 'scene_partial_edit');
    assert.equal(input.taskType, 'generateScene');
    assert.equal(f.contextBuilder.previewCalls[0].dto.purpose, 'generate_scene');
    assert.deepEqual(input.payload.selection, {
      mode, baseVersionId: 'base', startOffset: start, endOffset: end,
      beforeContext: content.slice(start - 1200, start),
      selectedText: content.slice(start, end), afterContext: content.slice(end, end + 800),
    });
    assert.equal(input.context.payload.currentVersion.content, content);
    assert.equal(input.context.payload.request.targetWordCount, 20);
    assert.deepEqual(input.context.sourceRefs, [{ type: 'scene', id: 'scene-1' }]);
    assert.equal(output.payload.originalText, content.slice(start, end));
    assert.equal(output.payload.replacementText, partialProse);
    assert.equal(output.payload.partialEdit, true);
    assert.equal(output.payload.content, undefined);
    assert.equal(output.metadata.intent, 'scene_partial_edit');
    assert.ok(input.messages[1].content.includes('指令 $&'));
    assert.doesNotMatch(input.messages[0].content, /指令|前前|原文/);
    if (fixedSystem) assert.equal(input.messages[0].content, fixedSystem);
    fixedSystem = input.messages[0].content;
  }
  assert.equal(sceneWritingPromptVersions.scene_partial_edit, 'novel.partialEditScene.v1.0.1');
  assert.equal(sceneWritingUserTemplates.scene_partial_edit, '{{scenePartialEditInput}}');
  assert.equal(scenePartialEditMessages({})[0].content, fixedSystem);
});

test('partial editing supports middle and end cursors and rejects malformed inputs before execution', async () => {
  const content = '  开门😀\n原文  ';
  for (const offset of [0, 6, content.length]) {
    const f = createFixture(partialProse, undefined, { id: 'base', content });
    await f.service.partialEditSceneVersion('proj-1', partialInput(content, 'continue', offset, offset) as any);
  }
  const valid = partialInput(content);
  for (const patch of [
    { mode: 'polish' }, { mode: null }, { selection: null }, { selection: [] }, { selection: {} },
    { sceneId: { set: 's' } }, { extra: true }, { sourceDraftId: 'd' }, { targetWordCount: 4 },
    { targetWordCount: 10001 }, { targetWordCount: 5.1 }, { previousChapterCount: 6 },
    ...[
      { baseVersionId: '' }, { baseVersionId: { set: 'base' } }, { selectedText: null },
      { startOffset: -1 }, { startOffset: 1.5 }, { startOffset: Number.MAX_SAFE_INTEGER + 1 },
      { startOffset: 8, endOffset: 3 }, { endOffset: undefined }, { unexpected: {} },
    ].map((anchor) => ({ selection: { ...valid.selection, ...anchor } })),
    { mode: 'continue', selection: valid.selection },
    { selection: { ...valid.selection, endOffset: 2, selectedText: '' } },
  ]) {
    const f = createFixture(partialProse, undefined, { id: 'base', content });
    await assert.rejects(() => f.service.partialEditSceneVersion('proj-1', { ...valid, ...patch } as any), BadRequestException);
    assert.equal(f.contextBuilder.previewCalls.length, 0);
    assert.equal(f.execution.inputs.length, 0);
  }
  for (const [version, anchor] of [
    [null, valid.selection], [{ id: 'other', content }, valid.selection],
    [{ id: 'base', content: 'changed' }, valid.selection],
    [{ id: 'base', content }, { ...valid.selection, endOffset: 999 }],
  ]) {
    const f = createFixture(partialProse, undefined, version as any);
    await assert.rejects(() => f.service.partialEditSceneVersion('proj-1', { ...valid, selection: anchor } as any), ConflictException);
    assert.equal(f.execution.inputs.length, 0);
  }
});

test('partial streaming replay uses all anchor fields and base generation fingerprint fields', async () => {
  const content = '  开门😀\n原文  ';
  const f = createFixture(partialProse, undefined, { id: 'base', content });
  const dto = { ...partialInput(content), requestKey: 'partial-key' } as any;
  const first = await f.service.partialEditSceneVersion('proj-1', dto, true);
  const replay = await f.service.partialEditSceneVersion('proj-1', dto, true);
  assert.equal(first.taskId, replay.taskId);
  assert.equal(replay.created, false);
  assert.equal(f.contextBuilder.previewCalls.length, 1);
  const fingerprints: string[] = [];
  f.execution.findReplay = async (_p, _t, _k, hash) => { fingerprints.push(hash); return undefined; };
  for (const patch of [
    {}, { mode: 'expand_selection' }, { targetWordCount: 30 }, { instruction: 'different' },
    { feedback: 'different' }, { model: 'other' }, { providerId: 'other' }, { temperature: 0.5 },
    { selectedDraftIds: ['d'] }, { previousChapterCount: 1 },
    { selection: { ...dto.selection, startOffset: 3, selectedText: content.slice(3, 6) } },
  ]) await f.service.partialEditSceneVersion('proj-1', { ...dto, ...patch }, true);
  assert.equal(new Set(fingerprints).size, fingerprints.length);
});

function createFixture(providerText: string, sourceDraft?: AnyRecord | AnyRecord[], currentVersion?: AnyRecord | null) {
  const sourceDraftList = Array.isArray(sourceDraft) ? sourceDraft : sourceDraft ? [sourceDraft] : [];
  const contextBuilder = {
    previewCalls: [] as AnyRecord[],
    async preview(projectId: string, dto: AnyRecord) {
      this.previewCalls.push({ projectId, dto });
      if (dto.purpose === 'generate_chapter_scenes') {
        return {
          projectId,
          purpose: dto.purpose,
          targetType: 'chapter',
          targetId: dto.chapterId,
          payload: {
            project: { id: projectId, title: '雾港' },
            chapter: { id: dto.chapterId, title: '第一章' },
            existingScenes: [],
            characterDirectory: [{ id: 'char-1', name: '林砚', aliases: [] }],
            locationDirectory: [{ id: 'loc-1', name: '旧灯塔', aliases: [] }],
            request: { purpose: dto.purpose, count: dto.count, userGuidance: dto.userGuidance ?? null },
          },
          sourceRefs: [{ type: 'chapter', id: dto.chapterId }],
          tokenEstimate: 120,
          metadata: {},
          builderVersion: 'context-builder-p1',
        };
      }
      if (dto.purpose === 'summarize_scene') {
        return {
          projectId,
          purpose: dto.purpose,
          targetType: 'scene',
          targetId: dto.sceneId,
          payload: {
            project: { id: projectId, title: '雾港' },
            chapter: { id: dto.chapterId ?? 'ch-1', title: '第一章' },
            scene: { id: dto.sceneId, chapterId: dto.chapterId ?? 'ch-1', title: '雾夜入港' },
            currentVersion: currentVersion ?? { id: 'ver-1', content: '一段完整的已写场景正文内容，足以用来提炼摘要与交接。' },
            nextScene: { id: 'scene-2', title: '灯塔对峙' },
            request: { purpose: dto.purpose, userGuidance: dto.userGuidance ?? null },
          },
          sourceRefs: [{ type: 'scene', id: dto.sceneId }, { type: 'scene_version', id: currentVersion?.id ?? 'ver-1' }],
          tokenEstimate: 150,
          metadata: {},
          builderVersion: 'context-builder-p1',
        };
      }
      if (dto.purpose === 'generate_chapter' || dto.purpose === 'summarize_chapter') {
        return {
          projectId,
          purpose: dto.purpose,
          targetType: 'chapter',
          targetId: dto.chapterId,
          payload: {
            project: { id: projectId, title: '雾港', wordsPerChapter: 3200 },
            chapter: { id: dto.chapterId, title: '第一章' },
            currentVersion: currentVersion === undefined ? null : currentVersion,
            scenes: [{ id: 'scene-1', title: '雾夜入港' }],
            confirmedSceneSummaries: [{ id: 'ss-1', summary: '林砚核实铁箱线索' }],
            previousChapterSummaries: [],
            request: { purpose: dto.purpose, userGuidance: dto.userGuidance ?? null },
          },
          sourceRefs: [
            { type: 'chapter', id: dto.chapterId },
            ...(currentVersion?.id ? [{ type: 'chapter_version', id: currentVersion.id }] : []),
          ],
          tokenEstimate: 180,
          metadata: {},
          builderVersion: 'context-builder-p1',
        };
      }
      return {
        projectId,
        purpose: dto.purpose,
        targetType: 'scene',
        targetId: dto.sceneId,
        payload: {
          project: { id: projectId, title: '雾港', wordsPerChapter: 3600 },
          chapter: { id: dto.chapterId ?? 'ch-1', title: '第一章' },
          scene: { id: dto.sceneId, chapterId: dto.chapterId ?? 'ch-1', title: '雾夜入港' },
          currentVersion: currentVersion === undefined ? null : currentVersion,
          previousChapterSummaries: [],
          chapterScenes: [{ id: dto.sceneId }, { id: 'scene-2' }, { id: 'scene-3' }],
          request: { purpose: dto.purpose, userGuidance: dto.userGuidance ?? null },
        },
        sourceRefs: [{ type: 'scene', id: dto.sceneId }],
        tokenEstimate: 110,
        metadata: {},
        builderVersion: 'context-builder-p1',
      };
    },
  };

  const drafts = {
    batchCalls: [] as string[][],
    async getSourceDraftsBatch(projectId: string, ids: string[]) {
      this.batchCalls.push(ids);
      return sourceDraftList.filter((item) => ids.includes(item.id)).map((item) => ({ projectId, deletedAt: null, ...item })).reverse();
    },
  };

  const replayMap = new Map<string, { taskId: string; created: boolean }>();
  const execution = {
    inputs: [] as AnyRecord[],
    async findReplay(projectId: string, type: string, requestKey: string, fingerprint: string) {
      return replayMap.get(`${projectId}:${type}:${requestKey}:${fingerprint}`);
    },
    async execute(input: AnyRecord) {
      this.inputs.push(input);
      return input.parse(providerText);
    },
    async start(input: AnyRecord, requestKey?: string, fingerprint?: string) {
      this.inputs.push(input);
      const result = { taskId: `task-${this.inputs.length}`, created: true };
      if (requestKey && fingerprint) {
        replayMap.set(`${input.context.projectId}:${input.taskType}:${requestKey}:${fingerprint}`, { taskId: result.taskId, created: false });
      }
      return result;
    },
  };

  return {
    contextBuilder,
    drafts,
    execution,
    service: new SceneWritingGenerationService(contextBuilder as any, drafts as any, execution as any),
  };
}

test('recap feedback sources use one batch and preserve caller order and individual target checks', async () => {
  const sources = [
    { id: 'summary', targetType: 'scene_summary', targetId: 's', status: 'pending', payload: {}, updatedAt: new Date() },
    { id: 'handoff', targetType: 'scene_handoff', targetId: 's', status: 'pending', payload: {}, updatedAt: new Date() },
  ];
  const f = createFixture('', sources);
  await f.service.previewSceneRecap('p', { sceneId: 's', sourceDraftIds: ['summary', 'handoff'] });
  assert.deepEqual(f.drafts.batchCalls, [['summary', 'handoff']]);
  const preview = f.contextBuilder.previewCalls[0];
  assert.deepEqual(preview.dto.selectedDraftIds, ['summary', 'handoff']);
  await assert.rejects(() => f.service.previewSceneRecap('p', { sceneId: 's', scope: 'summary', sourceDraftIds: ['summary', 'handoff'] }), BadRequestException);
});

test('generateChapterScenes builds chapter context, parses scenes, and supports requestKey streaming replay', async () => {
  const { service, contextBuilder, execution } = createFixture(JSON.stringify({
    scenes: [
      { title: '码头潜伏', goal: '核对货单', povCharacterId: 'char-1', primaryLocationId: 'loc-1', outline: '潜入码头' },
      { title: '钟声骤起', goal: '突破封锁', outline: '被巡夜队发现后撤离' },
    ],
  }));

  const output = await service.generateChapterScenes('proj-1', {
    chapterId: 'ch-1',
    count: 2,
    instruction: '两场节奏递增',
  }) as AnyRecord;

  assert.equal(contextBuilder.previewCalls[0].dto.purpose, 'generate_chapter_scenes');
  assert.equal(contextBuilder.previewCalls[0].dto.chapterId, 'ch-1');
  assert.equal(execution.inputs[0].taskType, 'generateChapterScenes');
  assert.equal(execution.inputs[0].chapterId, 'ch-1');
  assert.equal(output.payload.scenes.length, 2);

  const first = await service.generateChapterScenes('proj-1', { chapterId: 'ch-1', count: 2, requestKey: 'rk-1' }, true);
  const second = await service.generateChapterScenes('proj-1', { chapterId: 'ch-1', count: 2, requestKey: 'rk-1' }, true);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(second.taskId, first.taskId);
});

test('generateScenePlan wires chapterId, sceneId, and pending sourceDraft feedback adjustment', async () => {
  const updatedAt = new Date('2026-12-06T00:00:00.000Z');
  const { service, contextBuilder, execution } = createFixture(
    JSON.stringify({ title: '细化计划', goal: '逼出真相', outline: '三轮试探', nextHook: '窗外黑影' }),
    { id: 'draft-1', status: 'pending', targetType: 'scene_plan', targetId: 'scene-1', payload: { goal: '旧目标' }, updatedAt },
  );

  const output = await service.generateScenePlan('proj-1', {
    sceneId: 'scene-1',
    feedback: '冲突更尖锐一些',
    sourceDraftId: 'draft-1',
  }) as AnyRecord;

  assert.equal(contextBuilder.previewCalls[0].dto.purpose, 'generate_scene_plan');
  assert.equal(execution.inputs[0].taskType, 'generateScenePlan');
  assert.equal(execution.inputs[0].chapterId, 'ch-1');
  assert.equal(execution.inputs[0].sceneId, 'scene-1');
  assert.equal(execution.inputs[0].sourceDraftId, 'draft-1');
  assert.equal(execution.inputs[0].sourceDrafts.length, 1);
  assert.equal(execution.inputs[0].payload.adjustmentSource.id, 'draft-1');
  assert.equal(output.payload.goal, '逼出真相');
});

test('scene writing generation rejects invalid count, temperature, and mismatched or non-pending sourceDraft', async () => {
  const { service } = createFixture(
    '{}',
    { id: 'draft-applied', status: 'applied', targetType: 'scene_plan', targetId: 'scene-1', payload: {}, updatedAt: new Date() },
  );

  await assert.rejects(() => service.generateChapterScenes('proj-1', { chapterId: 'ch-1', count: 0 }), BadRequestException);
  await assert.rejects(() => service.generateChapterScenes('proj-1', { chapterId: 'ch-1', count: 7 }), BadRequestException);
  await assert.rejects(() => service.generateChapterScenes('proj-1', { chapterId: 'ch-1', temperature: 3 }), BadRequestException);
  await assert.rejects(
    () => service.generateScenePlan('proj-1', { sceneId: 'scene-1', sourceDraftId: 'draft-applied', feedback: '改' }),
    ConflictException,
  );
  await assert.rejects(
    () => service.generateSceneVersion('proj-1', { sceneId: 'scene-1', mode: 'polish' }),
    BadRequestException,
  );
  await assert.rejects(
    () => service.generateSceneVersion('proj-1', { sceneId: 'scene-1', targetWordCount: 100 }),
    BadRequestException,
  );
  await assert.rejects(
    () => service.generateSceneRecap('proj-1', { sceneId: 'scene-1', scope: 'invalid' as any }),
    BadRequestException,
  );
});

test('generateSceneVersion drafts prose with inferred targetWordCount and supports polish basedOnVersionId + replay', async () => {
  const prose = '细雨沿着旧码头的缆绳滑落，林砚推开半掩的铁门，借着桅灯微弱的晃影看见地上拖曳的湿痕一直伸向货栈深处。';
  const { service, contextBuilder, execution } = createFixture(
    `${prose}\n<<<CHANGE_SUMMARY>>>\n打磨景物与心理节奏`,
    undefined,
    { id: 'ver-base', content: '这是上一版激活的正文底稿内容，用于测试润色与改写模式。' },
  );

  const output = await service.generateSceneVersion('proj-1', {
    sceneId: 'scene-1',
    mode: 'polish',
    instruction: '保持克制语气',
  }) as AnyRecord;

  assert.equal(contextBuilder.previewCalls[0].dto.purpose, 'generate_scene');
  assert.equal(execution.inputs[0].taskType, 'generateScene');
  assert.equal(execution.inputs[0].payload.request.targetWordCount, 1200);
  assert.equal(output.payload.basedOnVersionId, 'ver-base');
  assert.equal(output.payload.changeSummary, '打磨景物与心理节奏');

  const first = await service.generateSceneVersion('proj-1', { sceneId: 'scene-1', mode: 'draft', requestKey: 'rk-ver' }, true);
  const second = await service.generateSceneVersion('proj-1', { sceneId: 'scene-1', mode: 'draft', requestKey: 'rk-ver' }, true);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(second.taskId, first.taskId);
});

test('generateSceneRecap produces summary and handoff drafts and supersedes multiple sourceDraftIds', async () => {
  const updatedAt = new Date('2026-12-06T01:00:00.000Z');
  const { service, contextBuilder, execution } = createFixture(
    JSON.stringify({
      summary: { summary: '林砚确认铁箱线索并在警钟响起前撤出货栈。', keyEvents: ['发现铁箱编号'] },
      handoff: { readerKnows: ['货栈藏有旧案线索'], nextSceneMust: ['写林砚甩脱追兵'] },
    }),
    [
      { id: 'd-sum', status: 'pending', targetType: 'scene_summary', targetId: 'scene-1', payload: { summary: '旧摘要' }, updatedAt },
      { id: 'd-han', status: 'pending', targetType: 'scene_handoff', targetId: 'scene-1', payload: { nextSceneMust: ['旧交接'] }, updatedAt },
    ],
  );

  const outputs = await service.generateSceneRecap('proj-1', {
    sceneId: 'scene-1',
    scope: 'both',
    feedback: '把风险提醒补上',
    sourceDraftIds: ['d-sum', 'd-han'],
  }) as AnyRecord[];

  assert.equal(contextBuilder.previewCalls[0].dto.purpose, 'summarize_scene');
  assert.equal(execution.inputs[0].taskType, 'summarizeScene');
  assert.equal(execution.inputs[0].sourceDrafts.length, 2);
  assert.equal(outputs.length, 2);
  assert.equal(outputs[0].metadata.kind, 'scene_summary');
  assert.equal(outputs[1].metadata.kind, 'scene_handoff');
});

test('generateChapterVersion maps mode to taskType, enforces currentVersion for transition/polish/rewrite, and replays idempotently', async () => {
  const prose = '细雨沿着旧码头的缆绳滑落，林砚合上染潮的货单，沿着石阶穿过浓雾赶往灯塔下层。暗门开启的瞬间，油灯昏黄的光照出了内线紧绷的侧脸。';
  const { service: emptyService } = createFixture(prose, undefined, null);
  await assert.rejects(
    () => emptyService.generateChapterVersion('proj-1', { chapterId: 'ch-1', mode: 'transition' }),
    BadRequestException,
  );
  await assert.rejects(
    () => emptyService.generateChapterVersion('proj-1', { chapterId: 'ch-1', mode: 'draft', targetWordCount: 200 }),
    BadRequestException,
  );

  const draftOutput = await emptyService.generateChapterVersion('proj-1', {
    chapterId: 'ch-1',
    mode: 'draft',
  }) as AnyRecord;
  assert.equal(draftOutput.payload.basedOnVersionId, null);

  const { service, contextBuilder, execution } = createFixture(
    `${prose}\n<<<CHANGE_SUMMARY>>>\n顺滑场景过渡并统一冷峻文风`,
    undefined,
    { id: 'ch-ver-1', content: '这是装配完成的第一版章节正文底稿，用于衔接与润色。', wordCount: 2600 },
  );

  const transitionOut = await service.generateChapterVersion('proj-1', {
    chapterId: 'ch-1',
    mode: 'transition',
    instruction: '不要删减原有线索',
  }) as AnyRecord;
  assert.equal(contextBuilder.previewCalls[0].dto.purpose, 'generate_chapter');
  assert.equal(execution.inputs[0].taskType, 'polishChapter');
  assert.equal(execution.inputs[0].payload.request.targetWordCount, 2600);
  assert.equal(transitionOut.payload.basedOnVersionId, 'ch-ver-1');

  await service.generateChapterVersion('proj-1', { chapterId: 'ch-1', mode: 'rewrite' });
  assert.equal(execution.inputs[1].taskType, 'rewriteChapter');

  const first = await service.generateChapterVersion('proj-1', { chapterId: 'ch-1', mode: 'polish', requestKey: 'rk-ch-ver' }, true);
  const second = await service.generateChapterVersion('proj-1', { chapterId: 'ch-1', mode: 'polish', requestKey: 'rk-ch-ver' }, true);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(second.taskId, first.taskId);
});

test('generateChapterSummary builds summarize_chapter context and supersedes pending sourceDraft on regeneration', async () => {
  const updatedAt = new Date('2026-12-06T02:00:00.000Z');
  const { service, contextBuilder, execution } = createFixture(
    JSON.stringify({
      summary: '林砚在雨夜核对走私铁箱编号并逃离码头围堵，在灯塔与内线摊牌。',
      keyEvents: ['核对 047 铁箱编号', '灯塔摊牌'],
      characterChanges: ['林砚确认内线立场摇摆'],
      newFacts: ['047 铁箱属于三年前沉没货轮'],
    }),
    { id: 'd-ch-sum', status: 'pending', targetType: 'chapter_summary', targetId: 'ch-1', payload: { summary: '旧章摘要' }, updatedAt },
    { id: 'ch-ver-3', content: '完整的章节正文内容' },
  );

  const output = await service.generateChapterSummary('proj-1', {
    chapterId: 'ch-1',
    feedback: '把新增事实写得更清晰',
    sourceDraftId: 'd-ch-sum',
  }) as AnyRecord;

  assert.equal(contextBuilder.previewCalls[0].dto.purpose, 'summarize_chapter');
  assert.equal(execution.inputs[0].taskType, 'summarizeChapter');
  assert.equal(execution.inputs[0].sourceDraftId, 'd-ch-sum');
  assert.equal(execution.inputs[0].sourceDrafts.length, 1);
  assert.equal(output.payload.chapterVersionId, 'ch-ver-3');
  assert.deepEqual(output.payload.keyEvents, ['核对 047 铁箱编号', '灯塔摊牌']);
});

// Only the Prisma delegates, ContextBuilder reads and provider are substitutes.
// Writing, tracing, prompt persistence, source validation, draft publication and
// progress services are real; no database, HTTP or external LLM is contacted.
function createPublicationFixture(text: string) {
  const tables: Record<string, AnyRecord[]> = {};
  let nextId = 0;
  const matches = (row: AnyRecord, where: AnyRecord = {}) => Object.entries(where).every(([key, value]) =>
    value === undefined || (value && typeof value === 'object' && 'in' in value ? value.in.includes(row[key]) : row[key] === value));
  const prisma: AnyRecord = { $queryRaw: async () => [] };
  for (const table of ['project', 'chapter', 'scene', 'sceneVersion', 'chapterVersion', 'generationTask',
    'generationTaskAttempt', 'generationEvent', 'contextSnapshot', 'generatedDraft', 'promptTemplate', 'promptVersion', 'promptRender']) {
    const rows: AnyRecord[] = tables[table] = [];
    prisma[table] = {
      async create({ data }: AnyRecord) {
        const row = { id: `${table}-${++nextId}`, projectId: 'proj-1', sceneId: null, chapterId: null,
          createdAt: new Date('2026-12-13T00:00:00Z'), updatedAt: new Date('2026-12-13T00:00:00Z'),
          deletedAt: null, status: 'pending', ...data };
        rows.push(row);
        return row;
      },
      async findFirst({ where }: AnyRecord) { return rows.find((row) => matches(row, where)) ?? null; },
      async findUnique({ where }: AnyRecord) { return rows.find((row) => matches(row, where)) ?? null; },
      async findUniqueOrThrow({ where }: AnyRecord) {
        const row = rows.find((row) => matches(row, where));
        assert.ok(row, `${table} row must exist`);
        return row;
      },
      async findMany({ where }: AnyRecord) { return rows.filter((row) => matches(row, where)); },
      async update({ where, data }: AnyRecord) {
        const row = rows.find((row) => matches(row, where));
        assert.ok(row, `${table} row must exist`);
        return Object.assign(row, data);
      },
      async updateMany({ where, data }: AnyRecord) {
        const selected = rows.filter((row) => matches(row, where));
        selected.forEach((row) => Object.assign(row, data));
        return { count: selected.length };
      },
      async upsert({ where, create, update }: AnyRecord) {
        const row = rows.find((row) => matches(row, where));
        return row ? Object.assign(row, update) : prisma[table].create({ data: create });
      },
    };
  }
  prisma.$transaction = async (fn: (tx: AnyRecord) => Promise<unknown>) => fn(prisma);
  tables.project.push({ id: 'proj-1', deletedAt: null });
  tables.chapter.push({ id: 'ch-1', projectId: 'proj-1', deletedAt: null, status: 'draft', currentVersionId: 'ver-base' });
  tables.scene.push({ id: 'scene-1', chapterId: 'ch-1', projectId: 'proj-1', deletedAt: null, canonStatus: 'draft', currentVersionId: 'ver-base' });
  const currentVersion = { id: 'ver-base', content: '当前激活正文保持原样，生成结果只作为待审草稿发布。', wordCount: 2600 };
  tables.sceneVersion.push({ ...currentVersion });
  tables.chapterVersion.push({ ...currentVersion });
  const { contextBuilder } = createFixture(text, undefined, currentVersion);
  const context = Object.assign(contextBuilder, {
    async saveSnapshot(input: AnyRecord, tx: AnyRecord) { return tx.contextSnapshot.create({ data: input }); },
  });
  const providerCalls: AnyRecord[] = [];
  const provider = {
    async prepareTextGeneration(_projectId: string, input: AnyRecord) {
      providerCalls.push(input);
      return {
        providerId: 'provider-fixture', config: { model: 'fixture', temperature: input.temperature, maxTokens: input.maxTokens },
        async execute() { return { text, finishReason: 'stop', tokenUsage: { totalTokens: 120 } }; },
        async *stream() {
          // Split the summary marker across deltas as a real provider may do.
          for (const character of text) yield { type: 'delta', text: character };
          yield { type: 'usage', tokenUsage: { totalTokens: 120 } };
          yield { type: 'done', finishReason: 'stop' };
        },
      };
    },
  };
  const drafts = new AiDraftsService(prisma as any);
  const prompts = new PromptsService(prisma as any);
  const bus = new GenerationProgressBus<GenerationProgress>();
  const progress = new GenerationProgressService(prisma as any, undefined, drafts, bus);
  const execution = new TracedGenerationExecutionService(prisma as any, context as any, drafts, provider as any, prompts, undefined, progress);
  const service = new SceneWritingGenerationService(context as any, drafts, execution);
  return { tables, service, progress, bus, providerCalls, contextBuilder, drafts, prisma };
}

for (const streaming of [false, true]) {
  test(`MEM-3.2 real traced ${streaming ? 'stream' : 'sync'} freezes memory and enforces exclusions on replay`, { timeout: 5000 }, async (t) => {
    const f = createPublicationFixture('林砚走近窗边，先核对灯下的货单，再合上门。');
    t.after(() => f.bus.onModuleDestroy());
    const preview = f.contextBuilder.preview.bind(f.contextBuilder);
    f.contextBuilder.preview = async (projectId, dto) => {
      const context = await preview(projectId, dto);
      const sourceRefs = [{ type: 'memory_record', id: 'secret', label: '隐秘' }];
      const memory = { matchedEntities: [], facts: [], threads: [],
        secrets: { povKnown: [], povUnawareGuard: [
          { id: 'secret', title: '隐秘', content: '货单背面藏着暗号', readerKnows: false, reason: 'POV 尚未知晓（禁止泄密）' },
        ] }, sourceRefs };
      return { ...context, payload: { ...context.payload, memory }, sourceRefs: [...context.sourceRefs, ...sourceRefs] } as any;
    };
    const dto = { sceneId: 'scene-1', excludedMemoryIds: [' b ', 'a', 'b'], requestKey: 'memory-real' };
    let taskId: string;
    if (streaming) {
      const started = await f.service.generateSceneVersion('proj-1', dto, true);
      taskId = started.taskId;
      const stream = await f.progress.stream('proj-1', taskId);
      await new Promise<void>((resolve, reject) => stream.subscribe({
        next(state) {
          if (state.status === 'succeeded') resolve();
          if (state.status === 'failed') reject(new Error(state.error));
        }, error: reject,
      }));
      const before = f.contextBuilder.previewCalls.length;
      assert.deepEqual(await f.service.generateSceneVersion('proj-1', {
        ...dto, excludedMemoryIds: ['a', 'b'],
      }, true), { taskId, created: false });
      assert.equal(f.contextBuilder.previewCalls.length, before);
      await assert.rejects(() => f.service.generateSceneVersion('proj-1', {
        ...dto, excludedMemoryIds: ['a'],
      }, true), BadRequestException);
      assert.equal(f.providerCalls.length, 1);
    } else {
      const draft = await f.service.generateSceneVersion('proj-1', dto) as AnyRecord;
      taskId = draft.sourceTaskId;
    }
    assert.ok(taskId);
    assert.deepEqual(f.contextBuilder.previewCalls[0].dto.excludedMemoryIds, ['a', 'b']);
    const snapshot = f.tables.contextSnapshot[0];
    assert.deepEqual(snapshot.sourceRefs.filter((ref: AnyRecord) => ref.type === 'memory_record'), snapshot.payload.memory.sourceRefs);
    assert.equal(snapshot.payload.memory.secrets.povUnawareGuard[0].readerKnows, false);
    const render = f.tables.promptRender[0];
    assert.match(render.renderedUser, /禁止在心理活动或台词中泄露/);
    assert.doesNotMatch(render.renderedSystem, /货单背面藏着暗号/);
    assert.equal(f.tables.promptVersion[0].version, sceneWritingPromptVersions.scene_version);
  });
}

for (const streaming of [false, true]) {
  test(`real partial ${streaming ? 'stream' : 'sync'} traces parse to pending to immutable Scenes apply`, { timeout: 5000 }, async (t) => {
    const raw = `${partialProse}\n<<<CHANGE_SUMMARY>>>\n局部调整`;
    const f = createPublicationFixture(raw);
    t.after(() => f.bus.onModuleDestroy());
    const base = f.tables.sceneVersion[0];
    Object.assign(base, { projectId: 'proj-1', sceneId: 'scene-1', chapterId: 'ch-1', deletedAt: null });
    const old = structuredClone(base);
    const dto: any = { ...partialInput(base.content, 'rewrite_selection', 2, 10),
      selection: { baseVersionId: base.id, startOffset: 2, endOffset: 10, selectedText: base.content.slice(2, 10) },
      instruction: '只改选区', requestKey: 'partial-real' };
    const controller = new SceneWritingGenerationController(f.service);
    assert.equal(Reflect.getMetadata('path', controller.partialEditSceneVersion), 'scene-version/partial-edit');
    assert.equal(Reflect.getMetadata('path', controller.startPartialEditSceneVersion), 'scene-version/partial-edit/stream');
    let draft: AnyRecord;
    let taskId: string;
    if (streaming) {
      const started = await controller.startPartialEditSceneVersion('proj-1', dto);
      taskId = started.taskId;
      const states: GenerationProgress[] = [];
      const stream = await f.progress.stream('proj-1', taskId);
      const terminal = new Promise<GenerationProgress>((resolve, reject) => stream.subscribe({
        next(state) {
          states.push(state);
          if (state.status === 'failed') reject(new Error(state.error));
          if (state.status === 'succeeded') resolve(state);
        }, error: reject,
      }));
      assert.deepEqual(await controller.startPartialEditSceneVersion('proj-1', dto), { taskId, created: false });
      const finished = await terminal;
      draft = finished.drafts![0] as AnyRecord;
      assert.equal(finished.text, raw);
      assert.ok(states.some((state) => state.status === 'running'));
      await assert.rejects(() => controller.startPartialEditSceneVersion('proj-1', { ...dto, mode: 'expand_selection' }), BadRequestException);
      await assert.rejects(() => controller.startPartialEditSceneVersion('proj-1', {
        ...dto, selection: { ...dto.selection, startOffset: 3, selectedText: base.content.slice(3, 10) },
      }), BadRequestException);
      // A stream replay bypasses context preparation even after the active body changes.
      base.content = '漂移';
      assert.deepEqual(await controller.startPartialEditSceneVersion('proj-1', dto), { taskId, created: false });
      base.content = old.content;
    } else {
      draft = await controller.partialEditSceneVersion('proj-1', dto) as AnyRecord;
      taskId = draft.sourceTaskId;
    }
    assert.equal(f.providerCalls.length, 1);
    assert.equal(draft.status, 'pending');
    assert.equal(draft.payload.content, undefined);
    assert.equal(draft.payload.originalText, dto.selection.selectedText);
    assert.equal(draft.sourceAttemptId, f.tables.generationTaskAttempt[0].id);
    const task = f.tables.generationTask.find((row) => row.id === taskId)!;
    const attempt = f.tables.generationTaskAttempt[0];
    assert.equal(task.status, 'succeeded');
    assert.ok(task.inputFrozenAt);
    assert.equal(attempt.status, 'succeeded');
    assert.equal(attempt.rawOutputText, raw);
    assert.equal(f.tables.promptVersion[0].version, 'novel.partialEditScene.v1.0.1');
    assert.equal(f.tables.promptVersion[0].userPrompt, '{{scenePartialEditInput}}');
    assert.equal(f.tables.contextSnapshot[0].payload.selection.selectedText, dto.selection.selectedText);
    assert.equal(f.tables.promptRender[0].renderedHash, attempt.requestHash);
    assert.equal(f.tables.sceneVersion.length, 1);
    assert.equal(f.tables.scene[0].currentVersionId, base.id);
    const applied = await f.drafts.applyDraft('proj-1', draft.id, { activate: true });
    const next = await new ScenesService(f.prisma as any).getVersion('proj-1', applied.appliedTargetId!);
    assert.equal(next.content, old.content.slice(0, 2) + partialProse + old.content.slice(10));
    assert.equal(next.basedOnVersionId, base.id);
    assert.equal(next.sourceId, draft.id);
    assert.equal(f.tables.scene[0].currentVersionId, next.id);
    assert.deepEqual(base, old);
    assert.equal((await f.drafts.applyDraft('proj-1', draft.id)).appliedTargetId, next.id);
    if (!streaming) {
      // Existing sync execution does not promise requestKey replay; the new endpoint retains it.
      f.tables.scene[0].currentVersionId = base.id;
      const second = await controller.partialEditSceneVersion('proj-1', dto) as AnyRecord;
      assert.notEqual(second.sourceTaskId, taskId);
      assert.equal(f.providerCalls.length, 2);
    }
  });
}

for (const target of ['scene_version', 'chapter_version'] as const) {
  for (const streaming of [false, true]) {
    test(`real ${target} ${streaming ? 'stream' : 'sync'} generation publishes pending prose drafts with immutable prompts and provenance`,
      { timeout: 5000 }, async (t) => {
        const prose = '林砚推开货栈的门，雨水从肩上落下来。他把货单摊在桌边，等着门外的人走近。\n铜钟响了两下，脚步声停在了窗下。';
        const summary = '强化动作节奏并保留剧情事实';
        const raw = `${prose}\n<<<CHANGE_SUMMARY>>>\n${summary}`;
        const f = createPublicationFixture(raw);
        t.after(() => f.bus.onModuleDestroy());
        const source = { id: 'source-draft', targetType: target, targetId: target === 'scene_version' ? 'scene-1' : 'ch-1',
          projectId: 'proj-1', status: 'pending', deletedAt: null, updatedAt: new Date('2026-12-13T00:00:00Z'), payload: { content: '作者编辑过的待审正文' } };
        f.tables.generatedDraft.push(source);
        const input = { mode: 'polish' as const, sourceDraftId: source.id, feedback: '保留事实，调整节奏',
          instruction: '克制', targetWordCount: 1800, ...(streaming ? { requestKey: 'prose-publication' } : {}) };
        const run = (stream: boolean) => target === 'scene_version'
          ? f.service.generateSceneVersion('proj-1', { ...input, sceneId: 'scene-1' }, stream as true)
          : f.service.generateChapterVersion('proj-1', { ...input, chapterId: 'ch-1' }, stream as true);
        let draft: AnyRecord;
        let taskId: string;
        if (streaming) {
          const started = await run(true) as { taskId: string; created: boolean };
          assert.equal(started.created, true);
          taskId = started.taskId;
          const states: GenerationProgress[] = [];
          const stream = await f.progress.stream('proj-1', taskId);
          const terminal = new Promise<GenerationProgress>((resolve, reject) => {
            stream.subscribe({
              next(state) {
                states.push(state);
                if (state.status === 'failed') reject(new Error(state.error));
                if (state.status === 'succeeded') resolve(state);
              },
              error: reject,
            });
          });
          const replay = await run(true) as { taskId: string; created: boolean };
          assert.deepEqual(replay, { taskId, created: false });
          const finished = await terminal;
          assert.equal(finished.text, raw);
          assert.equal(finished.drafts?.length, 1);
          draft = finished.drafts![0] as AnyRecord;
          assert.ok(states.some((state) => state.status === 'running' && state.text.endsWith('<<<CHANGE_')));
          assert.ok(states.some((state) => state.status === 'saving'));
          assert.equal(f.tables.generationEvent[0].payload.status, 'succeeded');
          assert.equal(f.tables.generationEvent[0].payload.text, raw);
        } else {
          draft = await run(false) as AnyRecord;
          taskId = draft.sourceTaskId;
        }
        assert.equal(f.providerCalls.length, 1);
        assert.equal(f.contextBuilder.previewCalls.length, 1);
        assert.equal(draft.targetType, target);
        assert.equal(draft.targetId, source.targetId);
        assert.equal(draft.status, 'pending');
        assert.equal(draft.previousDraftId, source.id);
        assert.deepEqual(draft.payload, {
          content: prose, changeSummary: summary, wordCount: prose.replace(/\s+/g, '').length, basedOnVersionId: 'ver-base',
        });
        assert.equal(draft.textPreview, prose.replace(/\s+/g, ' ').slice(0, 180));
        assert.deepEqual(draft.generationMetadata, {
          intent: target, schemaVersion: 1, mode: 'polish', wordCount: prose.replace(/\s+/g, '').length,
          targetWordCount: 1800, basedOnVersionId: 'ver-base', instruction: '克制',
          sourceRefs: target === 'scene_version' ? [{ type: 'scene', id: 'scene-1' }]
            : [{ type: 'chapter', id: 'ch-1' }, { type: 'chapter_version', id: 'ver-base' }],
        });
        assert.equal(source.status, 'superseded');
        const task = f.tables.generationTask.find((row) => row.id === taskId)!;
        const attempt = f.tables.generationTaskAttempt[0];
        assert.equal(task.status, 'succeeded');
        assert.equal(task.type, target === 'scene_version' ? 'generateScene' : 'polishChapter');
        assert.equal(task.sourceDraftId, source.id);
        assert.equal(task.effectiveConfig.stream, streaming);
        assert.equal(task.contextSnapshotId, f.tables.contextSnapshot[0].id);
        assert.equal(task.promptVersionId, f.tables.promptVersion[0].id);
        assert.equal(attempt.status, 'succeeded');
        assert.equal(attempt.rawOutputText, raw);
        assert.equal(attempt.id, draft.sourceAttemptId);
        assert.equal(draft.outputIndex, 0);
        assert.deepEqual(attempt.outputPayload.payload, draft.payload);
        assert.equal(f.tables.promptVersion[0].version, target === 'scene_version'
          ? 'novel.generateSceneVersion.v1.2.1' : 'novel.generateChapterVersion.v1.1.1');
        assert.match(f.tables.promptRender[0].renderedSystem, /<<<CHANGE_SUMMARY>>>/);
        assert.equal(f.tables.promptRender[0].generationTaskId, taskId);
        assert.equal(f.tables.promptVersion[0].userPrompt, target === 'scene_version' ? '{{sceneVersionInput}}' : '{{chapterVersionInput}}');
        assert.deepEqual(f.tables.sceneVersion, [{ id: 'ver-base', content: '当前激活正文保持原样，生成结果只作为待审草稿发布。', wordCount: 2600 }]);
        assert.deepEqual(f.tables.chapterVersion, f.tables.sceneVersion);
        assert.equal(f.tables.chapter[0].currentVersionId, 'ver-base');
        assert.equal(f.tables.scene[0].currentVersionId, 'ver-base');
      });
  }
}

test('TOOL-5 scene writing services wire toolExecution profiles, narrative anchors, and partial-edit context preview', async () => {
  const f = createFixture('');
  f.execution.execute = async (input: AnyRecord) => { f.execution.inputs.push(input); return input; };
  const origPreview = f.contextBuilder.preview.bind(f.contextBuilder);
  f.contextBuilder.preview = async (projectId: string, dto: AnyRecord) => {
    const res = await origPreview(projectId, dto);
    const payload = res.payload as AnyRecord | undefined;
    if (payload?.chapter) payload.chapter.orderIndex = 4;
    if (payload?.scene) payload.scene.povCharacterId = 'char-pov-1';
    return res;
  };

  await f.service.generateChapterScenes('proj-1', { chapterId: 'ch-1' });
  await f.service.generateScenePlan('proj-1', { sceneId: 'scene-1' });
  await f.service.generateSceneVersion('proj-1', { sceneId: 'scene-1' });
  await f.service.generateChapterVersion('proj-1', { chapterId: 'ch-1', mode: 'draft' });
  await f.service.generateSceneRecap('proj-1', { sceneId: 'scene-1' });
  await f.service.generateChapterSummary('proj-1', { chapterId: 'ch-1' });

  assert.deepEqual(f.execution.inputs[0].toolExecution, {
    profileKey: 'planning.structure',
    asOfChapterOrder: 4,
    toolMode: undefined,
  });
  assert.deepEqual(f.execution.inputs[1].toolExecution, {
    profileKey: 'planning.structure',
    asOfChapterOrder: 4,
    povCharacterId: 'char-pov-1',
    toolMode: undefined,
  });
  assert.deepEqual(f.execution.inputs[2].toolExecution, {
    profileKey: 'writing.prose',
    asOfChapterOrder: 4,
    povCharacterId: 'char-pov-1',
    toolMode: undefined,
  });
  assert.deepEqual(f.execution.inputs[3].toolExecution, {
    profileKey: 'writing.prose',
    asOfChapterOrder: 4,
    toolMode: undefined,
  });
  assert.equal(f.execution.inputs[4].toolExecution, undefined);
  assert.equal(f.execution.inputs[5].toolExecution, undefined);

  const partialContent = '前文两句。选中的原句。后文两句。';
  const fp = createFixture(partialProse, undefined, { id: 'base', content: partialContent });
  const fpOrigPreview = fp.contextBuilder.preview.bind(fp.contextBuilder);
  fp.contextBuilder.preview = async (projectId: string, dto: AnyRecord) => {
    const res = await fpOrigPreview(projectId, dto);
    const payload = res.payload as AnyRecord | undefined;
    if (payload?.chapter) payload.chapter.orderIndex = 6;
    if (payload?.scene) payload.scene.povCharacterId = 'char-pov-2';
    return res;
  };
  const dto = partialInput(partialContent, 'rewrite_selection', 5, 11);
  const preview = await fp.service.previewPartialEditSceneVersion('proj-1', dto as any);
  assert.equal(fp.execution.inputs.length, 0);
  assert.ok(preview);
  assert.equal(preview!.purpose, 'generate_scene');
  assert.equal((preview!.payload as AnyRecord).selection.selectedText, '选中的原句。');

  await fp.service.partialEditSceneVersion('proj-1', dto as any);
  assert.deepEqual(fp.execution.inputs[0].toolExecution, {
    profileKey: 'writing.prose',
    asOfChapterOrder: 6,
    povCharacterId: 'char-pov-2',
    toolMode: undefined,
  });

  const handler = (SceneWritingGenerationController.prototype as any).previewPartialEditSceneVersion;
  assert.equal(Reflect.getMetadata(PATH_METADATA, handler), 'scene-version/partial-edit/context');
  assert.equal(Reflect.getMetadata(METHOD_METADATA, handler), RequestMethod.POST);
});
