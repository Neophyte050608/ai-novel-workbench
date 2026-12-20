export const AI_TOOL_NAMES = Object.freeze([
  'get_project_bible',
  'list_assets_index',
  'get_asset_profile',
  'get_entity_network',
  'search_story',
  'read_story_excerpt',
  'query_memories',
  'check_continuity_rules',
] as const);
export type AiToolName = (typeof AI_TOOL_NAMES)[number];

export const AI_TOOL_MODES = Object.freeze(['off', 'auto'] as const);
export type AiToolMode = (typeof AI_TOOL_MODES)[number];

export const AI_TOOL_KINDS = Object.freeze(['read', 'verify'] as const);
export type AiToolKind = (typeof AI_TOOL_KINDS)[number];

export const AI_TOOL_ACTIVITY_PHASES = Object.freeze(['calling', 'completed', 'degraded'] as const);
export type AiToolActivityPhase = (typeof AI_TOOL_ACTIVITY_PHASES)[number];

export interface AiToolSourceRef {
  type: string;
  id: string;
  label?: string;
}

export interface AiToolError {
  code: string;
  message: string;
  retryable: boolean;
  action: string;
  fields?: string[];
}

export interface AiToolCallTraceItem {
  round: number;
  callId: string;
  toolName: AiToolName;
  summary: string;
  ok: boolean;
  cached?: boolean;
  truncated?: boolean;
  resultChars: number;
  durationMs: number;
  sourceRefs: AiToolSourceRef[];
  errorCode?: string;
}

export interface AiToolActivityEvent {
  phase: AiToolActivityPhase;
  round: number;
  toolName?: AiToolName;
  summary: string;
  ok?: boolean;
  durationMs?: number;
}
