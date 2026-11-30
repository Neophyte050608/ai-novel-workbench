import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';

const cwd = process.cwd();
const root = cwd.endsWith('/apps/web') ? join(cwd, '../..') : cwd;
const srcRoot = join(root, 'apps/web/src');
const errors = [];

function walk(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) return walk(path);
    return /\.(ts|tsx|css)$/.test(path) ? [path] : [];
  });
}

function featureName(file) {
  const rel = normalize(relative(srcRoot, file));
  const parts = rel.split('/');
  return parts[0] === 'features' ? parts[1] : undefined;
}

function layerOf(file) {
  const rel = normalize(relative(srcRoot, file));
  if (rel.startsWith('app/')) return 'app';
  if (rel.startsWith('pages/')) return 'pages';
  if (rel.startsWith('features/')) return 'features';
  if (rel.startsWith('shared/')) return 'shared';
  return 'other';
}

function resolveImport(fromFile, specifier) {
  if (!specifier.startsWith('.')) return undefined;
  const target = normalize(join(dirname(fromFile), specifier));
  if (!target.startsWith(srcRoot)) return undefined;
  return target;
}

function report(file, message) {
  errors.push(`${relative(root, file)}: ${message}`);
}

for (const file of walk(srcRoot)) {
  const rel = relative(root, file);
  const source = readFileSync(file, 'utf8');
  const layer = layerOf(file);
  const importRegex = /import\s+(?:type\s+)?(?:[^'"]+\s+from\s+)?['"]([^'"]+)['"]/g;
  for (const match of source.matchAll(importRegex)) {
    const target = resolveImport(file, match[1]);
    if (!target) continue;
    const targetLayer = layerOf(target);
    const sourceFeature = featureName(file);
    const targetFeature = featureName(target);
    if (sourceFeature && targetFeature && sourceFeature !== targetFeature) {
      const allowed = new Set([
        // Workspace-level orchestration composes feature modules.
        'projects:chapters', 'projects:planning', 'projects:scenes', 'projects:entities', 'projects:relationships', 'projects:settings', 'projects:ai-drafts',
        // Writing modules read related entity catalogs and scene resources through their public APIs.
        'chapters:ai-drafts', 'chapters:entities', 'chapters:scenes',
        'scenes:chapters', 'scenes:entities',
        'relationships:entities',
        // Entity sub-resources expose chapter lookup options by id/title only.
        'entities:chapters',
        // Planning can create a formal chapter from a confirmed plan.
        'planning:chapters',
        // Settings route composes the provider settings panel.
        'settings:llm-provider',
      ]);
      const key = `${sourceFeature}:${targetFeature}`;
      if (!allowed.has(key)) report(file, `unexpected cross-feature import into ${targetFeature}: ${match[1]}`);
    }
    if (layer === 'shared' && targetLayer === 'features') report(file, `shared must not import feature module: ${match[1]}`);
    if (layer === 'features' && (targetLayer === 'pages' || targetLayer === 'app')) report(file, `feature must not import ${targetLayer}: ${match[1]}`);
    if (layer === 'pages' && targetLayer === 'app') report(file, `page must not import app layer: ${match[1]}`);
  }
  if (/SideSheet|Drawer/.test(source) && /features\//.test(rel)) report(file, 'feature code must not reintroduce SideSheet/Drawer');
  if (/(刷新资料|重新加载|刷新数据)/.test(source)) report(file, 'business UI must not add permanent manual refresh copy');
  if (layer === 'pages' && /shared\/api|api(Get|Post|Patch|Delete)/.test(source)) report(file, 'pages must not call shared/api directly');
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

console.log('Architecture checks passed');
