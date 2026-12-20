import { Injectable } from '@nestjs/common';
import { normalizeWritingCraftConfig, WRITING_STYLE_PRESETS } from '@ai-novel/shared-types';
import { AI_TOOL_ERROR_CODES, createAiToolError, formatAiToolErrorForModel } from '../../../common/errors/ai-tool-error';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { ManuscriptService } from '../../manuscript/manuscript.service';
import {
  compactInline,
  compactText,
  formatBulletSection,
  formatEntityAnchor,
  joinBriefSections,
} from '../tool-brief-formatter';
import type { AiToolDefinition, AiToolResult, ToolExecutionContext } from '../tool.types';

export interface GetProjectBibleInput {
  section: 'profile' | 'craft' | 'toc';
}

const SECTION_LABELS: Record<GetProjectBibleInput['section'], string> = {
  profile: '项目基础设定与剧情总纲',
  craft: '写作技法与禁词配置',
  toc: '全书分卷与章节目录',
};

@Injectable()
export class GetProjectBibleTool {
  constructor(
    private readonly prisma: PrismaService,
    private readonly manuscriptService: ManuscriptService,
  ) {}

  toDefinition(): AiToolDefinition<GetProjectBibleInput> {
    return {
      name: 'get_project_bible',
      kind: 'read',
      description:
        '按块读取当前小说的核心书册信息。仅在需要核对全书设定总纲(profile)、写作风格与禁词规范(craft)或全书卷章目录结构(toc)时调用；每次只读一个分块，勿重复读取已在初始上下文中给出的设定。返回压缩中文简报。',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          section: {
            type: 'string',
            enum: ['profile', 'craft', 'toc'],
            description: '要读取的分块：profile=书名/核心卖点/世界观/主线；craft=写作视角/基调/叙事技法/禁用语；toc=分卷与章节目录概览。',
          },
        },
        required: ['section'],
      },
      budget: {
        defaultMaxChars: 2000,
        hardMaxChars: 2500,
        maxCallsPerRun: 3,
      },
      guardrails: {},
      describeCall: (input) => `查阅小说总册：${SECTION_LABELS[input.section] ?? input.section}`,
      execute: (ctx, input) => this.execute(ctx, input),
    };
  }

  private async execute(ctx: ToolExecutionContext, input: GetProjectBibleInput): Promise<AiToolResult> {
    const project = await this.prisma.project.findFirst({
      where: { id: ctx.projectId, deletedAt: null },
      include: {
        genres: { include: { genre: true }, orderBy: { createdAt: 'asc' } },
        tags: { include: { tag: true }, orderBy: { createdAt: 'asc' } },
      },
    });

    if (!project) {
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.ENTITY_NOT_FOUND,
        message: '当前项目不存在或已删除，无法读取项目设定。',
        retryable: false,
        action: '停止继续查询项目信息，直接基于已有上下文生成结果。',
      });
      return { ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error };
    }

    const projectRef = { type: 'project', id: project.id, label: project.title };
    const anchor = formatEntityAnchor('project', project.title, project.id);

    if (input.section === 'profile') {
      const genres = project.genres.map((item) => item.genre.name).filter(Boolean);
      const tags = project.tags.map((item) => item.tag.name).filter(Boolean);
      const lines = [
        `书名：${anchor}${project.subtitle ? `（${compactInline(project.subtitle, 60)}）` : ''}`,
        genres.length > 0 ? `题材：${genres.join(' / ')}` : '',
        tags.length > 0 ? `标签：${tags.join('、')}` : '',
        project.logline ? `一句话卖点：${compactInline(project.logline, 180)}` : '',
        project.coreIdea ? `核心立意：${compactText(project.coreIdea, 240)}` : '',
        project.premise ? `故事前提：${compactText(project.premise, 240)}` : '',
        project.protagonist ? `主角概述：${compactText(project.protagonist, 200)}` : '',
        project.eraBackground ? `时代背景：${compactText(project.eraBackground, 200)}` : '',
        project.worldview ? `世界观：${compactText(project.worldview, 360)}` : '',
        project.mainPlot ? `主线脉络：${compactText(project.mainPlot, 420)}` : '',
        project.summary ? `简介：${compactText(project.summary, 280)}` : '',
        project.storySeed ? `故事种子：${compactText(project.storySeed, 240)}` : '',
        project.estimatedChapters || project.wordsPerChapter || project.targetLength
          ? `篇幅规划：${[
              project.targetLength ? `体量 ${project.targetLength}` : '',
              project.estimatedChapters ? `预计 ${project.estimatedChapters} 章` : '',
              project.wordsPerChapter ? `每章约 ${project.wordsPerChapter} 字` : '',
            ].filter(Boolean).join(' · ')}`
          : '',
      ].filter(Boolean);

      return {
        ok: true,
        content: formatBulletSection('项目基础设定与总纲', lines),
        sourceRefs: [projectRef],
      };
    }

    if (input.section === 'craft') {
      const metadata = project.metadata && typeof project.metadata === 'object' && !Array.isArray(project.metadata)
        ? (project.metadata as Record<string, unknown>)
        : {};
      const craft = metadata.writingCraft ? normalizeWritingCraftConfig(metadata.writingCraft) : null;

      const baseLines = [
        `书名：${anchor}`,
        project.pov ? `叙事视角：${compactInline(project.pov, 80)}` : '',
        project.tone ? `整体基调：${compactInline(project.tone, 120)}` : '',
        project.writingStyle ? `文风要求：${compactText(project.writingStyle, 240)}` : '',
      ].filter(Boolean);

      const craftLines: string[] = [];
      if (craft) {
        if (craft.stylePreset && craft.stylePreset !== 'none') {
          const preset = WRITING_STYLE_PRESETS.find((item) => item.key === craft.stylePreset);
          craftLines.push(
            preset
              ? `文风预设：${preset.label}（${preset.summary}）${preset.promptDirective ? ` · ${preset.promptDirective}` : ''}`
              : `文风预设：${craft.stylePreset}`,
          );
        }
        craftLines.push(`反 AI 套话护栏：${craft.antiAiClicheEnabled ? '已开启' : '未开启'}`);
        if (craft.narrativeDirectives) {
          craftLines.push(`叙事技法要求：${compactText(craft.narrativeDirectives, 300)}`);
        }
        if (craft.forbiddenPhrases.length > 0) {
          craftLines.push(`项目禁用语：${craft.forbiddenPhrases.join('、')}`);
        }
        if (craft.styleExemplars.length > 0) {
          for (const exemplar of craft.styleExemplars.slice(0, 2)) {
            const note = exemplar.note ? `（${compactInline(exemplar.note, 60)}）` : '';
            craftLines.push(`文风范文「${exemplar.title}」${note}：${compactText(exemplar.excerpt, 240)}`);
          }
        }
      } else {
        craftLines.push('项目尚未配置细粒度写作技法，请遵循基础视角/基调与通用反 AI 套话规范。');
      }

      return {
        ok: true,
        content: joinBriefSections([
          formatBulletSection('基础文风配置', baseLines),
          formatBulletSection('写作技法与禁词约束', craftLines),
        ]),
        sourceRefs: [projectRef],
      };
    }

    // section === 'toc'
    const toc = await this.manuscriptService.getToc(ctx.projectId, { includeArchived: false });
    const summaryLine = `总计 ${toc.summary.totalVolumes} 卷 / ${toc.summary.totalChapters} 章（已写 ${toc.summary.writtenChapters} 章，已定稿摘要 ${toc.summary.confirmedSummaryChapters} 章，累计 ${toc.summary.totalWordCount} 字）`;
    const sections: string[] = [formatBulletSection(`全书目录概览 · ${anchor}`, [summaryLine])];

    for (const volume of toc.volumes) {
      const volHeader = volume.volumeId
        ? `${formatEntityAnchor('volume', volume.title, volume.volumeId)}（${volume.writtenChapterCount}/${volume.chapterCount}章，${volume.wordCount}字）`
        : `${volume.title}（${volume.writtenChapterCount}/${volume.chapterCount}章，${volume.wordCount}字）`;
      const visibleChapters = ctx.asOfChapterOrder !== undefined
        ? volume.chapters.filter((ch) => ch.orderIndex <= ctx.asOfChapterOrder!)
        : volume.chapters;
      const hiddenCount = volume.chapters.length - visibleChapters.length;

      const chapterLines = visibleChapters.map((ch) => {
        const flags = [
          ch.hasContent ? `${ch.wordCount}字` : '未写正文',
          ch.hasConfirmedSummary ? '有摘要' : '',
          ch.sceneCount > 0 ? `${ch.completedSceneCount}/${ch.sceneCount}场` : '',
        ].filter(Boolean).join(' · ');
        return `第${ch.orderIndex + 1}章 ${formatEntityAnchor('chapter', ch.title, ch.chapterId)}（${flags}）`;
      });

      if (hiddenCount > 0) {
        chapterLines.push(`另有 ${hiddenCount} 章位于当前章序之后，已按叙事时空护栏隐藏。`);
      }

      if (chapterLines.length === 0) {
        chapterLines.push('本卷暂无可见章节。');
      }

      sections.push(formatBulletSection(volHeader, chapterLines));
    }

    return {
      ok: true,
      content: joinBriefSections(sections),
      sourceRefs: [projectRef],
    };
  }
}
