import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CanonStatus, ChapterStatus, MemoryEntryStatus, MemoryEntryType } from '@prisma/client';
import {
  MANUSCRIPT_READINESS_ISSUE_TYPES,
  isDerivedRecordStale,
  type ManuscriptContentSource,
  type ManuscriptReadChapter,
  type ManuscriptReadResponse,
  type ManuscriptReadVolume,
  type ManuscriptReadinessIssue,
  type ManuscriptReadinessIssueType,
  type ManuscriptReadinessResponse,
  type ManuscriptReadinessSeverity,
  type ManuscriptTocChapter,
  type ManuscriptTocResponse,
  type ManuscriptTocVolume,
} from '@ai-novel/shared-types';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

export interface ManuscriptTocQuery {
  includeArchived?: string | boolean;
}

export interface ManuscriptReadQuery {
  volumeId?: string;
  chapterId?: string;
  offset?: string | number;
  limit?: string | number;
  fallbackToScenes?: string | boolean;
  includeArchived?: string | boolean;
}

export interface ManuscriptReadinessQuery {
  includeArchived?: string | boolean;
}

const UNGROUPED_VOLUME_TITLE = '未分卷';
const DEFAULT_READ_OFFSET = 0;
const DEFAULT_READ_LIMIT = 20;
const MIN_READ_LIMIT = 1;
const MAX_READ_LIMIT = 50;
const MAX_SAFE_OFFSET = 2147483647;
const HIGH_PRIORITY_THREAD_IMPORTANCE = 4;

const SEVERITY_RANK: Record<ManuscriptReadinessSeverity, number> = {
  blocker: 0,
  warning: 1,
  info: 2,
};

const ISSUE_TYPE_RANK: Record<ManuscriptReadinessIssueType, number> = Object.fromEntries(
  MANUSCRIPT_READINESS_ISSUE_TYPES.map((type, index) => [type, index]),
) as Record<ManuscriptReadinessIssueType, number>;

type VolumeRow = {
  id: string;
  title: string;
  orderIndex: number;
};

type ChapterRow = {
  id: string;
  volumeId: string | null;
  title: string;
  orderIndex: number;
  status: string;
  currentVersionId: string | null;
  updatedAt: Date | string;
};

type ChapterVersionRow = {
  id: string;
  chapterId: string;
  content: string;
  createdAt: Date | string;
  updatedAt: Date | string;
};

type SceneRow = {
  id: string;
  chapterId: string;
  title: string | null;
  orderIndex: number;
  currentVersionId: string | null;
};

type SceneVersionRow = {
  id: string;
  chapterId: string;
  sceneId: string;
  content: string;
  createdAt: Date | string;
  updatedAt: Date | string;
};

type ChapterSummaryRow = {
  id: string;
  chapterId: string;
  chapterVersionId: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};

type WritingReviewDraftRow = {
  id: string;
  targetId: string | null;
  payload: unknown;
  generationMetadata: unknown;
  createdAt: Date | string;
  updatedAt: Date | string;
};

type OrderedChapterEntry = {
  chapter: ChapterRow;
  effectiveVolumeId: string | null;
  volumeTitle: string;
  volumeOrderIndex: number | null;
  bookPosition: number;
};

type LoadedContentBatch = {
  chapterVersionByChapterId: Map<string, ChapterVersionRow>;
  scenesByChapterId: Map<string, SceneRow[]>;
  sceneVersionBySceneId: Map<string, SceneVersionRow>;
  latestSummaryByChapterId: Map<string, ChapterSummaryRow>;
};

type SortableReadinessIssue = {
  issue: ManuscriptReadinessIssue;
  kindGroup: number;
  chapterBookPosition: number;
  sceneOrderPosition: number;
  importance: number;
  payoffHintChapterOrder: number;
  originChapterOrder: number;
};

export function countManuscriptWords(content: string): number {
  return content.replace(/\s+/g, '').length;
}

function parseBooleanQuery(value: unknown, field: string, defaultValue: boolean): boolean {
  if (value === undefined) return defaultValue;
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  throw new BadRequestException(`${field} must be 'true' or 'false'`);
}

function parseOptionalIdQuery(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new BadRequestException(`${field} must be a string`);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseIntegerQuery(
  value: unknown,
  field: string,
  defaultValue: number,
  min: number,
  max: number,
): number {
  if (value === undefined) return defaultValue;
  let parsed: number;
  if (typeof value === 'number') {
    parsed = value;
  } else if (typeof value === 'string' && /^\d+$/.test(value)) {
    parsed = Number(value);
  } else {
    throw new BadRequestException(`${field} must be an integer between ${min} and ${max}`);
  }
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new BadRequestException(`${field} must be an integer between ${min} and ${max}`);
  }
  return parsed;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toMillis(value: Date | string): number {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

function asPlainObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function optionalNonEmptyString(obj: Record<string, unknown>, key: string): string | null {
  const value = obj[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function formatSceneLabel(scene: SceneRow): string {
  const trimmed = scene.title?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : `场景 ${scene.orderIndex + 1}`;
}

function resolveWritingReviewTargetId(draft: WritingReviewDraftRow): string | null {
  if (typeof draft.targetId === 'string' && draft.targetId.trim().length > 0) {
    return draft.targetId.trim();
  }
  const payload = asPlainObject(draft.payload);
  const metadata = asPlainObject(draft.generationMetadata);
  const targetKind = optionalNonEmptyString(metadata, 'targetKind') ?? optionalNonEmptyString(payload, 'targetKind');
  const sceneId = optionalNonEmptyString(metadata, 'sceneId') ?? optionalNonEmptyString(payload, 'sceneId');
  const chapterId = optionalNonEmptyString(metadata, 'chapterId') ?? optionalNonEmptyString(payload, 'chapterId');
  if (targetKind === 'scene') return sceneId;
  if (targetKind === 'chapter') return chapterId;
  return sceneId ?? chapterId;
}

function extractOpenReviewBlockers(draft: WritingReviewDraftRow): Array<{ id: string | null; title: string }> {
  const payload = asPlainObject(draft.payload);
  const rawIssues = payload.issues;
  if (!Array.isArray(rawIssues) || rawIssues.length === 0) return [];
  const metadata = asPlainObject(draft.generationMetadata);
  const itemStatuses = asPlainObject(metadata.itemStatuses);
  const openBlockers: Array<{ id: string | null; title: string }> = [];
  for (const raw of rawIssues) {
    const issue = asPlainObject(raw);
    if (issue.severity !== 'blocker') continue;
    const issueId = optionalNonEmptyString(issue, 'id');
    const status = issueId ? itemStatuses[issueId] : undefined;
    if (status === 'resolved' || status === 'ignored') continue;
    openBlockers.push({
      id: issueId,
      title: typeof issue.title === 'string' ? issue.title.trim() : '',
    });
  }
  return openBlockers;
}

@Injectable()
export class ManuscriptService {
  constructor(private readonly prisma: PrismaService) {}

  async getToc(projectId: string, query: ManuscriptTocQuery = {}): Promise<ManuscriptTocResponse> {
    const includeArchived = parseBooleanQuery(query.includeArchived, 'includeArchived', false);
    const project = await this.requireProject(projectId);
    const { volumes, chapters } = await this.loadVolumesAndChapters(projectId, includeArchived);
    const { orderedEntries, validVolumeById } = this.organizeBookOrder(volumes, chapters);
    const batch = await this.loadChapterContentBatch(projectId, orderedEntries.map((entry) => entry.chapter), {
      loadSummaries: true,
      loadScenes: true,
      loadSceneVersions: true,
    });

    const chaptersByVolumeKey = new Map<string, ManuscriptTocChapter[]>();
    let writtenChapters = 0;
    let assembledChapters = 0;
    let confirmedSummaryChapters = 0;
    let totalWordCount = 0;

    for (const entry of orderedEntries) {
      const evaluated = this.evaluateChapter(entry.chapter, batch, true);
      const tocChapter: ManuscriptTocChapter = {
        chapterId: entry.chapter.id,
        volumeId: entry.effectiveVolumeId,
        orderIndex: entry.chapter.orderIndex,
        title: entry.chapter.title,
        status: entry.chapter.status,
        currentVersionId: entry.chapter.currentVersionId,
        hasContent: evaluated.contentSource !== 'empty',
        contentSource: evaluated.contentSource,
        wordCount: evaluated.wordCount,
        sceneCount: evaluated.sceneCount,
        completedSceneCount: evaluated.completedSceneCount,
        hasConfirmedSummary: evaluated.hasConfirmedSummary,
        isSummaryStale: evaluated.isSummaryStale,
        needsAssembly: evaluated.needsAssembly,
        updatedAt: toIsoString(entry.chapter.updatedAt),
      };

      if (tocChapter.hasContent) writtenChapters += 1;
      if (tocChapter.contentSource === 'chapter_version') assembledChapters += 1;
      if (tocChapter.hasConfirmedSummary) confirmedSummaryChapters += 1;
      totalWordCount += tocChapter.wordCount;

      const volumeKey = entry.effectiveVolumeId ?? '__ungrouped__';
      const list = chaptersByVolumeKey.get(volumeKey) ?? [];
      list.push(tocChapter);
      chaptersByVolumeKey.set(volumeKey, list);
    }

    const tocVolumes: ManuscriptTocVolume[] = volumes.map((volume) => {
      const volumeChapters = chaptersByVolumeKey.get(volume.id) ?? [];
      return {
        volumeId: volume.id,
        title: volume.title,
        orderIndex: volume.orderIndex,
        chapterCount: volumeChapters.length,
        writtenChapterCount: volumeChapters.filter((ch) => ch.hasContent).length,
        wordCount: volumeChapters.reduce((sum, ch) => sum + ch.wordCount, 0),
        chapters: volumeChapters,
      };
    });

    const ungroupedChapters = chaptersByVolumeKey.get('__ungrouped__') ?? [];
    if (ungroupedChapters.length > 0) {
      tocVolumes.push({
        volumeId: null,
        title: UNGROUPED_VOLUME_TITLE,
        orderIndex: null,
        chapterCount: ungroupedChapters.length,
        writtenChapterCount: ungroupedChapters.filter((ch) => ch.hasContent).length,
        wordCount: ungroupedChapters.reduce((sum, ch) => sum + ch.wordCount, 0),
        chapters: ungroupedChapters,
      });
    }

    return {
      projectId: project.id,
      projectTitle: project.title,
      includeArchived,
      summary: {
        totalVolumes: validVolumeById.size,
        totalChapters: orderedEntries.length,
        writtenChapters,
        assembledChapters,
        confirmedSummaryChapters,
        totalWordCount,
      },
      volumes: tocVolumes,
    };
  }

  async readManuscript(projectId: string, query: ManuscriptReadQuery = {}): Promise<ManuscriptReadResponse> {
    const volumeId = parseOptionalIdQuery(query.volumeId, 'volumeId');
    const chapterId = parseOptionalIdQuery(query.chapterId, 'chapterId');
    const offset = parseIntegerQuery(query.offset, 'offset', DEFAULT_READ_OFFSET, 0, MAX_SAFE_OFFSET);
    const limit = parseIntegerQuery(query.limit, 'limit', DEFAULT_READ_LIMIT, MIN_READ_LIMIT, MAX_READ_LIMIT);
    const fallbackToScenes = parseBooleanQuery(query.fallbackToScenes, 'fallbackToScenes', true);
    const includeArchived = parseBooleanQuery(query.includeArchived, 'includeArchived', false);

    const project = await this.requireProject(projectId);
    const { volumes, chapters } = await this.loadVolumesAndChapters(projectId, includeArchived);
    const { orderedEntries, validVolumeById } = this.organizeBookOrder(volumes, chapters);

    if (volumeId && !validVolumeById.has(volumeId)) {
      throw new NotFoundException(`Volume ${volumeId} not found`);
    }

    if (chapterId && !chapters.some((ch) => ch.id === chapterId)) {
      if (includeArchived) {
        throw new NotFoundException(`Chapter ${chapterId} not found`);
      }
      const archivedOrExisting = await this.prisma.chapter.findFirst({
        where: { id: chapterId, projectId, deletedAt: null },
        select: { id: true },
      });
      if (!archivedOrExisting) {
        throw new NotFoundException(`Chapter ${chapterId} not found`);
      }
    }

    const filteredEntries = orderedEntries.filter((entry) => {
      if (volumeId && entry.effectiveVolumeId !== volumeId) return false;
      if (chapterId && entry.chapter.id !== chapterId) return false;
      return true;
    });

    const batch = await this.loadChapterContentBatch(projectId, filteredEntries.map((entry) => entry.chapter), {
      loadSummaries: false,
      loadScenes: true,
      loadSceneVersions: fallbackToScenes,
    });

    let totalWordCount = 0;
    const evaluatedAll = filteredEntries.map((entry) => {
      const evaluated = this.evaluateChapter(entry.chapter, batch, fallbackToScenes);
      totalWordCount += evaluated.wordCount;
      return { entry, evaluated };
    });

    const totalChapters = evaluatedAll.length;
    const pageItems = evaluatedAll.slice(offset, offset + limit);
    const hasMore = offset + pageItems.length < totalChapters;

    const readVolumes: ManuscriptReadVolume[] = [];
    const volumeIndexMap = new Map<string, number>();

    for (const { entry, evaluated } of pageItems) {
      const readChapter: ManuscriptReadChapter = {
        chapterId: entry.chapter.id,
        volumeId: entry.effectiveVolumeId,
        orderIndex: entry.chapter.orderIndex,
        title: entry.chapter.title,
        status: entry.chapter.status,
        currentVersionId: entry.chapter.currentVersionId,
        contentSource: evaluated.contentSource,
        content: evaluated.content,
        wordCount: evaluated.wordCount,
        sceneCount: evaluated.sceneCount,
        usedSceneIds: evaluated.usedSceneIds,
        updatedAt: toIsoString(entry.chapter.updatedAt),
      };

      const volumeKey = entry.effectiveVolumeId ?? '__ungrouped__';
      let bucketIdx = volumeIndexMap.get(volumeKey);
      if (bucketIdx === undefined) {
        bucketIdx = readVolumes.length;
        volumeIndexMap.set(volumeKey, bucketIdx);
        readVolumes.push({
          volumeId: entry.effectiveVolumeId,
          title: entry.volumeTitle,
          orderIndex: entry.volumeOrderIndex,
          wordCount: 0,
          chapters: [],
        });
      }
      readVolumes[bucketIdx].chapters.push(readChapter);
      readVolumes[bucketIdx].wordCount += readChapter.wordCount;
    }

    return {
      projectId: project.id,
      projectTitle: project.title,
      totalChapters,
      totalWordCount,
      offset,
      limit,
      hasMore,
      volumes: readVolumes,
    };
  }

  async getReadiness(projectId: string, query: ManuscriptReadinessQuery = {}): Promise<ManuscriptReadinessResponse> {
    const includeArchived = parseBooleanQuery(query.includeArchived, 'includeArchived', false);
    const project = await this.requireProject(projectId);

    const [{ volumes, chapters }, reviewDrafts, highPriorityThreads] = await Promise.all([
      this.loadVolumesAndChapters(projectId, includeArchived),
      this.prisma.generatedDraft.findMany({
        where: { projectId, targetType: 'writing_review', deletedAt: null },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          targetId: true,
          payload: true,
          generationMetadata: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      this.prisma.memoryEntry.findMany({
        where: {
          projectId,
          type: MemoryEntryType.thread,
          status: MemoryEntryStatus.active,
          importance: { gte: HIGH_PRIORITY_THREAD_IMPORTANCE },
          deletedAt: null,
        },
        orderBy: [
          { importance: 'desc' },
          { payoffHintChapterOrder: { sort: 'asc', nulls: 'last' } },
          { createdAt: 'asc' },
          { id: 'asc' },
        ],
        select: {
          id: true,
          title: true,
          importance: true,
          originChapterId: true,
          originChapterOrder: true,
          payoffHintChapterOrder: true,
        },
      }),
    ]);

    const { orderedEntries } = this.organizeBookOrder(volumes, chapters);
    const entryByChapterId = new Map<string, OrderedChapterEntry>(
      orderedEntries.map((entry) => [entry.chapter.id, entry]),
    );

    const batch = await this.loadChapterContentBatch(projectId, orderedEntries.map((entry) => entry.chapter), {
      loadSummaries: true,
      loadScenes: true,
      loadSceneVersions: true,
    });

    const latestReviewDraftByTargetId = new Map<string, WritingReviewDraftRow>();
    for (const draft of reviewDrafts) {
      const targetId = resolveWritingReviewTargetId(draft);
      if (targetId && !latestReviewDraftByTargetId.has(targetId)) {
        latestReviewDraftByTargetId.set(targetId, draft);
      }
    }

    const sortableIssues: SortableReadinessIssue[] = [];
    let writtenChapters = 0;
    let totalWordCount = 0;

    for (const entry of orderedEntries) {
      const { chapter, effectiveVolumeId, bookPosition } = entry;
      const evaluated = this.evaluateChapter(chapter, batch, true);
      if (evaluated.contentSource !== 'empty') writtenChapters += 1;
      totalWordCount += evaluated.wordCount;

      if (evaluated.contentSource === 'empty') {
        sortableIssues.push({
          issue: {
            type: 'empty_chapter',
            severity: 'blocker',
            targetType: 'chapter',
            targetId: chapter.id,
            volumeId: effectiveVolumeId,
            chapterId: chapter.id,
            chapterOrderIndex: chapter.orderIndex,
            chapterTitle: chapter.title,
            sceneId: null,
            title: '章节尚无正文',
            message: `章节「${chapter.title}」既无当前章节正文，也无可用场景正文。`,
          },
          kindGroup: 0,
          chapterBookPosition: bookPosition,
          sceneOrderPosition: -1,
          importance: 0,
          payoffHintChapterOrder: Number.MAX_SAFE_INTEGER,
          originChapterOrder: chapter.orderIndex,
        });
      }

      if (evaluated.contentSource === 'scenes_fallback') {
        sortableIssues.push({
          issue: {
            type: 'unassembled_chapter',
            severity: 'warning',
            targetType: 'chapter',
            targetId: chapter.id,
            volumeId: effectiveVolumeId,
            chapterId: chapter.id,
            chapterOrderIndex: chapter.orderIndex,
            chapterTitle: chapter.title,
            sceneId: null,
            title: '章节尚未拼装正文',
            message: `章节「${chapter.title}」已有 ${evaluated.completedSceneCount}/${evaluated.sceneCount} 个含正文场景，但尚未拼装为当前章节版本。`,
            detail: {
              sceneCount: evaluated.sceneCount,
              completedSceneCount: evaluated.completedSceneCount,
            },
          },
          kindGroup: 0,
          chapterBookPosition: bookPosition,
          sceneOrderPosition: -1,
          importance: 0,
          payoffHintChapterOrder: Number.MAX_SAFE_INTEGER,
          originChapterOrder: chapter.orderIndex,
        });
      }

      if (evaluated.hasStaleAssembly) {
        sortableIssues.push({
          issue: {
            type: 'stale_assembly',
            severity: 'warning',
            targetType: 'chapter',
            targetId: chapter.id,
            volumeId: effectiveVolumeId,
            chapterId: chapter.id,
            chapterOrderIndex: chapter.orderIndex,
            chapterTitle: chapter.title,
            sceneId: null,
            title: '章节拼装版本已过期',
            message: `章节「${chapter.title}」内有 ${evaluated.newerSceneIds.length} 个场景的当前正文晚于章节当前版本，建议重新拼装。`,
            detail: {
              newerSceneCount: evaluated.newerSceneIds.length,
              newerSceneIds: evaluated.newerSceneIds,
            },
          },
          kindGroup: 0,
          chapterBookPosition: bookPosition,
          sceneOrderPosition: -1,
          importance: 0,
          payoffHintChapterOrder: Number.MAX_SAFE_INTEGER,
          originChapterOrder: chapter.orderIndex,
        });
      }

      if (evaluated.missingScenes.length > 0) {
        const missingSceneNames = evaluated.missingScenes.map((scene) => formatSceneLabel(scene));
        sortableIssues.push({
          issue: {
            type: 'missing_scene_content',
            severity: 'warning',
            targetType: 'chapter',
            targetId: chapter.id,
            volumeId: effectiveVolumeId,
            chapterId: chapter.id,
            chapterOrderIndex: chapter.orderIndex,
            chapterTitle: chapter.title,
            sceneId: null,
            title: '章节存在缺失正文的场景',
            message: `章节「${chapter.title}」有 ${evaluated.missingScenes.length} 个场景尚无有效正文：${missingSceneNames.join('、')}。`,
            detail: {
              missingSceneCount: evaluated.missingScenes.length,
              missingSceneIds: evaluated.missingScenes.map((scene) => scene.id),
              missingSceneNames,
            },
          },
          kindGroup: 0,
          chapterBookPosition: bookPosition,
          sceneOrderPosition: -1,
          importance: 0,
          payoffHintChapterOrder: Number.MAX_SAFE_INTEGER,
          originChapterOrder: chapter.orderIndex,
        });
      }

      if (evaluated.contentSource !== 'empty' && !evaluated.hasConfirmedSummary) {
        sortableIssues.push({
          issue: {
            type: 'missing_chapter_summary',
            severity: 'info',
            targetType: 'chapter',
            targetId: chapter.id,
            volumeId: effectiveVolumeId,
            chapterId: chapter.id,
            chapterOrderIndex: chapter.orderIndex,
            chapterTitle: chapter.title,
            sceneId: null,
            title: '章节缺少已确认摘要',
            message: `章节「${chapter.title}」已有正文，但尚未确认章节摘要。`,
          },
          kindGroup: 0,
          chapterBookPosition: bookPosition,
          sceneOrderPosition: -1,
          importance: 0,
          payoffHintChapterOrder: Number.MAX_SAFE_INTEGER,
          originChapterOrder: chapter.orderIndex,
        });
      }

      if (evaluated.hasConfirmedSummary && evaluated.isSummaryStale) {
        sortableIssues.push({
          issue: {
            type: 'stale_chapter_summary',
            severity: 'warning',
            targetType: 'chapter',
            targetId: chapter.id,
            volumeId: effectiveVolumeId,
            chapterId: chapter.id,
            chapterOrderIndex: chapter.orderIndex,
            chapterTitle: chapter.title,
            sceneId: null,
            title: '章节已确认摘要已过期',
            message: `章节「${chapter.title}」的已确认摘要与当前激活章节版本不一致或已落后，建议更新确认。`,
            detail: {
              summaryId: evaluated.latestSummaryId,
              currentChapterVersionId: chapter.currentVersionId,
            },
          },
          kindGroup: 0,
          chapterBookPosition: bookPosition,
          sceneOrderPosition: -1,
          importance: 0,
          payoffHintChapterOrder: Number.MAX_SAFE_INTEGER,
          originChapterOrder: chapter.orderIndex,
        });
      }

      const chapterReviewDraft = latestReviewDraftByTargetId.get(chapter.id);
      if (chapterReviewDraft) {
        const openBlockers = extractOpenReviewBlockers(chapterReviewDraft);
        if (openBlockers.length > 0) {
          sortableIssues.push({
            issue: {
              type: 'open_review_blockers',
              severity: 'blocker',
              targetType: 'chapter',
              targetId: chapter.id,
              volumeId: effectiveVolumeId,
              chapterId: chapter.id,
              chapterOrderIndex: chapter.orderIndex,
              chapterTitle: chapter.title,
              sceneId: null,
              title: '章节审稿存在未处理阻塞项',
              message: `章节「${chapter.title}」最新审稿报告仍有 ${openBlockers.length} 项未处理的阻塞级问题。`,
              detail: {
                draftId: chapterReviewDraft.id,
                openBlockerCount: openBlockers.length,
                issueIds: openBlockers.map((item) => item.id).filter((id): id is string => Boolean(id)),
              },
            },
            kindGroup: 0,
            chapterBookPosition: bookPosition,
            sceneOrderPosition: -1,
            importance: 0,
            payoffHintChapterOrder: Number.MAX_SAFE_INTEGER,
            originChapterOrder: chapter.orderIndex,
          });
        }
      }

      const chapterScenes = batch.scenesByChapterId.get(chapter.id) ?? [];
      chapterScenes.forEach((scene, sceneIndex) => {
        const sceneReviewDraft = latestReviewDraftByTargetId.get(scene.id);
        if (!sceneReviewDraft) return;
        const openBlockers = extractOpenReviewBlockers(sceneReviewDraft);
        if (openBlockers.length === 0) return;
        const sceneLabel = formatSceneLabel(scene);
        sortableIssues.push({
          issue: {
            type: 'open_review_blockers',
            severity: 'blocker',
            targetType: 'scene',
            targetId: scene.id,
            volumeId: effectiveVolumeId,
            chapterId: chapter.id,
            chapterOrderIndex: chapter.orderIndex,
            chapterTitle: chapter.title,
            sceneId: scene.id,
            title: '场景审稿存在未处理阻塞项',
            message: `章节「${chapter.title}」场景「${sceneLabel}」最新审稿报告仍有 ${openBlockers.length} 项未处理的阻塞级问题。`,
            detail: {
              draftId: sceneReviewDraft.id,
              sceneTitle: sceneLabel,
              openBlockerCount: openBlockers.length,
              issueIds: openBlockers.map((item) => item.id).filter((id): id is string => Boolean(id)),
            },
          },
          kindGroup: 0,
          chapterBookPosition: bookPosition,
          sceneOrderPosition: sceneIndex,
          importance: 0,
          payoffHintChapterOrder: Number.MAX_SAFE_INTEGER,
          originChapterOrder: chapter.orderIndex,
        });
      });
    }

    for (const thread of highPriorityThreads) {
      const originEntry = thread.originChapterId ? entryByChapterId.get(thread.originChapterId) : undefined;
      const payoffHintText = thread.payoffHintChapterOrder !== null
        ? `计划收束章序：${thread.payoffHintChapterOrder}。`
        : '';
      sortableIssues.push({
        issue: {
          type: 'unclosed_high_priority_threads',
          severity: 'info',
          targetType: 'memory',
          targetId: thread.id,
          volumeId: originEntry?.effectiveVolumeId ?? null,
          chapterId: thread.originChapterId ?? null,
          chapterOrderIndex: thread.originChapterOrder ?? originEntry?.chapter.orderIndex ?? null,
          chapterTitle: originEntry?.chapter.title ?? null,
          sceneId: null,
          title: `高优伏笔尚未收束：${thread.title}`,
          message: `高优伏笔「${thread.title}」（重要度 ${thread.importance}）当前仍处于激活状态，尚未收束。${payoffHintText}`,
          detail: {
            importance: thread.importance,
            payoffHintChapterOrder: thread.payoffHintChapterOrder ?? null,
          },
        },
        kindGroup: 1,
        chapterBookPosition: Number.MAX_SAFE_INTEGER,
        sceneOrderPosition: Number.MAX_SAFE_INTEGER,
        importance: thread.importance,
        payoffHintChapterOrder: thread.payoffHintChapterOrder ?? Number.MAX_SAFE_INTEGER,
        originChapterOrder: thread.originChapterOrder ?? Number.MAX_SAFE_INTEGER,
      });
    }

    sortableIssues.sort((a, b) => {
      const severityDiff = SEVERITY_RANK[a.issue.severity] - SEVERITY_RANK[b.issue.severity];
      if (severityDiff !== 0) return severityDiff;
      if (a.kindGroup !== b.kindGroup) return a.kindGroup - b.kindGroup;
      if (a.kindGroup === 0) {
        if (a.chapterBookPosition !== b.chapterBookPosition) return a.chapterBookPosition - b.chapterBookPosition;
        if (a.sceneOrderPosition !== b.sceneOrderPosition) return a.sceneOrderPosition - b.sceneOrderPosition;
        const typeDiff = ISSUE_TYPE_RANK[a.issue.type] - ISSUE_TYPE_RANK[b.issue.type];
        if (typeDiff !== 0) return typeDiff;
        return a.issue.targetId.localeCompare(b.issue.targetId);
      }
      if (a.importance !== b.importance) return b.importance - a.importance;
      if (a.payoffHintChapterOrder !== b.payoffHintChapterOrder) {
        return a.payoffHintChapterOrder - b.payoffHintChapterOrder;
      }
      if (a.originChapterOrder !== b.originChapterOrder) return a.originChapterOrder - b.originChapterOrder;
      return a.issue.targetId.localeCompare(b.issue.targetId);
    });

    const issues = sortableIssues.map((item) => item.issue);
    const blockerCount = issues.filter((item) => item.severity === 'blocker').length;
    const warningCount = issues.filter((item) => item.severity === 'warning').length;
    const infoCount = issues.filter((item) => item.severity === 'info').length;

    return {
      projectId: project.id,
      projectTitle: project.title,
      includeArchived,
      summary: {
        totalChapters: orderedEntries.length,
        writtenChapters,
        totalWordCount,
        blockerCount,
        warningCount,
        infoCount,
        readyForPublication: blockerCount === 0 && writtenChapters > 0,
      },
      issues,
    };
  }

  private async requireProject(projectId: string): Promise<{ id: string; title: string }> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true, title: true },
    });
    if (!project) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }
    return project;
  }

  private async loadVolumesAndChapters(
    projectId: string,
    includeArchived: boolean,
  ): Promise<{ volumes: VolumeRow[]; chapters: ChapterRow[] }> {
    const [volumes, chapters] = await Promise.all([
      this.prisma.volume.findMany({
        where: { projectId, deletedAt: null },
        orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, title: true, orderIndex: true },
      }),
      this.prisma.chapter.findMany({
        where: {
          projectId,
          deletedAt: null,
          ...(includeArchived ? {} : { status: { not: ChapterStatus.archived } }),
        },
        orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          volumeId: true,
          title: true,
          orderIndex: true,
          status: true,
          currentVersionId: true,
          updatedAt: true,
        },
      }),
    ]);
    return { volumes, chapters };
  }

  private organizeBookOrder(volumes: VolumeRow[], chapters: ChapterRow[]): {
    orderedEntries: OrderedChapterEntry[];
    validVolumeById: Map<string, VolumeRow>;
  } {
    const validVolumeById = new Map<string, VolumeRow>(volumes.map((volume) => [volume.id, volume]));
    const chaptersByVolumeId = new Map<string, ChapterRow[]>();
    const ungrouped: ChapterRow[] = [];

    for (const chapter of chapters) {
      if (chapter.volumeId && validVolumeById.has(chapter.volumeId)) {
        const list = chaptersByVolumeId.get(chapter.volumeId) ?? [];
        list.push(chapter);
        chaptersByVolumeId.set(chapter.volumeId, list);
      } else {
        ungrouped.push(chapter);
      }
    }

    const orderedEntries: OrderedChapterEntry[] = [];
    for (const volume of volumes) {
      for (const chapter of chaptersByVolumeId.get(volume.id) ?? []) {
        orderedEntries.push({
          chapter,
          effectiveVolumeId: volume.id,
          volumeTitle: volume.title,
          volumeOrderIndex: volume.orderIndex,
          bookPosition: orderedEntries.length,
        });
      }
    }
    for (const chapter of ungrouped) {
      orderedEntries.push({
        chapter,
        effectiveVolumeId: null,
        volumeTitle: UNGROUPED_VOLUME_TITLE,
        volumeOrderIndex: null,
        bookPosition: orderedEntries.length,
      });
    }

    return { orderedEntries, validVolumeById };
  }

  private async loadChapterContentBatch(
    projectId: string,
    chapters: ChapterRow[],
    options: { loadSummaries: boolean; loadScenes: boolean; loadSceneVersions: boolean },
  ): Promise<LoadedContentBatch> {
    const chapterVersionByChapterId = new Map<string, ChapterVersionRow>();
    const scenesByChapterId = new Map<string, SceneRow[]>();
    const sceneVersionBySceneId = new Map<string, SceneVersionRow>();
    const latestSummaryByChapterId = new Map<string, ChapterSummaryRow>();

    if (chapters.length === 0) {
      return { chapterVersionByChapterId, scenesByChapterId, sceneVersionBySceneId, latestSummaryByChapterId };
    }

    const chapterIds = chapters.map((chapter) => chapter.id);
    const currentVersionIdByChapterId = new Map<string, string>();
    const chapterVersionIds: string[] = [];
    for (const chapter of chapters) {
      if (chapter.currentVersionId) {
        currentVersionIdByChapterId.set(chapter.id, chapter.currentVersionId);
        chapterVersionIds.push(chapter.currentVersionId);
      }
    }
    const uniqueChapterVersionIds = [...new Set(chapterVersionIds)];

    const [chapterVersions, scenes, summaries] = await Promise.all([
      uniqueChapterVersionIds.length > 0
        ? this.prisma.chapterVersion.findMany({
            where: { id: { in: uniqueChapterVersionIds }, chapterId: { in: chapterIds } },
            select: { id: true, chapterId: true, content: true, createdAt: true, updatedAt: true },
          })
        : Promise.resolve<ChapterVersionRow[]>([]),
      options.loadScenes
        ? this.prisma.scene.findMany({
            where: { projectId, chapterId: { in: chapterIds }, deletedAt: null },
            orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
            select: { id: true, chapterId: true, title: true, orderIndex: true, currentVersionId: true },
          })
        : Promise.resolve<SceneRow[]>([]),
      options.loadSummaries
        ? this.prisma.chapterSummary.findMany({
            where: {
              projectId,
              chapterId: { in: chapterIds },
              canonStatus: CanonStatus.confirmed,
              deletedAt: null,
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { id: true, chapterId: true, chapterVersionId: true, createdAt: true, updatedAt: true },
          })
        : Promise.resolve<ChapterSummaryRow[]>([]),
    ]);

    for (const version of chapterVersions) {
      if (currentVersionIdByChapterId.get(version.chapterId) === version.id) {
        chapterVersionByChapterId.set(version.chapterId, version);
      }
    }

    const sceneById = new Map<string, SceneRow>();
    const sceneVersionIds: string[] = [];
    for (const scene of scenes) {
      sceneById.set(scene.id, scene);
      const list = scenesByChapterId.get(scene.chapterId) ?? [];
      list.push(scene);
      scenesByChapterId.set(scene.chapterId, list);
      if (scene.currentVersionId) {
        sceneVersionIds.push(scene.currentVersionId);
      }
    }

    for (const summary of summaries) {
      if (!latestSummaryByChapterId.has(summary.chapterId)) {
        latestSummaryByChapterId.set(summary.chapterId, summary);
      }
    }

    if (options.loadSceneVersions && sceneVersionIds.length > 0) {
      const uniqueSceneVersionIds = [...new Set(sceneVersionIds)];
      const sceneVersions = await this.prisma.sceneVersion.findMany({
        where: { projectId, id: { in: uniqueSceneVersionIds }, deletedAt: null },
        select: { id: true, chapterId: true, sceneId: true, content: true, createdAt: true, updatedAt: true },
      });
      for (const version of sceneVersions) {
        const scene = sceneById.get(version.sceneId);
        if (scene && scene.currentVersionId === version.id && scene.chapterId === version.chapterId) {
          sceneVersionBySceneId.set(scene.id, version);
        }
      }
    }

    return { chapterVersionByChapterId, scenesByChapterId, sceneVersionBySceneId, latestSummaryByChapterId };
  }

  private evaluateChapter(
    chapter: ChapterRow,
    batch: LoadedContentBatch,
    allowSceneFallback: boolean,
  ): {
    contentSource: ManuscriptContentSource;
    content: string;
    wordCount: number;
    sceneCount: number;
    completedSceneCount: number;
    usedSceneIds: string[];
    hasConfirmedSummary: boolean;
    latestSummaryId: string | null;
    isSummaryStale: boolean;
    needsAssembly: boolean;
    hasStaleAssembly: boolean;
    newerSceneIds: string[];
    missingScenes: SceneRow[];
  } {
    const currentChapterVersion = batch.chapterVersionByChapterId.get(chapter.id) ?? null;
    const chapterWordCount = currentChapterVersion ? countManuscriptWords(currentChapterVersion.content) : 0;
    const hasChapterContent = chapterWordCount > 0;

    const scenes = batch.scenesByChapterId.get(chapter.id) ?? [];
    const validSceneContents: Array<{ scene: SceneRow; version: SceneVersionRow; wordCount: number }> = [];
    const missingScenes: SceneRow[] = [];
    const newerSceneIds: string[] = [];
    const chapterVersionCreatedAtMs = currentChapterVersion ? toMillis(currentChapterVersion.createdAt) : NaN;

    for (const scene of scenes) {
      const sceneVersion = batch.sceneVersionBySceneId.get(scene.id) ?? null;
      if (
        hasChapterContent
        && sceneVersion
        && Number.isFinite(chapterVersionCreatedAtMs)
        && toMillis(sceneVersion.createdAt) > chapterVersionCreatedAtMs
      ) {
        newerSceneIds.push(scene.id);
      }
      const words = sceneVersion ? countManuscriptWords(sceneVersion.content) : 0;
      if (sceneVersion && words > 0) {
        validSceneContents.push({ scene, version: sceneVersion, wordCount: words });
      } else {
        missingScenes.push(scene);
      }
    }

    let contentSource: ManuscriptContentSource = 'empty';
    let content = '';
    let wordCount = 0;
    let usedSceneIds: string[] = [];

    if (hasChapterContent && currentChapterVersion) {
      contentSource = 'chapter_version';
      content = currentChapterVersion.content;
      wordCount = chapterWordCount;
    } else if (allowSceneFallback && validSceneContents.length > 0) {
      contentSource = 'scenes_fallback';
      content = validSceneContents.map((item) => item.version.content).join('\n\n');
      wordCount = validSceneContents.reduce((sum, item) => sum + item.wordCount, 0);
      usedSceneIds = validSceneContents.map((item) => item.scene.id);
    }

    const latestSummary = batch.latestSummaryByChapterId.get(chapter.id) ?? null;
    const hasConfirmedSummary = latestSummary !== null;
    const isSummaryStale = hasConfirmedSummary && currentChapterVersion !== null
      ? isDerivedRecordStale(
          { versionId: latestSummary.chapterVersionId, updatedAt: latestSummary.updatedAt },
          { id: currentChapterVersion.id, createdAt: currentChapterVersion.createdAt },
        )
      : false;

    const hasStaleAssembly = contentSource === 'chapter_version' && newerSceneIds.length > 0;
    const needsAssembly = contentSource === 'scenes_fallback' || hasStaleAssembly;

    return {
      contentSource,
      content,
      wordCount,
      sceneCount: scenes.length,
      completedSceneCount: validSceneContents.length,
      usedSceneIds,
      hasConfirmedSummary,
      latestSummaryId: latestSummary?.id ?? null,
      isSummaryStale,
      needsAssembly,
      hasStaleAssembly,
      newerSceneIds,
      missingScenes,
    };
  }
}
