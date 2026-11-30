import { t } from './index';
import { statusLabel } from './status';

/** Domain-free formatting for shelf text and generic display values. */
export function displayText(value: unknown): string {
  if (value === undefined || value === null || value === '') return t('common.notFilled');
  if (Array.isArray(value)) return value.map(displayText).join('、');
  if (typeof value === 'object') return Object.entries(value).map(([key, entry]) => `${key}：${displayText(entry)}`).join('\n');
  return statusLabel(String(value), String(value));
}
