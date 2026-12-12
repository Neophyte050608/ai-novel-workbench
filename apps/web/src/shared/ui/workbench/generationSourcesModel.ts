import type { GenerationSource } from './generationDisplay';

export type SourceTone = 'gold' | 'ink' | 'jade' | 'cinnabar' | 'lilac' | 'slate';
export type SourceArchetype = 'anchor' | 'relationship' | 'draft' | 'card';

export type ParsedRelationship = {
  from: string;
  to: string;
  tag?: string;
};

export type ClassifiedGenerationSource = {
  source: GenerationSource;
  archetype: SourceArchetype;
  tone: SourceTone;
  seal: string;
  relationship?: ParsedRelationship;
  roleBadge?: string;
  noteBody?: string;
};

export type SourceKindGroup = {
  kind: string;
  seal: string;
  tone: SourceTone;
  count: number;
};

const ANCHOR_KINDS = new Set(['小说卷宗', '项目档案', '小说设定']);
const DRAFT_KINDS = new Set(['人物草稿', '地点草稿', '待审建议']);
const DRAFT_PREFIXES = ['generated_draft:', 'character_candidate:', 'location_candidate:'];

const CHARACTER_ROLE_BADGES = new Set([
  '主角', '核心角色', '配角', '反派', '对手', '关键人物', '次要角色', '群像', '男主', '女主', '导师', '盟友',
]);

function resolveVisualMeta(source: GenerationSource): { archetype: SourceArchetype; tone: SourceTone; seal: string } {
  const { kind, id } = source;
  if (DRAFT_KINDS.has(kind) || DRAFT_PREFIXES.some((prefix) => id.startsWith(prefix))) {
    return { archetype: 'draft', tone: 'lilac', seal: '灵' };
  }
  if (ANCHOR_KINDS.has(kind) || id === 'project' || id.startsWith('project:')) {
    return { archetype: 'anchor', tone: 'gold', seal: '卷' };
  }
  if (kind === '人物关系' || id.startsWith('relationship:')) {
    return { archetype: 'relationship', tone: 'gold', seal: '缘' };
  }
  if (kind.includes('人物')) return { archetype: 'card', tone: 'ink', seal: '人' };
  if (kind.includes('地点')) return { archetype: 'card', tone: 'jade', seal: '地' };
  if (kind.includes('势力')) return { archetype: 'card', tone: 'cinnabar', seal: '势' };
  if (kind.includes('规则')) return { archetype: 'card', tone: 'gold', seal: '律' };
  if (kind.includes('分卷')) return { archetype: 'card', tone: 'gold', seal: '卷' };
  if (kind.includes('章') || kind.includes('计划') || kind.includes('正文')) {
    return { archetype: 'card', tone: 'slate', seal: '章' };
  }
  if (kind.includes('场') || kind.includes('交接')) return { archetype: 'card', tone: 'jade', seal: '景' };
  if (kind.includes('题材') || kind.includes('标签')) return { archetype: 'card', tone: 'slate', seal: '签' };
  return { archetype: 'card', tone: 'ink', seal: kind.slice(0, 1) || '参' };
}

export function parseRelationshipName(name: string): ParsedRelationship | undefined {
  const match = name.match(/^\s*(.+?)\s*(?:↔|<->|⇄|—)\s*(.+?)(?:\s*·\s*(.+))?\s*$/);
  if (!match) return undefined;
  const from = match[1].trim();
  const to = match[2].trim();
  const tag = match[3]?.trim() || undefined;
  if (!from || !to) return undefined;
  return { from, to, tag };
}

function splitCharacterNote(kind: string, note: string | undefined): { roleBadge?: string; noteBody?: string } {
  if (!note) return {};
  if (!kind.includes('人物')) return { noteBody: note };
  const sep = note.indexOf(' · ');
  if (sep <= 0) return { noteBody: note };
  const prefix = note.slice(0, sep).trim();
  const rest = note.slice(sep + 3).trim();
  if (!rest) return { noteBody: note };
  if (CHARACTER_ROLE_BADGES.has(prefix) || prefix.length <= 4) {
    return { roleBadge: prefix, noteBody: rest };
  }
  return { noteBody: note };
}

export function classifyGenerationSources(sources: GenerationSource[]): {
  items: ClassifiedGenerationSource[];
  groups: SourceKindGroup[];
  draftCount: number;
} {
  const unique = sources.filter((source, index) => sources.findIndex((item) => item.id === source.id) === index);
  const groupMap = new Map<string, SourceKindGroup>();
  let draftCount = 0;

  const items: ClassifiedGenerationSource[] = unique.map((source) => {
    const meta = resolveVisualMeta(source);
    if (meta.archetype === 'draft') draftCount += 1;
    const relationship = meta.archetype === 'relationship' ? parseRelationshipName(source.name) : undefined;
    const { roleBadge, noteBody } = meta.archetype === 'card'
      ? splitCharacterNote(source.kind, source.note)
      : { noteBody: source.note };

    const existing = groupMap.get(source.kind);
    if (existing) {
      existing.count += 1;
    } else {
      groupMap.set(source.kind, { kind: source.kind, seal: meta.seal, tone: meta.tone, count: 1 });
    }

    return { source, ...meta, relationship, roleBadge, noteBody };
  });

  return { items, groups: Array.from(groupMap.values()), draftCount };
}
