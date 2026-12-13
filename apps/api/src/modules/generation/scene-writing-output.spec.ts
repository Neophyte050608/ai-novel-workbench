import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import {
  parseChapterScenesOutput,
  parseChapterSummaryOutput,
  parseChapterVersionOutput,
  parseScenePlanOutput,
  parseSceneRecapOutput,
  parseSceneVersionOutput,
} from './scene-writing-output';

test('parseChapterScenesOutput resolves valid character/location refs by id and alias while stripping unknown ids', () => {
  const raw = JSON.stringify({
    scenes: [
      {
        title: '雾夜入港',
        goal: '林砚潜入缉私码头核对货单',
        storyTimeLabel: '当晚子时',
        povCharacterId: 'char-1',
        povCharacterName: '错名',
        primaryLocationId: null,
        primaryLocationName: '老码头',
        outline: '避开巡逻队，发现失踪的铁箱编号',
        conflict: '巡夜队长突然换防',
        choice: '冒险抄下编号而非立刻撤离',
        consequence: '被暗哨记住身形',
        readerPromise: '铁箱内到底装着什么',
        readerPayoff: '证实父亲失踪与走私船有关',
        nextHook: '暗哨拉响了港口铜钟',
      },
      {
        title: '灯塔对峙',
        goal: '摆脱追兵并与内线接头',
        povCharacterId: 'hallucinated-id',
        povCharacterName: '阿砚',
        primaryLocationId: 'fake-loc',
        primaryLocationName: '无名礁石',
        outline: '借浓雾绕到旧灯塔下层',
        conflict: '内线怀疑林砚已暴露',
      },
    ],
  });

  const parsed = parseChapterScenesOutput(raw, {
    request: { count: 2, userGuidance: '节奏紧凑' },
    characterDirectory: [{ id: 'char-1', name: '林砚', aliases: ['阿砚'] }],
    locationDirectory: [{ id: 'loc-1', name: '缉私码头', aliases: ['老码头'] }],
  });

  const scenes = (parsed.payload as { scenes: Array<Record<string, unknown>> }).scenes;
  assert.equal(scenes.length, 2);
  assert.equal(scenes[0].povCharacterId, 'char-1');
  assert.equal(scenes[0].povCharacterName, '林砚');
  assert.equal(scenes[0].primaryLocationId, 'loc-1');
  assert.equal(scenes[0].primaryLocationName, '缉私码头');
  assert.equal(scenes[1].povCharacterId, 'char-1');
  assert.equal(scenes[1].povCharacterName, '林砚');
  assert.equal(scenes[1].primaryLocationId, null);
  assert.equal(scenes[1].primaryLocationName, '无名礁石');
  assert.match(parsed.textPreview, /共拆解 2 场/);
  assert.equal((parsed.metadata as Record<string, unknown>).actualCount, 2);
});

test('parseChapterScenesOutput rejects empty arrays, oversized arrays, and scenes missing core beats', () => {
  assert.throws(() => parseChapterScenesOutput('not json', {}), BadRequestException);
  assert.throws(() => parseChapterScenesOutput(JSON.stringify({ scenes: [] }), {}), BadRequestException);
  assert.throws(
    () => parseChapterScenesOutput(JSON.stringify({ scenes: [{ title: '空场景' }] }), {}),
    BadRequestException,
  );
  const nineScenes = Array.from({ length: 9 }, (_, index) => ({ title: `场景${index + 1}`, goal: '推进' }));
  assert.throws(
    () => parseChapterScenesOutput(JSON.stringify({ scenes: nineScenes }), {}),
    BadRequestException,
  );
});

test('parseScenePlanOutput extracts normalized plan fields and requires goal or outline', () => {
  const parsed = parseScenePlanOutput(
    '```json\n{"title":"雨夜潜入计划","goal":"拿到账本","outline":"三段式推进","conflict":"守卫提前归来","nextHook":"门外传来脚步声"}\n```',
    { request: { userGuidance: '加强悬疑感' } },
  );
  const payload = parsed.payload as Record<string, unknown>;
  assert.equal(payload.title, '雨夜潜入计划');
  assert.equal(payload.goal, '拿到账本');
  assert.equal(payload.conflict, '守卫提前归来');
  assert.equal(payload.choice, null);
  assert.match(parsed.textPreview, /雨夜潜入计划/);

  assert.throws(() => parseScenePlanOutput(JSON.stringify({ title: '只有标题' }), {}), BadRequestException);
});

test('parseSceneVersionOutput computes wordCount, preserves polish basedOnVersionId, and rejects short text', () => {
  const prose = '雨点砸在缉私码头的铁皮顶上，发出细密而压抑的声响。林砚伏在栈桥阴影里，指节扣紧腰间短刀，目光死死盯着那只刚被吊下货船的黑色铁箱。';
  const parsed = parseSceneVersionOutput(
    JSON.stringify({ changeSummary: '强化雨夜压迫感与动作节奏', content: prose }),
    {
      request: { mode: 'polish', targetWordCount: 1200, userGuidance: '更克制' },
      currentVersion: { id: 'ver-1', content: '旧稿' },
    },
  );
  const payload = parsed.payload as Record<string, unknown>;
  assert.equal(payload.content, prose);
  assert.equal(payload.changeSummary, '强化雨夜压迫感与动作节奏');
  assert.equal(payload.basedOnVersionId, 'ver-1');
  assert.ok(typeof payload.wordCount === 'number' && payload.wordCount >= 60);

  const drafted = parseSceneVersionOutput(
    JSON.stringify({ content: prose }),
    { request: { mode: 'draft' }, currentVersion: { id: 'ver-1', content: '旧稿' } },
  );
  assert.equal((drafted.payload as Record<string, unknown>).basedOnVersionId, null);
  assert.equal((drafted.payload as Record<string, unknown>).changeSummary, 'AI 按场景计划起草正文');

  assert.throws(
    () => parseSceneVersionOutput(JSON.stringify({ content: '太短了' }), { request: { mode: 'draft' } }),
    BadRequestException,
  );
});

test('parseSceneRecapOutput supports both, summary-only, and handoff-only scopes and binds version/nextScene ids', () => {
  const raw = JSON.stringify({
    summary: {
      summary: '林砚在雨夜潜入码头核对货单，发现失踪的铁箱与父亲旧案有关，但撤离时惊动了暗哨。',
      keyEvents: ['潜入缉私码头', '核对铁箱编号'],
      characterChanges: ['林砚确认走私船内线不可全信'],
      newFacts: ['铁箱编号 047 属于三年前沉没的货轮'],
      readerVisibleInfo: ['铜钟已经拉响'],
    },
    handoff: {
      readerKnows: ['铁箱与父亲失踪案直接相关'],
      actualChanges: ['港口进入戒严状态'],
      openQuestions: ['暗哨是否看清林砚正脸'],
      promisesOpened: ['铁箱内部真正装着什么'],
      promisesClosed: [],
      nextSceneMust: ['正面处理林砚摆脱码头围堵'],
      riskNotes: ['不要提前泄露内线真实姓名'],
    },
  });

  const both = parseSceneRecapOutput(
    raw,
    { currentVersion: { id: 'ver-9' }, nextScene: { id: 'scene-2' }, request: { userGuidance: '重点记录线索' } },
    'both',
  );
  assert.equal(both.length, 2);
  assert.equal((both[0].metadata as Record<string, unknown>).kind, 'scene_summary');
  assert.equal((both[0].payload as Record<string, unknown>).sceneVersionId, 'ver-9');
  assert.deepEqual((both[0].payload as Record<string, unknown>).keyEvents, ['潜入缉私码头', '核对铁箱编号']);
  assert.equal((both[1].metadata as Record<string, unknown>).kind, 'scene_handoff');
  assert.equal((both[1].payload as Record<string, unknown>).sceneVersionId, 'ver-9');
  assert.equal((both[1].payload as Record<string, unknown>).nextSceneId, 'scene-2');
  assert.match(both[1].textPreview, /下场必接：正面处理林砚摆脱码头围堵/);

  const summaryOnly = parseSceneRecapOutput(raw, { currentVersion: { id: 'ver-9' } }, 'summary');
  assert.equal(summaryOnly.length, 1);
  assert.equal((summaryOnly[0].metadata as Record<string, unknown>).kind, 'scene_summary');

  const handoffOnly = parseSceneRecapOutput(raw, { currentVersion: { id: 'ver-9' } }, 'handoff');
  assert.equal(handoffOnly.length, 1);
  assert.equal((handoffOnly[0].metadata as Record<string, unknown>).kind, 'scene_handoff');

  assert.throws(
    () => parseSceneRecapOutput(JSON.stringify({ handoff: { readerKnows: [], nextSceneMust: [] } }), {}, 'handoff'),
    BadRequestException,
  );
});

test('parseChapterVersionOutput handles transition/polish/draft modes, binds basedOnVersionId, and rejects short text', () => {
  const prose = '海雾从码头尽头漫上来，吞没了最后一盏桅灯的余光。林砚合上账本，听见栈桥深处传来沉重脚步声，转身沿着潮湿石阶退入旧货栈的暗门之中。';
  const transition = parseChapterVersionOutput(
    JSON.stringify({ changeSummary: '顺滑第一场与第二场之间的转场节奏', content: prose }),
    {
      request: { mode: 'transition', targetWordCount: 3000, userGuidance: '保留全部剧情事实' },
      currentVersion: { id: 'ch-ver-2', content: '旧装配正文' },
    },
  );
  const payload = transition.payload as Record<string, unknown>;
  assert.equal(payload.content, prose);
  assert.equal(payload.changeSummary, '顺滑第一场与第二场之间的转场节奏');
  assert.equal(payload.basedOnVersionId, 'ch-ver-2');
  assert.ok(typeof payload.wordCount === 'number' && payload.wordCount >= 55);
  assert.equal((transition.metadata as Record<string, unknown>).mode, 'transition');

  const draft = parseChapterVersionOutput(
    JSON.stringify({ content: prose }),
    { request: { mode: 'draft' }, currentVersion: { id: 'ch-ver-2', content: '旧正文' } },
  );
  assert.equal((draft.payload as Record<string, unknown>).basedOnVersionId, null);
  assert.equal((draft.payload as Record<string, unknown>).changeSummary, 'AI 按章纲与场景上下文起草章节正文');

  assert.throws(
    () => parseChapterVersionOutput(JSON.stringify({ content: '太短了不足三十字' }), { request: { mode: 'transition' } }),
    BadRequestException,
  );
});

test('parseChapterSummaryOutput normalizes string arrays and binds chapterVersionId', () => {
  const parsed = parseChapterSummaryOutput(
    JSON.stringify({
      summary: '本章中林砚潜入缉私码头核实铁箱线索，惊动暗哨后撤至旧灯塔与内线对峙，确认港口戒严背后另有黑手。',
      keyEvents: ['潜入缉私码头核对铁箱编号', '撤至旧灯塔与内线对峙'],
      characterChanges: '- 林砚彻底放弃对港口官方巡防队的信任\n- 内线开始怀疑林砚身份',
      newFacts: ['编号 047 铁箱源自三年前沉没的货轮'],
    }),
    { currentVersion: { id: 'ch-ver-5' }, request: { userGuidance: '突出主线变化' } },
  );
  const payload = parsed.payload as Record<string, unknown>;
  assert.equal(payload.chapterVersionId, 'ch-ver-5');
  assert.deepEqual(payload.keyEvents, ['潜入缉私码头核对铁箱编号', '撤至旧灯塔与内线对峙']);
  assert.deepEqual(payload.characterChanges, ['林砚彻底放弃对港口官方巡防队的信任', '内线开始怀疑林砚身份']);
  assert.deepEqual(payload.newFacts, ['编号 047 铁箱源自三年前沉没的货轮']);
  assert.equal((parsed.metadata as Record<string, unknown>).intent, 'chapter_summary');

  assert.throws(
    () => parseChapterSummaryOutput(JSON.stringify({ summary: '   ' }), {}),
    BadRequestException,
  );
});

test('normalizeStringList preserves meaningful leading digits while stripping list prefixes', () => {
  const parsed = parseChapterSummaryOutput(
    JSON.stringify({
      summary: '本章梳理了关键时间线与倒计时约束，确保后续章节时间轴一致。',
      keyEvents: '1. 3天内必须凑齐赎金\n2) 2026年秋抵达港口\n3、100枚金币遗失\n- 50人失踪',
    }),
    {},
  );
  assert.deepEqual((parsed.payload as Record<string, unknown>).keyEvents, [
    '3天内必须凑齐赎金',
    '2026年秋抵达港口',
    '100枚金币遗失',
    '50人失踪',
  ]);
});
