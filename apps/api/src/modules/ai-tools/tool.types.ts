import type {
  AiToolError,
  AiToolKind,
  AiToolMode,
  AiToolName,
  AiToolSourceRef,
} from '@ai-novel/shared-types';
import type { GenerationTaskType } from '@prisma/client';

export const ASSET_TYPES = Object.freeze([
  'character',
  'location',
  'faction',
  'species',
  'story_item',
  'ability',
  'world_rule',
  'world_item',
] as const);

export type AssetType = (typeof ASSET_TYPES)[number];

export type JsonSchemaType = 'object' | 'string' | 'integer' | 'number' | 'boolean' | 'array';

export interface JsonSchemaProperty {
  type: JsonSchemaType;
  description?: string;
  enum?: readonly (string | number | boolean)[];
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  items?: JsonSchemaProperty;
  properties?: Record<string, JsonSchemaProperty>;
  required?: readonly string[];
  additionalProperties?: boolean;
}

export interface JsonObjectSchema {
  type: 'object';
  description?: string;
  properties: Record<string, JsonSchemaProperty>;
  required?: readonly string[];
  additionalProperties?: boolean;
}

export interface AiToolBudget {
  defaultMaxChars: number;
  hardMaxChars: number;
  maxCallsPerRun: number;
}

export interface AiToolGuardrails {
  enforceChapterOrder?: boolean;
  enforcePovSecrets?: boolean;
}

export interface AiToolResult {
  ok: boolean;
  /** 中文叙事简报（失败时为可恢复防呆提示），直接回传给 role='tool' 消息 */
  content: string;
  sourceRefs: AiToolSourceRef[];
  cached?: boolean;
  truncated?: boolean;
  error?: AiToolError;
}

export interface ToolExecutionContext {
  projectId: string;
  taskId: string;
  attemptId: string;
  taskType: GenerationTaskType;
  /** 叙事时空锚点（均由运行期注入，绝不暴露给模型参数） */
  volumeId?: string;
  chapterId?: string;
  sceneId?: string;
  asOfChapterOrder?: number;
  povCharacterId?: string;
  /** 去重与预算保护状态（本次执行周期内可变） */
  alreadyPushedRefs: ReadonlySet<string>;
  seenToolKeys: Set<string>;
  callCountByTool: Map<AiToolName, number>;
  remainingTotalChars: number;
  abortSignal?: AbortSignal;
}

export interface AiToolDefinition<TInput = Record<string, unknown>> {
  /** 稳定蛇形命名，必须属于 AI_TOOL_NAMES */
  name: AiToolName;
  kind: AiToolKind;
  /** 写给大模型的工具说明：明确“何时用 / 何时不用 / 返回内容形态” */
  description: string;
  /** 标准 JSON Schema（Object 顶层），作为模型声明与运行期校验的唯一真相源 */
  inputSchema: JsonObjectSchema;
  /** 单工具级硬预算 */
  budget: AiToolBudget;
  /** 运行期叙事护栏声明 */
  guardrails: AiToolGuardrails;
  /** 面向进度条与追踪日志的简短中文动作摘要 */
  describeCall: (input: TInput) => string;
  execute: (ctx: ToolExecutionContext, input: TInput) => Promise<AiToolResult>;
}

export const TOOL_PROFILE_KEYS = Object.freeze([
  'project_profile.create',
  'project_profile.revise',
  'story_entities.build',
  'story_entities.extract',
  'planning.structure',
  'writing.prose',
  'memory.extract',
  'writing.review',
] as const);

export type ToolProfileKey = (typeof TOOL_PROFILE_KEYS)[number];

export interface ToolProfile {
  key: ToolProfileKey;
  tools: readonly AiToolName[];
  maxRounds: number;
  totalCharBudget: number;
  defaultToolMode: AiToolMode;
}

export interface CreateToolExecutionContextInput {
  projectId: string;
  taskId: string;
  attemptId: string;
  taskType: GenerationTaskType;
  volumeId?: string;
  chapterId?: string;
  sceneId?: string;
  asOfChapterOrder?: number;
  povCharacterId?: string;
  alreadyPushedRefs?: Iterable<string>;
  totalCharBudget: number;
  abortSignal?: AbortSignal;
}

export function createToolExecutionContext(input: CreateToolExecutionContextInput): ToolExecutionContext {
  return {
    projectId: input.projectId,
    taskId: input.taskId,
    attemptId: input.attemptId,
    taskType: input.taskType,
    volumeId: input.volumeId,
    chapterId: input.chapterId,
    sceneId: input.sceneId,
    asOfChapterOrder: input.asOfChapterOrder,
    povCharacterId: input.povCharacterId,
    alreadyPushedRefs: new Set(input.alreadyPushedRefs ?? []),
    seenToolKeys: new Set<string>(),
    callCountByTool: new Map<AiToolName, number>(),
    remainingTotalChars: Math.max(0, Math.floor(input.totalCharBudget)),
    abortSignal: input.abortSignal,
  };
}
