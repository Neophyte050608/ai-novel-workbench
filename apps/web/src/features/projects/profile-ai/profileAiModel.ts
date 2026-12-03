import type { GeneratedDraft } from '../../ai-drafts/types';
import { projectProfileDraftFieldGroups, type ProjectProfileDraftFieldKey } from '../projectProfileDraftReview';

export const profileEditableFields = projectProfileDraftFieldGroups.flatMap((group) => [...group.fields]).filter((field) => field.key !== 'compressedStory');
export type ProfileIntent = 'revise' | 'reimagine';

export function readProfileReviewMetadata(draft?: GeneratedDraft) {
  const value = draft?.generationMetadata;
  const data = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    intent: data.intent === 'reimagine' ? 'reimagine' as const : 'revise' as const,
    fieldKeys: Array.isArray(data.fieldKeys) ? data.fieldKeys.filter((key): key is ProjectProfileDraftFieldKey => typeof key === 'string' && profileEditableFields.some((field) => field.key === key)) : [],
    note: typeof data.note === 'string' ? data.note : '',
    question: typeof data.question === 'string' ? data.question : '',
    instruction: typeof data.instruction === 'string' ? data.instruction : '',
    scoped: data.intent === 'revise' || data.intent === 'reimagine',
  };
}
