export class MemoryEntityLinkDto {
  entityType!: string;
  entityId!: string;
  role!: string;
}

export class CreateMemoryEntryDto {
  type!: string;
  title!: string;
  content!: string;
  status?: string;
  trustState?: string;
  readerKnows?: boolean | null;
  importance?: number;
  originChapterId?: string | null;
  originSceneId?: string | null;
  originChapterOrder?: number | null;
  lastChapterId?: string | null;
  payoffHintChapterOrder?: number | null;
  evidenceSummary?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  metadata?: Record<string, unknown> | null;
  entityLinks?: MemoryEntityLinkDto[];
  allowPinnedOverride?: boolean;
}
