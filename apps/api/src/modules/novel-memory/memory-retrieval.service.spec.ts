import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { MemoryEntry, MemoryEntityLink } from '@prisma/client';
import type { EntityDirectoryEntry } from '../../common/context/entity-mention-matcher';
import { MemoryRetrievalService, type RetrieveForWritingInput } from './memory-retrieval.service';

type Row = Record<string, any>;
const directory: EntityDirectoryEntry[] = [
  { entityType: 'character', id: 'hero', name: '林青', aliases: ['青衣客'] },
  { entityType: 'character', id: 'villain', name: '夜王' },
  { entityType: 'location', id: 'port', name: '古港', aliases: ['旧码头'] },
];
const base: RetrieveForWritingInput = {
  projectId: 'p', currentChapterOrder: 100, scanTexts: [], entityDirectory: directory,
};

function memory(id: string, patch: Partial<MemoryEntry> = {}): MemoryEntry {
  return {
    id, projectId: 'p', type: 'fact', title: `标题-${id}`, content: `正文-${id}`,
    status: 'active', trustState: 'confirmed', importance: 3, readerKnows: null,
    originChapterId: null, originSceneId: null, originChapterOrder: null, lastChapterId: null,
    payoffHintChapterOrder: null, evidenceSummary: null, supersededById: null,
    sourceType: 'manual', sourceId: null, metadata: null, deletedAt: null,
    createdAt: new Date(0), updatedAt: new Date(0), ...patch,
  };
}
function link(memoryEntryId: string, entityId = 'hero', role: 'about' | 'knows' = 'about',
  entityType = 'character', projectId = 'p'): MemoryEntityLink {
  return { id: `${memoryEntryId}-${entityType}-${entityId}-${role}`, projectId, memoryEntryId,
    entityType, entityId, role, createdAt: new Date(0), updatedAt: new Date(0) };
}

/** A strict Prisma boundary double: scope, relation predicates, ordering, projection and take
 * are executed over unfiltered rows. Unsupported query shapes fail instead of silently passing. */
function fixture(entries: MemoryEntry[] = [], links: MemoryEntityLink[] = [], projectActive = true) {
  const calls: Array<{ model: string; args: Row }> = [];
  const rows = structuredClone(entries);
  const relations = structuredClone(links);
  function matches(row: Row, where: Row = {}): boolean {
    return Object.entries(where).every(([key, value]) => {
      if (key === 'AND' || key === 'OR' || key === 'NOT') {
        const parts = Array.isArray(value) ? value : [value];
        if (key === 'AND') return parts.every(part => matches(row, part));
        if (key === 'OR') return parts.some(part => matches(row, part));
        return parts.every(part => !matches(row, part));
      }
      if (key === 'entityLinks') {
        assert.deepEqual(Object.keys(value), ['some']);
        return relations.some(item => item.memoryEntryId === row.id && matches(item, value.some));
      }
      assert.ok(Object.hasOwn(row, key), `unknown where field ${key}`);
      if (value !== null && typeof value === 'object') {
        return Object.entries(value).every(([op, operand]: [string, any]) => {
          if (op === 'in') return operand.includes(row[key]);
          if (op === 'notIn') return !operand.includes(row[key]);
          if (op === 'equals') return row[key] === operand;
          if (op === 'not') return row[key] !== operand;
          if (op === 'lte') return row[key] !== null && row[key] <= operand;
          assert.fail(`unsupported predicate ${op}`);
        });
      }
      return row[key] === value;
    });
  }
  function select(row: Row, projection: Row) {
    return Object.fromEntries(Object.entries(projection).map(([key, enabled]) => {
      assert.equal(enabled, true, `unsupported projection ${key}`);
      assert.ok(Object.hasOwn(row, key), `unknown select field ${key}`);
      return [key, row[key]];
    }));
  }
  function order(found: MemoryEntry[], orderBy: Row[]) {
    return [...found].sort((a: Row, b: Row) => {
      for (const clause of orderBy) {
        for (const [key, direction] of Object.entries(clause)) {
          assert.ok(Object.hasOwn(a, key), `unknown order field ${key}`);
          if (a[key] === b[key]) continue;
          const options = typeof direction === 'object' ? direction as Row : { sort: direction };
          assert.ok(options.sort === 'asc' || options.sort === 'desc');
          if (a[key] === null || b[key] === null) {
            assert.equal(options.nulls, 'last');
            return a[key] === null ? 1 : -1;
          }
          return (a[key] < b[key] ? -1 : 1) * (options.sort === 'asc' ? 1 : -1);
        }
      }
      return 0;
    });
  }
  const prisma = {
    project: { findFirst: async (args: Row) => {
      calls.push({ model: 'project', args: structuredClone(args) });
      assert.deepEqual(args, { where: { id: 'p', deletedAt: null }, select: { id: true } });
      return projectActive ? { id: 'p' } : null;
    } },
    memoryEntry: { findMany: async (args: Row) => {
      calls.push({ model: 'memoryEntry', args: structuredClone(args) });
      assert.ok(Number.isInteger(args.take) && args.take > 0 && args.take <= 12, 'bounded candidate reads');
      assert.ok(args.orderBy && args.where, 'scope and stable order must be pushed to Prisma');
      assert.deepEqual(Object.keys(args.include ?? {}), ['entityLinks']);
      const inclusion = args.include.entityLinks;
      assert.deepEqual(inclusion.where, { projectId: 'p' }, 'included links are project scoped');
      assert.ok(inclusion.select, 'links need a minimal projection');
      const found = order(rows.filter(row => matches(row, args.where)), args.orderBy).slice(0, args.take);
      return structuredClone(found.map(row => ({ ...row, entityLinks: relations
        .filter(item => item.memoryEntryId === row.id && matches(item, inclusion.where))
        .map(item => select(item, inclusion.select)) })));
    } },
  };
  return { service: new MemoryRetrievalService(prisma as any), calls, rows, relations };
}
const ids = (items: Array<{ id: string }>) => items.map(item => item.id);

test('chapter and project scope exclude future, foreign, deleted, auto and closed even when pinned', async () => {
  const f = fixture([
    memory('past', { originChapterOrder: 99 }), memory('now', { originChapterOrder: 100 }),
    memory('permanent', { trustState: 'pinned' }),
    memory('future', { originChapterOrder: 101, trustState: 'pinned' }),
    memory('foreign', { projectId: 'q', trustState: 'pinned' }),
    memory('deleted', { deletedAt: new Date(), trustState: 'pinned' }),
    memory('auto', { trustState: 'auto' }), memory('closed', { status: 'closed', trustState: 'pinned' }),
  ], ['past', 'now', 'auto'].map(id => link(id)));
  const result = await f.service.retrieveForWriting({ ...base, povCharacterId: 'hero' });
  assert.deepEqual(ids(result.facts), ['permanent', 'now', 'past']);
  assert.deepEqual(ids(result.sourceRefs), ['permanent', 'now', 'past']);
  assert.equal(result.facts[0].originChapterOrder, null);
  assert.equal(result.facts[0].reason, '作者铁律');
  assert.equal(result.facts[1].reason, '本场POV');
});

test('explicit, name and alias ranking precede importance and use typed about links only', async () => {
  const entries = ['pov', 'place', 'alias', 'name', 'knows-only', 'foreign-link'].map(id => memory(id, {
    importance: id === 'alias' ? 5 : 1,
  }));
  const f = fixture(entries, [
    link('pov'), link('place', 'port', 'about', 'location'),
    link('alias', 'hero'), link('name', 'villain'), link('knows-only', 'hero', 'knows'),
    link('foreign-link', 'hero', 'about', 'character', 'q'),
  ]);
  const result = await f.service.retrieveForWriting({
    ...base, primaryLocationId: 'port', scanTexts: ['青衣客见到夜王', null, undefined],
  });
  assert.deepEqual(ids(result.facts), ['place', 'alias', 'name', 'pov']);
  assert.equal(result.facts[0].reason, '主要地点');
  assert.equal(result.facts[1].reason, '别名命中: 林青');
  assert.equal(result.facts[2].reason, '姓名命中: 夜王');
  const explicit = await f.service.retrieveForWriting({ ...base, povCharacterId: 'hero', primaryLocationId: 'port',
    scanTexts: ['青衣客见到夜王'] });
  assert.deepEqual(ids(explicit.facts), ['alias', 'place', 'pov', 'name']);
  assert.equal(explicit.facts[0].reason, '本场POV');
});

test('pinned fixed caps hold and excluded IDs remove pinned entries precisely before selection', async () => {
  const entries = Array.from({ length: 20 }, (_, i) => memory(`p${String(i).padStart(2, '0')}`, { trustState: 'pinned' }));
  const f = fixture(entries);
  const result = await f.service.retrieveForWriting({ ...base, excludedMemoryIds: [' p00 ', 'p00', 'p01'] });
  assert.deepEqual(ids(result.facts), ['p02', 'p03', 'p04', 'p05', 'p06', 'p07', 'p08', 'p09', 'p10', 'p11', 'p12', 'p13']);
  assert.equal(result.facts.length, 12);
  assert.equal(result.sourceRefs.length, 12);
});

test('same secret is villain known and hero unaware; reader visibility never grants POV knowledge', async () => {
  const f = fixture([
    memory('truth', { type: 'secret', readerKnows: false }),
    memory('reader-only', { type: 'secret', readerKnows: true }),
    memory('null-reader', { type: 'secret', readerKnows: null }),
  ], [
    link('truth', 'villain', 'knows'), link('truth'),
    link('reader-only'), link('null-reader', 'hero', 'knows'),
  ]);
  const villain = await f.service.retrieveForWriting({ ...base, povCharacterId: 'villain' });
  assert.deepEqual(ids(villain.secrets.povKnown), ['truth']);
  assert.equal(villain.secrets.povKnown[0].readerKnows, false);
  assert.equal(villain.secrets.povKnown[0].reason, 'POV 已知秘密');
  const hero = await f.service.retrieveForWriting({ ...base, povCharacterId: 'hero' });
  assert.deepEqual(ids(hero.secrets.povKnown), ['null-reader']);
  assert.equal(hero.secrets.povKnown[0].readerKnows, false);
  assert.deepEqual(ids(hero.secrets.povUnawareGuard), ['reader-only', 'truth']);
  assert.ok(hero.secrets.povUnawareGuard.every(item => item.reason === 'POV 尚未知晓（禁止泄密）'));
  assert.equal(hero.secrets.povUnawareGuard[0].readerKnows, true);
  const noPov = await f.service.retrieveForWriting({ ...base, scanTexts: ['青衣客'] });
  assert.equal(noPov.secrets.povKnown.length, 0);
  assert.equal(noPov.secrets.povUnawareGuard.length, 3);
});

test('about is not knows and same bare ID across all seven types stays independent', async () => {
  const types: EntityDirectoryEntry['entityType'][] = ['character', 'location', 'faction', 'species', 'world_rule', 'story_item', 'ability'];
  const entityDirectory = types.map(entityType => ({ entityType, id: 'same', name: `名字${entityType}` }));
  const f = fixture(types.map(type => memory(type, { type: 'secret' })), types.map(type => link(type, 'same', 'knows', type)));
  const result = await f.service.retrieveForWriting({ ...base, entityDirectory, povCharacterId: 'same',
    primaryLocationId: 'same', scanTexts: entityDirectory.map(item => item.name) });
  assert.equal(result.matchedEntities.length, 7);
  assert.deepEqual(ids(result.secrets.povKnown), ['character']);
  assert.equal(result.secrets.povUnawareGuard.length, 6);
  const about = fixture([memory('about', { type: 'secret', trustState: 'pinned' })], [link('about', 'same')]);
  assert.equal((await about.service.retrieveForWriting({ ...base, povCharacterId: 'same', entityDirectory }))
    .secrets.povKnown.length, 0);
});

test('single character terms are not scanned automatically but explicit single character IDs work', async () => {
  const entityDirectory: EntityDirectoryEntry[] = [{ entityType: 'character', id: 'x', name: '青', aliases: ['王'] }];
  const f = fixture([memory('one')], [link('one', 'x')]);
  const automatic = await f.service.retrieveForWriting({ ...base, entityDirectory, scanTexts: ['青王'] });
  assert.equal(automatic.matchedEntities.length, 0);
  assert.equal(automatic.facts.length, 0);
  const explicit = await f.service.retrieveForWriting({ ...base, entityDirectory, povCharacterId: 'x' });
  assert.deepEqual(explicit.matchedEntities, [{ entityType: 'character', id: 'x', name: '青', matchedBy: 'explicit' }]);
  assert.deepEqual(ids(explicit.facts), ['one']);
});

test('unmentioned due threads enter with chapter reason; distant unrelated threads never enter', async () => {
  const f = fixture([
    memory('due', { type: 'thread', payoffHintChapterOrder: 102 }),
    memory('late', { type: 'thread', payoffHintChapterOrder: 98 }),
    memory('far', { type: 'thread', payoffHintChapterOrder: 103, importance: 5 }),
    memory('unrelated', { type: 'thread' }),
    memory('matched-far', { type: 'thread', payoffHintChapterOrder: 150 }),
    memory('pinned-far', { type: 'thread', trustState: 'pinned', payoffHintChapterOrder: 200 }),
  ], [link('matched-far')]);
  const result = await f.service.retrieveForWriting({ ...base, scanTexts: ['林青'] });
  assert.deepEqual(ids(result.threads), ['pinned-far', 'matched-far', 'late', 'due']);
  assert.match(result.threads[1].reason, /姓名命中: 林青.*预计第 150 章/);
  assert.equal(result.threads[2].reason, '临期伏笔（预计第 98 章收束）');
  assert.equal(result.threads[3].reason, '临期伏笔（预计第 102 章收束）');
});

test('150 active memories across 100 chapters keep combined secret cap, deduped real refs and no distant noise', async () => {
  const entries = Array.from({ length: 150 }, (_, i) => memory(`m${String(i).padStart(3, '0')}`, {
    type: i < 50 ? 'fact' : i < 100 ? 'thread' : 'secret',
    originChapterOrder: i % 100, trustState: i < 20 || i >= 100 && i < 110 ? 'pinned' : 'confirmed',
    payoffHintChapterOrder: i >= 50 && i < 100 ? i < 70 ? 101 : 200 : null,
  }));
  const f = fixture(entries, entries.filter(item => item.type === 'secret')
    .map((item, i) => link(item.id, i % 2 ? 'villain' : 'hero', 'knows')));
  const result = await f.service.retrieveForWriting({ ...base, povCharacterId: 'hero' });
  assert.equal(result.facts.length, 12);
  assert.equal(result.threads.length, 8);
  assert.equal(result.secrets.povKnown.length + result.secrets.povUnawareGuard.length, 8);
  assert.equal(result.sourceRefs.length, 28);
  assert.equal(new Set(ids(result.sourceRefs)).size, 28);
  assert.deepEqual(ids(result.secrets.povKnown), ['m100', 'm102', 'm104', 'm106']);
  assert.deepEqual(ids(result.secrets.povUnawareGuard), ['m101', 'm103', 'm105', 'm107']);
  assert.ok(result.threads.every(item => item.payoffHintChapterOrder === 101));
  const selected = [...result.facts, ...result.threads, ...result.secrets.povKnown, ...result.secrets.povUnawareGuard];
  assert.ok(selected.every(item => item.reason.trim() && item.content === `正文-${item.id}`));
  assert.ok(result.sourceRefs.every(ref => ref.type === 'memory_record' && ref.label === `标题-${ref.id}`));
  assert.ok(f.calls.filter(call => call.model === 'memoryEntry').length <= 10);
});

test('low importance explicit and alias candidates survive large unrelated high importance history', async () => {
  const entries = Array.from({ length: 150 }, (_, i) => memory(`noise-${i}`, { importance: 5 }));
  entries.push(memory('explicit-low', { importance: 1 }), memory('alias-low', { importance: 1 }));
  const entityDirectory: EntityDirectoryEntry[] = [...directory, { entityType: 'ability', id: 'fire', name: '灵火', aliases: ['红焰术'] }];
  const f = fixture(entries, [link('explicit-low'), link('alias-low', 'fire', 'about', 'ability')]);
  const result = await f.service.retrieveForWriting({ ...base, entityDirectory, povCharacterId: 'hero', scanTexts: ['红焰术'] });
  assert.deepEqual(ids(result.facts), ['explicit-low', 'alias-low']);
  assert.equal(result.facts[1].reason, '别名命中: 灵火');
});

test('same importance order is stable independent of insertion order and duplicate links do not duplicate refs', async () => {
  const entries = ['z', 'a', 'm'].map(id => memory(id));
  const links = entries.flatMap(item => [link(item.id), link(item.id, 'port', 'about', 'location')]);
  const result = await fixture(entries, links).service.retrieveForWriting({ ...base, povCharacterId: 'hero', primaryLocationId: 'port' });
  const reverse = await fixture([...entries].reverse(), [...links].reverse()).service.retrieveForWriting({
    ...base, povCharacterId: 'hero', primaryLocationId: 'port',
  });
  assert.deepEqual(ids(result.facts), ['a', 'm', 'z']);
  assert.deepEqual(result, reverse);
  assert.equal(result.sourceRefs.length, 3);
});

test('input normalization does not mutate input or rows and missing or deleted projects stop all memory reads', async () => {
  const input: RetrieveForWritingInput = {
    ...base, projectId: ' p ', povCharacterId: ' hero ', excludedMemoryIds: [' no ', 'no'],
    scanTexts: [' 青衣客 ', undefined, null],
    entityDirectory: [{ entityType: 'character', id: ' hero ', name: ' 林青 ', aliases: [' 青衣客 ', '青衣客'] },
      { entityType: 'character', id: 'hero', name: '林青' }],
  };
  const before = structuredClone(input);
  const f = fixture([memory('yes')], [link('yes')]);
  const rowsBefore = structuredClone(f.rows);
  const result = await f.service.retrieveForWriting(input);
  assert.deepEqual(result.matchedEntities, [{ entityType: 'character', id: 'hero', name: '林青', matchedBy: 'explicit' }]);
  assert.deepEqual(input, before);
  assert.deepEqual(f.rows, rowsBefore);
  const missing = fixture([], [], false);
  await assert.rejects(missing.service.retrieveForWriting(base), NotFoundException);
  assert.equal(missing.calls.length, 1);
});

test('invalid runtime inputs fail before Prisma rather than treating missing order as unlimited future', async () => {
  const patches: Row[] = [
    { projectId: '' }, { projectId: 1 }, { currentChapterOrder: undefined }, { currentChapterOrder: null },
    { currentChapterOrder: -1 }, { currentChapterOrder: 1.5 }, { currentChapterOrder: '100' },
    { currentChapterOrder: NaN }, { currentChapterOrder: Infinity }, { currentChapterOrder: 2147483648 },
    { currentChapterOrder: Number.MAX_SAFE_INTEGER + 1 }, { povCharacterId: '' }, { povCharacterId: {} },
    { primaryLocationId: false }, { excludedMemoryIds: null }, { excludedMemoryIds: [' '] },
    { excludedMemoryIds: [1] }, { excludedMemoryIds: 'x' },
    { excludedMemoryIds: Array.from({ length: 101 }, (_, i) => `x${i}`) },
    { scanTexts: null }, { scanTexts: [4] }, { entityDirectory: null },
    { entityDirectory: [{ entityType: 'invalid', id: 'x', name: '名字' }] },
    { entityDirectory: [{ entityType: 'character', id: ' ', name: '名字' }] },
    { entityDirectory: [{ entityType: 'character', id: 'x', name: 1 }] },
    { entityDirectory: [{ entityType: 'character', id: 'x', name: '名字', aliases: [3] }] },
  ];
  for (const patch of patches) {
    const f = fixture();
    await assert.rejects(f.service.retrieveForWriting({ ...base, ...patch }), BadRequestException, JSON.stringify(patch));
    assert.equal(f.calls.length, 0);
  }
  await assert.rejects(fixture().service.retrieveForWriting(null as any), BadRequestException);
});

test('boundary chapter zero and max Prisma Int are valid; nullable explicit IDs remain optional', async () => {
  const f = fixture([memory('zero', { trustState: 'pinned', originChapterOrder: 0 }),
    memory('one', { trustState: 'pinned', originChapterOrder: 1 })]);
  assert.deepEqual(ids((await f.service.retrieveForWriting({ ...base, currentChapterOrder: 0,
    povCharacterId: null, primaryLocationId: null })).facts), ['zero']);
  assert.deepEqual(ids((await f.service.retrieveForWriting({ ...base, currentChapterOrder: 2147483647 })).facts), ['one', 'zero']);
});

test('foreign links cannot recall a memory or grant knowledge, and excluded pinned secrets never enter refs', async () => {
  const f = fixture([
    memory('foreign-only', { type: 'secret' }),
    memory('pinned-foreign-knows', { type: 'secret', trustState: 'pinned' }),
    memory('excluded', { type: 'secret', trustState: 'pinned' }),
  ], [link('foreign-only', 'hero', 'knows', 'character', 'q'),
    link('pinned-foreign-knows', 'hero', 'knows', 'character', 'q'), link('excluded', 'hero', 'knows')]);
  const result = await f.service.retrieveForWriting({ ...base, povCharacterId: 'hero', excludedMemoryIds: ['excluded'] });
  assert.equal(result.secrets.povKnown.length, 0);
  assert.deepEqual(ids(result.secrets.povUnawareGuard), ['pinned-foreign-knows']);
  assert.deepEqual(ids(result.sourceRefs), ['pinned-foreign-knows']);
});

test('pinned threads and secrets respect eight each even when every record is pinned', async () => {
  const entries = Array.from({ length: 20 }, (_, i) => [
    memory(`t${String(i).padStart(2, '0')}`, { type: 'thread', trustState: 'pinned' }),
    memory(`s${String(i).padStart(2, '0')}`, { type: 'secret', trustState: 'pinned' }),
  ]).flat();
  const result = await fixture(entries).service.retrieveForWriting(base);
  assert.deepEqual(ids(result.threads), ['t00', 't01', 't02', 't03', 't04', 't05', 't06', 't07']);
  assert.deepEqual(ids(result.secrets.povUnawareGuard), ['s00', 's01', 's02', 's03', 's04', 's05', 's06', 's07']);
  assert.equal(result.sourceRefs.length, 16);
});

test('secret knows links recall an explicit POV without a directory hit, while absent POV uses unknown guards', async () => {
  const f = fixture([memory('known', { type: 'secret' }), memory('guard', { type: 'secret', trustState: 'pinned' })],
    [link('known', 'hero', 'knows')]);
  const result = await f.service.retrieveForWriting({ ...base, entityDirectory: [], povCharacterId: 'hero' });
  assert.equal(result.matchedEntities.length, 0);
  assert.deepEqual(ids(result.secrets.povKnown), ['known']);
  assert.deepEqual(ids(result.secrets.povUnawareGuard), ['guard']);
  const missingPov = await f.service.retrieveForWriting({ ...base, entityDirectory: [] });
  assert.deepEqual(ids(missingPov.secrets.povUnawareGuard), ['guard']);
  assert.deepEqual(ids(missingPov.sourceRefs), ['guard']);
});
