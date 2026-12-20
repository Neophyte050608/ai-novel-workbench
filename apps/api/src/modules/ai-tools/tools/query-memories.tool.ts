import { Injectable } from '@nestjs/common';
import type { AiToolSourceRef } from '@ai-novel/shared-types';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import {
  compactInline,
  formatBulletSection,
  formatEntityAnchor,
  joinBriefSections,
} from '../tool-brief-formatter';
import type { AiToolDefinition, AiToolResult, ToolExecutionContext } from '../tool.types';

const QUERY_MEMORY_TYPES = Object.freeze(['rule', 'thread', 'fact', 'state', 'secret'] as const);
export type QueryMemoryType = (typeof QUERY_MEMORY_TYPES)[number];

export interface QueryMemoriesInput {
  types?: QueryMemoryType[];
  query?: string;
  entityIds?: string[];
  limit?: number;
}

@Injectable()
export class QueryMemoriesTool {
  constructor(private readonly prisma: PrismaService) {}

  toDefinition(): AiToolDefinition<QueryMemoriesInput> {
    return {
      name: 'query_memories',
      kind: 'read',
      description:
        '按类型（已确认事实 fact、未收伏笔 thread、世界硬规则 rule、实体状态切片 state、秘密护栏 secret）、关键词或关联实体 ID 检索故事长期记忆。自动执行当前章序防倒灌与 POV 秘密知情边界护栏，返回压缩中文简报。',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          types: {
            type: 'array',
            minItems: 1,
            maxItems: 5,
            items: { type: 'string', enum: QUERY_MEMORY_TYPES },
            description: '要查询的记忆类别：fact(既定事实)/thread(未收伏笔)/rule(世界规则)/state(实体状态切片)/secret(秘密护栏)；默认同时查 fact/thread/secret。',
          },
          query: {
            type: 'string',
            minLength: 1,
            maxLength: 80,
            description: '可选关键词过滤。',
          },
          entityIds: {
            type: 'array',
            minItems: 1,
            maxItems: 10,
            items: { type: 'string', minLength: 1, maxLength: 80 },
            description: '可选关联实体 ID 列表，仅查询与这些实体相关的记忆或状态。',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 15,
            description: '返回条数上限（1..15，默认 10）。',
          },
        },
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
      describeCall: (input) => {
        const typesText = input.types?.join('/') || '事实/伏笔/秘密';
        return input.query
          ? `检索故事记忆（${typesText}，关键词：${compactInline(input.query, 20)}）`
          : `检索故事记忆（${typesText}）`;
      },
      execute: (ctx, input) => this.execute(ctx, input),
    };
  }

  private async execute(ctx: ToolExecutionContext, input: QueryMemoriesInput): Promise<AiToolResult> {
    const requestedTypes: QueryMemoryType[] = input.types && input.types.length > 0
      ? [...new Set(input.types)]
      : ['fact', 'thread', 'secret'];
    const limit = Math.min(15, Math.max(1, input.limit ?? 10));
    const kw = input.query?.trim().toLowerCase();
    const entityIds = input.entityIds ? [...new Set(input.entityIds.map((id) => id.trim()).filter(Boolean))] : [];

    const memoryEntryTypes = requestedTypes.filter((t): t is 'fact' | 'thread' | 'secret' =>
      t === 'fact' || t === 'thread' || t === 'secret',
    );
    // Always enforce POV secret awareness when povCharacterId is active and caller didn't exclude memory entries
    if (ctx.povCharacterId && memoryEntryTypes.length > 0 && !memoryEntryTypes.includes('secret')) {
      memoryEntryTypes.push('secret');
    }

    const sections: string[] = [];
    const sourceRefs: AiToolSourceRef[] = [];

    if (memoryEntryTypes.length > 0) {
      const memoryRows = await this.prisma.memoryEntry.findMany({
        where: {
          projectId: ctx.projectId,
          deletedAt: null,
          status: 'active',
          trustState: { in: ['confirmed', 'pinned'] },
          type: { in: memoryEntryTypes },
          ...(ctx.asOfChapterOrder !== undefined
            ? { OR: [{ originChapterOrder: null }, { originChapterOrder: { lte: ctx.asOfChapterOrder } }] }
            : {}),
          ...(entityIds.length > 0
            ? { entityLinks: { some: { projectId: ctx.projectId, entityId: { in: entityIds } } } }
            : {}),
        },
        include: {
          entityLinks: {
            where: { projectId: ctx.projectId },
            select: { entityType: true, entityId: true, role: true },
          },
        },
        orderBy: [{ trustState: 'desc' }, { importance: 'desc' }, { originChapterOrder: 'desc' }, { id: 'asc' }],
        take: kw ? 80 : limit * 2,
      });

      const matched = (kw
        ? memoryRows.filter((row) =>
            row.title.toLowerCase().includes(kw)
            || row.content.toLowerCase().includes(kw)
            || (row.evidenceSummary?.toLowerCase().includes(kw) ?? false))
        : memoryRows
      ).slice(0, limit);

      const facts = matched.filter((row) => row.type === 'fact');
      const threads = matched.filter((row) => row.type === 'thread');
      const secrets = matched.filter((row) => row.type === 'secret');

      if (facts.length > 0) {
        const lines = facts.map((row) => {
          sourceRefs.push({ type: 'memory_record', id: row.id, label: row.title });
          const origin = row.originChapterOrder !== null ? `第${row.originChapterOrder + 1}章` : '前期设定';
          const pin = row.trustState === 'pinned' ? '[置顶] ' : '';
          return `${pin}${formatEntityAnchor('memory_record', row.title, row.id)}（${origin}）：${compactInline(row.content, 160)}`;
        });
        sections.push(formatBulletSection('已确认既定事实', lines));
      }

      if (threads.length > 0) {
        const lines = threads.map((row) => {
          sourceRefs.push({ type: 'memory_record', id: row.id, label: row.title });
          const payoff = row.payoffHintChapterOrder !== null ? ` · 预计回收第${row.payoffHintChapterOrder + 1}章` : '';
          const pin = row.trustState === 'pinned' ? '[置顶] ' : '';
          return `${pin}${formatEntityAnchor('memory_record', row.title, row.id)}（重要度${row.importance}${payoff}）：${compactInline(row.content, 160)}`;
        });
        sections.push(formatBulletSection('未回收伏笔线索', lines));
      }

      if (secrets.length > 0) {
        if (ctx.povCharacterId) {
          const povKnown: string[] = [];
          const povUnaware: string[] = [];
          for (const row of secrets) {
            sourceRefs.push({ type: 'memory_record', id: row.id, label: row.title });
            const knows = row.entityLinks.some(
              (link) => link.role === 'knows' && link.entityType === 'character' && link.entityId === ctx.povCharacterId,
            );
            const readerTag = row.readerKnows ? '读者已知' : '读者未知';
            const line = `${formatEntityAnchor('memory_record', row.title, row.id)}（${readerTag}）：${compactInline(row.content, 150)}`;
            if (knows) {
              povKnown.push(line);
            } else {
              povUnaware.push(line);
            }
          }
          if (povKnown.length > 0) {
            sections.push(formatBulletSection('POV已知秘密', povKnown));
          }
          if (povUnaware.length > 0) {
            sections.push(formatBulletSection('POV未知秘密护栏（严禁在当前POV内心/对白中泄露）', povUnaware));
          }
        } else {
          const lines = secrets.map((row) => {
            sourceRefs.push({ type: 'memory_record', id: row.id, label: row.title });
            const readerTag = row.readerKnows ? '读者已知' : '读者未知';
            return `${formatEntityAnchor('memory_record', row.title, row.id)}（${readerTag}）：${compactInline(row.content, 160)}`;
          });
          sections.push(formatBulletSection('秘密信息边界', lines));
        }
      }
    }

    if (requestedTypes.includes('rule')) {
      const rules = await this.prisma.worldRule.findMany({
        where: { projectId: ctx.projectId, deletedAt: null, status: 'active' },
        orderBy: [{ isHardRule: 'desc' }, { importance: 'desc' }, { id: 'asc' }],
        take: kw ? 50 : limit,
      });
      const matchedRules = (kw
        ? rules.filter((r) =>
            r.title.toLowerCase().includes(kw)
            || (r.summary?.toLowerCase().includes(kw) ?? false)
            || (r.content?.toLowerCase().includes(kw) ?? false))
        : rules
      ).slice(0, limit);

      if (matchedRules.length > 0) {
        const lines = matchedRules.map((r) => {
          sourceRefs.push({ type: 'world_rule', id: r.id, label: r.title });
          const hard = r.isHardRule ? '[硬规则] ' : '';
          const body = compactInline([r.summary, r.condition ? `条件:${r.condition}` : '', r.cost ? `代价:${r.cost}` : ''].filter(Boolean).join('；'), 150);
          return `${hard}${formatEntityAnchor('world_rule', r.title, r.id)}：${body || compactInline(r.content, 150)}`;
        });
        sections.push(formatBulletSection('有效世界规则', lines));
      }
    }

    if (requestedTypes.includes('state')) {
      const charStates = await this.prisma.characterState.findMany({
        where: {
          projectId: ctx.projectId,
          ...(entityIds.length > 0 ? { characterId: { in: entityIds } } : {}),
        },
        include: {
          character: { select: { id: true, name: true, deletedAt: true } },
          chapter: { select: { orderIndex: true, title: true } },
        },
        orderBy: [{ orderIndex: 'desc' }, { createdAt: 'desc' }],
        take: 40,
      });

      const validStates = charStates
        .filter((st) => !st.character.deletedAt)
        .filter((st) => ctx.asOfChapterOrder === undefined || !st.chapterId || (st.chapter != null && st.chapter.orderIndex <= ctx.asOfChapterOrder))
        .filter((st) => {
          if (!kw) return true;
          return [st.character.name, st.location, st.physicalState, st.emotionalState, st.goal, st.statusNote]
            .some((field) => field?.toLowerCase().includes(kw));
        })
        .slice(0, limit);

      if (validStates.length > 0) {
        const lines = validStates.map((st) => {
          sourceRefs.push({ type: 'character', id: st.character.id, label: st.character.name });
          const when = st.chapter ? `截至第${st.chapter.orderIndex + 1}章` : st.stage || '阶段状态';
          const detail = [
            st.location ? `地点:${st.location}` : '',
            st.physicalState ? `身体:${st.physicalState}` : '',
            st.emotionalState ? `情绪:${st.emotionalState}` : '',
            st.goal ? `目标:${st.goal}` : '',
            st.statusNote ? compactInline(st.statusNote, 90) : '',
          ].filter(Boolean).join('；');
          return `${formatEntityAnchor('character', st.character.name, st.character.id)}（${when}）：${detail || '无详情'}`;
        });
        sections.push(formatBulletSection('人物状态切片', lines));
      }
    }

    if (sections.length === 0) {
      return {
        ok: true,
        content: `未找到符合条件的故事记忆记录（查询类别：${requestedTypes.join('、')}${kw ? `，关键词：${input.query}` : ''}）。`,
        sourceRefs: [],
      };
    }

    return {
      ok: true,
      content: joinBriefSections(sections),
      sourceRefs,
    };
  }
}
