import { Injectable } from '@nestjs/common';
import type { AiToolName } from '@ai-novel/shared-types';
import {
  AI_TOOL_ERROR_CODES,
  createAiToolError,
  formatAiToolErrorForModel,
} from '../../common/errors/ai-tool-error';
import type { LlmToolDefinition } from '../llm-provider/types/llm-provider.types';
import {
  formatDuplicateCallPointer,
  truncateToolBrief,
} from './tool-brief-formatter';
import { stableJsonStringify, validateToolInput } from './tool-schema-validator';
import type { AiToolDefinition, AiToolResult, ToolExecutionContext } from './tool.types';
import { CheckContinuityRulesTool } from './tools/check-continuity-rules.tool';
import { GetAssetProfileTool } from './tools/get-asset-profile.tool';
import { GetEntityNetworkTool } from './tools/get-entity-network.tool';
import { GetProjectBibleTool } from './tools/get-project-bible.tool';
import { ListAssetsIndexTool } from './tools/list-assets-index.tool';
import { QueryMemoriesTool } from './tools/query-memories.tool';
import { ReadStoryExcerptTool } from './tools/read-story-excerpt.tool';
import { SearchStoryTool } from './tools/search-story.tool';

export interface ExecutedToolCallResult {
  summary: string;
  durationMs: number;
  result: AiToolResult;
}

@Injectable()
export class ToolRegistryService {
  private readonly registry = new Map<AiToolName, AiToolDefinition<Record<string, unknown>>>();

  constructor(
    getProjectBible: GetProjectBibleTool,
    listAssetsIndex: ListAssetsIndexTool,
    getAssetProfile: GetAssetProfileTool,
    getEntityNetwork: GetEntityNetworkTool,
    searchStory: SearchStoryTool,
    readStoryExcerpt: ReadStoryExcerptTool,
    queryMemories: QueryMemoriesTool,
    checkContinuityRules: CheckContinuityRulesTool,
  ) {
    const definitions: Array<AiToolDefinition<never>> = [
      getProjectBible.toDefinition(),
      listAssetsIndex.toDefinition(),
      getAssetProfile.toDefinition(),
      getEntityNetwork.toDefinition(),
      searchStory.toDefinition(),
      readStoryExcerpt.toDefinition(),
      queryMemories.toDefinition(),
      checkContinuityRules.toDefinition(),
    ];
    for (const def of definitions) {
      this.register(def as unknown as AiToolDefinition<Record<string, unknown>>);
    }
  }

  static fromDefinitions(definitions: ReadonlyArray<AiToolDefinition<never>>): ToolRegistryService {
    const instance = Object.create(ToolRegistryService.prototype) as ToolRegistryService;
    Object.defineProperty(instance, 'registry', {
      value: new Map<AiToolName, AiToolDefinition<Record<string, unknown>>>(),
      writable: false,
      enumerable: true,
    });
    for (const def of definitions) {
      instance.register(def as unknown as AiToolDefinition<Record<string, unknown>>);
    }
    return instance;
  }

  private register(definition: AiToolDefinition<Record<string, unknown>>): void {
    this.registry.set(definition.name, definition);
  }

  getDefinition(name: string): AiToolDefinition<Record<string, unknown>> | undefined {
    return this.registry.get(name as AiToolName);
  }

  listDefinitions(whitelist?: readonly AiToolName[]): AiToolDefinition<Record<string, unknown>>[] {
    const allowed = whitelist ? new Set<AiToolName>(whitelist) : null;
    return [...this.registry.values()]
      .filter((def) => !allowed || allowed.has(def.name))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  toLlmToolDefinitions(whitelist: readonly AiToolName[]): LlmToolDefinition[] {
    return this.listDefinitions(whitelist).map((def) => ({
      name: def.name,
      description: def.description,
      parameters: def.inputSchema as unknown as Record<string, unknown>,
    }));
  }

  describeCall(toolName: string, rawArgs: string | Record<string, unknown>): string {
    const def = this.getDefinition(toolName);
    if (!def) {
      return `调用未知工具 ${toolName}`;
    }
    const parsed = this.tryParseRawArgs(rawArgs);
    if (!parsed.ok) {
      return `调用 ${toolName}（参数解析异常）`;
    }
    try {
      return def.describeCall(parsed.value);
    } catch {
      return `调用 ${toolName}`;
    }
  }

  async executeToolCall(
    ctx: ToolExecutionContext,
    toolName: string,
    rawArgs: string | Record<string, unknown>,
    whitelist?: readonly AiToolName[],
  ): Promise<ExecutedToolCallResult> {
    const startedAt = Date.now();
    const summary = this.describeCall(toolName, rawArgs);

    const fail = (result: AiToolResult): ExecutedToolCallResult => ({
      summary,
      durationMs: Math.max(0, Date.now() - startedAt),
      result,
    });

    if (ctx.abortSignal?.aborted) {
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.ABORTED,
        message: '本次生成任务已取消，终止工具调用。',
        retryable: false,
        action: '停止调用工具。',
      });
      return fail({ ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error });
    }

    if (whitelist && !whitelist.includes(toolName as AiToolName)) {
      const allowedList = [...whitelist].sort().join(', ') || '无';
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.TOOL_NOT_ALLOWED,
        message: `当前场景未授权调用工具「${toolName}」。`,
        retryable: true,
        action: `仅允许调用以下工具：${allowedList}；或直接基于已有上下文生成最终结果。`,
      });
      return fail({ ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error });
    }

    const def = this.getDefinition(toolName);
    if (!def) {
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.TOOL_NOT_FOUND,
        message: `未找到名为「${toolName}」的注册工具。`,
        retryable: true,
        action: '请检查工具名称拼写，或直接基于已有上下文输出最终结果。',
      });
      return fail({ ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error });
    }

    if (ctx.remainingTotalChars <= 0) {
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.BUDGET_EXHAUSTED,
        message: '本次任务的工具调研字符预算已耗尽。',
        retryable: false,
        action: '请立即停止调用工具，直接整合已获取的上下文输出最终结果。',
      });
      return fail({ ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error });
    }

    const parsed = this.tryParseRawArgs(rawArgs);
    if (!parsed.ok) {
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.VALIDATION_FAILED,
        message: `工具参数 JSON 解析失败：${parsed.message}`,
        retryable: true,
        action: '请输出合法的 JSON 对象参数后重试调用。',
      });
      return fail({ ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error });
    }

    const validated = validateToolInput(parsed.value, def.inputSchema);
    if (!validated.ok) {
      return fail({
        ok: false,
        content: formatAiToolErrorForModel(validated.error),
        sourceRefs: [],
        error: validated.error,
      });
    }

    const accurateSummary = this.safeDescribe(def, validated.value, summary);
    const seenKey = `${def.name}:${stableJsonStringify(validated.value)}`;
    if (ctx.seenToolKeys.has(seenKey)) {
      return {
        summary: accurateSummary,
        durationMs: Math.max(0, Date.now() - startedAt),
        result: {
          ok: true,
          cached: true,
          content: formatDuplicateCallPointer(def.name, accurateSummary),
          sourceRefs: [],
        },
      };
    }

    const currentCalls = ctx.callCountByTool.get(def.name) ?? 0;
    if (currentCalls >= def.budget.maxCallsPerRun) {
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.TOOL_CALL_LIMIT_EXCEEDED,
        message: `工具「${def.name}」在本次任务中的调用次数已达上限（${def.budget.maxCallsPerRun} 次）。`,
        retryable: false,
        action: '请改用其他未达上限的工具，或直接基于已掌握信息完成输出。',
      });
      return {
        summary: accurateSummary,
        durationMs: Math.max(0, Date.now() - startedAt),
        result: { ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error },
      };
    }

    ctx.callCountByTool.set(def.name, currentCalls + 1);

    let rawResult: AiToolResult;
    try {
      rawResult = await def.execute(ctx, validated.value);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : '未知执行错误';
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.INTERNAL_ERROR,
        message: `工具「${def.name}」执行失败：${message}`,
        retryable: true,
        action: '可调整查询参数重试，或直接基于已有上下文继续生成。',
      });
      return {
        summary: accurateSummary,
        durationMs: Math.max(0, Date.now() - startedAt),
        result: { ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error },
      };
    }

    if (rawResult.ok) {
      ctx.seenToolKeys.add(seenKey);
    }

    if (rawResult.cached) {
      return {
        summary: accurateSummary,
        durationMs: Math.max(0, Date.now() - startedAt),
        result: rawResult,
      };
    }

    const maxAllowedChars = Math.min(def.budget.hardMaxChars, ctx.remainingTotalChars);
    const { content, truncated } = truncateToolBrief(rawResult.content, maxAllowedChars);
    ctx.remainingTotalChars = Math.max(0, ctx.remainingTotalChars - content.length);

    return {
      summary: accurateSummary,
      durationMs: Math.max(0, Date.now() - startedAt),
      result: {
        ...rawResult,
        content,
        truncated: Boolean(rawResult.truncated || truncated),
      },
    };
  }

  private safeDescribe(
    def: AiToolDefinition<Record<string, unknown>>,
    input: Record<string, unknown>,
    fallback: string,
  ): string {
    try {
      return def.describeCall(input);
    } catch {
      return fallback;
    }
  }

  private tryParseRawArgs(
    rawArgs: string | Record<string, unknown>,
  ): { ok: true; value: Record<string, unknown> } | { ok: false; message: string } {
    if (typeof rawArgs === 'string') {
      const trimmed = rawArgs.trim();
      if (!trimmed) {
        return { ok: true, value: {} };
      }
      try {
        const parsed = JSON.parse(trimmed);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { ok: false, message: '参数必须是 JSON 对象' };
        }
        return { ok: true, value: parsed as Record<string, unknown> };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : 'JSON 语法无效' };
      }
    }
    if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
      return { ok: false, message: '参数必须是 JSON 对象' };
    }
    return { ok: true, value: rawArgs };
  }
}
