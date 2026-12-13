import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { ProjectsService } from './projects.service';
import { CharactersService } from '../characters/characters.service';
import { LlmProviderService } from '../llm-provider/llm-provider.service';

test('project update rejects nested Prisma deletes before any write', async () => {
  let writes = 0;
  const prisma = {
    project: {
      findFirst: async () => ({ id: 'project', deletedAt: null }),
      update: async () => { writes++; return {}; },
    },
    $transaction: async (fn: (tx: unknown) => unknown) => fn(prisma),
  };
  await assert.rejects(new ProjectsService(prisma as any).update('project', { chapters: { deleteMany: {} } } as any), BadRequestException);
  assert.equal(writes, 0);
});

test('character update rejects project reassignment and confirmation injection', async () => {
  const prisma = {
    project: { findFirst: async () => ({ id: 'project' }) },
    character: { findFirst: async () => ({ id: 'character', projectId: 'project' }), update: async ({ data }: any) => data },
  };
  const service = new CharactersService(prisma as any);
  await assert.rejects(service.updateCharacter('project', 'character', { projectId: 'other' } as any), BadRequestException);
  await assert.rejects(service.updateCharacter('project', 'character', { canonStatus: 'confirmed' } as any), BadRequestException);
});

test('invalid taxonomy and provider URL input produce BadRequest rather than TypeError', async () => {
  await assert.rejects(new ProjectsService({} as any).create({ title: 'book', genreIds: 'invalid' } as any), BadRequestException);
  const providers = new LlmProviderService({} as any, {} as any, {} as any);
  await assert.rejects(providers.listMagpieModels({ baseUrl: 42 } as any), BadRequestException);
});

test('project nullable chapter and word counts can still be cleared', async () => {
  const prisma: any = {
    project: { findFirst: async () => ({ id: 'p', deletedAt: null }), update: async ({ data }: any) => data },
    $queryRaw: async () => [],
    $transaction: async (fn: any) => fn(prisma),
  };
  const result = await new ProjectsService(prisma).update('p', { estimatedChapters: null, wordsPerChapter: null } as any);
  assert.equal(result.estimatedChapters, null);
  assert.equal(result.wordsPerChapter, null);
});
