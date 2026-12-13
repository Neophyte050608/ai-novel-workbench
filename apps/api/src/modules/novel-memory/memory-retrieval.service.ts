import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { MemoryEntry, Prisma } from '@prisma/client';
import { matchMentionedEntities, type EntityDirectoryEntry, type MatchedEntityHit } from '../../common/context/entity-mention-matcher';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

export type RetrieveForWritingInput = {
  projectId: string;
  currentChapterOrder: number;
  povCharacterId?: string | null;
  primaryLocationId?: string | null;
  scanTexts: Array<string | null | undefined>;
  entityDirectory: EntityDirectoryEntry[];
  excludedMemoryIds?: string[];
};

export type RetrievedMemoryBundle = {
  matchedEntities: Array<Pick<MatchedEntityHit, 'entityType' | 'id' | 'name' | 'matchedBy'>>;
  facts: Array<{
    id: string; title: string; content: string; trustState: 'confirmed' | 'pinned';
    reason: string; originChapterOrder: number | null;
  }>;
  threads: Array<{
    id: string; title: string; content: string; payoffHintChapterOrder: number | null; reason: string;
  }>;
  secrets: {
    povKnown: RetrievedSecret[];
    povUnawareGuard: RetrievedSecret[];
  };
  sourceRefs: Array<{ type: 'memory_record'; id: string; label: string }>;
};
type RetrievedSecret = { id: string; title: string; content: string; readerKnows: boolean; reason: string };
type LinkedEntry = MemoryEntry & {
  entityLinks: Array<{ entityType: string; entityId: string; role: 'about' | 'knows' }>;
};
type Candidate = { entry: LinkedEntry; priority: number };
const entityTypes = new Set(['character', 'location', 'faction', 'species', 'world_rule', 'story_item', 'ability']);
const importanceOrder: Prisma.MemoryEntryOrderByWithRelationInput[] = [{ importance: 'desc' }, { id: 'asc' }];
const threadOrder: Prisma.MemoryEntryOrderByWithRelationInput[] = [
  { payoffHintChapterOrder: { sort: 'asc', nulls: 'last' } }, ...importanceOrder,
];

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(`${field} must be a non-empty string`);
  return value.trim();
}

function normalize(input: RetrieveForWritingInput): RetrieveForWritingInput {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('retrieval input is required');
  const projectId = text(input.projectId, 'projectId');
  if (typeof input.currentChapterOrder !== 'number' || !Number.isSafeInteger(input.currentChapterOrder) ||
    input.currentChapterOrder < 0 || input.currentChapterOrder > 2147483647) {
    throw new BadRequestException('currentChapterOrder must be a non-negative Prisma Int');
  }
  const povCharacterId = input.povCharacterId == null ? input.povCharacterId : text(input.povCharacterId, 'povCharacterId');
  const primaryLocationId = input.primaryLocationId == null ? input.primaryLocationId : text(input.primaryLocationId, 'primaryLocationId');
  if (!Array.isArray(input.scanTexts) || input.scanTexts.some(value => value != null && typeof value !== 'string')) {
    throw new BadRequestException('scanTexts must contain strings, null or undefined');
  }
  if (!Array.isArray(input.entityDirectory)) throw new BadRequestException('entityDirectory must be an array');
  const entityDirectory = input.entityDirectory.map(entry => {
    if (!entry || !entityTypes.has(entry.entityType)) throw new BadRequestException('entityType is invalid');
    const id = text(entry.id, 'entity id');
    const name = text(entry.name, 'entity name');
    if (entry.aliases !== undefined && (!Array.isArray(entry.aliases) || entry.aliases.some(alias => typeof alias !== 'string'))) {
      throw new BadRequestException('entity aliases must be strings');
    }
    return { entityType: entry.entityType, id, name,
      ...(entry.aliases === undefined ? {} : { aliases: [...new Set(entry.aliases.map(alias => alias.trim()).filter(Boolean))] }) };
  });
  if (input.excludedMemoryIds !== undefined && !Array.isArray(input.excludedMemoryIds)) {
    throw new BadRequestException('excludedMemoryIds must be an array');
  }
  const excludedMemoryIds = [...new Set((input.excludedMemoryIds ?? []).map(id => text(id, 'excluded memory id')))];
  if (excludedMemoryIds.length > 100) throw new BadRequestException('excludedMemoryIds must contain at most 100 unique IDs');
  return { projectId, currentChapterOrder: input.currentChapterOrder, povCharacterId, primaryLocationId,
    scanTexts: input.scanTexts.map(value => typeof value === 'string' ? value.trim() : value), entityDirectory, excludedMemoryIds };
}

function mentionReason(hit: MatchedEntityHit, input: RetrieveForWritingInput): string {
  if (hit.matchedBy === 'explicit') {
    return hit.entityType === 'character' && hit.id === input.povCharacterId ? '本场POV' : '主要地点';
  }
  return `${hit.matchedBy === 'alias' ? '别名' : '姓名'}命中: ${hit.name}`;
}

@Injectable()
export class MemoryRetrievalService {
  constructor(private readonly prisma: PrismaService) {}

  async retrieveForWriting(rawInput: RetrieveForWritingInput): Promise<RetrievedMemoryBundle> {
    const input = normalize(rawInput);
    const { projectId, currentChapterOrder, povCharacterId, primaryLocationId } = input;
    const project = await this.prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true } });
    if (!project) throw new NotFoundException(`Project ${projectId} not found`);
    const explicitRefs: Array<{ entityType: EntityDirectoryEntry['entityType']; id: string }> = [
      ...(povCharacterId ? [{ entityType: 'character' as const, id: povCharacterId }] : []),
      ...(primaryLocationId ? [{ entityType: 'location' as const, id: primaryLocationId }] : []),
    ];
    const hits = matchMentionedEntities({ texts: input.scanTexts, directory: input.entityDirectory, explicitRefs });
    const explicitHits = hits.filter(hit => hit.matchedBy === 'explicit');
    const mentionedHits = hits.filter(hit => hit.matchedBy !== 'explicit');
    const scope: Prisma.MemoryEntryWhereInput = {
      projectId, deletedAt: null, status: 'active', trustState: { in: ['confirmed', 'pinned'] },
      OR: [{ originChapterOrder: null }, { originChapterOrder: { lte: currentChapterOrder } }],
      ...(input.excludedMemoryIds!.length ? { id: { notIn: input.excludedMemoryIds } } : {}),
    };
    const linkPredicate = (refs: Array<{ entityType: string; id: string }>, aboutOnly: boolean): Prisma.MemoryEntryWhereInput => ({
      entityLinks: { some: { projectId, ...(aboutOnly ? { role: 'about' } : {}),
        OR: refs.map(ref => ({ entityType: ref.entityType, entityId: ref.id })) } },
    });
    const query = async (type: MemoryEntry['type'], predicate: Prisma.MemoryEntryWhereInput,
      priority: number, cap: number, orderBy = importanceOrder): Promise<Candidate[]> => {
      const entries = await this.prisma.memoryEntry.findMany({
        where: { AND: [scope, { type }, predicate] }, take: cap, orderBy,
        include: { entityLinks: { where: { projectId }, select: { entityType: true, entityId: true, role: true } } },
      });
      return entries.map(entry => ({ entry, priority }));
    };
    // Mutually exclusive priority buckets each return at most the final cap. A lower
    // bucket cannot hide a higher-priority record, even in a very large history.
    const retrieve = async (type: MemoryEntry['type'], cap: number): Promise<Candidate[]> => {
      const explicit = type === 'secret' ? explicitRefs : explicitHits;
      const aboutOnly = type !== 'secret';
      const explicitWhere = linkPredicate(explicit, aboutOnly);
      const mentionedWhere = linkPredicate(mentionedHits, aboutOnly);
      const anyHit = linkPredicate([...explicit, ...mentionedHits], aboutOnly);
      const order = type === 'thread' ? threadOrder : importanceOrder;
      const reads = [query(type, { trustState: 'pinned' }, 3, cap)];
      if (explicit.length) reads.push(query(type, { AND: [{ trustState: 'confirmed' }, explicitWhere] }, 2, cap, order));
      if (mentionedHits.length) reads.push(query(type, {
        AND: [{ trustState: 'confirmed' }, mentionedWhere, { NOT: explicitWhere }],
      }, 1, cap, order));
      if (type === 'thread') reads.push(query(type, {
        AND: [{ trustState: 'confirmed' }, { NOT: anyHit },
          { payoffHintChapterOrder: { not: null, lte: Math.min(2147483647, currentChapterOrder + 2) } }],
      }, 0, cap, order));
      const candidates = (await Promise.all(reads)).flat();
      candidates.sort((a, b) => {
        if (a.priority !== b.priority) return b.priority - a.priority;
        if (type === 'thread' && a.priority !== 3 && a.entry.payoffHintChapterOrder !== b.entry.payoffHintChapterOrder) {
          if (a.entry.payoffHintChapterOrder === null) return 1;
          if (b.entry.payoffHintChapterOrder === null) return -1;
          return a.entry.payoffHintChapterOrder - b.entry.payoffHintChapterOrder;
        }
        return b.entry.importance - a.entry.importance || (a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0);
      });
      const seen = new Set<string>();
      return candidates.filter(candidate => {
        if (seen.has(candidate.entry.id)) return false;
        seen.add(candidate.entry.id);
        return true;
      }).slice(0, cap);
    };
    const [factCandidates, threadCandidates, secretCandidates] = await Promise.all([
      retrieve('fact', 12), retrieve('thread', 8), retrieve('secret', 8),
    ]);
    const reason = (candidate: Candidate): string => {
      if (candidate.priority === 3) return '作者铁律';
      const relevant = hits.filter(hit => candidate.entry.entityLinks.some(link =>
        link.entityType === hit.entityType && link.entityId === hit.id &&
        (candidate.entry.type === 'secret' || link.role === 'about')));
      const hit = relevant.find(hit => hit.matchedBy === 'explicit' && hit.entityType === 'character')
        ?? relevant.find(hit => hit.matchedBy === 'explicit') ?? relevant[0];
      return hit ? mentionReason(hit, input) : '临期伏笔';
    };
    const facts: RetrievedMemoryBundle['facts'] = factCandidates.map(candidate => ({
      id: candidate.entry.id, title: candidate.entry.title, content: candidate.entry.content,
      trustState: candidate.entry.trustState as 'confirmed' | 'pinned', reason: reason(candidate),
      originChapterOrder: candidate.entry.originChapterOrder,
    }));
    const threads = threadCandidates.map(candidate => ({
      id: candidate.entry.id, title: candidate.entry.title, content: candidate.entry.content,
      payoffHintChapterOrder: candidate.entry.payoffHintChapterOrder,
      reason: reason(candidate) + (candidate.entry.payoffHintChapterOrder === null ? '' :
        `（预计第 ${candidate.entry.payoffHintChapterOrder} 章收束）`),
    }));
    const secrets: RetrievedMemoryBundle['secrets'] = { povKnown: [], povUnawareGuard: [] };
    for (const { entry } of secretCandidates) {
      const knows = !!povCharacterId && entry.entityLinks.some(link =>
        link.entityType === 'character' && link.entityId === povCharacterId && link.role === 'knows');
      secrets[knows ? 'povKnown' : 'povUnawareGuard'].push({
        id: entry.id, title: entry.title, content: entry.content, readerKnows: entry.readerKnows ?? false,
        reason: knows ? 'POV 已知秘密' : 'POV 尚未知晓（禁止泄密）',
      });
    }
    const selected = [...facts, ...threads, ...secrets.povKnown, ...secrets.povUnawareGuard];
    const seenRefs = new Set<string>();
    const sourceRefs: RetrievedMemoryBundle['sourceRefs'] = selected.filter(entry => {
      if (seenRefs.has(entry.id)) return false;
      seenRefs.add(entry.id);
      return true;
    }).map(entry => ({ type: 'memory_record', id: entry.id, label: entry.title }));
    return { matchedEntities: hits.map(({ entityType, id, name, matchedBy }) => ({ entityType, id, name, matchedBy })),
      facts, threads, secrets, sourceRefs };
  }
}
