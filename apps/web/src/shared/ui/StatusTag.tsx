import type { ComponentProps } from 'react';
import { Tag } from '@douyinfe/semi-ui';
import { statusLabel } from '../i18n/status';
import { statusColor } from './statusColor';

export function StatusTag({ status, label, size = 'small' }: { status?: string | null; label?: string; size?: ComponentProps<typeof Tag>['size'] }) {
  return <Tag size={size} color={statusColor(status)}>{label ?? statusLabel(status)}</Tag>;
}
