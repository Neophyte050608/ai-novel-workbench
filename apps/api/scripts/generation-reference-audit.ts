import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { GenerationTraceService } from '../src/modules/generation/generation-trace.service';

async function main() {
  const projectId = process.argv[2];
  if (!projectId) throw new Error('Usage: pnpm exec tsx scripts/generation-reference-audit.ts <projectId>');
  const db = new PrismaService();
  try {
    const issues = await new GenerationTraceService(db).auditReferences(projectId);
    console.log(JSON.stringify({ projectId, issues }, null, 2));
    if (issues.some((issue) => issue.code !== 'legacy_incomplete')) process.exitCode = 1;
  } finally { await db.$disconnect(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
