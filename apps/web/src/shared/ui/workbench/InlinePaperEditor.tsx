import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@douyinfe/semi-ui';
import './inlinePaperEditor.css';

export function InlinePaperEditor({ title, dirty, saving, error, onSave, onClose, children }: {
  title: string; dirty: boolean; saving: boolean; error?: { title: string; message: string };
  onSave: () => void; onClose: () => void; children: ReactNode;
}) {
  const [exitRequested, setExitRequested] = useState(false);
  const host = useRef<HTMLElement>(null);
  useEffect(() => {
    host.current?.querySelector<HTMLElement>('textarea,input')?.focus({ preventScroll: true });
  }, []);
  return <section ref={host} className="spirit-chapter-inline-editor" aria-label={title}>
    <div className="spirit-chapter-inline-bar">
      <div><strong>{title}</strong><span role="status">{saving ? '正在保存' : dirty ? '有未保存修改' : '执笔中'}</span></div>
      <div className="spirit-chapter-inline-actions">
        <Button onClick={() => dirty ? setExitRequested(true) : onClose()}>取消</Button>
        <Button theme="solid" type="primary" loading={saving} disabled={saving} onClick={onSave}>保存</Button>
      </div>
    </div>
    {exitRequested ? <div className="spirit-chapter-inline-exit" role="alert">
      <span>这份纸页有未保存的修改。</span>
      <Button onClick={() => setExitRequested(false)}>继续编辑</Button>
      <Button type="danger" onClick={onClose}>放弃修改</Button>
    </div> : null}
    {error ? <div className="spirit-chapter-inline-error" role="alert"><strong>{error.title}</strong><p>{error.message}</p></div> : null}
    {children}
  </section>;
}
