import { useEffect, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { listGenres, listTags } from '../api';
import type { Project, TaxonomyItem } from '../types';

export function DossierTaxonomyEditor({ project, genreIds, tagIds, onChange }: {
  project: Project; genreIds: string[]; tagIds: string[]; onChange: (key: string, value: unknown) => void;
}) {
  const [genres, setGenres] = useState<TaxonomyItem[]>(() => project.genres.map((item) => item.genre));
  const [tags, setTags] = useState<TaxonomyItem[]>(() => project.tags.map((item) => item.tag));
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let current = true;
    setError('');
    Promise.all([listGenres(), listTags()]).then(([genres, tags]) => { if (current) { setGenres(genres); setTags(tags); setLoaded(true); } })
      .catch(() => { if (current) setError('类型与标签未能加载，可重试；已选分类仍会保留。'); });
    return () => { current = false; };
  }, [revision]);
  const unavailableGenres = loaded ? project.genres.filter((item) => genreIds.includes(item.genre.id) && !genres.some((genre) => genre.id === item.genre.id)) : [];
  const unavailableTags = loaded ? project.tags.filter((item) => tagIds.includes(item.tag.id) && !tags.some((tag) => tag.id === item.tag.id)) : [];
  const toggle = (values: string[], id: string) => values.includes(id) ? values.filter((value) => value !== id) : [...values, id];
  return <div className="spirit-dossier-taxonomy-editor paper-list">
    <fieldset><legend>作品类型</legend><p>首位为主类型，可点击已选类型的「设为主类型」调整。</p>
      <div>{genres.map((genre) => <span key={genre.id}>
        <Button size="small" aria-pressed={genreIds.includes(genre.id)} theme={genreIds.includes(genre.id) ? 'solid' : 'outline'} onClick={() => onChange('genreIds', toggle(genreIds, genre.id))}>{genreIds[0] === genre.id ? '主 · ' : ''}{genre.name}</Button>
        {genreIds.includes(genre.id) && genreIds[0] !== genre.id && <Button size="small" theme="borderless" aria-label={`将${genre.name}设为主类型`} onClick={() => onChange('genreIds', [genre.id, ...genreIds.filter((id) => id !== genre.id)])}>设为主类型</Button>}
      </span>)}{unavailableGenres.map(({ genre }) => <Button key={genre.id} size="small" type="warning" onClick={() => onChange('genreIds', genreIds.filter((id) => id !== genre.id))}>{genre.name} · 已停用，点击移除</Button>)}</div>
    </fieldset>
    <fieldset><legend>题材标签</legend><div>{tags.map((tag) => <Button key={tag.id} size="small" aria-pressed={tagIds.includes(tag.id)} theme={tagIds.includes(tag.id) ? 'solid' : 'outline'} onClick={() => onChange('tagIds', toggle(tagIds, tag.id))}>{tag.name}</Button>)}{unavailableTags.map(({ tag }) => <Button key={tag.id} size="small" type="warning" onClick={() => onChange('tagIds', tagIds.filter((id) => id !== tag.id))}>{tag.name} · 已停用，点击移除</Button>)}</div></fieldset>
    {error && <div role="alert"><span>{error}</span><Button size="small" onClick={() => setRevision((value) => value + 1)}>重试分类加载</Button></div>}
  </div>;
}
