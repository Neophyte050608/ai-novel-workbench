export interface TaxonomyItem {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
}

export interface ProjectCounts {
  chapters: number;
  characters: number;
  worldItems: number;
  generationTasks: number;
  generatedDrafts: number;
}

export interface Project {
  id: string;
  title: string;
  subtitle?: string | null;
  status: string;
  logline?: string | null;
  summary?: string | null;
  premise?: string | null;
  coreIdea?: string | null;
  mainPlot?: string | null;
  intro?: string | null;
  storySeed?: string | null;
  worldview?: string | null;
  eraBackground?: string | null;
  targetLength?: string | null;
  estimatedChapters?: number | null;
  wordsPerChapter?: number | null;
  language: string;
  writingStyle?: string | null;
  tone?: string | null;
  pov?: string | null;
  protagonist?: string | null;
  coverAssetId?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  genres: Array<{ genre: TaxonomyItem; isPrimary: boolean }>;
  tags: Array<{ tag: TaxonomyItem }>;
  _count: ProjectCounts;
}

export interface CreateProjectInput {
  title: string;
  profileCandidateId?: string;
  subtitle?: string | null;
  status?: string;
  genreIds?: string[];
  primaryGenreId?: string | null;
  tagIds?: string[];
  logline?: string | null;
  summary?: string | null;
  premise?: string | null;
  coreIdea?: string | null;
  mainPlot?: string | null;
  intro?: string | null;
  storySeed?: string | null;
  worldview?: string | null;
  eraBackground?: string | null;
  targetLength?: string | null;
  estimatedChapters?: number | null;
  wordsPerChapter?: number | null;
  language?: string | null;
  writingStyle?: string | null;
  tone?: string | null;
  pov?: string | null;
  protagonist?: string | null;
}

export type UpdateProjectInput = Partial<Omit<CreateProjectInput, 'profileCandidateId'>>;
