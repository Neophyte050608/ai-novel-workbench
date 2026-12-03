import { readFileSync, readdirSync } from 'node:fs';

const src = new URL('../src/', import.meta.url);

export function readStyle(path: string) {
  return readFileSync(new URL(path, src), 'utf8');
}

export function allStyles(directory = src): string {
  return readdirSync(directory, { withFileTypes: true }).map((entry) => {
    const url = new URL(entry.name, directory);
    if (entry.isDirectory()) return allStyles(new URL(`${entry.name}/`, directory));
    return entry.name.endsWith('.css') ? readFileSync(url, 'utf8') : '';
  }).join('\n');
}

export function compactStyle(css: string) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*([{}:;,])\s*/g, '$1');
}
