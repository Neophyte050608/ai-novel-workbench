import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProjectCreateInputFromDraftState,
  buildProjectProfileDraftEditorState,
  buildProjectProfileGenerationGuidance,
  buildProjectProfileSelectedPayload,
  formatProjectProfileCurrentValue,
  getNextProjectProfileDraftIdAfterDiscard,
  getProjectProfileDraftFieldStatus,
  hasProjectProfileDraftSaveableContent,
  projectProfileDraftFieldKeys,
  projectProfileGenerationScopeOptions,
  readProjectProfileFieldValue,
} from '../src/features/projects/projectProfileDraftReview.ts';

test('defaults to use_ai only when AI suggestion is non-empty and differs from current project value', () => {
  const state = buildProjectProfileDraftEditorState(
    {
      title: '旧标题',
      logline: '同一句话',
      summary: '',
      estimatedChapters: 12,
    },
    {
      compressedStory: '完整故事雏形。',
      title: '新标题',
      logline: '同一句话',
      summary: '  ',
      estimatedChapters: 12,
      wordsPerChapter: 3000,
    },
  );

  assert.equal(state.decisions.compressedStory, 'use_ai');
  assert.equal(state.decisions.title, 'use_ai');
  assert.equal(state.decisions.logline, 'keep_current');
  assert.equal(state.decisions.summary, 'keep_current');
  assert.equal(state.decisions.estimatedChapters, 'keep_current');
  assert.equal(state.decisions.wordsPerChapter, 'use_ai');
});

test('explicitly cleared revision field remains selectable and survives selected/editable payloads', () => {
  const state = buildProjectProfileDraftEditorState({ summary: '旧简介' }, { summary: null }, ['summary']);
  assert.equal(state.decisions.summary, 'use_ai');
  assert.deepEqual(buildProjectProfileSelectedPayload(state), { summary: null });
});

test('builds selected payload with only chosen AI fields and typed numeric values', () => {
  const state = buildProjectProfileDraftEditorState(
    { title: '旧标题', logline: '当前梗概', estimatedChapters: 10 },
    { title: '新标题', logline: '新梗概', estimatedChapters: 24, wordsPerChapter: 4500 },
  );

  state.decisions.logline = 'keep_current';
  state.values.estimatedChapters = '36';

  assert.deepEqual(buildProjectProfileSelectedPayload(state), {
    title: '新标题',
    estimatedChapters: 36,
    wordsPerChapter: 4500,
  });
});

test('builds create input by mapping selected compressedStory to mainPlot when mainPlot is not explicit', () => {
  const state = buildProjectProfileDraftEditorState({}, {
    title: '星海遗民',
    compressedStory: '开端、冲突升级、中期转折、高潮、结局完整闭环。',
    summary: '少女追索星门王座。',
  });

  assert.deepEqual(buildProjectCreateInputFromDraftState(state), {
    title: '星海遗民',
    mainPlot: '开端、冲突升级、中期转折、高潮、结局完整闭环。',
    summary: '少女追索星门王座。',
  });
});

test('builds create input by keeping explicit mainPlot over selected compressedStory', () => {
  const state = buildProjectProfileDraftEditorState({}, {
    title: '星海遗民',
    compressedStory: 'AI 完整故事雏形。',
    mainPlot: '用户显式编辑的主线剧情。',
  });

  assert.deepEqual(buildProjectCreateInputFromDraftState(state), {
    title: '星海遗民',
    mainPlot: '用户显式编辑的主线剧情。',
  });
});

test('builds create input from selected AI fields and requires a generated title', () => {
  const state = buildProjectProfileDraftEditorState({}, {
    title: '星海遗民',
    summary: '少女追索星门王座。',
    estimatedChapters: 30,
    wordsPerChapter: 3000,
  });

  state.decisions.summary = 'keep_current';

  assert.deepEqual(buildProjectCreateInputFromDraftState(state, { genreIds: ['genre-1'], tagIds: ['tag-1'] }), {
    title: '星海遗民',
    estimatedChapters: 30,
    wordsPerChapter: 3000,
    genreIds: ['genre-1'],
    tagIds: ['tag-1'],
  });

  state.values.title = ' ';
  assert.throws(() => buildProjectCreateInputFromDraftState(state), /标题/);
});

test('keeps the field list constrained to reviewable project profile fields', () => {
  assert.deepEqual(projectProfileDraftFieldKeys, [
    'compressedStory',
    'title',
    'subtitle',
    'logline',
    'summary',
    'premise',
    'coreIdea',
    'mainPlot',
    'storySeed',
    'worldview',
    'eraBackground',
    'protagonist',
    'pov',
    'targetLength',
    'estimatedChapters',
    'wordsPerChapter',
    'writingStyle',
    'tone',
  ]);
});

test('reports no-change status for unchanged fields even when decision keeps current', () => {
  const state = buildProjectProfileDraftEditorState(
    { title: '同一标题', summary: '当前简介' },
    { title: '同一标题', summary: '新的简介' },
  );

  assert.equal(getProjectProfileDraftFieldStatus(state, 'title'), 'unchanged');
  assert.equal(getProjectProfileDraftFieldStatus(state, 'summary'), 'apply');

  state.decisions.summary = 'keep_current';
  assert.equal(getProjectProfileDraftFieldStatus(state, 'summary'), 'skipped');
});

test('reads raw project field values without replacing empty content with fallback text', () => {
  assert.equal(readProjectProfileFieldValue({ summary: '' }, 'summary'), '');
  assert.equal(readProjectProfileFieldValue({ estimatedChapters: 24 }, 'estimatedChapters'), '24');
});

test('reports whether a draft has content worth saving after edits', () => {
  const emptyState = buildProjectProfileDraftEditorState({}, { title: '   ', summary: '' });
  assert.equal(hasProjectProfileDraftSaveableContent(emptyState), false);

  const filledState = buildProjectProfileDraftEditorState({}, { compressedStory: '完整故事雏形。' });
  assert.equal(hasProjectProfileDraftSaveableContent(filledState), true);

  filledState.values.compressedStory = '  ';
  filledState.values.title = '新标题';
  assert.equal(hasProjectProfileDraftSaveableContent(filledState), true);
});

test('picks the next draft after discarding the active one and falls back to previous draft', () => {
  const drafts = [{ id: 'first' }, { id: 'active' }, { id: 'next' }];
  assert.equal(getNextProjectProfileDraftIdAfterDiscard(drafts, 'active'), 'next');
  assert.equal(getNextProjectProfileDraftIdAfterDiscard(drafts, 'next'), 'active');
  assert.equal(getNextProjectProfileDraftIdAfterDiscard([{ id: 'only' }], 'only'), undefined);
  assert.equal(getNextProjectProfileDraftIdAfterDiscard(drafts, 'missing'), 'first');
});

test('formats compressedStory current value from mainPlot for review labels', () => {
  assert.equal(formatProjectProfileCurrentValue({ mainPlot: '当前完整故事。' }, 'compressedStory'), '当前完整故事。');
  assert.equal(formatProjectProfileCurrentValue({ mainPlot: '' }, 'compressedStory'), '未填写');
});
test('builds generation guidance that keeps one request while emphasizing selected scope', () => {
  const guidance = buildProjectProfileGenerationGuidance({
    userGuidance: '偏轻喜剧，保留史诗感',
    feedback: '主角动机更明确',
    selectedScopeIds: ['storyCore', 'worldAndProtagonist'],
  });

  assert.match(guidance, /一次请求生成同一份小说方案/);
  assert.match(guidance, /先生成完整故事雏形\/压缩故事，再提炼基础草案字段/);
  assert.match(guidance, /本次重点生成范围：完整故事雏形、故事核心、世界与主角/);
  assert.match(guidance, /完整故事雏形为默认必生成范围/);
  assert.match(guidance, /非重点基础字段不要强行扩写/);
  assert.match(guidance, /偏轻喜剧/);
  assert.match(guidance, /反馈：主角动机更明确/);
});

test('defaults project profile generation guidance to all scope options', () => {
  const guidance = buildProjectProfileGenerationGuidance({ userGuidance: '', selectedScopeIds: [] });

  assert.match(guidance, new RegExp(projectProfileGenerationScopeOptions.map((option) => option.label).join('、')));
  assert.match(guidance, /请基于当前小说已有基础设定生成或补全故事雏形与基础草案/);
});
