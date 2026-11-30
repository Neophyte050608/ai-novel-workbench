import type { ReactNode } from 'react';
import { Button, Typography } from '@douyinfe/semi-ui';
import { IconArrowLeft } from '@douyinfe/semi-icons';
import './workbenchShell.css';

const { Text } = Typography;

export type WorkbenchNavItem<Key extends string> = {
  key: Key;
  label: string;
  hint?: string;
  glyph: string;
  count?: number;
};

export type WorkbenchNavGroup<Key extends string> = {
  title: string;
  items: WorkbenchNavItem<Key>[];
};

export function WorkbenchShell<Key extends string>({
  title,
  subtitle,
  activeKey,
  groups,
  onSelect,
  onBack,
  companion,
  children,
}: {
  title: string;
  subtitle?: string;
  activeKey: Key;
  groups: WorkbenchNavGroup<Key>[];
  onSelect: (key: Key) => void;
  onBack: () => void;
  companion?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="spirit-workbench-shell">
      <header className="spirit-workbench-topbar">
        <div className="spirit-workbench-breadcrumb">
          <Button icon={<IconArrowLeft />} theme="borderless" onClick={onBack}>返回书架</Button>
          <span aria-hidden="true">/</span>
          <span className="spirit-workbench-title">{title}</span>
          {subtitle ? <Text type="tertiary" size="small">{subtitle}</Text> : null}
        </div>
      </header>
      <div className="spirit-workbench-body">
        <aside className="spirit-workbench-rail" aria-label="小说工作台导航">
          <div className="spirit-workbench-focus-card">
            <span className="book-spirit-brand__seal">灵</span>
            <div>
              <Text strong>书灵案台</Text>
              <Text type="tertiary" size="small" style={{ display: 'block' }}>按创作职责整理线索</Text>
            </div>
          </div>
          <div className="spirit-workbench-thread" aria-hidden="true" />
          <nav className="spirit-workbench-nav">
            {groups.map((group) => (
              <section key={group.title} className="spirit-workbench-nav__group">
                <div className="spirit-workbench-nav__group-title">{group.title}</div>
                {group.items.map((item) => {
                  const active = item.key === activeKey;
                  return (
                    <button key={item.key} type="button" className={`spirit-workbench-nav__item ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => onSelect(item.key)}>
                      <span className="spirit-workbench-nav__left">
                        <span className="spirit-workbench-nav__glyph">{item.glyph}</span>
                        <span>
                          <strong>{item.label}</strong>
                          {item.hint ? <small>{item.hint}</small> : null}
                        </span>
                      </span>
                      {typeof item.count === 'number' ? <span className="spirit-workbench-nav__count">{item.count}</span> : null}
                    </button>
                  );
                })}
              </section>
            ))}
          </nav>
          {companion}
        </aside>
        <main className="spirit-workbench-content">{children}</main>
      </div>
    </section>
  );
}
