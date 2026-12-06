import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const paths = [
  'entities/GroupedFields.tsx',
  'entities/SubResourceSection.tsx',
  'scenes/SceneFieldsForm.tsx',
  'planning/PlanningWorkspace.tsx',
  'projects/ProjectProfileAiWorkspace.tsx',
  'projects/create/ProjectCreatePage.tsx',
];
const sources = new Map(paths.map((path) => [path, readFileSync(new URL(`../src/features/${path}`, import.meta.url), 'utf8')]));
const spacingProperty = String.raw`\b(?:gap|rowGap|columnGap|margin(?:Top|Right|Bottom|Left)?|padding(?:Top|Right|Bottom|Left)?)`;

for (const [path, source] of sources) {
  test(`${path} uses shared tokens instead of numeric spacing`, () => {
    assert.doesNotMatch(source, new RegExp(`${spacingProperty}:\\s*-?\\d`));
    for (const declaration of source.matchAll(new RegExp(`${spacingProperty}:[^,}\\n]*`, 'g'))) {
      assert.doesNotMatch(declaration[0], /\dpx/, 'spacing declarations must not contain pixel literals');
    }
    assert.doesNotMatch(source, /\bspacing=\{\s*\d/);
    assert.doesNotMatch(source, /\bspacing=["']var\(/, 'Semi Space only accepts named string presets; CSS variables belong in style');
    if (path !== 'scenes/SceneFieldsForm.tsx') assert.match(source, /var\(--spirit-(?:space-[1-6]|panel-padding|section-gap)\)/);
  });
}

test('two-column business forms use the shared responsive grid', () => {
  for (const path of paths.slice(0, 4)) {
    const source = sources.get(path)!;
    assert.match(source, /className="spirit-form-grid"/, path);
    assert.doesNotMatch(source, /gridTemplateColumns: '(?:1fr 1fr|repeat\(2, minmax\(0, 1fr\)\))'/, path);
  }
  const planEditor = readFileSync(new URL('../src/features/planning/PlanEditorForm.tsx', import.meta.url), 'utf8');
  assert.match(planEditor, /spirit-form-grid spirit-form-grid--three/, 'metadata rows use the responsive three-column variant');
});

test('grouped forms use shared group wrappers without changing field rules', () => {
  const source = sources.get('entities/GroupedFields.tsx')!;
  assert.match(source, /<div className="spirit-form-groups"/);
  assert.match(source, /<section key=\{group.title\} className="spirit-form-group"/);
  assert.match(source, /modules\.formNameRequired/);
  assert.match(source, /modules\.formTitleRequired/);
  assert.match(source, /longFields\?\.has\(field.key\)/);
});
