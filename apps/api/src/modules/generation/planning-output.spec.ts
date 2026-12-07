import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { parseChapterPlanOutput, parseChapterPlansOutput, parseVolumesOutput } from './planning-output';

test('parseVolumesOutput parses structured volumes and rejects missing title or empty body', () => {
  const result = parseVolumesOutput(
    '```json\n{"volumes":[{"title":"第一卷 雾港暗潮","goal":"揭示港口失踪案背后的走私网","summary":"林砚接手旧案，在封港前查明货轮账目。"},{"title":"第二卷 潮落孤灯","goal":"追查灯塔背后的幕后主使","summary":null}]}\n```',
    { request: { count: 2, userGuidance: '强悬疑节奏' } },
  );

  const payload = result.payload as { volumes: Array<{ title: string; goal: string | null; summary: string | null }> };
  assert.equal(payload.volumes.length, 2);
  assert.equal(payload.volumes[0].title, '第一卷 雾港暗潮');
  assert.equal(payload.volumes[1].summary, null);
  assert.match(result.textPreview, /共规划 2 卷/);
  assert.equal((result.metadata as Record<string, unknown>).actualCount, 2);

  assert.throws(() => parseVolumesOutput('{"volumes":[]}', {}), BadRequestException);
  assert.throws(() => parseVolumesOutput('{"volumes":[{"title":"空卷","goal":"","summary":null}]}', {}), BadRequestException);
  assert.throws(
    () => parseVolumesOutput(JSON.stringify({ volumes: Array.from({ length: 9 }, (_, i) => ({ title: `卷${i}`, goal: '目标' })) }), {}),
    BadRequestException,
  );
});

test('parseChapterPlansOutput normalizes constraints, preserves volumeId, and accepts chapterPlans alias', () => {
  const result = parseChapterPlansOutput(
    JSON.stringify({
      chapterPlans: [
        {
          title: '封港之夜',
          goal: '确认失踪船员的最后行踪',
          outline: '林砚夜访码头酒馆，逼出暗哨线人。',
          pov: '林砚',
          constraints: ['不得提前揭示灯塔守夜人真实身份', '  保持暴雨氛围  '],
        },
        {
          title: '假账风波',
          goal: '拿到真正的货单副本',
          outline: '与账房先生周旋。',
          pov: null,
          constraints: '伏笔：铜钥匙；控制单章节奏',
        },
      ],
    }),
    { request: { volumeId: 'vol-1', count: 2, userGuidance: '先慢后快' } },
  );

  const payload = result.payload as {
    volumeId: string | null;
    plans: Array<{ title: string; pov: string | null; constraints: string[] }>;
  };
  assert.equal(payload.volumeId, 'vol-1');
  assert.equal(payload.plans.length, 2);
  assert.deepEqual(payload.plans[0].constraints, ['不得提前揭示灯塔守夜人真实身份', '保持暴雨氛围']);
  assert.deepEqual(payload.plans[1].constraints, ['伏笔：铜钥匙', '控制单章节奏']);
  assert.match(result.textPreview, /共拆解 2 章计划/);

  assert.throws(() => parseChapterPlansOutput('{"plans":[{"title":"空章","goal":null,"outline":""}]}', {}), BadRequestException);
});

test('parseChapterPlanOutput validates non-empty fields and preserves plan metadata', () => {
  const result = parseChapterPlanOutput(
    JSON.stringify({
      title: '暗哨失联',
      goal: '在巡查封锁前带出线人证词',
      outline: '起：酒馆接头受阻；承：躲进旧船坞；转：发现账本缺页；合：线人留下坐标后失踪。',
      pov: '林砚',
      constraints: ['不能泄露船长已叛变'],
    }),
    { request: { planId: 'plan-1', volumeId: 'vol-1', userGuidance: '补齐转折' } },
  );

  const payload = result.payload as Record<string, unknown>;
  assert.equal(payload.title, '暗哨失联');
  assert.deepEqual(payload.constraints, ['不能泄露船长已叛变']);
  assert.equal((result.metadata as Record<string, unknown>).planId, 'plan-1');

  assert.throws(() => parseChapterPlanOutput('{"title":"","goal":null,"outline":null}', {}), BadRequestException);
});
