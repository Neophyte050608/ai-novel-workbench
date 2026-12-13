import { useEffect, useRef, useState } from 'react';
import { Button, Select } from '@douyinfe/semi-ui';
import { missingStoryFields, storyEntityRegistry, storyEntityDisplayName, isCharacterRelationshipType, type StoryEntityKind } from '@ai-novel/shared-types';
import { loadAllRelationships } from '../entities/relationshipQuery';
import { listChapters } from '../chapters/api';
import { listScenes } from '../chapters/sceneApi';
import type { Relationship } from '../entities/types';
import type { PreparationEntity } from './useStoryPreparation';
import type { GenerateStoryEntitiesInput } from '../ai-drafts/types';

export function PreparationActions({ projectId, kind, entities, loadEntities, disabled, generate }: {
  projectId: string; kind: StoryEntityKind; entities: PreparationEntity[]; loadEntities: () => Promise<void>;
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
  const scope = useRef<object>();
  const reads = useRef(new Map<'entities' | 'chapters' | 'scenes' | 'relationships', object>());
  useEffect(() => { const owner = {}; scope.current = owner; return () => { scope.current = undefined; }; }, [projectId, kind]);
  const fields = storyEntityRegistry[kind].fields;
  const incomplete = entities.filter((item) => item.canonStatus !== 'archived'
    && missingStoryFields(item as unknown as Record<string, unknown>, fields).length);

  async function load(intent: 'entities' | 'chapters' | 'scenes' | 'relationships', work: (current: () => boolean) => Promise<void>) {
    const owner = scope.current;
    const request = {};
    reads.current.set(intent, request);
    const current = () => scope.current === owner && reads.current.get(intent) === request;
    setBusy(true);
    setError('');
    try { await work(current); }
    catch (cause) { if (current()) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally {
      if (current()) {
        reads.current.delete(intent);
        setBusy(reads.current.size > 0);
      }
    }
  }

  return <details className="story-preparation-sources" onToggle={event => {
    if (event.currentTarget.open) void load('entities', loadEntities);
  }}>
    <summary>整理已有资料与创作中新增资料</summary>
    <label><span id={`preparation-complete-${kind}`}>选择待补全资料</span>
      <Select aria-labelledby={`preparation-complete-${kind}`} multiple value={targetIds} disabled={disabled || busy}
        optionList={incomplete.map((item) => ({ value: item.id, label: `${storyEntityDisplayName(item as unknown as Record<string, unknown>, kind)} · 缺${missingStoryFields(item as unknown as Record<string, unknown>, fields).map(field => field.label).join('、')}` }))}
        onChange={(value) => setTargetIds(value as string[])} style={{ width: '100%' }} />
    </label>
    <Button disabled={disabled || busy || !targetIds.length || targetIds.length > 10}
      onClick={() => void generate({ kind, mode: 'complete', targetIds })}>生成补全建议</Button>
    {kind === 'characters' && <>
      <Button disabled={disabled || busy} onClick={() => void load('relationships', async current => {
        const all = await loadAllRelationships(projectId, { sourceType: 'character', targetType: 'character' }, () => !current());
        if (!all || !current()) return;
        setRelationships(all.filter((item) => item.canonStatus !== 'archived' && !isCharacterRelationshipType(item.relationType)));
      })}>查看待分类人物关系</Button>
      {relationships.length > 0 && <Button disabled={disabled || busy}
        onClick={() => void generate({ mode: 'classify', targetIds: relationships.slice(0, 10).map((item) => item.id) })}>
        整理前 {Math.min(10, relationships.length)} 条关系分类
      </Button>}
      {relationships.length > 0 && <ul>{relationships.map((item) => <li key={item.id}>{item.label || item.relationType}</li>)}</ul>}
    </>}
    <Button disabled={disabled || busy} onClick={() => void load('chapters', async current => {
      const items = await listChapters(projectId);
      if (!current()) return;
      setChapters(items.filter((item) => item.status !== 'archived').map((item) => ({ id: item.id, title: item.title || item.plannedTitle || '未命名章节' })));
    })}>选择规划或正文来源</Button>
    {chapters.length > 0 && <>
      <span id={`preparation-chapter-${kind}`}>资料来源章节</span>
      <Select aria-labelledby={`preparation-chapter-${kind}`} value={chapterId || undefined} optionList={chapters.map((item) => ({ value: item.id, label: item.title }))}
        disabled={disabled || busy} onChange={(value) => {
          const id = String(value);
          setChapterId(id); setSceneId(''); setScenes([]);
          void load('scenes', async current => {
            const items = await listScenes(projectId, id);
            if (!current()) return;
            setScenes(items.filter((item) => item.canonStatus !== 'archived')
              .map((item) => ({ id: item.id, title: item.title || '未命名场景' })));
          });
        }} style={{ width: '100%' }} />
      <span id={`preparation-scene-${kind}`}>资料来源场景</span>
      <Select aria-labelledby={`preparation-scene-${kind}`} value={sceneId} optionList={[{ value: '', label: '整个章节' }, ...scenes.map((item) => ({ value: item.id, label: item.title }))]}
        disabled={disabled || busy} onChange={(value) => setSceneId(String(value))} style={{ width: '100%' }} />
      <span id={`preparation-material-${kind}`}>创作材料类型</span>
      <Select aria-labelledby={`preparation-material-${kind}`} value={sourceType} disabled={disabled || busy}
        optionList={[{ value: 'planning', label: '当前规划' }, { value: 'manuscript', label: '当前正文' }]}
        onChange={(value) => setSourceType(value as 'planning' | 'manuscript')} style={{ width: '100%' }} />
      <Button disabled={disabled || busy || !chapterId}
        onClick={() => void generate({ kind, mode: 'extract', chapterId, sceneId: sceneId || undefined, sourceType })}>提取新增资料建议</Button>
    </>}
    <p>{kind === 'characters' ? '补全与分类会生成待审修订。' : '补全会生成待审修订。'}提取建议保留来源版本和原文证据。</p>
    {error && <p role="alert">{error}</p>}
  </details>;
}
