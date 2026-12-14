import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { GenerationDraftOutput } from './generation.types';

export type MemoryProposalAction = 'create' | 'update' | 'close' | 'supersede' | 'conflict';
export type MemoryProposalOperation = {
  action: MemoryProposalAction;
  targetMemoryId?: string | null;
  type: 'fact' | 'thread' | 'secret';
  title: string;
  content: string;
  importance?: number;
  readerKnows?: boolean | null;
  payoffHintChapterOrder?: number | null;
  evidenceSummary?: string | null;
  entityLinks: Array<{
    entityType: 'character' | 'location' | 'faction' | 'species' | 'world_rule' | 'ability' | 'story_item';
    entityId: string;
    role: 'about' | 'knows';
  }>;
  conflictReason?: string | null;
  touchesPinned?: boolean;
};
export type MemoryProposalDraftPayload = {
  chapterId: string;
  chapterOrder: number;
  sceneId?: string | null;
  sourceVersionId?: string | null;
  operations: MemoryProposalOperation[];
};

type RecordValue = Record<string, unknown>;
const actions = ['create', 'update', 'close', 'supersede', 'conflict'] as const;
const types = ['fact', 'thread', 'secret'] as const;
const entityTypes = ['character', 'location', 'faction', 'species', 'world_rule', 'ability', 'story_item'] as const;
const operationFields = new Set(['action', 'targetMemoryId', 'type', 'title', 'content', 'importance',
  'readerKnows', 'payoffHintChapterOrder', 'evidenceSummary', 'entityLinks', 'conflictReason', 'touchesPinned']);

function object(value: unknown, field: string): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new BadRequestException(`${field} must be an object`);
  }
  return value as RecordValue;
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(`${field} must be a non-empty string`);
  return value.trim();
}

function choice<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) throw new BadRequestException(`${field} is invalid`);
  return value as T;
}

function order(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 2147483647) {
    throw new BadRequestException(`${field} must be a non-negative Prisma Int`);
  }
  return value;
}

function optionalText(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException(`${field} must be a string or null`);
  return value;
}

function optionalId(value: unknown, field: string): string | null {
  return value === undefined || value === null ? null : text(value, field);
}

function array(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) throw new BadRequestException(`${field} must be an array`);
  return value;
}

function trustedContext(value: unknown) {
  const context = object(value, 'context');
  const chapterId = text(context.chapterId, 'context.chapterId');
  const chapterOrder = order(context.chapterOrder, 'context.chapterOrder');
  const sceneId = optionalId(context.sceneId, 'context.sceneId');
  const sourceVersionId = optionalId(context.sourceVersionId, 'context.sourceVersionId');
  const memories = new Map<string, { type: MemoryProposalOperation['type']; trustState: string }>();
  const existing = array(context.existingMemories, 'context.existingMemories');
  if (existing.length > 60) throw new BadRequestException('context.existingMemories exceeds extraction cap');
  for (const value of existing) {
    const row = object(value, 'context.existingMemories item');
    const id = text(row.id, 'context memory id');
    const type = choice(row.type, types, 'context memory type');
    const trustState = choice(row.trustState, ['auto', 'confirmed', 'pinned'], 'context memory trustState');
    text(row.title, 'context memory title');
    text(row.content, 'context memory content');
    if (row.payoffHintChapterOrder != null) order(row.payoffHintChapterOrder, 'context memory payoffHintChapterOrder');
    if (memories.has(id)) throw new BadRequestException('context memory IDs must be unique');
    memories.set(id, { type, trustState });
  }
  const entities = new Set<string>();
  for (const value of array(context.entityDirectory, 'context.entityDirectory')) {
    const row = object(value, 'context entityDirectory item');
    const type = choice(row.entityType, entityTypes, 'context entityType');
    const id = text(row.id, 'context entity id');
    text(row.name, 'context entity name');
    if (array(row.aliases, 'context entity aliases').some(alias => typeof alias !== 'string')) {
      throw new BadRequestException('context entity aliases must be strings');
    }
    entities.add(JSON.stringify([type, id]));
  }
  return { chapterId, chapterOrder, sceneId, sourceVersionId, memories, entities };
}

function parseJson(text: string) {
  if (typeof text !== 'string') throw new BadRequestException('LLM output must be valid JSON');
  let json = text.trim();
  // The existing strict prose parser permits only a complete outer fence and
  // a closing run at least as long as the opener. Never extract a JSON substring.
  const fenced = json.match(/^(`{3,})(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n(`{3,})$/i);
  if (fenced && fenced[3].length >= fenced[1].length) json = fenced[2].trim();
  try {
    return object(JSON.parse(json), 'LLM output');
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException('LLM output must be valid JSON');
  }
}

/** Pure draft parser: scope and pinned state come only from the frozen Context payload. */
export function parseMemoryExtractionOutput(rawText: string, context: unknown): GenerationDraftOutput {
  const scope = trustedContext(context);
  const parsed = parseJson(rawText);
  const operations = array(parsed.operations, 'operations').map((value): MemoryProposalOperation => {
    const row = object(value, 'operation');
    if (Object.keys(row).some(key => !operationFields.has(key))) throw new BadRequestException('unknown operation field');
    const action = choice(row.action, actions, 'action');
    const type = choice(row.type, types, 'type');
    const title = text(row.title, 'title');
    const content = text(row.content, 'content');
    const importance = row.importance === undefined ? 3 : row.importance;
    if (typeof importance !== 'number' || !Number.isInteger(importance) || importance < 1 || importance > 5) {
      throw new BadRequestException('importance must be an integer from 1 to 5');
    }
    const targetMemoryId = optionalId(row.targetMemoryId, 'targetMemoryId');
    if (action === 'create' && targetMemoryId !== null) throw new BadRequestException('create cannot target existing memory');
    const target = targetMemoryId ? scope.memories.get(targetMemoryId) : undefined;
    if (action !== 'create' && !target) throw new BadRequestException('targetMemoryId must exist in extraction context');
    if (action !== 'create' && action !== 'supersede' && target!.type !== type) {
      throw new BadRequestException('operation type must match target memory');
    }
    const readerKnows = row.readerKnows ?? null;
    if (readerKnows !== null && (type !== 'secret' || typeof readerKnows !== 'boolean')) {
      throw new BadRequestException('readerKnows is only valid as boolean/null for secret');
    }
    const payoffHintChapterOrder = row.payoffHintChapterOrder ?? null;
    if (payoffHintChapterOrder !== null) {
      if (type !== 'thread') throw new BadRequestException('payoffHintChapterOrder is only valid for thread');
      order(payoffHintChapterOrder, 'payoffHintChapterOrder');
    }
    const links = new Map<string, MemoryProposalOperation['entityLinks'][number]>();
    for (const value of array(row.entityLinks, 'entityLinks')) {
      const link = object(value, 'entityLink');
      if (Object.keys(link).some(key => !['entityType', 'entityId', 'role'].includes(key))) {
        throw new BadRequestException('unknown entityLink field');
      }
      const entityType = choice(link.entityType, entityTypes, 'entityType');
      const entityId = text(link.entityId, 'entityId');
      const role = choice(link.role, ['about', 'knows'], 'role');
      if (role === 'knows' && type !== 'secret') throw new BadRequestException('knows is only valid for secret');
      if (!scope.entities.has(JSON.stringify([entityType, entityId]))) continue;
      links.set(JSON.stringify([entityType, entityId, role]), { entityType, entityId, role });
    }
    return {
      action, targetMemoryId, type, title, content, importance, readerKnows,
      payoffHintChapterOrder: payoffHintChapterOrder as number | null,
      evidenceSummary: optionalText(row.evidenceSummary, 'evidenceSummary'),
      entityLinks: [...links.values()],
      conflictReason: optionalText(row.conflictReason, 'conflictReason'),
      touchesPinned: action !== 'create' && target?.trustState === 'pinned',
    };
  });
  const payload: MemoryProposalDraftPayload = {
    chapterId: scope.chapterId, chapterOrder: scope.chapterOrder,
    sceneId: scope.sceneId, sourceVersionId: scope.sourceVersionId, operations,
  };
  return {
    payload: payload as unknown as Prisma.InputJsonObject,
    textPreview: operations.length ? `记忆提案 ${operations.length} 项：${operations.map(row => row.title).join(' / ')}`.slice(0, 180) : '本章无新增或更新的长期记忆',
    metadata: { intent: 'extract_memory', schemaVersion: 1, actualCount: operations.length },
  };
}
