import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { ScenesService } from '../scenes/scenes.service';
import { SceneWritingGenerationService } from '../generation/scene-writing-generation.service';
import { PlanningGenerationService } from '../generation/planning-generation.service';
import { parseChapterScenesOutput } from '../generation/scene-writing-output';
import { PromptsService } from './prompts.service';
import { formatPlanningContextBrief, formatWritingContextBrief } from './context-brief-formatter';
import { ANTI_AI_CLICHE_RULES } from './writing-craft.rules';
import {
  chapterScenesMessages, chapterSummaryMessages, chapterVersionMessages,
  scenePlanMessages, sceneRecapMessages, sceneVersionMessages, sceneWritingUserTemplates,
} from './scene-writing.prompts';
import { chapterPlanMessages, chapterPlansMessages, planningUserTemplates, volumesMessages } from './planning.prompts';

type Row = Record<string, any>;

test('MEM-3.2 unknown secrets alone render the concrete user guard and retain reader knowledge values', () => {
  const secret = { id: 's', title: '隐秘', content: '王座早已空置', readerKnows: true };
  const brief = formatWritingContextBrief({ memory: { secrets: { povKnown: [], povUnawareGuard: [secret] } } });
  assert.match(brief, /POV 未知秘密护栏（不得写成视角人物已知）/);
  assert.match(brief, /当前视角人物尚不知道以下秘密，禁止在心理活动或台词中泄露/);
  assert.match(brief, /读者已知：true/);
  for (const secrets of [{ povKnown: [secret], povUnawareGuard: [] }, { povKnown: [], povUnawareGuard: [] }]) {
    const known = formatWritingContextBrief({ memory: { secrets } });
    assert.doesNotMatch(known, /禁止在心理活动或台词中泄露/);
  }
  const known = formatPlanningContextBrief({ memory: { secrets: { povKnown: [{ ...secret, readerKnows: false }], povUnawareGuard: [] } } });
  assert.match(known, /POV 已知秘密/);
  assert.match(known, /读者已知：false/);
});
const body = '  林眠说：“$& ${literal}，别走。”\n\n门外的雨落在𠮷字招牌上。🪶\n尾句保留。  ';
const feedback = '保留“别走”。\n只改第二段，$& 不作替换。';
const sections = [
  '项目基调与执笔规范', '分卷与章纲定位', '本场目标与节拍', '出场人物、状态与关系',
  '地点与相关世界设定', '紧邻前情与交接', '长期记忆与保密护栏', '当前正文与本次指令', '可选实体 ID 目录',
];
const plan = { id: 'plan-1', title: '计划标题', goal: '计划目标', outline: '未来开门，尚未发生',
  conflict: '守卫拦路', choice: '交出记忆', consequence: '失去旧名', readerPromise: '钥匙来历',
  readerPayoff: '兑现铜铃', nextHook: '门后有人', canonStatus: 'confirmed',
  constraints: { rules: ['不能提前揭示钥匙来历'], beats: [
    { id: 'b2', orderIndex: 1, summary: '先听雨', emotion: '疑惧转为警觉', wordShare: 'short' },
    { id: 'b1', orderIndex: 0, summary: '再交涉', emotion: '警觉转为决断', wordShare: 'long' },
  ] } };
const character = { id: 'char-1', name: '林眠', aliases: ['领航员'], personality: '谨慎执拗',
  voiceStyle: '说话短促', motivation: '找回母亲', currentState: { injury: '左臂受伤', awake: false },
  lifeStatus: 'alive', canonStatus: 'confirmed' };
const location = { id: 'loc-1', name: '无光遗迹', environment: '石阶积水', atmosphere: '潮声压低',
  accessRule: '须交出记忆', dangerLevel: 0, canonStatus: 'confirmed' };
const chapter = { id: 'ch-1', volumeId: 'vol-1', title: '门前', plannedTitle: '门前原题', goal: '找到入口',
  orderIndex: 0, status: 'writing', summary: '章内定位' };
const volume = { id: 'vol-1', title: '潮起', goal: '寻找王座', summary: '本卷梗概', orderIndex: 0, status: 'planned' };
const scene = { id: 's-2', chapterId: 'ch-1', title: '门前交易', goal: '交换秘密', orderIndex: 1,
  storyTimeLabel: '子夜', povCharacterId: 'char-1', primaryLocationId: 'loc-1', currentPlanId: 'plan-1',
  status: 'planned', canonStatus: 'confirmed' };
const summary = { id: 'ss-1', chapterId: 'ch-1', sceneId: 's-1', summary: '已到遗迹门口',
  keyEvents: ['已听见铜铃'], characterChanges: ['已放下武器'], locationChanges: ['水位上涨'],
  factionChanges: ['守卫换岗'], worldRuleChanges: ['门须记忆开启'], newFacts: ['钥匙会发热'],
  readerVisibleInfo: ['门上刻着旧名'], canonStatus: 'confirmed', stale: true };
const handoff = { id: 'h-1', sceneId: 's-1', nextSceneId: 's-2', readerKnows: ['读者知道记忆代价'],
  actualChanges: ['林眠已受伤'], openQuestions: ['谁在门后'], promisesOpened: ['铜铃承诺'],
  promisesClosed: ['兑现旧约'], nextSceneMust: ['必须解释代价'], riskNotes: ['不能忽略伤口'],
  canonStatus: 'confirmed', stale: true };
const project = { id: 'p', title: '星海遗民', subtitle: '雨夜', logline: '失忆者寻路', premise: '记忆可以交换',
  coreIdea: '身份与代价', mainPlot: '找回旧名', storySeed: '一枚骨钥', eraBackground: '帝国崩溃后',
  summary: '项目简介', worldview: '潮汐带走记忆', writingStyle: '冷静 $& 原文', tone: '压抑', pov: '限知',
  targetLength: 100000, estimatedChapters: 30, wordsPerChapter: 3200, language: '中文', protagonist: '林眠' };

function richContext(): Row {
  return {
    project, genres: [{ name: '科幻', isPrimary: false }], tags: [{ name: '废土' }],
    writingCraft: { stylePreset: 'restrained_cold', antiAiClicheEnabled: true, forbiddenPhrases: ['命中注定'],
      narrativeDirectives: '对白不解释设定', styleExemplars: [{ id: 'ex-1', title: '雨夜样章', excerpt: body, note: '保留留白' }] },
    volume, chapter, chapterPlan: plan, scene, scenePlan: plan,
    related: { povCharacter: character, primaryLocation: location },
    relationships: [{ id: 'r-1', sourceType: 'character', sourceId: 'char-1', sourceName: '林眠',
      targetType: 'location', targetId: 'loc-1', targetName: '无光遗迹', label: '守护', relationType: 'protects',
      description: '不肯毁掉旧门', direction: 'bidirectional', strength: 0, importance: 0, startsAt: '第三夜', endsAt: '天明' }],
    assets: { characters: [character], locations: [location], factions: [{ id: 'f-1', name: '旧帝国残党', ideology: '重建王座' }],
      species: [{ id: 'sp-1', name: '潮汐民', lifespan: '百年' }],
      worldRules: [{ id: 'wr-1', title: '记忆守恒', content: '开门须失去一段记忆。\n代价不可追回。', isHardRule: false, isRevealed: false }],
      worldItems: [{ id: 'wi-1', name: '星图', function: '指向王座' }],
      storyItems: [{ id: 'si-1', name: '骨钥', owner: '林眠' }], abilities: [{ id: 'a-1', name: '潮汐视', cost: '一夜无眠' }] },
    previousSceneSummaries: [summary], previousSceneHandoffs: [handoff], previousHandoff: handoff,
    previousChapterSummaries: [{ id: 'cs-1', summary: '前章已离开港口', canonStatus: 'confirmed', stale: true }],
    continuity: { previousSceneTailText: body, crossChapterHandoff: handoff, earlierVolumeSummaries: [{ title: '旧卷', summary: '前卷已弃船' }] },
    memory: { facts: [{ id: 'm1', title: '伤口', content: '左臂仍在流血', evidence: body, trustState: 'pinned', reason: '同一人物', originChapterOrder: 0 }],
      threads: [{ id: 'm2', title: '旧约', content: '尚欠守门人一个回答', payoffHintChapterOrder: 0, reason: '本章须回收' }],
      secrets: { povKnown: [{ id: 'm3', title: '代价', content: '林眠知道会失忆', readerKnows: false, reason: '亲历' }],
        povUnawareGuard: [{ id: 'm4', title: '幕后者', content: '守门人是兄长', readerKnows: false, reason: 'POV 尚未获知' }] } },
    currentVersion: { id: 'v1', source: 'user', content: body, wordCount: 0, changeSummary: '原版说明' },
    selection: { beforeContext: '选区前\n原句', selectedText: body, afterContext: '选区后\n原句', mode: 'rewrite_selection' },
    request: { mode: 'rewrite', count: 0, targetWordCount: 0, userGuidance: '只改动作', feedback, scope: 'both' },
    userInput: '作者输入\n原文', userGuidance: '顶层指导\n原文',
    adjustmentSource: [{ id: 'draft1', targetType: 'scene_summary', candidate: true, payload: { summary: '编辑过的摘要', evidence: body } }],
    selectedDrafts: [{ id: 'draft2', targetType: 'scene_version', candidate: false, status: 'pending', payload: { content: body }, textPreview: '候选预览' }],
    characterDirectory: [character], locationDirectory: [{ ...location, aliases: ['星门'] }],
    ignoredUnknown: '未知字段不得整包倾倒',
  };
}

test('Q1-2 empty sections disappear while semantic false and zero survive', () => {
  for (const format of [formatWritingContextBrief, formatPlanningContextBrief]) {
    assert.equal(format({}), '');
    assert.equal(format({ project: null, scenePlan: undefined, assets: { characters: [] }, memory: {}, request: {}, selectedDrafts: [] }), '');
    const brief = format({ request: { count: 0 }, assets: { worldRules: [{ title: '软规则', isHardRule: false }] } });
    assert.match(brief, /数量：0/);
    assert.match(brief, /硬规则：false/);
    assert.doesNotMatch(brief, /【分卷与章纲定位】|null|undefined/);
  }
});

test('Q1-2 rich brief keeps nine ordered sections and all author constraints without rewriting source text', () => {
  const context = richContext(), original = structuredClone(context);
  const brief = formatWritingContextBrief(context);
  assert.deepEqual(context, original);
  assert.deepEqual([...brief.matchAll(/【([^】]+)】/g)].map((match) => match[1]), sections);
  for (const source of [
    ...Object.values(project).filter((value) => typeof value === 'string'),
    body, feedback, '对白不解释设定', '雨夜样章', '保留留白', '命中注定',
    '谨慎执拗', '说话短促', '找回母亲', '左臂受伤', '石阶积水', '潮声压低',
    '必须解释代价', '读者知道记忆代价', '不能忽略伤口', '前章已离开港口', '前卷已弃船',
    'POV 尚未获知', '守门人是兄长', '尚欠守门人一个回答', '本章须回收',
    '旧帝国残党', '潮汐民', '记忆守恒', '开门须失去一段记忆。\n代价不可追回。',
    '星图', '骨钥', '潮汐视', '选区前\n原句', '选区后\n原句',
    '作者输入\n原文', '顶层指导\n原文', '编辑过的摘要',
  ]) assert.ok(brief.includes(source), `missing source: ${source}`);
  for (const rule of ANTI_AI_CLICHE_RULES) assert.ok(brief.includes(rule));
  assert.match(brief, /林眠 —\[守护\/protects\]→ 无光遗迹：不肯毁掉旧门/);
  assert.match(brief, /1\. .*先听雨/);
  assert.match(brief, /2\. .*再交涉/);
  assert.ok(brief.indexOf('先听雨') < brief.indexOf('再交涉'), 'input beat order must survive');
  assert.match(brief, /疑惧转为警觉/);
  assert.match(brief, /short/);
  assert.match(brief, /候选草稿，非正史/);
  assert.match(brief, /POV 未知/);
  assert.match(brief, /陈旧来源/);
  assert.match(brief, /计划.*非既成事实/);
  assert.match(brief, /char-1 \| 林眠 \| 领航员/);
  assert.match(brief, /loc-1 \| 无光遗迹 \| 星门/);
  assert.doesNotMatch(brief, /未知字段不得整包倾倒/);
});

test('Q1-2 style keys select official directives and disabled or absent craft invents no rules', () => {
  const cold = formatWritingContextBrief({ writingCraft: { stylePreset: 'restrained_cold', antiAiClicheEnabled: false } });
  const dialogue = formatPlanningContextBrief({ writingCraft: { stylePreset: 'dialogue_driven', antiAiClicheEnabled: false } });
  assert.match(cold, /用准确短句与具体动作呈现冲突/);
  assert.match(dialogue, /以有目的的对白推进冲突/);
  assert.notEqual(cold, dialogue);
  for (const brief of [cold, dialogue, formatPlanningContextBrief({ project }),
    formatWritingContextBrief({ writingCraft: { stylePreset: 'none', antiAiClicheEnabled: false, forbiddenPhrases: [], styleExemplars: [] } })]) {
    for (const rule of ANTI_AI_CLICHE_RULES) assert.ok(!brief.includes(rule));
  }
  assert.equal(formatWritingContextBrief({ writingCraft: { stylePreset: 'unknown', antiAiClicheEnabled: false } }), '');
});

test('Q1-2 null-heavy real-shaped input is materially smaller than pretty JSON with no body truncation', () => {
  const context = { project: { ...project, subtitle: null, summary: null, eraBackground: null },
    scene: { ...scene, title: null, status: null }, scenePlan: { ...plan, constraints: null, choice: null, readerPayoff: null },
    currentVersion: { id: 'v1', content: body, source: null, changeSummary: null },
    previousChapterSummaries: [], previousSceneSummaries: [], previousHandoff: null,
    assets: { characters: [character], locations: [], factions: [], species: [], worldRules: [], abilities: [], storyItems: [], worldItems: [] },
    request: { mode: 'draft', feedback: null, userGuidance: null, targetWordCount: 1000 }, selectedDrafts: [] };
  const brief = formatWritingContextBrief(context), json = JSON.stringify(context, null, 2);
  assert.ok(brief.includes(body));
  assert.ok(brief.length < json.length * 0.75, `brief=${brief.length}, JSON=${json.length}`);
  assert.doesNotMatch(brief, /null|undefined|\[\]/);
  console.log(`Q1-2 compact fixture: brief=${brief.length}, JSON=${json.length}`);
});

// Domain owners are in-memory doubles; the real ContextBuilder pickers and generation pipelines run.
function contractFixture(selectedDrafts?: Row[]) {
  const scopedChapter = { ...chapter, projectId: project.id, deletedAt: null };
  const scopedVolume = { ...volume, projectId: project.id, deletedAt: null };
  const previous = { ...scene, id: 's-1', orderIndex: 0, title: '抵达遗迹' };
  const version = { id: 'v1', content: body, wordCount: 40, source: 'user' };
  const profiles = { scenes: [previous, scene], plans: new Map([['s-1', plan], ['s-2', plan]]),
    versions: new Map([['s-1', version], ['s-2', version]]), summaries: [summary], handoffs: [handoff] };
  const assets = richContext().assets;
  const owner = (key: string) => ({ listForContext: async () => assets[key],
    listSelectedForContext: async (_projectId: string, ids: string[]) => assets[key].filter((row: Row) => ids.includes(row.id)),
    listNameDirectoryForContext: async () => assets[key].map((row: Row) => ({ ...row, name: row.name ?? row.title })),
    findConfirmedForContext: async () => assets[key][0],
    listLatestStatesAsOfChapterForContext: async () => [] });
  const chapters = {
    verifyProjectForChapterContext: async () => structuredClone({ ...project, metadata: { writingCraft: richContext().writingCraft } }),
    listCurrentVersionsForContext: async () => new Map(), listRecentConfirmedSummaries: async () => [summary],
    listPreviousConfirmedSummaries: async () => [summary], getChapter: async () => scopedChapter,
    findChapterContextProfile: async () => ({ chapter: scopedChapter, currentVersion: version, previousChapterSummaries: [summary], currentChapterSummary: summary }),
  };
  const sibling = { id: 'sibling-1', volumeId: 'vol-1', title: '同卷下一章', goal: '继续追问' };
  const other = { id: 'other-plan', volumeId: 'vol-2', title: '其他卷章纲', goal: '第二卷回收旧约' };
  const planning = { listVolumesForContext: async () => [scopedVolume, { id: 'vol-2', projectId: project.id, deletedAt: null, title: '第二卷', goal: '寻找失踪者', orderIndex: 1 }],
    listEarlierVolumeSummariesForContext: async () => [],
    listChapterPlansForContext: async (_projectId: string, options: Row) => [
      { ...plan, volumeId: 'vol-1', chapterId: 'ch-1' }, sibling, ...(options.limit ? [other] : []),
    ],
    findActiveChapterPlan: async () => ({ ...plan, volumeId: 'vol-1', chapterId: 'ch-1' }),
    findActiveVolume: async () => scopedVolume, findChapterPlanForContext: async () => plan,
    findChapterPlanningProfile: async () => ({ volume: scopedVolume, chapterPlan: plan }) };
  const scenes = { getScene: async () => scene, findPlanForContext: async () => plan,
    tailTextForContext: ScenesService.prototype.tailTextForContext,
    findCurrentVersionForContext: async () => version, listChapterSceneProfilesForContext: async () => profiles,
    findNextSceneInChapter: async () => ({ ...scene, id: 's-3', title: '下一场的定位' }) };
  const drafts = { listForContext: async () => selectedDrafts ?? richContext().selectedDrafts,
    getSourceDraftsBatch: async (_projectId: string, ids: string[]) => (selectedDrafts ?? []).filter((draft) => ids.includes(draft.id)) };
  const context = new ContextBuilderService({
    project: { findFirst: async (args: Row) => {
      assert.deepEqual(args, { where: { id: project.id, deletedAt: null }, select: { id: true } });
      return { id: project.id };
    } },
    memoryEntry: { findMany: async (args: Row) => {
      assert.ok(args.where.AND && args.take <= 12);
      assert.deepEqual(args.include.entityLinks.where, { projectId: project.id });
      return [];
    } },
  } as any,
    { getContextTaxonomy: async () => ({ genres: [{ name: '科幻' }], tags: [{ name: '废土' }] }) } as any,
    planning as any, chapters as any, scenes as any, drafts as any,
    ...(['characters', 'locations', 'factions', 'species', 'worldRules', 'worldItems', 'storyItems', 'abilities'].map(owner) as [any, any, any, any, any, any, any, any]),
    { listConfirmedForContextByEntities: async () => richContext().relationships } as any);
  const inputs: Row[] = [];
  const execution = { execute: async (input: Row) => { inputs.push(input); return input; } };
  return { context, inputs, writing: new SceneWritingGenerationService(context, drafts as any, execution as any),
    planning: new PlanningGenerationService(context, drafts as any, execution as any) };
}

const writingEntries = [
  ['chapter_scenes', 'generateChapterScenes', chapterScenesMessages, { chapterId: 'ch-1', count: 2 }, ['existingScenes', 'characterDirectory'], ['抵达遗迹', '已到遗迹门口']],
  ['scene_plan', 'generateScenePlan', scenePlanMessages, { sceneId: 's-2' }, ['chapterScenes', 'scenePlan', 'previousSceneHandoffs'], ['门前交易', '必须解释代价']],
  ['scene_version', 'generateSceneVersion', sceneVersionMessages, { sceneId: 's-2', mode: 'rewrite' }, ['currentVersion', 'scenePlan', 'previousHandoff'], [body, '守卫拦路']],
  ['scene_recap', 'generateSceneRecap', sceneRecapMessages, { sceneId: 's-2' }, ['nextScene', 'nextScenePlan', 'currentVersion'], ['下一场的定位', body]],
  ['chapter_version', 'generateChapterVersion', chapterVersionMessages, { chapterId: 'ch-1', mode: 'rewrite' }, ['scenes', 'currentChapterSummary', 'chapterPlan'], [body, '已到遗迹门口']],
  ['chapter_summary', 'generateChapterSummary', chapterSummaryMessages, { chapterId: 'ch-1' }, ['scenes', 'currentChapterSummary', 'currentVersion'], [body, '水位上涨']],
] as const;
const planningEntries = [
  ['volumes', 'generateVolumes', volumesMessages, { count: 2 }, ['existingVolumes', 'existingChapterPlans'], ['潮起', '寻找王座']],
  ['chapter_plans', 'generateChapterPlans', chapterPlansMessages, { volumeId: 'vol-1', count: 2 }, ['allVolumes', 'existingPlans', 'otherVolumePlans', 'characterDirectory'], ['未来开门，尚未发生', '林眠', '第二卷回收旧约', '寻找失踪者']],
  ['chapter_plan', 'generateChapterPlan', chapterPlanMessages, { planId: 'plan-1' }, ['targetPlan', 'siblingPlans', 'linkedChapter'], ['门前原题', '未来开门，尚未发生', '同卷下一章', '当前目标：false']],
] as const;

for (const [intent, method, messages, dto, fields, sources] of [...writingEntries, ...planningEntries]) {
  test(`Q1-2 real ContextBuilder and generation entry ${intent} preserve purpose data and immutable Prompt identity`, async () => {
    const fixture = contractFixture();
    const service = intent in sceneWritingUserTemplates ? fixture.writing : fixture.planning;
    await (service as any)[method]('p', { ...dto, instruction: '保留铜铃 $& 原句' });
    const input = fixture.inputs[0], user = input.messages[1].content;
    for (const field of fields) assert.ok(field in input.payload, `real payload missing ${field}`);
    for (const source of [...sources, '保留铜铃 $& 原句', '星海遗民']) assert.ok(user.includes(source), `entry ${intent} missing ${source}`);
    assert.match(user, /【项目基调与执笔规范】/);
    assert.match(user, /候选草稿，非正史/);
    assert.deepEqual(input.context.payload, input.payload, 'snapshot stays structured');
    const changed = { ...input.payload, project: { ...project, id: 'p2', writingStyle: '另一个项目风格' },
      writingCraft: { antiAiClicheEnabled: false, stylePreset: 'dialogue_driven' } };
    const second = messages(changed);
    assert.equal(input.messages[0].content, second[0].content);
    assert.notEqual(user, second[1].content);
    assert.ok(second[1].content.includes('另一个项目风格'));
    const rows = new Map<string, Row>();
    const client = { $queryRaw: async () => [],
      promptTemplate: { upsert: async ({ create }: Row) => create },
      promptVersion: { upsert: async ({ where, create }: Row) => {
        if (!rows.has(where.id)) rows.set(where.id, create);
        return rows.get(where.id);
      } } };
    const prompts = new PromptsService({} as any);
    const isWriting = intent in sceneWritingUserTemplates;
    const template = isWriting ? sceneWritingUserTemplates[intent as keyof typeof sceneWritingUserTemplates]
      : planningUserTemplates[intent as keyof typeof planningUserTemplates];
    const getVersion = () => isWriting
      ? prompts.getSceneWritingVersion(intent as any, input.messages[0].content, template, client as any)
      : prompts.getPlanningVersion(intent as any, input.messages[0].content, template, client as any);
    const first = await getVersion();
    const again = isWriting
      ? await prompts.getSceneWritingVersion(intent as any, second[0].content, template, client as any)
      : await prompts.getPlanningVersion(intent as any, second[0].content, template, client as any);
    assert.equal(first, again);
    assert.equal(rows.size, 1);
    assert.equal(first.userPrompt, template);
    assert.ok(!first.systemPrompt.includes('另一个项目风格'));
  });
}

test('Q1-2 chapter summary fallback and candidate plan payloads retain full source evidence', () => {
  const context = { scenes: [{ scene, currentPlan: plan, confirmedSummary: summary, confirmedHandoff: handoff }],
    confirmedSceneSummaries: [summary], currentChapterSummary: summary,
    adjustmentSource: { id: 'draft-a', payload: { volumes: [volume], plans: [plan], scenes: [{ ...scene, outline: body }] } } };
  const brief = formatWritingContextBrief(context);
  for (const source of ['已到遗迹门口', '必须解释代价', '未来开门，尚未发生', body, '寻找王座', '水位上涨']) assert.ok(brief.includes(source));
  assert.match(brief, /候选草稿，非正史/);
  assert.match(brief, /已确认场景摘要/);
});

test('Q1-2 planned Q4 emotionShift and selection offsets retain zero and original anchors', () => {
  const brief = formatWritingContextBrief({
    scenePlan: { goal: '谈判', constraints: { beats: [{ summary: '主动揭伤', emotionShift: '羞惭转为坦然', wordShare: 'medium' }] } },
    selection: { baseVersionId: 'base-v1', startOffset: 0, endOffset: 0, selectedText: '', beforeContext: body, afterContext: '锚点后文', mode: 'continue' },
  });
  for (const source of ['羞惭转为坦然', 'medium', 'base-v1', body, '锚点后文', 'continue']) assert.ok(brief.includes(source));
  assert.match(brief, /起始偏移：0/);
  assert.match(brief, /结束偏移：0/);
  assert.doesNotMatch(brief, /选中文字：/);
});

test('Q1-2 full candidate entity and structured recap payloads retain evidence without promoting canon', () => {
  const brief = formatWritingContextBrief({
    selectedDrafts: [
      { id: 'entity-draft', candidate: true, payload: { ...character, evidence: body, fieldStatus: { voiceStyle: 'uncertain' } } },
      { id: 'recap-draft', payload: { summary: { ...summary, evidence: body }, handoff } },
    ],
  });
  for (const source of ['谨慎执拗', '说话短促', '找回母亲', body, 'uncertain', '必须解释代价', '已到遗迹门口']) assert.ok(brief.includes(source));
  assert.match(brief, /候选草稿，非正史/);
});

test('Q1-2 M3 tail provenance and as-of character state remain visible without future state synthesis', () => {
  const brief = formatWritingContextBrief({
    related: { povCharacter: { ...character, stateAsOfChapter: { chapterId: 'prior-ch', health: '尚未断臂' } } },
    continuity: { previousSceneTailMissing: true,
      previousSceneTailSource: { chapterId: 'prior-ch', sceneId: 'prior-scene', sceneVersionId: 'prior-version', crossChapter: false } },
  });
  for (const source of ['尚未断臂', 'prior-ch', 'prior-scene', 'prior-version']) assert.ok(brief.includes(source));
  assert.match(brief, /前场尾段缺失：true/);
  assert.match(brief, /跨章：false/);
});

test('Q1-2 long body evidence exemplar feedback and quotation keep every character', () => {
  const source = body.repeat(100);
  const brief = formatWritingContextBrief({
    currentVersion: { content: source }, request: { feedback: source },
    writingCraft: { styleExemplars: [{ title: '原文', excerpt: source }] },
    memory: { facts: [{ evidence: source, content: '引文不可改写' }] },
  });
  assert.equal(brief.split(source).length - 1, 4);
  assert.equal(formatPlanningContextBrief({ previousHandoff: '   ', previousChapterSummaries: [null, {}] }), '');
});

for (const entry of [
  { label: 'unregistered names with null IDs', registered: false, edited: false,
    pov: '未建档视角人', place: '未建档新镇' },
  { label: 'registered names with existing IDs', registered: true, edited: false,
    pov: '林眠', place: '无光遗迹' },
  { label: 'author-edited names with existing IDs', registered: true, edited: true,
    pov: '作者改过的视角人 $&', place: '作者改过的地点𠮷' },
]) {
  test(`Q1-2 repair real parsed chapter-scenes candidates retain ${entry.label} during feedback and selection`, async () => {
    const parsed = parseChapterScenesOutput(JSON.stringify({ scenes: [{
      title: '候选拆场', goal: '进入新镇',
      povCharacterId: entry.registered ? 'char-1' : null, povCharacterName: entry.registered ? '林眠' : entry.pov,
      primaryLocationId: entry.registered ? 'loc-1' : null, primaryLocationName: entry.registered ? '无光遗迹' : entry.place,
    }] }), entry.registered ? { characterDirectory: [character], locationDirectory: [location] } : {});
    const editedPayload = structuredClone(parsed.payload) as Row;
    if (entry.edited) Object.assign(editedPayload.scenes[0], { povCharacterName: entry.pov, primaryLocationName: entry.place });
    assert.equal(editedPayload.scenes[0].povCharacterId, entry.registered ? 'char-1' : null);
    assert.equal(editedPayload.scenes[0].primaryLocationId, entry.registered ? 'loc-1' : null);
    const source = { id: 'edited-scenes', projectId: 'p', targetId: 'ch-1', targetType: 'chapter_scenes',
      status: 'pending', deletedAt: null, updatedAt: new Date('2026-12-01'), payload: editedPayload };
    const fixture = contractFixture([source]);
    const keepFeedback = '保留候选里的视角人与地点，只修目标。\n$& 保留原文。';
    await fixture.writing.generateChapterScenes('p', { chapterId: 'ch-1', sourceDraftId: source.id, feedback: keepFeedback });
    await fixture.writing.generateChapterScenes('p', { chapterId: 'ch-1', selectedDraftIds: [source.id], instruction: '保留候选人物和地点' });
    const adjusted = fixture.inputs[0], selected = fixture.inputs[1];
    assert.deepEqual(adjusted.payload.adjustmentSource.payload, editedPayload);
    assert.deepEqual(adjusted.context.payload.adjustmentSource.payload, editedPayload);
    assert.deepEqual(selected.payload.selectedDrafts[0].payload, editedPayload);
    assert.deepEqual(selected.context.payload.selectedDrafts[0].payload, editedPayload);
    assert.ok(adjusted.messages[1].content.includes(keepFeedback));
    for (const input of [adjusted, selected]) {
      const candidates = input.messages[1].content.split('[候选草稿，非正史]').slice(1);
      assert.equal(candidates.length, input === adjusted ? 2 : 1);
      for (const candidateBrief of candidates) {
        assert.ok(candidateBrief.includes(`POV人物名称：${entry.pov}`), `candidate dropped POV name: ${entry.pov}`);
        assert.ok(candidateBrief.includes(`地点名称：${entry.place}`), `candidate dropped location name: ${entry.place}`);
        if (entry.registered) {
          assert.ok(candidateBrief.includes('POV人物ID：char-1'));
          assert.ok(candidateBrief.includes('地点ID：loc-1'));
        } else {
          assert.ok(!candidateBrief.includes('POV人物ID：'));
          assert.ok(!candidateBrief.includes('地点ID：'));
        }
      }
    }
    assert.equal(adjusted.messages[0].content, chapterScenesMessages({})[0].content);
    assert.deepEqual(source.payload, editedPayload, 'candidate remains unchanged and unconfirmed');
    assert.equal(source.status, 'pending');
  });
}
