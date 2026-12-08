import { dirname, join, normalize, relative } from 'node:path';
import ts from 'typescript';

export const publicTargets = {
  'chapters:ai-drafts': ['api', 'types', 'useGenerationStream', 'useAiDraftWorkflow'],
  'chapters:entities': ['api', 'types'],
  'relationships:entities': ['api', 'types', 'relationships', 'relationshipQuery'],
  'relationships:chapters': ['api', 'sceneApi'],
  'entities:chapters': ['api', 'types'],
  'entities:ai-drafts': ['api', 'types'],
  'planning:ai-drafts': ['api', 'types', 'useGenerationStream', 'useAiDraftWorkflow'],
  'planning:chapters': ['api', 'types'],
  'projects:ai-drafts': ['api', 'types', 'useGenerationStream'],
  'projects:chapters': ['ChapterWorkspace'],
  'projects:planning': ['PlanningWorkspace'],
  'projects:relationships': ['RelationshipWorkspace'],
  'projects:entities': ['config', 'AssetsModule', 'EntityModule'],
  'projects:story-preparation': ['StoryPreparationWorkspace'],
  'story-preparation:ai-drafts': ['api', 'types', 'useGenerationStream'],
  'story-preparation:entities': ['api', 'types', 'relationshipQuery'],
  'story-preparation:chapters': ['api', 'sceneApi'],
  'story-preparation:projects': ['types'],
  'settings:llm-provider': ['LlmProviderSettings'],
};

function toPosix(file) {
  return normalize(file).replaceAll('\\', '/');
}

function parts(file) {
  return toPosix(file).split('/');
}

function layer(file) {
  return parts(file)[0];
}

export function checkImportBoundary(from, target, typeOnly = false) {
  const normalizedFrom = toPosix(from);
  const normalizedTarget = toPosix(target);
  const sourceParts = parts(normalizedFrom);
  const targetParts = parts(normalizedTarget);
  const sourceLayer = layer(normalizedFrom);
  const targetLayer = layer(normalizedTarget);
  if (sourceLayer === 'shared' && targetLayer !== 'shared' && targetLayer !== 'assets') {
    return `shared must not import ${targetLayer}`;
  }
  if (sourceLayer === 'features' && ['pages', 'app'].includes(targetLayer)) {
    return `feature must not import ${targetLayer}`;
  }
  if (sourceLayer === 'features' && /\/(?:workbenchShell|semiTheme|paperPrimitives)\.css$/.test(normalizedTarget)) {
    return 'feature must not import a global shared stylesheet; use the main.tsx entry';
  }
  if (sourceLayer === 'pages' && targetLayer === 'app') return 'page must not import app layer';
  if (sourceLayer !== 'features' || targetLayer !== 'features' || sourceParts[1] === targetParts[1]) return;
  if (normalizedTarget.endsWith('.css')) return 'feature must not import another feature stylesheet';
  const key = `${sourceParts[1]}:${targetParts[1]}`;
  const entry = targetParts.slice(2).join('/').replace(/\.(ts|tsx)$/, '');
  if (!publicTargets[key]?.includes(entry)) return `unexpected cross-feature internal import: ${normalizedTarget}`;
  if (entry === 'types' && !typeOnly) return 'cross-feature types require import type';
  if (sourceParts[1] === 'projects' && targetParts[1] !== 'ai-drafts'
    && normalizedFrom !== 'features/projects/workspace/ProjectWorkspace.tsx') {
    return 'project feature composition belongs to ProjectWorkspace';
  }
}

export function importTargets(source, from, srcRoot) {
  const targets = [];
  function add(specifier, typeOnly = false) {
    if (!specifier.startsWith('.')) return;
    const target = normalize(join(dirname(join(srcRoot, from)), specifier));
    const rel = toPosix(relative(srcRoot, target));
    if (rel.startsWith('..')) return;
    targets.push({ target: rel, typeOnly });
  }
  if (from.endsWith('.css')) {
    // CSS imports may be quoted directly or wrapped in url(), followed by a
    // media/layer condition. Comments are whitespace, never import syntax.
    const css = source.replace(/\/\*[\s\S]*?\*\//g, ' ');
    for (const match of css.matchAll(/@import\s+(?:url\(\s*(?:['"]([^'"]+)['"]|([^)\s]+))\s*\)|['"]([^'"]+)['"])/gi)) {
      add(match[1] ?? match[2] ?? match[3]);
    }
    return targets;
  }
  const ast = ts.createSourceFile(from, source, ts.ScriptTarget.Latest, true,
    from.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const named = clause?.namedBindings;
      const typeOnly = Boolean(clause?.isTypeOnly || (!clause?.name && named
        && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every(item => item.isTypeOnly)));
      add(node.moduleSpecifier.text, typeOnly);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const named = node.exportClause;
      add(node.moduleSpecifier.text, Boolean(node.isTypeOnly || (named
        && ts.isNamedExports(named) && named.elements.length > 0 && named.elements.every(item => item.isTypeOnly))));
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
      add(node.arguments[0].text);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
      && ts.isStringLiteral(node.argument.literal)) {
      add(node.argument.literal.text, true);
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return targets;
}

export function checkGlobalStyles(file, source) {
  const normalized = toPosix(file);
  if (normalized === 'app/designTokens.css') return;
  if (!normalized.startsWith('app/') || !normalized.endsWith('.css')) return;
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
  if (/--spirit-[\w-]+\s*:/.test(css)) return 'theme tokens belong to designTokens.css';
  if (/\.(?:spirit-(?:chapter|scene|planning|plan-|entity|character|world-|assets|dossier|library|shelf|project-ai|ai-create|create-|relation|provider|settings)|project-(?:shelf|create)|planning-workspace|chapter-workspace)/.test(css)) {
    return 'business selectors must belong to their feature stylesheet';
  }
}
