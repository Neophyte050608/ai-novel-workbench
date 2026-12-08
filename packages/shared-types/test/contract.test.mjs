import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import ts from 'typescript';

const require = createRequire(import.meta.url);
function compileFixture(file, fixture, frozen = new Map()) {
  const options = {
    strict: true, noEmit: true, skipLibCheck: true, target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
  };
  const host = ts.createCompilerHost(options);
  const fileExists = host.fileExists.bind(host);
  host.fileExists = (name) => frozen.has(name) || fileExists(name);
  const readFile = host.readFile.bind(host);
  host.readFile = (name) => frozen.get(name) ?? readFile(name);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (name, ...args) => name === file
    ? ts.createSourceFile(file, fixture, options.target, true)
    : frozen.has(name) ? ts.createSourceFile(name, frozen.get(name), options.target, true)
      : getSourceFile(name, ...args);
  const program = ts.createProgram([file, new URL('../../../apps/web/node_modules/vite/client.d.ts', import.meta.url).pathname], options, host);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(diagnostics.length, 0, ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => process.cwd(), getCanonicalFileName: (name) => name, getNewLine: () => '\n',
  }));
}
const expected = [
  'generateProjectProfile', 'generateStoryEntities', 'generateVolumes',
  'generateChapterPlans', 'generateChapterPlan', 'generateChapterScenes',
  'generateScenePlan', 'generateScene', 'summarizeScene', 'generateChapter',
  'polishChapter', 'rewriteChapter', 'summarizeChapter',
];

test('CJS and native Node ESM expose the active registry and existing named exports', async () => {
  const cjs = require('../dist/index.js');
  assert.deepEqual(cjs.GENERATION_TASK_TYPES, expected);
  const esm = await import('../dist/index.js');
  assert.deepEqual(esm.GENERATION_TASK_TYPES, expected);
  assert.equal(esm.characterRelationshipCategory('friend'), 'friend');
  assert.equal(esm.characterRoleOptions[0].value, 'protagonist');
  // Static named-import syntax uses Node's CJS analysis, independent of Vite/tsx.
  const result = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { GENERATION_TASK_TYPES, storyFieldIssues, characterRoleOptions } from './dist/index.js'; if (GENERATION_TASK_TYPES.length !== 13 || typeof storyFieldIssues !== 'function' || characterRoleOptions.length !== 4) process.exit(1);",
  ], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const packageImport = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { GENERATION_TASK_TYPES, characterRelationshipCategory } from '@ai-novel/shared-types'; if (GENERATION_TASK_TYPES.length !== 13 || characterRelationshipCategory('friend') !== 'friend') process.exit(1);",
  ], { cwd: new URL('../../../apps/web/', import.meta.url), encoding: 'utf8' });
  assert.equal(packageImport.status, 0, packageImport.stderr);
});

test('HTTP/internal dates, null scope, unknown JSON and consumer compatibility compile', () => {
  const result = spawnSync('pnpm', ['exec', 'tsc', '--noEmit', '--strict',
    '--target', 'ES2022', '--module', 'ESNext', '--moduleResolution', 'Bundler',
    '--skipLibCheck', '../../apps/web/node_modules/vite/client.d.ts', 'test/contracts.ts',
  ], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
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
    const originalPath = new URL(source, root).pathname;
    const frozenPath = new URL(`frozen-${index}.ts`, import.meta.url).pathname;
    const original = before.stdout
      .replace(/from '(\.[^']+)'/g, (_, value) => `from '${new URL(value, `file://${originalPath}`).pathname}'`)
      .replace(/import\('@ai-novel\/shared-types'\)/g, `import('${new URL('../src', import.meta.url).pathname}')`);
    frozen.set(frozenPath, original);
    fixture += `import type * as Frozen${index} from '${frozenPath}';\n`;
    for (const name of names) {
      if (name === 'GeneratedDraft') {
        fixture += `type CorrectedScope = Assert<Extends<Shared.GeneratedDraft['projectId'], string | null>>;\n`;
        fixture += `type DraftRest = Assert<Extends<Omit<Shared.GeneratedDraft, 'projectId'>, Omit<Frozen${index}.GeneratedDraft, 'projectId'>>>;\n`;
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

test('historical database tasks stay separate from the 13 active tasks', () => {
  const schema = readFileSync(new URL('../../../apps/api/prisma/schema.prisma', import.meta.url), 'utf8');
  const values = schema.match(/enum GenerationTaskType \{([^}]+)\}/)[1].trim().split(/\s+/);
  assert.equal(values.length, 15);
  assert.deepEqual(values.filter((value) => !expected.includes(value)), ['continueChapter', 'extractFacts']);
});

test('shared core stays pure and within the specified source budgets', () => {
  const limits = { common: 50, generation: 80, drafts: 160, writing: 160, entities: 180 };
  let total = 0;
  for (const name of [...Object.keys(limits), 'index', 'story-preparation']) {
    const text = readFileSync(new URL(`../src/${name}.ts`, import.meta.url), 'utf8');
    const lines = text.split(/\r?\n/).length;
    total += lines;
    if (name in limits) assert.ok(lines <= limits[name], `${name}: ${lines} > ${limits[name]}`);
    assert.doesNotMatch(text, /from ['"](?:@prisma\/client|@nestjs\/[^'"]+|react)['"]/);
    assert.doesNotMatch(text, /export\s+\*|as unknown as|@ts-ignore/);
  }
  assert.ok(total <= 800, `shared core total: ${total}`);
});
