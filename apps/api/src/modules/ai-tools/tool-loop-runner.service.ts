import { Injectable } from '@nestjs/common';
import {
  AI_TOOL_NAMES,
  type AiToolActivityEvent,
  type AiToolCallTraceItem,
  type AiToolMode,
  type AiToolName,
  type AiToolSourceRef,
} from '@ai-novel/shared-types';
import type {
  LlmMessage,
  LlmToolCall,
  LlmToolChoice,
  LlmToolDefinition,
  TokenUsage,
} from '../llm-provider/types/llm-provider.types';
import { resolveEffectiveToolMode, resolveToolProfile } from './tool-profiles';
import { ToolRegistryService } from './tool-registry.service';
import {
  createToolExecutionContext,
  type CreateToolExecutionContextInput,
  type ToolProfileKey,
} from './tool.types';

export interface ToolLoopTurnRequest {
  round: number;
  messages: LlmMessage[];
  tools?: LlmToolDefinition[];
  toolChoice?: LlmToolChoice;
  abortSignal?: AbortSignal;
}

export interface ToolLoopTurnResult {
  text: string;
  toolCalls?: LlmToolCall[];
  tokenUsage?: TokenUsage;
  finishReason?: string;
}

export interface ToolLoopRunInput {
  profileKey: ToolProfileKey;
  requestedMode?: AiToolMode;
  context: Omit<CreateToolExecutionContextInput, 'totalCharBudget'>;
  baseMessages: LlmMessage[];
  runTurn: (turn: ToolLoopTurnRequest) => Promise<ToolLoopTurnResult>;
  onActivity?: (event: AiToolActivityEvent, totalToolCalls: number) => void;
}

export interface ToolLoopRunResult {
  text: string;
  finishReason?: string;
  tokenUsage?: TokenUsage;
  profileKey: ToolProfileKey;
  effectiveToolMode: AiToolMode;
  roundsUsed: number;
  degraded: boolean;
  degradedReason?: string;
  toolCalls: AiToolCallTraceItem[];
  toolSourceRefs: AiToolSourceRef[];
}

const KNOWN_TOOL_NAMES = new Set<string>(AI_TOOL_NAMES);
const CONVERGENCE_NOTICE =
  '\n\n[系统提示：工具调研轮次或上下文预算已达上限，请不再调用任何工具，直接基于以上已掌握的全部信息输出最终结果。]';

export function isToolsNotSupportedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const directCode = (error as { code?: unknown }).code;
  if (directCode === 'TOOLS_NOT_SUPPORTED') {
    return true;
  }
  if ('getResponse' in error && typeof (error as { getResponse?: unknown }).getResponse === 'function') {
    const response = (error as { getResponse: () => unknown }).getResponse();
    if (response && typeof response === 'object' && (response as { error?: unknown }).error === 'TOOLS_NOT_SUPPORTED') {
      return true;
    }
  }
  return false;
}

function mergeTokenUsage(acc: TokenUsage | undefined, next: TokenUsage | undefined): TokenUsage | undefined {
  if (!next) {
    return acc;
  }
  if (!acc) {
    return { ...next };
  }
  const hasPrompt = acc.promptTokens !== undefined || next.promptTokens !== undefined;
  const hasCompletion = acc.completionTokens !== undefined || next.completionTokens !== undefined;
  const promptTokens = hasPrompt ? (acc.promptTokens ?? 0) + (next.promptTokens ?? 0) : undefined;
  const completionTokens = hasCompletion ? (acc.completionTokens ?? 0) + (next.completionTokens ?? 0) : undefined;
  const accTotal = acc.totalTokens ?? ((acc.promptTokens ?? 0) + (acc.completionTokens ?? 0));
  const nextTotal = next.totalTokens ?? ((next.promptTokens ?? 0) + (next.completionTokens ?? 0));
  const hasTotal = acc.totalTokens !== undefined || next.totalTokens !== undefined || hasPrompt || hasCompletion;
  return {
    ...(promptTokens !== undefined ? { promptTokens } : {}),
    ...(completionTokens !== undefined ? { completionTokens } : {}),
    ...(hasTotal ? { totalTokens: accTotal + nextTotal } : {}),
  };
}

function buildDegradedMessages(baseMessages: LlmMessage[], conversation: LlmMessage[]): LlmMessage[] {
  const toolSnippets = conversation
    .filter((message) => message.role === 'tool' && message.content.trim().length > 0)
    .map((message) => `[工具核查结果 · ${message.toolName ?? 'tool'}]\n${message.content.trim()}`);

  if (toolSnippets.length === 0) {
    return baseMessages.map((message) => ({ ...message }));
  }

  const supplement = `\n\n---\n以下为本次任务已核查的项目资料，请直接基于这些信息输出最终结果（不要再调用任何工具）：\n${toolSnippets.join('\n\n')}`;
  const cloned = baseMessages.map((message) => ({ ...message }));
  for (let i = cloned.length - 1; i >= 0; i--) {
    if (cloned[i].role === 'user') {
      cloned[i] = { ...cloned[i], content: `${cloned[i].content}${supplement}` };
      return cloned;
    }
  }
  cloned.push({ role: 'user', content: supplement.trim() });
  return cloned;
}

@Injectable()
export class ToolLoopRunnerService {
  constructor(private readonly registry: ToolRegistryService) {}

  async run(input: ToolLoopRunInput): Promise<ToolLoopRunResult> {
    const profile = resolveToolProfile(input.profileKey);
    const effectiveToolMode = resolveEffectiveToolMode(profile, input.requestedMode);

    if (effectiveToolMode === 'off') {
      const turn = await input.runTurn({
        round: 1,
        messages: input.baseMessages,
        abortSignal: input.context.abortSignal,
      });
      return {
        text: turn.text,
        finishReason: turn.finishReason,
        tokenUsage: turn.tokenUsage,
        profileKey: profile.key,
        effectiveToolMode: 'off',
        roundsUsed: 1,
        degraded: false,
        toolCalls: [],
        toolSourceRefs: [],
      };
    }

    const llmTools = this.registry.toLlmToolDefinitions(profile.tools);
    if (llmTools.length === 0) {
      const turn = await input.runTurn({
        round: 1,
        messages: input.baseMessages,
        abortSignal: input.context.abortSignal,
      });
      return {
        text: turn.text,
        finishReason: turn.finishReason,
        tokenUsage: turn.tokenUsage,
        profileKey: profile.key,
        effectiveToolMode: 'off',
        roundsUsed: 1,
        degraded: false,
        toolCalls: [],
        toolSourceRefs: [],
      };
    }

    const toolCtx = createToolExecutionContext({
      ...input.context,
      totalCharBudget: profile.totalCharBudget,
    });
    const messages: LlmMessage[] = input.baseMessages.map((message) => ({ ...message }));
    const traceItems: AiToolCallTraceItem[] = [];
    const sourceRefsMap = new Map<string, AiToolSourceRef>();
    let aggregatedUsage: TokenUsage | undefined;
    let roundsUsed = 0;

    for (let round = 1; round <= profile.maxRounds; round++) {
      roundsUsed = round;
      let turn: ToolLoopTurnResult;
      try {
        turn = await input.runTurn({
          round,
          messages,
          tools: llmTools,
          toolChoice: 'auto',
          abortSignal: toolCtx.abortSignal,
        });
      } catch (error) {
        if (!isToolsNotSupportedError(error)) {
          throw error;
        }
        return this.runDegradedFallback({
          input,
          profileKey: profile.key,
          round,
          baseMessages: input.baseMessages,
          conversation: messages,
          aggregatedUsage,
          traceItems,
          sourceRefsMap,
          reason: 'TOOLS_NOT_SUPPORTED',
        });
      }

      aggregatedUsage = mergeTokenUsage(aggregatedUsage, turn.tokenUsage);
      const calls = turn.toolCalls ?? [];
      if (calls.length === 0) {
        return {
          text: turn.text,
          finishReason: turn.finishReason,
          tokenUsage: aggregatedUsage,
          profileKey: profile.key,
          effectiveToolMode: 'auto',
          roundsUsed,
          degraded: false,
          toolCalls: traceItems,
          toolSourceRefs: [...sourceRefsMap.values()],
        };
      }

      messages.push({
        role: 'assistant',
        content: turn.text,
        toolCalls: calls,
      });

      const executedList = await Promise.all(
        calls.map(async (call) => {
          const summary = this.registry.describeCall(call.name, call.argumentsJson);
          const knownName = KNOWN_TOOL_NAMES.has(call.name) ? (call.name as AiToolName) : undefined;
          input.onActivity?.(
            {
              phase: 'calling',
              round,
              ...(knownName ? { toolName: knownName } : {}),
              summary,
            },
            traceItems.length,
          );
          const executed = await this.registry.executeToolCall(
            toolCtx,
            call.name,
            call.argumentsJson,
            profile.tools,
          );
          return { call, knownName, executed };
        }),
      );

      for (const { call, knownName, executed } of executedList) {
        const traceItem: AiToolCallTraceItem = {
          round,
          callId: call.id,
          toolName: call.name as AiToolName,
          summary: executed.summary,
          ok: executed.result.ok,
          ...(executed.result.cached ? { cached: true } : {}),
          ...(executed.result.truncated ? { truncated: true } : {}),
          resultChars: executed.result.content.length,
          durationMs: executed.durationMs,
          sourceRefs: executed.result.sourceRefs,
          ...(executed.result.error ? { errorCode: executed.result.error.code } : {}),
        };
        traceItems.push(traceItem);

        for (const ref of executed.result.sourceRefs) {
          sourceRefsMap.set(`${ref.type}:${ref.id}`, ref);
        }

        input.onActivity?.(
          {
            phase: 'completed',
            round,
            ...(knownName ? { toolName: knownName } : {}),
            summary: executed.summary,
            ok: executed.result.ok,
            durationMs: executed.durationMs,
          },
          traceItems.length,
        );

        messages.push({
          role: 'tool',
          toolCallId: call.id,
          toolName: call.name,
          content: executed.result.content,
        });
      }

      if (toolCtx.remainingTotalChars <= 0 || round === profile.maxRounds) {
        break;
      }
    }

    // Forced convergence turn: prohibit further tool calls while retaining tool history.
    const lastMessage = messages[messages.length - 1];
    if (lastMessage && lastMessage.role === 'tool') {
      messages[messages.length - 1] = {
        ...lastMessage,
        content: `${lastMessage.content}${CONVERGENCE_NOTICE}`,
      };
    }

    roundsUsed += 1;
    let finalTurn: ToolLoopTurnResult;
    try {
      finalTurn = await input.runTurn({
        round: roundsUsed,
        messages,
        tools: llmTools,
        toolChoice: 'none',
        abortSignal: toolCtx.abortSignal,
      });
    } catch (error) {
      if (!isToolsNotSupportedError(error)) {
        throw error;
      }
      return this.runDegradedFallback({
        input,
        profileKey: profile.key,
        round: roundsUsed,
        baseMessages: input.baseMessages,
        conversation: messages,
        aggregatedUsage,
        traceItems,
        sourceRefsMap,
        reason: 'TOOLS_NOT_SUPPORTED',
      });
    }

    aggregatedUsage = mergeTokenUsage(aggregatedUsage, finalTurn.tokenUsage);

    // Guardrail for weak models that still emit tool_calls with empty text despite toolChoice='none'.
    if (finalTurn.text.trim().length === 0 && finalTurn.toolCalls && finalTurn.toolCalls.length > 0) {
      return this.runDegradedFallback({
        input,
        profileKey: profile.key,
        round: roundsUsed,
        baseMessages: input.baseMessages,
        conversation: messages,
        aggregatedUsage,
        traceItems,
        sourceRefsMap,
        reason: 'FORCED_CONVERGENCE_FALLBACK',
      });
    }

    return {
      text: finalTurn.text,
      finishReason: finalTurn.finishReason,
      tokenUsage: aggregatedUsage,
      profileKey: profile.key,
      effectiveToolMode: 'auto',
      roundsUsed,
      degraded: false,
      toolCalls: traceItems,
      toolSourceRefs: [...sourceRefsMap.values()],
    };
  }

  private async runDegradedFallback(params: {
    input: ToolLoopRunInput;
    profileKey: ToolProfileKey;
    round: number;
    baseMessages: LlmMessage[];
    conversation: LlmMessage[];
    aggregatedUsage: TokenUsage | undefined;
    traceItems: AiToolCallTraceItem[];
    sourceRefsMap: Map<string, AiToolSourceRef>;
    reason: string;
  }): Promise<ToolLoopRunResult> {
    const summary = params.reason === 'TOOLS_NOT_SUPPORTED'
      ? '当前模型不支持工具调用，已自动降级为单轮直出'
      : '模型未按收敛要求结束工具调用，已切换为无工具收敛输出';
    params.input.onActivity?.(
      {
        phase: 'degraded',
        round: params.round,
        summary,
      },
      params.traceItems.length,
    );

    const fallbackTurn = await params.input.runTurn({
      round: params.round + 1,
      messages: buildDegradedMessages(params.baseMessages, params.conversation),
      abortSignal: params.input.context.abortSignal,
    });
    const mergedUsage = mergeTokenUsage(params.aggregatedUsage, fallbackTurn.tokenUsage);

    return {
      text: fallbackTurn.text,
      finishReason: fallbackTurn.finishReason,
      tokenUsage: mergedUsage,
      profileKey: params.profileKey,
      effectiveToolMode: 'auto',
      roundsUsed: params.round + 1,
      degraded: true,
      degradedReason: params.reason,
      toolCalls: params.traceItems,
      toolSourceRefs: [...params.sourceRefsMap.values()],
    };
  }
}
