import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as writing from '@ai-novel/shared-types';
import type { SceneProfile } from '@ai-novel/shared-types';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ScenesService } from './scenes.service';

type AnyRecord = Record<string, any>;

test('MEM-1.1 Unicode tail keeps raw short text and aligns inside a fixed 500 codepoint window', () => {
  const service = new ScenesService({} as any);
  for (const content of ['', ' \n\t']) assert.equal(service.tailTextForContext(content), null);
  for (const content of [' 原文😀\n', '中'.repeat(500), '😀'.repeat(500)]) assert.equal(service.tailTextForContext(content), content);
  assert.equal(service.tailTextForContext('中'.repeat(3000)), '中'.repeat(500));
  assert.equal(service.tailTextForContext('😀'.repeat(501)), '😀'.repeat(500));
  assert.equal(service.tailTextForContext('前'.repeat(600) + '\n' + '尾'.repeat(400)), '尾'.repeat(400));
  assert.equal(service.tailTextForContext('前'.repeat(600) + '\n'), '前'.repeat(499) + '\n');
  assert.equal(service.tailTextForContext('前'.repeat(500) + '\n' + '尾'.repeat(499)), '尾'.repeat(499));
});

test('MEM-1.1 last scene reads only its active scoped version and latest confirmed handoff with stale identity', async () => {
  const queries: Array<[string, AnyRecord]> = [];
  let version: AnyRecord | null = { id: 'active', content: '中'.repeat(3000), createdAt: new Date(2) };
  let handoff: AnyRecord | null = { id: 'h', chapterId: 'c', sceneId: 'last', sceneVersionId: 'old', canonStatus: 'confirmed',
    nextSceneMust: ['接住'], updatedAt: new Date(3) };
  const service = new ScenesService({
    scene: { findMany: async (q: any) => { queries.push(['scene', structuredClone(q)]); return [{ id: 'last', currentVersionId: 'active' }]; } },
    sceneVersion: { findFirst: async (q: any) => { queries.push(['version', structuredClone(q)]); return version; } },
    sceneHandoff: { findMany: async (q: any) => { queries.push(['handoff', structuredClone(q)]); return handoff ? [handoff] : []; } },
  } as any);
  const result = await service.findLastSceneTailForContext('p', 'c');
  assert.equal(result?.tailText, '中'.repeat(500));
  assert.equal(result?.sceneVersionId, 'active');
  assert.equal(result?.handoff?.stale, true);
  assert.equal(Object.hasOwn(result!, 'content'), false);
  assert.deepEqual(queries[0], ['scene', { where: { projectId: 'p', chapterId: 'c', deletedAt: null, canonStatus: { not: 'archived' },
    chapter: { is: { id: 'c', projectId: 'p', deletedAt: null, status: { not: 'archived' } } } },
    orderBy: [{ orderIndex: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { id: true, currentVersionId: true } }]);
  assert.deepEqual(queries[1][1].where, { projectId: 'p', chapterId: 'c', sceneId: 'last', id: 'active', deletedAt: null });
  assert.deepEqual(queries[2][1], { where: { projectId: 'p', chapterId: 'c', sceneId: 'last', canonStatus: 'confirmed', deletedAt: null },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 });
  version = null;
  assert.equal((await service.findLastSceneTailForContext('p', 'c'))?.tailText, null);
  assert.equal((await service.findLastSceneTailForContext('p', 'c'))?.handoff?.id, 'h');
  handoff = { ...handoff, sceneVersionId: 'active' };
  version = { id: 'active', content: '短正文', createdAt: new Date(2) };
  assert.equal((await service.findLastSceneTailForContext('p', 'c'))?.handoff?.stale, false);
  handoff.updatedAt = new Date(1);
  handoff.sceneVersionId = null;
  assert.equal((await service.findLastSceneTailForContext('p', 'c'))?.handoff?.stale, true);
  const before = queries.length;
  await assert.rejects(service.findLastSceneTailForContext('', 'c'), BadRequestException);
  await assert.rejects(service.findLastSceneTailForContext('p', ''), BadRequestException);
  assert.equal(queries.length, before);
});

test('MEM-1.1 real owner query excludes lifecycle and scope violations without substituting inactive history', async () => {
  const { prisma, data } = createPrismaStub();
  const base = { projectId: 'project-1', chapterId: 'chapter-1', canonStatus: 'confirmed', deletedAt: null, createdAt: new Date(1) };
  data.scenes.push({ ...base, id: 'a', orderIndex: 1, currentVersionId: 'a-v' },
    { ...base, id: 'z', orderIndex: 1, currentVersionId: 'z-v' },
    { ...base, id: 'archived', orderIndex: 9, canonStatus: 'archived' },
    { ...base, id: 'deleted', orderIndex: 9, deletedAt: new Date(1) },
    { ...base, id: 'foreign', orderIndex: 9, projectId: 'other' },
    { ...base, id: 'other-chapter', orderIndex: 9, chapterId: 'chapter-2' });
  data.sceneVersions.push({ ...base, id: 'a-v', sceneId: 'a', content: '前场' },
    { ...base, id: 'z-v', sceneId: 'z', content: '真正末场' },
    { ...base, id: 'inactive', sceneId: 'z', content: '未激活历史', createdAt: new Date(9) });
  const handoff = { ...base, id: 'h', sceneId: 'z', sceneVersionId: 'z-v', updatedAt: new Date(2) };
  data.sceneHandoffs.push(handoff,
    { ...handoff, id: 'draft', canonStatus: 'draft', createdAt: new Date(9) },
    { ...handoff, id: 'archived-h', canonStatus: 'archived', createdAt: new Date(9) },
    { ...handoff, id: 'deleted-h', deletedAt: new Date(1), createdAt: new Date(9) },
    { ...handoff, id: 'foreign-h', projectId: 'other', createdAt: new Date(9) },
    { ...handoff, id: 'wrong-chapter-h', chapterId: 'chapter-2', createdAt: new Date(9) },
    { ...handoff, id: 'wrong-scene-h', sceneId: 'a', createdAt: new Date(9) });
  const queries: Array<[string, AnyRecord]> = [];
  for (const model of ['scene', 'sceneVersion', 'sceneHandoff'] as const) {
    for (const method of ['findFirst', 'findMany'] as const) {
      const original = prisma[model][method];
      (prisma[model] as AnyRecord)[method] = async (q: any) => { queries.push([`${model}.${method}`, structuredClone(q)]); return original(q); };
    }
  }
  const service = new ScenesService(prisma as any);
  const first = await service.findLastSceneTailForContext('project-1', 'chapter-1');
  assert.equal(first?.sceneId, 'z');
  assert.equal(first?.tailText, '真正末场');
  assert.equal(first?.handoff?.id, 'h');
  assert.equal(queries.length, 3);
  assert.equal(queries[0][1].take, 1);
  assert.equal(queries[2][1].take, 1);
  assert.deepEqual(queries[1][1].select, { id: true, content: true, createdAt: true });
  assert.ok(!queries.some(([method]) => method === 'sceneVersion.findMany'));
  for (const changes of [{ deletedAt: new Date(1) }, { deletedAt: null, projectId: 'other' },
    { projectId: 'project-1', chapterId: 'chapter-2' }, { chapterId: 'chapter-1', sceneId: 'a' }]) {
    Object.assign(data.sceneVersions[1], changes);
    const result = await service.findLastSceneTailForContext('project-1', 'chapter-1');
    assert.equal(result?.tailText, null);
    assert.equal(result?.sceneVersionId, null);
    assert.equal(result?.handoff?.id, 'h');
  }
  assert.equal(first?.tailText, '真正末场', 'returned minimal tail is detached from edits');
  data.scenes[1].currentVersionId = null;
  queries.splice(0);
  assert.equal((await service.findLastSceneTailForContext('project-1', 'chapter-1'))?.tailText, null);
  assert.equal(queries.length, 2);
  assert.equal(await service.findLastSceneTailForContext('project-1', 'no-scenes'), null);
});

test('MEM-1.1 scene plan aggregate excludes current body with parameterized scope and retains previous active version', async () => {
  const queries: any[] = [];
  const service = new ScenesService({ $queryRaw: async (q: any) => { queries.push(q); return []; } } as any);
  await service.listChapterSceneProfilesForContext('p', 'c', true, "current' --");
  assert.equal(queries.length, 1);
  assert.match(queries[0].sql, /AND s.id <> \?/);
  assert.ok(queries[0].values.includes("current' --"));
  assert.ok(!queries[0].sql.includes("current' --"));
  assert.match(queries[0].sql, /v.id = s."currentVersionId"/);
  assert.match(queries[0].sql, /v."deletedAt" IS NULL/);
  queries.splice(0);
  await service.listChapterSceneProfilesForContext('p', 'c', false);
  assert.ok(!queries[0].sql.includes('FROM "SceneVersion"'));
});

function createPrismaStub() {
  const now = new Date();
  const projects: AnyRecord[] = [{ id: 'project-1', deletedAt: null }];
  const chapters: AnyRecord[] = [
    { id: 'chapter-1', projectId: 'project-1', deletedAt: null },
    { id: 'chapter-2', projectId: 'project-1', deletedAt: null },
  ];
  const characters: AnyRecord[] = [{ id: 'character-1', projectId: 'project-1', deletedAt: null }];
  const locations: AnyRecord[] = [{ id: 'location-1', projectId: 'project-1', deletedAt: null }];
  const chapterPlans: AnyRecord[] = [{ id: 'chapter-plan-1', projectId: 'project-1', chapterId: 'chapter-1', deletedAt: null }];
  const scenes: AnyRecord[] = [];
  const scenePlans: AnyRecord[] = [];
  const sceneVersions: AnyRecord[] = [];
  const sceneSummaries: AnyRecord[] = [];
  const sceneHandoffs: AnyRecord[] = [];
  let idCounter = 1;

  const matches = (row: AnyRecord, where: AnyRecord): boolean =>
    Object.entries(where ?? {}).every(([key, value]) => {
      if (value && typeof value === 'object' && 'is' in value) return row[key] != null && matches(row[key], value.is);
      if (value instanceof Date) return row[key] instanceof Date && row[key].getTime() === value.getTime();
      if (key === 'OR' && Array.isArray(value)) return value.some((branch: AnyRecord) => matches(row, branch));
      if (value && typeof value === 'object' && 'in' in value) return value.in.includes(row[key]);
      if (value && typeof value === 'object' && 'lt' in value) return row[key] < value.lt;
      if (value && typeof value === 'object' && 'gt' in value) return row[key] > value.gt;
      if (value && typeof value === 'object' && 'not' in value) return row[key] !== value.not;
      return row[key] === value;
    });

  const compareRows = (a: AnyRecord, b: AnyRecord, order: AnyRecord) => {
    for (const [field, direction] of Object.entries(order) as [string, 'asc' | 'desc'][]) {
      const av = a[field] instanceof Date ? a[field].getTime() : a[field];
      const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
      if (av === bv) continue;
      return (av > bv ? 1 : -1) * (direction === 'desc' ? -1 : 1);
    }
    return 0;
  };

  const orderRows = (rows: AnyRecord[], orderBy?: AnyRecord | AnyRecord[]) => {
    if (!orderBy) return rows;
    const orders = Array.isArray(orderBy) ? orderBy : [orderBy];
    return [...rows].sort((a, b) => {
      for (const order of orders) {
        const result = compareRows(a, b, order);
        if (result !== 0) return result;
      }
      return 0;
    });
  };

  const selectRow = (row: AnyRecord, select?: AnyRecord) => {
    if (!row || !select) return row;
    return Object.fromEntries(Object.entries(select).filter(([, enabled]) => enabled).map(([key]) => [key, row[key]]));
  };

  const makeModel = (rows: AnyRecord[], prefix: string) => ({
    findFirst: async ({ where, orderBy, select }: AnyRecord) => structuredClone(selectRow(orderRows(rows.filter((row) => matches(row, where)), orderBy)[0] ?? null, select)),
    findMany: async ({ where, orderBy, select, distinct, take }: AnyRecord) => {
      const seen = new Set<string>();
      return structuredClone(orderRows(rows.filter((row) => matches(prefix === 'scene'
        ? { ...row, chapter: chapters.find((chapter) => chapter.id === row.chapterId) } : row, where)), orderBy).filter(row => {
        if (!distinct) return true;
        const key = JSON.stringify(distinct.map((field: string) => row[field]));
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, take ?? rows.length).map(row => selectRow(row, select)));
    },
    create: async ({ data }: AnyRecord) => {
      const row = { id: `${prefix}-${idCounter++}`, createdAt: now, updatedAt: now, deletedAt: null, ...data };
      rows.push(row);
      return row;
    },
    update: async ({ where, data }: AnyRecord) => {
      const row = rows.find((item) => matches(item, where));
      if (!row) throw new Error(`${prefix} not found`);
      Object.assign(row, data, { updatedAt: now });
      return row;
    },
    updateMany: async ({ where, data }: AnyRecord) => {
      const found = rows.filter((row) => matches(row, where));
      found.forEach((row) => Object.assign(row, data));
      return { count: found.length };
    },
  });

  const prisma = {
    project: makeModel(projects, 'project'),
    chapter: makeModel(chapters, 'chapter'),
    character: makeModel(characters, 'character'),
    location: makeModel(locations, 'location'),
    chapterPlan: makeModel(chapterPlans, 'chapter-plan'),
    scene: makeModel(scenes, 'scene'),
    scenePlan: makeModel(scenePlans, 'scene-plan'),
    sceneVersion: makeModel(sceneVersions, 'scene-version'),
    sceneSummary: makeModel(sceneSummaries, 'scene-summary'),
    sceneHandoff: makeModel(sceneHandoffs, 'scene-handoff'),
    $queryRaw: async () => [],
    $transaction: async (operations: any) => typeof operations === 'function' ? operations(prisma) : Promise.all(operations),
  };

  return { data: { scenes, scenePlans, sceneVersions, sceneSummaries, sceneHandoffs }, prisma };
}

async function testChildReadsRejectSoftDeletedParentScene() {
  const { prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const scene = await service.createScene('project-1', 'chapter-1', { title: '开场' });
  const plan = await service.createPlan('project-1', scene.id, { title: '计划' });
  await service.deleteScene('project-1', scene.id);

  await assert.rejects(
    () => service.getPlan('project-1', plan.id),
    (error) => error instanceof NotFoundException,
  );
}

async function testActivatePlanRequiresSameScene() {
  const { prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const first = await service.createScene('project-1', 'chapter-1', { title: '一' });
  const second = await service.createScene('project-1', 'chapter-1', { title: '二' });
  const plan = await service.createPlan('project-1', first.id, { title: '计划' });

  await assert.rejects(
    () => service.activatePlan('project-1', second.id, plan.id),
    (error) => error instanceof BadRequestException,
  );
}

async function testProfileReportsReadiness() {
  const { prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const scene = await service.createScene('project-1', 'chapter-1', {
    title: '开场',
    povCharacterId: 'character-1',
    primaryLocationId: 'location-1',
  });
  const plan = await service.createPlan('project-1', scene.id, {
    goal: '进入遗迹',
    outline: '发现入口',
    conflict: '守卫拦路',
    choice: '冒险进入',
    consequence: '惊动敌人',
    readerPayoff: '看到遗迹真相',
  });
  await service.activatePlan('project-1', scene.id, plan.id);

  const profile = await service.getProfile('project-1', scene.id);

  assert.equal(profile.scene.id, scene.id);
  assert.equal(profile.currentPlan?.id, plan.id);
  assert.equal(profile.readiness.ready, true);
}

async function testScenePatchCannotChangeCurrentVersion() {
  const { prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const scene = await service.createScene('project-1', 'chapter-1', { title: '一' });
  const version = await service.createVersion('project-1', scene.id, { content: '正文' });

  const updated = await service.updateScene('project-1', scene.id, { title: '二', currentVersionId: version.id } as any);

  assert.equal(updated.title, '二');
  assert.notEqual(updated.currentVersionId, version.id);
}

async function testChildPatchCannotChangeSceneOrCanon() {
  const { prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const first = await service.createScene('project-1', 'chapter-1', { title: '一' });
  const second = await service.createScene('project-1', 'chapter-1', { title: '二' });
  const plan = await service.createPlan('project-1', first.id, { title: '计划' });
  const version = await service.createVersion('project-1', first.id, { content: '正文' });
  const summary = await service.createSummary('project-1', first.id, { summary: '摘要' });
  const handoff = await service.createHandoff('project-1', first.id, { createdBy: 'me' });

  const updatedPlan = await service.updatePlan('project-1', plan.id, { title: '新计划', sceneId: second.id, canonStatus: 'confirmed' } as any);
  const updatedVersion = await service.updateVersion('project-1', version.id, { content: '新正文', sceneId: second.id, canonStatus: 'confirmed' } as any);
  const updatedSummary = await service.updateSummary('project-1', summary.id, { summary: '新摘要', sceneId: second.id, canonStatus: 'confirmed' } as any);
  const updatedHandoff = await service.updateHandoff('project-1', handoff.id, { createdBy: 'you', sceneId: second.id, canonStatus: 'confirmed' } as any);

  assert.equal(updatedPlan.title, '新计划');
  assert.equal(updatedPlan.sceneId, first.id);
  assert.equal(updatedPlan.canonStatus, 'draft');
  assert.equal(updatedVersion.content, '新正文');
  assert.equal(updatedVersion.sceneId, first.id);
  assert.equal(updatedSummary.summary, '新摘要');
  assert.equal(updatedSummary.sceneId, first.id);
  assert.equal(updatedSummary.canonStatus, 'draft');
  assert.equal(updatedHandoff.createdBy, 'you');
  assert.equal(updatedHandoff.sceneId, first.id);
  assert.equal(updatedHandoff.canonStatus, 'draft');
}

async function testNextSceneAllowsSameProjectAcrossChapter() {
  const { prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const first = await service.createScene('project-1', 'chapter-1', { title: '一' });
  const next = await service.createScene('project-1', 'chapter-2', { title: '二' });

  const handoff = await service.createHandoff('project-1', first.id, { nextSceneId: next.id });

  assert.equal(handoff.nextSceneId, next.id);
  assert.equal(handoff.chapterId, 'chapter-1');
}

async function testRestoreDoesNotDowngradeConfirmedActiveScene() {
  const { prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const scene = await service.createScene('project-1', 'chapter-1', { title: '一' });
  await service.confirmScene('project-1', scene.id);

  const restored = await service.restoreScene('project-1', scene.id);

  assert.equal(restored.deletedAt, null);
  assert.equal(restored.canonStatus, 'confirmed');
}

async function testReorderRejectsSubset() {
  const { prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const first = await service.createScene('project-1', 'chapter-1', { title: '一' });
  await service.createScene('project-1', 'chapter-1', { title: '二' });

  await assert.rejects(
    () => service.reorderScenes('project-1', 'chapter-1', { sceneIds: [first.id] }),
    (error) => error instanceof BadRequestException,
  );
}

async function testProfileUsesConfirmedContextOnly() {
  const { data, prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const scene = await service.createScene('project-1', 'chapter-1', { title: '一' });
  const draftSummary = await service.createSummary('project-1', scene.id, { summary: '草稿摘要' });
  const confirmedSummary = await service.createSummary('project-1', scene.id, { summary: '确认摘要' });
  const draftHandoff = await service.createHandoff('project-1', scene.id, { createdBy: 'draft' });
  const confirmedHandoff = await service.createHandoff('project-1', scene.id, { createdBy: 'confirmed' });
  data.sceneSummaries.find((item) => item.id === confirmedSummary.id)!.canonStatus = 'confirmed';
  data.sceneHandoffs.find((item) => item.id === confirmedHandoff.id)!.canonStatus = 'confirmed';

  const profile = await service.getProfile('project-1', scene.id);

  assert.notEqual(profile.latestSummary?.id, draftSummary.id);
  assert.equal(profile.latestSummary?.id, confirmedSummary.id);
  assert.notEqual(profile.latestHandoff?.id, draftHandoff.id);
  assert.equal(profile.latestHandoff?.id, confirmedHandoff.id);
}

async function testActivateTrimsIds() {
  const { prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const scene = await service.createScene('project-1', 'chapter-1', { title: '一' });
  const plan = await service.createPlan('project-1', scene.id, { title: '计划' });
  const version = await service.createVersion('project-1', scene.id, { content: '正文' });

  const withPlan = await service.activatePlan('project-1', scene.id, ` ${plan.id} `);
  const withVersion = await service.activateVersion('project-1', scene.id, ` ${version.id} `);

  assert.equal(withPlan.currentPlanId, plan.id);
  assert.equal(withVersion.currentVersionId, version.id);
}

async function testSummaryLifecycleActions() {
  const { prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const scene = await service.createScene('project-1', 'chapter-1', { title: '一' });
  const summary = await service.createSummary('project-1', scene.id, { summary: '摘要' });

  const confirmed = await service.confirmSummary('project-1', summary.id);
  assert.equal(confirmed.canonStatus, 'confirmed');

  const archived = await service.archiveSummary('project-1', summary.id);
  assert.equal(archived.canonStatus, 'archived');

  const restored = await service.restoreSummary('project-1', summary.id);
  assert.equal(restored.deletedAt, null);
  assert.equal(restored.canonStatus, 'draft');
}

async function testHandoffLifecycleActions() {
  const { prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const scene = await service.createScene('project-1', 'chapter-1', { title: '一' });
  const handoff = await service.createHandoff('project-1', scene.id, { createdBy: 'me' });

  const confirmed = await service.confirmHandoff('project-1', handoff.id);
  assert.equal(confirmed.canonStatus, 'confirmed');

  const archived = await service.archiveHandoff('project-1', handoff.id);
  assert.equal(archived.canonStatus, 'archived');

  const restored = await service.restoreHandoff('project-1', handoff.id);
  assert.equal(restored.deletedAt, null);
  assert.equal(restored.canonStatus, 'draft');
}

async function run() {
  await testProfileDerivesIndependentStalenessWithoutChangingCanon();
  await testProfileLegacyDatesAndScopedLatestConfirmed();
  await testAggregatedProfilesUseTransactionAndBoundParameters();
  await testChapterBatchReadsRespectClientAndFilters();
  await testChildReadsRejectSoftDeletedParentScene();
  await testActivatePlanRequiresSameScene();
  await testProfileReportsReadiness();
  await testScenePatchCannotChangeCurrentVersion();
  await testChildPatchCannotChangeSceneOrCanon();
  await testNextSceneAllowsSameProjectAcrossChapter();
  await testRestoreDoesNotDowngradeConfirmedActiveScene();
  await testReorderRejectsSubset();
  await testProfileUsesConfirmedContextOnly();
  await testActivateTrimsIds();
  await testSummaryLifecycleActions();
  await testHandoffLifecycleActions();
  console.log('scenes service behavior tests passed');
}

test('shared stale predicate uses version identity before safe legacy timestamp fallback', () => {
  assert.equal(typeof writing.isDerivedRecordStale, 'function');
  const stale = writing.isDerivedRecordStale;
  const current = { id: 'v2', createdAt: new Date('2026-02-02T00:00:00Z') };
  const cases: Array<[Parameters<typeof stale>[0], Parameters<typeof stale>[1], boolean]> = [
    [null, current, false], [undefined, current, false], [{ versionId: 'v1' }, null, false],
    [{ versionId: 'v1' }, undefined, false],
    [{ versionId: 'v2', updatedAt: 'invalid' }, current, false],
    [{ versionId: 'v1', updatedAt: '2099-01-01' }, current, true],
    [{ versionId: 'v1' }, { id: 'v2', createdAt: 'invalid' }, true],
    [{ versionId: '', updatedAt: '2026-02-01T00:00:00Z' }, current, true],
    [{ versionId: ' \t ', updatedAt: '2026-02-01T00:00:00Z' }, current, true],
    [{ versionId: null, updatedAt: new Date('2026-02-01T00:00:00Z') }, current, true],
    [{ updatedAt: '2026-02-02T00:00:00Z' }, current, false],
    [{ updatedAt: new Date('2026-02-02T00:00:00Z') }, current, false],
    [{ updatedAt: '2099-01-01' }, current, false],
    [{ updatedAt: 'invalid' }, current, false],
    [{ updatedAt: new Date(NaN) }, current, false],
    [{ updatedAt: null }, current, false], [{}, current, false],
    [{ updatedAt: '2026-01-01' }, { id: 'v2', createdAt: 'invalid' }, false],
    [{ updatedAt: '2026-01-01' }, { id: 'v2', createdAt: new Date(NaN) }, false],
    [{ updatedAt: '2026-01-01' }, { id: 'v2' }, false],
    [{ updatedAt: '' }, current, false],
  ];
  for (const [record, version, expected] of cases) assert.equal(stale(record, version), expected);
  const record = Object.freeze({ versionId: 'v1', updatedAt: current.createdAt });
  assert.equal(stale(record, Object.freeze(current)), true);
});

async function testProfileDerivesIndependentStalenessWithoutChangingCanon() {
  const { data, prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const scene = await service.createScene('project-1', 'chapter-1', {
    title: '一', povCharacterId: 'character-1', primaryLocationId: 'location-1',
  });
  const plan = await service.createPlan('project-1', scene.id, {
    goal: 'goal', outline: 'outline', conflict: 'conflict', choice: 'choice',
    consequence: 'consequence', readerPayoff: 'payoff',
  });
  await service.activatePlan('project-1', scene.id, plan.id);
  const v1 = await service.createVersion('project-1', scene.id, { content: '旧正文' });
  await service.activateVersion('project-1', scene.id, v1.id);
  const summary = await service.createSummary('project-1', scene.id, { sceneVersionId: v1.id, summary: '旧摘要' });
  const handoff = await service.createHandoff('project-1', scene.id, { sceneVersionId: v1.id, createdBy: 'user' });
  await service.confirmSummary('project-1', summary.id);
  await service.confirmHandoff('project-1', handoff.id);
  let profile = await service.getProfile('project-1', scene.id);
  assert.equal(profile.summaryStale, false);
  assert.equal(profile.handoffStale, false);
  const originalCanon = JSON.stringify([summary, handoff]);
  const v2 = await service.updateVersion('project-1', v1.id, { content: '新正文' });
  assert.equal(scene.currentVersionId, v2.id);
  profile = await service.getProfile('project-1', scene.id);
  assert.equal(profile.summaryStale, true);
  assert.equal(profile.handoffStale, true);
  assert.equal(profile.readiness.ready, true);
  assert.equal(profile.readiness.score, profile.readiness.total);
  assert.ok(profile.readiness.warnings.some(warning => /summary.*outdated/i.test(warning)));
  assert.ok(profile.readiness.warnings.some(warning => /handoff.*outdated/i.test(warning)));
  assert.equal(JSON.stringify([summary, handoff]), originalCanon);

  const newSummary = await service.createSummary('project-1', scene.id, { sceneVersionId: v2.id, summary: '新摘要' });
  newSummary.createdAt = new Date('2090-01-01');
  profile = await service.getProfile('project-1', scene.id);
  assert.equal(profile.latestSummary?.id, summary.id, 'newer draft must not replace confirmed');
  await service.confirmSummary('project-1', newSummary.id);
  profile = await service.getProfile('project-1', scene.id);
  assert.equal(profile.summaryStale, false);
  assert.equal(profile.handoffStale, true, 'summary confirmation does not refresh handoff');
  assert.equal(handoff.canonStatus, 'confirmed');
  await service.activateVersion('project-1', scene.id, v1.id);
  profile = await service.getProfile('project-1', scene.id);
  assert.equal(profile.summaryStale, true, 'switching to an older current version still uses identity');
  assert.equal(profile.handoffStale, false);
  assert.equal(JSON.stringify([summary, handoff]), originalCanon);
  await service.activateVersion('project-1', scene.id, v2.id);
  const newHandoff = await service.createHandoff('project-1', scene.id, { sceneVersionId: v2.id });
  newHandoff.createdAt = new Date('2090-01-01');
  profile = await service.getProfile('project-1', scene.id);
  assert.equal(profile.latestHandoff?.id, handoff.id, 'newer handoff draft does not replace confirmed');
  await service.confirmHandoff('project-1', newHandoff.id);
  profile = await service.getProfile('project-1', scene.id);
  const internal: SceneProfile<Date> = profile;
  assert.equal(internal.currentVersion?.id, v2.id);
  assert.equal(profile.summaryStale, false);
  assert.equal(profile.handoffStale, false);
  assert.equal(data.sceneSummaries.length, 2);
  assert.equal(data.sceneHandoffs.length, 2);
}

async function testProfileLegacyDatesAndScopedLatestConfirmed() {
  const { data, prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const scene = await service.createScene('project-1', 'chapter-1', { title: '一' });
  let profile = await service.getProfile('project-1', scene.id);
  assert.equal(profile.summaryStale, false);
  assert.equal(profile.handoffStale, false);
  const version = await service.createVersion('project-1', scene.id, { content: '正文' });
  version.createdAt = new Date('2026-02-02');
  await service.activateVersion('project-1', scene.id, version.id);
  const unused = await service.createVersion('project-1', scene.id, { content: '未激活正文' });
  unused.createdAt = new Date('2099-01-01');
  const base = { projectId: 'project-1', chapterId: 'chapter-1', sceneId: scene.id,
    canonStatus: 'confirmed', deletedAt: null, createdAt: new Date('2026-02-01'), updatedAt: new Date('2026-02-01') };
  data.sceneSummaries.push(
    { ...base, id: 'a', sceneVersionId: version.id },
    { ...base, id: 'z', sceneVersionId: null },
    { ...base, id: 'deleted', createdAt: new Date('2099-01-01'), deletedAt: new Date() },
    { ...base, id: 'foreign', createdAt: new Date('2099-01-01'), projectId: 'project-2' },
    { ...base, id: 'wrong-chapter', createdAt: new Date('2099-01-01'), chapterId: 'chapter-2' },
    { ...base, id: 'draft', createdAt: new Date('2099-01-01'), canonStatus: 'draft' },
  );
  data.sceneHandoffs.push({ ...base, id: 'handoff', sceneVersionId: null, updatedAt: version.createdAt });
  profile = await service.getProfile('project-1', scene.id);
  assert.equal(profile.latestSummary?.id, 'z', 'createdAt ties use descending id');
  assert.equal(profile.currentVersion?.id, version.id, 'legacy fallback uses current pointer rather than newest body');
  assert.equal(profile.summaryStale, true);
  assert.equal(profile.handoffStale, false, 'equal legacy dates are current');
  data.sceneSummaries[1].updatedAt = new Date(NaN);
  assert.equal((await service.getProfile('project-1', scene.id)).summaryStale, false);
  scene.currentVersionId = 'missing';
  profile = await service.getProfile('project-1', scene.id);
  assert.equal(profile.currentVersion, null);
  assert.equal(profile.summaryStale, false);
  assert.equal(profile.handoffStale, false);
}

async function testAggregatedProfilesUseTransactionAndBoundParameters() {
  const queries: Array<{ sql: string; values: unknown[] }> = [];
  const tx = { async $queryRaw(query: { sql: string; values: unknown[] }) { queries.push(query); return []; } };
  const service = new ScenesService({} as any).withClient(tx);
  const profiles = await service.listChapterSceneProfilesForContext("p' OR true --", 'chapter', true);
  assert.equal(queries.length, 1);
  assert.equal(profiles.scenes.length, 0);
  assert.equal(queries[0].sql.includes("p' OR true --"), false);
  assert.ok(queries[0].values.includes("p' OR true --"));
  assert.ok(queries[0].sql.includes('v."sceneId" = s.id'));
  assert.ok(queries[0].sql.includes('p.id = s."currentPlanId"'));
  await service.listChapterSceneProfilesForContext('p', 'chapter', false);
  assert.equal(queries.length, 2);
  assert.equal(queries[1].sql.includes('"SceneVersion"'), false);
}

async function testChapterBatchReadsRespectClientAndFilters() {
  const calls: Array<{ model: string; args: AnyRecord }> = [];
  const model = (name: string) => ({ async findMany(args: AnyRecord) { calls.push({ model: name, args }); return []; } });
  const tx = { scene: model('scene'), sceneSummary: model('summary'), sceneHandoff: model('handoff'), sceneVersion: model('version') };
  const service = new ScenesService({} as any).withClient(tx);
  await service.listProjectScenesForProgress('p');
  await service.listConfirmedSummarySceneIds('p');
  await service.listConfirmedHandoffSceneIds('p');
  await service.listActiveVersionPointers('p', ['v']);
  await service.listActiveVersionContents('p', 'c', ['v']);
  await service.listConfirmedSummariesForScenes('p', 'c', ['s']);
  assert.deepEqual(calls, [
    { model: 'scene', args: { where: { projectId: 'p', deletedAt: null }, select: { id: true, chapterId: true, orderIndex: true, title: true, currentVersionId: true }, orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] } },
    { model: 'summary', args: { where: { projectId: 'p', canonStatus: 'confirmed', deletedAt: null }, select: { chapterId: true, sceneId: true, sceneVersionId: true, updatedAt: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], distinct: ['chapterId', 'sceneId'] } },
    { model: 'handoff', args: { where: { projectId: 'p', canonStatus: 'confirmed', deletedAt: null }, select: { chapterId: true, sceneId: true, sceneVersionId: true, updatedAt: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], distinct: ['chapterId', 'sceneId'] } },
    { model: 'version', args: { where: { projectId: 'p', id: { in: ['v'] }, deletedAt: null }, select: { id: true, sceneId: true, chapterId: true, createdAt: true } } },
    { model: 'version', args: { where: { projectId: 'p', chapterId: 'c', id: { in: ['v'] }, deletedAt: null }, select: { id: true, sceneId: true, content: true } } },
    { model: 'summary', args: { where: { projectId: 'p', chapterId: 'c', sceneId: { in: ['s'] }, canonStatus: 'confirmed', deletedAt: null }, orderBy: [{ createdAt: 'desc' }] } },
  ]);
  await service.listActiveVersionPointers('p', []);
  await service.listActiveVersionContents('p', 'c', []);
  await service.listConfirmedSummariesForScenes('p', 'c', []);
  assert.equal(calls.length, 6);
}

test('scene writes, profile readiness and derived canon preserve behavior', run);

test('scene plans normalize beats on create, merge beat patches and preserve explicit clearing semantics', async () => {
  const { prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const scene = await service.createScene('project-1', 'chapter-1', { title: '开场' });
  const raw = [{ summary: '  开门  ', orderIndex: 7, emotionShift: ' 疑虑 ', wordShare: 'short' }];
  const plan = await service.createPlan('project-1', scene.id, {
    goal: '找到货单', constraints: { beats: raw, authorNote: ['保留', { dialogue: '原话' }], pacing: 0 },
  });
  assert.deepEqual(plan.constraints, {
    beats: [{ id: 'beat-1', orderIndex: 0, summary: '开门', emotionShift: '疑虑', wordShare: 'short' }],
    authorNote: ['保留', { dialogue: '原话' }], pacing: 0,
  });
  await service.updatePlan('project-1', plan.id, { constraints: { beats: [{ summary: '核对' }] } });
  assert.deepEqual(plan.constraints, {
    beats: [{ id: 'beat-1', orderIndex: 0, summary: '核对' }],
    authorNote: ['保留', { dialogue: '原话' }], pacing: 0,
  });
  await service.updatePlan('project-1', plan.id, { constraints: { beats: [] } });
  assert.deepEqual(plan.constraints.beats, []);
  assert.deepEqual(plan.constraints.authorNote, ['保留', { dialogue: '原话' }]);
  const before = structuredClone(plan.constraints);
  await service.updatePlan('project-1', plan.id, { title: '新标题' });
  assert.deepEqual(plan.constraints, before);
  await service.updatePlan('project-1', plan.id, { constraints: null } as any);
  assert.equal(plan.constraints, Prisma.DbNull);
  assert.deepEqual(raw, [{ summary: '  开门  ', orderIndex: 7, emotionShift: ' 疑虑 ', wordShare: 'short' }]);
});

test('scene plan beat errors are 400 before writes including generated plans and JSON operation shapes', async () => {
  const { data, prisma } = createPrismaStub();
  const service = new ScenesService(prisma as any);
  const scene = await service.createScene('project-1', 'chapter-1', { title: '开场' });
  const plan = await service.createPlan('project-1', scene.id, { constraints: { keep: '作者内容' } });
  for (const beats of [null, {}, { set: [] }, [null], [{ summary: ' ' }],
    [{ summary: '字'.repeat(201) }], [{ summary: '拍', wordShare: null }],
    Array.from({ length: 13 }, () => ({ summary: '拍' }))]) {
    const dto: any = { constraints: { beats, keep: '替换' } };
    for (const action of [
      () => service.createPlan('project-1', scene.id, dto),
      () => service.updatePlan('project-1', plan.id, dto),
      () => service.withClient(prisma).createGeneratedPlan('project-1', scene.id, dto, 'd'),
    ]) await assert.rejects(action, (error: any) => error instanceof BadRequestException && error.getStatus() === 400);
    assert.equal(data.scenePlans.length, 1);
    assert.deepEqual(plan.constraints, { keep: '作者内容' });
  }
  const generated = await service.withClient(prisma).createGeneratedPlan('project-1', scene.id,
    { constraints: { beats: [{ summary: '抉择' }], keep: '其他键' } }, 'd');
  assert.equal(generated.sourceType, 'generated_draft');
  assert.equal(generated.sourceId, 'd');
  assert.equal(generated.canonStatus, 'draft');
  assert.deepEqual(generated.constraints, { beats: [{ id: 'beat-1', orderIndex: 0, summary: '抉择' }], keep: '其他键' });
  await assert.rejects(() => service.updatePlan('project-1', generated.id, { sourceId: 'other' }), /immutable/);
  assert.throws(() => service.createGeneratedPlan('project-1', scene.id, {}, 'd'), /transaction/);
  await assert.rejects(() => service.createPlan('project-1', scene.id, { sourceType: 'generated_draft', sourceId: 'd' }), /provenance/);
  for (const constraints of [{ set: { beats: [{ summary: ' ' }] } }, { set: { beats: [] }, author: '内容' }]) {
    await assert.rejects(() => service.updatePlan('project-1', plan.id, { constraints }), /constraints/);
    assert.deepEqual(plan.constraints, { keep: '作者内容' });
  }
});
