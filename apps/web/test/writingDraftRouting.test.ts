import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveDraftDialogTarget } from '../src/features/chapters/writingDraftRouting';

test('routes every structured writing draft and leaves other draft editors to the caller', () => {
  assert.deepEqual(resolveDraftDialogTarget({ targetType: 'chapter_scenes' }), { activeTab: 'flow', sceneAiMode: 'chapter_scenes' });
  for (const targetType of ['chapter_version', 'chapter_summary'] as const) {
    assert.deepEqual(resolveDraftDialogTarget({ targetType }), {
      activeTab: targetType === 'chapter_version' ? 'body' : 'summaries', chapterAiMode: targetType,
    });
  }
  const plan = resolveDraftDialogTarget({ targetType: 'scene_plan', targetId: 'new' }, { selectedSceneId: 'old' });
  assert.deepEqual(plan, { activeTab: 'flow', sceneId: 'new', sceneTab: 'plan', sceneAiMode: 'scene_plan' });
  assert.equal(resolveDraftDialogTarget({ targetType: 'scene_version', targetId: 'same' }, { selectedSceneId: 'same' })?.sceneId, undefined);
  for (const [targetType, scope] of [['scene_summary', 'summary'], ['scene_handoff', 'handoff']] as const) {
    assert.deepEqual(resolveDraftDialogTarget({ targetType, targetId: 'scene' }), {
      activeTab: 'flow', sceneId: 'scene', sceneTab: scope, sceneBodyRecapRequest: { mode: 'scene_recap', scope },
    });
  }
  assert.equal(resolveDraftDialogTarget({ targetType: 'other' }), undefined);
});
