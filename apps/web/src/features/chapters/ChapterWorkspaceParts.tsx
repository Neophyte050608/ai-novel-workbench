import type { ReactNode } from 'react';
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
