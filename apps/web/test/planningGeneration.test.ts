import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPlanningGenerationSources,
  chapterPlanPreviewGroups,
  chapterPlansPreviewGroups,
  chapterPlansStorageKey,
  chapterPlanStorageKey,
  constraintsToLines,
  findPendingPlanningDraft,
  linesToConstraints,
  normalizeChapterPlanPayload,
  normalizeChapterPlansPayload,
  normalizeVolumesPayload,
  serializeChapterPlanPayload,
  serializeChapterPlansPayload,
  serializeVolumesPayload,
  volumesPreviewGroups,
  volumesStorageKey,
} from '../src/features/planning/planningGenerationModel';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';

function makeDraft(overrides: Partial<GeneratedDraft>): GeneratedDraft {
  return {
    id: 'draft-1',
    projectId: 'proj-1',
    targetType: 'volumes',
    targetId: 'proj-1',
    status: 'pending',
    payload: {},
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
    ...overrides,
  };
}

test('storage keys isolate volumes, volume/unassigned chapter plans, and single chapter plan', () => {
  assert.equal(volumesStorageKey('p1'), 'ai-novel:stream:planning-volumes:p1');
  assert.equal(chapterPlansStorageKey('p1', 'v1'), 'ai-novel:stream:planning-chapter-plans:p1:v1');
  assert.equal(chapterPlansStorageKey('p1', null), 'ai-novel:stream:planning-chapter-plans:p1:unassigned');
  assert.equal(chapterPlanStorageKey('p1', 'plan-9'), 'ai-novel:stream:planning-chapter-plan:p1:plan-9');
});

test('constraints line helpers strip bullets and blank lines cleanly', () => {
  const parsed = linesToConstraints('- 保留旧账本线索\n2. 不得提前揭露内奸\n\n  • 维持悬疑节奏  ');
  assert.deepEqual(parsed, ['保留旧账本线索', '不得提前揭露内奸', '维持悬疑节奏']);
  assert.equal(constraintsToLines(parsed), '保留旧账本线索\n不得提前揭露内奸\n维持悬疑节奏');
});

test('volume and chapter plan payload normalizers and serializers round-trip cleanly', () => {
  const volumes = normalizeVolumesPayload({
    volumes: [
      { title: '第一卷：雾港初潮', goal: ' 揭开沉船旧案 ', summary: '  ' },
      null,
    ],
  });
  assert.deepEqual(volumes, [{ title: '第一卷：雾港初潮', goal: '揭开沉船旧案', summary: null }]);
  assert.deepEqual(serializeVolumesPayload(volumes), {
    volumes: [{ title: '第一卷：雾港初潮', goal: '揭开沉船旧案', summary: null }],
  });

  const plans = normalizeChapterPlansPayload({
    volumeId: 'v1',
    plans: [
      { title: ' 第一章 夜雾来客 ', goal: '建立钩子', outline: '码头交锋', pov: '林砚', constraints: [' 约束一 ', ''] },
    ],
  });
  assert.deepEqual(serializeChapterPlansPayload('v1', plans), {
    volumeId: 'v1',
    plans: [{ title: '第一章 夜雾来客', goal: '建立钩子', outline: '码头交锋', pov: '林砚', constraints: ['约束一'] }],
  });

  const single = normalizeChapterPlanPayload({
    title: '第二章 账房试探',
    goal: '拿到密匙',
    outline: '双线并进',
    pov: '',
    constraints: '1. 保持克制\n2. 伏笔回收',
  });
  assert.deepEqual(serializeChapterPlanPayload(single), {
    title: '第二章 账房试探',
    goal: '拿到密匙',
    outline: '双线并进',
    pov: null,
    constraints: ['保持克制', '伏笔回收'],
  });
});

test('partial streaming JSON preview groups render incremental volume, chapter_plans, and chapter_plan fields', () => {
  const volGroups = volumesPreviewGroups('{"volumes":[{"title":"第一卷：雾起","goal":"破局"');
  assert.equal(volGroups.length, 1);
  assert.equal(volGroups[0]?.title, '第一卷：雾起');
  assert.equal(volGroups[0]?.fields[0]?.value, '破局');

  const plansGroups = chapterPlansPreviewGroups('{"plans":[{"title":"夜泊","pov":"林砚","outline":"雾中见灯"');
  assert.equal(plansGroups.length, 1);
  assert.match(plansGroups[0]?.title ?? '', /夜泊/);
  assert.equal(plansGroups[0]?.fields.some((f) => f.label === 'POV / 视角' && f.value === '林砚'), true);

  const singleGroups = chapterPlanPreviewGroups('{"title":"潮落","goal":"反击","constraints":["不能暴露身份"');
  assert.equal(singleGroups.length, 1);
  assert.equal(singleGroups[0]?.title, '潮落');
  assert.equal(singleGroups[0]?.fields.some((f) => f.label === '约束提醒'), true);
});

test('findPendingPlanningDraft matches exact scope and ignores non-pending drafts', () => {
  const drafts = [
    makeDraft({ id: 'v-applied', targetType: 'volumes', targetId: 'proj-1', status: 'applied' }),
    makeDraft({ id: 'v-pending', targetType: 'volumes', targetId: 'proj-1', status: 'pending' }),
    makeDraft({ id: 'cp-vol', targetType: 'chapter_plans', targetId: 'vol-1', status: 'pending' }),
    makeDraft({ id: 'cp-unassigned', targetType: 'chapter_plans', targetId: 'proj-1', status: 'pending' }),
    makeDraft({ id: 'single-1', targetType: 'chapter_plan', targetId: 'plan-1', status: 'pending' }),
  ];

  assert.equal(findPendingPlanningDraft(drafts, 'volumes', 'proj-1')?.id, 'v-pending');
  assert.equal(findPendingPlanningDraft(drafts, 'chapter_plans', 'proj-1', 'vol-1')?.id, 'cp-vol');
  assert.equal(findPendingPlanningDraft(drafts, 'chapter_plans', 'proj-1', undefined)?.id, 'cp-unassigned');
  assert.equal(findPendingPlanningDraft(drafts, 'chapter_plans', 'proj-1', 'vol-2'), undefined);
  assert.equal(findPendingPlanningDraft(drafts, 'chapter_plan', 'proj-1', 'plan-1')?.id, 'single-1');
  assert.equal(findPendingPlanningDraft(drafts, 'chapter_plan', 'proj-1', undefined), undefined);
});

test('buildPlanningGenerationSources summarizes project, volume, sibling plans, summaries, and confirmed assets', () => {
  const sources = buildPlanningGenerationSources({
    project: { title: '雾港潮声', logline: '一艘沉船牵出旧案' },
    volume: { title: '第一卷：暗潮', goal: '查明账本去向' },
    existingVolumes: [{ title: '序卷' }],
    targetPlan: { title: '第三章：钟楼夜话', goal: '迫使线人开口' },
    siblingPlans: [{ title: '第一章' }, { title: '第二章' }],
    previousChapterSummaries: [{ summary: '第一章摘要' }],
    assets: { characters: [{ name: '林砚' }], factions: [{ name: '海事会' }] },
  });

  assert.equal(sources.length, 7);
  assert.match(sources[0]!.name, /雾港潮声/);
  assert.equal(sources[0]!.kind, '项目档案');
  assert.match(sources[6]!.name, /共 2 条/);
});
