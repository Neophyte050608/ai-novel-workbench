const dayFormatter = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' });

/** Keep each surface's empty value while handling missing or invalid API dates. */
export function formatDate(value?: string | null, empty = '—', mode: 'day' | 'datetime' = 'datetime') {
  if (!value) return empty;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return empty;
  return mode === 'day' ? dayFormatter.format(date) : date.toLocaleString('zh-CN', { hour12: false });
}

export function formatEntityDate(value: string) {
  return formatDate(value, '—', 'day');
}
