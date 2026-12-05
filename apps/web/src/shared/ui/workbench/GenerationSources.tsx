import { useId } from 'react';
import type { GenerationSource } from './generationDisplay';
import './streamingPreview.css';

export function GenerationSources({ sources, title = '本次参考资料', description }: {
  sources: GenerationSource[]; title?: string; description?: string;
}) {
  const id = useId();
  const unique = sources.filter((source, index) => sources.findIndex((item) => item.id === source.id) === index);
  const kinds = [...new Set(unique.map((source) => source.kind))];
  return <details className="generation-sources">
    <summary aria-controls={id}>
      <span>{title}</span><span className="generation-sources-count">{unique.length} 项</span>
      {kinds.length > 0 && <span className="generation-sources-kinds">{kinds.slice(0, 3).join(' · ')}{kinds.length > 3 ? ' 等' : ''}</span>}
    </summary>
    <div id={id}>
      {description && <p className="generation-sources-description">{description}</p>}
      {unique.length === 0 ? <p className="generation-sources-description">本轮未提供可展示的资料来源。</p>
        : <ul tabIndex={unique.length > 4 ? 0 : undefined} aria-label="资料来源列表">{unique.map((source) => <li key={source.id}>
          <span className="generation-source-kind">{source.kind}</span>
          <div><strong>{source.name}</strong>{source.note && <p>{source.note}</p>}</div>
        </li>)}</ul>}
    </div>
  </details>;
}
