import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AiToolActivityEvent } from '@ai-novel/shared-types';
import type { LlmMessage } from '../llm-provider/types/llm-provider.types';
import { ToolLoopRunnerService, type ToolLoopTurnRequest } from './tool-loop-runner.service';
import { ToolRegistryService } from './tool-registry.service';
import type { AiToolDefinition } from './tool.types';
import { generationFingerprint, validateCommonGenerationInput } from '../generation/generation-pipeline.helper';
import { GenerationProgressBus } from '../generation/generation-progress-bus';
import { GenerationProgressService } from '../generation/generation-progress.service';
import { GenerationTraceService } from '../generation/generation-trace.service';
import { TracedGenerationExecutionService } from '../generation/traced-generation-execution.service';
import { generationRequestHash } from '../generation/generation-input';

function makeStubTool(
  name: AiToolDefinition['name'],
  handler: (input: Record<string, unknown>) => Promise<{ content: string; sourceRefs?: Array<{ type: string; id: string; label?: string }> }>,
  hardMaxChars = 2000,
): AiToolDefinition<Record<string, unknown>> {
  return {
    name,
    kind: 'read',
    description: `stub ${name}`,
    inputSchema: {
      type: 'object',
      properties: {
        key: { type: 'string' },
      },
      additionalProperties: false,
    },
    budget: {
      defaultMaxChars: Math.min(1000, hardMaxChars),
      hardMaxChars,
      maxCallsPerRun: 5,
    },
    guardrails: {},
    describeCall: (input) => `执行 ${name}(${String(input.key ?? '')})`,
    execute: async (_ctx, input) => {
      const out = await handler(input);
      return {
        ok: true,
        content: out.content,
        sourceRefs: out.sourceRefs ?? [],
      };
    },
  };
}

const BASE_MESSAGES: LlmMessage[] = [
  { role: 'system', content: '你是小说助手' },
  { role: 'user', content: '请核查设定并输出' },
];

test('ToolLoopRunnerService bypasses tool loop when effectiveToolMode is off', async () => {
  const registry = ToolRegistryService.fromDefinitions([
    makeStubTool('get_asset_profile', async () => ({ content: 'never called' })) as AiToolDefinition<never>,
  ]);
  const runner = new ToolLoopRunnerService(registry);
  const turns: ToolLoopTurnRequest[] = [];

  const result = await runner.run({
    profileKey: 'writing.prose',
    context: { projectId: 'p1', taskId: 't1', attemptId: 'a1', taskType: 'generateScene' },
    baseMessages: BASE_MESSAGES,
    runTurn: async (turn) => {
      turns.push(turn);
      return { text: '直接输出的正文', finishReason: 'stop', tokenUsage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 } };
    },
  });

  assert.equal(result.effectiveToolMode, 'off');
  assert.equal(result.roundsUsed, 1);
  assert.equal(result.degraded, false);
  assert.equal(result.text, '直接输出的正文');
  assert.deepEqual(result.toolCalls, []);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].tools, undefined);
});

test('ToolLoopRunnerService runs parallel tool calls, aggregates usage/refs, and emits activity events', async () => {
  const registry = ToolRegistryService.fromDefinitions([
    makeStubTool('get_asset_profile', async (input) => ({
      content: `档案:${input.key}`,
      sourceRefs: [{ type: 'character', id: String(input.key), label: `人物${input.key}` }],
    })) as AiToolDefinition<never>,
    makeStubTool('search_story', async (input) => ({
      content: `检索:${input.key}`,
      sourceRefs: [
        { type: 'character', id: 'c1', label: '人物c1' },
        { type: 'chapter', id: 'ch1', label: '第一章' },
      ],
    })) as AiToolDefinition<never>,
  ]);
  const runner = new ToolLoopRunnerService(registry);
  const activities: Array<{ event: AiToolActivityEvent; count: number }> = [];
  const seenTurns: ToolLoopTurnRequest[] = [];

  const result = await runner.run({
    profileKey: 'writing.review',
    requestedMode: 'auto',
    context: { projectId: 'p1', taskId: 't1', attemptId: 'a1', taskType: 'reviewWriting' },
    baseMessages: BASE_MESSAGES,
    onActivity: (event, count) => activities.push({ event, count }),
    runTurn: async (turn) => {
      seenTurns.push({ ...turn, messages: turn.messages.map((m) => ({ ...m })) });
      if (turn.round === 1) {
        return {
          text: '',
          finishReason: 'tool_calls',
          tokenUsage: { promptTokens: 100, completionTokens: 25, totalTokens: 125 },
          toolCalls: [
            { id: 'call_1', name: 'get_asset_profile', argumentsJson: '{"key":"c1"}' },
            { id: 'call_2', name: 'search_story', argumentsJson: '{"key":"黑匣"}' },
          ],
        };
      }
      return {
        text: '{"summary":"审校完成","issues":[]}',
        finishReason: 'stop',
        tokenUsage: { promptTokens: 180, completionTokens: 40, totalTokens: 220 },
      };
    },
  });

  assert.equal(result.effectiveToolMode, 'auto');
  assert.equal(result.roundsUsed, 2);
  assert.equal(result.degraded, false);
  assert.equal(result.text, '{"summary":"审校完成","issues":[]}');
  assert.equal(result.toolCalls.length, 2);
  assert.equal(result.toolCalls[0].ok, true);
  assert.equal(result.toolCalls[1].ok, true);
  assert.deepEqual(result.tokenUsage, { promptTokens: 280, completionTokens: 65, totalTokens: 345 });
  assert.equal(result.toolSourceRefs.length, 2);
  assert.deepEqual(
    result.toolSourceRefs.map((r) => `${r.type}:${r.id}`).sort(),
    ['chapter:ch1', 'character:c1'],
  );
  assert.equal(activities.filter((a) => a.event.phase === 'calling').length, 2);
  assert.equal(activities.filter((a) => a.event.phase === 'completed').length, 2);
  assert.equal(activities[activities.length - 1].count, 2);
  assert.equal(seenTurns[1].messages.filter((m) => m.role === 'tool').length, 2);
});

test('ToolLoopRunnerService enforces maxRounds and enters forced convergence with toolChoice=none', async () => {
  const registry = ToolRegistryService.fromDefinitions([
    makeStubTool('get_asset_profile', async (input) => ({
      content: `档案:${input.key}`,
      sourceRefs: [{ type: 'character', id: String(input.key) }],
    })) as AiToolDefinition<never>,
  ]);
  const runner = new ToolLoopRunnerService(registry);
  const turns: ToolLoopTurnRequest[] = [];

  // writing.prose has maxRounds = 2
  const result = await runner.run({
    profileKey: 'writing.prose',
    requestedMode: 'auto',
    context: { projectId: 'p1', taskId: 't1', attemptId: 'a1', taskType: 'generateScene' },
    baseMessages: BASE_MESSAGES,
    runTurn: async (turn) => {
      turns.push({ ...turn, messages: turn.messages.map((m) => ({ ...m })) });
      if (turn.toolChoice === 'none') {
        return { text: '强制收敛后的正文', finishReason: 'stop' };
      }
      return {
        text: '',
        finishReason: 'tool_calls',
        toolCalls: [{ id: `c_${turn.round}`, name: 'get_asset_profile', argumentsJson: `{"key":"k${turn.round}"}` }],
      };
    },
  });

  assert.equal(turns.length, 3);
  assert.equal(turns[0].toolChoice, 'auto');
  assert.equal(turns[1].toolChoice, 'auto');
  assert.equal(turns[2].toolChoice, 'none');
  const lastToolMsg = turns[2].messages[turns[2].messages.length - 1];
  assert.equal(lastToolMsg.role, 'tool');
  assert.match(lastToolMsg.content, /系统提示：工具调研轮次或上下文预算已达上限/);
  assert.equal(result.roundsUsed, 3);
  assert.equal(result.text, '强制收敛后的正文');
  assert.equal(result.degraded, false);
});

test('ToolLoopRunnerService forces early convergence when total character budget is exhausted', async () => {
  const registry = ToolRegistryService.fromDefinitions([
    makeStubTool('read_story_excerpt', async () => ({
      content: '甲'.repeat(5000),
      sourceRefs: [{ type: 'chapter', id: 'ch1' }],
    }), 5000) as AiToolDefinition<never>,
  ]);
  const runner = new ToolLoopRunnerService(registry);
  const turns: ToolLoopTurnRequest[] = [];

  // project_profile.revise has maxRounds=2, totalCharBudget=4000
  const result = await runner.run({
    profileKey: 'project_profile.revise',
    requestedMode: 'auto',
    context: { projectId: 'p1', taskId: 't1', attemptId: 'a1', taskType: 'generateProjectProfile' },
    baseMessages: BASE_MESSAGES,
    runTurn: async (turn) => {
      turns.push(turn);
      if (turn.toolChoice === 'none') {
        return { text: '预算耗尽收敛结果', finishReason: 'stop' };
      }
      return {
        text: '',
        finishReason: 'tool_calls',
        toolCalls: [{ id: 'c_1', name: 'read_story_excerpt', argumentsJson: '{"key":"ch1"}' }],
      };
    },
  });

  assert.equal(turns.length, 2);
  assert.equal(turns[1].toolChoice, 'none');
  assert.equal(result.toolCalls[0].truncated, true);
  assert.equal(result.text, '预算耗尽收敛结果');
});

test('ToolLoopRunnerService degrades cleanly on TOOLS_NOT_SUPPORTED and emits degraded activity', async () => {
  const registry = ToolRegistryService.fromDefinitions([
    makeStubTool('get_project_bible', async () => ({ content: 'bible' })) as AiToolDefinition<never>,
  ]);
  const runner = new ToolLoopRunnerService(registry);
  const activities: AiToolActivityEvent[] = [];
  const turns: ToolLoopTurnRequest[] = [];

  const result = await runner.run({
    profileKey: 'story_entities.build',
    requestedMode: 'auto',
    context: { projectId: 'p1', taskId: 't1', attemptId: 'a1', taskType: 'generateStoryEntities' },
    baseMessages: BASE_MESSAGES,
    onActivity: (event) => activities.push(event),
    runTurn: async (turn) => {
      turns.push(turn);
      if (turn.tools && turn.tools.length > 0) {
        throw { code: 'TOOLS_NOT_SUPPORTED', message: 'Model does not support tools', retryable: false };
      }
      return { text: '降级单轮直出结果', finishReason: 'stop', tokenUsage: { promptTokens: 50, completionTokens: 30, totalTokens: 80 } };
    },
  });

  assert.equal(result.degraded, true);
  assert.equal(result.degradedReason, 'TOOLS_NOT_SUPPORTED');
  assert.equal(result.text, '降级单轮直出结果');
  assert.equal(turns.length, 2);
  assert.equal(turns[1].tools, undefined);
  assert.equal(turns[1].toolChoice, undefined);
  assert.deepEqual(turns[1].messages, BASE_MESSAGES);
  assert.equal(activities.length, 1);
  assert.equal(activities[0].phase, 'degraded');
});

test('ToolLoopRunnerService falls back to plain-text degraded turn if weak model ignores toolChoice=none', async () => {
  const registry = ToolRegistryService.fromDefinitions([
    makeStubTool('get_project_bible', async () => ({
      content: '项目总纲：主角左眼有疤',
      sourceRefs: [{ type: 'project', id: 'p1' }],
    })) as AiToolDefinition<never>,
  ]);
  const runner = new ToolLoopRunnerService(registry);
  const turns: ToolLoopTurnRequest[] = [];

  // writing.prose has maxRounds=2; exhaust budget or rounds
  const result = await runner.run({
    profileKey: 'project_profile.revise',
    requestedMode: 'auto',
    context: { projectId: 'p1', taskId: 't1', attemptId: 'a1', taskType: 'generateProjectProfile' },
    baseMessages: BASE_MESSAGES,
    runTurn: async (turn) => {
      turns.push(turn);
      if (!turn.tools) {
        return { text: '无工具兜底输出', finishReason: 'stop' };
      }
      return {
        text: '',
        finishReason: 'tool_calls',
        toolCalls: [{ id: `c_${turn.round}`, name: 'get_project_bible', argumentsJson: '{"key":"a"}' }],
      };
    },
  });

  assert.equal(result.degraded, true);
  assert.equal(result.degradedReason, 'FORCED_CONVERGENCE_FALLBACK');
  assert.equal(result.text, '无工具兜底输出');
  assert.equal(turns[turns.length - 1].tools, undefined);
});

test('validateCommonGenerationInput and generationFingerprint handle toolMode properly', () => {
  validateCommonGenerationInput({ toolMode: 'auto' });
  validateCommonGenerationInput({ toolMode: 'off' });
  assert.throws(() => validateCommonGenerationInput({ toolMode: 'invalid' as never }), /toolMode/);

  const fpDefault = generationFingerprint({ instruction: 'hello' }, { kind: 'character' });
  const fpOff = generationFingerprint({ instruction: 'hello', toolMode: 'off' }, { kind: 'character' });
  const fpAuto = generationFingerprint({ instruction: 'hello', toolMode: 'auto' }, { kind: 'character' });
  assert.notEqual(fpOff, fpAuto);
  assert.notEqual(fpDefault, fpAuto);
});

test('TracedGenerationExecutionService persists tool_trace event, emits SSE toolActivity, and GenerationTraceService exposes toolCalls with zero warnings', async () => {
  const events: Array<{ id: string; taskId: string; type: string; payload: Record<string, unknown>; createdAt: Date }> = [];
  const tasks = new Map<string, Record<string, unknown>>();
  const attempts = new Map<string, Record<string, unknown>>();
  const savedDrafts: Array<Record<string, unknown>> = [];
  let savedRender: Record<string, unknown> | null = null;
  let savedSnapshot: Record<string, unknown> | null = null;

  const tx: Record<string, any> = {
    $executeRaw: async () => 1,
    project: {
      findFirst: async () => ({ id: 'p1', deletedAt: null }),
    },
    generationTask: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: 'task-1', ...data, previousTaskId: null, inputFrozenAt: null, error: null };
        tasks.set('task-1', row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = tasks.get(where.id) ?? { id: where.id };
        const updated = { ...existing, ...data };
        tasks.set(where.id, updated);
        return updated;
      },
      findUnique: async ({ where }: { where: { id: string } }) => tasks.get(where.id) ?? null,
    },
    generationTaskAttempt: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: 'att-1', ...data };
        attempts.set('att-1', row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = attempts.get(where.id) ?? { id: where.id };
        const updated = { ...existing, ...data };
        attempts.set(where.id, updated);
        return updated;
      },
      findMany: async ({ where }: { where: { taskId?: string } }) =>
        [...attempts.values()].filter((a) => !where.taskId || a.taskId === where.taskId),
    },
    generationEvent: {
      upsert: async ({ where, create, update }: { where: { id: string }; create: any; update: any }) => {
        const idx = events.findIndex((e) => e.id === where.id);
        if (idx >= 0) {
          events[idx] = { ...events[idx], ...update };
          return events[idx];
        }
        const row = { ...create, createdAt: new Date() };
        events.push(row);
        return row;
      },
      findMany: async ({ where }: { where: { taskId: string; type: string } }) =>
        events.filter((e) => e.taskId === where.taskId && e.type === where.type),
    },
  };

  const prisma = {
    ...tx,
    $transaction: async <T>(fn: (client: unknown) => Promise<T>) => fn(tx),
  };

  const contextService = {
    saveSnapshot: async (built: Record<string, unknown>) => {
      savedSnapshot = { id: 'snap-1', projectId: 'p1', purpose: built.purpose, payload: built.payload, sourceRefs: built.sourceRefs, tokenEstimate: 10 };
      return savedSnapshot;
    },
    getTraceSnapshot: async () => savedSnapshot,
  };

  const draftsService = {
    publishGenerationOutputs: async (_tx: unknown, scope: Record<string, unknown>, records: Array<Record<string, unknown>>) => {
      savedDrafts.length = 0;
      records.forEach((rec, index) => {
        savedDrafts.push({
          id: `draft-${index + 1}`,
          projectId: scope.projectId,
          sourceTaskId: scope.taskId,
          sourceAttemptId: scope.attemptId,
          targetType: rec.targetType,
          targetId: rec.targetId,
          draftType: rec.draftType,
          status: 'pending',
          deletedAt: null,
          outputIndex: index,
          appliedTargetType: null,
          appliedTargetId: null,
          payload: rec.payload,
          metadata: rec.metadata,
        });
      });
      return savedDrafts;
    },
    listTaskDrafts: async () => savedDrafts,
  };

  const promptsService = {
    getWritingReviewVersion: async () => ({ id: 'pv-1' }),
    withClient: () => ({
      recordRender: async (data: Record<string, unknown>) => {
        savedRender = { id: 'render-1', ...data };
        return savedRender;
      },
    }),
    getRender: async () => savedRender,
  };

  const referencesService = {
    ensureProject: async () => undefined,
    task: async (_projectId: string | null, taskId: string) => tasks.get(taskId),
    historyChapter: async () => ({ id: 'ch1', projectId: 'p1', status: 'draft', deletedAt: null }),
    withClient: () => ({
      chapterTarget: async () => undefined,
    }),
  };

  const bus = new GenerationProgressBus<any>();
  const progressService = new GenerationProgressService(prisma as any, undefined, draftsService as any, bus);
  bus.publish({
    taskId: 'task-1',
    sequence: 1,
    status: 'running',
    text: '',
    startedAt: new Date().toISOString(),
  });
  progressService.emitToolActivity(
    'task-1',
    { phase: 'calling', round: 1, toolName: 'search_story', summary: '检索故事' },
    1,
  );
  const progressSnapshot = bus.get('task-1');
  assert.equal(progressSnapshot?.toolCallCount, 1);
  assert.equal(progressSnapshot?.toolActivity?.phase, 'calling');

  const registry = ToolRegistryService.fromDefinitions([
    makeStubTool('search_story', async () => ({
      content: '找到伏笔：旧玉佩',
      sourceRefs: [{ type: 'chapter', id: 'ch1', label: '第一章' }],
    })) as AiToolDefinition<never>,
  ]);
  const toolLoop = new ToolLoopRunnerService(registry);

  let turnCounter = 0;
  const providersService = {
    prepareTextGeneration: async () => ({
      providerId: 'prov-1',
      config: { providerType: 'mock', model: 'mock-tool', baseUrl: null },
      execute: async () => ({ text: 'unexpected direct', finishReason: 'stop' }),
      executeTurn: async () => {
        turnCounter += 1;
        if (turnCounter === 1) {
          return {
            text: '',
            finishReason: 'tool_calls',
            tokenUsage: { promptTokens: 40, completionTokens: 10, totalTokens: 50 },
            toolCalls: [{ id: 'tc-1', name: 'search_story', argumentsJson: '{"key":"玉佩"}' }],
          };
        }
        return {
          text: '{"summary":"已核查","issues":[]}',
          finishReason: 'stop',
          tokenUsage: { promptTokens: 80, completionTokens: 20, totalTokens: 100 },
        };
      },
    }),
  };

  const execution = new TracedGenerationExecutionService(
    prisma as any,
    contextService as any,
    draftsService as any,
    providersService as any,
    promptsService as any,
    { getActiveProject: async () => ({ id: 'p1' }) } as any,
    progressService,
    referencesService as any,
    toolLoop,
  );

  const draft = await execution.execute({
    context: {
      projectId: 'p1',
      purpose: 'review_writing',
      payload: { request: {} },
      sourceRefs: [{ type: 'chapter', id: 'ch0', label: '序章' }],
      tokenEstimate: 10,
    } as any,
    payload: { request: {} },
    taskType: 'reviewWriting',
    intent: 'review_writing',
    chapterId: 'ch1',
    messages: [
      { role: 'system', content: '审校系统提示' },
      { role: 'user', content: '审校第一章' },
    ],
    temperature: 0.25,
    maxTokens: 2000,
    toolExecution: {
      profileKey: 'writing.review',
      asOfChapterOrder: 1,
    },
    parse: (text) => ({
      payload: JSON.parse(text),
      textPreview: '已核查',
    }),
  });

  assert.ok(draft);
  assert.equal(turnCounter, 2);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'tool_trace');
  assert.deepEqual((savedDrafts[0].metadata as Record<string, unknown>).toolSourceRefs, [
    { type: 'chapter', id: 'ch1', label: '第一章' },
  ]);

  const traceService = new GenerationTraceService(
    prisma as any,
    referencesService as any,
    draftsService as any,
    promptsService as any,
    contextService as any,
  );
  const trace = await traceService.getTrace('p1', 'task-1', true);
  assert.deepEqual(trace.warnings, []);
  assert.equal(trace.toolCalls.length, 1);
  assert.equal(trace.toolCalls[0].toolName, 'search_story');
  assert.deepEqual(trace.toolSourceRefs, [{ type: 'chapter', id: 'ch1', label: '第一章' }]);
  assert.equal((trace.attempts[0] as Record<string, any>).toolTrace.roundsUsed, 2);

  // Confirm requestHash integrity matches effectiveConfig including toolProfile/toolMode
  const recomputed = generationRequestHash({
    messages: [
      { role: 'system', content: '审校系统提示' },
      { role: 'user', content: '审校第一章' },
    ],
    config: trace.input.effectiveConfig,
    context: { request: {} },
  });
  assert.equal(recomputed, (savedRender as any).renderedHash);
});
