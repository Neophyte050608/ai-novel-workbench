import { Injectable } from '@nestjs/common';
import type { AiToolSourceRef } from '@ai-novel/shared-types';
import { AI_TOOL_ERROR_CODES, createAiToolError, formatAiToolErrorForModel } from '../../../common/errors/ai-tool-error';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { RelationshipsService } from '../../relationships/relationships.service';
import {
  ASSET_TYPE_LABELS,
  compactInline,
  compactText,
  formatAlreadyPushedPointer,
  formatBulletSection,
  formatEntityAnchor,
  joinBriefSections,
} from '../tool-brief-formatter';
import { ASSET_TYPES, type AiToolDefinition, type AiToolResult, type AssetType, type ToolExecutionContext } from '../tool.types';
import {
  AssetQueryHelper,
  formatCanonBadge,
  normalizeMatchToken,
  pickFuzzyCandidates,
} from './asset-query.helper';

export interface GetAssetProfileInput {
  assetType: AssetType;
  id?: string;
  name?: string;
}

@Injectable()
export class GetAssetProfileTool {
  constructor(
    private readonly prisma: PrismaService,
    private readonly relationships: RelationshipsService,
    private readonly assetQuery: AssetQueryHelper,
  ) {}

  toDefinition(): AiToolDefinition<GetAssetProfileInput> {
    return {
      name: 'get_asset_profile',
      kind: 'read',
      description:
        '按 id 或 name 深度查阅单张世界资产设定卡（人物/地点/势力/物种/道具/能力/世界规则/世界设定），包含核心属性、截至当前章序的状态切片（自动过滤未来章节剧透）与关键关系。id 与 name 至少提供一个；若已在初始上下文中给出该卡完整内容则无需重复查询。',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          assetType: {
            type: 'string',
            enum: ASSET_TYPES,
            description: '资产类别。',
          },
          id: {
            type: 'string',
            minLength: 1,
            maxLength: 80,
            description: '实体 ID（优先传精确 ID）。',
          },
          name: {
            type: 'string',
            minLength: 1,
            maxLength: 100,
            description: '实体名称或别名（未提供 id 时用于精确/别名匹配）。',
          },
        },
        required: ['assetType'],
      },
      budget: {
        defaultMaxChars: 2000,
        hardMaxChars: 2500,
        maxCallsPerRun: 6,
      },
      guardrails: {
        enforceChapterOrder: true,
      },
      describeCall: (input) => {
        const label = ASSET_TYPE_LABELS[input.assetType] ?? input.assetType;
        const target = input.name?.trim() || input.id?.trim() || '未知对象';
        return `查阅${label}设定卡：${target}`;
      },
      execute: (ctx, input) => this.execute(ctx, input),
    };
  }

  private async execute(ctx: ToolExecutionContext, input: GetAssetProfileInput): Promise<AiToolResult> {
    const id = input.id?.trim();
    const name = input.name?.trim();
    if (!id && !name) {
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.VALIDATION_FAILED,
        message: '参数 id 和 name 至少需要提供一个。',
        retryable: true,
        fields: ['id', 'name'],
        action: '请传入实体的 id 或 name，或先调用 list_assets_index 获取可用实体列表。',
      });
      return { ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error };
    }

    const resolvedId = await this.resolveEntityId(ctx.projectId, input.assetType, id, name);
    if (!resolvedId.found) {
      const label = ASSET_TYPE_LABELS[input.assetType];
      const candidateHint = resolvedId.candidates.length > 0
        ? `最接近的候选${label}：${resolvedId.candidates.map((c) => formatEntityAnchor(input.assetType, c.name, c.id)).join('、')}。`
        : `当前项目未找到相近的${label}。`;
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.ENTITY_NOT_FOUND,
        message: `未找到指定的${label}（${id ? `id=${id}` : `name=${name}`}）。${candidateHint}`,
        retryable: true,
        fields: id ? ['id'] : ['name'],
        action: resolvedId.candidates.length > 0
          ? '请改用上述候选实体的精确 id 重新调用 get_asset_profile。'
          : '请调用 list_assets_index 确认项目内已存在的资产列表。',
      });
      return { ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error };
    }

    const ref: AiToolSourceRef = {
      type: input.assetType,
      id: resolvedId.id,
      label: resolvedId.name,
    };

    if (ctx.alreadyPushedRefs.has(`${input.assetType}:${resolvedId.id}`)) {
      return {
        ok: true,
        cached: true,
        content: formatAlreadyPushedPointer(ref),
        sourceRefs: [ref],
      };
    }

    const profileBrief = await this.buildProfileBrief(ctx, input.assetType, resolvedId.id);
    if (!profileBrief) {
      const error = createAiToolError({
        code: AI_TOOL_ERROR_CODES.ENTITY_NOT_FOUND,
        message: `目标${ASSET_TYPE_LABELS[input.assetType]}记录已不存在。`,
        retryable: false,
        action: '请跳过该实体或调用 list_assets_index 重新确认。',
      });
      return { ok: false, content: formatAiToolErrorForModel(error), sourceRefs: [], error };
    }

    const relationsSection = await this.loadKeyRelationsSection(ctx.projectId, resolvedId.id);
    return {
      ok: true,
      content: joinBriefSections([profileBrief, relationsSection]),
      sourceRefs: [ref],
    };
  }

  private async resolveEntityId(
    projectId: string,
    assetType: AssetType,
    id?: string,
    name?: string,
  ): Promise<
    | { found: true; id: string; name: string }
    | { found: false; candidates: Array<{ id: string; name: string; aliases: string[] }> }
  > {
    const entries = await this.assetQuery.listIndexEntries(projectId, assetType, undefined, 200);

    if (id) {
      const byId = entries.find((entry) => entry.id === id);
      if (byId) return { found: true, id: byId.id, name: byId.name };
      const fallbackQuery = name ?? id;
      const candidates = pickFuzzyCandidates(entries, fallbackQuery, 3);
      return {
        found: false,
        candidates: candidates.length > 0 ? candidates : entries.slice(0, 3).map((e) => ({ id: e.id, name: e.name, aliases: e.aliases })),
      };
    }

    const targetNorm = normalizeMatchToken(name!);
    // 1. Exact name match
    const exactName = entries.find((entry) => normalizeMatchToken(entry.name) === targetNorm);
    if (exactName) return { found: true, id: exactName.id, name: exactName.name };

    // 2. Exact alias match
    const exactAlias = entries.find((entry) => entry.aliases.some((alias) => normalizeMatchToken(alias) === targetNorm));
    if (exactAlias) return { found: true, id: exactAlias.id, name: exactAlias.name };

    // 3. Fuzzy disambiguation candidates (up to 3)
    return {
      found: false,
      candidates: pickFuzzyCandidates(entries, name!, 3),
    };
  }

  private filterStatesByChapterOrder<T extends { chapterId: string | null; chapter?: { orderIndex: number; title: string } | null; orderIndex: number; createdAt: Date }>(
    states: readonly T[],
    asOfChapterOrder?: number,
  ): T[] {
    const filtered = asOfChapterOrder === undefined
      ? [...states]
      : states.filter((state) => !state.chapterId || (state.chapter != null && state.chapter.orderIndex <= asOfChapterOrder));

    return filtered.sort((a, b) => {
      const orderA = a.chapter?.orderIndex ?? -1;
      const orderB = b.chapter?.orderIndex ?? -1;
      if (orderB !== orderA) return orderB - orderA;
      if (b.orderIndex !== a.orderIndex) return b.orderIndex - a.orderIndex;
      return b.createdAt.getTime() - a.createdAt.getTime();
    });
  }

  private async buildProfileBrief(
    ctx: ToolExecutionContext,
    assetType: AssetType,
    entityId: string,
  ): Promise<string | null> {
    const projectId = ctx.projectId;
    const asOf = ctx.asOfChapterOrder;

    switch (assetType) {
      case 'character': {
        const row = await this.prisma.character.findFirst({
          where: { id: entityId, projectId, deletedAt: null },
          include: {
            identities: { where: { deletedAt: null }, orderBy: [{ importance: 'desc' }, { createdAt: 'asc' }], take: 5 },
            states: { include: { chapter: { select: { orderIndex: true, title: true } } } },
          },
        });
        if (!row) return null;
        const anchor = formatEntityAnchor('character', row.name, row.id);
        const coreLines = [
          `名称：${anchor} [${formatCanonBadge(row.canonStatus)}]`,
          row.aliases.length > 0 ? `别名：${row.aliases.join('、')}` : '',
          row.roleType || row.role ? `定位：${[row.roleType, row.role].filter(Boolean).join(' / ')}` : '',
          row.lifeStatus ? `存续状态：${row.lifeStatus}` : '',
          row.personality ? `性格：${compactText(row.personality, 240)}` : '',
          row.motivation ? `动机：${compactText(row.motivation, 240)}` : '',
          row.background ? `背景：${compactText(row.background, 320)}` : '',
          row.appearance ? `外貌：${compactText(row.appearance, 200)}` : '',
          row.voiceStyle ? `说话风格：${compactText(row.voiceStyle, 180)}` : '',
          row.arc ? `人物弧光：${compactText(row.arc, 240)}` : '',
        ].filter(Boolean);

        const identityLines = row.identities.map((ident) =>
          `${ident.title}（${ident.isPublic ? '公开' : '隐藏'}${ident.type ? `·${ident.type}` : ''}）：${compactInline(ident.description, 100) || '无详情'}`,
        );

        const validStates = this.filterStatesByChapterOrder(row.states, asOf).slice(0, 2);
        const stateLines = validStates.map((st) => {
          const whereWhen = st.chapter ? `截至第${st.chapter.orderIndex + 1}章` : st.stage || '阶段状态';
          const details = [
            st.location ? `地点:${st.location}` : '',
            st.physicalState ? `身体:${st.physicalState}` : '',
            st.emotionalState ? `情绪:${st.emotionalState}` : '',
            st.goal ? `目标:${st.goal}` : '',
            st.statusNote ? compactInline(st.statusNote, 120) : '',
          ].filter(Boolean).join('；');
          return `${whereWhen}：${details || '无状态详情'}`;
        });

        return joinBriefSections([
          formatBulletSection('人物设定卡', coreLines),
          formatBulletSection('多重身份', identityLines),
          formatBulletSection(asOf !== undefined ? `状态切片（截至第${asOf + 1}章）` : '近期状态', stateLines),
        ]);
      }

      case 'location': {
        const row = await this.prisma.location.findFirst({
          where: { id: entityId, projectId, deletedAt: null },
          include: {
            parent: { select: { id: true, name: true } },
            states: { include: { chapter: { select: { orderIndex: true, title: true } } } },
          },
        });
        if (!row) return null;
        const anchor = formatEntityAnchor('location', row.name, row.id);
        const coreLines = [
          `名称：${anchor} [${formatCanonBadge(row.canonStatus)}]`,
          row.aliases.length > 0 ? `别名：${row.aliases.join('、')}` : '',
          row.parent ? `所属上级：${formatEntityAnchor('location', row.parent.name, row.parent.id)}` : '',
          row.locationType || row.narrativeRole ? `定位：${[row.locationType, row.narrativeRole].filter(Boolean).join(' / ')}` : '',
          row.summary ? `概述：${compactText(row.summary, 240)}` : '',
          row.description ? `详细描写：${compactText(row.description, 320)}` : '',
          row.environment || row.atmosphere ? `环境氛围：${[row.environment, row.atmosphere].filter(Boolean).join('；')}` : '',
          row.terrain || row.climate ? `地形气候：${[row.terrain, row.climate].filter(Boolean).join('；')}` : '',
          row.accessRule ? `准入规则：${compactText(row.accessRule, 180)}` : '',
          row.dangerLevel ? `危险等级：${row.dangerLevel}` : '',
          row.lifecycleStatus ? `当前状态：${row.lifecycleStatus}` : '',
        ].filter(Boolean);

        const validStates = this.filterStatesByChapterOrder(row.states, asOf).slice(0, 2);
        const stateLines = validStates.map((st) => {
          const whereWhen = st.chapter ? `截至第${st.chapter.orderIndex + 1}章` : st.stage || '阶段状态';
          const details = [
            st.lifecycleStatus ? `状态:${st.lifecycleStatus}` : '',
            st.controlSummary ? `控制方:${st.controlSummary}` : '',
            st.dangerLevel ? `危险:${st.dangerLevel}` : '',
            st.environmentChanges ? `变化:${compactInline(st.environmentChanges, 100)}` : '',
            st.stateNote ? compactInline(st.stateNote, 100) : '',
          ].filter(Boolean).join('；');
          return `${whereWhen}：${details || '无状态详情'}`;
        });

        return joinBriefSections([
          formatBulletSection('地点设定卡', coreLines),
          formatBulletSection(asOf !== undefined ? `地点状态（截至第${asOf + 1}章）` : '地点状态', stateLines),
        ]);
      }

      case 'faction': {
        const row = await this.prisma.faction.findFirst({
          where: { id: entityId, projectId, deletedAt: null },
          include: {
            parent: { select: { id: true, name: true } },
            states: { include: { chapter: { select: { orderIndex: true, title: true } } } },
          },
        });
        if (!row) return null;
        const anchor = formatEntityAnchor('faction', row.name, row.id);
        const coreLines = [
          `名称：${anchor} [${formatCanonBadge(row.canonStatus)}]`,
          row.aliases.length > 0 ? `别名：${row.aliases.join('、')}` : '',
          row.parent ? `上级势力：${formatEntityAnchor('faction', row.parent.name, row.parent.id)}` : '',
          row.factionType || row.narrativeRole ? `定位：${[row.factionType, row.narrativeRole].filter(Boolean).join(' / ')}` : '',
          row.summary ? `概述：${compactText(row.summary, 240)}` : '',
          row.description ? `详情：${compactText(row.description, 300)}` : '',
          row.ideology ? `理念：${compactText(row.ideology, 200)}` : '',
          row.goal ? `目标：${compactText(row.goal, 200)}` : '',
          row.structure ? `组织结构：${compactText(row.structure, 200)}` : '',
          row.resources ? `掌握资源：${compactText(row.resources, 200)}` : '',
          row.status ? `当前状态：${row.status}` : '',
        ].filter(Boolean);

        const validStates = this.filterStatesByChapterOrder(row.states, asOf).slice(0, 2);
        const stateLines = validStates.map((st) => {
          const whereWhen = st.chapter ? `截至第${st.chapter.orderIndex + 1}章` : st.stage || '阶段状态';
          const details = [
            st.status ? `状态:${st.status}` : '',
            st.powerLevel ? `实力:${st.powerLevel}` : '',
            st.goal ? `阶段目标:${st.goal}` : '',
            st.conflictSummary ? `冲突:${compactInline(st.conflictSummary, 100)}` : '',
            st.stateNote ? compactInline(st.stateNote, 100) : '',
          ].filter(Boolean).join('；');
          return `${whereWhen}：${details || '无状态详情'}`;
        });

        return joinBriefSections([
          formatBulletSection('势力设定卡', coreLines),
          formatBulletSection(asOf !== undefined ? `势力状态（截至第${asOf + 1}章）` : '势力状态', stateLines),
        ]);
      }

      case 'species': {
        const row = await this.prisma.species.findFirst({
          where: { id: entityId, projectId, deletedAt: null },
          include: {
            traits: { where: { deletedAt: null }, orderBy: { importance: 'desc' }, take: 5 },
            abilities: { where: { deletedAt: null }, orderBy: { importance: 'desc' }, take: 5 },
          },
        });
        if (!row) return null;
        const anchor = formatEntityAnchor('species', row.name, row.id);
        const coreLines = [
          `名称：${anchor} [${formatCanonBadge(row.canonStatus)}]`,
          row.aliases.length > 0 ? `别名：${row.aliases.join('、')}` : '',
          row.speciesType || row.narrativeRole ? `定位：${[row.speciesType, row.narrativeRole].filter(Boolean).join(' / ')}` : '',
          row.summary ? `概述：${compactText(row.summary, 240)}` : '',
          row.description ? `详情：${compactText(row.description, 300)}` : '',
          row.appearance ? `外形特征：${compactText(row.appearance, 200)}` : '',
          row.lifespan ? `寿命：${row.lifespan}` : '',
          row.socialStructure ? `社会形态：${compactText(row.socialStructure, 180)}` : '',
          row.rarity ? `稀有度：${row.rarity}` : '',
          row.status ? `状态：${row.status}` : '',
        ].filter(Boolean);
        const traitLines = row.traits.map((t) => `${t.name}：${compactInline(t.summary || t.description, 100)}`);
        const abilityLines = row.abilities.map((a) => `${a.name}：${compactInline(a.effect || a.summary, 100)}`);

        return joinBriefSections([
          formatBulletSection('物种设定卡', coreLines),
          formatBulletSection('种族特征', traitLines),
          formatBulletSection('种族能力', abilityLines),
        ]);
      }

      case 'story_item': {
        const row = await this.prisma.storyItem.findFirst({
          where: { id: entityId, projectId, deletedAt: null },
          include: {
            states: { include: { chapter: { select: { orderIndex: true, title: true } } } },
          },
        });
        if (!row) return null;
        const anchor = formatEntityAnchor('story_item', row.name, row.id);
        const coreLines = [
          `名称：${anchor} [${formatCanonBadge(row.canonStatus)}]`,
          row.aliases.length > 0 ? `别名：${row.aliases.join('、')}` : '',
          row.itemType || row.narrativeRole ? `定位：${[row.itemType, row.narrativeRole].filter(Boolean).join(' / ')}` : '',
          row.summary ? `概述：${compactText(row.summary, 220)}` : '',
          row.description ? `详情：${compactText(row.description, 260)}` : '',
          row.appearance ? `外观：${compactText(row.appearance, 180)}` : '',
          row.origin ? `来历：${compactText(row.origin, 180)}` : '',
          row.function || row.effect ? `功能效果：${[row.function, row.effect].filter(Boolean).join('；')}` : '',
          row.cost ? `使用代价：${compactText(row.cost, 180)}` : '',
          row.limitation ? `限制条件：${compactText(row.limitation, 180)}` : '',
          row.owner ? `默认持有者：${row.owner}` : '',
          row.location ? `默认位置：${row.location}` : '',
        ].filter(Boolean);

        const validStates = this.filterStatesByChapterOrder(row.states, asOf).slice(0, 2);
        const stateLines = validStates.map((st) => {
          const whereWhen = st.chapter ? `截至第${st.chapter.orderIndex + 1}章` : st.stage || '阶段状态';
          const details = [
            st.owner ? `持有者:${st.owner}` : '',
            st.location ? `位置:${st.location}` : '',
            st.condition ? `完好度:${st.condition}` : '',
            st.powerState ? `能量/状态:${st.powerState}` : '',
            st.stateNote ? compactInline(st.stateNote, 100) : '',
          ].filter(Boolean).join('；');
          return `${whereWhen}：${details || '无状态详情'}`;
        });

        return joinBriefSections([
          formatBulletSection('道具设定卡', coreLines),
          formatBulletSection(asOf !== undefined ? `流转状态（截至第${asOf + 1}章）` : '流转状态', stateLines),
        ]);
      }

      case 'ability': {
        const row = await this.prisma.ability.findFirst({
          where: { id: entityId, projectId, deletedAt: null },
        });
        if (!row) return null;
        const anchor = formatEntityAnchor('ability', row.name, row.id);
        const coreLines = [
          `名称：${anchor} [${formatCanonBadge(row.canonStatus)}]`,
          row.aliases.length > 0 ? `别名：${row.aliases.join('、')}` : '',
          row.abilityType || row.narrativeRole ? `定位：${[row.abilityType, row.narrativeRole].filter(Boolean).join(' / ')}` : '',
          row.summary ? `概述：${compactText(row.summary, 220)}` : '',
          row.description ? `详情：${compactText(row.description, 280)}` : '',
          row.effect ? `效果：${compactText(row.effect, 240)}` : '',
          row.cost ? `代价：${compactText(row.cost, 200)}` : '',
          row.limitation ? `限制：${compactText(row.limitation, 200)}` : '',
          row.condition ? `触发条件：${compactText(row.condition, 180)}` : '',
          row.source ? `来源：${compactText(row.source, 160)}` : '',
          row.progression ? `进阶路径：${compactText(row.progression, 180)}` : '',
          row.countermeasure ? `克制方式：${compactText(row.countermeasure, 180)}` : '',
        ].filter(Boolean);
        return formatBulletSection('能力设定卡', coreLines);
      }

      case 'world_rule': {
        const row = await this.prisma.worldRule.findFirst({
          where: { id: entityId, projectId, deletedAt: null },
        });
        if (!row) return null;
        const anchor = formatEntityAnchor('world_rule', row.title, row.id);
        const coreLines = [
          `名称：${anchor} [${formatCanonBadge(row.canonStatus)}]${row.isHardRule ? '（硬规则）' : ''}`,
          row.ruleType || row.category ? `分类：${[row.ruleType, row.category].filter(Boolean).join(' / ')}` : '',
          `优先级/状态：${row.priority} / ${row.status}`,
          row.summary ? `概述：${compactText(row.summary, 240)}` : '',
          row.content ? `正文：${compactText(row.content, 360)}` : '',
          row.condition ? `适用条件：${compactText(row.condition, 200)}` : '',
          row.effect ? `规则效应：${compactText(row.effect, 200)}` : '',
          row.cost ? `代价：${compactText(row.cost, 180)}` : '',
          row.exception ? `例外：${compactText(row.exception, 180)}` : '',
          row.violationConsequence ? `违背后果：${compactText(row.violationConsequence, 200)}` : '',
        ].filter(Boolean);
        return formatBulletSection('世界规则卡', coreLines);
      }

      case 'world_item': {
        const row = await this.prisma.worldItem.findFirst({
          where: { id: entityId, projectId, deletedAt: null },
        });
        if (!row) return null;
        const anchor = formatEntityAnchor('world_item', row.name, row.id);
        const coreLines = [
          `名称：${anchor} [${formatCanonBadge(row.canonStatus)}]`,
          `类型：${row.type}`,
          row.tags.length > 0 ? `标签：${row.tags.join('、')}` : '',
          row.summary ? `概述：${compactText(row.summary, 240)}` : '',
          row.content ? `详细设定：${compactText(row.content, 600)}` : '',
        ].filter(Boolean);
        return formatBulletSection('世界设定条', coreLines);
      }
    }
  }

  private async loadKeyRelationsSection(projectId: string, entityId: string): Promise<string> {
    const relations = await this.relationships.listConfirmedForContextByEntities(projectId, [entityId], 6);
    if (relations.length === 0) return '';
    const lines = relations.map((rel) => {
      const source = formatEntityAnchor(rel.sourceType, rel.sourceName ?? rel.sourceId, rel.sourceId);
      const target = formatEntityAnchor(rel.targetType, rel.targetName ?? rel.targetId, rel.targetId);
      const label = rel.label || rel.relationType;
      const desc = rel.description ? `（${compactInline(rel.description, 80)}）` : '';
      return `${source} -[${label}]-> ${target}${desc}`;
    });
    return formatBulletSection('关键已确认关系（节选）', lines);
  }
}
