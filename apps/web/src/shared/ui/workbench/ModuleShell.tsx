import type { ReactNode } from 'react';
import { Typography } from '@douyinfe/semi-ui';

const { Title, Text } = Typography;

export function ModuleShell({ title, description, action, children }: { title: string; description: string; action?: ReactNode; children: ReactNode }) {
  return <div><section style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, marginBottom: 16 }}><div><Title heading={3} style={{ margin: 0 }}>{title}</Title><Text type="tertiary" style={{ display: 'block', marginTop: 6 }}>{description}</Text></div>{action}</section>{children}</div>;
}
