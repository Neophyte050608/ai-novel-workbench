import { useEffect, useRef, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { GenerationStatus, type GenerationStatusProps } from './GenerationStatus';
import { GenerationSources } from './GenerationSources';
import type { GenerationSource } from './generationDisplay';
import './streamingPreview.css';

export type PreviewField = { label: string; value: string };
export function StreamingPreview({ groups, sources, sourceDescription, ...statusProps }: GenerationStatusProps & {
  groups: { title?: string; fields: PreviewField[] }[];
  sources?: GenerationSource[];
  sourceDescription?: string;
}) {
  const [following, setFollowing] = useState(true);
  const scroll = useRef<HTMLDivElement>(null);
  const identity = statusProps.taskId ?? statusProps.startedAt ?? statusProps.title;
  const content = groups.map((group) => group.fields.map((field) => field.value).join('')).join('');
  const fieldCount = groups.reduce((count, group) => count + group.fields.length, 0);
  const charCount = Array.from(content).length;
  useEffect(() => {
    setFollowing(true);
  }, [identity]);
  useEffect(() => {
    if (following && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [content, following, identity]);

  return <section className="streaming-preview" aria-label={`${statusProps.title}生成预览`}>
    <GenerationStatus key={identity} {...statusProps} />
    {sources && <GenerationSources sources={sources} description={sourceDescription} />}
    <div className="streaming-preview-reading-head">
      <h3>{['succeeded', 'failed', 'canceled'].includes(statusProps.status) ? '已收到的内容' : '正在展开的内容'}</h3>
      <span><span>{fieldCount} 项已展开</span> · {charCount.toLocaleString('zh-CN')} 字</span>
    </div>
    <div className="streaming-preview-body" ref={scroll} tabIndex={0} role="region" aria-label="生成内容" onScroll={() => {
      const element = scroll.current;
      if (element) setFollowing(element.scrollHeight - element.scrollTop - element.clientHeight < 48);
    }}>
      {!fieldCount && <div className="streaming-preview-empty">
        <span aria-hidden="true">未落笔</span><p>{['failed', 'canceled', 'succeeded'].includes(statusProps.status)
          ? '本次没有可展示的字段内容。' : '模型返回内容后，字段文字会在这里逐步展开。'}</p>
      </div>}
      {groups.map((group, index) => <article key={index}>
        {group.title && <h4>{group.title}</h4>}
        <dl>{group.fields.map((field) => <div key={field.label}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}</dl>
      </article>)}
    </div>
    <footer className="streaming-preview-footer">
      <span>{following ? (['failed', 'canceled', 'succeeded'].includes(statusProps.status)
        ? '内容已保留，可继续阅读' : '随内容继续展开') : '已暂停跟随，可以继续向上阅读'}</span>
      {!following && <Button size="small" theme="light" onClick={() => setFollowing(true)}>回到最新内容</Button>}
    </footer>
  </section>;
}
