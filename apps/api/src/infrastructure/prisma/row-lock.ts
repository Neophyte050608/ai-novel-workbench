import { Prisma } from '@prisma/client';

type LockClient = Pick<Prisma.TransactionClient, '$queryRaw'>;

/** Table names are fixed here; IDs are always bound parameters. */
export async function lockDraft(client: LockClient, projectId: string, draftId: string) {
  await client.$queryRaw(Prisma.sql`SELECT id FROM "GeneratedDraft" WHERE id = ${draftId} AND "projectId" = ${projectId} FOR UPDATE`);
}

export async function lockChapterPlan(client: LockClient, projectId: string, planId: string) {
  await client.$queryRaw(Prisma.sql`SELECT id FROM "ChapterPlan" WHERE id = ${planId} AND "projectId" = ${projectId} FOR UPDATE`);
}

export async function lockScene(client: LockClient, projectId: string, sceneId: string) {
  await client.$queryRaw(Prisma.sql`SELECT id FROM "Scene" WHERE id = ${sceneId} AND "projectId" = ${projectId} FOR UPDATE`);
}

export async function lockHierarchy(client: LockClient, projectId: string, kind: string) {
  await client.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`hierarchy:${kind}:${projectId}`}, 0))::text`);
}
