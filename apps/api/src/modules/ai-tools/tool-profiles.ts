import type { AiToolMode, AiToolName } from '@ai-novel/shared-types';
import type { ToolProfile, ToolProfileKey } from './tool.types';

const freezeProfile = (profile: ToolProfile): ToolProfile =>
  Object.freeze({
    ...profile,
    tools: Object.freeze([...profile.tools].sort((a, b) => a.localeCompare(b))),
  });

export const TOOL_PROFILES: Readonly<Record<ToolProfileKey, ToolProfile>> = Object.freeze({
  'project_profile.create': freezeProfile({
    key: 'project_profile.create',
    tools: [],
    maxRounds: 0,
    totalCharBudget: 0,
    defaultToolMode: 'off',
  }),
  'project_profile.revise': freezeProfile({
    key: 'project_profile.revise',
    tools: ['get_project_bible', 'list_assets_index', 'read_story_excerpt'],
    maxRounds: 2,
    totalCharBudget: 4000,
    defaultToolMode: 'auto',
  }),
  'story_entities.build': freezeProfile({
    key: 'story_entities.build',
    tools: [
      'check_continuity_rules',
      'get_asset_profile',
      'get_entity_network',
      'get_project_bible',
      'list_assets_index',
    ],
    maxRounds: 3,
    totalCharBudget: 4000,
    defaultToolMode: 'auto',
  }),
  'story_entities.extract': freezeProfile({
    key: 'story_entities.extract',
    tools: [
      'check_continuity_rules',
      'get_asset_profile',
      'list_assets_index',
      'read_story_excerpt',
    ],
    maxRounds: 2,
    totalCharBudget: 6000,
    defaultToolMode: 'auto',
  }),
  'planning.structure': freezeProfile({
    key: 'planning.structure',
    tools: [
      'get_asset_profile',
      'get_project_bible',
      'list_assets_index',
      'query_memories',
      'read_story_excerpt',
    ],
    maxRounds: 3,
    totalCharBudget: 5000,
    defaultToolMode: 'auto',
  }),
  'writing.prose': freezeProfile({
    key: 'writing.prose',
    tools: ['get_asset_profile', 'query_memories', 'read_story_excerpt'],
    maxRounds: 2,
    totalCharBudget: 8000,
    defaultToolMode: 'off',
  }),
  'memory.extract': freezeProfile({
    key: 'memory.extract',
    tools: ['get_asset_profile', 'list_assets_index', 'query_memories'],
    maxRounds: 2,
    totalCharBudget: 4000,
    defaultToolMode: 'auto',
  }),
  'writing.review': freezeProfile({
    key: 'writing.review',
    tools: [
      'get_asset_profile',
      'get_entity_network',
      'query_memories',
      'read_story_excerpt',
      'search_story',
    ],
    maxRounds: 4,
    totalCharBudget: 10000,
    defaultToolMode: 'auto',
  }),
});

export function resolveToolProfile(key: ToolProfileKey): ToolProfile {
  return TOOL_PROFILES[key];
}

export function resolveEffectiveToolMode(
  profile: ToolProfile,
  requestedMode?: AiToolMode,
): AiToolMode {
  if (profile.tools.length === 0 || profile.maxRounds <= 0 || profile.totalCharBudget <= 0) {
    return 'off';
  }
  return requestedMode ?? profile.defaultToolMode;
}

export function isToolAllowedInProfile(profile: ToolProfile, toolName: AiToolName): boolean {
  return profile.tools.includes(toolName);
}
