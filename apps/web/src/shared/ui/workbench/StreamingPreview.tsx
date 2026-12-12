import { useEffect, useRef, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { GenerationStatus, type GenerationStatusProps } from './GenerationStatus';
import { GenerationSources } from './GenerationSources';
import type { GenerationSource } from './generationDisplay';

export type PreviewField = { label: string; value: string };
export function StreamingPreview({ groups, sources, sourceDescription, scrollMode = 'container', ...statusProps }: GenerationStatusProps & {
  groups: { title?: string; fields: PreviewField[] }[];
  sources?: GenerationSource[];
  sourceDescription?: string;
  scrollMode?: 'container' | 'page';
}) {
  const [following, setFollowing] = useState(true);
  const scroll = useRef<HTMLDivElement>(null);
  const identity = statusProps.taskId ?? statusProps.startedAt ?? statusProps.title;
  const content = groups.map((group) => group.fields.map((field) => field.value).join('')).join('');
  const fieldCount = groups.reduce((count, group) => count + group.fields.length, 0);
  const charCount = Array.from(content).length;
  const isPageFlow = scrollMode === 'page';
  const isTerminal = ['succeeded', 'failed', 'canceled'].includes(statusProps.status);
  useEffect(() => {
    setFollowing(true);
  }, [identity]);
  useEffect(() => {
    if (!isPageFlow && following && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [content, following, identity, isPageFlow]);

  return <section className="streaming-preview" data-scroll-mode={scrollMode} aria-label={`${statusProps.title}生成预览`}>
    <GenerationStatus key={identity} {...statusProps} />
    {sources && <GenerationSources sources={sources} description={sourceDescription} />}
    <div className="streaming-preview-reading-head">
      <h3>{isTerminal ? '已收到的内容' : '正在展开的内容'}</h3>
      <span><span>{fieldCount} 项已展开</span> · {charCount.toLocaleString('zh-CN')} 字</span>
    </div>
    <div className="streaming-preview-body" ref={scroll} tabIndex={isPageFlow ? undefined : 0} role="region" aria-label="生成内容" onScroll={isPageFlow ? undefined : () => {
      const element = scroll.current;
      if (element) setFollowing(element.scrollHeight - element.scrollTop - element.clientHeight < 48);
    }}>
      {!fieldCount && <div className="streaming-preview-empty">
        <span aria-hidden="true">未落笔</span><p>{isTerminal
          ? '本次没有可展示的字段内容。' : '模型返回内容后，字段文字会在这里逐步展开。'}</p>
      </div>}
      {groups.map((group, index) => <article key={index}>
        {group.title && <h4>{group.title}</h4>}
        <dl>{group.fields.map((field) => <div key={field.label}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}</dl>
      </article>)}
    </div>
    <footer className="streaming-preview-footer">
      <span>{isPageFlow
        ? (isTerminal ? '内容已保留，随页面继续浏览' : '内容随页面自然展开')
        : following ? (isTerminal
          ? '内容已保留，可继续阅读' : '随内容继续展开') : '已暂停跟随，可以继续向上阅读'}</span>
      {!isPageFlow && !following && <Button size="small" theme="light" onClick={() => setFollowing(true)}>回到最新内容</Button>}
    </footer>
  </section>;
}
