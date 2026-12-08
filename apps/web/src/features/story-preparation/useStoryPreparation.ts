import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as draftApi from '../ai-drafts/api';
import type { GeneratedDraft } from '../ai-drafts/types';
import { listCharacters, listLocations } from '../entities/api';
import type { Character, Location } from '../entities/types';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import {
  notifyBookSpiritDraftsChanged,
  notifyBookSpiritHappy,
} from '../../shared/book-spirit/bookSpiritBus';
import { useGenerationStream } from '../ai-drafts/useGenerationStream';
import type { GenerateStoryEntitiesInput } from '../ai-drafts/types';
import type { StoryCastMember } from '@ai-novel/shared-types';
import { previewStoryContext, type PreparationContext } from './api';
import {
  asRecord, canResolveRelationship, changeField, defaultCount, groupRounds, roundEndpointMap,
  type StoryEntityKind, type StoryField, type StoryPayload,
} from './storyPreparationModel';

export const preparationApi = { ...draftApi, listCharacters, listLocations, previewStoryContext };
export type PreparationApi = typeof preparationApi;
type Review = { payload: StoryPayload; selected: boolean; endpointMap: Record<string, string> };

export function useStoryPreparation({ projectId, initialKind = 'characters', quickEntry = false, api = preparationApi, onChanged }: {
  projectId: string; initialKind?: StoryEntityKind; quickEntry?: boolean;
  api?: PreparationApi; onChanged?: () => void | Promise<void>;
}) {
  const [kind, setKind] = useState<StoryEntityKind>(initialKind);
  const [mode, setMode] = useState<'prepare' | 'add'>(quickEntry ? 'add' : 'prepare');
  const [selectedCastKeys, setSelectedCastKeys] = useState<string[]>([]);
  const [newCount, setNewCount] = useState(0);
  const [instructions, setInstructions] = useState({ characters: '', locations: '' });
  const [counts, setCounts] = useState({ characters: 5, locations: 3 });
  const [characters, setCharacters] = useState<Character[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [drafts, setDrafts] = useState<GeneratedDraft[]>([]);
  const [reviews, setReviews] = useState<Record<string, Review>>({});
  const [activeRoundId, setActiveRoundId] = useState<string>();
  const [selectedDraftIds, setSelectedDraftIds] = useState<string[]>([]);
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<string[]>([]);
  const [selectedLocationIds, setSelectedLocationIds] = useState<string[]>([]);
  const [context, setContext] = useState<PreparationContext>();
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const guard = useUnsavedChangesGuard();
  const dirtyReviews = useRef(new Set<string>());
  const { markDirty: markStreamDirty, resetDirty: resetStreamDirty } = guard;
  const restoredTask = useRef<string>();
  const stream = useGenerationStream({
    storageKey: `ai-novel-workbench.preparation-stream:${projectId}`,
    projectId,
    onProgress: (progress) => {
      if (restoredTask.current === progress.taskId) return;
      if (['succeeded', 'failed', 'canceled'].includes(progress.status)) return;
      restoredTask.current = progress.taskId;
      const request = asRecord(progress.input?.request);
      if (request.mode === 'prepare' || request.mode === 'add') setMode(request.mode);
      if (typeof request.newCount === 'number') setNewCount(request.newCount);
      if (Array.isArray(progress.input?.requiredCharacters)) setSelectedCastKeys(progress.input.requiredCharacters.map((item) => String(asRecord(item).key)));
      const requestKind = request.kind === 'locations' ? 'locations' : 'characters';
      setKind(requestKind);
      initialized.current = true;
      if (typeof request.instruction === 'string') setInstructions((previous) => ({ ...previous, [requestKind]: request.instruction as string }));
      if (typeof request.count === 'number' && request.count >= 1 && request.count <= 10) setCounts((previous) => ({ ...previous, [requestKind]: request.count as number }));
      const sourceIds = (value: unknown) => Array.isArray(value) ? value.map((item) => asRecord(item).id).filter((id): id is string => typeof id === 'string') : [];
      setSelectedDraftIds(sourceIds(progress.input?.selectedDrafts));
      setSelectedCharacterIds(sourceIds(progress.input?.selectedCharacters));
      setSelectedLocationIds(sourceIds(progress.input?.selectedLocations));
    },
    onComplete: async (progress) => {
      const owner = lifetime.current;
      const generated = progress.drafts ?? [];
      await refresh(owner);
      if (!current(owner)) return;
      setActiveRoundId(progress.taskId);
      setNotice(generated[0]?.targetType === 'story_cast' ? '故事角色已识别，请核对身份并选择建档角色'
        : generated.length ? `已生成 ${generated.length} 项待审建议` : '该材料没有尚未建档的新资料');
      await onChanged?.();
    },
  });
  useEffect(() => {
    if (stream.active) markStreamDirty('story-stream');
    else resetStreamDirty('story-stream');
  }, [markStreamDirty, resetStreamDirty, stream.active]);
  const lifetime = useRef<object>();
  const running = useRef(false);
  const initialized = useRef(false);
  const rounds = groupRounds(drafts, kind);
  const catalog = drafts.find((draft) => draft.targetType === 'story_cast' && draft.status === 'pending');
  const cast = (Array.isArray(asRecord(catalog?.payload).cast) ? asRecord(catalog?.payload).cast : []) as StoryCastMember[];
  const catalogRef = useRef<string>();
  useEffect(() => {
    if (!catalog || catalogRef.current === catalog.id) return;
    catalogRef.current = catalog.id;
    const members = (asRecord(catalog.payload).cast ?? []) as StoryCastMember[];
    const missing = members.filter((member) => member.roleType !== 'minor' && castAvailable(member, characters, drafts));
    setSelectedCastKeys(missing.slice(0, 10).map((member) => member.key));
    setNewCount(Math.max(0, 5 - members.length));
  }, [catalog, characters, drafts]);
  function castAvailable(member: StoryCastMember, currentCharacters: Character[], currentDrafts: GeneratedDraft[]) {
    const names = [member.name, ...member.aliases];
    return !currentCharacters.some((item) => item.id === member.existingCharacterId
      || [item.name, ...(item.aliases ?? [])].some((name) => names.includes(name)))
      && !currentDrafts.some((draft) => draft.targetType === 'story_character' && draft.status === 'pending' && !draft.targetId
        && (draft.id === member.pendingDraftId || [asRecord(draft.payload).name,
          ...(Array.isArray(asRecord(draft.payload).aliases) ? asRecord(draft.payload).aliases as string[] : [])]
          .some((name) => names.includes(String(name)))));
  }
  const activeRound = rounds.find((round) => round.id === activeRoundId) ?? rounds.find((round) => round.drafts.some((draft) => draft.status === 'pending')) ?? rounds[0];
  const pendingDrafts = activeRound?.drafts.filter((draft) => draft.status === 'pending') ?? [];
  const pendingRounds = rounds.filter((round) => round.drafts.some((draft) => draft.status === 'pending'));
  const endpointMap = {
    ...roundEndpointMap(activeRound, characters),
  } as Record<string, string>;
  const selectedKeys = new Set(pendingDrafts.filter((draft) => draft.targetType === 'story_character' && reviews[draft.id]?.selected).map((draft) => String(reviews[draft.id].payload.key)));
  const selected = pendingDrafts.filter((draft) => reviews[draft.id]?.selected && (draft.targetType !== 'story_relationship' || Boolean(draft.targetId) || canResolveRelationship(reviews[draft.id].payload, { ...endpointMap, ...reviews[draft.id].endpointMap }, selectedKeys)));

  useLayoutEffect(() => {
    const owner = {};
    lifetime.current = owner;
    return () => { lifetime.current = undefined; };
  }, [projectId]);

  function current(owner: object | undefined) { return Boolean(owner && lifetime.current === owner); }

  function mergeDrafts(next: GeneratedDraft[]) {
    setDrafts(next);
    setReviews((previous) => {
      const result = { ...previous };
      for (const draft of next) {
        if (result[draft.id] && dirtyReviews.current.has(draft.id)) continue;
        const saved = asRecord(asRecord(draft.generationMetadata).review);
        result[draft.id] = {
          payload: asRecord(draft.payload),
          selected: typeof saved.selected === 'boolean' ? saved.selected : true,
          endpointMap: asRecord(saved.endpointMap) as Record<string, string>,
        };
      }
      return result;
    });
  }

  async function refresh(owner: object | undefined) {
    const [nextCharacters, nextLocations, nextDrafts] = await Promise.all([
      api.listCharacters(projectId), api.listLocations(projectId), api.listAiDrafts(projectId),
    ]);
    if (!current(owner)) return;
    setCharacters(nextCharacters);
    setLocations(nextLocations);
    mergeDrafts(nextDrafts);
    setSelectedCastKeys((keys) => keys.filter((key) => {
      const member = cast.find((item) => item.key === key);
      if (!member) return true;
      return castAvailable(member, nextCharacters, nextDrafts);
    }));
    if (!initialized.current) {
      initialized.current = true;
      setCounts({
        characters: defaultCount('characters', nextCharacters.filter((item) => item.canonStatus === 'confirmed').length, quickEntry && initialKind === 'characters'),
        locations: defaultCount('locations', nextLocations.filter((item) => item.canonStatus === 'confirmed').length, quickEntry && initialKind === 'locations'),
      });
    }
  }

  useEffect(() => {
    const owner = lifetime.current;
    refresh(owner).catch((failure) => { if (current(owner)) setError(errorText(failure)); })
      .finally(() => { if (current(owner)) setLoading(false); });
  // The workspace is keyed by project and entry, so this loads exactly once per session.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function run(action: string, work: (owner: object) => Promise<void>) {
    if (running.current || stream.active || !lifetime.current) return false;
    const owner = lifetime.current;
    running.current = true;
    setBusy(action);
    setError('');
    setNotice('');
    if (['generate', 'apply', 'save', 'discard'].includes(action)) guard.markDirty('story-operation');
    try { await work(owner); return current(owner); }
    catch (failure) { if (current(owner)) setError(errorText(failure)); return false; }
    finally {
      if (current(owner)) {
        setBusy('');
        running.current = false;
        guard.resetDirty('story-operation');
      }
    }
  }

  function changeReview(id: string, patch: Partial<Review>) {
    if (running.current || stream.active) return;
    dirtyReviews.current.add(id);
    guard.markDirty('story-review');
    setReviews((previous) => ({ ...previous, [id]: { ...previous[id], ...patch } }));
  }

  async function saveReviews(owner: object, items = pendingDrafts) {
    for (const draft of items) {
      const review = reviews[draft.id];
      if (!review || !current(owner)) continue;
      const updated = await api.updateAiDraft(projectId, draft.id, {
        payload: review.payload,
        review: { selected: review.selected, endpointMap: review.endpointMap },
      });
      if (current(owner)) {
        setDrafts((previous) => previous.map((item) => item.id === updated.id ? updated : item));
        dirtyReviews.current.delete(draft.id);
        syncReviewGuard();
      }
    }
  }

  function syncReviewGuard() {
    if (dirtyReviews.current.size) guard.markDirty('story-review');
    else guard.resetDirty('story-review');
  }

  function generationInput() {
    return { kind, mode: kind === 'characters' ? mode : 'add' as const,
      count: counts[kind], instruction: instructions[kind], selectedDraftIds, selectedCharacterIds, selectedLocationIds,
      ...(kind === 'characters' && mode === 'prepare' ? { castDraftId: catalog?.id, selectedCastKeys, newCount } : {}),
    };
  }

  async function generate(feedback?: string, draftId?: string, actionInput?: Partial<GenerateStoryEntitiesInput>) {
    await run('generate', async (owner) => {
      if (guard.isDirty('story-review')) await saveReviews(owner);
      if (!current(owner)) return;
      const revision = feedback && pendingDrafts.some((draft) => Boolean(draft.targetId));
      const source = feedback ? pendingDrafts : [];
      const focused = draftId ? pendingDrafts.find((draft) => draft.id === draftId) : undefined;
      const input = {
        ...generationInput(),
        ...actionInput,
          ...(feedback ? {
            mode: revision ? asRecord(pendingDrafts[0]?.generationMetadata).mode as 'complete' | 'classify' : 'add' as const,
            ...(revision ? { targetIds: pendingDrafts.map((draft) => draft.targetId!).filter(Boolean) } : {
              count: source.filter((draft) => draft.targetType === (kind === 'characters' ? 'story_character' : 'story_location')).length,
            }),
            feedback: focused ? `重点调整卡片 ${draftId}，其他建议沿用作者当前编辑。作者意见：${feedback}` : feedback,
            sourceDraftIds: source.map((draft) => draft.id),
            selectedDraftIds: [...new Set([...selectedDraftIds, ...source.map((draft) => draft.id)])],
          } : {}),
      };
      if (api.startStoryStream && typeof EventSource !== 'undefined') {
        await stream.start((requestKey) => api.startStoryStream(projectId, { ...input, requestKey }));
        return;
      }
      const generated = await api.generateStoryEntities(projectId, input);
      if (!current(owner)) return;
      await refresh(owner);
      if (!current(owner)) return;
      setActiveRoundId(generated[0]?.sourceTaskId ?? generated[0]?.id);
      setContext(undefined);
      setNotice(`已生成 ${generated.filter((draft) => draft.targetType !== 'story_relationship').length} 项建议`);
      notifyBookSpiritDraftsChanged(projectId);
      await onChanged?.();
    });
  }

  async function applySelected(ids?: string[]) {
    return run('apply', async (owner) => {
      const items = ids ? pendingDrafts.filter(draft => ids.includes(draft.id)) : selected;
      if (!items.length) throw new Error('请先选择待审建议');
      if (ids && items.some(draft => draft.targetType === 'story_relationship' && !draft.targetId
        && !canResolveRelationship(reviews[draft.id].payload, { ...endpointMap, ...reviews[draft.id].endpointMap }, new Set()))) {
        throw new Error('请先采用关联人物，或把关系端点对应到已有角色');
      }
      await saveReviews(owner, items);
      if (!current(owner)) return;
      const mappings = { ...endpointMap };
      const ordered = [...items.filter((draft) => draft.targetType !== 'story_relationship'), ...items.filter((draft) => draft.targetType === 'story_relationship')];
      let completed = 0;
      try {
        for (const draft of ordered) {
          if (!current(owner)) break;
          const key = reviews[draft.id].payload.key;
          const ownMappings = reviews[draft.id].endpointMap;
          const applied = await api.applyAiDraft(projectId, draft.id, {
            endpointMap: { ...mappings, ...ownMappings },
            ...(draft.targetType === 'story_character' && typeof key === 'string' && ownMappings[key]
              ? { existingCharacterId: ownMappings[key] } : {}),
          });
          completed++;
          if (draft.targetType === 'story_character' && typeof key === 'string' && applied.appliedTargetId) mappings[key] = applied.appliedTargetId;
          if (current(owner)) setDrafts((previous) => previous.map((item) => item.id === applied.id ? applied : item));
        }
      } catch (failure) {
        throw new Error(`已采用 ${completed} 项，其余保留待审。${errorText(failure)}`, { cause: failure });
      } finally {
        if (current(owner)) {
          await refresh(owner);
          await onChanged?.();
        }
      }
      if (current(owner)) {
        setNotice(`已采用 ${completed} 项`);
        if (completed > 0) notifyBookSpiritHappy(projectId);
      }
    });
  }

  async function discardRound() {
    await run('discard', async (owner) => {
      try {
        for (const draft of pendingDrafts) {
          if (!current(owner)) break;
          const discarded = await api.discardAiDraft(projectId, draft.id);
          if (current(owner)) {
            setDrafts((previous) => previous.map((item) => item.id === discarded.id ? discarded : item));
            dirtyReviews.current.delete(draft.id);
            syncReviewGuard();
          }
        }
      } finally {
        if (current(owner)) {
          await refresh(owner); await onChanged?.();
          notifyBookSpiritDraftsChanged(projectId);
        }
      }
    });
  }

  return {
    kind, mode, setMode, cast, catalog, selectedCastKeys, setSelectedCastKeys, newCount, setNewCount,
    counts, characters, locations, drafts, reviews, rounds, activeRound, pendingDrafts, pendingRounds,
    selectedDraftIds, selectedCharacterIds, selectedLocationIds, context,
    busy: busy || (stream.active ? 'generate' : ''),
    loading, error: stream.error || error, notice, selected, endpointMap, selectedKeys, stream,
    instruction: instructions[kind],
    changeKind: (next: StoryEntityKind) => guard.guard('story-review', () => {
      setKind(next); setActiveRoundId(undefined); setContext(undefined);
      resetCurrentReviews();
    }),
    setInstruction: (value: string) => { setInstructions((previous) => ({ ...previous, [kind]: value })); setContext(undefined); },
    setCount: (value: number) => { setCounts((previous) => ({ ...previous, [kind]: value })); setContext(undefined); },
    selectRound: (id: string) => guard.guard('story-review', () => {
      setActiveRoundId(id);
      const metadata = asRecord(rounds.find((round) => round.id === id)?.drafts[0]?.generationMetadata);
      if (typeof metadata.instruction === 'string') setInstructions((previous) => ({ ...previous, [kind]: metadata.instruction as string }));
      if (typeof metadata.count === 'number' && metadata.count >= 1 && metadata.count <= 10) setCounts((previous) => ({ ...previous, [kind]: metadata.count as number }));
      resetCurrentReviews();
    }),
    toggleReference: (id: string) => { setSelectedDraftIds((previous) => previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]); setContext(undefined); },
    toggleCharacterReference: (id: string) => { setSelectedCharacterIds((previous) => previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]); setContext(undefined); },
    toggleLocationReference: (id: string) => { setSelectedLocationIds((previous) => previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]); setContext(undefined); },
    changeField: (id: string, field: StoryField, value: string) => changeReview(id, { payload: changeField(reviews[id].payload, field, value) }),
    selectDraft: (id: string, checked: boolean) => changeReview(id, { selected: checked }),
    mapEndpoint: (id: string, key: string, characterId: string) => {
      const mappings = { ...reviews[id].endpointMap };
      if (characterId) mappings[key] = characterId;
      else delete mappings[key];
      changeReview(id, { endpointMap: mappings });
    },
    save: () => run('save', async (owner) => { await saveReviews(owner); if (current(owner)) setNotice('审阅进度已保存'); }),
    preview: () => run('preview', async (owner) => { const result = await api.previewStoryContext(projectId, generationInput()); if (current(owner)) setContext(result); }),
    retry: () => run('load', async (owner) => { await refresh(owner); if (current(owner)) setLoading(false); }),
    generate, applySelected, discardRound,
    isDraftDirty: (id: string) => dirtyReviews.current.has(id),
    saveDraft: (id: string) => run('save', async owner => {
      const item = pendingDrafts.find(draft => draft.id === id);
      if (!item) throw new Error('这份建议已不在待审列表');
      await saveReviews(owner, [item]);
      if (current(owner)) setNotice('这张建议的修改已保存');
    }),
    discardDraft: (id: string) => run('discard', async owner => {
      const item = pendingDrafts.find(draft => draft.id === id);
      if (!item) throw new Error('这份建议已不在待审列表');
      const discarded = await api.discardAiDraft(projectId, id);
      if (!current(owner)) return;
      setDrafts(previous => previous.map(draft => draft.id === id ? discarded : draft));
      dirtyReviews.current.delete(id);
      syncReviewGuard();
      setNotice('这张建议已丢弃');
      await onChanged?.();
    }),
    applyDraft: (id: string) => applySelected([id]),
    resetDraft: (id: string) => {
      if (running.current || stream.active) return;
      const draft = drafts.find(draft => draft.id === id);
      if (!draft) return;
      const saved = asRecord(asRecord(draft.generationMetadata).review);
      dirtyReviews.current.delete(id);
      syncReviewGuard();
      setReviews(previous => ({ ...previous, [id]: {
        payload: asRecord(draft.payload), selected: typeof saved.selected === 'boolean' ? saved.selected : true,
        endpointMap: asRecord(saved.endpointMap) as Record<string, string>,
      } }));
    },
    recognizeCast: () => generate(undefined, undefined, { kind: 'characters', mode: 'cast' }),
    generateAction: (input: Partial<GenerateStoryEntitiesInput>) => generate(undefined, undefined, input),
    editCast: (key: string, patch: Partial<StoryCastMember>) => run('save', async (owner) => {
      if (!catalog) return;
      const updated = await api.updateAiDraft(projectId, catalog.id, { payload: { cast: cast.map((member) => member.key === key ? { ...member, ...patch } : member) } });
      if (current(owner)) {
        setDrafts((previous) => previous.map((draft) => draft.id === catalog.id ? updated : draft));
        const updatedCast = asRecord(updated.payload).cast as StoryCastMember[];
        setSelectedCastKeys((keys) => keys.filter((selectedKey) => {
          const member = updatedCast.find((item) => item.key === selectedKey);
          return Boolean(member && castAvailable(member, characters, drafts));
        }));
        setContext(undefined);
      }
    }),
  };

  function resetCurrentReviews() {
    dirtyReviews.current.clear();
    syncReviewGuard();
    setReviews((previous) => {
      const result = { ...previous };
      for (const draft of pendingDrafts) {
        const saved = asRecord(asRecord(draft.generationMetadata).review);
        result[draft.id] = {
          payload: asRecord(draft.payload), selected: typeof saved.selected === 'boolean' ? saved.selected : true,
          endpointMap: asRecord(saved.endpointMap) as Record<string, string>,
        };
      }
      return result;
    });
  }
}

function errorText(error: unknown) { return error instanceof Error ? error.message : String(error); }
