import type { AiToolError } from '@ai-novel/shared-types';

export const AI_TOOL_ERROR_CODES = Object.freeze({
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  TOOL_NOT_ALLOWED: 'TOOL_NOT_ALLOWED',
  TOOL_NOT_FOUND: 'TOOL_NOT_FOUND',
  ENTITY_NOT_FOUND: 'ENTITY_NOT_FOUND',
  CHAPTER_SPOILER_BLOCKED: 'CHAPTER_SPOILER_BLOCKED',
  TOOL_CALL_LIMIT_EXCEEDED: 'TOOL_CALL_LIMIT_EXCEEDED',
  BUDGET_EXHAUSTED: 'BUDGET_EXHAUSTED',
  ABORTED: 'ABORTED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const);

export type AiToolErrorCode = (typeof AI_TOOL_ERROR_CODES)[keyof typeof AI_TOOL_ERROR_CODES];

export function createAiToolError(params: {
  code: AiToolErrorCode | string;
  message: string;
  retryable: boolean;
  action: string;
  fields?: string[];
}): AiToolError {
  return {
    code: params.code,
    message: params.message,
    retryable: params.retryable,
    action: params.action,
    ...(params.fields && params.fields.length > 0 ? { fields: [...new Set(params.fields)] } : {}),
  };
}

export function formatAiToolErrorForModel(error: AiToolError): string {
  const parts = [`[工具错误:${error.code}] ${error.message}`];
  if (error.fields && error.fields.length > 0) {
    parts.push(`相关字段：${error.fields.join('、')}`);
  }
  parts.push(`建议动作：${error.action}`);
  return parts.join('\n');
}
