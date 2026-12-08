import type { GeneratedDraft } from '../ai-drafts/types';

export interface WritingDraftDialogContext {
  selectedSceneId?: string;
}
export interface WritingDraftDialogTarget {
  activeTab: 'flow' | 'body' | 'summaries';
  sceneId?: string;
  sceneTab?: 'plan' | 'version' | 'summary' | 'handoff';
  sceneAiMode?: 'chapter_scenes' | 'scene_plan';
  chapterAiMode?: 'chapter_version' | 'chapter_summary';
  sceneBodyRecapRequest?: { mode: 'scene_version' } | { mode: 'scene_recap'; scope: 'summary' | 'handoff' };
}

/** Returns only navigation intent. Selecting resources and opening sheets remain with T06. */
export function resolveDraftDialogTarget(
  draft: Pick<GeneratedDraft, 'targetType' | 'targetId'>,
  context: WritingDraftDialogContext = {},
): WritingDraftDialogTarget | undefined {
  if (draft.targetType === 'chapter_scenes') return { activeTab: 'flow', sceneAiMode: 'chapter_scenes' };
  if (draft.targetType === 'chapter_version' || draft.targetType === 'chapter_summary') {
    return { activeTab: draft.targetType === 'chapter_version' ? 'body' : 'summaries', chapterAiMode: draft.targetType };
  }
  const sceneId = draft.targetId && draft.targetId !== context.selectedSceneId ? draft.targetId : undefined;
  if (draft.targetType === 'scene_plan') {
    return { activeTab: 'flow', sceneId, sceneTab: 'plan', sceneAiMode: 'scene_plan' };
  }
  if (draft.targetType === 'scene_version') {
    return { activeTab: 'flow', sceneId, sceneTab: 'version', sceneBodyRecapRequest: { mode: 'scene_version' } };
  }
  if (draft.targetType === 'scene_summary' || draft.targetType === 'scene_handoff') {
    const scope = draft.targetType === 'scene_summary' ? 'summary' : 'handoff';
    return { activeTab: 'flow', sceneId, sceneTab: scope, sceneBodyRecapRequest: { mode: 'scene_recap', scope } };
  }
  return undefined;
}
