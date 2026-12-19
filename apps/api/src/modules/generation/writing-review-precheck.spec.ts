import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { ANTI_AI_CLICHE_PHRASES, ANTI_AI_CLICHE_RULES } from '../prompts/writing-craft.rules';
import {
  locateQuoteInContent,
  runDeterministicWritingPrecheck,
  splitReviewParagraphs,
} from './writing-review-precheck';

test('splitReviewParagraphs preserves exact UTF-16 offsets across LF, CRLF, blank lines and indentation', () => {
  const lf = '第一段雨声急促。\n\n第二段推开木门。\n\n\n第三段灯火未灭。';
  const lfParagraphs = splitReviewParagraphs(lf);
  assert.deepEqual(
    lfParagraphs.map((p) => ({ index: p.index, text: p.text })),
    [
      { index: 0, text: '第一段雨声急促。' },
      { index: 1, text: '第二段推开木门。' },
      { index: 2, text: '第三段灯火未灭。' },
    ],
  );
  for (const p of lfParagraphs) {
    assert.equal(lf.slice(p.startOffset, p.endOffset), p.text);
  }

  const crlf = '  第一段。  \r\n\r\n   \r\n　　第二段落在𠮷字招牌下。\r\n第三段。';
  const crlfParagraphs = splitReviewParagraphs(crlf);
  assert.equal(crlfParagraphs.length, 3);
  assert.deepEqual(crlfParagraphs.map((p) => p.index), [0, 1, 2]);
  assert.deepEqual(crlfParagraphs.map((p) => p.text), ['第一段。', '第二段落在𠮷字招牌下。', '第三段。']);
  for (const p of crlfParagraphs) {
    assert.equal(crlf.slice(p.startOffset, p.endOffset), p.text);
  }

  assert.deepEqual(splitReviewParagraphs(''), []);
  assert.deepEqual(splitReviewParagraphs('  \n\n\r\n\t  '), []);
});

test('locateQuoteInContent aligns exact quotes and trimmed/unquoted fallbacks under LF and CRLF', () => {
  const lf = '雨水打湿石阶。\n\n林眠推开铁门，看见桌上摆着铜铃。';
  const exactLf = locateQuoteInContent(lf, '林眠推开铁门，看见桌上摆着铜铃。');
  assert.ok(exactLf);
  assert.equal(exactLf.paragraphIndex, 1);
  assert.equal(lf.slice(exactLf.startOffset, exactLf.endOffset), '林眠推开铁门，看见桌上摆着铜铃。');

  const crlf = '夜风卷过旧巷。\r\n\r\n他收起信笺，转身离开。\r\n\r\n门轴吱呀作响。';
  const exactCrlf = locateQuoteInContent(crlf, '他收起信笺，转身离开。');
  assert.ok(exactCrlf);
  assert.equal(exactCrlf.paragraphIndex, 1);
  assert.equal(crlf.slice(exactCrlf.startOffset, exactCrlf.endOffset), '他收起信笺，转身离开。');

  for (const wrapped of [
    '  他收起信笺，转身离开。  ',
    '“他收起信笺，转身离开。”',
    '「他收起信笺，转身离开。」',
    '『他收起信笺，转身离开。』',
    '"他收起信笺，转身离开。"',
    ' “ 门轴吱呀作响。 ” ',
  ]) {
    const loc = locateQuoteInContent(crlf, wrapped);
    assert.ok(loc, `expected match for ${wrapped}`);
    const sliced = crlf.slice(loc.startOffset, loc.endOffset);
    assert.ok(sliced === '他收起信笺，转身离开。' || sliced === '门轴吱呀作响。');
    assert.equal(loc.paragraphIndex, sliced === '门轴吱呀作响。' ? 2 : 1);
  }

  assert.equal(locateQuoteInContent(crlf, '完全不存在的台词'), null);
  assert.equal(locateQuoteInContent(crlf, '   '), null);
  assert.equal(locateQuoteInContent(crlf, '“”'), null);
  assert.equal(locateQuoteInContent('', '夜风'), null);
});

test('built-in AI cliche scan flags hits by default and respects antiAiClicheEnabled: false', () => {
  assert.equal(ANTI_AI_CLICHE_RULES.length, 9);
  assert.equal(ANTI_AI_CLICHE_PHRASES.length, 7);

  const content = '夜雨落在屋檐。\r\n\r\n“走吧。”林眠深吸一口气，推开木门。他深吸一口气又退回原地。\r\n\r\n屋内空气仿佛凝固，没人开口。';
  const issues = runDeterministicWritingPrecheck({ content });

  assert.equal(issues.length, 2);
  assert.deepEqual(issues.map((item) => item.id), ['det_cliche_1', 'det_cliche_2']);
  for (const issue of issues) {
    assert.equal(issue.category, 'pacing_cliche');
    assert.equal(issue.severity, 'warning');
    assert.equal(issue.origin, 'deterministic');
    assert.deepEqual(issue.evidenceRef, { sourceType: 'writing_craft', label: '内置去 AI 味红线' });
    assert.equal(typeof issue.startOffset, 'number');
    assert.equal(typeof issue.endOffset, 'number');
    assert.equal(content.slice(issue.startOffset!, issue.endOffset!), issue.quote);
  }
  assert.equal(issues[0].quote, '屋内空气仿佛凝固，没人开口。');
  assert.equal(issues[0].paragraphIndex, 2);
  assert.equal(issues[1].quote, '林眠深吸一口气，推开木门。');
  assert.equal(issues[1].paragraphIndex, 1);
  assert.match(issues[1].reason, /共出现 2 次/);

  const disabled = runDeterministicWritingPrecheck({
    content,
    writingCraft: { antiAiClicheEnabled: false },
  });
  assert.deepEqual(disabled, []);
});

test('custom forbiddenPhrases deduplicate, upgrade to blocker, and prevent duplicate cliche warnings', () => {
  const content = '长夜漫漫，他冷笑一声。\n\n林眠深吸一口气，收起了[铜钥]*。';
  const issues = runDeterministicWritingPrecheck({
    content,
    writingCraft: {
      antiAiClicheEnabled: true,
      forbiddenPhrases: ['  冷笑一声  ', '冷笑一声', '', '   ', '[铜钥]*', '深吸一口气', '未出现词'],
    },
  });

  assert.equal(issues.length, 3);
  assert.deepEqual(issues.map((item) => item.id), ['det_forbidden_1', 'det_forbidden_2', 'det_forbidden_3']);
  for (const issue of issues) {
    assert.equal(issue.category, 'pacing_cliche');
    assert.equal(issue.severity, 'blocker');
    assert.equal(issue.origin, 'deterministic');
    assert.deepEqual(issue.evidenceRef, { sourceType: 'writing_craft', label: '作者自定义禁词表' });
    assert.equal(content.slice(issue.startOffset!, issue.endOffset!), issue.quote);
  }
  assert.equal(issues[0].paragraphIndex, 0);
  assert.equal(issues[1].paragraphIndex, 1);
  assert.equal(issues[2].paragraphIndex, 1);
});

test('word count drift emits suggestion only outside [0.55, 1.65] for integer targetWordCount >= 200', () => {
  const shortContent = '雨落石阶，门轴轻响。\n\n他提灯走入长廊。';
  const shortIssues = runDeterministicWritingPrecheck({ content: shortContent, targetWordCount: 1000 });
  assert.equal(shortIssues.length, 1);
  assert.equal(shortIssues[0].id, 'det_word_count');
  assert.equal(shortIssues[0].category, 'pacing_cliche');
  assert.equal(shortIssues[0].severity, 'suggestion');
  assert.equal(shortIssues[0].origin, 'deterministic');
  assert.equal(shortIssues[0].paragraphIndex, 0);
  assert.equal(shortContent.slice(shortIssues[0].startOffset!, shortIssues[0].endOffset!), shortIssues[0].quote);
  assert.match(shortIssues[0].title, /偏短/);

  const longParagraph = '甲'.repeat(80);
  const longContent = `${'乙'.repeat(300)}\n\n${longParagraph}`;
  const longIssues = runDeterministicWritingPrecheck({ content: longContent, targetWordCount: 200 });
  assert.equal(longIssues.length, 1);
  assert.equal(longIssues[0].id, 'det_word_count');
  assert.equal(longIssues[0].severity, 'suggestion');
  assert.equal(longIssues[0].paragraphIndex, 1);
  assert.equal(Array.from(longIssues[0].quote).length, 60);
  assert.equal(longContent.slice(longIssues[0].startOffset!, longIssues[0].endOffset!), longIssues[0].quote);
  assert.match(longIssues[0].title, /偏长/);

  // Boundary exact values (0.55 * 200 = 110, 1.65 * 200 = 330) must not trigger false positives.
  assert.deepEqual(runDeterministicWritingPrecheck({ content: '文'.repeat(110), targetWordCount: 200 }), []);
  assert.deepEqual(runDeterministicWritingPrecheck({ content: '文'.repeat(330), targetWordCount: 200 }), []);

  // Below 200 or non-integer targetWordCount is ignored.
  assert.deepEqual(runDeterministicWritingPrecheck({ content: shortContent, targetWordCount: 199 }), []);
  assert.deepEqual(runDeterministicWritingPrecheck({ content: shortContent, targetWordCount: 200.5 }), []);
  assert.deepEqual(runDeterministicWritingPrecheck({ content: shortContent, targetWordCount: null }), []);
});

test('clean manuscript returns empty array and extreme input caps at 20 prioritizing forbidden > cliche > wordCount', () => {
  const clean = '晨雾还未散尽，石桥上只剩马蹄踩碎霜花的脆响。\n\n沈砚收紧缰绳，望向城门上方未熄的信号灯。';
  assert.deepEqual(
    runDeterministicWritingPrecheck({
      content: clean,
      writingCraft: { antiAiClicheEnabled: true, forbiddenPhrases: ['禁忌一'] },
    }),
    [],
  );
  assert.deepEqual(runDeterministicWritingPrecheck({ content: '   \n\n  ', targetWordCount: 1000 }), []);

  const forbiddenPhrases = Array.from({ length: 18 }, (_, i) => `禁词${String(i + 1).padStart(2, '0')}`);
  const extreme = `${forbiddenPhrases.join('，')}。\n\n${ANTI_AI_CLICHE_PHRASES.join('，')}。`;
  const capped = runDeterministicWritingPrecheck({
    content: extreme,
    writingCraft: { antiAiClicheEnabled: true, forbiddenPhrases },
    targetWordCount: 5000,
  });

  assert.equal(capped.length, 20);
  assert.equal(capped.slice(0, 18).every((item) => item.severity === 'blocker' && item.id.startsWith('det_forbidden_')), true);
  assert.equal(capped.slice(18, 20).every((item) => item.severity === 'warning' && item.id.startsWith('det_cliche_')), true);
  assert.equal(capped.some((item) => item.id === 'det_word_count'), false);
  for (const item of capped) {
    assert.equal(extreme.slice(item.startOffset!, item.endOffset!), item.quote);
  }
});
