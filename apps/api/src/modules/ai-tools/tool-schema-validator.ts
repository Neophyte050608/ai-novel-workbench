import type { AiToolError } from '@ai-novel/shared-types';
import { AI_TOOL_ERROR_CODES, createAiToolError } from '../../common/errors/ai-tool-error';
import type { JsonObjectSchema, JsonSchemaProperty } from './tool.types';

export type SchemaValidationResult<T = Record<string, unknown>> =
  | { ok: true; value: T }
  | { ok: false; error: AiToolError };

interface ValidationIssue {
  field: string;
  message: string;
}

function validateProperty(
  value: unknown,
  schema: JsonSchemaProperty,
  path: string,
  issues: ValidationIssue[],
): void {
  if (schema.type === 'string') {
    if (typeof value !== 'string') {
      issues.push({ field: path, message: `${path} 必须是字符串` });
      return;
    }
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      issues.push({ field: path, message: `${path} 长度不能少于 ${schema.minLength} 个字符` });
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      issues.push({ field: path, message: `${path} 长度不能超过 ${schema.maxLength} 个字符` });
    }
    if (schema.enum && !schema.enum.includes(value)) {
      issues.push({ field: path, message: `${path} 必须是以下枚举值之一：${schema.enum.join(', ')}` });
    }
    return;
  }

  if (schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      issues.push({ field: path, message: `${path} 必须是整数` });
      return;
    }
    if (schema.minimum !== undefined && value < schema.minimum) {
      issues.push({ field: path, message: `${path} 不能小于 ${schema.minimum}` });
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      issues.push({ field: path, message: `${path} 不能大于 ${schema.maximum}` });
    }
    if (schema.enum && !schema.enum.includes(value)) {
      issues.push({ field: path, message: `${path} 必须是以下枚举值之一：${schema.enum.join(', ')}` });
    }
    return;
  }

  if (schema.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      issues.push({ field: path, message: `${path} 必须是有效数字` });
      return;
    }
    if (schema.minimum !== undefined && value < schema.minimum) {
      issues.push({ field: path, message: `${path} 不能小于 ${schema.minimum}` });
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      issues.push({ field: path, message: `${path} 不能大于 ${schema.maximum}` });
    }
    if (schema.enum && !schema.enum.includes(value)) {
      issues.push({ field: path, message: `${path} 必须是以下枚举值之一：${schema.enum.join(', ')}` });
    }
    return;
  }

  if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') {
      issues.push({ field: path, message: `${path} 必须是布尔值` });
      return;
    }
    if (schema.enum && !schema.enum.includes(value)) {
      issues.push({ field: path, message: `${path} 必须是以下枚举值之一：${schema.enum.join(', ')}` });
    }
    return;
  }

  if (schema.type === 'array') {
    if (!Array.isArray(value)) {
      issues.push({ field: path, message: `${path} 必须是数组` });
      return;
    }
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      issues.push({ field: path, message: `${path} 至少包含 ${schema.minItems} 项` });
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      issues.push({ field: path, message: `${path} 最多包含 ${schema.maxItems} 项` });
    }
    if (schema.items) {
      value.forEach((item, index) => {
        validateProperty(item, schema.items!, `${path}[${index}]`, issues);
      });
    }
    return;
  }

  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      issues.push({ field: path, message: `${path} 必须是对象` });
      return;
    }
    validateObjectFields(
      value as Record<string, unknown>,
      {
        type: 'object',
        properties: schema.properties ?? {},
        required: schema.required,
        additionalProperties: schema.additionalProperties,
      },
      path,
      issues,
    );
  }
}

function validateObjectFields(
  obj: Record<string, unknown>,
  schema: JsonObjectSchema,
  prefix: string,
  issues: ValidationIssue[],
): void {
  const allowedKeys = new Set(Object.keys(schema.properties));
  const fieldPath = (key: string) => (prefix ? `${prefix}.${key}` : key);

  if (schema.required) {
    for (const reqKey of schema.required) {
      if (obj[reqKey] === undefined || obj[reqKey] === null) {
        issues.push({ field: fieldPath(reqKey), message: `缺少必填字段 ${fieldPath(reqKey)}` });
      }
    }
  }

  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue;
    const propSchema = schema.properties[key];
    if (!propSchema) {
      if (schema.additionalProperties === false) {
        issues.push({
          field: fieldPath(key),
          message: `不支持未知字段 ${fieldPath(key)}（仅允许：${[...allowedKeys].join(', ')}）`,
        });
      }
      continue;
    }
    validateProperty(value, propSchema, fieldPath(key), issues);
  }
}

export function validateToolInput<T = Record<string, unknown>>(
  rawInput: unknown,
  schema: JsonObjectSchema,
): SchemaValidationResult<T> {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return {
      ok: false,
      error: createAiToolError({
        code: AI_TOOL_ERROR_CODES.VALIDATION_FAILED,
        message: '工具入参必须是一个 JSON 对象。',
        retryable: true,
        action: '请按工具的 JSON Schema 传入合法的 JSON 对象参数后重试。',
      }),
    };
  }

  const issues: ValidationIssue[] = [];
  validateObjectFields(rawInput as Record<string, unknown>, schema, '', issues);

  if (issues.length > 0) {
    const fields = issues.map((issue) => issue.field);
    const details = issues.slice(0, 6).map((issue) => issue.message).join('；');
    return {
      ok: false,
      error: createAiToolError({
        code: AI_TOOL_ERROR_CODES.VALIDATION_FAILED,
        message: `参数校验失败：${details}`,
        retryable: true,
        action: '请根据上述字段提示修正参数后重新调用，或改用其他更合适的只读工具。',
        fields,
      }),
    };
  }

  return { ok: true, value: rawInput as T };
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const entry = (value as Record<string, unknown>)[key];
    if (entry !== undefined) {
      sorted[key] = canonicalize(entry);
    }
  }
  return sorted;
}

export function stableJsonStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}
