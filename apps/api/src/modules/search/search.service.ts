import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  SEARCH_SCOPES,
  type ProjectSearchResponse,
  type SearchHitItem,
  type SearchScope,
} from '@ai-novel/shared-types';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

export interface ProjectSearchQuery {
  q?: string;
  scopes?: string | string[];
  limit?: string | number;
}

const MIN_QUERY_LENGTH = 1;
const MAX_QUERY_LENGTH = 100;
const DEFAULT_LIMIT = 20;
const MIN_LIMIT = 1;
const MAX_LIMIT = 50;
const DEFAULT_SNIPPET_WINDOW = 120;
const MAX_SNIPPET_WINDOW = 140;

const SCORE_PRIMARY_EXACT = 100;
const SCORE_PRIMARY_CONTAINS = 80;
const SCORE_SECONDARY_CONTAINS = 60;
const SCORE_DETAIL_CONTAINS = 40;

const SEARCH_SCOPE_SET = new Set<string>(SEARCH_SCOPES);
const SCOPE_RANK: Record<SearchScope, number> = Object.fromEntries(
  SEARCH_SCOPES.map((scope, index) => [scope, index]),
) as Record<SearchScope, number>;

type MatchTier = 'primary' | 'secondary' | 'detail';

type FieldCandidate =
  | { field: string; tier: MatchTier; value: string | null | undefined; values?: never }
  | { field: string; tier: MatchTier; values: readonly string[] | null | undefined; value?: never };

type FieldMatch = {
  matchedField: string;
  score: number;
  snippet: string;
};

type ContainsFilter = {
  contains: string;
  mode: 'insensitive';
};

function containsInsensitive(query: string): ContainsFilter {
  return { contains: query, mode: 'insensitive' };
}

function parseQueryText(value: unknown): string {
  if (typeof value !== 'string') {
    throw new BadRequestException(
      `q is required and must be a string between ${MIN_QUERY_LENGTH} and ${MAX_QUERY_LENGTH} characters`,
    );
  }
  const trimmed = value.trim();
  if (trimmed.length < MIN_QUERY_LENGTH || trimmed.length > MAX_QUERY_LENGTH) {
    throw new BadRequestException(
      `q must be between ${MIN_QUERY_LENGTH} and ${MAX_QUERY_LENGTH} characters`,
    );
  }
  return trimmed;
}

function parseScopes(value: unknown): SearchScope[] {
  if (value === undefined) return [...SEARCH_SCOPES];

  let rawTokens: string[];
  if (typeof value === 'string') {
    if (value.trim().length === 0) return [...SEARCH_SCOPES];
    rawTokens = value.split(',');
  } else if (Array.isArray(value)) {
    if (value.length === 0) return [...SEARCH_SCOPES];
    rawTokens = [];
    for (const item of value) {
      if (typeof item !== 'string') {
        throw new BadRequestException(`scopes must be a comma-separated list of ${SEARCH_SCOPES.join(', ')}`);
      }
      rawTokens.push(...item.split(','));
    }
  } else {
    throw new BadRequestException(`scopes must be a comma-separated list of ${SEARCH_SCOPES.join(', ')}`);
  }

  const deduped: SearchScope[] = [];
  const seen = new Set<SearchScope>();
  for (const token of rawTokens) {
    const scope = token.trim();
    if (!scope || !SEARCH_SCOPE_SET.has(scope)) {
      throw new BadRequestException(
        `Invalid search scope "${scope}". Allowed scopes: ${SEARCH_SCOPES.join(', ')}`,
      );
    }
    const typedScope = scope as SearchScope;
    if (!seen.has(typedScope)) {
      seen.add(typedScope);
      deduped.push(typedScope);
    }
  }

  if (deduped.length === 0) {
    throw new BadRequestException(`scopes must include at least one of: ${SEARCH_SCOPES.join(', ')}`);
  }
  return deduped;
}

function parseLimit(value: unknown): number {
  if (value === undefined) return DEFAULT_LIMIT;
  let parsed: number;
  if (typeof value === 'number') {
    parsed = value;
  } else if (typeof value === 'string' && /^\d+$/.test(value)) {
    parsed = Number(value);
  } else {
    throw new BadRequestException(`limit must be an integer between ${MIN_LIMIT} and ${MAX_LIMIT}`);
  }
  if (!Number.isSafeInteger(parsed) || parsed < MIN_LIMIT || parsed > MAX_LIMIT) {
    throw new BadRequestException(`limit must be an integer between ${MIN_LIMIT} and ${MAX_LIMIT}`);
  }
  return parsed;
}

function nonEmpty(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toMillis(value: Date | string): number {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

export function buildSnippet(text: string, query: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';

  const normalizedQuery = query.replace(/\s+/g, ' ').trim();
  const windowSize = Math.max(
    DEFAULT_SNIPPET_WINDOW,
    Math.min(MAX_SNIPPET_WINDOW, normalizedQuery.length + 40),
  );
  if (normalized.length <= windowSize) {
    return normalized;
  }

  const lowerText = normalized.toLowerCase();
  const lowerQuery = normalizedQuery.toLowerCase();
  const matchIndex = lowerQuery.length > 0 ? lowerText.indexOf(lowerQuery) : -1;
  if (matchIndex === -1) {
    return `${normalized.slice(0, windowSize).trimEnd()}...`;
  }

  const beforeBudget = Math.floor((windowSize - lowerQuery.length) / 2);
  let start = Math.max(0, matchIndex - beforeBudget);
  let end = start + windowSize;
  if (end > normalized.length) {
    end = normalized.length;
    start = Math.max(0, end - windowSize);
  }

  let slice = normalized.slice(start, end);
  if (start > 0) slice = slice.trimStart();
  if (end < normalized.length) slice = slice.trimEnd();

  return `${start > 0 ? '...' : ''}${slice}${end < normalized.length ? '...' : ''}`;
}

function scoreMatchedValue(text: string, tier: MatchTier, queryLower: string): number {
  if (tier === 'primary') {
    return text.trim().toLowerCase() === queryLower
      ? SCORE_PRIMARY_EXACT
      : SCORE_PRIMARY_CONTAINS;
  }
  return tier === 'secondary' ? SCORE_SECONDARY_CONTAINS : SCORE_DETAIL_CONTAINS;
}

function pickBestMatch(candidates: readonly FieldCandidate[], query: string): FieldMatch | null {
  const queryLower = query.toLowerCase();
  let best: { field: string; score: number; text: string } | null = null;

  for (const candidate of candidates) {
    if (candidate.values) {
      for (const item of candidate.values) {
        if (typeof item !== 'string' || !item.toLowerCase().includes(queryLower)) continue;
        const score = scoreMatchedValue(item, candidate.tier, queryLower);
        if (!best || score > best.score) {
          best = { field: candidate.field, score, text: item };
        }
      }
      continue;
    }

    const value = candidate.value;
    if (typeof value !== 'string' || !value.toLowerCase().includes(queryLower)) continue;
    const score = scoreMatchedValue(value, candidate.tier, queryLower);
    if (!best || score > best.score) {
      best = { field: candidate.field, score, text: value };
    }
  }

  if (!best) return null;
  return {
    matchedField: best.field,
    score: best.score,
    snippet: buildSnippet(best.text, query),
  };
}

function arrayHasSubstring(values: readonly string[] | null | undefined, queryLower: string): boolean {
  if (!Array.isArray(values) || values.length === 0) return false;
  return values.some((item) => typeof item === 'string' && item.toLowerCase().includes(queryLower));
}

function mergeArrayRows<T extends { id: string }>(
  scalarRows: T[],
  arrayRows: Array<Partial<T> & { id: string }>,
  getValues: (row: Partial<T>) => readonly string[] | null | undefined,
  queryLower: string,
): Array<Partial<T> & { id: string }> {
  const merged = new Map<string, Partial<T> & { id: string }>();
  for (const row of scalarRows) {
    merged.set(row.id, row);
  }
  for (const row of arrayRows) {
    if (merged.has(row.id)) continue;
    if (arrayHasSubstring(getValues(row), queryLower)) {
      merged.set(row.id, row);
    }
  }
  return [...merged.values()];
}

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(projectId: string, query: ProjectSearchQuery = {}): Promise<ProjectSearchResponse> {
    const normalizedQuery = parseQueryText(query?.q);
    const scopes = parseScopes(query?.scopes);
    const limit = parseLimit(query?.limit);

    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true },
    });
    if (!project) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }

    const scopeResults = await Promise.all(
      scopes.map(async (scope) => {
        const hits = await this.searchScope(projectId, scope, normalizedQuery);
        return [scope, hits] as const;
      }),
    );

    const totalsByScope: Partial<Record<SearchScope, number>> = {};
    const allHits: SearchHitItem[] = [];
    let total = 0;

    for (const [scope, hits] of scopeResults) {
      totalsByScope[scope] = hits.length;
      total += hits.length;
      allHits.push(...hits);
    }

    allHits.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const timeDiff = toMillis(b.updatedAt) - toMillis(a.updatedAt);
      if (timeDiff !== 0) return timeDiff;
      const scopeDiff = SCOPE_RANK[a.scope] - SCOPE_RANK[b.scope];
      if (scopeDiff !== 0) return scopeDiff;
      return a.id.localeCompare(b.id);
    });

    return {
      projectId: project.id,
      query: normalizedQuery,
      scopes,
      limit,
      total,
      totalsByScope,
      items: allHits.slice(0, limit),
    };
  }

  private searchScope(
    projectId: string,
    scope: SearchScope,
    query: string,
  ): Promise<SearchHitItem[]> {
    switch (scope) {
      case 'chapters':
        return this.searchChapters(projectId, query);
      case 'scenes':
        return this.searchScenes(projectId, query);
      case 'entities':
        return this.searchEntities(projectId, query);
      case 'memories':
        return this.searchMemories(projectId, query);
      case 'plans':
        return this.searchPlans(projectId, query);
    }
  }

  private async searchChapters(projectId: string, query: string): Promise<SearchHitItem[]> {
    const chapters = await this.prisma.chapter.findMany({
      where: { projectId, deletedAt: null },
      select: {
        id: true,
        volumeId: true,
        title: true,
        plannedTitle: true,
        summary: true,
        orderIndex: true,
        currentVersionId: true,
        updatedAt: true,
      },
    });

    const currentVersionIds = chapters
      .map((chapter) => chapter.currentVersionId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);

    const activeVersions =
      currentVersionIds.length > 0
        ? await this.prisma.chapterVersion.findMany({
            where: {
              id: { in: currentVersionIds },
              content: containsInsensitive(query),
            },
            select: {
              id: true,
              chapterId: true,
              content: true,
            },
          })
        : [];

    const versionById = new Map(activeVersions.map((version) => [version.id, version]));
    const hits: SearchHitItem[] = [];

    for (const chapter of chapters) {
      const version = chapter.currentVersionId
        ? versionById.get(chapter.currentVersionId)
        : undefined;
      const activeContent = version && version.chapterId === chapter.id ? version.content : null;

      const match = pickBestMatch(
        [
          { field: 'title', tier: 'primary', value: chapter.title },
          { field: 'plannedTitle', tier: 'primary', value: chapter.plannedTitle },
          { field: 'summary', tier: 'secondary', value: chapter.summary },
          { field: 'content', tier: 'detail', value: activeContent },
        ],
        query,
      );
      if (!match) continue;

      const title =
        nonEmpty(chapter.title) ??
        nonEmpty(chapter.plannedTitle) ??
        `第 ${chapter.orderIndex + 1} 章`;
      const planned = nonEmpty(chapter.plannedTitle);
      const subtitle = planned && planned !== title ? planned : `第 ${chapter.orderIndex + 1} 章`;

      hits.push({
        scope: 'chapters',
        hitType: 'chapter',
        id: chapter.id,
        title,
        subtitle,
        chapterId: chapter.id,
        sceneId: null,
        volumeId: chapter.volumeId ?? null,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(chapter.updatedAt),
      });
    }

    return hits;
  }

  private async searchScenes(projectId: string, query: string): Promise<SearchHitItem[]> {
    const scenes = await this.prisma.scene.findMany({
      where: { projectId, deletedAt: null },
      select: {
        id: true,
        chapterId: true,
        title: true,
        goal: true,
        orderIndex: true,
        currentVersionId: true,
        updatedAt: true,
      },
    });

    const currentVersionIds = scenes
      .map((scene) => scene.currentVersionId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);

    const activeVersions =
      currentVersionIds.length > 0
        ? await this.prisma.sceneVersion.findMany({
            where: {
              projectId,
              deletedAt: null,
              id: { in: currentVersionIds },
              content: containsInsensitive(query),
            },
            select: {
              id: true,
              sceneId: true,
              content: true,
            },
          })
        : [];

    const versionById = new Map(activeVersions.map((version) => [version.id, version]));
    const hits: SearchHitItem[] = [];

    for (const scene of scenes) {
      const version = scene.currentVersionId ? versionById.get(scene.currentVersionId) : undefined;
      const activeContent = version && version.sceneId === scene.id ? version.content : null;

      const match = pickBestMatch(
        [
          { field: 'title', tier: 'primary', value: scene.title },
          { field: 'goal', tier: 'secondary', value: scene.goal },
          { field: 'content', tier: 'detail', value: activeContent },
        ],
        query,
      );
      if (!match) continue;

      const title = nonEmpty(scene.title) ?? `场景 ${scene.orderIndex + 1}`;
      hits.push({
        scope: 'scenes',
        hitType: 'scene',
        id: scene.id,
        title,
        subtitle: `场景 ${scene.orderIndex + 1}`,
        chapterId: scene.chapterId,
        sceneId: scene.id,
        volumeId: null,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(scene.updatedAt),
      });
    }

    return hits;
  }

  private async searchEntities(projectId: string, query: string): Promise<SearchHitItem[]> {
    const queryLower = query.toLowerCase();
    const filter = containsInsensitive(query);

    const [
      characterScalar,
      characterAliases,
      locationScalar,
      locationAliases,
      factionScalar,
      factionAliases,
      speciesScalar,
      speciesAliases,
      storyItemScalar,
      storyItemAliases,
      abilityScalar,
      abilityAliases,
      worldRules,
      worldItemScalar,
      worldItemTags,
    ] = await Promise.all([
      this.prisma.character.findMany({
        where: {
          projectId,
          deletedAt: null,
          OR: [
            { name: filter },
            { role: filter },
            { roleType: filter },
            { personality: filter },
            { motivation: filter },
            { background: filter },
            { appearance: filter },
            { arc: filter },
          ],
        },
        select: {
          id: true,
          name: true,
          aliases: true,
          role: true,
          roleType: true,
          personality: true,
          motivation: true,
          background: true,
          appearance: true,
          arc: true,
          updatedAt: true,
        },
      }),
      this.prisma.character.findMany({
        where: { projectId, deletedAt: null, aliases: { isEmpty: false } },
        select: {
          id: true,
          name: true,
          aliases: true,
          role: true,
          roleType: true,
          updatedAt: true,
        },
      }),
      this.prisma.location.findMany({
        where: {
          projectId,
          deletedAt: null,
          OR: [{ name: filter }, { summary: filter }, { description: filter }],
        },
        select: {
          id: true,
          name: true,
          aliases: true,
          locationType: true,
          narrativeRole: true,
          summary: true,
          description: true,
          updatedAt: true,
        },
      }),
      this.prisma.location.findMany({
        where: { projectId, deletedAt: null, aliases: { isEmpty: false } },
        select: {
          id: true,
          name: true,
          aliases: true,
          locationType: true,
          narrativeRole: true,
          updatedAt: true,
        },
      }),
      this.prisma.faction.findMany({
        where: {
          projectId,
          deletedAt: null,
          OR: [
            { name: filter },
            { summary: filter },
            { description: filter },
            { ideology: filter },
            { goal: filter },
          ],
        },
        select: {
          id: true,
          name: true,
          aliases: true,
          factionType: true,
          narrativeRole: true,
          summary: true,
          description: true,
          ideology: true,
          goal: true,
          updatedAt: true,
        },
      }),
      this.prisma.faction.findMany({
        where: { projectId, deletedAt: null, aliases: { isEmpty: false } },
        select: {
          id: true,
          name: true,
          aliases: true,
          factionType: true,
          narrativeRole: true,
          updatedAt: true,
        },
      }),
      this.prisma.species.findMany({
        where: {
          projectId,
          deletedAt: null,
          OR: [{ name: filter }, { summary: filter }, { description: filter }],
        },
        select: {
          id: true,
          name: true,
          aliases: true,
          speciesType: true,
          narrativeRole: true,
          summary: true,
          description: true,
          updatedAt: true,
        },
      }),
      this.prisma.species.findMany({
        where: { projectId, deletedAt: null, aliases: { isEmpty: false } },
        select: {
          id: true,
          name: true,
          aliases: true,
          speciesType: true,
          narrativeRole: true,
          updatedAt: true,
        },
      }),
      this.prisma.storyItem.findMany({
        where: {
          projectId,
          deletedAt: null,
          OR: [{ name: filter }, { summary: filter }, { description: filter }],
        },
        select: {
          id: true,
          name: true,
          aliases: true,
          itemType: true,
          narrativeRole: true,
          summary: true,
          description: true,
          updatedAt: true,
        },
      }),
      this.prisma.storyItem.findMany({
        where: { projectId, deletedAt: null, aliases: { isEmpty: false } },
        select: {
          id: true,
          name: true,
          aliases: true,
          itemType: true,
          narrativeRole: true,
          updatedAt: true,
        },
      }),
      this.prisma.ability.findMany({
        where: {
          projectId,
          deletedAt: null,
          OR: [{ name: filter }, { summary: filter }, { description: filter }, { effect: filter }],
        },
        select: {
          id: true,
          name: true,
          aliases: true,
          abilityType: true,
          narrativeRole: true,
          summary: true,
          description: true,
          effect: true,
          updatedAt: true,
        },
      }),
      this.prisma.ability.findMany({
        where: { projectId, deletedAt: null, aliases: { isEmpty: false } },
        select: {
          id: true,
          name: true,
          aliases: true,
          abilityType: true,
          narrativeRole: true,
          updatedAt: true,
        },
      }),
      this.prisma.worldRule.findMany({
        where: {
          projectId,
          deletedAt: null,
          OR: [
            { title: filter },
            { summary: filter },
            { content: filter },
            { condition: filter },
            { effect: filter },
          ],
        },
        select: {
          id: true,
          title: true,
          ruleType: true,
          category: true,
          summary: true,
          content: true,
          condition: true,
          effect: true,
          updatedAt: true,
        },
      }),
      this.prisma.worldItem.findMany({
        where: {
          projectId,
          deletedAt: null,
          OR: [{ name: filter }, { summary: filter }, { content: filter }],
        },
        select: {
          id: true,
          type: true,
          name: true,
          summary: true,
          content: true,
          tags: true,
          updatedAt: true,
        },
      }),
      this.prisma.worldItem.findMany({
        where: { projectId, deletedAt: null, tags: { isEmpty: false } },
        select: {
          id: true,
          type: true,
          name: true,
          tags: true,
          updatedAt: true,
        },
      }),
    ]);

    const hits: SearchHitItem[] = [];

    for (const row of mergeArrayRows(characterScalar, characterAliases, (r) => r.aliases, queryLower)) {
      const match = pickBestMatch(
        [
          { field: 'name', tier: 'primary', value: row.name },
          { field: 'aliases', tier: 'primary', values: row.aliases },
          { field: 'role', tier: 'secondary', value: row.role },
          { field: 'roleType', tier: 'secondary', value: row.roleType },
          { field: 'personality', tier: 'detail', value: row.personality },
          { field: 'motivation', tier: 'detail', value: row.motivation },
          { field: 'background', tier: 'detail', value: row.background },
          { field: 'appearance', tier: 'detail', value: row.appearance },
          { field: 'arc', tier: 'detail', value: row.arc },
        ],
        query,
      );
      if (!match) continue;
      hits.push({
        scope: 'entities',
        hitType: 'character',
        id: row.id,
        title: nonEmpty(row.name) ?? '未命名角色',
        subtitle: nonEmpty(row.role) ?? nonEmpty(row.roleType),
        chapterId: null,
        sceneId: null,
        volumeId: null,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(row.updatedAt!),
      });
    }

    for (const row of mergeArrayRows(locationScalar, locationAliases, (r) => r.aliases, queryLower)) {
      const match = pickBestMatch(
        [
          { field: 'name', tier: 'primary', value: row.name },
          { field: 'aliases', tier: 'primary', values: row.aliases },
          { field: 'summary', tier: 'secondary', value: row.summary },
          { field: 'description', tier: 'detail', value: row.description },
        ],
        query,
      );
      if (!match) continue;
      hits.push({
        scope: 'entities',
        hitType: 'location',
        id: row.id,
        title: nonEmpty(row.name) ?? '未命名地点',
        subtitle: nonEmpty(row.locationType) ?? nonEmpty(row.narrativeRole),
        chapterId: null,
        sceneId: null,
        volumeId: null,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(row.updatedAt!),
      });
    }

    for (const row of mergeArrayRows(factionScalar, factionAliases, (r) => r.aliases, queryLower)) {
      const match = pickBestMatch(
        [
          { field: 'name', tier: 'primary', value: row.name },
          { field: 'aliases', tier: 'primary', values: row.aliases },
          { field: 'summary', tier: 'secondary', value: row.summary },
          { field: 'goal', tier: 'secondary', value: row.goal },
          { field: 'ideology', tier: 'detail', value: row.ideology },
          { field: 'description', tier: 'detail', value: row.description },
        ],
        query,
      );
      if (!match) continue;
      hits.push({
        scope: 'entities',
        hitType: 'faction',
        id: row.id,
        title: nonEmpty(row.name) ?? '未命名势力',
        subtitle: nonEmpty(row.factionType) ?? nonEmpty(row.narrativeRole),
        chapterId: null,
        sceneId: null,
        volumeId: null,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(row.updatedAt!),
      });
    }

    for (const row of mergeArrayRows(speciesScalar, speciesAliases, (r) => r.aliases, queryLower)) {
      const match = pickBestMatch(
        [
          { field: 'name', tier: 'primary', value: row.name },
          { field: 'aliases', tier: 'primary', values: row.aliases },
          { field: 'summary', tier: 'secondary', value: row.summary },
          { field: 'description', tier: 'detail', value: row.description },
        ],
        query,
      );
      if (!match) continue;
      hits.push({
        scope: 'entities',
        hitType: 'species',
        id: row.id,
        title: nonEmpty(row.name) ?? '未命名物种',
        subtitle: nonEmpty(row.speciesType) ?? nonEmpty(row.narrativeRole),
        chapterId: null,
        sceneId: null,
        volumeId: null,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(row.updatedAt!),
      });
    }

    for (const row of mergeArrayRows(storyItemScalar, storyItemAliases, (r) => r.aliases, queryLower)) {
      const match = pickBestMatch(
        [
          { field: 'name', tier: 'primary', value: row.name },
          { field: 'aliases', tier: 'primary', values: row.aliases },
          { field: 'summary', tier: 'secondary', value: row.summary },
          { field: 'description', tier: 'detail', value: row.description },
        ],
        query,
      );
      if (!match) continue;
      hits.push({
        scope: 'entities',
        hitType: 'story_item',
        id: row.id,
        title: nonEmpty(row.name) ?? '未命名物品',
        subtitle: nonEmpty(row.itemType) ?? nonEmpty(row.narrativeRole),
        chapterId: null,
        sceneId: null,
        volumeId: null,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(row.updatedAt!),
      });
    }

    for (const row of mergeArrayRows(abilityScalar, abilityAliases, (r) => r.aliases, queryLower)) {
      const match = pickBestMatch(
        [
          { field: 'name', tier: 'primary', value: row.name },
          { field: 'aliases', tier: 'primary', values: row.aliases },
          { field: 'summary', tier: 'secondary', value: row.summary },
          { field: 'description', tier: 'detail', value: row.description },
          { field: 'effect', tier: 'detail', value: row.effect },
        ],
        query,
      );
      if (!match) continue;
      hits.push({
        scope: 'entities',
        hitType: 'ability',
        id: row.id,
        title: nonEmpty(row.name) ?? '未命名能力',
        subtitle: nonEmpty(row.abilityType) ?? nonEmpty(row.narrativeRole),
        chapterId: null,
        sceneId: null,
        volumeId: null,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(row.updatedAt!),
      });
    }

    for (const row of worldRules) {
      const match = pickBestMatch(
        [
          { field: 'title', tier: 'primary', value: row.title },
          { field: 'summary', tier: 'secondary', value: row.summary },
          { field: 'content', tier: 'detail', value: row.content },
          { field: 'condition', tier: 'detail', value: row.condition },
          { field: 'effect', tier: 'detail', value: row.effect },
        ],
        query,
      );
      if (!match) continue;
      hits.push({
        scope: 'entities',
        hitType: 'world_rule',
        id: row.id,
        title: nonEmpty(row.title) ?? '未命名规则',
        subtitle: nonEmpty(row.category) ?? nonEmpty(row.ruleType),
        chapterId: null,
        sceneId: null,
        volumeId: null,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(row.updatedAt),
      });
    }

    for (const row of mergeArrayRows(worldItemScalar, worldItemTags, (r) => r.tags, queryLower)) {
      const match = pickBestMatch(
        [
          { field: 'name', tier: 'primary', value: row.name },
          { field: 'summary', tier: 'secondary', value: row.summary },
          { field: 'tags', tier: 'secondary', values: row.tags },
          { field: 'content', tier: 'detail', value: row.content },
        ],
        query,
      );
      if (!match) continue;
      hits.push({
        scope: 'entities',
        hitType: 'world_item',
        id: row.id,
        title: nonEmpty(row.name) ?? '未命名设定项',
        subtitle: nonEmpty(row.type),
        chapterId: null,
        sceneId: null,
        volumeId: null,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(row.updatedAt!),
      });
    }

    return hits;
  }

  private async searchMemories(projectId: string, query: string): Promise<SearchHitItem[]> {
    const filter = containsInsensitive(query);
    const memories = await this.prisma.memoryEntry.findMany({
      where: {
        projectId,
        deletedAt: null,
        OR: [{ title: filter }, { content: filter }, { evidenceSummary: filter }],
      },
      select: {
        id: true,
        type: true,
        title: true,
        content: true,
        evidenceSummary: true,
        originChapterId: true,
        originSceneId: true,
        updatedAt: true,
      },
    });

    const hits: SearchHitItem[] = [];
    for (const row of memories) {
      const match = pickBestMatch(
        [
          { field: 'title', tier: 'primary', value: row.title },
          { field: 'evidenceSummary', tier: 'secondary', value: row.evidenceSummary },
          { field: 'content', tier: 'detail', value: row.content },
        ],
        query,
      );
      if (!match) continue;

      hits.push({
        scope: 'memories',
        hitType: 'memory',
        id: row.id,
        title: nonEmpty(row.title) ?? '未命名记忆',
        subtitle: nonEmpty(row.type),
        chapterId: row.originChapterId ?? null,
        sceneId: row.originSceneId ?? null,
        volumeId: null,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(row.updatedAt),
      });
    }

    return hits;
  }

  private async searchPlans(projectId: string, query: string): Promise<SearchHitItem[]> {
    const filter = containsInsensitive(query);
    const [volumes, chapterPlans, scenePlans] = await Promise.all([
      this.prisma.volume.findMany({
        where: {
          projectId,
          deletedAt: null,
          OR: [{ title: filter }, { summary: filter }, { goal: filter }],
        },
        select: {
          id: true,
          title: true,
          orderIndex: true,
          summary: true,
          goal: true,
          updatedAt: true,
        },
      }),
      this.prisma.chapterPlan.findMany({
        where: {
          projectId,
          deletedAt: null,
          OR: [{ title: filter }, { goal: filter }, { outline: filter }],
        },
        select: {
          id: true,
          volumeId: true,
          chapterId: true,
          title: true,
          goal: true,
          outline: true,
          orderIndex: true,
          updatedAt: true,
        },
      }),
      this.prisma.scenePlan.findMany({
        where: {
          projectId,
          deletedAt: null,
          OR: [{ title: filter }, { goal: filter }, { outline: filter }, { conflict: filter }],
        },
        select: {
          id: true,
          chapterId: true,
          sceneId: true,
          title: true,
          goal: true,
          outline: true,
          conflict: true,
          orderIndex: true,
          updatedAt: true,
        },
      }),
    ]);

    const hits: SearchHitItem[] = [];

    for (const volume of volumes) {
      const match = pickBestMatch(
        [
          { field: 'title', tier: 'primary', value: volume.title },
          { field: 'summary', tier: 'secondary', value: volume.summary },
          { field: 'goal', tier: 'secondary', value: volume.goal },
        ],
        query,
      );
      if (!match) continue;

      hits.push({
        scope: 'plans',
        hitType: 'volume',
        id: volume.id,
        title: nonEmpty(volume.title) ?? `第 ${volume.orderIndex + 1} 卷`,
        subtitle: `第 ${volume.orderIndex + 1} 卷`,
        chapterId: null,
        sceneId: null,
        volumeId: volume.id,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(volume.updatedAt),
      });
    }

    for (const plan of chapterPlans) {
      const match = pickBestMatch(
        [
          { field: 'title', tier: 'primary', value: plan.title },
          { field: 'goal', tier: 'secondary', value: plan.goal },
          { field: 'outline', tier: 'secondary', value: plan.outline },
        ],
        query,
      );
      if (!match) continue;

      hits.push({
        scope: 'plans',
        hitType: 'chapter_plan',
        id: plan.id,
        title: nonEmpty(plan.title) ?? `第 ${plan.orderIndex + 1} 章计划`,
        subtitle: `第 ${plan.orderIndex + 1} 章计划`,
        chapterId: plan.chapterId ?? null,
        sceneId: null,
        volumeId: plan.volumeId ?? null,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(plan.updatedAt),
      });
    }

    for (const plan of scenePlans) {
      const match = pickBestMatch(
        [
          { field: 'title', tier: 'primary', value: plan.title },
          { field: 'goal', tier: 'secondary', value: plan.goal },
          { field: 'outline', tier: 'secondary', value: plan.outline },
          { field: 'conflict', tier: 'secondary', value: plan.conflict },
        ],
        query,
      );
      if (!match) continue;

      hits.push({
        scope: 'plans',
        hitType: 'scene_plan',
        id: plan.id,
        title: nonEmpty(plan.title) ?? `场景 ${plan.orderIndex + 1} 计划`,
        subtitle: `场景 ${plan.orderIndex + 1} 计划`,
        chapterId: plan.chapterId,
        sceneId: plan.sceneId,
        volumeId: null,
        matchedField: match.matchedField,
        snippet: match.snippet,
        score: match.score,
        updatedAt: toIsoString(plan.updatedAt),
      });
    }

    return hits;
  }
}
