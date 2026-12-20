import { Injectable } from '@nestjs/common';
import type { AiToolSourceRef } from '@ai-novel/shared-types';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { RelationshipsService } from '../../relationships/relationships.service';
import {
  compactInline,
  formatBulletSection,
  formatEntityAnchor,
  getEntityTypeLabel,
} from '../tool-brief-formatter';
import { ASSET_TYPES, type AiToolDefinition, type AiToolResult, type ToolExecutionContext } from '../tool.types';
import { AssetQueryHelper } from './asset-query.helper';

const NETWORK_ENTITY_TYPES = Object.freeze([
  ...ASSET_TYPES,
  'chapter',
  'chapter_plan',
] as const);

export interface GetEntityNetworkInput {
  entityType: (typeof NETWORK_ENTITY_TYPES)[number];
  entityId: string;
  onlyCurrent?: boolean;
  limit?: number;
}

@Injectable()
export class GetEntityNetworkTool {
  constructor(
    private readonly prisma: PrismaService,
    private readonly relationships: RelationshipsService,
    private readonly assetQuery: AssetQueryHelper,
  ) {}

  toDefinition(): AiToolDefinition<GetEntityNetworkInput> {
    return {
      name: 'get_entity_network',
      kind: 'read',
      description:
        '查询指定实体的 1 跳已确认关系网（如人物同盟/敌对、势力隶属、道具归属、地点控制等）。在核对人际关系、阵营冲突或排查关系矛盾时使用；需要先掌握目标实体的 entityType 与 entityId。返回压缩中文关系简报。',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          entityType: {
            type: 'string',
            enum: NETWORK_ENTITY_TYPES,
            description: '目标实体的类别（如 character、faction、location）。',
          },
          entityId: {
            type: 'string',
            minLength: 1,
            maxLength: 80,
            description: '目标实体的精确 ID。',
          },
          onlyCurrent: {
            type: 'boolean',
            description: '是否仅返回当前生效关系（默认 true；传 false 可查看历史关系）。',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 20,
            description: '返回关系条数上限（1..20，默认 12）。',
          },
        },
        required: ['entityType', 'entityId'],
      },
      budget: {
        defaultMaxChars: 1600,
        hardMaxChars: 2000,
        maxCallsPerRun: 4,
      },
      guardrails: {},
      describeCall: (input) => `查阅${getEntityTypeLabel(input.entityType)}关系网（#${input.entityId}）`,
      execute: (ctx, input) => this.execute(ctx, input),
    };
  }

  private async execute(ctx: ToolExecutionContext, input: GetEntityNetworkInput): Promise<AiToolResult> {
    const onlyCurrent = input.onlyCurrent ?? true;
    const limit = Math.min(20, Math.max(1, input.limit ?? 12));

    let rows: Array<{
      id: string;
      sourceType: string;
      sourceId: string;
      sourceName?: string;
      targetType: string;
      targetId: string;
      targetName?: string;
      relationType: string;
      label: string | null;
      description: string | null;
      isCurrent: boolean;
      startsAt: string | null;
      endsAt: string | null;
    }>;

    if (onlyCurrent) {
      const confirmed = await this.relationships.listConfirmedForContextByEntities(ctx.projectId, [input.entityId], Math.max(limit * 2, 20));
      rows = confirmed
        .filter((rel) =>
          (rel.sourceType === input.entityType && rel.sourceId === input.entityId)
          || (rel.targetType === input.entityType && rel.targetId === input.entityId),
        )
        .slice(0, limit);
    } else {
      const rawRows = await this.prisma.relationship.findMany({
        where: {
          projectId: ctx.projectId,
          deletedAt: null,
          canonStatus: 'confirmed',
          OR: [
            { sourceType: input.entityType, sourceId: input.entityId },
            { targetType: input.entityType, targetId: input.entityId },
          ],
        },
        orderBy: [{ isCurrent: 'desc' }, { importance: 'desc' }, { updatedAt: 'desc' }, { id: 'asc' }],
        take: limit,
      });

      const nameDirectory = await this.assetQuery.listAllAssetNames(ctx.projectId);
      const nameByKey = new Map(nameDirectory.map((item) => [`${item.assetType}:${item.id}`, item.name]));
      rows = rawRows.map((rel) => ({
        ...rel,
        sourceName: nameByKey.get(`${rel.sourceType}:${rel.sourceId}`),
        targetName: nameByKey.get(`${rel.targetType}:${rel.targetId}`),
      }));
    }

    if (rows.length === 0) {
      return {
        ok: true,
        content: `实体 ${formatEntityAnchor(input.entityType, input.entityId, input.entityId)} 暂无${onlyCurrent ? '当前生效的' : ''}已确认关系记录。`,
        sourceRefs: [{ type: input.entityType, id: input.entityId }],
      };
    }

    const sourceRefs: AiToolSourceRef[] = [{ type: input.entityType, id: input.entityId }];
    const lines = rows.map((rel) => {
      sourceRefs.push({
        type: 'relationship',
        id: rel.id,
        label: `${rel.sourceName ?? rel.sourceId} -> ${rel.targetName ?? rel.targetId}`,
      });
      const source = formatEntityAnchor(rel.sourceType, rel.sourceName ?? rel.sourceId, rel.sourceId);
      const target = formatEntityAnchor(rel.targetType, rel.targetName ?? rel.targetId, rel.targetId);
      const tag = rel.label || rel.relationType;
      const statusFlag = rel.isCurrent ? '' : '[历史] ';
      const timeRange = rel.startsAt || rel.endsAt ? ` [${rel.startsAt ?? '?'}~${rel.endsAt ?? '今'}]` : '';
      const desc = rel.description ? `：${compactInline(rel.description, 100)}` : '';
      return `${statusFlag}${source} -[${tag}]-> ${target}${timeRange}${desc}`;
    });

    return {
      ok: true,
      content: formatBulletSection(
        `实体关系网（${onlyCurrent ? '仅当前生效' : '含历史关系'}，共 ${rows.length} 条）`,
        lines,
      ),
      sourceRefs,
    };
  }
}
