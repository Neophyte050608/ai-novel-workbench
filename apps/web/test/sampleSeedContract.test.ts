import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const seedSource = readFileSync(resolve(import.meta.dirname, '../../api/prisma/seed.ts'), 'utf8');

test('real sample novel enriches the default first chapter instead of a hidden later chapter', () => {
  assert.match(seedSource, /const\s+focusChapterId\s*=\s*`\$\{sample\.chapterPrefix\}01`/);
  assert.match(seedSource, /sample-fog-harbor-c01-summary/);
});

test('real sample novel seed keeps demo entry points out of the chapter workspace', () => {
  assert.doesNotMatch(seedSource, /chapterDemo|查看测试小说|返回真实章节|demo fixture/i);
});

test('sample scene handoffs point to the next scene and repair existing seeded rows', () => {
  assert.match(seedSource, /const\s+sceneIds\s*=\s*sceneSeeds\.map/);
  assert.match(seedSource, /const\s+nextSceneId\s*=\s*sceneIds\[orderIndex\]\s*\?\?\s*null/);
  assert.match(seedSource, /prisma\.sceneHandoff\.upsert\([\s\S]*?create: \{[\s\S]*?nextSceneId[\s\S]*?update: \{[\s\S]*?nextSceneId[\s\S]*?\}\s*,\s*\}\);/);
});

test('sample project uses a dossier-editable status value', () => {
  assert.doesNotMatch(seedSource, /status:\s*'writing'/);
  assert.match(seedSource, /status:\s*'active'/);
});
