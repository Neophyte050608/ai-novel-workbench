import type React from 'react';
import { Tag } from '@douyinfe/semi-ui';
import { statusLabel } from '../i18n/status';

export { statusLabel, statusOptions } from '../i18n/status';

export type StatusColor = React.ComponentProps<typeof Tag>['color'];

export function statusColor(status?: string | null): StatusColor {
  const normalized = String(status ?? '').trim().toLowerCase();
  if (['confirmed', 'canonical', 'done', 'ready', 'completed', 'active', 'public', 'user', 'current', 'alive', '已确认', '正典', '已完成', '就绪', '进行中', '公开', '手动记录', '当前有效', '存活'].includes(normalized)) return 'green';
  if (['draft', 'planned', 'planning', 'writing', 'reviewing', 'generating', 'candidate', 'imported', 'ai', 'common', '草稿', '计划中', '筹备中', '撰写中', '审阅中', '生成中', '候选', '导入内容', '智能辅助', '常见'].includes(normalized)) return 'blue';
  if (['warning', 'not ready', 'paused', 'risk', 'rare', 'missing', '缺失', '未就绪', '需注意', '已暂停', '风险', '稀有', '失踪'].includes(normalized)) return 'orange';
  if (['error', 'failed', 'dead', '错误', '失败', '死亡'].includes(normalized)) return 'red';
  if (['archived', 'disabled', 'hidden', 'private', 'deprecated', 'inactive', 'unknown', '已归档', '已禁用', '隐藏', '私密', '弃用', '未启用', '未知'].includes(normalized)) return 'grey';
  return undefined;
}

export function StatusTag({ status, label, size = 'small' }: { status?: string | null; label?: string; size?: React.ComponentProps<typeof Tag>['size'] }) {
  return <Tag size={size} color={statusColor(status)}>{label ?? statusLabel(status)}</Tag>;
}
