import { dirname, join, normalize, relative } from 'node:path';

const publicTargets = {
  'chapters:ai-drafts': ['api', 'types'],
  'chapters:entities': ['api', 'types'],
  'chapters:scenes': ['api', 'types'],
  'scenes:chapters': ['api', 'types'],
  'scenes:entities': ['api', 'types'],
  'relationships:entities': ['api', 'types', 'relationships', 'relationshipQuery'],
  'entities:chapters': ['api', 'types'],
  'planning:chapters': ['api', 'types'],
  'projects:ai-drafts': ['api', 'types'],
  'projects:chapters': ['ChapterWorkspace'],
  'projects:planning': ['PlanningWorkspace'],
  'projects:scenes': ['SceneWorkspace'],
  'projects:relationships': ['RelationshipWorkspace'],
  'projects:entities': ['config', 'AssetsModule', 'EntityModule'],
  'settings:llm-provider': ['LlmProviderSettings'],
};

function parts(file) {
  return normalize(file).split('/');
}

function layer(file) {
  return parts(file)[0];
}

export function checkImportBoundary(from, target, typeOnly = false) {
  const sourceParts = parts(from);
  const targetParts = parts(target);
  const sourceLayer = layer(from);
  const targetLayer = layer(target);
  if (sourceLayer === 'shared' && targetLayer !== 'shared' && targetLayer !== 'assets') {
    return `shared must not import ${targetLayer}`;
  }
  if (sourceLayer === 'features' && ['pages', 'app'].includes(targetLayer)) {
    return `feature must not import ${targetLayer}`;
  }
  if (sourceLayer === 'pages' && targetLayer === 'app') return 'page must not import app layer';
  if (sourceLayer !== 'features' || targetLayer !== 'features' || sourceParts[1] === targetParts[1]) return;
  if (target.endsWith('.css')) return 'feature must not import another feature stylesheet';
  const key = `${sourceParts[1]}:${targetParts[1]}`;
  const entry = targetParts.slice(2).join('/').replace(/\.(ts|tsx)$/, '');
  if (!publicTargets[key]?.includes(entry)) return `unexpected cross-feature internal import: ${target}`;
  if (entry === 'types' && !typeOnly) return 'cross-feature types require import type';
  if (sourceParts[1] === 'projects' && targetParts[1] !== 'ai-drafts'
    && from !== 'features/projects/workspace/ProjectWorkspace.tsx') {
    return 'project feature composition belongs to ProjectWorkspace';
  }
}

export function importTargets(source, from, srcRoot) {
  // Cover static imports, re-exports and literal dynamic imports. The latter
  // must obey the same boundary as an eager import.
  const patterns = [
    /\b(import|export)\s+(type\s+)?(?:[^'";]+?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  const targets = [];
  for (const [index, pattern] of patterns.entries()) {
    for (const match of source.matchAll(pattern)) {
      const specifier = index === 0 ? match[3] : match[1];
      if (!specifier.startsWith('.')) continue;
      const target = normalize(join(dirname(join(srcRoot, from)), specifier));
      const rel = relative(srcRoot, target);
      if (rel.startsWith('..')) continue;
      targets.push({ target: rel, typeOnly: index === 0 && Boolean(match[2]) });
    }
  }
  return targets;
}

export function checkGlobalStyles(file, source) {
  if (file === 'app/designTokens.css') return;
  if (!file.startsWith('app/') || !file.endsWith('.css')) return;
  if (/--spirit-(?:canvas|ink|page-gutter)\s*:/.test(source)) return 'theme tokens belong to designTokens.css';
  if (/\.(?:spirit-(?:chapter|scene|planning|entity|character|dossier|library|project-ai)|project-(?:shelf|create)|planning-workspace|chapter-workspace)/.test(source)) {
    return 'business selectors must belong to their feature stylesheet';
  }
}
