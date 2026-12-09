import type { ReactNode } from 'react';
import { Typography } from '@douyinfe/semi-ui';

const { Title, Text } = Typography;

export function ModuleShell({ title, description, action, children, kicker = '执笔创作', note }: { title: string; description: string; action?: ReactNode; children: ReactNode; kicker?: string; note?: ReactNode }) {
  return <div className="spirit-module-shell paper-list">
    <section className="spirit-module-head">
      <div className="spirit-module-head__copy paper-list">
        <span className="spirit-module-head__kicker paper-section-title">{kicker}</span>
        <Title heading={3} className="spirit-module-head__title paper-section-title" style={{ margin: 0 }}>{title}</Title>
        <Text type="tertiary" className="spirit-module-head__description paper-meta-row--label">{description}</Text>
      </div>
      {action ? <div className="spirit-module-head__actions paper-toolbar--center paper-meta-row">{action}</div> : null}
    </section>
    {note ? <div className="spirit-module-note">{note}</div> : null}
    {children}
  </div>;
}
