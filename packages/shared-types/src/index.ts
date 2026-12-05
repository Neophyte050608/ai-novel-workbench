export type GenerationSseEvent =
  | { type: 'started'; taskId: string }
  | { type: 'context_ready'; contextSnapshotId: string }
  | { type: 'delta'; content: string }
  | { type: 'message'; message: string }
  | { type: 'done'; resultId: string }
  | { type: 'error'; code: string; message: string };

export interface ProjectSummary {
  id: string;
  title: string;
  genre?: string | null;
  summary?: string | null;
  writingStyle?: string | null;
}
// Explicit exports keep runtime names discoverable for ESM consumers of the
// CommonJS build (Node's named-export detection cannot follow export-star).
export {
  characterRoleOptions,
  characterRelationshipOptions,
  storyFieldIssues,
  storyCharacterFields,
  storyLocationFields,
  missingStoryFields,
  isCharacterRelationshipType,
  characterRelationshipCategory,
} from './story-preparation';
export type {
  CharacterRole,
  CharacterRelationshipType,
  StoryFieldStatus,
  StoryCastMember,
  StoryField,
} from './story-preparation';
