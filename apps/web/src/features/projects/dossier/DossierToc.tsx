import { Button } from '@douyinfe/semi-ui';
import type { DossierTocGroup } from './projectDossierModel';
import { useDossierScrollSpy } from './useDossierScrollSpy';

type DossierTocProps = {
  groups: DossierTocGroup[];
  onExpandAll: () => void;
  onCollapseLong: () => void;
  editing?: boolean;
  observationKey?: string;
};

export function DossierToc({ groups, onExpandAll, onCollapseLong, editing, observationKey }: DossierTocProps): JSX.Element {
  const fieldIds = groups.flatMap((group) => group.items.filter((item) => editing || item.target === 'field').map((item) => `dossier-field-${item.key}`));
  const activeId = useDossierScrollSpy(fieldIds, observationKey);

  function handleJump(key: string, target: 'banner' | 'field') {
    const id = !editing && target === 'banner' ? 'dossier-banner' : `dossier-field-${key}`;
    const element = document.getElementById(id);
    if (!element) return;
    const reduceMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
    if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
    element.focus({ preventScroll: true });
  }

  return (
    <nav className="spirit-dossier-toc paper-card" aria-label="小说卷宗目录">
      <div className="spirit-dossier-toc__head paper-header">
        <span className="spirit-dossier-toc__kicker">卷宗目录</span>
        <span className="spirit-dossier-toc__count paper-meta-row--label">{groups.reduce((sum, group) => sum + group.filledCount, 0)}/{groups.reduce((sum, group) => sum + group.total, 0)}</span>
      </div>
      <div className="spirit-dossier-toc__groups paper-list">
        {groups.map((group) => (
          <section key={group.title} className="spirit-dossier-toc__group paper-list paper-list--compact">
            <div className="spirit-dossier-toc__group-head paper-header">
              <span>{group.title}</span>
              <span>{group.filledCount}/{group.total}</span>
            </div>
            <div className="spirit-dossier-toc__items paper-list">
              {group.items.map((item) => {
                const itemId = editing || item.target === 'field' ? `dossier-field-${item.key}` : 'dossier-banner';
                const active = activeId === itemId || (!activeId && item.key === 'title');
                return (
                  <button key={item.key} type="button" className={['spirit-dossier-toc__item paper-list-item paper-list', active ? 'is-active' : '', item.filled ? 'is-filled' : ''].filter(Boolean).join(' ')} aria-current={active ? 'location' : undefined} onClick={() => handleJump(item.key, item.target)}>
                    <span className="spirit-dossier-toc__lamp" aria-hidden="true" />
                    <span className="spirit-dossier-toc__label">{item.label}</span>
                    <span className="spirit-dossier-toc__chars">{item.chars > 0 ? `${item.chars}字` : '—'}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      {!editing && <div className="spirit-dossier-toc__actions paper-meta-row">
        <Button theme="borderless" size="small" onClick={onExpandAll}>全部展开</Button>
        <Button theme="borderless" size="small" onClick={onCollapseLong}>折叠长文</Button>
      </div>}
    </nav>
  );
}
