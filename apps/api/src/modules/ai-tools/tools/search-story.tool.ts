import { Injectable } from '@nestjs/common';
import { SEARCH_SCOPES, type AiToolSourceRef, type SearchHitItem, type SearchScope } from '@ai-novel/shared-types';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { SearchService } from '../../search/search.service';
import {
  compactInline,
  formatBulletSection,
  formatEntityAnchor,
} from '../tool-brief-formatter';
import type { AiToolDefinition, AiToolResult, ToolExecutionContext } from '../tool.types';

export interface SearchStoryInput {
  query: string;
  scopes?: SearchScope[];
  limit?: number;
}

@Injectable()
export class SearchStoryTool {
  constructor(
    private readonly searchService: SearchService,
    private readonly prisma: PrismaService,
  ) {}

  toDefinition(): AiToolDefinition<SearchStoryInput> {
    return {
      name: 'search_story',
      kind: 'read',
      description:
        '全书关键词搜索（跨章节、场景、世界资产、记忆条目与大纲计划），用于快速定位线索、台词、事件或伏笔出现在哪一章/哪一张卡。会自动过滤晚于当前章序的未来剧透内容。定位到具体章节或实体后，再按需调用 read_story_excerpt 或 get_asset_profile 读详情。',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: {
            type: 'string',
            minLength: 1,
            maxLength: 100,
            description: '搜索关键词（1..100 字，建议用人名、地名、道具名或核心事件词）。',
          },
          scopes: {
            type: 'array',
            minItems: 1,
            maxItems: 5,
            items: { type: 'string', enum: SEARCH_SCOPES },
            description: '可选搜索范围：chapters/scenes/entities/memories/plans，不传则全范围搜索。',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 20,
            description: '返回命中条数上限（1..20，默认 10）。',
          },
        },
        required: ['query'],
      },
      budget: {
        defaultMaxChars: 2000,
        hardMaxChars: 2500,
        maxCallsPerRun: 4,
      },
      guardrails: {
        enforceChapterOrder: true,
        enforcePovSecrets: true,
      },
      describeCall: (input) => `全书搜索「${compactInline(input.query, 24)}」`,
      execute: (ctx, input) => this.execute(ctx, input),
    };
  }

  private async execute(ctx: ToolExecutionContext, input: SearchStoryInput): Promise<AiToolResult> {
    const limit = Math.min(20, Math.max(1, input.limit ?? 10));
    const fetchLimit = ctx.asOfChapterOrder !== undefined ? Math.min(50, limit * 3) : limit;

    const response = await this.searchService.search(ctx.projectId, {
      q: input.query.trim(),
      ...(input.scopes && input.scopes.length > 0 ? { scopes: input.scopes } : {}),
      limit: fetchLimit,
    });

    const filtered = await this.applyNarrativeGuardrails(ctx, response.items, limit);
    if (filtered.items.length === 0) {
      const hiddenNote = filtered.hiddenSpoilerCount > 0
        ? `（另有 ${filtered.hiddenSpoilerCount} 条命中位于当前章序之后，已按防剧透护栏过滤）`
        : '';
      return {
        ok: true,
        content: `全书搜索「${input.query.trim()}」未找到可见结果${hiddenNote}。可换用同义词、简称或先调用 list_assets_index 核对名称。`,
        sourceRefs: [],
      };
    }

    const sourceRefs: AiToolSourceRef[] = [];
    const lines = filtered.items.map((item) => {
      const refType = item.hitType === 'memory' ? 'memory_record' : item.hitType;
      sourceRefs.push({ type: refType, id: item.id, label: item.title });
      const anchor = formatEntityAnchor(refType, item.title, item.id);
      const subtitle = item.subtitle ? `（${compactInline(item.subtitle, 40)}）` : '';
      const povGuardTag = filtered.povUnawareMemoryIds.has(item.id)
        ? '[POV未知秘密护栏：禁止在当前POV视角泄露] '
        : '';
      const locationHint = item.chapterId && item.hitType !== 'chapter'
        ? ` [chapterId=${item.chapterId}]`
        : '';
      return `${povGuardTag}${anchor}${subtitle}${locationHint} 命中(${item.matchedField})：${compactInline(item.snippet, 120)}`;
    });

    if (filtered.hiddenSpoilerCount > 0) {
      lines.push(`注：另有 ${filtered.hiddenSpoilerCount} 条命中位于当前章序之后，已自动隐藏以防剧透。`);
    }

    return {
      ok: true,
      content: formatBulletSection(`全书搜索「${input.query.trim()}」（返回 ${filtered.items.length} 条）`, lines),
      sourceRefs,
    };
  }

  private async applyNarrativeGuardrails(
    ctx: ToolExecutionContext,
    hits: readonly SearchHitItem[],
    limit: number,
  ): Promise<{ items: SearchHitItem[]; hiddenSpoilerCount: number; povUnawareMemoryIds: Set<string> }> {
    const chapterIds = new Set<string>();
    const memoryIds = new Set<string>();

    for (const hit of hits) {
      if (hit.hitType === 'chapter') chapterIds.add(hit.id);
      if (hit.chapterId) chapterIds.add(hit.chapterId);
      if (hit.hitType === 'memory') memoryIds.add(hit.id);
    }

    const [chapterRows, memoryRows] = await Promise.all([
      chapterIds.size > 0 && ctx.asOfChapterOrder !== undefined
        ? this.prisma.chapter.findMany({
            where: { projectId: ctx.projectId, id: { in: [...chapterIds] }, deletedAt: null },
            select: { id: true, orderIndex: true },
          })
        : Promise.resolve([]),
      memoryIds.size > 0
        ? this.prisma.memoryEntry.findMany({
            where: { projectId: ctx.projectId, id: { in: [...memoryIds] }, deletedAt: null },
            select: {
              id: true,
              type: true,
              originChapterOrder: true,
              entityLinks: {
                where: { projectId: ctx.projectId },
                select: { entityType: true, entityId: true, role: true },
              },
            },
          })
        : Promise.resolve([]),
    ]);

    const chapterOrderById = new Map(chapterRows.map((row) => [row.id, row.orderIndex]));
    const memoryById = new Map(memoryRows.map((row) => [row.id, row]));
    const povUnawareMemoryIds = new Set<string>();
    const visible: SearchHitItem[] = [];
    let hiddenSpoilerCount = 0;

    for (const hit of hits) {
      if (ctx.asOfChapterOrder !== undefined) {
        const chapterId = hit.hitType === 'chapter' ? hit.id : hit.chapterId;
        if (chapterId) {
          const order = chapterOrderById.get(chapterId);
          if (order !== undefined && order > ctx.asOfChapterOrder) {
            hiddenSpoilerCount += 1;
            continue;
          }
        }
        if (hit.hitType === 'memory') {
          const mem = memoryById.get(hit.id);
          if (mem && mem.originChapterOrder !== null && mem.originChapterOrder > ctx.asOfChapterOrder) {
            hiddenSpoilerCount += 1;
            continue;
          }
        }
      }

      if (hit.hitType === 'memory' && ctx.povCharacterId) {
        const mem = memoryById.get(hit.id);
        if (mem && mem.type === 'secret') {
          const povKnows = mem.entityLinks.some(
            (link) => link.role === 'knows' && link.entityType === 'character' && link.entityId === ctx.povCharacterId,
          );
          if (!povKnows) {
            povUnawareMemoryIds.add(hit.id);
          }
        }
      }

      visible.push(hit);
      if (visible.length >= limit) break;
    }

    return { items: visible, hiddenSpoilerCount, povUnawareMemoryIds };
  }
}
