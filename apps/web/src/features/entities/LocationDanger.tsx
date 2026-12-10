import { locationDangerLevel } from './locationFields';

const labels = ['安全', '低', '中', '高', '致命'];

export function LocationDanger({ value }: { value: unknown }) {
  const level = locationDangerLevel(value);
  if (level < 0) return <span>{String(value ?? '').trim() || '—'}</span>;
  return <span className="spirit-danger-diamonds paper-meta-row paper-list--fields">
    <span className="spirit-danger-diamonds__scale paper-list--fields" aria-hidden="true">
      {[1, 2, 3, 4].map((tick) => <span key={tick} className={`spirit-danger-diamonds__diamond${tick <= level ? ' is-filled' : ''}`} />)}
    </span>
    <span className="spirit-danger-diamonds__label">{labels[level]}</span>
  </span>;
}
