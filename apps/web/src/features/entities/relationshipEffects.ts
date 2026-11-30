import { buildRelationshipTargetOptions, type RelationshipTargetOption } from './relationships';
import {
  listAbilities,
  listCharacters,
  listFactions,
  listLocations,
  listSpecies,
  listStoryItems,
  listWorldItems,
  listWorldRules,
} from './api';

export async function loadRelationshipTargetOptions(projectId: string): Promise<RelationshipTargetOption[]> {
  const [characters, locations, factions, species, storyItems, abilities, worldRules, worldItems] = await Promise.all([
    listCharacters(projectId),
    listLocations(projectId),
    listFactions(projectId),
    listSpecies(projectId),
    listStoryItems(projectId),
    listAbilities(projectId),
    listWorldRules(projectId),
    listWorldItems(projectId),
  ]);
  return buildRelationshipTargetOptions({ characters, locations, factions, species, storyItems, abilities, worldRules, worldItems });
}
