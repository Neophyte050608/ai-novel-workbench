import type { ReactNode } from 'react';
import { Button, Typography } from '@douyinfe/semi-ui';
import { IconArrowLeft } from '@douyinfe/semi-icons';
import '../book-spirit/bookSpiritMotion.css';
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
  topbarExtra,
  companion,
  children,
}: {
  title: string;
  subtitle?: string;
  activeKey: Key;
  groups: WorkbenchNavGroup<Key>[];
  onSelect: (key: Key) => void;
  onBack: () => void;
  topbarExtra?: ReactNode;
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
        {topbarExtra ? <div className="spirit-workbench-topbar__extra">{topbarExtra}</div> : null}
      </header>
      <div className="spirit-workbench-body">
        <aside className="spirit-workbench-rail" aria-label="小说工作台导航">
          <section className="spirit-workbench-current-book" aria-label="当前小说">
            <span className="spirit-workbench-current-book__seal" aria-hidden="true">灵</span>
            <div className="spirit-workbench-current-book__copy">
              <strong>{title}</strong>
              {subtitle ? <small>{subtitle}</small> : null}
            </div>
          </section>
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
          {companion ? <div className="spirit-workbench-companion-slot">{companion}</div> : null}
        </aside>
        <main className="spirit-workbench-content">{children}</main>
      </div>
    </section>
  );
}
