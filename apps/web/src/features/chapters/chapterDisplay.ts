import type { CSSProperties } from 'react';
import { formatDate } from '../../shared/i18n/formatDate';
export { formatDate } from '../../shared/i18n/formatDate';

export function entityLabel(entity: Record<string, unknown> | null | undefined, fallback?: string | null) {
  if (entity && typeof entity.name === 'string') return entity.name;
  return fallback ?? undefined;
}

export function shortId(value: string) {
  return value.slice(0, 8);
}

export function shortText(value: string | undefined | null, length: number) {
  if (!value) return '';
  return value.length > length ? `${value.slice(0, length)}…` : value;
}

export function versionLabel(version: { source?: string | null; createdAt: string; changeSummary?: string | null }) {
  return version.changeSummary || `${version.source ?? '版本'} · ${formatDate(version.createdAt)}`;
}

export function countWords(content: string) {
  return content.trim().length;
}

export function textareaStyle(minHeight: number | string): CSSProperties {
  return { width: '100%', boxSizing: 'border-box', minHeight, padding: '10px 12px', border: '1px solid var(--spirit-border, var(--semi-color-border))', borderRadius: 'var(--spirit-radius-paper)', color: 'var(--spirit-ink, var(--semi-color-text-0))', background: 'var(--spirit-paper, var(--semi-color-bg-0))', fontFamily: 'var(--spirit-font-body, var(--semi-font-family))', fontSize: 15.5, lineHeight: 1.9 };
}

export const writingTextareaStyle: CSSProperties = { minHeight: '52vh', lineHeight: 1.9, fontSize: 15.5 };
export const longTextareaStyle: CSSProperties = { minHeight: 140, lineHeight: 1.75 };
export const fieldLabelStyle: CSSProperties = { display: 'block', marginBottom: 4, fontWeight: 600, color: 'var(--spirit-ink, var(--semi-color-text-0))' };
export const inputStyle: CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: '1px solid var(--spirit-border, var(--semi-color-border))', borderRadius: 'var(--spirit-radius-paper)', color: 'var(--spirit-ink, var(--semi-color-text-0))', background: 'var(--spirit-surface, var(--semi-color-bg-0))' };
