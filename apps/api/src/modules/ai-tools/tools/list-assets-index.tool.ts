import { Injectable } from '@nestjs/common';
import type { AiToolSourceRef } from '@ai-novel/shared-types';
import {
  ASSET_TYPE_LABELS,
  formatBulletSection,
  formatEntityAnchor,
  joinBriefSections,
} from '../tool-brief-formatter';
import { ASSET_TYPES, type AiToolDefinition, type AiToolResult, type AssetType, type ToolExecutionContext } from '../tool.types';
import { AssetQueryHelper, formatCanonBadge } from './asset-query.helper';

export interface ListAssetsIndexInput {
  assetTypes: AssetType[];
  keyword?: string;
  limit?: number;
}

@Injectable()
export class ListAssetsIndexTool {
  constructor(private readonly assetQuery: AssetQueryHelper) {}

  toDefinition(): AiToolDefinition<ListAssetsIndexInput> {
    return {
      name: 'list_assets_index',
      kind: 'read',
      description:
        '轻量检索当前项目的世界资产目录（人物/地点/势力/物种/道具/能力/世界规则/世界设定），仅返回 id、名称、别名、一句话定位与确认态。用于在不确定实体 ID、排查重名或先扫目录再按需调用 get_asset_profile 深入查卡时使用；不要用它查看单卡长详情。',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          assetTypes: {
            type: 'array',
            minItems: 1,
            maxItems: 8,
            items: { type: 'string', enum: ASSET_TYPES },
            description: '要查询的资产类型列表（如 ["character", "location"]）。',
          },
          keyword: {
            type: 'string',
            minLength: 1,
            maxLength: 60,
            description: '可选关键字，按名称、别名或简介模糊过滤。',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 30,
            description: '返回条数上限（1..30，默认 20）。',
          },
        },
        required: ['assetTypes'],
      },
      budget: {
        defaultMaxChars: 1600,
        hardMaxChars: 2000,
        maxCallsPerRun: 4,
      },
      guardrails: {},
      describeCall: (input) => {
        const labels = input.assetTypes.map((type) => ASSET_TYPE_LABELS[type] ?? type).join('、');
        return input.keyword ? `检索${labels}目录（关键词：${input.keyword}）` : `检索${labels}目录`;
      },
      execute: (ctx, input) => this.execute(ctx, input),
    };
  }

  private async execute(ctx: ToolExecutionContext, input: ListAssetsIndexInput): Promise<AiToolResult> {
    const uniqueTypes = [...new Set(input.assetTypes)];
    const limit = Math.min(30, Math.max(1, input.limit ?? 20));
    const perTypeLimit = Math.max(4, Math.ceil(limit / uniqueTypes.length) + 4);

    const groups = await Promise.all(
      uniqueTypes.map(async (assetType) => ({
        assetType,
        entries: await this.assetQuery.listIndexEntries(ctx.projectId, assetType, input.keyword, perTypeLimit),
      })),
    );

    const allEntries = groups
      .flatMap((group) => group.entries)
      .sort((a, b) => b.importance - a.importance || a.name.localeCompare(b.name, 'zh-Hans-CN'))
      .slice(0, limit);

    if (allEntries.length === 0) {
      const labelText = uniqueTypes.map((type) => ASSET_TYPE_LABELS[type]).join('、');
      return {
        ok: true,
        content: input.keyword
          ? `未在「${labelText}」中找到匹配“${input.keyword}”的资产记录。可放宽关键词或去掉 keyword 参数查看全部条目。`
          : `当前项目暂无「${labelText}」资产记录。`,
        sourceRefs: [],
      };
    }

    const byType = new Map<AssetType, typeof allEntries>();
    for (const entry of allEntries) {
      const list = byType.get(entry.assetType) ?? [];
      list.push(entry);
      byType.set(entry.assetType, list);
    }

    const sections: string[] = [];
    const sourceRefs: AiToolSourceRef[] = [];

    for (const assetType of uniqueTypes) {
      const entries = byType.get(assetType);
      if (!entries || entries.length === 0) continue;
      const lines = entries.map((entry) => {
        sourceRefs.push({ type: entry.assetType, id: entry.id, label: entry.name });
        const aliasText = entry.aliases.length > 0 ? `（别名：${entry.aliases.slice(0, 4).join('/')}）` : '';
        return `${formatEntityAnchor(entry.assetType, entry.name, entry.id)}${aliasText} [${formatCanonBadge(entry.canonStatus)}]：${entry.oneLiner}`;
      });
      sections.push(formatBulletSection(`${ASSET_TYPE_LABELS[assetType]}目录（${entries.length}条）`, lines));
    }

    return {
      ok: true,
      content: joinBriefSections(sections),
      sourceRefs,
    };
  }
}
