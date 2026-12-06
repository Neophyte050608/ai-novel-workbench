import type { EntityRecord } from './model';
import { useStoryEntityCompletion, type CharacterCompletionApi } from './useStoryEntityCompletion';

export type { CharacterCompletionApi } from './useStoryEntityCompletion';
/** Compatibility entry for the existing character workflow. */
export function useCharacterCompletion({ character, ...options }: {
  projectId: string; character: EntityRecord; kind?: 'characters' | 'locations';
  api?: CharacterCompletionApi; onApplied: () => Promise<void>;
}) {
  return useStoryEntityCompletion({ ...options, entity: character });
}
