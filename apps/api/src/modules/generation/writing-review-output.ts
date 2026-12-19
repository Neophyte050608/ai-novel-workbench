import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  WRITING_REVIEW_CATEGORIES,
  WRITING_REVIEW_EVIDENCE_SOURCE_TYPES,
  WRITING_REVIEW_SEVERITIES,
  type WritingReviewCategory,
  type WritingReviewDraftMetadata,
  type WritingReviewDraftPayload,
  type WritingReviewEvidenceRef,
  type WritingReviewEvidenceSourceType,
  type WritingReviewIssue,
  type WritingReviewItemStatus,
  type WritingReviewSeverity,
} from '@ai-novel/shared-types';
import { locateQuoteInContent } from '../../common/context/writing-review-text';
import type { GenerationDraftOutput } from './generation.types';

type RecordValue = Record<string, unknown>;

const HARD_ERROR_CATEGORIES = new Set<WritingReviewCategory>([
  'canon_conflict',
  'world_rule',
  'pov_leak',
]);

const SEVERITY_RANK: Record<WritingReviewSeverity, number> = {
  blocker: 0,
  warning: 1,
  suggestion: 2,
};

const ORIGIN_RANK: Record<WritingReviewIssue['origin'], number> = {
  deterministic: 0,
  llm: 1,
};

const TARGET_KINDS = ['scene', 'chapter'] as const;

function isPlainObject(value: unknown): value is RecordValue {
  return (
    value !== null
    && typeof value === 'object'
    && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  );
}

function object(value: unknown, field: string): RecordValue {
  if (!isPlainObject(value)) {
    throw new BadRequestException(`${field} must be an object`);
  }
  return value;
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new BadRequestException(`${field} must be a non-empty string`);
  }
  return value.trim();
}

function choice<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new BadRequestException(`${field} is invalid`);
  }
  return value as T;
}

function array(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new BadRequestException(`${field} must be an array`);
  }
  return value;
}

function evidenceKey(sourceType: WritingReviewEvidenceSourceType, sourceId: string): string {
  return `${sourceType}:${sourceId}`;
}

function collectId(
  evidenceIds: Set<string>,
  sourceType: WritingReviewEvidenceSourceType,
  value: unknown,
) {
  if (typeof value === 'string' && value.trim()) {
    evidenceIds.add(evidenceKey(sourceType, value.trim()));
  }
}

function collectIdsFromArray(
  evidenceIds: Set<string>,
  sourceType: WritingReviewEvidenceSourceType,
  items: unknown,
) {
  if (!Array.isArray(items)) return;
  for (const item of items) {
    if (isPlainObject(item)) collectId(evidenceIds, sourceType, item.id);
  }
}

function trustedContext(value: unknown) {
  const context = object(value, 'context');
  const targetKind = choice(context.targetKind, TARGET_KINDS, 'context.targetKind');
  const chapterId = text(context.chapterId, 'context.chapterId');
  const rawSceneId = context.sceneId;
  let sceneId: string | null = null;
  if (targetKind === 'scene') {
    sceneId = text(rawSceneId, 'context.sceneId');
  } else if (rawSceneId !== undefined && rawSceneId !== null) {
    throw new BadRequestException('context.sceneId must be null for chapter review');
  }

  const baseVersionId = text(context.baseVersionId, 'context.baseVersionId');
  const manuscript = object(context.manuscript, 'context.manuscript');
  if (typeof manuscript.content !== 'string' || !manuscript.content.trim()) {
    throw new BadRequestException('context.manuscript.content must be a non-empty string');
  }
  const content = manuscript.content;

  const evidenceIds = new Set<string>();
  collectIdsFromArray(evidenceIds, 'world_rule', context.worldRules);
  collectIdsFromArray(evidenceIds, 'character', context.characters);
  collectIdsFromArray(evidenceIds, 'relationship', context.relationships);

  if (isPlainObject(context.related) && isPlainObject(context.related.povCharacter)) {
    collectId(evidenceIds, 'character', context.related.povCharacter.id);
  }
  if (isPlainObject(context.scenePlan)) {
    collectId(evidenceIds, 'scene_plan', context.scenePlan.id);
  }
  if (isPlainObject(context.chapterPlan)) {
    collectId(evidenceIds, 'scene_plan', context.chapterPlan.id);
  }
  if (isPlainObject(context.previousHandoff)) {
    collectId(evidenceIds, 'scene_handoff', context.previousHandoff.id);
  }
  if (Array.isArray(context.scenes)) {
    for (const item of context.scenes) {
      if (!isPlainObject(item)) continue;
      if (isPlainObject(item.currentPlan)) {
        collectId(evidenceIds, 'scene_plan', item.currentPlan.id);
      }
      if (isPlainObject(item.confirmedHandoff)) {
        collectId(evidenceIds, 'scene_handoff', item.confirmedHandoff.id);
      }
    }
  }
  if (isPlainObject(context.memory)) {
    collectIdsFromArray(evidenceIds, 'memory_record', context.memory.facts);
    collectIdsFromArray(evidenceIds, 'memory_record', context.memory.threads);
    if (isPlainObject(context.memory.secrets)) {
      collectIdsFromArray(evidenceIds, 'memory_record', context.memory.secrets.povKnown);
      collectIdsFromArray(evidenceIds, 'memory_record', context.memory.secrets.povAware);
      collectIdsFromArray(evidenceIds, 'memory_record', context.memory.secrets.povUnawareGuard);
    }
  }

  return {
    targetKind,
    chapterId,
    sceneId,
    baseVersionId,
    content,
    evidenceIds,
  };
}

function parseJson(rawText: string): RecordValue {
  if (typeof rawText !== 'string') {
    throw new BadRequestException('LLM output must be valid JSON');
  }
  let json = rawText.trim();
  // Match memory-extraction-output: permit only a complete outer fence whose closing run
  // is at least as long as the opener; never extract a JSON substring from surrounding prose.
  const fenced = json.match(/^(`{3,})(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n(`{3,})$/i);
  if (fenced && fenced[3].length >= fenced[1].length) {
    json = fenced[2].trim();
  }
  try {
    return object(JSON.parse(json), 'LLM output');
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException('LLM output must be valid JSON');
  }
}

function normalizeEvidenceRef(
  rawValue: unknown,
  evidenceIds: Set<string>,
): { evidenceRef: WritingReviewEvidenceRef | null; hasVerifiedEntityId: boolean } {
  if (rawValue === undefined || rawValue === null) {
    return { evidenceRef: null, hasVerifiedEntityId: false };
  }
  if (!isPlainObject(rawValue)) {
    return { evidenceRef: null, hasVerifiedEntityId: false };
  }
  const sourceType = rawValue.sourceType;
  if (
    typeof sourceType !== 'string'
    || !WRITING_REVIEW_EVIDENCE_SOURCE_TYPES.includes(sourceType as WritingReviewEvidenceSourceType)
  ) {
    return { evidenceRef: null, hasVerifiedEntityId: false };
  }
  const typedSourceType = sourceType as WritingReviewEvidenceSourceType;
  const label = typeof rawValue.label === 'string' ? rawValue.label.trim() : '';
  if (!label) {
    return { evidenceRef: null, hasVerifiedEntityId: false };
  }
  if (typedSourceType === 'writing_craft') {
    return {
      evidenceRef: { sourceType: 'writing_craft', label },
      hasVerifiedEntityId: false,
    };
  }
  const rawSourceId = typeof rawValue.sourceId === 'string' ? rawValue.sourceId.trim() : '';
  if (rawSourceId && evidenceIds.has(evidenceKey(typedSourceType, rawSourceId))) {
    return {
      evidenceRef: { sourceType: typedSourceType, sourceId: rawSourceId, label },
      hasVerifiedEntityId: true,
    };
  }
  return {
    evidenceRef: { sourceType: typedSourceType, label },
    hasVerifiedEntityId: false,
  };
}

function spansOverlap(a: WritingReviewIssue, b: WritingReviewIssue): boolean {
  if (
    a.startOffset == null
    || a.endOffset == null
    || b.startOffset == null
    || b.endOffset == null
  ) {
    return false;
  }
  return a.startOffset < b.endOffset && b.startOffset < a.endOffset
    || a.startOffset === b.startOffset;
}

function cloneDeterministicIssue(issue: WritingReviewIssue, index: number): WritingReviewIssue {
  return {
    id: typeof issue.id === 'string' && issue.id.trim() ? issue.id.trim() : `det_${index + 1}`,
    category: issue.category,
    severity: issue.severity,
    title: issue.title,
    quote: issue.quote,
    paragraphIndex: issue.paragraphIndex ?? null,
    startOffset: issue.startOffset ?? null,
    endOffset: issue.endOffset ?? null,
    reason: issue.reason,
    evidenceRef: issue.evidenceRef ? { ...issue.evidenceRef } : null,
    suggestion: issue.suggestion,
    origin: 'deterministic',
  };
}

function buildTextPreview(issues: WritingReviewIssue[]): string {
  if (issues.length === 0) {
    return '审稿通过：未发现明显问题';
  }
  let blockerCount = 0;
  let warningCount = 0;
  let suggestionCount = 0;
  for (const issue of issues) {
    if (issue.severity === 'blocker') blockerCount += 1;
    else if (issue.severity === 'warning') warningCount += 1;
    else suggestionCount += 1;
  }
  return `审稿发现 ${issues.length} 项问题（致命 ${blockerCount} / 警告 ${warningCount} / 建议 ${suggestionCount}）`;
}

function compareNullableAsc(a: number | null | undefined, b: number | null | undefined): number {
  const aMissing = a === null || a === undefined;
  const bMissing = b === null || b === undefined;
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  return a - b;
}

/** Pure writing-review output parser: strictly parses LLM JSON, aligns offsets against manuscript, verifies evidence IDs, filters hallucinations, and merges deterministic prechecks. */
export function parseWritingReviewOutput(
  rawText: string,
  context: unknown,
  deterministicIssues: readonly WritingReviewIssue[] = [],
): GenerationDraftOutput {
  const scope = trustedContext(context);
  const parsed = parseJson(rawText);

  if (parsed.summary !== undefined && parsed.summary !== null && typeof parsed.summary !== 'string') {
    throw new BadRequestException('summary must be a string');
  }
  const rawSummary = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
  const rawIssues = array(parsed.issues, 'issues');

  const normalizedDeterministic = deterministicIssues.map((issue, index) =>
    cloneDeterministicIssue(issue, index),
  );
  const deterministicPacingIssues = normalizedDeterministic.filter(
    (issue) => issue.category === 'pacing_cliche',
  );

  const survivingLlmIssues: WritingReviewIssue[] = [];
  for (const rawItem of rawIssues) {
    const row = object(rawItem, 'issue');
    const category = choice(row.category, WRITING_REVIEW_CATEGORIES, 'issue.category');
    let severity = choice(row.severity, WRITING_REVIEW_SEVERITIES, 'issue.severity');
    const title = text(row.title, 'issue.title');
    const rawQuote = text(row.quote, 'issue.quote');
    const reason = text(row.reason, 'issue.reason');
    const suggestion = text(row.suggestion, 'issue.suggestion');

    const { evidenceRef, hasVerifiedEntityId } = normalizeEvidenceRef(
      row.evidenceRef,
      scope.evidenceIds,
    );
    const hasGroundedEvidence = HARD_ERROR_CATEGORIES.has(category)
      ? hasVerifiedEntityId
      : hasVerifiedEntityId || evidenceRef?.sourceType === 'writing_craft';

    const located = locateQuoteInContent(scope.content, rawQuote);
    if (!located) {
      if (HARD_ERROR_CATEGORIES.has(category) && !hasGroundedEvidence) {
        continue;
      }
      if (severity === 'blocker') {
        severity = 'warning';
      }
    }

    const alignedQuote = located
      ? scope.content.slice(located.startOffset, located.endOffset)
      : rawQuote;

    const candidate: WritingReviewIssue = {
      id: '',
      category,
      severity,
      title,
      quote: alignedQuote,
      paragraphIndex: located ? located.paragraphIndex : null,
      startOffset: located ? located.startOffset : null,
      endOffset: located ? located.endOffset : null,
      reason,
      evidenceRef,
      suggestion,
      origin: 'llm',
    };

    if (
      candidate.category === 'pacing_cliche'
      && deterministicPacingIssues.some((det) => spansOverlap(det, candidate))
    ) {
      continue;
    }

    survivingLlmIssues.push(candidate);
  }

  const tagged = [
    ...normalizedDeterministic.map((issue, order) => ({ issue, order })),
    ...survivingLlmIssues.map((issue, order) => ({
      issue,
      order: normalizedDeterministic.length + order,
    })),
  ];

  tagged.sort((a, b) => {
    const bySeverity = SEVERITY_RANK[a.issue.severity] - SEVERITY_RANK[b.issue.severity];
    if (bySeverity !== 0) return bySeverity;
    const byOrigin = ORIGIN_RANK[a.issue.origin] - ORIGIN_RANK[b.issue.origin];
    if (byOrigin !== 0) return byOrigin;
    const byParagraph = compareNullableAsc(a.issue.paragraphIndex, b.issue.paragraphIndex);
    if (byParagraph !== 0) return byParagraph;
    const byOffset = compareNullableAsc(a.issue.startOffset, b.issue.startOffset);
    if (byOffset !== 0) return byOffset;
    return a.order - b.order;
  });

  let llmSequence = 0;
  const issues: WritingReviewIssue[] = tagged.map(({ issue }) => {
    if (issue.origin === 'llm') {
      llmSequence += 1;
      return { ...issue, id: `llm_${llmSequence}` };
    }
    return issue;
  });

  const textPreview = buildTextPreview(issues);
  let summary: string;
  if (issues.length === 0) {
    summary = rawIssues.length === 0 && rawSummary ? rawSummary : textPreview;
  } else if (survivingLlmIssues.length > 0 && rawSummary) {
    summary = rawSummary;
  } else {
    summary = textPreview;
  }

  const itemStatuses: Record<string, WritingReviewItemStatus> = {};
  for (const issue of issues) {
    itemStatuses[issue.id] = 'open';
  }

  const payload: WritingReviewDraftPayload = {
    targetKind: scope.targetKind,
    chapterId: scope.chapterId,
    sceneId: scope.sceneId,
    baseVersionId: scope.baseVersionId,
    summary,
    issues,
  };

  const metadata: WritingReviewDraftMetadata = {
    intent: 'review_writing',
    schemaVersion: 1,
    targetKind: scope.targetKind,
    chapterId: scope.chapterId,
    sceneId: scope.sceneId,
    baseVersionId: scope.baseVersionId,
    deterministicCount: normalizedDeterministic.length,
    llmCount: survivingLlmIssues.length,
    totalCount: issues.length,
    itemStatuses,
  };

  return {
    payload: payload as unknown as Prisma.InputJsonObject,
    textPreview,
    metadata: metadata as unknown as Prisma.InputJsonObject,
  };
}
