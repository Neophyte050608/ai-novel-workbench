/** Keep existing open HTTP inputs; database canon validation stays in the API. */
export type CanonStatus = 'draft' | 'confirmed' | 'archived' | string;
export type JsonValue = string | number | boolean | null | JsonObject | readonly JsonValue[];
export type JsonObject = { readonly [key: string]: JsonValue | undefined };
/** HTTP uses strings; internal service contracts opt into Date explicitly. */
export interface RecordDates<TDate = string> {
  createdAt: TDate;
  updatedAt: TDate;
}
export interface SourceRecord {
  sourceType?: string | null;
  sourceId?: string | null;
}
export interface SubResourceBase<TDate = string> extends RecordDates<TDate> {
  id: string;
  projectId: string;
  /** Legacy transport compatibility; physical State/Rule tables lack this field. */
  deletedAt?: TDate | null;
}
export interface EntityBaseRecord<TDate = string> extends SubResourceBase<TDate>, SourceRecord {
  importance: number;
  canonStatus: CanonStatus;
}
export type EntityBase<TDate = string> = EntityBaseRecord<TDate>;
export interface EntityStateRecord<TDate = string> extends SubResourceBase<TDate>, SourceRecord {
  chapterId?: string | null;
  stage?: string | null;
  orderIndex: number;
}
export interface EntityRuleLinkRecord<TDate = string> extends SubResourceBase<TDate> {
  worldRuleId: string;
  relationType?: string | null;
  isPrimary: boolean;
  enforcementLevel?: string | null;
  notes?: string | null;
  orderIndex: number;
}
export type OptionalText<K extends string> = Partial<Record<K, string | null>>;
export type EntityInput<T, ExtraKeys extends keyof T = never> =
  Partial<Omit<T, 'id' | 'projectId' | 'canonStatus' | 'createdAt' | 'updatedAt' | 'deletedAt' | ExtraKeys>>;
export interface ProjectSummary {
  id: string;
  title: string;
  genre?: string | null;
  summary?: string | null;
  writingStyle?: string | null;
}
