export class ListMemoryEntriesDto {
  type?: string;
  status?: string;
  trustState?: string;
  entityType?: string;
  entityId?: string;
  originChapterId?: string;
  needsReview?: boolean | string;
  search?: string;
  page?: number | string;
  pageSize?: number | string;
}
