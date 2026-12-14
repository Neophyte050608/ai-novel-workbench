import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { PlanningService } from './planning.service';

test('MEM-1.2 earlier summaries respect the real volume boundary, lifecycle and project', async () => {
  const rows = [
    { id: 'b', projectId: 'p', orderIndex: 0, title: '第一卷乙', summary: '  原文\n完整保留  ', status: null, deletedAt: null },
    { id: 'a', projectId: 'p', orderIndex: 0, title: '第一卷甲', summary: '甲', status: 'confirmed', deletedAt: null },
    { id: 'current', projectId: 'p', orderIndex: 1, title: '第二卷', summary: '当前', status: null, deletedAt: null },
    { id: 'future', projectId: 'p', orderIndex: 2, title: '第三卷', summary: '未来', status: null, deletedAt: null },
    ...[
      { id: 'blank', summary: ' \n\t ' }, { id: 'empty', summary: '' }, { id: 'null', summary: null },
      { id: 'archived', status: 'archived' }, { id: 'deleted', deletedAt: new Date() }, { id: 'foreign', projectId: 'foreign' },
    ].map((changes) => ({ projectId: 'p', orderIndex: 0, title: '排除', summary: '排除', status: null, deletedAt: null, ...changes })),
  ];
  let queries = 0;
  const matches = (row: Record<string, any>, where: Record<string, any>): boolean =>
    Object.entries(where).every(([key, value]) => {
      if (key === 'OR') return value.some((part: Record<string, any>) => matches(row, part));
      if (value && typeof value === 'object') {
        if ('lt' in value) return row[key] < value.lt;
        if ('not' in value) return row[key] !== null && row[key] !== value.not;
      }
      return row[key] === value;
    });
  const service = new PlanningService({ volume: { findMany: async (args: Record<string, any>) => {
    queries++;
    assert.deepEqual(args.select, { id: true, orderIndex: true, title: true, summary: true });
    assert.deepEqual(args.orderBy, [{ orderIndex: 'asc' }, { id: 'asc' }]);
    return rows.filter((row) => matches(row, args.where))
      .sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id))
      .map(({ id, orderIndex, title, summary }) => ({ id, orderIndex, title, summary }));
  } } } as any);
  assert.deepEqual(await service.listEarlierVolumeSummariesForContext('p', 1), rows.slice(0, 2).reverse()
    .map(({ id, orderIndex, title, summary }) => ({ id, orderIndex, title, summary })));
  assert.equal(queries, 1);
  for (const order of [undefined, null, 0]) assert.deepEqual(await service.listEarlierVolumeSummariesForContext('p', order), []);
  assert.equal(queries, 1, 'unknown boundary and first volume perform zero reads');
  for (const order of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(() => service.listEarlierVolumeSummariesForContext('p', order), BadRequestException);
  }
  assert.equal(queries, 1);
});
