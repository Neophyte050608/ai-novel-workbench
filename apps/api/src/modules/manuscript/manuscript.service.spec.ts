import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ManuscriptController } from './manuscript.controller';
import { ManuscriptService, countManuscriptWords } from './manuscript.service';

type Row = Record<string, any>;

type FixtureData = {
  project?: Row[];
  volume?: Row[];
  chapter?: Row[];
  chapterVersion?: Row[];
  scene?: Row[];
  sceneVersion?: Row[];
  chapterSummary?: Row[];
  generatedDraft?: Row[];
  memoryEntry?: Row[];
};

function createFixture(seed: FixtureData = {}) {
  const rows: Record<string, Row[]> = {
    project: seed.project ?? [],
    volume: seed.volume ?? [],
    chapter: seed.chapter ?? [],
    chapterVersion: seed.chapterVersion ?? [],
    scene: seed.scene ?? [],
    sceneVersion: seed.sceneVersion ?? [],
    chapterSummary: seed.chapterSummary ?? [],
    generatedDraft: seed.generatedDraft ?? [],
    memoryEntry: seed.memoryEntry ?? [],
  };

  const calls: Array<{ model: string; method: string; args: Row }> = [];

  function matches(row: Row, where: Row = {}): boolean {
    return Object.entries(where).every(([key, value]: [string, any]) => {
      if (value === undefined) return true;
      if (value && typeof value === 'object' && !(value instanceof Date)) {
        if ('in' in value) return Array.isArray(value.in) && value.in.includes(row[key]);
        if ('not' in value) return row[key] !== value.not;
        if ('gte' in value) return row[key] !== null && row[key] !== undefined && row[key] >= value.gte;
        if ('lte' in value) return row[key] !== null && row[key] !== undefined && row[key] <= value.lte;
      }
      return row[key] === value;
    });
  }

  function applyOrder(items: Row[], orderBy: any): Row[] {
    const orders = Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [];
    if (orders.length === 0) return [...items];
    return [...items].sort((a, b) => {
      for (const order of orders) {
        for (const [key, dirSpec] of Object.entries(order) as [string, any][]) {
          const direction = typeof dirSpec === 'object' ? dirSpec.sort : dirSpec;
          const nulls = typeof dirSpec === 'object' ? dirSpec.nulls : undefined;
          const av = a[key];
          const bv = b[key];
          if (av === bv) continue;
          if (av == null) return nulls === 'first' ? -1 : 1;
          if (bv == null) return nulls === 'first' ? 1 : -1;
          const aComp = av instanceof Date ? av.getTime() : av;
          const bComp = bv instanceof Date ? bv.getTime() : bv;
          if (aComp === bComp) continue;
          return (aComp > bComp ? 1 : -1) * (direction === 'desc' ? -1 : 1);
        }
      }
      return 0;
    });
  }

  function projectRow(row: Row | undefined, select?: Record<string, boolean>) {
    if (!row) return null;
    if (!select) return { ...row };
    return Object.fromEntries(Object.keys(select).filter((k) => select[k]).map((k) => [k, row[k]]));
  }

  const prisma: Record<string, any> = {};
  for (const model of Object.keys(rows)) {
    prisma[model] = {
      findFirst: async (args: Row = {}) => {
        calls.push({ model, method: 'findFirst', args });
        const found = applyOrder(rows[model].filter((r) => matches(r, args.where)), args.orderBy)[0];
        return projectRow(found, args.select);
      },
      findMany: async (args: Row = {}) => {
        calls.push({ model, method: 'findMany', args });
        const found = applyOrder(rows[model].filter((r) => matches(r, args.where)), args.orderBy);
        return found.map((row) => projectRow(row, args.select));
      },
      create: async () => {
        throw new Error(`ManuscriptService must be read-only (unexpected ${model}.create)`);
      },
      update: async () => {
        throw new Error(`ManuscriptService must be read-only (unexpected ${model}.update)`);
      },
      delete: async () => {
        throw new Error(`ManuscriptService must be read-only (unexpected ${model}.delete)`);
      },
    };
  }

  const service = new ManuscriptService(prisma as any);
  const controller = new ManuscriptController(service);
  return { service, controller, calls, rows };
}

test('countManuscriptWords strips all whitespace characters', () => {
  assert.equal(countManuscriptWords(''), 0);
  assert.equal(countManuscriptWords('  \n\t\r　 '), 0);
  assert.equal(countManuscriptWords('第一段\n\n 第二段\t结束。'), 9);
});

test('getToc groups volumes and ungrouped chapters, computes words, assembly, summary staleness, and archived filter', async () => {
  const t1 = new Date('2026-12-01T00:00:00.000Z');
  const t2 = new Date('2026-12-02T00:00:00.000Z');
  const t3 = new Date('2026-12-03T00:00:00.000Z');
  const t4 = new Date('2026-12-04T00:00:00.000Z');

  const f = createFixture({
    project: [
      { id: 'p1', title: '长夜行', deletedAt: null },
      { id: 'p-deleted', title: '已删书', deletedAt: t1 },
    ],
    volume: [
      { id: 'v2', projectId: 'p1', title: '第二卷', orderIndex: 1, createdAt: t1, deletedAt: null },
      { id: 'v1', projectId: 'p1', title: '第一卷', orderIndex: 0, createdAt: t2, deletedAt: null },
      { id: 'v-empty', projectId: 'p1', title: '第三卷（空）', orderIndex: 2, createdAt: t2, deletedAt: null },
      { id: 'v-del', projectId: 'p1', title: '已删卷', orderIndex: 0, createdAt: t1, deletedAt: t3 },
    ],
    chapter: [
      // v1: ch1 (chapter_version, fresh confirmed summary, no assembly needed)
      { id: 'ch1', projectId: 'p1', volumeId: 'v1', title: '第一章', orderIndex: 0, status: 'done', currentVersionId: 'cv1', createdAt: t1, updatedAt: t2, deletedAt: null },
      // v1: ch2 (chapter_version, stale assembly because scene version newer, stale summary because versionId mismatch)
      { id: 'ch2', projectId: 'p1', volumeId: 'v1', title: '第二章', orderIndex: 1, status: 'reviewing', currentVersionId: 'cv2', createdAt: t1, updatedAt: t3, deletedAt: null },
      // v2: ch3 (scenes_fallback, needs assembly, no confirmed summary)
      { id: 'ch3', projectId: 'p1', volumeId: 'v2', title: '第三章', orderIndex: 0, status: 'draft', currentVersionId: null, createdAt: t1, updatedAt: t3, deletedAt: null },
      // ungrouped (volumeId null): ch4 (empty)
      { id: 'ch4', projectId: 'p1', volumeId: null, title: '番外空章', orderIndex: 0, status: 'draft', currentVersionId: 'cv4-blank', createdAt: t1, updatedAt: t1, deletedAt: null },
      // ungrouped (deleted volume): ch5 (archived chapter)
      { id: 'ch5', projectId: 'p1', volumeId: 'v-del', title: '归档旧章', orderIndex: 1, status: 'archived', currentVersionId: 'cv5', createdAt: t2, updatedAt: t4, deletedAt: null },
      // soft-deleted chapter: excluded always
      { id: 'ch-del', projectId: 'p1', volumeId: 'v1', title: '已删章', orderIndex: 9, status: 'done', currentVersionId: 'cv1', createdAt: t1, updatedAt: t1, deletedAt: t4 },
    ],
    chapterVersion: [
      { id: 'cv1', chapterId: 'ch1', content: '风起云涌。', createdAt: t2, updatedAt: t2 },
      { id: 'cv2', chapterId: 'ch2', content: '雪落\n无声', createdAt: t2, updatedAt: t2 },
      { id: 'cv4-blank', chapterId: 'ch4', content: '   \n\t ', createdAt: t2, updatedAt: t2 },
      { id: 'cv5', chapterId: 'ch5', content: '归档正文', createdAt: t2, updatedAt: t2 },
    ],
    scene: [
      { id: 's1-1', projectId: 'p1', chapterId: 'ch1', title: '开场', orderIndex: 0, currentVersionId: 'sv1-1', createdAt: t1, deletedAt: null },
      { id: 's2-1', projectId: 'p1', chapterId: 'ch2', title: '改写场', orderIndex: 0, currentVersionId: 'sv2-1', createdAt: t1, deletedAt: null },
      { id: 's3-1', projectId: 'p1', chapterId: 'ch3', title: '场一', orderIndex: 0, currentVersionId: 'sv3-1', createdAt: t1, deletedAt: null },
      { id: 's3-2', projectId: 'p1', chapterId: 'ch3', title: '场二', orderIndex: 1, currentVersionId: 'sv3-2', createdAt: t1, deletedAt: null },
      { id: 's3-3', projectId: 'p1', chapterId: 'ch3', title: '空场', orderIndex: 2, currentVersionId: null, createdAt: t1, deletedAt: null },
      { id: 's3-del', projectId: 'p1', chapterId: 'ch3', title: '已删场', orderIndex: 3, currentVersionId: 'sv3-1', createdAt: t1, deletedAt: t3 },
    ],
    sceneVersion: [
      { id: 'sv1-1', projectId: 'p1', chapterId: 'ch1', sceneId: 's1-1', content: '旧场景', createdAt: t1, updatedAt: t1, deletedAt: null },
      { id: 'sv2-1', projectId: 'p1', chapterId: 'ch2', sceneId: 's2-1', content: '更新后的场景', createdAt: t3, updatedAt: t3, deletedAt: null },
      { id: 'sv3-1', projectId: 'p1', chapterId: 'ch3', sceneId: 's3-1', content: '一二三', createdAt: t2, updatedAt: t2, deletedAt: null },
      { id: 'sv3-2', projectId: 'p1', chapterId: 'ch3', sceneId: 's3-2', content: '四 五', createdAt: t2, updatedAt: t2, deletedAt: null },
    ],
    chapterSummary: [
      { id: 'sum1', projectId: 'p1', chapterId: 'ch1', chapterVersionId: 'cv1', canonStatus: 'confirmed', createdAt: t3, updatedAt: t3, deletedAt: null },
      { id: 'sum2-old', projectId: 'p1', chapterId: 'ch2', chapterVersionId: 'cv2-old', canonStatus: 'confirmed', createdAt: t3, updatedAt: t3, deletedAt: null },
      { id: 'sum3-draft', projectId: 'p1', chapterId: 'ch3', chapterVersionId: null, canonStatus: 'draft', createdAt: t3, updatedAt: t3, deletedAt: null },
    ],
  });

  // 404 for missing or soft-deleted project
  await assert.rejects(() => f.service.getToc('missing'), NotFoundException);
  await assert.rejects(() => f.service.getToc('p-deleted'), NotFoundException);
  // 400 for invalid includeArchived
  await assert.rejects(() => f.service.getToc('p1', { includeArchived: 'yes' }), BadRequestException);

  const toc = await f.controller.getToc('p1', {});
  assert.equal(toc.projectId, 'p1');
  assert.equal(toc.projectTitle, '长夜行');
  assert.equal(toc.includeArchived, false);
  assert.deepEqual(toc.summary, {
    totalVolumes: 3,
    totalChapters: 4,
    writtenChapters: 3,
    assembledChapters: 2,
    confirmedSummaryChapters: 2,
    totalWordCount: 5 + 4 + 5, // '风起云涌。'(5) + '雪落无声'(4) + '一二三'+'四五'(5)
  });

  assert.deepEqual(
    toc.volumes.map((v) => ({ volumeId: v.volumeId, title: v.title, orderIndex: v.orderIndex, chapterCount: v.chapterCount })),
    [
      { volumeId: 'v1', title: '第一卷', orderIndex: 0, chapterCount: 2 },
      { volumeId: 'v2', title: '第二卷', orderIndex: 1, chapterCount: 1 },
      { volumeId: 'v-empty', title: '第三卷（空）', orderIndex: 2, chapterCount: 0 },
      { volumeId: null, title: '未分卷', orderIndex: null, chapterCount: 1 },
    ],
  );

  const [ch1, ch2] = toc.volumes[0].chapters;
  assert.equal(ch1.chapterId, 'ch1');
  assert.equal(ch1.contentSource, 'chapter_version');
  assert.equal(ch1.wordCount, 5);
  assert.equal(ch1.needsAssembly, false);
  assert.equal(ch1.hasConfirmedSummary, true);
  assert.equal(ch1.isSummaryStale, false);

  assert.equal(ch2.chapterId, 'ch2');
  assert.equal(ch2.contentSource, 'chapter_version');
  assert.equal(ch2.wordCount, 4);
  assert.equal(ch2.needsAssembly, true);
  assert.equal(ch2.hasConfirmedSummary, true);
  assert.equal(ch2.isSummaryStale, true);

  const [ch3] = toc.volumes[1].chapters;
  assert.equal(ch3.contentSource, 'scenes_fallback');
  assert.equal(ch3.wordCount, 5);
  assert.equal(ch3.sceneCount, 3);
  assert.equal(ch3.completedSceneCount, 2);
  assert.equal(ch3.needsAssembly, true);
  assert.equal(ch3.hasConfirmedSummary, false);

  const [ch4] = toc.volumes[3].chapters;
  assert.equal(ch4.contentSource, 'empty');
  assert.equal(ch4.hasContent, false);
  assert.equal(ch4.wordCount, 0);

  // includeArchived=true includes ch5 in the ungrouped bucket (since v-del is deleted)
  const tocWithArchived = await f.service.getToc('p1', { includeArchived: 'true' });
  assert.equal(tocWithArchived.includeArchived, true);
  assert.equal(tocWithArchived.summary.totalChapters, 5);
  assert.equal(tocWithArchived.summary.totalWordCount, 18);
  assert.deepEqual(tocWithArchived.volumes[3].chapters.map((c) => c.chapterId), ['ch4', 'ch5']);
});

test('getToc omits ungrouped volume bucket when no ungrouped chapters exist', async () => {
  const t1 = new Date('2026-12-01T00:00:00.000Z');
  const f = createFixture({
    project: [{ id: 'p1', title: '单卷书', deletedAt: null }],
    volume: [{ id: 'v1', projectId: 'p1', title: '正卷', orderIndex: 0, createdAt: t1, deletedAt: null }],
    chapter: [{ id: 'ch1', projectId: 'p1', volumeId: 'v1', title: '第一章', orderIndex: 0, status: 'done', currentVersionId: null, createdAt: t1, updatedAt: t1, deletedAt: null }],
  });

  const toc = await f.service.getToc('p1');
  assert.equal(toc.volumes.length, 1);
  assert.equal(toc.volumes[0].volumeId, 'v1');
});

test('readManuscript supports chapter_version priority, scenes_fallback toggle, filtering, pagination, and strict validation', async () => {
  const t1 = new Date('2026-12-01T00:00:00.000Z');
  const t2 = new Date('2026-12-02T00:00:00.000Z');

  const f = createFixture({
    project: [{ id: 'p1', title: '连载集', deletedAt: null }],
    volume: [
      { id: 'v1', projectId: 'p1', title: '第一卷', orderIndex: 0, createdAt: t1, deletedAt: null },
      { id: 'v2', projectId: 'p1', title: '第二卷', orderIndex: 1, createdAt: t1, deletedAt: null },
      { id: 'v-del', projectId: 'p1', title: '已删卷', orderIndex: 2, createdAt: t1, deletedAt: t2 },
    ],
    chapter: [
      { id: 'ch1', projectId: 'p1', volumeId: 'v1', title: '第一章', orderIndex: 0, status: 'done', currentVersionId: 'cv1', createdAt: t1, updatedAt: t2, deletedAt: null },
      { id: 'ch2', projectId: 'p1', volumeId: 'v1', title: '第二章', orderIndex: 1, status: 'draft', currentVersionId: null, createdAt: t1, updatedAt: t2, deletedAt: null },
      { id: 'ch3', projectId: 'p1', volumeId: 'v2', title: '第三章', orderIndex: 0, status: 'done', currentVersionId: 'cv3', createdAt: t1, updatedAt: t2, deletedAt: null },
      { id: 'ch4', projectId: 'p1', volumeId: 'v2', title: '归档章', orderIndex: 1, status: 'archived', currentVersionId: 'cv4', createdAt: t1, updatedAt: t2, deletedAt: null },
    ],
    chapterVersion: [
      { id: 'cv1', chapterId: 'ch1', content: '第一章正文', createdAt: t2, updatedAt: t2 },
      { id: 'cv3', chapterId: 'ch3', content: '第三章正文', createdAt: t2, updatedAt: t2 },
      { id: 'cv4', chapterId: 'ch4', content: '归档章正文', createdAt: t2, updatedAt: t2 },
    ],
    scene: [
      { id: 's1', projectId: 'p1', chapterId: 'ch1', title: '一章场景', orderIndex: 0, currentVersionId: 'sv1', createdAt: t1, deletedAt: null },
      { id: 's2-b', projectId: 'p1', chapterId: 'ch2', title: '后场', orderIndex: 1, currentVersionId: 'sv2-b', createdAt: t1, deletedAt: null },
      { id: 's2-a', projectId: 'p1', chapterId: 'ch2', title: '前场', orderIndex: 0, currentVersionId: 'sv2-a', createdAt: t1, deletedAt: null },
      { id: 's2-empty', projectId: 'p1', chapterId: 'ch2', title: '空场', orderIndex: 2, currentVersionId: null, createdAt: t1, deletedAt: null },
    ],
    sceneVersion: [
      { id: 'sv1', projectId: 'p1', chapterId: 'ch1', sceneId: 's1', content: '不应覆盖章节正文', createdAt: t1, updatedAt: t1, deletedAt: null },
      { id: 'sv2-a', projectId: 'p1', chapterId: 'ch2', sceneId: 's2-a', content: '场景甲', createdAt: t1, updatedAt: t1, deletedAt: null },
      { id: 'sv2-b', projectId: 'p1', chapterId: 'ch2', sceneId: 's2-b', content: '场景乙', createdAt: t1, updatedAt: t1, deletedAt: null },
    ],
  });

  // Parameter validation errors (400)
  for (const badQuery of [
    { limit: '0' },
    { limit: '51' },
    { limit: '1.5' },
    { limit: 'abc' },
    { limit: '' },
    { offset: '-1' },
    { offset: 'xyz' },
    { fallbackToScenes: '1' },
    { includeArchived: 'no' },
  ]) {
    await assert.rejects(() => f.service.readManuscript('p1', badQuery as any), BadRequestException);
  }

  // Missing / deleted resource errors (404)
  await assert.rejects(() => f.service.readManuscript('no-project'), NotFoundException);
  await assert.rejects(() => f.service.readManuscript('p1', { volumeId: 'v-del' }), NotFoundException);
  await assert.rejects(() => f.service.readManuscript('p1', { volumeId: 'v-unknown' }), NotFoundException);
  await assert.rejects(() => f.service.readManuscript('p1', { chapterId: 'ch-unknown' }), NotFoundException);

  // Page 1: limit=2, offset=0, default fallbackToScenes=true (empty string volumeId/chapterId ignored)
  const page1 = await f.controller.read('p1', { volumeId: '', chapterId: '', offset: '0', limit: '2' });
  assert.equal(page1.totalChapters, 3);
  assert.equal(page1.totalWordCount, 5 + 6 + 5); // ch1(5) + ch2(3+3) + ch3(5)
  assert.equal(page1.offset, 0);
  assert.equal(page1.limit, 2);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.volumes.length, 1); // only v1 is on page 1
  assert.equal(page1.volumes[0].volumeId, 'v1');
  assert.equal(page1.volumes[0].chapters[0].contentSource, 'chapter_version');
  assert.equal(page1.volumes[0].chapters[0].content, '第一章正文');
  assert.deepEqual(page1.volumes[0].chapters[0].usedSceneIds, []);
  assert.equal(page1.volumes[0].chapters[1].contentSource, 'scenes_fallback');
  assert.equal(page1.volumes[0].chapters[1].content, '场景甲\n\n场景乙');
  assert.deepEqual(page1.volumes[0].chapters[1].usedSceneIds, ['s2-a', 's2-b']);
  assert.equal(page1.volumes[0].chapters[1].wordCount, 6);

  // Page 2: offset=2, limit=2 -> only v2 with ch3
  const page2 = await f.service.readManuscript('p1', { offset: 2, limit: 2 });
  assert.equal(page2.hasMore, false);
  assert.equal(page2.volumes.length, 1);
  assert.equal(page2.volumes[0].volumeId, 'v2');
  assert.deepEqual(page2.volumes[0].chapters.map((c) => c.chapterId), ['ch3']);

  // fallbackToScenes=false disables scene concatenation
  const noFallback = await f.service.readManuscript('p1', { chapterId: 'ch2', fallbackToScenes: 'false' });
  assert.equal(noFallback.totalChapters, 1);
  assert.equal(noFallback.totalWordCount, 0);
  assert.equal(noFallback.volumes[0].chapters[0].contentSource, 'empty');
  assert.equal(noFallback.volumes[0].chapters[0].content, '');
  assert.deepEqual(noFallback.volumes[0].chapters[0].usedSceneIds, []);

  // Filtering by volumeId
  const vol2Only = await f.service.readManuscript('p1', { volumeId: 'v2' });
  assert.equal(vol2Only.totalChapters, 1);
  assert.equal(vol2Only.volumes[0].chapters[0].chapterId, 'ch3');

  // Archived chapter: returns empty when includeArchived=false (does NOT 404), returns chapter when includeArchived=true
  const archivedExcluded = await f.service.readManuscript('p1', { chapterId: 'ch4' });
  assert.equal(archivedExcluded.totalChapters, 0);
  assert.equal(archivedExcluded.volumes.length, 0);

  const archivedIncluded = await f.service.readManuscript('p1', { chapterId: 'ch4', includeArchived: 'true' });
  assert.equal(archivedIncluded.totalChapters, 1);
  assert.equal(archivedIncluded.volumes[0].chapters[0].content, '归档章正文');
});

test('getReadiness detects all 8 issue types, respects review item statuses and latest draft, sorts stably, and sets readyForPublication', async () => {
  const t1 = new Date('2026-12-01T00:00:00.000Z');
  const t2 = new Date('2026-12-02T00:00:00.000Z');
  const t3 = new Date('2026-12-03T00:00:00.000Z');
  const t4 = new Date('2026-12-04T00:00:00.000Z');

  const f = createFixture({
    project: [{ id: 'p1', title: '审稿校验集', deletedAt: null }],
    volume: [{ id: 'v1', projectId: 'p1', title: '第一卷', orderIndex: 0, createdAt: t1, deletedAt: null }],
    chapter: [
      // ch1: chapter_version, stale_assembly, missing_scene_content (1 missing), stale_chapter_summary, chapter open_review_blockers, scene open_review_blockers
      { id: 'ch1', projectId: 'p1', volumeId: 'v1', title: '第一章', orderIndex: 0, status: 'reviewing', currentVersionId: 'cv1', createdAt: t1, updatedAt: t3, deletedAt: null },
      // ch2: scenes_fallback -> unassembled_chapter + missing_chapter_summary; latest review draft has ONLY resolved/ignored blockers (should NOT fire)
      { id: 'ch2', projectId: 'p1', volumeId: 'v1', title: '第二章', orderIndex: 1, status: 'draft', currentVersionId: null, createdAt: t1, updatedAt: t3, deletedAt: null },
      // ch3: empty_chapter -> blocker; older review draft had blocker, newer review draft has none (should NOT fire open_review_blockers)
      { id: 'ch3', projectId: 'p1', volumeId: 'v1', title: '第三章', orderIndex: 2, status: 'draft', currentVersionId: null, createdAt: t1, updatedAt: t3, deletedAt: null },
    ],
    chapterVersion: [
      { id: 'cv1', chapterId: 'ch1', content: '第一章正文内容', createdAt: t2, updatedAt: t2 },
    ],
    scene: [
      { id: 's1-1', projectId: 'p1', chapterId: 'ch1', title: '夜探城门', orderIndex: 0, currentVersionId: 'sv1-1', createdAt: t1, deletedAt: null },
      { id: 's1-2', projectId: 'p1', chapterId: 'ch1', title: null, orderIndex: 1, currentVersionId: null, createdAt: t1, deletedAt: null },
      { id: 's2-1', projectId: 'p1', chapterId: 'ch2', title: '酒馆对峙', orderIndex: 0, currentVersionId: 'sv2-1', createdAt: t1, deletedAt: null },
    ],
    sceneVersion: [
      // newer than cv1 (t3 > t2) -> stale_assembly
      { id: 'sv1-1', projectId: 'p1', chapterId: 'ch1', sceneId: 's1-1', content: '场景新版', createdAt: t3, updatedAt: t3, deletedAt: null },
      { id: 'sv2-1', projectId: 'p1', chapterId: 'ch2', sceneId: 's2-1', content: '酒馆里的风波', createdAt: t2, updatedAt: t2, deletedAt: null },
    ],
    chapterSummary: [
      // stale_chapter_summary: points to old version id
      { id: 'sum1', projectId: 'p1', chapterId: 'ch1', chapterVersionId: 'cv1-old', canonStatus: 'confirmed', createdAt: t3, updatedAt: t3, deletedAt: null },
    ],
    generatedDraft: [
      // ch1: 1 open blocker (b1 missing status), 1 resolved blocker (b2), 1 ignored blocker (b3), 1 warning (w1)
      {
        id: 'rev-ch1',
        projectId: 'p1',
        targetType: 'writing_review',
        targetId: 'ch1',
        payload: {
          issues: [
            { id: 'b1', severity: 'blocker', title: '设定冲突' },
            { id: 'b2', severity: 'blocker', title: '已解决冲突' },
            { id: 'b3', severity: 'blocker', title: '已忽略冲突' },
            { id: 'w1', severity: 'warning', title: '节奏偏慢' },
          ],
        },
        generationMetadata: { itemStatuses: { b2: 'resolved', b3: 'ignored' } },
        createdAt: t3,
        updatedAt: t3,
        deletedAt: null,
      },
      // s1-1: 1 open blocker (explicitly 'open')
      {
        id: 'rev-s1-1',
        projectId: 'p1',
        targetType: 'writing_review',
        targetId: 's1-1',
        payload: { issues: [{ id: 'sb1', severity: 'blocker', title: 'POV 泄露' }] },
        generationMetadata: { itemStatuses: { sb1: 'open' } },
        createdAt: t3,
        updatedAt: t3,
        deletedAt: null,
      },
      // ch2: all blockers resolved/ignored -> should NOT emit open_review_blockers
      {
        id: 'rev-ch2',
        projectId: 'p1',
        targetType: 'writing_review',
        targetId: 'ch2',
        payload: {
          issues: [
            { id: 'c2-b1', severity: 'blocker', title: '已修' },
            { id: 'c2-b2', severity: 'blocker', title: '已略' },
          ],
        },
        generationMetadata: { itemStatuses: { 'c2-b1': 'resolved', 'c2-b2': 'ignored' } },
        createdAt: t3,
        updatedAt: t3,
        deletedAt: null,
      },
      // ch3: old draft has open blocker, newer draft has 0 blockers -> latest wins, should NOT emit
      {
        id: 'rev-ch3-old',
        projectId: 'p1',
        targetType: 'writing_review',
        targetId: 'ch3',
        payload: { issues: [{ id: 'old-b', severity: 'blocker', title: '旧阻塞' }] },
        generationMetadata: { itemStatuses: {} },
        createdAt: t1,
        updatedAt: t1,
        deletedAt: null,
      },
      {
        id: 'rev-ch3-new',
        projectId: 'p1',
        targetType: 'writing_review',
        targetId: 'ch3',
        payload: { issues: [] },
        generationMetadata: { itemStatuses: {} },
        createdAt: t4,
        updatedAt: t4,
        deletedAt: null,
      },
      // deleted review draft -> ignored
      {
        id: 'rev-deleted',
        projectId: 'p1',
        targetType: 'writing_review',
        targetId: 's2-1',
        payload: { issues: [{ id: 'del-b', severity: 'blocker', title: '已删草稿' }] },
        generationMetadata: {},
        createdAt: t4,
        updatedAt: t4,
        deletedAt: t4,
      },
    ],
    memoryEntry: [
      { id: 'mem-t4', projectId: 'p1', type: 'thread', status: 'active', importance: 4, title: '失踪的玉佩', originChapterId: 'ch1', originChapterOrder: 0, payoffHintChapterOrder: 10, createdAt: t1, deletedAt: null },
      { id: 'mem-t5', projectId: 'p1', type: 'thread', status: 'active', importance: 5, title: '皇室血脉之谜', originChapterId: 'ch1', originChapterOrder: 0, payoffHintChapterOrder: 20, createdAt: t2, deletedAt: null },
      // excluded: importance 3
      { id: 'mem-t3', projectId: 'p1', type: 'thread', status: 'active', importance: 3, title: '低优伏笔', originChapterId: 'ch1', originChapterOrder: 0, payoffHintChapterOrder: null, createdAt: t1, deletedAt: null },
      // excluded: closed thread
      { id: 'mem-closed', projectId: 'p1', type: 'thread', status: 'closed', importance: 5, title: '已收束伏笔', originChapterId: 'ch1', originChapterOrder: 0, payoffHintChapterOrder: null, createdAt: t1, deletedAt: null },
      // excluded: fact (not thread)
      { id: 'mem-fact', projectId: 'p1', type: 'fact', status: 'active', importance: 5, title: '既定事实', originChapterId: 'ch1', originChapterOrder: 0, payoffHintChapterOrder: null, createdAt: t1, deletedAt: null },
    ],
  });

  const result = await f.controller.getReadiness('p1', {});
  assert.equal(result.projectId, 'p1');
  assert.equal(result.includeArchived, false);

  // Verify all 8 issue types are present!
  const foundTypes = new Set(result.issues.map((item) => item.type));
  assert.deepEqual(
    [...foundTypes].sort(),
    [
      'empty_chapter',
      'missing_chapter_summary',
      'missing_scene_content',
      'open_review_blockers',
      'stale_assembly',
      'stale_chapter_summary',
      'unassembled_chapter',
      'unclosed_high_priority_threads',
    ],
  );

  // Verify exact severity ordering: blocker -> warning -> info
  assert.deepEqual(
    result.issues.map((i) => `${i.severity}:${i.type}:${i.targetType}:${i.targetId}`),
    [
      'blocker:open_review_blockers:chapter:ch1',
      'blocker:open_review_blockers:scene:s1-1',
      'blocker:empty_chapter:chapter:ch3',
      'warning:stale_assembly:chapter:ch1',
      'warning:missing_scene_content:chapter:ch1',
      'warning:stale_chapter_summary:chapter:ch1',
      'warning:unassembled_chapter:chapter:ch2',
      'info:missing_chapter_summary:chapter:ch2',
      'info:unclosed_high_priority_threads:memory:mem-t5',
      'info:unclosed_high_priority_threads:memory:mem-t4',
    ],
  );

  // Verify missing_scene_content includes count & fallback scene name
  const missingSceneIssue = result.issues.find((i) => i.type === 'missing_scene_content')!;
  assert.match(missingSceneIssue.message, /1 个场景/);
  assert.match(missingSceneIssue.message, /场景 2/);
  assert.deepEqual(missingSceneIssue.detail, {
    missingSceneCount: 1,
    missingSceneIds: ['s1-2'],
    missingSceneNames: ['场景 2'],
  });

  // Verify open_review_blockers count for ch1 is 1 (b2 resolved and b3 ignored were excluded)
  const ch1Blocker = result.issues.find((i) => i.type === 'open_review_blockers' && i.targetType === 'chapter')!;
  assert.equal(ch1Blocker.detail?.openBlockerCount, 1);
  assert.deepEqual(ch1Blocker.detail?.issueIds, ['b1']);

  // Summary checks
  assert.deepEqual(result.summary, {
    totalChapters: 3,
    writtenChapters: 2,
    totalWordCount: 7 + 6,
    blockerCount: 3,
    warningCount: 4,
    infoCount: 3,
    readyForPublication: false,
  });
});

test('getReadiness readyForPublication is false when writtenChapters is 0 and true when blockerCount is 0 and writtenChapters > 0', async () => {
  const t1 = new Date('2026-12-01T00:00:00.000Z');

  // Empty book (0 chapters): blockerCount === 0 but writtenChapters === 0 -> false
  const emptyBook = createFixture({
    project: [{ id: 'p-empty', title: '空书', deletedAt: null }],
  });
  const emptyRes = await emptyBook.service.getReadiness('p-empty');
  assert.equal(emptyRes.summary.blockerCount, 0);
  assert.equal(emptyRes.summary.writtenChapters, 0);
  assert.equal(emptyRes.summary.readyForPublication, false);

  // Clean book with 1 written chapter and 1 info issue (missing summary): blockerCount === 0 && writtenChapters > 0 -> true
  const readyBook = createFixture({
    project: [{ id: 'p-ready', title: '可发布', deletedAt: null }],
    chapter: [{ id: 'ch1', projectId: 'p-ready', volumeId: null, title: '第一章', orderIndex: 0, status: 'done', currentVersionId: 'cv1', createdAt: t1, updatedAt: t1, deletedAt: null }],
    chapterVersion: [{ id: 'cv1', chapterId: 'ch1', content: '完整正文内容。', createdAt: t1, updatedAt: t1 }],
  });
  const readyRes = await readyBook.service.getReadiness('p-ready');
  assert.equal(readyRes.summary.blockerCount, 0);
  assert.equal(readyRes.summary.writtenChapters, 1);
  assert.equal(readyRes.summary.infoCount, 1);
  assert.equal(readyRes.summary.readyForPublication, true);
});

test('toc, read, and readiness execute O(1) batched Prisma queries (zero N+1) at scale', async () => {
  const t1 = new Date('2026-12-01T00:00:00.000Z');
  const volumes: Row[] = [];
  const chapters: Row[] = [];
  const chapterVersions: Row[] = [];
  const scenes: Row[] = [];
  const sceneVersions: Row[] = [];
  const summaries: Row[] = [];

  for (let v = 0; v < 5; v += 1) {
    const vid = `v-${v}`;
    volumes.push({ id: vid, projectId: 'p-big', title: `第${v + 1}卷`, orderIndex: v, createdAt: t1, deletedAt: null });
    for (let c = 0; c < 5; c += 1) {
      const idx = v * 5 + c;
      const cid = `ch-${idx}`;
      const cvid = `cv-${idx}`;
      chapters.push({ id: cid, projectId: 'p-big', volumeId: vid, title: `第${idx + 1}章`, orderIndex: idx, status: 'done', currentVersionId: cvid, createdAt: t1, updatedAt: t1, deletedAt: null });
      chapterVersions.push({ id: cvid, chapterId: cid, content: `章节${idx + 1}正文`, createdAt: t1, updatedAt: t1 });
      summaries.push({ id: `sum-${idx}`, projectId: 'p-big', chapterId: cid, chapterVersionId: cvid, canonStatus: 'confirmed', createdAt: t1, updatedAt: t1, deletedAt: null });
      for (let s = 0; s < 3; s += 1) {
        const sid = `sc-${idx}-${s}`;
        const svid = `sv-${idx}-${s}`;
        scenes.push({ id: sid, projectId: 'p-big', chapterId: cid, title: `场景${s + 1}`, orderIndex: s, currentVersionId: svid, createdAt: t1, deletedAt: null });
        sceneVersions.push({ id: svid, projectId: 'p-big', chapterId: cid, sceneId: sid, content: `场${s + 1}`, createdAt: t1, updatedAt: t1, deletedAt: null });
      }
    }
  }

  const f = createFixture({
    project: [{ id: 'p-big', title: '长篇测试', deletedAt: null }],
    volume: volumes,
    chapter: chapters,
    chapterVersion: chapterVersions,
    scene: scenes,
    sceneVersion: sceneVersions,
    chapterSummary: summaries,
  });

  // 25 chapters, 75 scenes: toc must execute at most 7 batched queries
  f.calls.length = 0;
  const toc = await f.service.getToc('p-big');
  assert.equal(toc.summary.totalChapters, 25);
  assert.ok(f.calls.length <= 7, `expected batched toc queries (<=7), got ${f.calls.length}`);

  // read must execute at most 6 batched queries
  f.calls.length = 0;
  const read = await f.service.readManuscript('p-big', { offset: 0, limit: 25 });
  assert.equal(read.totalChapters, 25);
  assert.ok(f.calls.length <= 6, `expected batched read queries (<=6), got ${f.calls.length}`);

  // readiness must execute at most 9 batched queries
  f.calls.length = 0;
  const readiness = await f.service.getReadiness('p-big');
  assert.equal(readiness.summary.totalChapters, 25);
  assert.equal(readiness.summary.readyForPublication, true);
  assert.ok(f.calls.length <= 9, `expected batched readiness queries (<=9), got ${f.calls.length}`);
});
