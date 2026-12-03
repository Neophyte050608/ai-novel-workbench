import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { resolve } from 'node:path';

const schema = readFileSync(resolve(__dirname, '../../../prisma/schema.prisma'), 'utf8');
test('scene generation stores indexed business references without new Prisma relations', () => {
  const task = schema.match(/model GenerationTask \{([\s\S]*?)\n\}/)![1];
  const attempt = schema.match(/model GenerationTaskAttempt \{([\s\S]*?)\n\}/)![1];
  const draft = schema.match(/model GeneratedDraft \{([\s\S]*?)\n\}/)![1];
  for (const field of ['sceneId', 'previousTaskId', 'sourceDraftId', 'sourceDraftUpdatedAt', 'requestKey', 'inputFrozenAt', 'effectiveConfig']) {
    assert.match(task, new RegExp(`\\b${field}\\s+`), field);
    assert.doesNotMatch(task, new RegExp(`@relation\\(fields: \\[${field}\\]`));
  }
  for (const field of ['projectId', 'requestHash', 'rawOutputText', 'outputPayload', 'tokenUsage']) assert.match(attempt, new RegExp(`\\b${field}\\s+`), field);
  assert.match(draft, /sourceAttemptId\s+String\?/);
  assert.match(draft, /@@unique\(\[sourceAttemptId, outputIndex\]\)/);
  assert.match(task, /@@unique\(\[projectId, requestKey\]\)/);
  assert.match(schema, /generateScenePlan/);
  assert.match(schema, /generateScene\b/);
});
