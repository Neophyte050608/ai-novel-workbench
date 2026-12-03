import type { CSSProperties, ReactNode } from 'react';
import { Button, Typography } from '@douyinfe/semi-ui';

const { Text } = Typography;

export type SelectOption = { label: string; value: string };

export function SheetFooter({ onCancel, onSave, saving }: { onCancel: () => void; onSave: () => void; saving: boolean }) {
  return <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><Button onClick={onCancel}>取消</Button><Button theme="solid" type="primary" loading={saving} onClick={onSave}>保存</Button></div>;
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <div style={{ padding: 24, textAlign: 'center', border: '1px dashed var(--semi-color-border)', borderRadius: 'var(--spirit-radius-paper)' }}><Text strong>{title}</Text><Text type="tertiary" style={{ display: 'block', margin: '8px 0 12px' }}>{description}</Text>{action}</div>;
}

export function InfoTag({ label, value }: { label: string; value: unknown }) {
  return <span className="spirit-info-tag"><Text type={value ? undefined : 'tertiary'}>{label}：{value ? String(value) : '未填写'}</Text></span>;
}

export function entityLabel(entity: Record<string, unknown> | null | undefined, fallback?: string | null) {
  if (entity && typeof entity.name === 'string') return entity.name;
  return fallback ?? undefined;
}

export function formatDate(value?: string) {
  if (!value) return '—';
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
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
