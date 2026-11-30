import { buildRelationshipInput, type BuildRelationshipInputArgs } from './relationships';
import type { RelationshipInput } from './types';

export async function submitGenericRelationship(projectId: string, args: BuildRelationshipInputArgs, create: (projectId: string, input: RelationshipInput) => Promise<unknown>) {
  // Build and validate before invoking the general relationship endpoint.
  await create(projectId, buildRelationshipInput(args));
}
