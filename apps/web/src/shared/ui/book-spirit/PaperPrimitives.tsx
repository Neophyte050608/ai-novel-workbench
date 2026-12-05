/* eslint-disable react-refresh/only-export-components */
import type { ReactNode } from 'react';
import { useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { t } from '../../i18n';
import './paperPrimitives.css';
import './bookSpiritMotion.css';

export type CanonStatusLike = 'draft' | 'confirmed' | 'archived' | string | null | undefined;

export function CanonMark(props: { status: CanonStatusLike; withLabel?: boolean }): JSX.Element {
  const status = props.status === 'confirmed' || props.status === 'archived' ? props.status : 'draft';
  const label = status === 'confirmed' ? '正史' : status === 'archived' ? '归档' : '草稿';
  const shortLabel = status === 'confirmed' ? '印' : status === 'archived' ? '档' : '稿';
  return (
    <span className={`spirit-canon spirit-canon--${status}`} aria-label={label}>
      {props.withLabel ? label : shortLabel}
    </span>
  );
}

export function ImportanceTicks(props: { value?: number | null; max?: number }): JSX.Element {
  const max = Number.isFinite(props.max) && props.max !== undefined ? Math.max(0, Math.floor(props.max)) : 10;
  const rawValue = typeof props.value === 'number' && Number.isFinite(props.value) ? props.value : 0;
  const value = Math.min(max, Math.max(0, Math.floor(rawValue)));
  const label = `重要度 ${value}`;
  return (
    <span className="spirit-ticks" title={label} aria-label={label}>
      {Array.from({ length: max }, (_, index) => <i key={index} className={index < value ? 'is-on' : undefined} />)}
    </span>
  );
}

export function SpiritLightCard(props: { settled?: boolean; className?: string; children: ReactNode }): JSX.Element {
  return (
    <section className={['spirit-light-card', props.settled ? 'is-settled spirit-anim-ink-settle' : '', props.className].filter(Boolean).join(' ')}>
      {props.children}
    </section>
  );
}

function isEmptyReadingValue(value: string | number | null | undefined) {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
}

export function ReadingField(props: {
  id?: string;
  label: string;
  value?: string | number | null;
  foldAfterChars?: number;
  expanded?: boolean;
  onExpandedChange?: (next: boolean) => void;
  emptyActions?: ReactNode;
  highlighted?: boolean;
}): JSX.Element {
  const { foldAfterChars = 260 } = props;
  const [internalExpanded, setInternalExpanded] = useState(false);
  const expanded = props.expanded ?? internalExpanded;

  if (isEmptyReadingValue(props.value)) {
    return (
      <section id={props.id} className="spirit-reading spirit-reading--empty">
        <div className="spirit-reading__label">{props.label}</div>
        <div className="spirit-reading__empty">{t('bookSpirit.reading.empty')}</div>
        {props.emptyActions ? <div className="spirit-reading__ops">{props.emptyActions}</div> : null}
      </section>
    );
  }

  const text = String(props.value);
  const charCount = [...text].length;
  const canFold = charCount > foldAfterChars;
  const folded = canFold && !expanded;
  const toggleExpanded = () => {
    const next = !expanded;
    props.onExpandedChange?.(next);
    if (props.expanded === undefined) setInternalExpanded(next);
  };

  return (
    <section id={props.id} className={['spirit-reading', canFold ? 'spirit-reading--long' : '', folded ? 'is-folded' : '', props.highlighted ? spiritMotion.justInked : ''].filter(Boolean).join(' ')}>
      <div className="spirit-reading__label">
        <span>{props.label}</span>
        <span className="spirit-reading__count">{charCount} 字</span>
      </div>
      <div className="spirit-reading__body">{text}</div>
      {canFold ? <Button className="spirit-reading__toggle" theme="borderless" size="small" onClick={toggleExpanded}>{expanded ? '收起' : `展开全文 · ${charCount} 字`}</Button> : null}
    </section>
  );
}

export function EmptyFieldsFold(props: { labels: string[]; children?: ReactNode }): JSX.Element | null {
  if (props.labels.length === 0) return null;
  return (
    <details className="spirit-empty-fold">
      <summary>{`未填写 ${props.labels.length} 项 · ${props.labels.join('、')}`}</summary>
      {props.children}
    </details>
  );
}

export function VersionSourceMark(props: { source?: string | null }): JSX.Element {
  const source = props.source === 'ai' || props.source === 'imported' ? props.source : 'user';
  const text = source === 'ai' ? '灵' : source === 'imported' ? '卷' : '笔';
  return <span className={['spirit-version-source', source === 'ai' ? 'is-ai' : ''].filter(Boolean).join(' ')} aria-label={`来源${text}`}>{text}</span>;
}

export const spiritMotion = {
  inkSettle: 'spirit-anim-ink-settle',
  dissipate: 'spirit-anim-dissipate',
  stamp: 'spirit-anim-stamp',
  lamp: 'spirit-anim-lamp',
  pageTurn: 'spirit-anim-page-turn',
  reveal: 'spirit-anim-reveal',
  justInked: 'spirit-anim-just-inked',
} as const;

export function replayAnimation(el: Element | null, className: string): void {
  if (!el) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  el.classList.remove(className);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(className);
}

/** The sweep is decorative and belongs to the page that is being turned. */
export function replayPageTurn(el: Element | null): () => void {
  if (!el || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return () => {};
  replayAnimation(el, spiritMotion.pageTurn);
  el.querySelectorAll(':scope > .spirit-page-sweep').forEach((sweep) => sweep.remove());
  const sweep = document.createElement('i');
  sweep.className = 'spirit-page-sweep';
  sweep.setAttribute('aria-hidden', 'true');
  el.appendChild(sweep);
  const remove = () => sweep.remove();
  sweep.addEventListener('animationend', remove, { once: true });
  const timer = window.setTimeout(remove, 550);
  return () => { window.clearTimeout(timer); remove(); };
}
