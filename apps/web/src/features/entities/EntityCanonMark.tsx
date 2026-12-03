import type { EntityCanonStatus } from './model';

const labels: Record<EntityCanonStatus, string> = {
  confirmed: '已确认',
  draft: '草稿',
  archived: '归档',
};

const shortLabels: Record<EntityCanonStatus, string> = {
  confirmed: '确',
  draft: '稿',
  archived: '档',
};

export function EntityCanonMark({ status, withLabel = false }: { status: EntityCanonStatus; withLabel?: boolean }) {
  return <span className={`spirit-canon spirit-canon--${status}`} aria-label={labels[status]}>{withLabel ? labels[status] : shortLabels[status]}</span>;
}
