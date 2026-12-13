import type { GeneratedDraft, GenerateStoryEntitiesInput } from '../ai-drafts/types';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { storyEntityRegistry, storyFieldIssues, type StoryEntityKind } from '@ai-novel/shared-types';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import {
  notifyBookSpiritDraftsChanged,
  notifyBookSpiritHappy,
  notifyBookSpiritStreamState,
} from '../../shared/book-spirit/bookSpiritBus';
import * as drafts from '../ai-drafts/api';
import { isPersistedEntityId, type EntityRecord } from './model';
export type CharacterCompletionApi = {
  list: (projectId: string, query: { targetId: string; targetType: string; status: string }) => Promise<GeneratedDraft[]>;
  generate: (projectId: string, input: GenerateStoryEntitiesInput) => Promise<GeneratedDraft[]>;
  update: (projectId: string, id: string, input: { payload: unknown }) => Promise<GeneratedDraft>;
  apply: (projectId: string, id: string) => Promise<GeneratedDraft>;
  discard: (projectId: string, id: string) => Promise<GeneratedDraft>;
};
const defaultApi: CharacterCompletionApi = { list: drafts.listAiDrafts, generate: drafts.generateStoryEntities, update: drafts.updateAiDraft, apply: drafts.applyAiDraft, discard: drafts.discardAiDraft };
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function useStoryEntityCompletion({ projectId, entity: character, kind = 'characters', api = defaultApi, onApplied, disabled = false }: { projectId: string; entity: EntityRecord; kind?: StoryEntityKind; api?: CharacterCompletionApi; onApplied: () => Promise<void>; disabled?: boolean }) {
  const { targetType, label, fields: schemaFields } = storyEntityRegistry[kind];
  const [draft, setDraft] = useState<GeneratedDraft>();
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState<'generate' | 'apply' | 'discard' | 'sync'>();
  const [syncPending, setSyncPending] = useState(false);
  const [error, setError] = useState<string>();
  const [instruction, setInstruction] = useState('');
  const [visible, setVisible] = useState(false);
  const session = useRef<{ busy: boolean; adopted: boolean; revision: number }>();
  const current = useRef(character);
  current.current = character;
  const currentDisabled = useRef(disabled);
  currentDisabled.current = disabled;
  const guard = useUnsavedChangesGuard();
  const { resetDirty } = guard;
  useLayoutEffect(() => {
    session.current = { busy: false, adopted: false, revision: 0 };
    setDraft(undefined); setValues({}); setBusy(undefined); setSyncPending(false); setError(undefined); setInstruction(''); setVisible(false);
    resetDirty('character-completion');
    return () => { session.current = undefined; };
  }, [projectId, character.id, kind, resetDirty]);
  useEffect(() => {
    if (!isPersistedEntityId(character.id)) return;
    const owner = session.current;
    const revision = owner?.revision;
    api.list(projectId, { targetId: character.id, targetType, status: 'pending' }).then((items) => {
      if (session.current !== owner || owner?.busy || owner?.revision !== revision || owner?.revision !== 0) return;
      const saved = items.find((item) => item.projectId === projectId && item.targetId === character.id
        && item.targetType === targetType && item.status === 'pending' && record(item.generationMetadata).mode === 'complete');
      if (saved) { setDraft(saved); setValues(record(saved.payload)); }
    }).catch(() => { /* The author can still request a new completion when history cannot load. */ });
  }, [api, projectId, character.id, targetType]);
  useEffect(() => {
    const streamId = `entity-complete:${projectId}:${kind}:${character.id}`;
    notifyBookSpiritStreamState(streamId, busy === 'generate');
    return () => notifyBookSpiritStreamState(streamId, false);
  }, [busy, character.id, kind, projectId]);

  const fieldKeys = Array.isArray(record(draft?.generationMetadata).fieldKeys)
    ? (record(draft?.generationMetadata).fieldKeys as unknown[]).filter((key): key is string => typeof key === 'string') : [];
  const fields = schemaFields.filter((field) => fieldKeys.includes(field.key)
    && (kind === 'characters' || kind === 'locations' || field.key in values));
  const issues = draft ? storyFieldIssues(values, fields) : [];
  async function run(action: NonNullable<typeof busy>, work: (isCurrent: () => boolean) => Promise<void>) {
    const owner = session.current;
    if (!owner || owner.busy) return;
    owner.revision++;
    owner.busy = true; setBusy(action); setError(undefined);
    const isCurrent = () => session.current === owner;
    try { await work(isCurrent); }
    catch (cause) { if (isCurrent()) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { if (isCurrent()) { owner.busy = false; setBusy(undefined); } }
  }
  function assertWritable() {
    if (currentDisabled.current) throw new Error('当前档案正在执笔编辑，请退出执笔后再采用补全建议。');
    if (!isPersistedEntityId(current.current.id) || current.current.fields.canonStatus === 'archived') {
      throw new Error(`${label}档案当前不可采用补全建议。`);
    }
  }
  async function synchronize(isCurrent: () => boolean) {
    try { await onApplied(); }
    catch {
      if (isCurrent()) setError('补全已采用，但资料刷新失败，请重试资料同步。');
      return;
    }
    if (isCurrent()) { setSyncPending(false); setDraft(undefined); setVisible(false); setValues({}); }
  }
  async function retrySync() {
    if (!session.current?.adopted || !syncPending) return;
    await run('sync', synchronize);
  }
  async function generate() {
    if (!isPersistedEntityId(character.id) || character.fields.canonStatus === 'archived'
      || currentDisabled.current || syncPending || session.current?.busy || !guard.confirmDiscard('character-completion')) return;
    setVisible(true);
    await run('generate', async (isCurrent) => {
      let sourceDraftIds: string[] | undefined;
      if (draft && instruction.trim()) {
        await api.update(projectId, draft.id, { payload: values });
        if (!isCurrent()) return;
        assertWritable();
        sourceDraftIds = [draft.id];
      }
      const items = await api.generate(projectId, {
        kind, mode: 'complete', targetIds: [character.id],
        instruction: instruction.trim() || `结合小说卷宗和相关资料补全${label}缺失字段，保留已填写内容。`,
        ...(sourceDraftIds ? { feedback: instruction.trim(), sourceDraftIds } : {}),
      });
      if (!isCurrent()) return;
      const next = items.find((item) => item.projectId === projectId && item.status === 'pending'
        && item.targetId === character.id && item.targetType === targetType && record(item.generationMetadata).mode === 'complete');
      if (!next) throw new Error(`本次未返回当前${label}的补全建议`);
      session.current!.adopted = false;
      setDraft(next); setValues(record(next.payload)); resetDirty('character-completion');
      notifyBookSpiritDraftsChanged(projectId);
    });
  }
  function edit(key: string, value: unknown) {
    if (session.current?.busy || session.current?.adopted || currentDisabled.current || !fields.some(field => field.key === key)) return;
    if (session.current) session.current.revision++;
    setValues((current) => {
      const fieldStatus = { ...record(current.fieldStatus) };
      if (value !== null) delete fieldStatus[key];
      return { ...current, [key]: value, fieldStatus };
    });
    guard.markDirty('character-completion');
  }
  async function apply() {
    if (!draft || issues.length || !fields.length || session.current?.adopted
      || currentDisabled.current || !isPersistedEntityId(character.id) || character.fields.canonStatus === 'archived') return;
    const metadata = record(draft.generationMetadata);
    await run('apply', async (isCurrent) => {
      const unchanged = () => current.current.updatedAt === metadata.baselineUpdatedAt;
      if (!unchanged()) throw new Error(`${label}资料已修改，请重新生成补全建议。`);
      await api.update(projectId, draft.id, { payload: values });
      if (!isCurrent()) return;
      setDraft({ ...draft, payload: values });
      resetDirty('character-completion');
      assertWritable();
      if (!unchanged()) throw new Error(`${label}资料已修改，请重新生成补全建议。`);
      await api.apply(projectId, draft.id);
      if (!isCurrent()) return;
      session.current!.adopted = true;
      resetDirty('character-completion'); setSyncPending(true);
      notifyBookSpiritHappy(projectId);
      await synchronize(isCurrent);
    });
  }
  async function discard() {
    if (!draft || session.current?.adopted) return;
    await run('discard', async (isCurrent) => {
      await api.discard(projectId, draft.id);
      if (isCurrent()) { setDraft(undefined); setValues({}); setVisible(false); resetDirty('character-completion'); }
      notifyBookSpiritDraftsChanged(projectId);
    });
  }
  function close() {
    if (syncPending) return;
    if (!session.current?.busy) guard.guard('character-completion', () => {
      setValues(record(draft?.payload)); setInstruction(''); setVisible(false);
    });
  }
  function open() { setVisible(true); }
  return { draft, values, busy, error, instruction, visible, fields, issues, syncPending, retrySync, generate, apply, edit, discard, close, open,
    setInstruction: (text: string) => {
      if (session.current?.busy || session.current?.adopted || currentDisabled.current) return;
      if (session.current) session.current.revision++;
      setInstruction(text); guard.markDirty('character-completion');
    } };
}
