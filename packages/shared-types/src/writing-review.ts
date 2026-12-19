export const WRITING_REVIEW_CATEGORIES = Object.freeze([
  'canon_conflict',
  'world_rule',
  'pov_leak',
  'ooc',
  'beat_drift',
  'pacing_cliche',
] as const);
export type WritingReviewCategory = (typeof WRITING_REVIEW_CATEGORIES)[number];

export const WRITING_REVIEW_SEVERITIES = Object.freeze([
  'blocker',
  'warning',
  'suggestion',
] as const);
export type WritingReviewSeverity = (typeof WRITING_REVIEW_SEVERITIES)[number];

export const WRITING_REVIEW_ITEM_STATUSES = Object.freeze([
  'open',
  'ignored',
  'resolved',
] as const);
export type WritingReviewItemStatus = (typeof WRITING_REVIEW_ITEM_STATUSES)[number];

export const WRITING_REVIEW_EVIDENCE_SOURCE_TYPES = Object.freeze([
  'world_rule',
  'memory_record',
  'character',
  'relationship',
  'scene_handoff',
  'scene_plan',
  'writing_craft',
] as const);
export type WritingReviewEvidenceSourceType = (typeof WRITING_REVIEW_EVIDENCE_SOURCE_TYPES)[number];

export type WritingReviewEvidenceRef = {
  sourceType: WritingReviewEvidenceSourceType;
  sourceId?: string;
  label: string;
};

export type WritingReviewIssue = {
  id: string;
  category: WritingReviewCategory;
  severity: WritingReviewSeverity;
  title: string;
  quote: string;
  paragraphIndex?: number | null;
  startOffset?: number | null;
  endOffset?: number | null;
  reason: string;
  evidenceRef?: WritingReviewEvidenceRef | null;
  suggestion: string;
  origin: 'deterministic' | 'llm';
};

export type WritingReviewDraftPayload = {
  targetKind: 'scene' | 'chapter';
  chapterId: string;
  sceneId: string | null;
  baseVersionId: string;
  summary: string;
  issues: WritingReviewIssue[];
};

export type WritingReviewDraftMetadata = {
  intent: 'review_writing';
  schemaVersion: 1;
  targetKind: 'scene' | 'chapter';
  chapterId: string;
  sceneId: string | null;
  baseVersionId: string;
  deterministicCount: number;
  llmCount: number;
  totalCount: number;
  itemStatuses: Record<string, WritingReviewItemStatus>;
};
