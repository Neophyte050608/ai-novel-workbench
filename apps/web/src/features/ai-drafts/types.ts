export type GeneratedDraftStatus = 'pending' | 'applied' | 'discarded' | 'superseded' | string;

export interface GeneratedDraft {
  id: string;
  projectId: string;
  targetType: string;
  targetId?: string | null;
  draftType: string;
  payload: unknown;
  textPreview?: string | null;
  status: GeneratedDraftStatus;
  sourceTaskId?: string | null;
  feedback?: string | null;
  previousDraftId?: string | null;
  appliedTargetType?: string | null;
  appliedTargetId?: string | null;
  appliedAt?: string | null;
  discardedAt?: string | null;
  supersededAt?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  generationMetadata?: unknown;
}

export interface AiDraftListQuery {
  targetType?: string;
  targetId?: string;
  status?: GeneratedDraftStatus;
}

export interface CreateAiDraftInput {
  targetType: string;
  targetId?: string | null;
  draftType: string;
  payload: unknown;
  textPreview?: string | null;
  sourceTaskId?: string | null;
  feedback?: string | null;
  previousDraftId?: string | null;
}

export interface UpdateAiDraftInput {
  payload?: unknown;
  textPreview?: string | null;
  feedback?: string | null;
}

export interface ApplyAiDraftInput {
  activate?: boolean;
}

export interface RegenerateAiDraftInput {
  feedback?: string;
}

export interface GeneratedProjectProfileCandidate {
  id?: string;
  sourceTaskId?: string | null;
  sourceAttemptId?: string | null;
  targetType: 'project_profile';
  draftType: 'create';
  payload: unknown;
  textPreview: string;
}

export interface CreateProjectProfileDraftInput {
  idea?: string;
  userGuidance?: string;
  selectedDraftIds?: string[];
  includeDrafts?: boolean;
  providerId?: string;
  model?: string;
  temperature?: number;
}

export interface ReviseProjectProfileInput {
  intent?: 'revise' | 'reimagine';
  instruction: string;
  fieldKeys: string[];
  candidate?: Record<string, unknown>;
  providerId?: string;
  model?: string;
  temperature?: number;
}
