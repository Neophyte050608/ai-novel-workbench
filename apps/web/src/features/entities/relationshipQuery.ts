import type { PaginatedResponse } from '../../shared/api/types';
import type { Relationship, RelationshipListQuery } from './types';

/** Domain pagination: reject unstable snapshots rather than claiming a partial list is complete. */
export async function loadAllRelationships(
  projectId: string,
  query: RelationshipListQuery,
  cancelled: () => boolean = () => false,
  list: (projectId: string, query: RelationshipListQuery) => Promise<PaginatedResponse<Relationship>> = async (id, params) => (await import('./api')).listRelationships(id, params),
): Promise<Relationship[] | null> {
  const items = new Map<string, Relationship>();
  let total: number | undefined;
  for (let page = 1; ; page += 1) {
    if (cancelled()) return null;
    const response = await list(projectId, { ...query, page, pageSize: 100 });
    if (cancelled()) return null;
    if (!Array.isArray(response.items) || !Number.isInteger(response.total) || response.total < 0 || response.page !== page
      || !Number.isInteger(response.pageSize) || response.pageSize < 1) throw new Error('关系分页返回不完整，请重试。');
    if (total !== undefined && total !== response.total) throw new Error('加载期间关系记录发生变化，请重试。');
    total = response.total;
    for (const relationship of response.items) {
      if (items.has(relationship.id)) throw new Error('加载期间关系排序发生变化，请重试。');
      items.set(relationship.id, relationship);
    }
    if (items.size > total) throw new Error('关系数量不一致，请重试。');
    if (items.size === total) return [...items.values()].filter((item) => item.projectId === projectId && !item.deletedAt);
    if (!response.items.length) throw new Error('关系分页中断，请重试。');
  }
}
