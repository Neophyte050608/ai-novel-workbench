import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { ScenesService } from './scenes.service';
import { ChaptersService } from '../chapters/chapters.service';
import { LocationsService } from '../locations/locations.service';
import { ContextBuilderService } from '../context-builder/context-builder.service';

function fixture() {
  const rows: Record<string, any[]> = {
    project: [{ id: 'p', deletedAt: null }],
    chapter: [{ id: 'c', projectId: 'p', orderIndex: 0, deletedAt: null, currentVersionId: 'cv' }],
    scene: [{ id: 's', projectId: 'p', chapterId: 'c', orderIndex: 0, deletedAt: null, currentVersionId: 'sv', currentPlanId: 'sp', povCharacterId: 'person' }],
    chapterVersion: [{ id: 'cv', chapterId: 'c', content: 'original', source: 'user' }],
    sceneVersion: [{ id: 'sv', projectId: 'p', chapterId: 'c', sceneId: 's', content: 'original', source: 'user', deletedAt: null }],
    scenePlan: [{ id: 'sp', projectId: 'p', chapterId: 'c', sceneId: 's', deletedAt: null }],
    sceneSummary: [{ id: 'sum', projectId: 'p', chapterId: 'c', sceneId: 's', summary: 'confirmed original', canonStatus: 'confirmed', deletedAt: null }],
    sceneHandoff: [],
    chapterSummary: [],
    memoryEntry: [],
    memoryEntityLink: [],
    character: [{ id: 'person', projectId: 'p', name: 'A', personality: 'brave', motivation: 'rescue', background: 'traveller', canonStatus: 'confirmed', deletedAt: null }],
    characterState: [],
    location: [{ id: 'a', projectId: 'p', parentId: null, name: 'A', deletedAt: null }, { id: 'b', projectId: 'p', parentId: 'a', name: 'B', deletedAt: null }],
    chapterPlan: [], faction: [], species: [], worldRule: [], worldItem: [], storyItem: [], ability: [], generatedDraft: [], relationship: [],
  };
  let nextId = 1;
  const matches = (row: any, where: any) => Object.entries(where ?? {}).every(([key, val]: any) => {
    if (val === undefined) return true;
    if (val && typeof val === 'object') {
      if ('in' in val) return val.in.includes(row[key]);
      if ('lt' in val) return row[key] < val.lt;
    }
    return row[key] === val;
  });
  const prisma: any = {};
  for (const [name, data] of Object.entries(rows)) prisma[name] = {
    findFirst: async ({ where }: any) => data.find((row) => matches(row, where)) ?? null,
    findMany: async ({ where }: any) => data.filter((row) => matches(row, where)),
    create: async ({ data: input }: any) => { const row = { id: `new-${nextId++}`, deletedAt: null, ...input }; data.push(row); return row; },
    update: async ({ where, data: input }: any) => { const row = data.find((row) => matches(row, where)); Object.assign(row, input); return row; },
    updateMany: async ({ where, data: input }: any) => { const found = data.filter((row) => matches(row, where)); found.forEach((row) => Object.assign(row, input)); return { count: found.length }; },
    count: async ({ where }: any) => data.filter(row => matches(row, where)).length,
    createMany: async ({ data: input }: any) => { data.push(...input); return { count: input.length }; },
    deleteMany: async ({ where }: any) => { const found = data.filter(row => matches(row, where)); found.forEach(row => data.splice(data.indexOf(row), 1)); return { count: found.length }; },
  };
  prisma.$transaction = async (fn: any) => typeof fn === 'function' ? fn(prisma) : Promise.all(fn);
  prisma.$queryRaw = async () => [];
  return { rows, prisma };
}

test('version edits create revisions and preserve original chapter and scene text', async () => {
  const { rows, prisma } = fixture();
  const cv = await new ChaptersService(prisma).updateVersion('p', 'cv', { content: 'new chapter' });
  assert.notEqual(cv.id, 'cv');
  assert.equal(rows.chapterVersion[0].content, 'original');
  const sv = await new ScenesService(prisma).updateVersion('p', 'sv', { content: 'new scene' });
  assert.notEqual(sv.id, 'sv');
  assert.equal(sv.basedOnVersionId, 'sv');
  assert.equal(rows.sceneVersion[0].content, 'original');
});

test('confirmed summary edits require confirmation again', async () => {
  const { prisma } = fixture();
  const summary = await new ScenesService(prisma).updateSummary('p', 'sum', { summary: 'replacement' });
  assert.equal(summary.canonStatus, 'draft');
});

test('deleting current version and plan clears scene pointers', async () => {
  const { rows, prisma } = fixture();
  const service = new ScenesService(prisma);
  await service.deleteVersion('p', 'sv');
  await service.deletePlan('p', 'sp');
  assert.equal(rows.scene[0].currentVersionId, null);
  assert.equal(rows.scene[0].currentPlanId, null);
});

test('scene access and writes fail when project or chapter is deleted', async () => {
  const { rows, prisma } = fixture();
  rows.chapter[0].deletedAt = new Date();
  await assert.rejects(new ScenesService(prisma).createVersion('p', 's', { content: 'forbidden' }));
  rows.chapter[0].deletedAt = null;
  rows.project[0].deletedAt = new Date();
  await assert.rejects(new ScenesService(prisma).getScene('p', 's'));
});

test('hierarchy rejects a two-node ancestor cycle', async () => {
  const { prisma } = fixture();
  await assert.rejects(new LocationsService(prisma).updateLocation('p', 'a', { parentId: 'b' }), /cycle|ancestor/);
});

test('scene context retains user guidance and actual character fields', async () => {
  const { prisma } = fixture();
  const preview = await new ContextBuilderService(prisma).preview('p', { purpose: 'generate_scene', sceneId: 's', userInput: 'rescue A', userGuidance: 'first person' });
  assert.equal(preview.payload.userInput, 'rescue A');
  assert.equal(preview.payload.userGuidance, 'first person');
  assert.equal(preview.payload.related.povCharacter.personality, 'brave');
  assert.equal(preview.payload.related.povCharacter.motivation, 'rescue');
});
