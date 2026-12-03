import { BadRequestException } from '@nestjs/common';

type ParentModel = {
  findFirst(args: { where: { id: string; projectId: string; deletedAt: null }; select: { id: true; parentId: true } }): Promise<{ id: string; parentId?: string | null } | null>;
};

export async function assertNoAncestorCycle(model: ParentModel, projectId: string, parentId: string | null | undefined, selfId?: string) {
  const visited = new Set<string>(selfId ? [selfId] : []);
  let cursor = parentId?.trim();
  while (cursor) {
    if (visited.has(cursor)) throw new BadRequestException('parentId would create an ancestor cycle');
    visited.add(cursor);
    const parent = await model.findFirst({ where: { id: cursor, projectId, deletedAt: null }, select: { id: true, parentId: true } });
    if (!parent) throw new BadRequestException('parentId ancestor must belong to the project and not be deleted');
    cursor = parent.parentId ?? undefined;
  }
}
