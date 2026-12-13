import { strict as assert } from 'node:assert';
import { relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

type Graph = Map<string, Set<string>>;

function addDependency(graph: Graph, from: string, to: string) {
  const dependencies = graph.get(from) ?? new Set<string>();
  dependencies.add(to);
  graph.set(from, dependencies);
}

function assertAcyclic(graph: Graph) {
  const complete = new Set<string>();
  const active = new Set<string>();

  function visit(node: string) {
    if (complete.has(node)) return;
    assert.ok(!active.has(node), `Circular dependency: ${[...active, node].join(' → ')}`);
    active.add(node);
    for (const dependency of graph.get(node) ?? []) visit(dependency);
    active.delete(node);
    complete.add(node);
  }

  for (const node of graph.keys()) visit(node);
}

test('backend source files and business modules have acyclic dependencies', () => {
  const root = __dirname;
  const sourceFiles = ts.sys.readDirectory(root, ['.ts'], undefined, ['**/*.ts']).filter((file) => !file.endsWith('.spec.ts'));
  const sourcePaths = new Set(sourceFiles.map((file) => resolve(file)));
  const files: Graph = new Map();
  const modules: Graph = new Map();
  const moduleName = (path: string) => path.split(sep)[0] === 'modules' ? path.split(sep)[1] : undefined;

  for (const file of sourceFiles) {
    const from = relative(root, file);
    const source = ts.sys.readFile(file)!;
    for (const { fileName } of ts.preProcessFile(source, true, true).importedFiles) {
      if (!fileName.startsWith('.')) continue;
      const resolved = ts.resolveModuleName(fileName, file, { moduleResolution: ts.ModuleResolutionKind.Node10 }, ts.sys).resolvedModule;
      if (!resolved || !sourcePaths.has(resolve(resolved.resolvedFileName))) continue;
      const to = relative(root, resolved.resolvedFileName);
      addDependency(files, from, to);
      const fromModule = moduleName(from);
      const toModule = moduleName(to);
      if (fromModule && toModule && fromModule !== toModule) addDependency(modules, fromModule, toModule);
    }
  }

  assert.ok(files.size > 0 && modules.size > 0, 'expected to resolve backend dependencies');
  console.log(`backend dependency graph: files=${files.size}, modules=${modules.size}`);
  assertAcyclic(files);
  assertAcyclic(modules);
});

test('context, chapter and draft services access their owned Prisma models', () => {
  const boundaries = [
    { path: 'modules/context-builder/context-builder.service.ts', models: ['contextSnapshot'] },
    { path: 'modules/chapters/chapters.service.ts', models: ['chapter', 'chapterVersion', 'chapterSummary'] },
    { path: 'modules/ai-drafts/ai-drafts.service.ts', models: ['generatedDraft'] },
  ];
  for (const { path, models } of boundaries) {
    const source = ts.createSourceFile(path, ts.sys.readFile(resolve(__dirname, path))!, ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node) {
      if (ts.isPropertyAccessExpression(node)) {
        const client = node.expression.getText(source);
        if (['this.prisma', 'tx', 'client'].includes(client) && !node.name.text.startsWith('$')) {
          assert.ok(models.includes(node.name.text), `${path} reads or writes ${node.name.text} outside its domain`);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
});

test('NovelMemory has zero dependencies on other business modules', () => {
  const root = resolve(__dirname, 'modules/novel-memory');
  const files = ts.sys.readDirectory(root, ['.ts'], undefined, ['**/*.ts']).filter(file => !file.endsWith('.spec.ts'));
  assert.ok(files.some(file => file.endsWith('novel-memory.module.ts')), 'NovelMemoryModule must exist');
  for (const file of files) {
    for (const { fileName } of ts.preProcessFile(ts.sys.readFile(file)!, true, true).importedFiles) {
      if (!fileName.startsWith('.')) continue;
      const resolved = ts.resolveModuleName(fileName, file, { moduleResolution: ts.ModuleResolutionKind.Node10 }, ts.sys).resolvedModule;
      assert.ok(resolved, `unresolved import ${fileName}`);
      const path = relative(resolve(__dirname), resolved.resolvedFileName);
      assert.ok(path.startsWith(`modules${sep}novel-memory${sep}`) || path.startsWith(`infrastructure${sep}prisma${sep}`) || path.startsWith(`common${sep}`),
        `NovelMemory imports ${path} outside its independent boundary`);
    }
  }
});
