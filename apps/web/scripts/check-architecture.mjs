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
