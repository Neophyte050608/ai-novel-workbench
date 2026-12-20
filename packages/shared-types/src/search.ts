export const SEARCH_SCOPES = Object.freeze([
  'chapters',
  'scenes',
  'entities',
  'memories',
  'plans',
] as const);
export type SearchScope = (typeof SEARCH_SCOPES)[number];

export const SEARCH_HIT_TYPES = Object.freeze([
  'chapter',
  'scene',
  'character',
  'location',
  'faction',
  'species',
  'story_item',
  'ability',
  'world_rule',
  'world_item',
  'memory',
  'volume',
  'chapter_plan',
  'scene_plan',
] as const);
export type SearchHitType = (typeof SEARCH_HIT_TYPES)[number];

export interface SearchHitItem {
  scope: SearchScope;
  hitType: SearchHitType;
  id: string;
  title: string;
  subtitle: string | null;
  chapterId: string | null;
  sceneId: string | null;
  volumeId: string | null;
  matchedField: string;
  snippet: string;
  score: number;
  updatedAt: string;
}

export interface ProjectSearchResponse {
  projectId: string;
  query: string;
  scopes: SearchScope[];
  limit: number;
  total: number;
  totalsByScope: Partial<Record<SearchScope, number>>;
  items: SearchHitItem[];
}
