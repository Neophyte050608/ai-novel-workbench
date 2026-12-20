import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const toPath = (url) => fileURLToPath(url).replace(/\\/g, '/');
function compileFixture(file, fixture, frozen = new Map()) {
  const normalizedFile = file.replace(/^\/([A-Za-z]:\/)/, '$1');
  const normalizedFrozen = new Map([...frozen.entries()].map(([k, v]) => [k.replace(/^\/([A-Za-z]:\/)/, '$1'), v]));
  const options = {
    strict: true, noEmit: true, skipLibCheck: true, target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
  };
  const host = ts.createCompilerHost(options);
  const fileExists = host.fileExists.bind(host);
  host.fileExists = (name) => normalizedFrozen.has(name) || fileExists(name);
  const readFile = host.readFile.bind(host);
  host.readFile = (name) => normalizedFrozen.get(name) ?? readFile(name);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (name, ...args) => name === normalizedFile
    ? ts.createSourceFile(normalizedFile, fixture, options.target, true)
    : normalizedFrozen.has(name) ? ts.createSourceFile(name, normalizedFrozen.get(name), options.target, true)
      : getSourceFile(name, ...args);
  const program = ts.createProgram([normalizedFile, toPath(new URL('../../../apps/web/node_modules/vite/client.d.ts', import.meta.url))], options, host);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(diagnostics.length, 0, ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => process.cwd(), getCanonicalFileName: (name) => name, getNewLine: () => '\n',
  }));
}
const expected = [
  'generateProjectProfile', 'generateStoryEntities', 'generateVolumes',
  'generateChapterPlans', 'generateChapterPlan', 'generateChapterScenes',
  'generateScenePlan', 'generateScene', 'summarizeScene', 'generateChapter',
  'polishChapter', 'rewriteChapter', 'summarizeChapter', 'extractFacts',
  'reviewWriting',
];

const craftKeys = ['none', 'restrained_cold', 'delicate_sketch', 'fast_webnovel', 'dialogue_driven'];
const craftDefault = { antiAiClicheEnabled: true, styleExemplars: [], forbiddenPhrases: [], stylePreset: 'none' };
const exemplar = (excerpt = '雨落在门槛上。') => ({ id: 'sample', title: '雨夜', excerpt });

test('scene beats pure helpers expose CJS and native ESM named exports and public types', async () => {
  const cjs = require('../dist/index.js');
  const esm = await import('../dist/index.js');
  for (const name of ['normalizeSceneBeats', 'validateSceneBeats']) {
    assert.equal(typeof cjs[name], 'function');
    assert.equal(esm[name], cjs[name]);
  }
  const result = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { normalizeSceneBeats, validateSceneBeats } from '@ai-novel/shared-types'; if (normalizeSceneBeats([{summary:' 一 '}])[0].id !== 'beat-1' || validateSceneBeats([]).length) process.exit(1);",
  ], { cwd: new URL('../../../apps/web/', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  compileFixture(new URL('scene-beat-types.ts', import.meta.url).pathname, `
    import { normalizeSceneBeats, validateSceneBeats } from '../src';
    import type { SceneBeat, SceneBeatWordShare } from '../src';
    const shares: SceneBeatWordShare[] = ['short', 'medium', 'long'];
    const beats: SceneBeat[] = normalizeSceneBeats([]);
    const issues: string[] = validateSceneBeats([]);
    const beat: SceneBeat = {id: 'a', orderIndex: 0, summary: '入场', emotionShift: null};
    // @ts-expect-error Unsupported weight.
    const bad: SceneBeatWordShare = 'huge';
    // @ts-expect-error Summary is required.
    const missing: SceneBeat = {id: 'a', orderIndex: 0};
    void [shares, beats, issues, beat, bad, missing];
  `);
});

test('scene beats normalize ordered fresh entries with unique stable or generated IDs', () => {
  const { normalizeSceneBeats: normalize, validateSceneBeats: validate } = require('../dist/index.js');
  const raw = [
    { summary: '  开门  ', orderIndex: 99, emotionShift: ' 警惕→犹疑 ', wordShare: 'short' },
    { id: ' beat-1 ', summary: '查看货单', orderIndex: -3, emotionShift: null },
    { id: 'same', summary: '追问', wordShare: 'medium' },
    { id: 'same', summary: '退让', wordShare: 'long' },
    { id: '', summary: '收尾' },
  ];
  const before = structuredClone(raw);
  assert.deepEqual(validate(raw), []);
  const beats = normalize(raw);
  assert.deepEqual(beats.map((beat) => beat.orderIndex), [0, 1, 2, 3, 4]);
  assert.deepEqual(beats.map((beat) => beat.id), ['beat-1-2', 'beat-1', 'same', 'beat-4', 'beat-5']);
  assert.equal(beats[0].summary, '开门');
  assert.equal(beats[0].emotionShift, '警惕→犹疑');
  assert.equal(beats[1].emotionShift, null);
  assert.equal('emotionShift' in beats[2], false);
  assert.equal('wordShare' in beats[1], false);
  assert.deepEqual(raw, before);
  beats[0].summary = 'changed';
  assert.deepEqual(normalize(raw)[0].summary, '开门');
  assert.deepEqual(normalize([]), []);
});

test('scene beats accept 12 entries and 200 Unicode characters and reject explicit malformed values', () => {
  const { normalizeSceneBeats: normalize, validateSceneBeats: validate } = require('../dist/index.js');
  const twelve = Array.from({ length: 12 }, () => ({ summary: ` ${'𠮷'.repeat(200)} ` }));
  assert.deepEqual(validate(twelve), []);
  assert.equal(normalize(twelve).length, 12);
  for (const raw of [undefined, null, {}, 'beats', 1, false, Array(1), [null], [[]], ['拍'],
    [{}], [{ summary: '' }], [{ summary: ' \n ' }], [{ summary: 1 }],
    [{ summary: '字'.repeat(201) }], [...twelve, { summary: '十三拍' }],
    ...[null, 1, false, {}, [], '', 'heavy'].map((wordShare) => [{ summary: '拍', wordShare }]),
    ...[1, false, {}, []].map((emotionShift) => [{ summary: '拍', emotionShift }])]) {
    assert.ok(validate(raw).length, JSON.stringify(raw));
    assert.throws(() => normalize(raw), TypeError);
  }
});

test('writing craft CJS and native ESM named exports expose the fixed presets and pure helpers', async () => {
  const shared = require('../dist/index.js');
  const esm = await import('../dist/index.js');
  for (const name of ['WRITING_STYLE_PRESET_KEYS', 'WRITING_STYLE_PRESETS', 'DEFAULT_WRITING_CRAFT_CONFIG',
    'normalizeWritingCraftConfig', 'validateWritingCraftConfig']) assert.notEqual(shared[name], undefined, name);
  assert.deepEqual(shared.WRITING_STYLE_PRESET_KEYS, craftKeys);
  assert.deepEqual(shared.WRITING_STYLE_PRESETS.map((preset) => preset.key), craftKeys);
  for (const preset of shared.WRITING_STYLE_PRESETS) {
    assert.deepEqual(Object.keys(preset), ['key', 'label', 'summary', 'promptDirective']);
    assert.ok(preset.label && preset.summary);
    assert.equal(Boolean(preset.promptDirective), preset.key !== 'none');
  }
  assert.equal(esm.normalizeWritingCraftConfig, shared.normalizeWritingCraftConfig);
  const result = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { WRITING_STYLE_PRESET_KEYS, WRITING_STYLE_PRESETS, DEFAULT_WRITING_CRAFT_CONFIG, normalizeWritingCraftConfig, validateWritingCraftConfig } from '@ai-novel/shared-types'; if (WRITING_STYLE_PRESET_KEYS.length !== 5 || WRITING_STYLE_PRESETS.length !== 5 || !DEFAULT_WRITING_CRAFT_CONFIG.antiAiClicheEnabled || normalizeWritingCraftConfig({}).stylePreset !== 'none' || validateWritingCraftConfig({}).length) process.exit(1);",
  ], { cwd: new URL('../../../apps/web/', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('writing craft defaults and normalization never share mutable project arrays or exemplar objects', () => {
  const { normalizeWritingCraftConfig: normalize, DEFAULT_WRITING_CRAFT_CONFIG: defaults } = require('../dist/index.js');
  assert.deepEqual(defaults, craftDefault);
  for (const raw of [undefined, null, {}]) assert.deepEqual(normalize(raw), craftDefault);
  const first = normalize({});
  first.forbiddenPhrases.push('污染');
  first.styleExemplars.push(exemplar());
  assert.deepEqual(normalize({}), craftDefault);
  assert.deepEqual(defaults, craftDefault);
  const raw = { styleExemplars: [{ ...exemplar('  雨\n落。  '), note: '  只取节奏  ' }], forbiddenPhrases: ['  突然  '],
    narrativeDirectives: '  多用对白  ', stylePreset: 'dialogue_driven', antiAiClicheEnabled: false };
  const result = normalize(raw);
  assert.equal(result.styleExemplars[0].excerpt, '雨\n落。');
  assert.equal(result.styleExemplars[0].note, '只取节奏');
  assert.deepEqual(result.forbiddenPhrases, ['突然']);
  assert.equal(result.narrativeDirectives, '多用对白');
  result.styleExemplars[0].title = '修改';
  assert.equal(raw.styleExemplars[0].title, '雨夜');
});

test('writing craft validator returns string issues, rejects types before defaults and fixes all content boundaries', () => {
  const { validateWritingCraftConfig: validate, normalizeWritingCraftConfig: normalize } = require('../dist/index.js');
  for (const raw of [undefined, null, {}, { narrativeDirectives: null }, { narrativeDirectives: ' \n ' }]) {
    assert.deepEqual(validate(raw), []);
    assert.equal(normalize(raw).narrativeDirectives, undefined);
  }
  for (const raw of [false, '', [], { antiAiClicheEnabled: 'false' }, { antiAiClicheEnabled: null },
    { styleExemplars: {} }, { styleExemplars: null }, { forbiddenPhrases: '禁词' }, { forbiddenPhrases: [5] },
    { narrativeDirectives: 4 }, { stylePreset: 'unknown' }, { stylePreset: null }, { stylePreset: '' },
    { styleExemplars: [null] }, { styleExemplars: [exemplar(' \n ')] },
    { styleExemplars: [{ ...exemplar(), title: '' }] }, { styleExemplars: [{ ...exemplar(), id: 1 }] },
    { styleExemplars: [{ ...exemplar(), note: false }] }, { forbiddenPhrases: [' \t '] }]) {
    const issues = validate(raw);
    assert.ok(issues.length, JSON.stringify(raw));
    assert.ok(issues.every((issue) => typeof issue === 'string'));
    assert.throws(() => normalize(raw), TypeError, 'normalization must not hide invalid field types');
  }
  const valid = { styleExemplars: Array.from({ length: 3 }, () => exemplar('字 '.repeat(1000))),
    forbiddenPhrases: Array.from({ length: 40 }, () => '禁'.repeat(50)), narrativeDirectives: '令'.repeat(500) };
  assert.deepEqual(validate(valid), []);
  for (const raw of [{ styleExemplars: Array.from({ length: 4 }, () => exemplar()) },
    { styleExemplars: [exemplar('字 '.repeat(3001))] }, { forbiddenPhrases: Array(41).fill('禁') },
    { forbiddenPhrases: ['禁'.repeat(51)] }, { narrativeDirectives: '令'.repeat(501) }]) assert.ok(validate(raw).length);
  assert.deepEqual(validate({ styleExemplars: [exemplar('😀 '.repeat(3000))] }), []);
  assert.ok(validate({ styleExemplars: [exemplar('😀'.repeat(3001))] }).length);
});

test('writing craft public types constrain preset keys and exemplar fields', () => {
  compileFixture(new URL('writing-craft-types.ts', import.meta.url).pathname, `
    import type { WritingCraftConfig, WritingStyleExemplar, WritingStylePresetKey } from '../src';
    const sample: WritingStyleExemplar = {id: 's', title: '雨', excerpt: '落雨'};
    const config: WritingCraftConfig = {styleExemplars: [sample], forbiddenPhrases: [], antiAiClicheEnabled: true};
    const keys: WritingStylePresetKey[] = ['none', 'restrained_cold', 'delicate_sketch', 'fast_webnovel', 'dialogue_driven'];
    // @ts-expect-error Invalid preset.
    const wrong: WritingStylePresetKey = 'cold';
    // @ts-expect-error Excerpts must be strings.
    const bad: WritingStyleExemplar = {id: 's', title: '雨', excerpt: 1};
    void [config, keys, wrong, bad];
  `);
});

test('CJS and native Node ESM expose the active registry and existing named exports', async () => {
  const cjs = require('../dist/index.js');
  assert.deepEqual(cjs.GENERATION_TASK_TYPES, expected);
  const esm = await import('../dist/index.js');
  assert.deepEqual(esm.GENERATION_TASK_TYPES, expected);
  assert.equal(esm.characterRelationshipCategory('friend'), 'friend');
  assert.equal(esm.characterRoleOptions[0].value, 'protagonist');
  // Static named-import syntax uses Node's CJS analysis, independent of Vite/tsx.
  const result = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { GENERATION_TASK_TYPES, storyFieldIssues, characterRoleOptions } from './dist/index.js'; if (GENERATION_TASK_TYPES.length !== 15 || typeof storyFieldIssues !== 'function' || characterRoleOptions.length !== 4) process.exit(1);",
  ], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const packageImport = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { GENERATION_TASK_TYPES, characterRelationshipCategory } from '@ai-novel/shared-types'; if (GENERATION_TASK_TYPES.length !== 15 || characterRelationshipCategory('friend') !== 'friend') process.exit(1);",
  ], { cwd: new URL('../../../apps/web/', import.meta.url), encoding: 'utf8' });
  assert.equal(packageImport.status, 0, packageImport.stderr);
});

test('HTTP/internal dates, null scope, unknown JSON and consumer compatibility compile', () => {
  const result = spawnSync('pnpm', ['exec', 'tsc', '--noEmit', '--strict',
    '--target', 'ES2022', '--module', 'ESNext', '--moduleResolution', 'Bundler',
    '--skipLibCheck', '../../apps/web/node_modules/vite/client.d.ts', 'test/contracts.ts',
  ], { cwd: new URL('..', import.meta.url), encoding: 'utf8', shell: process.platform === 'win32' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('every existing feature type export stays compatible with the shared transport contract', () => {
  const sources = [
    'entities/types.ts', 'chapters/types.ts', 'chapters/sceneTypes.ts',
    'planning/types.ts', 'ai-drafts/types.ts',
  ];
  const root = new URL('../../../apps/web/src/features/', import.meta.url);
  const expectedCounts = [58, 11, 13, 4, 38];
  const frozen = new Map();
  let fixture = "import type * as Shared from '../src';\ntype Assert<T extends true> = T;\ntype Extends<A, B> = [A] extends [B] ? true : false;\n";
  sources.forEach((source, index) => {
    const text = readFileSync(new URL(source, root), 'utf8');
    fixture += `import type * as Old${index} from '../../../apps/web/src/features/${source.replace('.ts', '')}';\n`;
    const ast = ts.createSourceFile(source, text, ts.ScriptTarget.Latest, true);
    const names = ast.statements.flatMap((node) => {
      if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause)) {
        return node.exportClause.elements.map((element) => element.name.text);
      }
      if ((ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
        && node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) return [node.name.text];
      return [];
    });
    assert.equal(names.length, expectedCounts[index], `${source}: missing existing exports`);
    const before = spawnSync('git', ['show', `6ef2b7badb02e92494c81c466aeac054a5811af3:apps/web/src/features/${source}`], {
      cwd: new URL('../../..', import.meta.url), encoding: 'utf8',
    });
    assert.equal(before.status, 0, before.stderr);
    const originalUrl = new URL(source, root);
    const frozenPath = toPath(new URL(`frozen-${index}.ts`, import.meta.url));
    const original = before.stdout
      .replace(/from '(\.[^']+)'/g, (_, value) => `from '${toPath(new URL(value, originalUrl))}'`)
      .replace(/import\('@ai-novel\/shared-types'\)/g, `import('${toPath(new URL('../src', import.meta.url))}')`);
    frozen.set(frozenPath, original);
    fixture += `import type * as Frozen${index} from '${frozenPath}';\n`;
    for (const name of names) {
      if (name === 'GeneratedDraft') {
        fixture += `type CorrectedScope = Assert<Extends<Shared.GeneratedDraft['projectId'], string | null>>;\n`;
        fixture += `type DraftRest = Assert<Extends<Omit<Shared.GeneratedDraft, 'projectId'>, Omit<Frozen${index}.GeneratedDraft, 'projectId'>>>;\n`;
        continue;
      }
      if (name === 'GenerateStoryEntitiesInput') {
        // Only kind intentionally widens. Preserve both directions for every other field.
        fixture += `type CurrentKind = Assert<Extends<Old${index}.${name}['kind'], Shared.StoryEntityKind>>;\n`;
        fixture += `type SharedKind = Assert<Extends<Shared.StoryEntityKind, Old${index}.${name}['kind']>>;\n`;
        fixture += `type FrozenKind = Assert<Extends<Frozen${index}.${name}['kind'], Shared.${name}['kind']>>;\n`;
        for (const [label, left, right] of [
          ['Current', `Old${index}`, 'Shared'], ['Back', 'Shared', `Old${index}`],
          ['Frozen', `Frozen${index}`, 'Shared'], ['FrozenBack', 'Shared', `Frozen${index}`],
        ]) fixture += `type ${label}Rest${index} = Assert<Extends<Omit<${left}.${name}, 'kind'>, Omit<${right}.${name}, 'kind'>>>;\n`;
        fixture += `type LegacyCharacters = Assert<Extends<Omit<Shared.${name}, 'kind'> & {kind: 'characters'}, Frozen${index}.${name}>>;\n`;
        fixture += `type LegacyLocations = Assert<Extends<Omit<Shared.${name}, 'kind'> & {kind: 'locations'}, Frozen${index}.${name}>>;\n`;
        continue;
      }
      fixture += `type Check${index}${name} = Assert<Extends<Old${index}.${name}, Shared.${name}>>;\n`;
      fixture += `type Back${index}${name} = Assert<Extends<Shared.${name}, Old${index}.${name}>>;\n`;
      // Frozen progress embeds the old erroneous non-nullable draft projectId.
      if (name === 'GenerationProgress') continue;
      fixture += `type FrozenCheck${index}${name} = Assert<Extends<Frozen${index}.${name}, Shared.${name}>>;\n`;
      fixture += `type FrozenBack${index}${name} = Assert<Extends<Shared.${name}, Frozen${index}.${name}>>;\n`;
    }
  });
  const file = new URL('consumer-contracts.ts', import.meta.url).pathname;
  compileFixture(file, fixture, frozen);
});

test('actual Prisma results assign to internal Date contracts without assertions', () => {
  const file = new URL('../../../apps/api/src/t09-contracts.ts', import.meta.url).pathname;
  compileFixture(file, `
    import type { GeneratedDraft as StoredDraft, Chapter as StoredChapter, ChapterVersion as StoredVersion } from '@prisma/client';
    import type { GeneratedDraft, Chapter, ChapterVersion, GenerationProgress, JsonValue } from '../../../packages/shared-types/src';
    type Assert<T extends true> = T;
    type Extends<A, B> = [A] extends [B] ? true : false;
    type Draft = Assert<Extends<StoredDraft, GeneratedDraft<Date>>>;
    type ChapterResult = Assert<Extends<StoredChapter, Chapter<Date>>>;
    type VersionResult = Assert<Extends<StoredVersion, ChapterVersion<Date>>>;
    declare const stored: StoredDraft;
    const internal: GenerationProgress<GeneratedDraft<Date>> = {
      taskId: 'task', sequence: 1, status: 'succeeded', startedAt: '', text: '', drafts: [stored],
    };
    const json: JsonValue = stored.payload;
    // @ts-expect-error Internal Date results require HTTP serialization.
    const http: GeneratedDraft = stored;
    void [internal, json, http];
  `);
});

test('historical database tasks stay separate from the 15 active tasks', () => {
  const schema = readFileSync(new URL('../../../apps/api/prisma/schema.prisma', import.meta.url), 'utf8');
  const values = schema.match(/enum GenerationTaskType \{([^}]+)\}/)[1].trim().split(/\s+/);
  assert.equal(values.length, 16);
  assert.deepEqual(values.filter((value) => !expected.includes(value)), ['continueChapter']);
});

test('novel memory schema has exactly the two ledger models and four enums without legacy Fact', () => {
  const schema = readFileSync(new URL('../../../apps/api/prisma/schema.prisma', import.meta.url), 'utf8');
  const blocks = (kind) => new Map([...schema.matchAll(new RegExp(`^${kind} (\\w+) \\{([\\s\\S]*?)\\n\\}`, 'gm'))]
    .map((match) => [match[1], match[2]]));
  const models = blocks('model');
  const enums = blocks('enum');
  // The baseline has 51 actual models (the old overview said 50); +2/-1 gives 52.
  assert.equal(models.size, 52);
  assert.equal(models.has('Fact'), false);
  assert.equal(enums.has('FactType'), false);
  assert.doesNotMatch(models.get('Project'), /\bfacts\s+Fact\[\]/);
  assert.match(models.get('Project'), /\bmemoryEntries\s+MemoryEntry\[\]/);
  assert.match(models.get('Project'), /\bmemoryEntityLinks\s+MemoryEntityLink\[\]/);
  assert.ok(models.has('KnowledgeChunk'));
  assert.deepEqual([...models.keys()].filter((name) => name.startsWith('Memory')), ['MemoryEntry', 'MemoryEntityLink']);
  for (const [name, values] of [
    ['MemoryEntryType', ['fact', 'thread', 'secret']],
    ['MemoryEntryStatus', ['active', 'closed']],
    ['MemoryTrustState', ['auto', 'confirmed', 'pinned']],
    ['MemoryEntityRole', ['about', 'knows']],
  ]) assert.deepEqual(enums.get(name)?.trim().split(/\s+/), values, name);
  const lines = (name) => models.get(name)?.trim().split('\n').map((line) => line.trim().replace(/\s+/g, ' ')).filter(Boolean);
  assert.deepEqual(lines('MemoryEntry'), [
    'id String @id @default(cuid())', 'projectId String', 'type MemoryEntryType',
    'title String', 'content String', 'status MemoryEntryStatus @default(active)',
    'trustState MemoryTrustState @default(confirmed)', 'readerKnows Boolean?',
    'importance Int @default(3)', 'originChapterId String?', 'originSceneId String?',
    'originChapterOrder Int?', 'lastChapterId String?', 'payoffHintChapterOrder Int?',
    'evidenceSummary String?', 'supersededById String?', 'sourceType String?',
    'sourceId String?', 'metadata Json?', 'createdAt DateTime @default(now())',
    'updatedAt DateTime @updatedAt', 'deletedAt DateTime?',
    'project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)',
    'supersededBy MemoryEntry? @relation("MemorySupersede", fields: [supersededById], references: [id], onDelete: SetNull)',
    'supersedes MemoryEntry[] @relation("MemorySupersede")', 'entityLinks MemoryEntityLink[]',
    '@@index([projectId, status, type, deletedAt])',
    '@@index([projectId, originChapterId, deletedAt])',
    '@@index([projectId, originChapterOrder, deletedAt])',
    '@@index([projectId, trustState, deletedAt])',
  ]);
  assert.deepEqual(lines('MemoryEntityLink'), [
    'id String @id @default(cuid())', 'projectId String', 'memoryEntryId String',
    'entityType String', 'entityId String', 'role MemoryEntityRole @default(about)',
    'createdAt DateTime @default(now())', 'updatedAt DateTime @updatedAt',
    'project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)',
    'memoryEntry MemoryEntry @relation(fields: [memoryEntryId], references: [id], onDelete: Cascade)',
    '@@unique([memoryEntryId, entityType, entityId, role])',
    '@@index([projectId, entityType, entityId])', '@@index([memoryEntryId])',
  ]);
});

test('one novel memory migration creates the ledger and removes only the legacy Fact structure', () => {
  const root = new URL('../../../apps/api/prisma/migrations/', import.meta.url);
  const migrations = readdirSync(root).filter((name) => /^\d+_add_novel_memory_and_remove_legacy_fact$/.test(name));
  assert.equal(migrations.length, 1);
  assert.deepEqual(readdirSync(new URL(`${migrations[0]}/`, root)), ['migration.sql']);
  const sql = readFileSync(new URL(`${migrations[0]}/migration.sql`, root), 'utf8');
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((match) => match[1]), ['MemoryEntry', 'MemoryEntityLink']);
  assert.deepEqual([...sql.matchAll(/CREATE TYPE "(\w+)"/g)].map((match) => match[1]),
    ['MemoryEntryType', 'MemoryEntryStatus', 'MemoryTrustState', 'MemoryEntityRole']);
  assert.deepEqual([...sql.matchAll(/DROP TABLE "(\w+)"/g)].map((match) => match[1]), ['Fact']);
  assert.deepEqual([...sql.matchAll(/DROP TYPE "(\w+)"/g)].map((match) => match[1]), ['FactType']);
  assert.match(sql, /ALTER TYPE "GenerationTaskType" ADD VALUE 'reviewWriting';/);
  assert.equal([...sql.matchAll(/CREATE (?:UNIQUE )?INDEX /g)].length, 7);
  assert.equal([...sql.matchAll(/ADD CONSTRAINT .* FOREIGN KEY /g)].length, 4);
  assert.match(sql, /FOREIGN KEY \("supersededById"\) REFERENCES "MemoryEntry"\("id"\) ON DELETE SET NULL/);
  assert.match(sql, /CREATE UNIQUE INDEX .* ON "MemoryEntityLink"\("memoryEntryId", "entityType", "entityId", "role"\);/);
});

function assertSharedCore(sources) {
  // Q4-3 authorizes another 20 writing and aggregate lines; all other caps stay fixed.
  const limits = {
    common: 50, generation: 80, drafts: 160, writing: 240, entities: 180,
    'story-preparation': 250, 'writing-craft': 180, index: 90,
  };
  let total = 0;
  for (const name of Object.keys(limits)) {
    const text = sources[name];
    const lines = text.split(/\r?\n/).length;
    total += lines;
    if (name in limits) assert.ok(lines <= limits[name], `${name}: ${lines} > ${limits[name]}`);
    assert.doesNotMatch(text, /from ['"](?:@prisma\/client|@nestjs\/[^'"]+|react)['"]/);
    assert.doesNotMatch(text, /export\s+\*|as unknown as|@ts-ignore/);
  }
  assert.ok(total <= 1160, `shared core total: ${total}`);
}

function readSharedCore() {
  return Object.fromEntries(['common', 'generation', 'drafts', 'writing', 'entities',
    'story-preparation', 'writing-craft', 'index'].map((name) => [
    name, readFileSync(new URL(`../src/${name}.ts`, import.meta.url), 'utf8'),
  ]));
}

test('shared core stays pure and within the specified source budgets', () => {
  assertSharedCore(readSharedCore());
});

test('fixed shared budgets reject frozen 181-line, 241-line, 91-line and 1161-total fixtures', () => {
  const frozenLines = (count) => '// frozen budget fixture\n'.repeat(count - 1);
  const sources = readSharedCore();
  assert.throws(() => assertSharedCore({ ...sources, 'writing-craft': frozenLines(181) }), /writing-craft: 181 > 180/);
  assert.throws(() => assertSharedCore({ ...sources, writing: frozenLines(241) }), /writing: 241 > 240/);
  assert.throws(() => assertSharedCore({ ...sources, index: frozenLines(91) }), /index: 91 > 90/);
  // Every file is within its fixed capacity; only the fixed aggregate limit is exceeded.
  const totalFixture = Object.fromEntries(Object.entries({
    common: 50, generation: 80, drafts: 160, writing: 240, entities: 161,
    'story-preparation': 200, 'writing-craft': 180, index: 90,
  }).map(([name, count]) => [name, frozenLines(count)]));
  assert.throws(() => assertSharedCore(totalFixture), /shared core total: 1161/);
});

test('partial edit modes and UTF16 anchors have explicit type-only exports', () => {
  const writing = readSharedCore().writing;
  for (const mode of ['continue', 'rewrite_selection', 'expand_selection', 'condense_selection']) assert.ok(writing.includes(`| '${mode}'`));
  assert.match(writing, /export type SceneTextSelectionAnchor = \{\s+baseVersionId: string;\s+startOffset: number;\s+endOffset: number;\s+selectedText: string;\s+\};/);
  const index = readSharedCore().index;
  assert.match(index, /export type \{[^}]*ScenePartialEditMode, SceneTextSelectionAnchor,[^}]*\} from '\.\/writing';/);
  compileFixture(new URL('partial-edit-types.ts', import.meta.url).pathname, `
    import type { ScenePartialEditMode, SceneTextSelectionAnchor } from '../src/index';
    const modes: ScenePartialEditMode[] = ['continue', 'rewrite_selection', 'expand_selection', 'condense_selection'];
    const anchor: SceneTextSelectionAnchor = { baseVersionId: 'v', startOffset: 0, endOffset: 2, selectedText: '😀' };
    // @ts-expect-error no full scene modes
    const invalid: ScenePartialEditMode = 'polish';
    // @ts-expect-error anchor fields are required
    const missing: SceneTextSelectionAnchor = { baseVersionId: 'v', startOffset: 0 };
    void modes; void anchor; void invalid; void missing;
  `);
});

// Literal expectations from the approved asset contract, independent of the registry.
const storySpecs = [
  ['characters', '人物', 'story_character', 'characters', 'generate_characters', 'name', true, 'storyCharacterFields'],
  ['locations', '地点', 'story_location', 'locations', 'generate_locations', 'name', true, 'storyLocationFields'],
  ['factions', '势力', 'story_faction', 'factions', 'generate_factions', 'name', true, 'storyFactionFields'],
  ['species', '物种', 'story_species', 'species', 'generate_species', 'name', true, 'storySpeciesFields'],
  ['world_rules', '世界规则', 'story_world_rule', 'worldRules', 'generate_world_rules', 'title', false, 'storyWorldRuleFields'],
  ['abilities', '能力', 'story_ability', 'abilities', 'generate_abilities', 'name', true, 'storyAbilityFields'],
  ['story_items', '道具', 'story_item', 'storyItems', 'generate_story_items', 'name', true, 'storyItemFields'],
];
const storyFieldContracts = [
  ['storyFactionFields', 'Faction', 'name* aliases@ factionType* narrativeRole* summary* description* ideology goal* structure resources importance*#'],
  ['storySpeciesFields', 'Species', 'name* aliases@ speciesType* narrativeRole* summary* description* appearance socialStructure rarity importance*#'],
  ['storyWorldRuleFields', 'WorldRule', 'title* ruleType* category summary* content* condition effect* cost exception violationConsequence importance*#'],
  ['storyAbilityFields', 'Ability', 'name* aliases@ abilityType* narrativeRole* summary* description* effect* cost limitation condition importance*#'],
  ['storyItemFields', 'StoryItem', 'name* aliases@ itemType* narrativeRole* summary* description* origin function* effect cost limitation importance*#'],
];

test('seven ordered asset kinds map to the correct draft targets, payloads and purposes', () => {
  const shared = require('../dist/index.js');
  assert.deepEqual(shared.storyEntityKinds, storySpecs.map(([kind]) => kind));
  assert.deepEqual(Object.keys(shared.storyEntityRegistry), storySpecs.map(([kind]) => kind));
  for (const [kind, label, targetType, payloadKey, purpose, nameField, hasAliases, fieldArray] of storySpecs) {
    const spec = shared.storyEntityRegistry[kind];
    assert.deepEqual(spec, {
      kind, label, targetType, payloadKey, purpose, nameField, hasAliases, fields: shared[fieldArray],
    });
    assert.equal(spec.fields, shared[fieldArray]);
    assert.equal(shared.storyEntitySpecByTargetType(targetType), spec);
  }
});

for (const [fieldArray, model, contract] of storyFieldContracts) {
  test(`${model} draft field requirements and formats use only actual Prisma scalar columns`, () => {
    const shared = require('../dist/index.js');
    const fields = shared[fieldArray];
    const wanted = contract.split(' ').map((token) => ({
      key: token.replace(/[*@#]/g, ''), required: token.includes('*'),
      list: token.includes('@'), numeric: token.includes('#'),
    }));
    assert.deepEqual(fields.map((field) => ({
      key: field.key, required: Boolean(field.required), list: Boolean(field.list), numeric: Boolean(field.numeric),
    })), wanted);
    const schema = readFileSync(new URL('../../../apps/api/prisma/schema.prisma', import.meta.url), 'utf8');
    const block = schema.match(new RegExp(`model ${model} \\{([\\s\\S]*?)\\n\\}`))[1];
    const columns = Object.fromEntries([...block.matchAll(/^\s+(\w+)\s+(\S+)/gm)]
      .map((match) => [match[1], match[2]]));
    assert.equal(columns.fieldStatus, undefined);
    if (model === 'WorldRule') {
      assert.equal(columns.name, undefined);
      assert.equal(columns.aliases, undefined);
      assert.equal(fields.some((field) => ['name', 'aliases', 'fieldStatus'].includes(field.key)), false);
    }
    for (const field of fields) {
      assert.match(field.label, /^[\u3400-\u9fff]+$/);
      assert.equal(columns[field.key]?.replace(/\?$/, ''), field.numeric ? 'Int' : field.list ? 'String[]' : 'String');
      const value = field.numeric ? 4 : field.list ? [] : '内容';
      assert.deepEqual(shared.storyFieldIssues({ [field.key]: value }, [field]), []);
      assert.deepEqual(shared.missingStoryFields({ [field.key]: value }, [field]), []);
      assert.ok(shared.storyFieldIssues({ [field.key]: field.numeric ? 11 : field.list ? '别名' : ' ' }, [field]).length);
      assert.deepEqual(shared.missingStoryFields({}, [field]), [field]);
    }
  });
}

test('asset helpers reject unknown targets and read trimmed names with category fallbacks', () => {
  const { storyEntitySpecByTargetType, storyEntityDisplayName } = require('../dist/index.js');
  for (const targetType of ['', 'world_rule', 'story_cast', 'story_relationship', 'story_unknown', '__proto__', 'constructor']) {
    assert.equal(storyEntitySpecByTargetType(targetType), undefined);
  }
  for (const [kind, label, , , , nameField] of storySpecs) {
    assert.equal(storyEntityDisplayName({ [nameField]: '  星河  ' }, kind), '星河');
    for (const value of ['', ' ', '\n\t', 0, 123, false, null, undefined, [], {}]) {
      assert.equal(storyEntityDisplayName({ [nameField]: value }, kind), `未命名${label}`);
    }
    assert.equal(storyEntityDisplayName({}, kind), `未命名${label}`);
  }
  assert.equal(storyEntityDisplayName({ name: '伪造名称' }, 'world_rules'), '未命名世界规则');
  assert.equal(storyEntityDisplayName({ title: '  天道  ', name: '伪造名称' }, 'world_rules'), '天道');
});

test('new asset runtime exports are callable through CJS and native Node ESM named imports', async () => {
  const cjs = require('../dist/index.js');
  const esm = await import('../dist/index.js');
  const names = [
    'storyEntityKinds', 'storyEntityRegistry', 'storyEntitySpecByTargetType', 'storyEntityDisplayName',
    'storyFactionFields', 'storySpeciesFields', 'storyWorldRuleFields', 'storyAbilityFields', 'storyItemFields',
  ];
  for (const name of names) {
    assert.notEqual(cjs[name], undefined, `${name} CJS`);
    assert.equal(esm[name], cjs[name], `${name} ESM`);
  }
  const code = `
    import { ${names.join(', ')} } from '@ai-novel/shared-types';
    if (storyEntityKinds.length !== 7 || storyEntityRegistry.world_rules.hasAliases !== false
      || storyEntitySpecByTargetType('story_world_rule').nameField !== 'title'
      || storyEntityDisplayName({title: '  天道  '}, 'world_rules') !== '天道'
      || storyWorldRuleFields.some(field => field.key === 'aliases')
      || [storyFactionFields, storySpeciesFields, storyAbilityFields, storyItemFields].some(fields => !fields.length)) process.exit(1);
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: new URL('../../../apps/web/', import.meta.url), encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('public asset types constrain stable spellings and support ordinary consumers', () => {
  compileFixture(new URL('story-entity-types.ts', import.meta.url).pathname, `
    import { storyEntityRegistry, storyEntityDisplayName, storyEntitySpecByTargetType } from '../src';
    import type { StoryEntityKind, StoryEntitySpec, StoryField } from '../src';
    const kind: StoryEntityKind = 'world_rules';
    const registry: Record<StoryEntityKind, StoryEntitySpec> = storyEntityRegistry;
    const fields: readonly StoryField[] = registry[kind].fields;
    const name: string = storyEntityDisplayName({title: '天道'}, kind);
    const found: StoryEntitySpec | undefined = storyEntitySpecByTargetType('unknown');
    // @ts-expect-error Invalid kind.
    const wrongKind: StoryEntityKind = 'worldRules';
    // @ts-expect-error Invalid target.
    const wrongTarget: StoryEntitySpec['targetType'] = 'world_rule';
    // @ts-expect-error Invalid payload key.
    const wrongPayload: StoryEntitySpec['payloadKey'] = 'world_rules';
    // @ts-expect-error Invalid purpose.
    const wrongPurpose: StoryEntitySpec['purpose'] = 'generate_storyItems';
    // @ts-expect-error Invalid name field.
    const wrongName: StoryEntitySpec['nameField'] = 'displayName';
    // @ts-expect-error Alias flag is boolean.
    const wrongAliases: StoryEntitySpec['hasAliases'] = 'false';
    void [fields, name, found, wrongKind, wrongTarget, wrongPayload, wrongPurpose, wrongName, wrongAliases];
  `);
});

test('story generation requests accept exactly the seven shared kinds', () => {
  compileFixture(new URL('story-request-types.ts', import.meta.url).pathname, `
    import type { GenerateStoryEntitiesInput, StoryEntityKind } from '../src';
    type Assert<T extends true> = T;
    type Extends<A, B> = [A] extends [B] ? true : false;
    type Kind = Assert<Extends<GenerateStoryEntitiesInput['kind'], StoryEntityKind>>;
    type Back = Assert<Extends<StoryEntityKind, GenerateStoryEntitiesInput['kind']>>;
    const kinds: GenerateStoryEntitiesInput['kind'][] = ['characters', 'locations', 'factions', 'species', 'world_rules', 'abilities', 'story_items'];
    const legacy: GenerateStoryEntitiesInput[] = [{kind: 'characters'}, {kind: 'locations'}];
    // @ts-expect-error Invalid public kind.
    const wrong: GenerateStoryEntitiesInput = {kind: 'worldRules'};
    // @ts-expect-error Legacy request fields remain constrained.
    const wrongMode: GenerateStoryEntitiesInput = {kind: 'factions', mode: 'unknown'};
    void [kinds, legacy, wrong, wrongMode];
  `);
});

test('writing review constants expose frozen CJS and native Node ESM named exports and public types', async () => {
  const cjs = require('../dist/index.js');
  const esm = await import('../dist/index.js');
  const expectedReview = {
    WRITING_REVIEW_CATEGORIES: ['canon_conflict', 'world_rule', 'pov_leak', 'ooc', 'beat_drift', 'pacing_cliche'],
    WRITING_REVIEW_SEVERITIES: ['blocker', 'warning', 'suggestion'],
    WRITING_REVIEW_ITEM_STATUSES: ['open', 'ignored', 'resolved'],
    WRITING_REVIEW_EVIDENCE_SOURCE_TYPES: [
      'world_rule', 'memory_record', 'character', 'relationship', 'scene_handoff', 'scene_plan', 'writing_craft',
    ],
  };
  for (const [name, values] of Object.entries(expectedReview)) {
    assert.deepEqual(cjs[name], values, `${name} CJS`);
    assert.equal(Object.isFrozen(cjs[name]), true, `${name} frozen`);
    assert.equal(esm[name], cjs[name], `${name} ESM`);
  }
  const source = readFileSync(new URL('../src/writing-review.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from ['"](?:@prisma\/client|@nestjs\/[^'"]+|react)['"]/);
  assert.doesNotMatch(source, /export\s+\*|as unknown as|@ts-ignore/);

  const names = Object.keys(expectedReview).join(', ');
  const code = `
    import { ${names} } from '@ai-novel/shared-types';
    if (WRITING_REVIEW_CATEGORIES.length !== 6 || WRITING_REVIEW_SEVERITIES.length !== 3
      || WRITING_REVIEW_ITEM_STATUSES.length !== 3 || WRITING_REVIEW_EVIDENCE_SOURCE_TYPES.length !== 7) process.exit(1);
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: new URL('../../../apps/web/', import.meta.url), encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);

  compileFixture(new URL('writing-review-types.ts', import.meta.url).pathname, `
    import type {
      GeneratedDraft,
      GenerateWritingReviewInput,
      UpdateWritingReviewItemStatusInput,
      WritingReviewCategory,
      WritingReviewSeverity,
      WritingReviewItemStatus,
      WritingReviewEvidenceSourceType,
      WritingReviewEvidenceRef,
      WritingReviewIssue,
      WritingReviewDraftPayload,
      WritingReviewDraftMetadata,
    } from '../src';
    const category: WritingReviewCategory = 'pov_leak';
    const severity: WritingReviewSeverity = 'blocker';
    const status: WritingReviewItemStatus = 'resolved';
    const sourceType: WritingReviewEvidenceSourceType = 'memory_record';
    const ref: WritingReviewEvidenceRef = { sourceType, sourceId: 'mem-1', label: '秘密条目' };
    const issue: WritingReviewIssue = {
      id: 'det_cliche_1', category, severity, title: '标题', quote: '原句',
      paragraphIndex: 0, startOffset: 0, endOffset: 2, reason: '原因',
      evidenceRef: ref, suggestion: '建议', origin: 'deterministic',
    };
    const payload: WritingReviewDraftPayload = {
      targetKind: 'scene', chapterId: 'ch-1', sceneId: 'sc-1', baseVersionId: 'ver-1',
      summary: '总结', issues: [issue],
    };
    const metadata: WritingReviewDraftMetadata = {
      intent: 'review_writing', schemaVersion: 1, targetKind: 'scene',
      chapterId: 'ch-1', sceneId: 'sc-1', baseVersionId: 'ver-1',
      deterministicCount: 1, llmCount: 0, totalCount: 1, itemStatuses: { [issue.id]: status },
    };
    const reviewInput: GenerateWritingReviewInput = {
      chapterId: 'ch-1', sceneId: 'sc-1', excludedMemoryIds: ['mem-1'], targetWordCount: 1500, temperature: 0.25,
    };
    const statusInput: UpdateWritingReviewItemStatusInput = { status: 'ignored' };
    const staleFlag: GeneratedDraft['isStale'] = true;
    // @ts-expect-error Invalid review category.
    const badCategory: WritingReviewCategory = 'grammar';
    // @ts-expect-error Invalid review severity.
    const badSeverity: WritingReviewSeverity = 'info';
    // @ts-expect-error Invalid review status.
    const badStatus: WritingReviewItemStatus = 'closed';
    // @ts-expect-error Invalid evidence source type.
    const badSource: WritingReviewEvidenceSourceType = 'chapter';
    // @ts-expect-error chapterId is required.
    const badReviewInput: GenerateWritingReviewInput = { sceneId: 'sc-1' };
    void [payload, metadata, reviewInput, statusInput, staleFlag, badCategory, badSeverity, badStatus, badSource, badReviewInput];
  `);
});

test('manuscript constants expose frozen CJS and native Node ESM named exports and public types', async () => {
  const cjs = require('../dist/index.js');
  const esm = await import('../dist/index.js');
  const expectedManuscript = {
    MANUSCRIPT_CONTENT_SOURCES: ['chapter_version', 'scenes_fallback', 'empty'],
    MANUSCRIPT_READINESS_SEVERITIES: ['blocker', 'warning', 'info'],
    MANUSCRIPT_READINESS_ISSUE_TYPES: [
      'empty_chapter',
      'unassembled_chapter',
      'stale_assembly',
      'missing_scene_content',
      'missing_chapter_summary',
      'stale_chapter_summary',
      'open_review_blockers',
      'unclosed_high_priority_threads',
    ],
  };
  for (const [name, values] of Object.entries(expectedManuscript)) {
    assert.deepEqual(cjs[name], values, `${name} CJS`);
    assert.equal(Object.isFrozen(cjs[name]), true, `${name} frozen`);
    assert.equal(esm[name], cjs[name], `${name} ESM`);
  }
  const source = readFileSync(new URL('../src/manuscript.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from ['"](?:@prisma\/client|@nestjs\/[^'"]+|react)['"]/);
  assert.doesNotMatch(source, /export\s+\*|as unknown as|@ts-ignore/);

  const names = Object.keys(expectedManuscript).join(', ');
  const code = `
    import { ${names} } from '@ai-novel/shared-types';
    if (MANUSCRIPT_CONTENT_SOURCES.length !== 3
      || MANUSCRIPT_READINESS_SEVERITIES.length !== 3
      || MANUSCRIPT_READINESS_ISSUE_TYPES.length !== 8) process.exit(1);
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: new URL('../../../apps/web/', import.meta.url), encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);

  compileFixture(new URL('manuscript-types.ts', import.meta.url).pathname, `
    import type {
      ManuscriptContentSource,
      ManuscriptReadinessSeverity,
      ManuscriptReadinessIssueType,
      ManuscriptTocChapter,
      ManuscriptTocVolume,
      ManuscriptTocResponse,
      ManuscriptReadChapter,
      ManuscriptReadVolume,
      ManuscriptReadResponse,
      ManuscriptReadinessIssue,
      ManuscriptReadinessSummary,
      ManuscriptReadinessResponse,
    } from '../src';
    const source: ManuscriptContentSource = 'scenes_fallback';
    const severity: ManuscriptReadinessSeverity = 'blocker';
    const issueType: ManuscriptReadinessIssueType = 'open_review_blockers';
    const tocChapter: ManuscriptTocChapter = {
      chapterId: 'ch-1', volumeId: null, orderIndex: 0, title: '第一章', status: 'draft',
      currentVersionId: null, hasContent: true, contentSource: source, wordCount: 120,
      sceneCount: 2, completedSceneCount: 1, hasConfirmedSummary: false,
      isSummaryStale: false, needsAssembly: true, updatedAt: '2026-12-20T00:00:00.000Z',
    };
    const tocVolume: ManuscriptTocVolume = {
      volumeId: null, title: '未分卷', orderIndex: null, chapterCount: 1,
      writtenChapterCount: 1, wordCount: 120, chapters: [tocChapter],
    };
    const toc: ManuscriptTocResponse = {
      projectId: 'p-1', projectTitle: '书名', includeArchived: false,
      summary: {
        totalVolumes: 0, totalChapters: 1, writtenChapters: 1, assembledChapters: 0,
        confirmedSummaryChapters: 0, totalWordCount: 120,
      },
      volumes: [tocVolume],
    };
    const readChapter: ManuscriptReadChapter = {
      chapterId: 'ch-1', volumeId: null, orderIndex: 0, title: '第一章', status: 'draft',
      currentVersionId: null, contentSource: source, content: '场景正文', wordCount: 4,
      sceneCount: 1, usedSceneIds: ['sc-1'], updatedAt: '2026-12-20T00:00:00.000Z',
    };
    const readVolume: ManuscriptReadVolume = {
      volumeId: null, title: '未分卷', orderIndex: null, wordCount: 4, chapters: [readChapter],
    };
    const readRes: ManuscriptReadResponse = {
      projectId: 'p-1', projectTitle: '书名', totalChapters: 1, totalWordCount: 4,
      offset: 0, limit: 20, hasMore: false, volumes: [readVolume],
    };
    const issue: ManuscriptReadinessIssue = {
      type: issueType, severity, targetType: 'scene', targetId: 'sc-1',
      volumeId: null, chapterId: 'ch-1', chapterOrderIndex: 0, chapterTitle: '第一章',
      sceneId: 'sc-1', title: '阻塞', message: '存在未处理阻塞项',
    };
    const summary: ManuscriptReadinessSummary = {
      totalChapters: 1, writtenChapters: 1, totalWordCount: 4,
      blockerCount: 1, warningCount: 0, infoCount: 0, readyForPublication: false,
    };
    const readiness: ManuscriptReadinessResponse = {
      projectId: 'p-1', projectTitle: '书名', includeArchived: false,
      summary, issues: [issue],
    };
    // @ts-expect-error Invalid content source.
    const badSource: ManuscriptContentSource = 'draft';
    // @ts-expect-error Invalid readiness severity.
    const badSeverity: ManuscriptReadinessSeverity = 'suggestion';
    // @ts-expect-error Invalid readiness issue type.
    const badIssueType: ManuscriptReadinessIssueType = 'missing_volume';
    void [toc, readRes, readiness, badSource, badSeverity, badIssueType];
  `);
});

test('project search contracts export frozen constants and public types cleanly', async () => {
  const cjs = require('../dist/index.js');
  const esm = await import('../dist/index.js');
  const expectedSearch = {
    SEARCH_SCOPES: ['chapters', 'scenes', 'entities', 'memories', 'plans'],
    SEARCH_HIT_TYPES: [
      'chapter',
      'scene',
      'character',
      'location',
      'faction',
      'species',
      'story_item',
      'ability',
      'world_rule',
      'world_item',
      'memory',
      'volume',
      'chapter_plan',
      'scene_plan',
    ],
  };
  for (const [name, values] of Object.entries(expectedSearch)) {
    assert.deepEqual(cjs[name], values, `${name} CJS`);
    assert.equal(Object.isFrozen(cjs[name]), true, `${name} frozen`);
    assert.equal(esm[name], cjs[name], `${name} ESM`);
  }
  const source = readFileSync(new URL('../src/search.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from ['"](?:@prisma\/client|@nestjs\/[^'"]+|react)['"]/);
  assert.doesNotMatch(source, /export\s+\*|as unknown as|@ts-ignore/);

  const code = `
    import { SEARCH_SCOPES, SEARCH_HIT_TYPES } from '@ai-novel/shared-types';
    if (SEARCH_SCOPES.length !== 5 || SEARCH_HIT_TYPES.length !== 14) process.exit(1);
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: new URL('../../../apps/web/', import.meta.url), encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);

  compileFixture(new URL('search-types.ts', import.meta.url).pathname, `
    import type {
      SearchScope,
      SearchHitType,
      SearchHitItem,
      ProjectSearchResponse,
    } from '../src';
    const scope: SearchScope = 'entities';
    const hitType: SearchHitType = 'character';
    const item: SearchHitItem = {
      scope,
      hitType,
      id: 'char-1',
      title: '陈默',
      subtitle: '配角',
      chapterId: null,
      sceneId: null,
      volumeId: null,
      matchedField: 'aliases',
      snippet: '陈老先生',
      score: 80,
      updatedAt: '2026-12-20T00:00:00.000Z',
    };
    const response: ProjectSearchResponse = {
      projectId: 'proj-1',
      query: '老陈',
      scopes: ['chapters', 'entities'],
      limit: 20,
      total: 1,
      totalsByScope: { chapters: 0, entities: 1 },
      items: [item],
    };
    // @ts-expect-error Invalid search scope.
    const badScope: SearchScope = 'knowledge_chunks';
    // @ts-expect-error Invalid search hit type.
    const badHitType: SearchHitType = 'draft';
    void [response, badScope, badHitType];
  `);
});

test('generation analytics contracts export public types cleanly', () => {
  const source = readFileSync(new URL('../src/generation.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from ['"](?:@prisma\/client|@nestjs\/[^'"]+|react)['"]/);
  assert.doesNotMatch(source, /export\s+\*|as unknown as|@ts-ignore/);

  compileFixture(new URL('generation-analytics-types.ts', import.meta.url).pathname, `
    import type {
      GenerationTokenUsageTotals,
      GenerationAnalyticsSummary,
      GenerationAnalyticsByTaskTypeItem,
      GenerationAnalyticsByModelItem,
      GenerationAnalyticsByDayItem,
      GenerationAnalyticsByChapterItem,
      ProjectGenerationAnalyticsResponse,
    } from '../src';
    const tokenUsage: GenerationTokenUsageTotals = {
      promptTokens: 120,
      completionTokens: 80,
      totalTokens: 200,
    };
    const summary: GenerationAnalyticsSummary = {
      totalTasks: 3,
      completedTasks: 2,
      failedTasks: 1,
      cancelledTasks: 0,
      runningTasks: 0,
      pendingTasks: 0,
      totalAttempts: 4,
      retryAttempts: 1,
      successRate: 0.6667,
      avgDurationMs: 1250,
      tokenUsage,
    };
    const byTaskType: GenerationAnalyticsByTaskTypeItem = {
      type: 'generateScene',
      taskCount: 2,
      completedCount: 1,
      failedCount: 1,
      cancelledCount: 0,
      attemptCount: 3,
      avgDurationMs: 1400,
      tokenUsage,
    };
    const byModel: GenerationAnalyticsByModelItem = {
      providerId: 'prov-1',
      providerName: 'Magpie Local',
      providerType: 'magpie',
      model: 'gpt-4o-mini',
      taskCount: 3,
      attemptCount: 4,
      tokenUsage,
    };
    const byDay: GenerationAnalyticsByDayItem = {
      date: '2026-12-20',
      taskCount: 3,
      completedCount: 2,
      failedCount: 1,
      tokenUsage,
    };
    const byChapter: GenerationAnalyticsByChapterItem = {
      chapterId: 'ch-1',
      chapterTitle: '第一章 雨夜',
      orderIndex: 0,
      taskCount: 2,
      tokenUsage,
    };
    const response: ProjectGenerationAnalyticsResponse = {
      projectId: 'proj-1',
      range: {
        days: 30,
        from: '2026-11-20T00:00:00.000Z',
        to: '2026-12-20T00:00:00.000Z',
      },
      summary,
      byTaskType: [byTaskType],
      byModel: [byModel],
      byDay: [byDay],
      topChapters: [byChapter],
    };
    // @ts-expect-error Invalid generation task type.
    const badTaskType: GenerationAnalyticsByTaskTypeItem = { ...byTaskType, type: 'unknownTask' };
    // @ts-expect-error Missing totalTokens.
    const badTokens: GenerationTokenUsageTotals = { promptTokens: 1, completionTokens: 2 };
    void [response, badTaskType, badTokens];
  `);
});

test('ai-tools contracts expose frozen runtime arrays, explicit exports, and strict types', async () => {
  const cjs = require('../dist/index.js');
  const esm = await import('../dist/index.js');
  assert.deepEqual(cjs.AI_TOOL_NAMES, [
    'get_project_bible', 'list_assets_index', 'get_asset_profile', 'get_entity_network',
    'search_story', 'read_story_excerpt', 'query_memories', 'check_continuity_rules',
  ]);
  assert.deepEqual(cjs.AI_TOOL_MODES, ['off', 'auto']);
  assert.deepEqual(cjs.AI_TOOL_KINDS, ['read', 'verify']);
  assert.deepEqual(cjs.AI_TOOL_ACTIVITY_PHASES, ['calling', 'completed', 'degraded']);
  for (const name of ['AI_TOOL_NAMES', 'AI_TOOL_MODES', 'AI_TOOL_KINDS', 'AI_TOOL_ACTIVITY_PHASES']) {
    assert.ok(Object.isFrozen(cjs[name]));
    assert.deepEqual(esm[name], cjs[name]);
  }
  const source = readFileSync(new URL('../src/ai-tools.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from ['"](?:@prisma\/client|@nestjs\/[^'"]+|react)['"]/);
  assert.doesNotMatch(source, /export\s+\*|as unknown as|@ts-ignore/);

  const code = `
    import { AI_TOOL_NAMES, AI_TOOL_MODES, AI_TOOL_KINDS } from '@ai-novel/shared-types';
    if (AI_TOOL_NAMES.length !== 8 || AI_TOOL_MODES.length !== 2 || AI_TOOL_KINDS.length !== 2) process.exit(1);
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: new URL('../../../apps/web/', import.meta.url), encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);

  compileFixture(new URL('ai-tools-types.ts', import.meta.url).pathname, `
    import type {
      AiToolName, AiToolMode, AiToolKind, AiToolActivityPhase,
      AiToolSourceRef, AiToolError, AiToolCallTraceItem, AiToolActivityEvent,
      GenerationProgress, GenerationInput, GenerationSseEvent,
    } from '../src';
    const toolName: AiToolName = 'get_asset_profile';
    const toolMode: AiToolMode = 'auto';
    const kind: AiToolKind = 'read';
    const phase: AiToolActivityPhase = 'calling';
    const ref: AiToolSourceRef = { type: 'character', id: 'char-1', label: '林渊' };
    const err: AiToolError = {
      code: 'VALIDATION_FAILED', message: '缺少 assetType', retryable: true, action: '补充 assetType 后重试', fields: ['assetType'],
    };
    const trace: AiToolCallTraceItem = {
      round: 1, callId: 'call-1', toolName, summary: '查阅人物档案', ok: true, resultChars: 120, durationMs: 12, sourceRefs: [ref],
    };
    const activity: AiToolActivityEvent = { phase, round: 1, toolName, summary: '查阅人物档案' };
    const progress: GenerationProgress = {
      taskId: 't-1', sequence: 2, status: 'running', text: '', startedAt: '2026-12-20T00:00:00.000Z',
      toolActivity: activity, toolCallCount: 1,
    };
    const input: GenerationInput = { instruction: '核查设定', toolMode };
    const sse: GenerationSseEvent = { type: 'tool_activity', activity, toolCallCount: 1 };
    // @ts-expect-error Unknown tool name.
    const badTool: AiToolName = 'write_database';
    // @ts-expect-error Unsupported tool mode.
    const badMode: AiToolMode = 'forced';
    void [kind, err, trace, progress, input, sse, badTool, badMode];
  `);
});



