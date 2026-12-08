import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, normalize, relative } from 'node:path';
import { checkImportBoundary, checkGlobalStyles, importTargets, publicTargets } from './architectureRules.mjs';

const cwd = process.cwd().replaceAll('\\', '/');
const root = cwd.endsWith('/apps/web') ? join(process.cwd(), '../..') : process.cwd();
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
  const rel = normalize(relative(srcRoot, file)).replaceAll('\\', '/');
  if (rel.startsWith('app/')) return 'app';
  if (rel.startsWith('pages/')) return 'pages';
  if (rel.startsWith('features/')) return 'features';
  if (rel.startsWith('shared/')) return 'shared';
  return 'other';
}

function report(file, message) {
  errors.push(`${relative(root, file).replaceAll('\\', '/')}: ${message}`);
}

for (const file of walk(srcRoot)) {
  const rel = relative(root, file).replaceAll('\\', '/');
  const source = readFileSync(file, 'utf8');
  const layer = layerOf(file);
  const srcPath = relative(srcRoot, file);
  if (layer === 'features') {
    const limit = file.endsWith('.tsx') ? 550 : file.endsWith('.css') ? 750 : undefined;
    if (limit && source.split(/\r?\n/).length > limit) {
      report(file, `feature file exceeds ${limit} lines; reuse ${file.endsWith('.css') ? 'paperPrimitives.css' : 'shared components'}`);
    }
  }
  for (const { target, typeOnly } of importTargets(source, srcPath, srcRoot)) {
    const violation = checkImportBoundary(srcPath, target, typeOnly);
    if (violation) report(file, violation);
  }
  const styleViolation = checkGlobalStyles(srcPath, source);
  if (styleViolation) report(file, styleViolation);
  if (/SideSheet|Drawer/.test(source) && /features\//.test(rel)) report(file, 'feature code must not reintroduce SideSheet/Drawer');
  if (/(刷新资料|重新加载|刷新数据)/.test(source)) report(file, 'business UI must not add permanent manual refresh copy');
  if (layer === 'pages' && /shared\/api|api(Get|Post|Patch|Delete)/.test(source)) report(file, 'pages must not call shared/api directly');
}

for (const [edge, entries] of Object.entries(publicTargets)) {
  for (const entry of entries) {
    const target = join(srcRoot, 'features', edge.split(':')[1], entry);
    if (!['.ts', '.tsx'].some(extension => existsSync(target + extension))) {
      report(target, 'public entry does not exist');
    }
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

console.log('Architecture checks passed');
