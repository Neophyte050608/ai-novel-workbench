export const queryKeys = {
  projects: () => ['projects'] as const,
  project: (projectId: string) => ['projects', projectId] as const,
  taxonomies: () => ['taxonomies'] as const,
  planning: (projectId: string) => ['projects', projectId, 'planning'] as const,
  chapters: (projectId: string) => ['projects', projectId, 'chapters'] as const,
  scenes: (projectId: string) => ['projects', projectId, 'scenes'] as const,
  entities: (projectId: string, kind: string) => ['projects', projectId, 'entities', kind] as const,
  relationships: (projectId: string) => ['projects', projectId, 'relationships'] as const,
};
