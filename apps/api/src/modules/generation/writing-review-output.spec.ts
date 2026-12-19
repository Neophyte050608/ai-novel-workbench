import assert from 'node:assert/strict';
import test from 'node:test';
import { BadRequestException } from '@nestjs/common';
import type {
  WritingReviewDraftMetadata,
  WritingReviewDraftPayload,
  WritingReviewIssue,
} from '@ai-novel/shared-types';
import { parseWritingReviewOutput } from './writing-review-output';

const SAMPLE_CONTENT = [
  '林眠推开锈蚀的星门，没有付出任何记忆代价，转身便记起了母亲的声音。',
  '',
  '沈川眼中闪过一丝不易察觉的冷意，冷声说：“你早就知道那枚密钥藏在钟楼下吧？”',
  '',
  '林眠在心里默念着密钥藏在钟楼下的真相，却故作镇定地移开目光。',
].join('\n');

function makeContext(overrides: Record<string, unknown> = {}) {
  return {
    targetKind: 'scene',
    chapterId: 'ch-3',
    chapterOrder: 3,
    sceneId: 'sc-2',
    baseVersionId: 'sv-9',
    manuscript: {
      versionId: 'sv-9',
      wordCount: SAMPLE_CONTENT.replace(/\s/g, '').length,
      content: SAMPLE_CONTENT,
      numberedParagraphs: [
        { index: 0, label: '[P1]', text: '林眠推开锈蚀的星门，没有付出任何记忆代价，转身便记起了母亲的声音。' },
        { index: 1, label: '[P2]', text: '沈川眼中闪过一丝不易察觉的冷意，冷声说：“你早就知道那枚密钥藏在钟楼下吧？”' },
        { index: 2, label: '[P3]', text: '林眠在心里默念着密钥藏在钟楼下的真相，却故作镇定地移开目光。' },
      ],
    },
    worldRules: [
      { id: 'rule-1', title: '星门记忆代价', isHardRule: true },
    ],
    characters: [
      { id: 'char-lin', name: '林眠' },
      { id: 'char-shen', name: '沈川' },
    ],
    related: {
      povCharacter: { id: 'char-lin', name: '林眠' },
    },
    relationships: [
      { id: 'rel-1', sourceId: 'char-lin', targetId: 'char-shen' },
    ],
    scenePlan: { id: 'plan-1', title: '夜探星门' },
    previousHandoff: { id: 'handoff-1', nextSceneMust: '必须承接星门代价' },
    memory: {
      facts: [{ id: 'mem-fact-1', title: '母亲早逝' }],
      threads: [{ id: 'mem-thread-1', title: '星门余响' }],
      secrets: {
        povKnown: [{ id: 'mem-known-1', title: '沈川受伤' }],
        povUnawareGuard: [{ id: 'mem-secret-1', title: '密钥藏在钟楼下' }],
      },
    },
    ...overrides,
  };
}

test('parseWritingReviewOutput parses valid JSON, aligns quote offsets, and builds payload + metadata', () => {
  const quote = '没有付出任何记忆代价，转身便记起了母亲的声音';
  const raw = JSON.stringify({
    summary: '发现 1 处硬规则违背',
    issues: [
      {
        category: 'world_rule',
        severity: 'blocker',
        title: '开启星门未付记忆代价',
        quote: `「${quote}」`,
        paragraphIndex: 99, // intentionally wrong; parser must recompute from manuscript
        reason: '违背硬规则“星门记忆代价”',
        evidenceRef: {
          sourceType: 'world_rule',
          sourceId: 'rule-1',
          label: '星门记忆代价',
        },
        suggestion: '补充林眠推门后遗忘某段具体记忆的感官描写',
      },
    ],
  });

  const out = parseWritingReviewOutput(raw, makeContext());
  const payload = out.payload as unknown as WritingReviewDraftPayload;
  const metadata = out.metadata as unknown as WritingReviewDraftMetadata;

  assert.equal(payload.targetKind, 'scene');
  assert.equal(payload.chapterId, 'ch-3');
  assert.equal(payload.sceneId, 'sc-2');
  assert.equal(payload.baseVersionId, 'sv-9');
  assert.equal(payload.summary, '发现 1 处硬规则违背');
  assert.equal(payload.issues.length, 1);

  const issue = payload.issues[0];
  assert.equal(issue.id, 'llm_1');
  assert.equal(issue.origin, 'llm');
  assert.equal(issue.paragraphIndex, 0);
  assert.equal(issue.quote, quote);
  assert.equal(SAMPLE_CONTENT.slice(issue.startOffset!, issue.endOffset!), quote);
  assert.deepEqual(issue.evidenceRef, {
    sourceType: 'world_rule',
    sourceId: 'rule-1',
    label: '星门记忆代价',
  });

  assert.equal(out.textPreview, '审稿发现 1 项问题（致命 1 / 警告 0 / 建议 0）');
  assert.deepEqual(metadata, {
    intent: 'review_writing',
    schemaVersion: 1,
    targetKind: 'scene',
    chapterId: 'ch-3',
    sceneId: 'sc-2',
    baseVersionId: 'sv-9',
    deterministicCount: 0,
    llmCount: 1,
    totalCount: 1,
    itemStatuses: { llm_1: 'open' },
  });
});

test('parseWritingReviewOutput accepts complete outer json code fence and rejects prose-wrapped JSON', () => {
  const fenced = [
    '```json',
    JSON.stringify({ summary: '未发现明显连续性或设定问题', issues: [] }),
    '```',
  ].join('\n');

  const out = parseWritingReviewOutput(fenced, makeContext({ targetKind: 'chapter', sceneId: null }));
  const payload = out.payload as unknown as WritingReviewDraftPayload;
  const metadata = out.metadata as unknown as WritingReviewDraftMetadata;

  assert.equal(payload.targetKind, 'chapter');
  assert.equal(payload.sceneId, null);
  assert.deepEqual(payload.issues, []);
  assert.equal(payload.summary, '未发现明显连续性或设定问题');
  assert.equal(out.textPreview, '审稿通过：未发现明显问题');
  assert.equal(metadata.totalCount, 0);
  assert.deepEqual(metadata.itemStatuses, {});

  assert.throws(
    () => parseWritingReviewOutput('以下是审稿结果：\n{"summary":"ok","issues":[]}', makeContext()),
    BadRequestException,
  );
  assert.throws(
    () => parseWritingReviewOutput('````json\n{"summary":"ok","issues":[]}\n```', makeContext()),
    BadRequestException,
  );
});

test('parseWritingReviewOutput drops hallucinated hard errors without valid evidence and downgrades unlocated grounded blockers', () => {
  const raw = JSON.stringify({
    summary: '发现 3 处连续性问题',
    issues: [
      {
        category: 'pov_leak',
        severity: 'blocker',
        title: '幻觉泄密：正文根本没有这句',
        quote: '林眠大声宣布钟楼下埋着黄金',
        reason: '无中生有且编造记忆 ID',
        evidenceRef: {
          sourceType: 'memory_record',
          sourceId: 'mem-fabricated-999',
          label: '不存在的记忆',
        },
        suggestion: '删除此句',
      },
      {
        category: 'canon_conflict',
        severity: 'blocker',
        title: '幻觉冲突且无依据',
        quote: '林眠骑马离开了海港',
        reason: '缺少依据',
        evidenceRef: null,
        suggestion: '修正',
      },
      {
        category: 'world_rule',
        severity: 'blocker',
        title: '改写过的引文但引用了真实硬规则 ID',
        quote: '林眠开星门毫无代价',
        reason: '违背星门记忆代价',
        evidenceRef: {
          sourceType: 'world_rule',
          sourceId: 'rule-1',
          label: '星门记忆代价',
        },
        suggestion: '补充代价描写',
      },
    ],
  });

  const out = parseWritingReviewOutput(raw, makeContext());
  const payload = out.payload as unknown as WritingReviewDraftPayload;

  assert.equal(payload.issues.length, 1);
  const kept = payload.issues[0];
  assert.equal(kept.id, 'llm_1');
  assert.equal(kept.category, 'world_rule');
  assert.equal(kept.severity, 'warning');
  assert.equal(kept.paragraphIndex, null);
  assert.equal(kept.startOffset, null);
  assert.equal(kept.endOffset, null);
  assert.deepEqual(kept.evidenceRef, {
    sourceType: 'world_rule',
    sourceId: 'rule-1',
    label: '星门记忆代价',
  });
  assert.equal(out.textPreview, '审稿发现 1 项问题（致命 0 / 警告 1 / 建议 0）');
});

test('parseWritingReviewOutput strips invalid or cross-typed sourceId on located issues', () => {
  const quote = '林眠在心里默念着密钥藏在钟楼下的真相';
  const raw = JSON.stringify({
    summary: '发现 2 处问题',
    issues: [
      {
        category: 'pov_leak',
        severity: 'blocker',
        title: 'POV 泄密但模型误填了 world_rule 类型',
        quote,
        reason: '林眠不该知道密钥位置',
        evidenceRef: {
          sourceType: 'world_rule',
          sourceId: 'mem-secret-1', // wrong sourceType for this ID
          label: '密钥藏在钟楼下',
        },
        suggestion: '改为林眠对钟楼毫无头绪的描写',
      },
      {
        category: 'ooc',
        severity: 'warning',
        title: '角色语气偏离',
        quote: '却故作镇定地移开目光',
        reason: '人物档案设定为直率性格',
        evidenceRef: {
          sourceType: 'character',
          sourceId: 'char-nonexistent',
          label: '林眠档案',
        },
        suggestion: '调整神态反应',
      },
    ],
  });

  const out = parseWritingReviewOutput(raw, makeContext());
  const payload = out.payload as unknown as WritingReviewDraftPayload;

  assert.equal(payload.issues.length, 2);
  assert.deepEqual(payload.issues[0].evidenceRef, {
    sourceType: 'world_rule',
    label: '密钥藏在钟楼下',
  });
  assert.equal('sourceId' in payload.issues[0].evidenceRef!, false);
  assert.deepEqual(payload.issues[1].evidenceRef, {
    sourceType: 'character',
    label: '林眠档案',
  });
  assert.equal('sourceId' in payload.issues[1].evidenceRef!, false);
});

test('parseWritingReviewOutput deduplicates overlapping pacing_cliche in favor of deterministic prechecks and sorts by severity, origin, and position', () => {
  const clicheQuote = '沈川眼中闪过一丝不易察觉的冷意';
  const clicheStart = SAMPLE_CONTENT.indexOf(clicheQuote);
  const clicheEnd = clicheStart + clicheQuote.length;

  const deterministicIssues: WritingReviewIssue[] = [
    {
      id: 'det_cliche_1',
      category: 'pacing_cliche',
      severity: 'warning',
      title: '命中常见 AI 套话「眼中闪过一丝不易察觉的」',
      quote: clicheQuote,
      paragraphIndex: 1,
      startOffset: clicheStart,
      endOffset: clicheEnd,
      reason: '内置去 AI 味红线',
      evidenceRef: { sourceType: 'writing_craft', label: '内置去 AI 味红线' },
      suggestion: '改用具体动作',
      origin: 'deterministic',
    },
    {
      id: 'det_forbidden_1',
      category: 'pacing_cliche',
      severity: 'blocker',
      title: '命中自定义禁词「冷声说」',
      quote: '冷声说',
      paragraphIndex: 1,
      startOffset: SAMPLE_CONTENT.indexOf('冷声说'),
      endOffset: SAMPLE_CONTENT.indexOf('冷声说') + 3,
      reason: '作者自定义禁词',
      evidenceRef: { sourceType: 'writing_craft', label: '作者自定义禁词表' },
      suggestion: '删除禁词',
      origin: 'deterministic',
    },
  ];

  const raw = JSON.stringify({
    summary: '综合发现多处问题',
    issues: [
      {
        category: 'pacing_cliche',
        severity: 'warning',
        title: '重复的 AI 套话提示（应被去重）',
        quote: '眼中闪过一丝不易察觉的冷意',
        reason: '套话描写',
        evidenceRef: { sourceType: 'writing_craft', label: '文风规范' },
        suggestion: '删去套话',
      },
      {
        category: 'ooc',
        severity: 'suggestion',
        title: '建议优化第三段神态',
        quote: '却故作镇定地移开目光',
        reason: '略显平淡',
        evidenceRef: { sourceType: 'character', sourceId: 'char-lin', label: '林眠' },
        suggestion: '补充手部动作',
      },
      {
        category: 'pov_leak',
        severity: 'blocker',
        title: 'POV 秘密泄密',
        quote: '林眠在心里默念着密钥藏在钟楼下的真相',
        reason: '林眠此时不应知道密钥位置',
        evidenceRef: { sourceType: 'memory_record', sourceId: 'mem-secret-1', label: '密钥藏在钟楼下' },
        suggestion: '删除内心独白中的密钥位置信息',
      },
      {
        category: 'world_rule',
        severity: 'blocker',
        title: '硬规则违背',
        quote: '没有付出任何记忆代价',
        reason: '开星门必付记忆代价',
        evidenceRef: { sourceType: 'world_rule', sourceId: 'rule-1', label: '星门记忆代价' },
        suggestion: '补写记忆丧失',
      },
    ],
  });

  const out = parseWritingReviewOutput(raw, makeContext(), deterministicIssues);
  const payload = out.payload as unknown as WritingReviewDraftPayload;
  const metadata = out.metadata as unknown as WritingReviewDraftMetadata;

  // Overlapping LLM pacing_cliche must be dropped; 2 deterministic + 3 LLM = 5
  assert.equal(payload.issues.length, 5);
  assert.deepEqual(
    payload.issues.map((i) => `${i.id}:${i.origin}:${i.severity}:p${i.paragraphIndex}`),
    [
      'det_forbidden_1:deterministic:blocker:p1',
      'llm_1:llm:blocker:p0',
      'llm_2:llm:blocker:p2',
      'det_cliche_1:deterministic:warning:p1',
      'llm_3:llm:suggestion:p2',
    ],
  );
  assert.equal(out.textPreview, '审稿发现 5 项问题（致命 3 / 警告 1 / 建议 1）');
  assert.equal(metadata.deterministicCount, 2);
  assert.equal(metadata.llmCount, 3);
  assert.equal(metadata.totalCount, 5);
  assert.deepEqual(metadata.itemStatuses, {
    det_forbidden_1: 'open',
    llm_1: 'open',
    llm_2: 'open',
    det_cliche_1: 'open',
    llm_3: 'open',
  });
});

test('parseWritingReviewOutput validates required issue fields and rejects invalid categories or severities', () => {
  assert.throws(
    () =>
      parseWritingReviewOutput(
        JSON.stringify({
          summary: 'bad',
          issues: [
            {
              category: 'unknown_cat',
              severity: 'warning',
              title: 't',
              quote: '林眠',
              reason: 'r',
              suggestion: 's',
            },
          ],
        }),
        makeContext(),
      ),
    BadRequestException,
  );

  assert.throws(
    () =>
      parseWritingReviewOutput(
        JSON.stringify({
          summary: 'bad',
          issues: [
            {
              category: 'ooc',
              severity: 'critical',
              title: 't',
              quote: '林眠',
              reason: 'r',
              suggestion: 's',
            },
          ],
        }),
        makeContext(),
      ),
    BadRequestException,
  );
});
