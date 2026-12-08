import { useEffect, useRef, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { getScene } from '../chapters/sceneApi';
import { getChapter } from '../chapters/api';

export function RelationshipEvidenceButton({ projectId, type, id, onOpen }: {
  projectId: string; type: string; id: string; onOpen: (chapterId: string, sceneId?: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const owner = useRef<object>();
  useEffect(() => {
    const scope = {};
    owner.current = scope;
    return () => { owner.current = undefined; };
  }, [projectId, type, id]);
  async function open() {
    if (busy) return;
    setBusy(true); setError('');
    const scope = owner.current;
    try {
      if (type === 'chapter') {
        const chapter = await getChapter(projectId, id);
        if (owner.current !== scope) return;
        if (chapter.projectId !== projectId || chapter.deletedAt) throw new Error('来源章节已不可用');
        onOpen(id);
      }
      else {
        const scene = await getScene(projectId, id);
        if (owner.current !== scope) return;
        if (scene.projectId !== projectId || scene.deletedAt) throw new Error('来源场景已不可用');
        onOpen(scene.chapterId, scene.id);
      }
    } catch (cause) { if (owner.current === scope) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { if (owner.current === scope) setBusy(false); }
  }
  return <div><Button size="small" disabled={busy} loading={busy} onClick={() => void open()}>回到来源章节 / 场景</Button>
    {error ? <p role="alert">{error}</p> : null}</div>;
}
