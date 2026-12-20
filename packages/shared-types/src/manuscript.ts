export const MANUSCRIPT_CONTENT_SOURCES = Object.freeze([
  'chapter_version',
  'scenes_fallback',
  'empty',
] as const);
export type ManuscriptContentSource = (typeof MANUSCRIPT_CONTENT_SOURCES)[number];

export const MANUSCRIPT_READINESS_SEVERITIES = Object.freeze([
  'blocker',
  'warning',
  'info',
] as const);
export type ManuscriptReadinessSeverity = (typeof MANUSCRIPT_READINESS_SEVERITIES)[number];

export const MANUSCRIPT_READINESS_ISSUE_TYPES = Object.freeze([
  'empty_chapter',
  'unassembled_chapter',
  'stale_assembly',
  'missing_scene_content',
  'missing_chapter_summary',
  'stale_chapter_summary',
  'open_review_blockers',
  'unclosed_high_priority_threads',
] as const);
export type ManuscriptReadinessIssueType = (typeof MANUSCRIPT_READINESS_ISSUE_TYPES)[number];

export interface ManuscriptTocChapter {
  chapterId: string;
  volumeId: string | null;
  orderIndex: number;
  title: string;
  status: string;
  currentVersionId: string | null;
  hasContent: boolean;
  contentSource: ManuscriptContentSource;
  wordCount: number;
  sceneCount: number;
  completedSceneCount: number;
  hasConfirmedSummary: boolean;
  isSummaryStale: boolean;
  needsAssembly: boolean;
  updatedAt: string;
}

export interface ManuscriptTocVolume {
  volumeId: string | null;
  title: string;
  orderIndex: number | null;
  chapterCount: number;
  writtenChapterCount: number;
  wordCount: number;
  chapters: ManuscriptTocChapter[];
}

export interface ManuscriptTocResponse {
  projectId: string;
  projectTitle: string;
  includeArchived: boolean;
  summary: {
    totalVolumes: number;
    totalChapters: number;
    writtenChapters: number;
    assembledChapters: number;
    confirmedSummaryChapters: number;
    totalWordCount: number;
  };
  volumes: ManuscriptTocVolume[];
}

export interface ManuscriptReadChapter {
  chapterId: string;
  volumeId: string | null;
  orderIndex: number;
  title: string;
  status: string;
  currentVersionId: string | null;
  contentSource: ManuscriptContentSource;
  content: string;
  wordCount: number;
  sceneCount: number;
  usedSceneIds: string[];
  updatedAt: string;
}

export interface ManuscriptReadVolume {
  volumeId: string | null;
  title: string;
  orderIndex: number | null;
  wordCount: number;
  chapters: ManuscriptReadChapter[];
}

export interface ManuscriptReadResponse {
  projectId: string;
  projectTitle: string;
  totalChapters: number;
  totalWordCount: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  volumes: ManuscriptReadVolume[];
}

export interface ManuscriptReadinessIssue {
  type: ManuscriptReadinessIssueType;
  severity: ManuscriptReadinessSeverity;
  targetType: 'chapter' | 'scene' | 'memory';
  targetId: string;
  volumeId: string | null;
  chapterId: string | null;
  chapterOrderIndex: number | null;
  chapterTitle: string | null;
  sceneId: string | null;
  title: string;
  message: string;
  detail?: Record<string, unknown>;
}

export interface ManuscriptReadinessSummary {
  totalChapters: number;
  writtenChapters: number;
  totalWordCount: number;
  blockerCount: number;
  warningCount: number;
  infoCount: number;
  readyForPublication: boolean;
}

export interface ManuscriptReadinessResponse {
  projectId: string;
  projectTitle: string;
  includeArchived: boolean;
  summary: ManuscriptReadinessSummary;
  issues: ManuscriptReadinessIssue[];
}
