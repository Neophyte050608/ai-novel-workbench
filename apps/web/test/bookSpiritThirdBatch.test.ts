import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as model from '../src/features/entities/model';
const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
test('all entity dossiers fold missing fields without replacing forms or specialized records', () => {
  const entity = source('features/entities/EntityModule.tsx');
  assert.match(entity, /spirit-world-directory/);
  assert.match(entity, /values=\{selected.fields\} collapseEmpty(?:=\{true\})?\s*\/>/);
  assert.match(entity, /<GroupedForm/);
  assert.match(entity, /<SubResourceSections/);
  assert.match(entity, /<EntityRelationsPanel/);
});
test('blank-field partition keeps false and zero and folds legacy missing display strings', () => {
  assert.equal(typeof model.partitionDetailGroups, 'function');
  const groups = [{ title: '设定', fields: ['zero', 'false', 'blank', 'legacy'].map(key => ({ key, label: key })) }];
  const result = model.partitionDetailGroups(groups, { zero: 0, false: false, blank: null, legacy: '未填写' });
  assert.deepEqual(result.populated[0].fields.map(field => field.key), ['zero', 'false']);
  assert.deepEqual(result.missing.map(field => field.key), ['blank', 'legacy']);
});
test('planning has explicit selected paper rows and no development-scope copy', () => {
  const planning = source('features/planning/PlanningWorkspace.tsx');
  assert.match(planning, /spirit-volume-row/);
  assert.match(planning, /spirit-plan-row/);
  assert.match(planning, /aria-pressed=\{plan.id === selectedPlan\?\.id\}/);
  assert.doesNotMatch(planning, /P1 不提供/);
  assert.match(planning, /onAction\('createChapter'\)/);
});
test('world and planning sheets have theme-safe responsive, quiet styles', () => {
  const entity = source('features/entities/EntityModule.tsx');
  const planning = source('features/planning/PlanningWorkspace.tsx');
  assert.match(entity, /import '\.\/entityPaper.css'/);
  assert.match(planning, /import '\.\/planningPaper.css'/);
  for (const path of ['features/entities/entityPaper.css', 'features/planning/planningPaper.css']) {
    const css = source(path);
    assert.match(css, /var\(--spirit-(?:surface|paper)\)/);
    assert.match(css, /focus-visible/);
    assert.match(css, /@media.*max-width/);
    assert.match(css, /prefers-reduced-motion/);
    assert.match(css, /transform:\s*none\s*!important/);
  }
});

test('planning tablet layout resets the legacy full-width first column', () => {
  const css = source('features/planning/planningPaper.css');
  assert.match(css, /planning-workspace__card:first-child\s*\{\s*grid-column:\s*auto/);
});
