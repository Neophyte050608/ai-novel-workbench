import { Prisma } from '@prisma/client';

type LockClient = Pick<Prisma.TransactionClient, '$queryRaw'>;

/** Table names are fixed here; IDs are always bound parameters. */
export async function lockDraft(client: LockClient, projectId: string | null, draftId: string) {
  const scope = projectId === null ? Prisma.sql`"projectId" IS NULL` : Prisma.sql`"projectId" = ${projectId}`;
  await client.$queryRaw(Prisma.sql`SELECT id FROM "GeneratedDraft" WHERE id = ${draftId} AND ${scope} FOR UPDATE`);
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

export async function lockVolumeOrder(client: LockClient, projectId: string) {
  await client.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`volume-order:${projectId}`}, 0))::text`);
}

export async function lockChapterOrder(client: LockClient, projectId: string) {
  await client.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`chapter-order:${projectId}`}, 0))::text`);
}

export async function lockProject(client: LockClient, projectId: string, exclusive = false) {
  const mode = exclusive ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`;
  await client.$queryRaw(Prisma.sql`SELECT id FROM "Project" WHERE id = ${projectId} ${mode}`);
}

export async function lockChapter(client: LockClient, projectId: string, chapterId: string, exclusive = false) {
  const mode = exclusive ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`;
  await client.$queryRaw(Prisma.sql`SELECT id FROM "Chapter" WHERE id = ${chapterId} AND "projectId" = ${projectId} ${mode}`);
}

export async function lockGenerationTask(client: LockClient, projectId: string, taskId: string) {
  await client.$queryRaw(Prisma.sql`SELECT id FROM "GenerationTask" WHERE id = ${taskId} AND "projectId" = ${projectId} FOR UPDATE`);
}

export async function lockGenerationRequest(client: LockClient, projectId: string | null, requestKey: string) {
  const scope = projectId === null ? `generation:global:${requestKey}` : `generation:project:${projectId}:${requestKey}`;
  await client.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${scope}, 0))::text`);
}

export async function lockProviderDefaults(client: LockClient, projectId: string | null) {
  const scope = projectId === null ? 'provider-default:global' : `provider-default:project:${projectId}`;
  await client.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${scope}, 0))::text`);
}

export async function lockPromptTemplate(client: LockClient, templateId: string) {
  await client.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`prompt-template:${templateId}`}, 0))::text`);
}
