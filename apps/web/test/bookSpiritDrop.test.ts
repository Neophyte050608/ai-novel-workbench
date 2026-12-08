import './setupDom.ts';
import assert from 'node:assert/strict';
import test from 'node:test';

test('sandtable drop opens a persisted preparation draft without starting generation', async () => {
  const { spiritDropAttributes, parseSpiritDropTarget } = await import('../src/shared/book-spirit/bookSpiritDrop');
  const card = document.createElement('article');
  const command = { section: 'preparation', action: 'story-draft', draftId: 'draft-1' } as const;
  for (const [key, value] of Object.entries(spiritDropAttributes('p1', 'preparation-card', '展卷细审', command))) card.setAttribute(key, value);
  document.body.append(card);
  assert.deepEqual(parseSpiritDropTarget(card, 'p1')?.command, command);
  card.setAttribute('aria-busy', 'true');
  assert.equal(parseSpiritDropTarget(card, 'p1'), undefined);
  card.remove();
});

test('drop declarations validate project identity, payload and connected targets', async () => {
  const { spiritDropAttributes, parseSpiritDropTarget, detectSpiritDropTarget } = await import('../src/shared/book-spirit/bookSpiritDrop');
  const field = document.createElement('section');
  const command = { section: 'info', action: 'dossier-field', fieldKey: 'coreIdea' } as const;
  const attrs = spiritDropAttributes('p1', 'dossier-field', '请书灵补写「核心冲突」', command);
  for (const [key, value] of Object.entries(attrs)) field.setAttribute(key, value);
  const text = document.createElement('span');
  field.append(text);
  document.body.append(field);
  assert.deepEqual(parseSpiritDropTarget(field, 'p1')?.command, command);
  assert.equal(parseSpiritDropTarget(field, 'p2'), undefined);
  const dock = document.createElement('div');
  document.body.append(dock);
  assert.equal(detectSpiritDropTarget([dock, text, field], 'p1', dock)?.element, field);
  field.setAttribute('data-spirit-drop-payload', '{"section":"info","action":"save-success"}');
  assert.equal(parseSpiritDropTarget(field, 'p1'), undefined);
  field.setAttribute('data-spirit-drop-payload', JSON.stringify(command));
  field.setAttribute('data-spirit-drop-target', 'false');
  assert.equal(parseSpiritDropTarget(field, 'p1'), undefined);
  field.remove();
  assert.equal(parseSpiritDropTarget(field, 'p1'), undefined);
  dock.remove();
});

test('selected fragments become author instructions for existing generation modes', async () => {
  const { writingInputForSelection } = await import('../src/shared/book-spirit/bookSpiritSelection');
  const original = '雨落在旧书上，窗边的灯一直亮着。';
  assert.equal(writingInputForSelection('润色', ' abc ', original), undefined);
  assert.equal(writingInputForSelection('润色', '长'.repeat(801), original), undefined);
  const input = writingInputForSelection('润色', '窗边的灯一直亮着', original);
  assert.equal(input?.writeMode, 'polish');
  assert.equal(input?.originalText, original);
  assert.match(input?.instruction ?? '', /窗边的灯一直亮着/);
  assert.match(input?.instruction ?? '', /候选/);
  assert.equal(writingInputForSelection('摘要', '窗边的灯一直亮着', original)?.writeMode, undefined);
});

test('drop protocol rejects mismatched kind, malformed JSON and blocking modal surfaces', async () => {
  const { spiritDropAttributes, parseSpiritDropTarget, detectSpiritDropTarget } = await import('../src/shared/book-spirit/bookSpiritDrop');
  const card = document.createElement('div');
  for (const [key, value] of Object.entries(spiritDropAttributes('p1', 'planning-plan', '补写章纲', {
    section: 'planning', action: 'planning-ai', mode: 'chapter_plan', planId: 'plan-1',
  }))) card.setAttribute(key, value);
  document.body.append(card);
  assert.equal(parseSpiritDropTarget(card, 'p1')?.command.section, 'planning');
  card.setAttribute('data-spirit-drop-kind', 'chapter-body');
  assert.equal(parseSpiritDropTarget(card, 'p1'), undefined);
  card.setAttribute('data-spirit-drop-kind', 'planning-plan');
  const overlay = document.createElement('div');
  document.body.append(overlay);
  assert.equal(detectSpiritDropTarget([overlay, card], 'p1'), undefined);
  card.setAttribute('data-spirit-drop-payload', '{');
  assert.equal(parseSpiritDropTarget(card, 'p1'), undefined);
  overlay.remove(); card.remove();
});
