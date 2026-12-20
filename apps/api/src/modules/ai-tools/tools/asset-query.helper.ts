import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import type { AssetType } from '../tool.types';
import { CANON_STATUS_LABELS, compactInline } from '../tool-brief-formatter';

export interface AssetIndexEntry {
  assetType: AssetType;
  id: string;
  name: string;
  aliases: string[];
  oneLiner: string;
  canonStatus: string;
  importance: number;
}

export interface AssetCandidate {
  id: string;
  name: string;
  aliases: string[];
  score: number;
}

export function normalizeMatchToken(value: string): string {
  return value.trim().toLowerCase().replace(/[\s·・\-_—–《》「」『』“”"'()（）【】[\]]+/g, '');
}

export function computeFuzzyMatchScore(query: string, name: string, aliases: readonly string[]): number {
  const qNorm = normalizeMatchToken(query);
  if (!qNorm) return 0;
  const targets = [name, ...aliases].map((item) => item.trim()).filter(Boolean);
  let best = 0;

  for (const target of targets) {
    const tNorm = normalizeMatchToken(target);
    if (!tNorm) continue;
    if (tNorm === qNorm) return 100;
    if (tNorm.startsWith(qNorm) || qNorm.startsWith(tNorm)) {
      best = Math.max(best, 85);
      continue;
    }
    if (tNorm.includes(qNorm) || qNorm.includes(tNorm)) {
      best = Math.max(best, 72);
      continue;
    }
    const qChars = new Set([...qNorm]);
    const tChars = new Set([...tNorm]);
    let overlap = 0;
    for (const ch of qChars) {
      if (tChars.has(ch)) overlap += 1;
    }
    if (overlap > 0) {
      const ratio = overlap / Math.max(qChars.size, tChars.size);
      if (ratio >= 0.4) {
        best = Math.max(best, Math.round(ratio * 60));
      }
    }
  }

  return best;
}

export function pickFuzzyCandidates<T extends { id: string; name: string; aliases: string[] }>(
  rows: readonly T[],
  query: string,
  limit = 3,
): AssetCandidate[] {
  return rows
    .map((row) => ({
      id: row.id,
      name: row.name,
      aliases: row.aliases,
      score: computeFuzzyMatchScore(query, row.name, row.aliases),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'zh-Hans-CN'))
    .slice(0, limit);
}

export function formatCanonBadge(status: string): string {
  return CANON_STATUS_LABELS[status] ?? status;
}

@Injectable()
export class AssetQueryHelper {
  constructor(private readonly prisma: PrismaService) {}

  async listIndexEntries(
    projectId: string,
    assetType: AssetType,
    keyword?: string,
    take = 30,
  ): Promise<AssetIndexEntry[]> {
    const kw = keyword?.trim();
    const orderBy = [{ importance: 'desc' as const }, { updatedAt: 'desc' as const }, { id: 'asc' as const }];
    const fetchTake = kw ? Math.min(200, Math.max(take * 4, 60)) : take;

    const filterByKeyword = <T extends { name: string; aliases?: string[]; oneLiner: string }>(entries: T[]): T[] => {
      if (!kw) return entries.slice(0, take);
      const qLower = kw.toLowerCase();
      return entries
        .filter((item) => item.name.toLowerCase().includes(qLower)
          || (item.aliases ?? []).some((alias) => alias.toLowerCase().includes(qLower))
          || item.oneLiner.toLowerCase().includes(qLower))
        .slice(0, take);
    };

    switch (assetType) {
      case 'character': {
        const rows = await this.prisma.character.findMany({
          where: { projectId, deletedAt: null },
          orderBy,
          take: fetchTake,
          select: {
            id: true,
            name: true,
            aliases: true,
            role: true,
            roleType: true,
            personality: true,
            lifeStatus: true,
            canonStatus: true,
            importance: true,
          },
        });
        return filterByKeyword(rows.map((row) => ({
          assetType,
          id: row.id,
          name: row.name,
          aliases: row.aliases ?? [],
          oneLiner: compactInline([row.roleType, row.role, row.lifeStatus, row.personality].filter(Boolean).join(' · '), 60) || '暂无简介',
          canonStatus: row.canonStatus,
          importance: row.importance,
        })));
      }
      case 'location': {
        const rows = await this.prisma.location.findMany({
          where: { projectId, deletedAt: null },
          orderBy,
          take: fetchTake,
          select: {
            id: true,
            name: true,
            aliases: true,
            locationType: true,
            narrativeRole: true,
            summary: true,
            lifecycleStatus: true,
            canonStatus: true,
            importance: true,
          },
        });
        return filterByKeyword(rows.map((row) => ({
          assetType,
          id: row.id,
          name: row.name,
          aliases: row.aliases ?? [],
          oneLiner: compactInline([row.locationType, row.narrativeRole, row.summary, row.lifecycleStatus].filter(Boolean).join(' · '), 60) || '暂无简介',
          canonStatus: row.canonStatus,
          importance: row.importance,
        })));
      }
      case 'faction': {
        const rows = await this.prisma.faction.findMany({
          where: { projectId, deletedAt: null },
          orderBy,
          take: fetchTake,
          select: {
            id: true,
            name: true,
            aliases: true,
            factionType: true,
            narrativeRole: true,
            summary: true,
            status: true,
            canonStatus: true,
            importance: true,
          },
        });
        return filterByKeyword(rows.map((row) => ({
          assetType,
          id: row.id,
          name: row.name,
          aliases: row.aliases ?? [],
          oneLiner: compactInline([row.factionType, row.narrativeRole, row.summary, row.status].filter(Boolean).join(' · '), 60) || '暂无简介',
          canonStatus: row.canonStatus,
          importance: row.importance,
        })));
      }
      case 'species': {
        const rows = await this.prisma.species.findMany({
          where: { projectId, deletedAt: null },
          orderBy,
          take: fetchTake,
          select: {
            id: true,
            name: true,
            aliases: true,
            speciesType: true,
            narrativeRole: true,
            summary: true,
            status: true,
            canonStatus: true,
            importance: true,
          },
        });
        return filterByKeyword(rows.map((row) => ({
          assetType,
          id: row.id,
          name: row.name,
          aliases: row.aliases ?? [],
          oneLiner: compactInline([row.speciesType, row.narrativeRole, row.summary, row.status].filter(Boolean).join(' · '), 60) || '暂无简介',
          canonStatus: row.canonStatus,
          importance: row.importance,
        })));
      }
      case 'story_item': {
        const rows = await this.prisma.storyItem.findMany({
          where: { projectId, deletedAt: null },
          orderBy,
          take: fetchTake,
          select: {
            id: true,
            name: true,
            aliases: true,
            itemType: true,
            narrativeRole: true,
            summary: true,
            owner: true,
            lifecycleStatus: true,
            canonStatus: true,
            importance: true,
          },
        });
        return filterByKeyword(rows.map((row) => ({
          assetType,
          id: row.id,
          name: row.name,
          aliases: row.aliases ?? [],
          oneLiner: compactInline([row.itemType, row.owner ? `持有:${row.owner}` : null, row.summary, row.lifecycleStatus].filter(Boolean).join(' · '), 60) || '暂无简介',
          canonStatus: row.canonStatus,
          importance: row.importance,
        })));
      }
      case 'ability': {
        const rows = await this.prisma.ability.findMany({
          where: { projectId, deletedAt: null },
          orderBy,
          take: fetchTake,
          select: {
            id: true,
            name: true,
            aliases: true,
            abilityType: true,
            narrativeRole: true,
            summary: true,
            cost: true,
            canonStatus: true,
            importance: true,
          },
        });
        return filterByKeyword(rows.map((row) => ({
          assetType,
          id: row.id,
          name: row.name,
          aliases: row.aliases ?? [],
          oneLiner: compactInline([row.abilityType, row.summary, row.cost ? `代价:${row.cost}` : null].filter(Boolean).join(' · '), 60) || '暂无简介',
          canonStatus: row.canonStatus,
          importance: row.importance,
        })));
      }
      case 'world_rule': {
        const rows = await this.prisma.worldRule.findMany({
          where: { projectId, deletedAt: null },
          orderBy,
          take: fetchTake,
          select: {
            id: true,
            title: true,
            ruleType: true,
            category: true,
            summary: true,
            isHardRule: true,
            status: true,
            canonStatus: true,
            importance: true,
          },
        });
        return filterByKeyword(rows.map((row) => ({
          assetType,
          id: row.id,
          name: row.title,
          aliases: [],
          oneLiner: compactInline([row.isHardRule ? '硬规则' : null, row.ruleType, row.category, row.summary].filter(Boolean).join(' · '), 60) || '暂无简介',
          canonStatus: row.canonStatus,
          importance: row.importance,
        })));
      }
      case 'world_item': {
        const rows = await this.prisma.worldItem.findMany({
          where: { projectId, deletedAt: null },
          orderBy,
          take: fetchTake,
          select: {
            id: true,
            name: true,
            type: true,
            summary: true,
            tags: true,
            canonStatus: true,
            importance: true,
          },
        });
        return filterByKeyword(rows.map((row) => ({
          assetType,
          id: row.id,
          name: row.name,
          aliases: row.tags ?? [],
          oneLiner: compactInline([row.type, row.summary].filter(Boolean).join(' · '), 60) || '暂无简介',
          canonStatus: row.canonStatus,
          importance: row.importance,
        })));
      }
    }
  }

  async listAllAssetNames(projectId: string): Promise<Array<{ assetType: AssetType; id: string; name: string; aliases: string[] }>> {
    const [characters, locations, factions, species, storyItems, abilities, worldRules, worldItems] = await Promise.all([
      this.prisma.character.findMany({ where: { projectId, deletedAt: null }, select: { id: true, name: true, aliases: true } }),
      this.prisma.location.findMany({ where: { projectId, deletedAt: null }, select: { id: true, name: true, aliases: true } }),
      this.prisma.faction.findMany({ where: { projectId, deletedAt: null }, select: { id: true, name: true, aliases: true } }),
      this.prisma.species.findMany({ where: { projectId, deletedAt: null }, select: { id: true, name: true, aliases: true } }),
      this.prisma.storyItem.findMany({ where: { projectId, deletedAt: null }, select: { id: true, name: true, aliases: true } }),
      this.prisma.ability.findMany({ where: { projectId, deletedAt: null }, select: { id: true, name: true, aliases: true } }),
      this.prisma.worldRule.findMany({ where: { projectId, deletedAt: null }, select: { id: true, title: true } }),
      this.prisma.worldItem.findMany({ where: { projectId, deletedAt: null }, select: { id: true, name: true, tags: true } }),
    ]);

    return [
      ...characters.map((row) => ({ assetType: 'character' as const, id: row.id, name: row.name, aliases: row.aliases ?? [] })),
      ...locations.map((row) => ({ assetType: 'location' as const, id: row.id, name: row.name, aliases: row.aliases ?? [] })),
      ...factions.map((row) => ({ assetType: 'faction' as const, id: row.id, name: row.name, aliases: row.aliases ?? [] })),
      ...species.map((row) => ({ assetType: 'species' as const, id: row.id, name: row.name, aliases: row.aliases ?? [] })),
      ...storyItems.map((row) => ({ assetType: 'story_item' as const, id: row.id, name: row.name, aliases: row.aliases ?? [] })),
      ...abilities.map((row) => ({ assetType: 'ability' as const, id: row.id, name: row.name, aliases: row.aliases ?? [] })),
      ...worldRules.map((row) => ({ assetType: 'world_rule' as const, id: row.id, name: row.title, aliases: [] })),
      ...worldItems.map((row) => ({ assetType: 'world_item' as const, id: row.id, name: row.name, aliases: row.tags ?? [] })),
    ];
  }
}
