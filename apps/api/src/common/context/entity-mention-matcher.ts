export type EntityDirectoryEntry = {
  entityType: 'character' | 'location' | 'faction' | 'species' | 'world_rule' | 'ability' | 'story_item';
  id: string;
  name: string;
  aliases?: string[];
};

export type MatchedEntityHit = EntityDirectoryEntry & {
  matchedBy: 'explicit' | 'name' | 'alias';
  matchedTerm?: string;
};

export function matchMentionedEntities(input: {
  texts: Array<string | null | undefined>;
  directory: EntityDirectoryEntry[];
  explicitRefs?: Array<{ entityType: EntityDirectoryEntry['entityType']; id: string }>;
}): MatchedEntityHit[] {
  const types = new Set(['character', 'location', 'faction', 'species', 'world_rule', 'ability', 'story_item']);
  const directory = (Array.isArray(input.directory) ? input.directory : []).filter((entry) =>
    entry && types.has(entry.entityType) && typeof entry.id === 'string' && entry.id.trim()
    && typeof entry.name === 'string');
  const texts = (Array.isArray(input.texts) ? input.texts : [])
    .filter((text): text is string => typeof text === 'string').map((text) => text.toLowerCase());
  const key = (entry: { entityType: string; id: string }) => JSON.stringify([entry.entityType, entry.id]);
  const explicit = new Set((Array.isArray(input.explicitRefs) ? input.explicitRefs : [])
    .filter((ref) => ref && types.has(ref.entityType) && typeof ref.id === 'string').map(key));
  const buckets: MatchedEntityHit[][] = [[], [], []];
  const termMatches = (term: unknown): term is string =>
    typeof term === 'string' && term.trim().length >= 2
    && texts.some((text) => text.includes(term.trim().toLowerCase()));
  for (const entry of directory) {
    const name = termMatches(entry.name) ? entry.name.trim() : undefined;
    const alias = (Array.isArray(entry.aliases) ? entry.aliases : []).find(termMatches)?.trim();
    const matchedBy = explicit.has(key(entry)) ? 'explicit' : name ? 'name' : alias ? 'alias' : undefined;
    if (!matchedBy) continue;
    buckets[matchedBy === 'explicit' ? 0 : matchedBy === 'name' ? 1 : 2].push({
      ...entry, ...(Array.isArray(entry.aliases) ? { aliases: [...entry.aliases] } : {}),
      matchedBy, ...(matchedBy === 'explicit' ? {} : { matchedTerm: name ?? alias }),
    });
  }
  const seen = new Set<string>();
  return buckets.flat().filter((hit) => {
    if (seen.has(key(hit))) return false;
    seen.add(key(hit));
    return true;
  });
}
