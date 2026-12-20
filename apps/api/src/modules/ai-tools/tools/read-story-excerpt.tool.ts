import { Injectable } from '@nestjs/common';
import type { AiToolSourceRef } from '@ai-novel/shared-types';
import { AI_TOOL_ERROR_CODES, createAiToolError, formatAiToolErrorForModel } from '../../../common/errors/ai-tool-error';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import {
  compactText,
  formatAlreadyPushedPointer,
  formatBulletSection,
  formatEntityAnchor,
  joinBriefSections,
  sliceUtf16Safe,
} from '../tool-brief-formatter';
import type { AiToolDefinition, AiToolResult, ToolExecutionContext } from '../tool.types';

export interface ReadStoryExcerptInput {
  chapterId?: string;
  sceneId?: string;
  mode: 'summary' | 'tail' | 'range';
  offset?: number;
  maxChars?: number;
}

const DEFAULT_EXCERPT_MAX_CHARS = 3500;
const HARD_EXCERPT_MAX_CHARS = 6000;

@Injectable()
export class ReadStoryExcerptTool {
  constructor(private readonly prisma: PrismaService) {}

  toDefinition(): AiToolDefinition<ReadStoryExcerptInput> {
    return {
      name: 'read_story_excerpt',
      kind: 'read',
      description:
        '按章节或场景读取摘要(summary)、正文结尾片段(tail)或指定偏移区段(range)。支持一次读取 3500~6000 字整章正文或按 offset 分页读取；chapterId 与 sceneId 至少提供一个。会自动拦截晚于当前章序的未来章节以防剧透。',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          chapterId: {
            type: 'string',
            minLength: 1,
            maxLength: 80,
            description: '目标章节 ID（与 sceneId 二选一；若同时传 sceneId 则以场景为主）。',
          },
          sceneId: {
            type: 'string',
            minLength: 1,
            maxLength: 80,
            description: '目标场景 ID。',
          },
          mode: {
            type: 'string',
            enum: ['summary', 'tail', 'range'],
            description: '读取模式：summary=已确认/最新摘要与交接；tail=正文末尾片段；range=从 offset 开始的正文区段。',
          },
          offset: {
            type: 'integer',
            minimum: 0,
            maximum: 500000,
            description: 'range 模式下的起始字符偏移量（默认 0）。',
          },
          maxChars: {
            type: 'integer',
            minimum: 100,
            maximum: HARD_EXCERPT_MAX_CHARS,
            description: `单次最多读取字符数（100..${HARD_EXCERPT_MAX_CHARS}，默认 ${DEFAULT_EXCERPT_MAX_CHARS}）。`,
          },
        },
        required: ['mode'],
      },
      budget: {
        defaultMaxChars: DEFAULT_EXCERPT_MAX_CHARS,
        hardMaxChars: HARD_EXCERPT_MAX_CHARS,
        maxCallsPerRun: 4,
      },
      guardrails: {
        enforceChapterOrder: true,
      },
      describeCall: (input) => {
        const target = input.sceneId ? `场景#${input.sceneId}` : `章节#${input.chapterId ?? '?'}`;
        const modeLabel = input.mode === 'summary' ? '摘要' : input.mode === 'tail' ? '末尾正文' : `区段正文(offset=${input.offset ?? 0})`;
        return `阅读${target}${modeLabel}`;
      },
      execute: (ctx, input) => this.execute(ctx, input),
    };
  }

  private async execute(ctx: ToolExecutionContext, input: ReadStoryExcerptInput): Promise<AiToolResult> {
    const sceneId = input.sceneId?.trim();
    const chapterId = input.chapterId?.trim();

    if (!sceneId && !chapterId) {
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.VALIDATION_FAILED,
        message: '参数 chapterId 和 sceneId 至少需要提供一个。',
        retryable: true,
        fields: ['chapterId', 'sceneId'],
        action: '请先调用 get_project_bible(section="toc") 或 search_story 获取目标章节或场景 ID，再调用 read_story_excerpt。',
      });
      return { ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error };
    }

    if (sceneId) {
      return this.readScene(ctx, sceneId, input);
    }
    return this.readChapter(ctx, chapterId!, input);
  }

  private checkChapterOrderGuard(ctx: ToolExecutionContext, chapterOrder: number, title: string): AiToolResult | null {
    if (ctx.asOfChapterOrder !== undefined && chapterOrder > ctx.asOfChapterOrder) {
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.CHAPTER_SPOILER_BLOCKED,
        message: `目标章节「第${chapterOrder + 1}章 ${title}」位于当前章序（第${ctx.asOfChapterOrder + 1}章）之后，已按防剧透护栏拦截。`,
        retryable: false,
        fields: ['chapterId'],
        action: `仅可读取第 1~${ctx.asOfChapterOrder + 1} 章的内容；请改查当前章及更早章节。`,
      });
      return { ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error };
    }
    return null;
  }

  private async readScene(
    ctx: ToolExecutionContext,
    sceneId: string,
    input: ReadStoryExcerptInput,
  ): Promise<AiToolResult> {
    const scene = await this.prisma.scene.findFirst({
      where: { id: sceneId, projectId: ctx.projectId, deletedAt: null },
      include: {
        chapter: { select: { id: true, title: true, orderIndex: true, deletedAt: true } },
      },
    });

    if (!scene || !scene.chapter || scene.chapter.deletedAt) {
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.ENTITY_NOT_FOUND,
        message: `未找到指定场景（sceneId=${sceneId}）。`,
        retryable: true,
        fields: ['sceneId'],
        action: '请核对 sceneId 或改传 chapterId 查询整章内容。',
      });
      return { ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error };
    }

    const blocked = this.checkChapterOrderGuard(ctx, scene.chapter.orderIndex, scene.chapter.title);
    if (blocked) return blocked;

    const sceneLabel = scene.title?.trim() || `场景 ${scene.orderIndex + 1}`;
    const sceneAnchor = formatEntityAnchor('scene', sceneLabel, scene.id);
    const chapterAnchor = formatEntityAnchor('chapter', `第${scene.chapter.orderIndex + 1}章 ${scene.chapter.title}`, scene.chapter.id);

    if (input.mode === 'summary') {
      const [summary, handoff] = await Promise.all([
        this.prisma.sceneSummary.findFirst({
          where: { projectId: ctx.projectId, sceneId: scene.id, deletedAt: null },
          orderBy: [{ canonStatus: 'asc' }, { updatedAt: 'desc' }],
        }),
        this.prisma.sceneHandoff.findFirst({
          where: { projectId: ctx.projectId, sceneId: scene.id, deletedAt: null },
          orderBy: [{ canonStatus: 'asc' }, { updatedAt: 'desc' }],
        }),
      ]);

      // Prefer confirmed over draft explicitly
      const confirmedSummary = await this.prisma.sceneSummary.findFirst({
        where: { projectId: ctx.projectId, sceneId: scene.id, canonStatus: 'confirmed', deletedAt: null },
        orderBy: [{ updatedAt: 'desc' }],
      });
      const chosenSummary = confirmedSummary ?? summary;

      if (chosenSummary && ctx.alreadyPushedRefs.has(`scene_summary:${chosenSummary.id}`)) {
        return {
          ok: true,
          cached: true,
          content: formatAlreadyPushedPointer({ type: 'scene_summary', id: chosenSummary.id, label: `${sceneLabel}摘要` }),
          sourceRefs: [{ type: 'scene_summary', id: chosenSummary.id, label: `${sceneLabel}摘要` }],
        };
      }

      const sections: string[] = [];
      const refs: AiToolSourceRef[] = [{ type: 'scene', id: scene.id, label: sceneLabel }];
      if (chosenSummary) {
        refs.push({ type: 'scene_summary', id: chosenSummary.id, label: `${sceneLabel}摘要` });
        sections.push(formatBulletSection(`${chapterAnchor} · ${sceneAnchor} 场景摘要`, [
          `状态：${chosenSummary.canonStatus === 'confirmed' ? '已确认' : '草稿'}`,
          `摘要：${compactText(chosenSummary.summary, 1800)}`,
        ]));
      }
      if (handoff) {
        refs.push({ type: 'scene_handoff', id: handoff.id, label: `${sceneLabel}交接` });
        const handoffLines = [
          Array.isArray(handoff.actualChanges) && handoff.actualChanges.length > 0
            ? `实际变化：${handoff.actualChanges.map(String).join('；')}`
            : '',
          Array.isArray(handoff.openQuestions) && handoff.openQuestions.length > 0
            ? `未解悬念：${handoff.openQuestions.map(String).join('；')}`
            : '',
          Array.isArray(handoff.nextSceneMust) && handoff.nextSceneMust.length > 0
            ? `下场必接：${handoff.nextSceneMust.map(String).join('；')}`
            : '',
        ].filter(Boolean);
        if (handoffLines.length > 0) {
          sections.push(formatBulletSection('场景交接要点', handoffLines));
        }
      }

      if (sections.length === 0) {
        return {
          ok: true,
          content: `${chapterAnchor} · ${sceneAnchor} 暂无已生成摘要。若该场景已有正文，可改用 mode="tail" 或 mode="range" 读取正文。`,
          sourceRefs: refs,
        };
      }
      return { ok: true, content: joinBriefSections(sections), sourceRefs: refs };
    }

    // tail or range mode: load current or latest scene version
    const version = scene.currentVersionId
      ? await this.prisma.sceneVersion.findFirst({
          where: { id: scene.currentVersionId, projectId: ctx.projectId, deletedAt: null },
        })
      : await this.prisma.sceneVersion.findFirst({
          where: { sceneId: scene.id, projectId: ctx.projectId, deletedAt: null },
          orderBy: [{ createdAt: 'desc' }],
        });

    if (!version || !version.content.trim()) {
      return {
        ok: true,
        content: `${chapterAnchor} · ${sceneAnchor} 尚未撰写正文。`,
        sourceRefs: [{ type: 'scene', id: scene.id, label: sceneLabel }],
      };
    }

    return this.sliceProseContent(
      version.content,
      input,
      `${chapterAnchor} · ${sceneAnchor}`,
      [{ type: 'scene_version', id: version.id, label: `${sceneLabel}正文` }],
    );
  }

  private async readChapter(
    ctx: ToolExecutionContext,
    chapterId: string,
    input: ReadStoryExcerptInput,
  ): Promise<AiToolResult> {
    const chapter = await this.prisma.chapter.findFirst({
      where: { id: chapterId, projectId: ctx.projectId, deletedAt: null },
    });

    if (!chapter) {
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.ENTITY_NOT_FOUND,
        message: `未找到指定章节（chapterId=${chapterId}）。`,
        retryable: true,
        fields: ['chapterId'],
        action: '请先调用 get_project_bible(section="toc") 获取项目内有效章节 ID。',
      });
      return { ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error };
    }

    const blocked = this.checkChapterOrderGuard(ctx, chapter.orderIndex, chapter.title);
    if (blocked) return blocked;

    const chapterLabel = `第${chapter.orderIndex + 1}章 ${chapter.title}`;
    const chapterAnchor = formatEntityAnchor('chapter', chapterLabel, chapter.id);

    if (input.mode === 'summary') {
      const confirmed = await this.prisma.chapterSummary.findFirst({
        where: { projectId: ctx.projectId, chapterId: chapter.id, canonStatus: 'confirmed', deletedAt: null },
        orderBy: [{ updatedAt: 'desc' }],
      });
      const latest = confirmed ?? await this.prisma.chapterSummary.findFirst({
        where: { projectId: ctx.projectId, chapterId: chapter.id, deletedAt: null },
        orderBy: [{ updatedAt: 'desc' }],
      });

      if (latest && ctx.alreadyPushedRefs.has(`chapter_summary:${latest.id}`)) {
        return {
          ok: true,
          cached: true,
          content: formatAlreadyPushedPointer({ type: 'chapter_summary', id: latest.id, label: `${chapterLabel}摘要` }),
          sourceRefs: [{ type: 'chapter_summary', id: latest.id, label: `${chapterLabel}摘要` }],
        };
      }

      if (latest) {
        const lines = [
          `状态：${latest.canonStatus === 'confirmed' ? '已确认' : '草稿'}`,
          `摘要：${compactText(latest.summary, 2400)}`,
        ];
        if (Array.isArray(latest.keyEvents) && latest.keyEvents.length > 0) {
          lines.push(`关键事件：${latest.keyEvents.map(String).slice(0, 8).join('；')}`);
        }
        return {
          ok: true,
          content: formatBulletSection(`${chapterAnchor} 章节摘要`, lines),
          sourceRefs: [{ type: 'chapter_summary', id: latest.id, label: `${chapterLabel}摘要` }],
        };
      }

      if (chapter.summary?.trim()) {
        return {
          ok: true,
          content: formatBulletSection(`${chapterAnchor} 章节简介`, [compactText(chapter.summary, 1800)]),
          sourceRefs: [{ type: 'chapter', id: chapter.id, label: chapterLabel }],
        };
      }

      return {
        ok: true,
        content: `${chapterAnchor} 暂无章节摘要。若已撰写正文，可改用 mode="tail" 或 mode="range" 读取正文。`,
        sourceRefs: [{ type: 'chapter', id: chapter.id, label: chapterLabel }],
      };
    }

    // tail or range mode: prefer current ChapterVersion, fallback to assembled SceneVersions
    const chapterVersion = chapter.currentVersionId
      ? await this.prisma.chapterVersion.findFirst({
          where: { id: chapter.currentVersionId, chapterId: chapter.id },
        })
      : await this.prisma.chapterVersion.findFirst({
          where: { chapterId: chapter.id },
          orderBy: [{ createdAt: 'desc' }],
        });

    if (chapterVersion && chapterVersion.content.trim()) {
      return this.sliceProseContent(
        chapterVersion.content,
        input,
        chapterAnchor,
        [{ type: 'chapter_version', id: chapterVersion.id, label: `${chapterLabel}正文` }],
      );
    }

    // Fallback to active scene versions ordered by scene.orderIndex
    const scenes = await this.prisma.scene.findMany({
      where: { projectId: ctx.projectId, chapterId: chapter.id, deletedAt: null },
      orderBy: [{ orderIndex: 'asc' }, { id: 'asc' }],
      select: { id: true, title: true, orderIndex: true, currentVersionId: true },
    });

    const versionIds = scenes.map((s) => s.currentVersionId).filter((id): id is string => Boolean(id));
    const sceneVersions = versionIds.length > 0
      ? await this.prisma.sceneVersion.findMany({
          where: { id: { in: versionIds }, projectId: ctx.projectId, deletedAt: null },
          select: { id: true, sceneId: true, content: true },
        })
      : [];
    const versionBySceneId = new Map(sceneVersions.map((v) => [v.sceneId, v]));

    const assembledParts: string[] = [];
    const refs: AiToolSourceRef[] = [];
    for (const scene of scenes) {
      const sv = versionBySceneId.get(scene.id);
      if (sv && sv.content.trim()) {
        assembledParts.push(sv.content.trim());
        refs.push({ type: 'scene_version', id: sv.id, label: scene.title?.trim() || `场景${scene.orderIndex + 1}` });
      }
    }

    if (assembledParts.length === 0) {
      return {
        ok: true,
        content: `${chapterAnchor} 尚未撰写任何正文版本。`,
        sourceRefs: [{ type: 'chapter', id: chapter.id, label: chapterLabel }],
      };
    }

    return this.sliceProseContent(assembledParts.join('\n\n'), input, `${chapterAnchor}（场景合稿）`, refs);
  }

  private sliceProseContent(
    fullText: string,
    input: ReadStoryExcerptInput,
    heading: string,
    sourceRefs: AiToolSourceRef[],
  ): AiToolResult {
    const text = fullText.replace(/\r\n/g, '\n');
    const total = text.length;
    const requestedMax = Math.min(HARD_EXCERPT_MAX_CHARS, Math.max(100, input.maxChars ?? DEFAULT_EXCERPT_MAX_CHARS));
    // Reserve ~140 chars for header/footer metadata so total fits cleanly
    const contentBudget = Math.max(100, requestedMax - 140);

    if (input.mode === 'tail') {
      const start = Math.max(0, total - contentBudget);
      const excerpt = text.slice(start);
      const header = `【${heading} · 正文末尾（第 ${start}~${total} 字 / 共 ${total} 字）】`;
      const footer = start > 0 ? `\n[提示：前面尚有 ${start} 字未展示；如需读取前段请使用 mode="range", offset=0]` : '';
      return {
        ok: true,
        truncated: start > 0,
        content: `${header}\n${excerpt}${footer}`,
        sourceRefs,
      };
    }

    const offset = Math.max(0, input.offset ?? 0);
    if (offset >= total) {
      return {
        ok: true,
        content: `【${heading}】正文总长 ${total} 字，请求的 offset=${offset} 已超出文本末尾。`,
        sourceRefs,
      };
    }

    const excerpt = sliceUtf16Safe(text.slice(offset), contentBudget);
    const end = offset + excerpt.length;
    const hasMore = end < total;
    const header = `【${heading} · 正文区段（第 ${offset}~${end} 字 / 共 ${total} 字）】`;
    const footer = hasMore ? `\n[分页提示：后方尚有 ${total - end} 字；如需继续请传 mode="range", offset=${end}]` : '';
    return {
      ok: true,
      truncated: hasMore,
      content: `${header}\n${excerpt}${footer}`,
      sourceRefs,
    };
  }
}
