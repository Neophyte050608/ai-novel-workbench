import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import './bookSpiritPrimitives.css';
import './bookSpiritMotion.css';
import { Button, Typography } from '@douyinfe/semi-ui';
import { t } from '../../i18n';
import bookSpiritHero from '../../../assets/book-spirit/optimized/book-spirit-character-hero.png';
import bookSpiritHeroFull from '../../../assets/book-spirit/book-spirit-character-hero.png';
import bookSpiritPortrait from '../../../assets/book-spirit/optimized/book-spirit-character-portrait.png';

const { Text } = Typography;

export type SpiritTone = 'default' | 'cinnabar' | 'gold' | 'jade' | 'ink' | 'lilac';
export type SpiritLanternState = 'empty' | 'draft' | 'canon' | 'blocked';

type BookSpiritAvatarProps = {
  size?: 'sm' | 'md' | 'lg';
  mood?: 'idle' | 'writing' | 'alert' | 'draft';
  className?: string;
  style?: CSSProperties;
};

export function BookSpiritAvatar({ size = 'md', mood = 'idle', className, style }: BookSpiritAvatarProps) {
  return (
    <span
      className={['book-spirit-avatar', `book-spirit-avatar--${size}`, `book-spirit-avatar--${mood}`, className].filter(Boolean).join(' ')}
      style={style}
      aria-hidden="true"
    />
  );
}

export function SpiritSealTag({ tone = 'default', children, className }: { tone?: SpiritTone; children: ReactNode; className?: string }) {
  return <span className={['spirit-seal-tag', `spirit-seal-tag--${tone}`, className].filter(Boolean).join(' ')}>{children}</span>;
}

export function SpiritStamp({ children, active = false }: { children: ReactNode; active?: boolean }) {
  return <span className={`spirit-stamp ${active ? 'spirit-stamp--active' : ''}`}>{children}</span>;
}

export function SheenCard({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  function handlePointerMove(event: PointerEvent<HTMLElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty('--spirit-sheen-x', `${event.clientX - rect.left}px`);
    event.currentTarget.style.setProperty('--spirit-sheen-y', `${event.clientY - rect.top}px`);
  }

  return <section className={['spirit-sheen-card', className].filter(Boolean).join(' ')} style={style} onPointerMove={handlePointerMove}>{children}</section>;
}

export function BookSpiritRitualStage({ active, title, description }: { active: boolean; title: string; description: string }) {
  return (
    <section className={`spirit-ritual-stage ${active ? 'is-active' : ''}`} aria-live="polite">
      <div className={`spirit-condense ${active ? 'is-running' : ''}`} aria-hidden="true">
        <span className="spirit-condense__core" />
        <span className="spirit-condense__halo" />
        <img className="spirit-condense__portrait spirit-ritual-character" src={bookSpiritPortrait} alt="" />
        <span className="spirit-condense__mote" />
        <span className="spirit-condense__mote" />
        <span className="spirit-condense__mote" />
        <span className="spirit-condense__mote" />
        <span className="spirit-condense__mote" />
      </div>
      <div className="spirit-ritual-copy">
        <SpiritSealTag tone={active ? 'lilac' : 'gold'}>{active ? t('bookSpirit.ritual.active') : t('bookSpirit.ritual.idle')}</SpiritSealTag>
        <Text strong>{title}</Text>
        <Text type="tertiary" size="small" style={{ display: 'block' }}>{description}</Text>
      </div>
      <span className="spirit-ritual-thread" aria-hidden="true" />
    </section>
  );
}

export function BookSpiritEmptyState({ title, description, action, compact = false }: { title: string; description: string; action?: ReactNode; compact?: boolean }) {
  return (
    <section className={`book-spirit-empty ${compact ? 'book-spirit-empty--compact' : ''}`}>
      <div className="book-spirit-empty__copy">
        <SpiritSealTag tone="gold">案头初开</SpiritSealTag>
        <h2>{title}</h2>
        <p>{description}</p>
        {action ? <div className="book-spirit-empty__action">{action}</div> : null}
      </div>
      <div className="book-spirit-empty__art" aria-hidden="true" />
    </section>
  );
}

export function BookSpiritInlineEmpty({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <section className="book-spirit-inline-empty">
      <div className="book-spirit-inline-empty__crest" aria-hidden="true">
        <span className="book-spirit-inline-empty__halo" />
        <BookSpiritAvatar size="md" mood="idle" />
      </div>
      <h3 className="book-spirit-inline-empty__title">{title}</h3>
      <p className="book-spirit-inline-empty__desc">{description}</p>
      {action ? <div className="book-spirit-inline-empty__action">{action}</div> : null}
    </section>
  );
}

export function SpiritVeilCard({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <section className={['spirit-veil-card', className].filter(Boolean).join(' ')} style={style}>
      {children}
    </section>
  );
}

export function SpiritLantern({ state, label }: { state: SpiritLanternState; label: string }) {
  return (
    <span className={`spirit-lantern spirit-lantern--${state}`}>
      <span className="spirit-lantern__dot" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function BookSpiritHeroArt({ variant = 'hero' }: { variant?: 'hero' | 'avatar' }) {
  return <img
    className={`book-spirit-hero-art book-spirit-hero-art--${variant}`}
    src={variant === 'hero' ? bookSpiritHeroFull : bookSpiritPortrait}
    srcSet={variant === 'hero' ? `${bookSpiritHero} 900w, ${bookSpiritHeroFull} 1672w` : undefined}
    sizes={variant === 'hero' ? '(max-width: 600px) calc(100vw - 32px), (max-width: 980px) calc(100vw - 48px), (max-width: 1080px) calc((100vw - 72px) * 0.57447), calc((100vw - 88px) * 0.57447)' : undefined}
    alt=""
    aria-hidden="true"
  />;
}

export function SpiritPrimaryButton(props: React.ComponentProps<typeof Button>) {
  return <Button theme="solid" type="primary" className="spirit-primary-button" {...props} />;
}
