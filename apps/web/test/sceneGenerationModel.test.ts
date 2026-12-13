import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  chapterScenesPreviewGroups,
  chapterSummaryPreviewGroups,
  chapterVersionPreviewGroups,
  countProseWords,
  scenePlanPreviewGroups,
  sceneRecapPreviewGroups,
  sceneVersionPreviewGroups,
} from '../src/features/chapters/sceneGenerationModel';

const marker = '<<<CHANGE_SUMMARY>>>';
const previews = [
  { name: 'scene', preview: sceneVersionPreviewGroups, title: '场景正文草案', contentLabel: '正文' },
  { name: 'chapter', preview: chapterVersionPreviewGroups, title: '章节正文草案', contentLabel: '章节正文' },
] as const;

for (const { name, preview, title, contentLabel } of previews) {
  function expected(content: string, count: number, summary = '') {
    const fields = [
      ...(summary ? [{ label: '版本说明', value: summary }] : []),
      ...(content ? [{ label: `${contentLabel}草稿（已生成约 ${count} 字）`, value: content }] : []),
    ];
    return fields.length ? [{ title, fields }] : [];
  }

  test(`${name} preview displays every accumulated character from prose through marker and summary`, () => {
    const prose = '雨落。门开。', summary = '调整节奏。';
    for (let length = 0; length <= prose.length; length++) {
      assert.deepEqual(preview(prose.slice(0, length)), expected(prose.slice(0, length), length));
    }
    for (let length = 1; length <= marker.length; length++) {
      assert.deepEqual(preview(`${prose}\n${marker.slice(0, length)}`), expected(prose, 6), `marker prefix ${length}`);
    }
    for (let length = 0; length <= summary.length; length++) {
      assert.deepEqual(preview(`${prose}\n${marker}\n${summary.slice(0, length)}`), expected(prose, 6, summary.slice(0, length)));
    }
  });

  test(`${name} preview handles arbitrary SSE boundaries including CHANGE_`, () => {
    let accumulated = '';
    for (const chunk of ['雨', '落。门', '开。\n<', '<<CHANGE_', 'SUM', 'MARY>', '>', '>\n', '调整', '节奏。']) {
      accumulated += chunk;
      const summary = accumulated.endsWith('调整节奏。') ? '调整节奏。' : accumulated.endsWith('调整') ? '调整' : '';
      const prose = accumulated.startsWith('雨落。门开。') ? '雨落。门开。' : accumulated;
      assert.deepEqual(preview(accumulated), expected(prose, prose.length, summary), chunk);
    }
  });

  test(`${name} preview only splits the first complete case-sensitive marker`, () => {
    assert.deepEqual(preview(`雨落。${marker}调整。${marker}保留。`), expected('雨落。', 3, `调整。${marker}保留。`));
    assert.deepEqual(preview(`雨落。${marker}说明<<<CHANGE_`), expected('雨落。', 3, '说明<<<CHANGE_'));
    assert.deepEqual(preview('雨落。<<<change_summary>>>'), expected('雨落。<<<change_summary>>>', 23));
  });

  test(`${name} preview preserves non-marker angle brackets and restores a diverging prefix`, () => {
    for (const prose of ['门<窗', '门<<窗', '门<<<窗', '门<CHANGE_', '门<<CHANGE_', '门<<<CHANGE_X', '门<<<CHANGE_SUMMARY>>X', '门<<<CHANGE_SUMMARy', '<门>']) {
      assert.deepEqual(preview(prose), expected(prose, prose.length), prose);
    }
    assert.deepEqual(preview('雨<<<CHANGE_'), expected('雨', 1));
    assert.deepEqual(preview('雨<<<CHANGE_X'), expected('雨<<<CHANGE_X', 12));
    assert.deepEqual(preview('雨<'), expected('雨', 1));
    assert.deepEqual(preview('雨<窗'), expected('雨<窗', 3));
  });

  test(`${name} preview retains braces, quotes, escapes and JSON-looking prose without decoding`, () => {
    const prose = String.raw`他说：“{门}” "open" \n \u4e00。`;
    assert.deepEqual(preview(prose), expected(prose, 23));
    const oldJson = String.raw`{"content":"雨\n落。","changeSummary":"旧说明"}`;
    assert.deepEqual(preview(oldJson), expected(oldJson, 41));
  });

  test(`${name} preview counts only trimmed prose including CRLF and mixed-language whitespace`, () => {
    const prose = '雨 落。\r\nopen door';
    assert.equal(countProseWords(prose), 11);
    assert.deepEqual(preview(` \r\n${prose}\r\n${marker}\r\n 调整 。 \r\n`), expected(prose, 11, '调整 。'));
    assert.deepEqual(preview('  雨落。\r\n门开。  '), expected('雨落。\r\n门开。', 6));
  });

  test(`${name} preview omits empty summaries and empty or whitespace-only input`, () => {
    for (const text of ['', ' ', '\r\n\t', marker, ` \r\n${marker}\r\n\t`, '<<<CHANGE_']) {
      assert.deepEqual(preview(text), [], JSON.stringify(text));
    }
    assert.deepEqual(preview(`雨落。${marker}`), expected('雨落。', 3));
    assert.deepEqual(preview(`雨落。${marker}\r\n\t`), expected('雨落。', 3));
    assert.deepEqual(preview(`${marker}说明。`), expected('', 0, '说明。'));
  });

  test(`${name} preview strips only a matching whole outer fence and preserves internal fences`, () => {
    assert.deepEqual(preview(` \r\n\`\`\`text\r\n雨落。\r\n门开。\r\n${marker}\r\n调整节奏。\r\n\`\`\` \r\n`), expected('雨落。\r\n门开。', 6, '调整节奏。'));
    assert.deepEqual(preview('````\n雨落。\n````'), expected('雨落。', 3));
    const internal = '雨落。\n```text\n{门}\n```\n门开。';
    assert.deepEqual(preview(internal), expected(internal, 19));
    assert.deepEqual(preview(`\`\`\`text\n${internal}\n\`\`\``), expected(internal, 19));
    const blockThenProse = '```text\n{门}\n```\n雨落。';
    assert.deepEqual(preview(blockThenProse), expected(blockThenProse, 16));
    const mismatched = '````text\n雨落。\n```';
    assert.deepEqual(preview(mismatched), expected(mismatched, 14));
  });

  test(`${name} preview accepts a longer closing fence and never consumes opening backticks as a language label`, () => {
    assert.deepEqual(preview('```text\n雨落。\n````'), expected('雨落。', 3));
    assert.deepEqual(preview(`\`\`\`text\r\n雨落。\r\n${marker}\r\n说明。\r\n\`\`\`\``), expected('雨落。', 3, '说明。'));
    const invalidHeader = '```te`xt\n雨落。\n```';
    assert.deepEqual(preview(invalidHeader), expected(invalidHeader, 14));
    const nested = '```text\n雨落。\n```';
    assert.deepEqual(preview(`\`\`\`\`text\n${nested}\n\`\`\`\``), expected(nested, 13));
  });

  test(`${name} preview keeps prose visible while an outer fence, marker and closing fence stream character by character`, () => {
    const opening = '```text\r\n', prose = '雨落。门开。', summary = '调整节奏。';
    for (let length = 0; length <= opening.length; length++) {
      assert.deepEqual(preview(opening.slice(0, length)), [], `opening prefix ${length}`);
    }
    for (let length = 1; length <= prose.length; length++) {
      assert.deepEqual(preview(opening + prose.slice(0, length)), expected(prose.slice(0, length), length));
    }
    for (let length = 1; length <= marker.length; length++) {
      assert.deepEqual(preview(`${opening}${prose}\r\n${marker.slice(0, length)}`), expected(prose, 6));
    }
    for (let length = 0; length <= summary.length; length++) {
      assert.deepEqual(preview(`${opening}${prose}\r\n${marker}\r\n${summary.slice(0, length)}`), expected(prose, 6, summary.slice(0, length)));
    }
    for (let length = 0; length <= 3; length++) {
      assert.deepEqual(preview(`${opening}${prose}\r\n${marker}\r\n${summary}\r\n${'`'.repeat(length)}`), expected(prose, 6, summary));
      assert.deepEqual(preview(`${opening}${prose}\r\n${'`'.repeat(length)}`), expected(prose, 6));
    }
  });
}

test('structured scene plans, chapter scenes, recap and chapter summaries still parse partial JSON', () => {
  assert.deepEqual(scenePlanPreviewGroups('{"title":"夜雨","goal":"推门","outline":"看清屋内'), [{
    title: '夜雨', fields: [
      { label: '计划标题', value: '夜雨' }, { label: '场景目标', value: '推门' }, { label: '展开大纲', value: '看清屋内' },
    ],
  }]);
  assert.deepEqual(chapterScenesPreviewGroups('{"scenes":[{"title":"推门","goal":"进屋","outline":"听见脚步'), [{
    title: '第 1 场 · 推门', fields: [{ label: '场景目标', value: '进屋' }, { label: '大纲', value: '听见脚步' }],
  }]);
  assert.deepEqual(sceneRecapPreviewGroups('{"summary":{"summary":"进屋","keyEvents":["推门"]},"handoff":{"nextSceneMust":["应对脚步"],"riskNotes":["别暴露'), [
    { title: '场景摘要草案（draft）', fields: [{ label: '场景摘要', value: '进屋' }, { label: '关键事件', value: '· 推门' }] },
    { title: '场景交接草案（draft）', fields: [{ label: '下一场必须接住', value: '· 应对脚步' }, { label: '下场衔接风险提醒', value: '· 别暴露' }] },
  ]);
  assert.deepEqual(chapterSummaryPreviewGroups('{"summary":"雨夜进屋","keyEvents":["推门"],"newFacts":["屋里有人'), [{
    title: '章节摘要草案（draft）', fields: [
      { label: '章节摘要', value: '雨夜进屋' }, { label: '关键事件', value: '· 推门' }, { label: '本章新增事实', value: '· 屋里有人' },
    ],
  }]);
  for (const preview of [scenePlanPreviewGroups, chapterScenesPreviewGroups, sceneRecapPreviewGroups, chapterSummaryPreviewGroups]) {
    assert.deepEqual(preview(`雨落。${marker}说明。`), []);
  }
});
