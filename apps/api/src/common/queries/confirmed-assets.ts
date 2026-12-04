export function confirmedAssets(projectId: string, take: number) {
  return {
    where: { projectId, deletedAt: null, canonStatus: 'confirmed' as const },
    orderBy: [{ importance: 'desc' as const }, { createdAt: 'asc' as const }],
    take,
  };
}
