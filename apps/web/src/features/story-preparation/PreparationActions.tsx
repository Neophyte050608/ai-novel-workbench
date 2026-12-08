import { useState } from 'react';
import { Button, Select } from '@douyinfe/semi-ui';
import { missingStoryFields, storyCharacterFields, storyLocationFields, isCharacterRelationshipType } from '@ai-novel/shared-types';
import { loadAllRelationships } from '../entities/relationshipQuery';
import { listChapters } from '../chapters/api';
import { listScenes } from '../chapters/sceneApi';
import type { Character, Location, Relationship } from '../entities/types';
import type { GenerateStoryEntitiesInput } from '../ai-drafts/types';

export function PreparationActions({ projectId, kind, characters, locations, disabled, generate }: {
  projectId: string; kind: 'characters' | 'locations'; characters: Character[]; locations: Location[];
  disabled: boolean; generate: (input: Partial<GenerateStoryEntitiesInput>) => Promise<void>;
}) {
  const [targetIds, setTargetIds] = useState<string[]>([]);
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [chapters, setChapters] = useState<{ id: string; title: string }[]>([]);
  const [scenes, setScenes] = useState<{ id: string; title: string }[]>([]);
  const [chapterId, setChapterId] = useState('');
  const [sceneId, setSceneId] = useState('');
  const [sourceType, setSourceType] = useState<'planning' | 'manuscript'>('manuscript');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fields = kind === 'characters' ? storyCharacterFields : storyLocationFields;
  const incomplete = (kind === 'characters' ? characters : locations).filter((item) => item.canonStatus !== 'archived'
    && missingStoryFields(item as unknown as Record<string, unknown>, fields).length);

  async function load(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await work(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  }

  return <details className="story-preparation-sources">
    <summary>整理已有资料与创作中新增资料</summary>
    <label>补全缺失字段
      <Select aria-label="选择待补全资料" multiple value={targetIds} disabled={disabled || busy}
        optionList={incomplete.map((item) => ({ value: item.id, label: item.name }))}
        onChange={(value) => setTargetIds(value as string[])} style={{ width: '100%' }} />
    </label>
    <Button disabled={disabled || busy || !targetIds.length || targetIds.length > 10}
      onClick={() => void generate({ mode: 'complete', targetIds })}>生成补全建议</Button>
    {kind === 'characters' && <>
      <Button disabled={disabled || busy} onClick={() => void load(async () => {
        const all = await loadAllRelationships(projectId, { sourceType: 'character', targetType: 'character' });
        if (!all) return;
        setRelationships(all.filter((item) => item.canonStatus !== 'archived' && !isCharacterRelationshipType(item.relationType)));
      })}>查看待分类人物关系</Button>
      {relationships.length > 0 && <Button disabled={disabled || busy}
        onClick={() => void generate({ mode: 'classify', targetIds: relationships.slice(0, 10).map((item) => item.id) })}>
        整理前 {Math.min(10, relationships.length)} 条关系分类
      </Button>}
      {relationships.length > 0 && <ul>{relationships.map((item) => <li key={item.id}>{item.label || item.relationType}</li>)}</ul>}
    </>}
    <Button disabled={disabled || busy} onClick={() => void load(async () => {
      const items = await listChapters(projectId);
      setChapters(items.filter((item) => item.status !== 'archived').map((item) => ({ id: item.id, title: item.title || item.plannedTitle || '未命名章节' })));
    })}>选择规划或正文来源</Button>
    {chapters.length > 0 && <>
      <Select aria-label="资料来源章节" value={chapterId || undefined} optionList={chapters.map((item) => ({ value: item.id, label: item.title }))}
        disabled={disabled || busy} onChange={(value) => {
          const id = String(value);
          setChapterId(id); setSceneId(''); setScenes([]);
          void load(async () => setScenes((await listScenes(projectId, id)).filter((item) => item.canonStatus !== 'archived')
            .map((item) => ({ id: item.id, title: item.title || '未命名场景' }))));
        }} style={{ width: '100%' }} />
      <Select aria-label="资料来源场景" value={sceneId} optionList={[{ value: '', label: '整个章节' }, ...scenes.map((item) => ({ value: item.id, label: item.title }))]}
        disabled={disabled || busy} onChange={(value) => setSceneId(String(value))} style={{ width: '100%' }} />
      <Select aria-label="创作材料类型" value={sourceType} disabled={disabled || busy}
        optionList={[{ value: 'planning', label: '当前规划' }, { value: 'manuscript', label: '当前正文' }]}
        onChange={(value) => setSourceType(value as 'planning' | 'manuscript')} style={{ width: '100%' }} />
      <Button disabled={disabled || busy || !chapterId}
        onClick={() => void generate({ mode: 'extract', chapterId, sceneId: sceneId || undefined, sourceType })}>提取新增资料建议</Button>
    </>}
    <p>补全与分类会生成待审修订。提取建议保留来源版本和原文证据。</p>
    {error && <p role="alert">{error}</p>}
  </details>;
}
