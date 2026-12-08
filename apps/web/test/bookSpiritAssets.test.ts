import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync, readFileSync } from 'node:fs';
test('runtime spirit images use bounded derived assets without deleting source art', () => {
  for (const name of ['hero', 'portrait', 'avatar', 'empty']) {
    const base = `book-spirit-character-${name}.png`;
    const original = new URL(`../src/assets/book-spirit/${base}`, import.meta.url);
    const extension = name === 'hero' || name === 'empty' ? 'webp' : 'png';
    const derived = new URL(`../src/assets/book-spirit/optimized/book-spirit-character-${name}.${extension}`, import.meta.url);
    assert.ok(existsSync(original));
    assert.ok(existsSync(derived), `${name} optimized file missing`);
    assert.ok(statSync(derived).size <= 300_000, `${name} exceeds the static asset budget`);
  }
  assert.match(readFileSync(new URL('../src/shared/ui/book-spirit/BookSpiritPrimitives.tsx', import.meta.url), 'utf8'), /book-spirit\/optimized\//);
});

test('homepage hero keeps source alpha and full-resolution derivatives for wide and high-density screens', () => {
  const source = readFileSync(new URL('../src/shared/ui/book-spirit/BookSpiritPrimitives.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from ['"][^'"]*book-spirit\/book-spirit-character-(?:hero|companion)\.png/);
  assert.match(source, /srcSet=/);
  assert.match(source, /900w/);
  assert.match(source, /1672w/);
  assert.match(source, /sizes=/);
  for (const [name, width] of [['hero', 900], ['hero-1672', 1672]] as const) {
    const derived = new URL(`../src/assets/book-spirit/optimized/book-spirit-character-${name}.webp`, import.meta.url);
    const bytes = readFileSync(derived);
    assert.ok(bytes.length <= 300_000);
    const extended = bytes.toString('ascii', 12, 16) === 'VP8X';
    const original = readFileSync(new URL('../src/assets/book-spirit/book-spirit-character-hero.png', import.meta.url));
    assert.equal(extended && Boolean(bytes[20] & 0x10), original[25] === 6, `${name} must preserve source alpha`);
    assert.equal(extended ? bytes.readUIntLE(24, 3) + 1 : bytes.readUInt16LE(26) & 0x3fff, width);
  }
});
