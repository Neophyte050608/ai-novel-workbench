import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync, readFileSync } from 'node:fs';
test('runtime spirit images use bounded derived assets without deleting source art', () => {
  for (const name of ['hero', 'portrait', 'avatar', 'empty']) {
    const base = `book-spirit-character-${name}.png`;
    const original = new URL(`../src/assets/book-spirit/${base}`, import.meta.url);
    const derived = new URL(`../src/assets/book-spirit/optimized/${base}`, import.meta.url);
    assert.ok(existsSync(original));
    assert.ok(existsSync(derived), `${name} optimized file missing`);
    assert.ok(statSync(derived).size < 700_000);
  }
  assert.match(readFileSync(new URL('../src/shared/ui/book-spirit/BookSpiritPrimitives.tsx', import.meta.url), 'utf8'), /book-spirit\/optimized\//);
});

test('homepage hero keeps full-resolution art available for wide and high-density screens', () => {
 const source=readFileSync(new URL('../src/shared/ui/book-spirit/BookSpiritPrimitives.tsx',import.meta.url),'utf8');
 assert.match(source,/import bookSpiritHeroFull from '\.\.\/\.\.\/\.\.\/assets\/book-spirit\/book-spirit-character-hero.png'/);
 assert.match(source,/srcSet=/);
 assert.match(source,/900w/);
 assert.match(source,/1672w/);
 assert.match(source,/sizes=/);
});
