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
  parseProseWithOptionalSummary,
} from './scene-writing-output';
import {
  chapterScenesMessages,
  chapterSummaryMessages,
  chapterVersionMessages,
  scenePlanMessages,
  sceneRecapMessages,
  sceneVersionMessages,
  sceneWritingPromptVersions,
  sceneWritingUserTemplates,
} from '../prompts/scene-writing.prompts';

const sampleProse = '雨点打在旧码头的铁门上，林砚推开门，听见货栈深处传来脚步声。\n他收起货单，退到墙边，握紧了腰间的短刀。';

test('parseProseWithOptionalSummary trims prose and splits only the first exact summary marker', () => {
  assert.deepEqual(parseProseWithOptionalSummary(` \n${sampleProse}\n<<<CHANGE_SUMMARY>>>\n 强化动作节奏 \n`, '默认说明'), {
    content: sampleProse, changeSummary: '强化动作节奏', wordCount: sampleProse.replace(/\s+/g, '').length,
  });
  const summary = '说明中保留 <<<CHANGE_SUMMARY>>> 字样';
  assert.equal(parseProseWithOptionalSummary(`${sampleProse}<<<CHANGE_SUMMARY>>>${summary}`, '默认说明').changeSummary, summary);
});

test('parseProseWithOptionalSummary defaults missing or empty summaries and preserves non-exact markers', () => {
  for (const suffix of ['', '\n<<<CHANGE_SUMMARY>>>\n \t']) {
    assert.deepEqual(parseProseWithOptionalSummary(`${sampleProse}${suffix}`, '默认说明'), {
      content: sampleProse, changeSummary: '默认说明', wordCount: sampleProse.replace(/\s+/g, '').length,
    });
  }
  const prose = `${sampleProse}\n<<<change_summary>>>\n仍是正文`;
  assert.equal(parseProseWithOptionalSummary(prose, '默认说明').content, prose);
  assert.equal(parseProseWithOptionalSummary(prose, '默认说明').changeSummary, '默认说明');
});

test('parseProseWithOptionalSummary strips whole outer Markdown fences and preserves inner fences', () => {
  for (const language of ['', 'text', 'markdown', 'json']) {
    assert.deepEqual(parseProseWithOptionalSummary(` \n\`\`\`${language}\r\n${sampleProse}\r\n<<<CHANGE_SUMMARY>>>\r\n说明\r\n\`\`\`\n `, '默认说明'), {
      content: sampleProse, changeSummary: '说明', wordCount: sampleProse.replace(/\s+/g, '').length,
    });
  }
  const innerFence = `${sampleProse}\n\`\`\`text\n信上的字还没干。\n\`\`\`\n他把信收进口袋。`;
  assert.equal(parseProseWithOptionalSummary(innerFence, '默认说明').content, innerFence);
});

test('parseProseWithOptionalSummary strips a closing fence longer than the complete opening fence', () => {
  const prose = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉';
  for (const newline of ['\n', '\r\n']) {
    const raw = ` \n\`\`\`text${newline}${prose}${newline}<<<CHANGE_SUMMARY>>>${newline}说明${newline}\`\`\`\`\n `;
    assert.deepEqual(parseProseWithOptionalSummary(raw, '默认说明'), {
      content: prose, changeSummary: '说明', wordCount: 20,
    });
  }
});

test('parseProseWithOptionalSummary preserves an unclosed fence when the closing fence is shorter', () => {
  const prose = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉';
  for (const newline of ['\n', '\r\n']) {
    const raw = `\`\`\`\`text${newline}${prose}${newline}\`\`\``;
    assert.deepEqual(parseProseWithOptionalSummary(` \n${raw}\n `, '默认说明'), {
      content: raw, changeSummary: '默认说明', wordCount: raw.replace(/\s+/g, '').length,
    });
  }
});

test('parseProseWithOptionalSummary validates content alone using existing Chinese/English non-whitespace counting', () => {
  for (const prose of ['', ' \n\t ', '字'.repeat(19), `短文<<<CHANGE_SUMMARY>>>${sampleProse}`]) {
    assert.throws(() => parseProseWithOptionalSummary(prose, '默认说明'), BadRequestException);
  }
  assert.equal(parseProseWithOptionalSummary('字'.repeat(20), '默认说明').wordCount, 20);
  assert.equal(parseProseWithOptionalSummary('a b c d e f g h i j k l m n o p q r s t', '默认说明').wordCount, 20);
  assert.equal(parseProseWithOptionalSummary('继续写下去', '默认说明', 5).wordCount, 5);
  assert.throws(() => parseProseWithOptionalSummary('继续写下', '默认说明', 5), BadRequestException);
});

test('prose parsers no longer decode legacy JSON and accept prose containing braces', () => {
  const legacy = JSON.stringify({ content: sampleProse, changeSummary: '旧 JSON 说明' });
  for (const parse of [parseSceneVersionOutput, parseChapterVersionOutput]) {
    const parsed = parse(legacy, { request: { mode: 'draft' } });
    assert.equal(parsed.payload.content, legacy);
    assert.notEqual(parsed.payload.changeSummary, '旧 JSON 说明');
    const prose = `{信上写着：${sampleProse}}\n他没有回答。`;
    assert.equal(parse(prose, {}).payload.content, prose);
    assert.equal(parse('字'.repeat(20), {}).payload.wordCount, 20);
    assert.throws(() => parse('字'.repeat(19), {}), BadRequestException);
  }
});

test('structured writing tasks still require JSON', () => {
  for (const parse of [parseChapterScenesOutput, parseScenePlanOutput, parseSceneRecapOutput, parseChapterSummaryOutput]) {
    assert.throws(() => parse(sampleProse, {}), BadRequestException);
    assert.throws(() => parse('{"broken":', {}), BadRequestException);
  }
});

test('scene plan and scene prose versions advance for beats while chapter prose and other versions stay fixed', () => {
  assert.deepEqual(sceneWritingPromptVersions, {
    chapter_scenes: 'novel.generateChapterScenes.v1.0.1',
    scene_plan: 'novel.generateScenePlan.v1.1.1',
    scene_version: 'novel.generateSceneVersion.v1.2.1',
    scene_partial_edit: 'novel.partialEditScene.v1.0.1',
    scene_recap: 'novel.summarizeScene.v1.0.0',
    chapter_version: 'novel.generateChapterVersion.v1.1.1',
    chapter_summary: 'novel.summarizeChapter.v1.0.0',
  });
  assert.equal(sceneWritingUserTemplates.scene_version, '{{sceneVersionInput}}');
  assert.equal(sceneWritingUserTemplates.chapter_version, '{{chapterVersionInput}}');
  const context = { project: { writingStyle: '独有风格 $& ${literal}' }, request: { feedback: '独有反馈' } };
  for (const messages of [sceneVersionMessages, chapterVersionMessages]) {
    const [system, user] = messages(context);
    assert.equal(system.content, messages({})[0].content);
    assert.match(system.content, /纯.*正文/);
    assert.match(system.content, /<<<CHANGE_SUMMARY>>>/);
    assert.match(system.content, /自然分段/);
    assert.match(system.content, /标题/);
    assert.match(system.content, /代码块/);
    assert.match(system.content, /作者旁白/);
    assert.doesNotMatch(system.content, /只输出一个 JSON 对象|"content"|"changeSummary"|独有/);
    assert.ok(user.content.includes(context.project.writingStyle));
    assert.ok(user.content.includes(context.request.feedback));
  }
  for (const messages of [chapterScenesMessages, scenePlanMessages, sceneRecapMessages, chapterSummaryMessages]) {
    assert.match(messages({})[0].content, /只输出一个 JSON 对象/);
  }
});

test('scene beat prompt systems stay fixed and ordered author beats appear only in the user brief', () => {
  const context = { scenePlan: { goal: '查账', constraints: { beats: [
    { id: 'a', orderIndex: 0, summary: '独有开门动作 $&', emotionShift: '独有惊疑', wordShare: 'short' },
    { id: 'b', orderIndex: 1, summary: '独有追问动作', wordShare: 'long' },
  ] } } };
  for (const messages of [scenePlanMessages, sceneVersionMessages]) {
    const [system, user] = messages(context);
    assert.equal(system.content, messages({})[0].content);
    assert.doesNotMatch(system.content, /独有/);
    assert.match(user.content, /【本场目标与节拍】/);
    assert.ok(user.content.includes('独有开门动作 $&'));
    assert.ok(user.content.indexOf('独有开门动作') < user.content.indexOf('独有追问动作'));
    assert.match(user.content, /独有惊疑/);
    assert.match(user.content, /short/);
    assert.match(user.content, /long/);
  }
  assert.match(scenePlanMessages({})[0].content, /4[–-]8/);
  assert.match(scenePlanMessages({})[0].content, /最多 12/);
  assert.match(scenePlanMessages({})[0].content, /"beats".*"summary".*"emotionShift".*"wordShare"/);
  assert.match(sceneVersionMessages({})[0].content, /按拍/);
  assert.match(sceneVersionMessages({})[0].content, /不跳拍/);
  assert.match(sceneVersionMessages({})[0].content, /不剧透/);
});

test('scene plan parser preserves metadata and optional beats without inventing empty constraints', () => {
  const context = { request: { userGuidance: '保留反馈 $&' } };
  const raw = { title: ' 雨夜 ', goal: ' 查账 ', conflict: '守卫', beats: [
    { summary: '  开门  ', emotionShift: ' 惊疑 ', wordShare: 'short', orderIndex: 9 },
    { summary: '追问', emotionShift: null, wordShare: 'long' },
  ] };
  const parsed = parseScenePlanOutput(JSON.stringify(raw), context);
  assert.deepEqual(parsed.payload.constraints, { beats: [
    { id: 'beat-1', orderIndex: 0, summary: '开门', emotionShift: '惊疑', wordShare: 'short' },
    { id: 'beat-2', orderIndex: 1, summary: '追问', emotionShift: null, wordShare: 'long' },
  ] });
  assert.equal(parsed.payload.goal, '查账');
  assert.equal(parsed.payload.conflict, '守卫');
  assert.equal(parsed.payload.choice, null);
  assert.equal(parsed.textPreview, '雨夜 · 查账');
  assert.deepEqual(parsed.metadata, { intent: 'scene_plan', schemaVersion: 1, instruction: '保留反馈 $&' });
  assert.equal('constraints' in parseScenePlanOutput('{"goal":"查账"}', {}).payload, false);
  assert.deepEqual(parseScenePlanOutput('{"goal":"查账","beats":[]}', {}).payload.constraints, { beats: [] });
  assert.equal((parseScenePlanOutput(JSON.stringify({ goal: '查账',
    beats: Array.from({ length: 12 }, () => ({ summary: '字'.repeat(200) })) }), {}).payload.constraints as any).beats.length, 12);
  for (const beats of [null, {}, '拍', [null], [{}], [{ summary: ' ' }], [{ summary: false }],
    [{ summary: '字'.repeat(201) }], [{ summary: '拍', wordShare: 'huge' }],
    [{ summary: '拍', emotionShift: {} }], Array.from({ length: 13 }, () => ({ summary: '拍' }))]) {
    assert.throws(() => parseScenePlanOutput(JSON.stringify({ goal: '查账', beats }), {}), BadRequestException);
  }
});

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
    `${prose}\n<<<CHANGE_SUMMARY>>>\n强化雨夜压迫感与动作节奏`,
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
    prose,
    { request: { mode: 'draft' }, currentVersion: { id: 'ver-1', content: '旧稿' } },
  );
  assert.equal((drafted.payload as Record<string, unknown>).basedOnVersionId, null);
  assert.equal((drafted.payload as Record<string, unknown>).changeSummary, 'AI 按场景计划起草正文');

  assert.throws(
    () => parseSceneVersionOutput('太短了', { request: { mode: 'draft' } }),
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
    `${prose}\n<<<CHANGE_SUMMARY>>>\n顺滑第一场与第二场之间的转场节奏`,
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
    prose,
    { request: { mode: 'draft' }, currentVersion: { id: 'ch-ver-2', content: '旧正文' } },
  );
  assert.equal((draft.payload as Record<string, unknown>).basedOnVersionId, null);
  assert.equal((draft.payload as Record<string, unknown>).changeSummary, 'AI 按章纲与场景上下文起草章节正文');

  assert.throws(
    () => parseChapterVersionOutput('太短了不足二十字', { request: { mode: 'transition' } }),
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
import { parseScenePartialEditOutput } from './scene-writing-output';

test('partial prose parser preserves exact original anchors, fences and optional summary with mode thresholds', () => {
  const selection = { mode: 'condense_selection', baseVersionId: 'base', startOffset: 2, endOffset: 10, selectedText: ' 😀 原文\n ' };
  const output = parseScenePartialEditOutput('```text\n雨落灯熄灭\n<<<CHANGE_SUMMARY>>>\n压缩\n```', { selection });
  assert.deepEqual(output.payload, {
    partialEdit: true, mode: selection.mode, baseVersionId: 'base', startOffset: 2, endOffset: 10,
    originalText: selection.selectedText, replacementText: '雨落灯熄灭', changeSummary: '压缩', wordCount: 5,
  });
  assert.equal(output.textPreview, '雨落灯熄灭');
  assert.throws(() => parseScenePartialEditOutput('雨落灯熄', { selection }), /至少需要 5/);
  for (const mode of ['continue', 'rewrite_selection', 'expand_selection']) {
    assert.throws(() => parseScenePartialEditOutput('文'.repeat(19), { selection: { ...selection, mode } }), /至少需要 20/);
    const parsed = parseScenePartialEditOutput(`${'文'.repeat(20)}\n<<<CHANGE_SUMMARY>>>\n`, { selection: { ...selection, mode } });
    assert.equal(parsed.payload.wordCount, 20);
    assert.ok(parsed.payload.changeSummary);
  }
  const json = '{"content":"这不是旧协议回退，完整字符串应作为原文返回而不是取JSON字段"}';
  assert.equal(parseScenePartialEditOutput(json, { selection }).payload.replacementText, json);
});
