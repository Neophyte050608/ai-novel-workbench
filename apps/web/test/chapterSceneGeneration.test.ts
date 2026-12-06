import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  buildSceneGenerationSources,
  chapterScenesPreviewGroups,
  chapterScenesStorageKey,
  chapterSummaryPreviewGroups,
  chapterSummaryStorageKey,
  chapterVersionPreviewGroups,
  chapterVersionStorageKey,
  hasMeaningfulHandoff,
  isStructuredSceneDraft,
  linesToStringList,
  normalizeChapterScenesPayload,
  normalizeChapterSummaryPayload,
  normalizeChapterVersionPayload,
  normalizeSceneHandoffPayload,
  normalizeScenePlanPayload,
  normalizeSceneSummaryPayload,
  normalizeSceneVersionPayload,
  scenePlanPreviewGroups,
  scenePlanStorageKey,
  sceneRecapPreviewGroups,
  sceneRecapStorageKey,
  sceneVersionPreviewGroups,
  sceneVersionStorageKey,
  serializeChapterScenesPayload,
  serializeChapterSummaryPayload,
  serializeChapterVersionPayload,
  serializeSceneHandoffPayload,
  serializeSceneSummaryPayload,
  serializeSceneVersionPayload,
  stringListToLines,
} from '../src/features/chapters/sceneGenerationModel';
import { draftPayloadPreview, draftTargetLabel, filterRelevantDrafts } from '../src/features/chapters/writingModels';
import type { GeneratedDraft } from '../src/features/ai-drafts/types';

test('chapterScenesPreviewGroups incrementally parses streaming partial JSON into readable scene cards', () => {
  const partial = '{"scenes":[{"title":"雾夜潜行","goal":"核对货单","povCharacterName":"林砚","outline":"顺着绳梯';
  const groups = chapterScenesPreviewGroups(partial);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].title, '第 1 场 · 雾夜潜行');
  assert.deepEqual(groups[0].fields, [
    { label: '场景目标', value: '核对货单' },
    { label: 'POV 人物', value: '林砚' },
    { label: '大纲', value: '顺着绳梯' },
  ]);
});

test('scenePlanPreviewGroups parses partial single-scene plan JSON into labeled fields', () => {
  const partial = '{"title":"货栈试探","goal":"迫使内线露馅","conflict":"窗外巡逻队突然停步';
  const groups = scenePlanPreviewGroups(partial);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].title, '货栈试探');
  assert.equal(groups[0].fields[1].label, '场景目标');
  assert.equal(groups[0].fields[1].value, '迫使内线露馅');
  assert.equal(groups[0].fields[2].label, '核心冲突');
  assert.equal(groups[0].fields[2].value, '窗外巡逻队突然停步');
});

test('normalizeChapterScenesPayload and serializeChapterScenesPayload round-trip structured edits cleanly', () => {
  const normalized = normalizeChapterScenesPayload({
    scenes: [
      { title: '  码头会面 ', goal: ' 拿到密信 ', povCharacterId: 'char-1', outline: '   ' },
    ],
  });
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].title, '码头会面');
  assert.equal(normalized[0].goal, '拿到密信');
  assert.equal(normalized[0].outline, null);

  const serialized = serializeChapterScenesPayload(normalized);
  assert.equal(serialized.scenes[0].povCharacterId, 'char-1');
  assert.equal(serialized.scenes[0].outline, null);

  const plan = normalizeScenePlanPayload({ title: ' 细化计划 ', goal: '推进冲突', nextHook: '' });
  assert.equal(plan.title, '细化计划');
  assert.equal(plan.goal, '推进冲突');
  assert.equal(plan.nextHook, null);
});

test('buildSceneGenerationSources extracts readable reference items and scoped storage keys stay isolated', () => {
  const sources = buildSceneGenerationSources({
    project: { id: 'p1', title: '雾港', logline: '查清父亲失踪' },
    chapter: { id: 'c1', title: '第一章', goal: '潜入码头' },
    existingScenes: [{ id: 's1', title: '雨夜登岸', orderIndex: 0 }],
    previousChapterSummaries: [{ id: 'cs1' }],
    characterDirectory: [{ id: 'ch1', name: '林砚' }],
    locationDirectory: [{ id: 'loc1', name: '缉私码头' }],
  });
  assert.deepEqual(sources.map((item) => item.kind), ['小说设定', '当前章节', '已有场景', '前序章摘', '人物档案', '地点档案']);
  assert.notEqual(chapterScenesStorageKey('p1', 'c1'), chapterScenesStorageKey('p1', 'c2'));
  assert.notEqual(scenePlanStorageKey('p1', 's1'), scenePlanStorageKey('p1', 's2'));
});

test('writingModels includes chapter_scenes pending drafts and formats readable previews', () => {
  const draft: GeneratedDraft = {
    id: 'd1',
    projectId: 'p1',
    targetType: 'chapter_scenes',
    targetId: 'ch-1',
    draftType: 'generateChapterScenes',
    payload: { scenes: [{ title: '码头潜伏', goal: '查货单' }, { title: '钟声骤起', goal: '脱身' }] },
    status: 'pending',
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
  };

  assert.equal(draftTargetLabel('chapter_scenes'), '章节拆解场景');
  assert.equal(filterRelevantDrafts([draft], 'ch-1', undefined).length, 1);
  assert.equal(filterRelevantDrafts([draft], 'ch-2', undefined).length, 0);
  assert.match(draftPayloadPreview(draft.payload), /1\. 码头潜伏 — 查货单/);
});

test('sceneVersionPreviewGroups and sceneRecapPreviewGroups parse partial streaming JSON into readable previews', () => {
  const versionPartial = '{"changeSummary":"强化雨夜压迫感","content":"细雨沿着旧码头的缆绳滑落，林砚推开半掩的铁门';
  const versionGroups = sceneVersionPreviewGroups(versionPartial);
  assert.equal(versionGroups.length, 1);
  assert.equal(versionGroups[0].title, '场景正文草案');
  assert.equal(versionGroups[0].fields[0].label, '版本说明');
  assert.equal(versionGroups[0].fields[0].value, '强化雨夜压迫感');
  assert.match(versionGroups[0].fields[1].label, /正文草稿/);
  assert.match(versionGroups[0].fields[1].value, /细雨沿着旧码头/);

  const recapPartial = '{"summary":{"summary":"林砚查清铁箱编号后惊动暗哨","keyEvents":["潜入码头","发现047号铁箱"]},"handoff":{"nextSceneMust":["摆脱追兵并接头"],"riskNotes":["不要提前暴露内线';
  const recapGroups = sceneRecapPreviewGroups(recapPartial);
  assert.equal(recapGroups.length, 2);
  assert.equal(recapGroups[0].title, '场景摘要草案（draft）');
  assert.equal(recapGroups[1].title, '场景交接草案（draft）');
  assert.match(recapGroups[0].fields[1].value, /· 潜入码头/);
  assert.match(recapGroups[1].fields[0].value, /· 摆脱追兵并接头/);
});

test('scene version, summary, and handoff payloads normalize and serialize cleanly with line helpers', () => {
  const version = normalizeSceneVersionPayload({ content: '  林砚推门而入，屋内灯火摇曳。  ', changeSummary: '  润色动作细节 ' });
  const serializedVersion = serializeSceneVersionPayload(version);
  assert.equal(serializedVersion.changeSummary, '润色动作细节');
  assert.equal(serializedVersion.content, '林砚推门而入，屋内灯火摇曳。');
  assert.equal(serializedVersion.wordCount, 14);

  const parsedLines = linesToStringList('- 第一条事实\n2. 第二条事实\n\n· 第三条事实');
  assert.deepEqual(parsedLines, ['第一条事实', '第二条事实', '第三条事实']);
  assert.equal(stringListToLines(parsedLines), '第一条事实\n第二条事实\n第三条事实');

  const summary = normalizeSceneSummaryPayload({
    sceneVersionId: 'ver-1',
    summary: '  林砚拿到货单并撤离。 ',
    keyEvents: ['核对货单', '  '],
    newFacts: '编号 047 指向三年前沉船',
  });
  const serializedSummary = serializeSceneSummaryPayload(summary);
  assert.equal(serializedSummary.sceneVersionId, 'ver-1');
  assert.deepEqual(serializedSummary.keyEvents, ['核对货单']);
  assert.deepEqual(serializedSummary.newFacts, ['编号 047 指向三年前沉船']);

  const emptyHandoff = normalizeSceneHandoffPayload({});
  assert.equal(hasMeaningfulHandoff(emptyHandoff), false);

  const handoff = normalizeSceneHandoffPayload({
    sceneVersionId: 'ver-1',
    nextSceneId: 'scene-2',
    nextSceneMust: ['写林砚摆脱追兵'],
    riskNotes: ['勿泄露内线身份'],
  });
  assert.equal(hasMeaningfulHandoff(handoff), true);
  assert.deepEqual(serializeSceneHandoffPayload(handoff).nextSceneMust, ['写林砚摆脱追兵']);
});

test('buildSceneGenerationSources and writingModels support Step 1.2 version, summary, and handoff drafts', () => {
  const sources = buildSceneGenerationSources({
    scene: { id: 's1', title: '雾夜入港' },
    scenePlan: { id: 'p1', title: '潜入计划', goal: '查货单' },
    currentVersion: { id: 'v1', content: '一段已激活正文', wordCount: 1500, changeSummary: '定稿' },
    nextScene: { id: 's2', title: '灯塔对峙', goal: '接头' },
    povCharacter: { id: 'c1', name: '林砚' },
    primaryLocation: { id: 'l1', name: '旧码头' },
  });
  assert.deepEqual(
    sources.map((item) => item.kind),
    ['当前场景', '当前计划', '当前正文', '下一场目标', 'POV 人物', '主要地点'],
  );
  assert.notEqual(sceneVersionStorageKey('p1', 's1'), sceneRecapStorageKey('p1', 's1'));

  const summaryDraft: GeneratedDraft = {
    id: 'd-sum',
    projectId: 'p1',
    targetType: 'scene_summary',
    targetId: 's1',
    draftType: 'summarizeScene',
    payload: { summary: '林砚确认货单后撤离。' },
    status: 'pending',
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
  };
  const handoffDraft: GeneratedDraft = {
    id: 'd-han',
    projectId: 'p1',
    targetType: 'scene_handoff',
    targetId: 's1',
    draftType: 'summarizeScene',
    payload: { nextSceneMust: ['正面写撤离'], readerKnows: ['码头戒严'] },
    status: 'pending',
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
  };

  assert.equal(isStructuredSceneDraft(summaryDraft), true);
  assert.equal(isStructuredSceneDraft(handoffDraft), true);
  assert.equal(draftTargetLabel('scene_summary'), '场景摘要');
  assert.equal(draftTargetLabel('scene_handoff'), '场景交接');
  assert.equal(filterRelevantDrafts([summaryDraft, handoffDraft], 'ch-1', 's1').length, 2);
  assert.equal(filterRelevantDrafts([summaryDraft, handoffDraft], 'ch-1', 's2').length, 0);
  assert.match(draftPayloadPreview(handoffDraft.payload), /下场必接：正面写撤离/);
});

test('Step 1.3 chapter version and chapter summary streaming previews, normalization, and source extraction work cleanly', () => {
  const verGroups = chapterVersionPreviewGroups('{"changeSummary":"顺滑场景过渡","content":"海雾从港口尽头漫上来，林砚转身步入旧灯塔');
  assert.equal(verGroups.length, 1);
  assert.equal(verGroups[0].title, '章节正文草案');
  assert.equal(verGroups[0].fields[0].value, '顺滑场景过渡');
  assert.match(verGroups[0].fields[1].value, /海雾从港口尽头漫上来/);

  const sumGroups = chapterSummaryPreviewGroups('{"summary":"林砚潜入码头核对铁箱后在旧灯塔与内线摊牌","keyEvents":["核对铁箱编号"],"newFacts":["编号047属于三年前沉船');
  assert.equal(sumGroups.length, 1);
  assert.equal(sumGroups[0].title, '章节摘要草案（draft）');
  assert.match(sumGroups[0].fields[1].value, /· 核对铁箱编号/);
  assert.match(sumGroups[0].fields[2].value, /· 编号047属于三年前沉船/);

  const normalizedVer = normalizeChapterVersionPayload({
    content: '  海雾沉沉，林砚收起账本。  ',
    changeSummary: '  顺滑转场 ',
    basedOnVersionId: 'ch-ver-1',
  });
  const serializedVer = serializeChapterVersionPayload(normalizedVer);
  assert.equal(serializedVer.content, '海雾沉沉，林砚收起账本。');
  assert.equal(serializedVer.changeSummary, '顺滑转场');
  assert.equal(serializedVer.basedOnVersionId, 'ch-ver-1');
  assert.equal(serializedVer.wordCount, 12);

  const normalizedSum = normalizeChapterSummaryPayload({
    chapterVersionId: 'ch-ver-1',
    summary: '  本章完成码头查账与灯塔摊牌。 ',
    keyEvents: ['核对铁箱编号', ' '],
    characterChanges: '林砚不再信任官方巡防队',
    newFacts: ['047 号铁箱源自三年前沉船'],
  });
  const serializedSum = serializeChapterSummaryPayload(normalizedSum);
  assert.equal(serializedSum.chapterVersionId, 'ch-ver-1');
  assert.deepEqual(serializedSum.keyEvents, ['核对铁箱编号']);
  assert.deepEqual(serializedSum.characterChanges, ['林砚不再信任官方巡防队']);
  assert.deepEqual(serializedSum.newFacts, ['047 号铁箱源自三年前沉船']);

  const sources = buildSceneGenerationSources({
    chapter: { id: 'ch-1', title: '第一章' },
    currentVersion: { id: 'ch-ver-1', content: '章节正文内容', wordCount: 2800 },
    scenes: [{ id: 's1', title: '雾夜入港', orderIndex: 0 }],
    confirmedSceneSummaries: [{ id: 'ss1', summary: '场景一摘要' }],
  });
  assert.deepEqual(sources.map((item) => item.kind), ['当前章节', '当前正文', '本章场景', '场景摘要']);
  assert.notEqual(chapterVersionStorageKey('p1', 'ch-1'), chapterSummaryStorageKey('p1', 'ch-1'));

  const chVerDraft: GeneratedDraft = {
    id: 'd-ch-ver',
    projectId: 'p1',
    targetType: 'chapter_version',
    targetId: 'ch-1',
    draftType: 'polishChapter',
    payload: { content: '润色后的章节正文' },
    status: 'pending',
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
  };
  const chSumDraft: GeneratedDraft = {
    id: 'd-ch-sum',
    projectId: 'p1',
    targetType: 'chapter_summary',
    targetId: 'ch-1',
    draftType: 'summarizeChapter',
    payload: { summary: '章节摘要内容' },
    status: 'pending',
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
  };
  assert.equal(isStructuredSceneDraft(chVerDraft), true);
  assert.equal(isStructuredSceneDraft(chSumDraft), true);
  assert.equal(filterRelevantDrafts([chVerDraft, chSumDraft], 'ch-1', undefined).length, 2);
});
