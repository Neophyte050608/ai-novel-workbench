import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { PrismaClient, type Prisma } from '@prisma/client';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { PromptsService } from '../prompts/prompts.service';
import { GenerationTraceService } from './generation-trace.service';
import { TracedGenerationExecutionService, type TracedExecution } from './traced-generation-execution.service';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { HttpException } from '@nestjs/common';
import { GenerationService } from './generation.service';
import { GenerationReferencesService } from '../generation-references/generation-references.service';
import { storyEntityMessages } from '../prompts/story-entity.prompts';
import { extractMemoryMessages } from '../prompts/memory.prompts';
import { writingReviewMessages } from '../prompts/writing-review.prompts';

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
import { GENERATION_TASK_TYPES, GENERATION_OUTPUT_RULES, generationDraftRecords, type GenerationTaskType } from './generation.types';
import { GENERATION_TASK_TYPES as SHARED_TASK_TYPES } from '@ai-novel/shared-types';

test('active registry exhausts fifteen task targets, metadata and return shapes', () => {
  assert.equal(GENERATION_TASK_TYPES, SHARED_TASK_TYPES);
  const scope = { projectId: 'p', taskId: 't', volumeId: 'v', planId: 'plan', chapterId: 'ch', sceneId: 's', sourceDraftId: 'old' };
  const output = { payload: { content: 'text' }, textPreview: 'text', metadata: { preserved: true } };
  const expected = [
    ['project_profile', 'p', 'update', false],
    ['story_relationship', null, 'story_entities', true],
    ['volumes', 'p', 'generateVolumes', false],
    ['chapter_plans', 'v', 'generateChapterPlans', false],
    ['chapter_plan', 'plan', 'generateChapterPlan', false],
    ['chapter_scenes', 'ch', 'generateChapterScenes', false],
    ['scene_plan', 's', 'generateScenePlan', false],
    ['scene_version', 's', 'generateScene', false],
    ['scene_summary', 's', 'summarizeScene', true],
    ['chapter_version', 'ch', 'generateChapter', false],
    ['chapter_version', 'ch', 'polishChapter', false],
    ['chapter_version', 'ch', 'rewriteChapter', false],
    ['chapter_summary', 'ch', 'summarizeChapter', false],
    ['memory_proposal', 'ch', 'extractFacts', false],
    ['writing_review', 's', 'reviewWriting', false],
  ];
  assert.equal(GENERATION_TASK_TYPES.length, 15);
  assert.deepEqual(Object.keys(GENERATION_OUTPUT_RULES), [...GENERATION_TASK_TYPES]);
  for (const [index, type] of GENERATION_TASK_TYPES.entries()) {
    const [targetType, targetId, draftType, array] = expected[index];
    const records = generationDraftRecords(type, scope, array ? [output, output] : output);
    assert.equal(Boolean(GENERATION_OUTPUT_RULES[type].array), array);
    assert.equal(records.length, array ? 2 : 1);
    for (const record of records) {
      assert.deepEqual([record.targetType, record.targetId, record.draftType], [targetType, targetId, draftType]);
      assert.deepEqual(record.payload, output.payload);
      assert.equal(record.textPreview, output.textPreview);
      assert.equal(record.metadata?.preserved, true);
      assert.equal(record.metadata?.roundId, array ? 't' : undefined);
      assert.equal(record.previousDraftId, index > 1 ? 'old' : undefined);
    }
  }
  assert.equal(generationDraftRecords('generateProjectProfile', { ...scope, projectId: null }, output)[0].draftType, 'create');
  assert.equal(generationDraftRecords('generateChapterPlans', { ...scope, volumeId: undefined }, output)[0].targetId, 'p');
  assert.equal(generationDraftRecords('reviewWriting', { ...scope, sceneId: undefined }, output)[0].targetId, 'ch');
  for (const [kind, target] of [['characters', 'story_character'], ['locations', 'story_location'], ['cast', 'story_cast']]) {
    assert.equal(generationDraftRecords('generateStoryEntities', scope, [{ ...output, metadata: { kind, targetId: 'entity' } }])[0].targetType, target);
  }
  assert.equal(generationDraftRecords('summarizeScene', scope, [{ ...output, metadata: { kind: 'scene_handoff' } }])[0].targetType, 'scene_handoff');
  const recapRecords = generationDraftRecords(
    'summarizeScene',
    {
      ...scope,
      sourceDraftId: 'summary-old',
      sourceDrafts: [
        { id: 'summary-old', targetType: 'scene_summary' },
        { id: 'handoff-old', targetType: 'scene_handoff' },
      ],
    },
    [
      { ...output, metadata: { kind: 'scene_summary' } },
      { ...output, metadata: { kind: 'scene_handoff' } },
    ],
  );
  assert.equal(recapRecords[0].previousDraftId, 'summary-old');
  assert.equal(recapRecords[1].previousDraftId, 'handoff-old');
});

if (process.env.T07_TEST_DATABASE_URL) {
  test('PostgreSQL fifteen traced task returns retain source, pending drafts and the complete trace', async (t) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.T07_TEST_DATABASE_URL } } });
    const client = prisma as unknown as PrismaService;
    const project = await prisma.project.create({ data: { title: 'T07 isolated test' } });
    const chapter = await prisma.chapter.create({ data: { projectId: project.id, title: 'Chapter' } });
    const volume = await prisma.volume.create({ data: { projectId: project.id, title: 'Volume' } });
    const plan = await prisma.chapterPlan.create({ data: { projectId: project.id, title: 'Plan' } });
    const scene = await prisma.scene.create({ data: { projectId: project.id, chapterId: chapter.id } });
    const provider = await prisma.lLMProvider.create({ data: { projectId: project.id, name: 'T07 mock', type: 'mock', model: 'mock' } });
    t.after(async () => {
      await prisma.project.delete({ where: { id: project.id } });
      await prisma.$disconnect();
    });
    const contextBuilder = new ContextBuilderService(client);
    const drafts = new AiDraftsService(client);
    const prompts = new PromptsService(client);
    let beforeExecute: (() => Promise<void>) | undefined;
    const providers = {
      prepareTextGeneration: async () => ({
        providerId: provider.id, config: { model: 'mock' },
        execute: async () => {
          await beforeExecute?.();
          return { text: '完整输出', finishReason: 'stop', tokenUsage: { totalTokens: 7 } };
        },
      }),
    };
    const execution = new TracedGenerationExecutionService(client, contextBuilder, drafts, providers as never, prompts);
    const trace = new GenerationTraceService(client);
    const legacy = new GenerationService(client, new GenerationReferencesService(client), drafts, prompts, contextBuilder, trace);
    for (const scenario of ['success', 'source_changed', 'invalid_second_output']) {
      await t.test(`legacy completion ${scenario}`, async () => {
        const source = await prisma.generatedDraft.create({ data: {
          projectId: project.id, targetType: 'scene_version', targetId: scene.id, draftType: 'generateScene', payload: { content: 'source' },
        } });
        const task = await legacy.createSceneTask(project.id, {
          chapterId: chapter.id, sceneId: scene.id, type: 'generateScene', sourceDraftId: source.id,
        });
        const snapshot = await prisma.contextSnapshot.create({ data: {
          projectId: project.id, purpose: 'generate_scene', targetType: 'scene', targetId: scene.id,
          chapterId: chapter.id, sceneId: scene.id, builderVersion: 'context-builder-p1', sourceRefs: [], payload: {},
        } });
        const template = await prisma.promptTemplate.create({ data: { name: `T07 legacy ${task.id}`, domain: 'novel', task: 'generateScene' } });
        const prompt = await prisma.promptVersion.create({ data: {
          promptTemplateId: template.id, version: 'T07-legacy', systemPrompt: 'T07 isolated system', userPrompt: 'T07 isolated user',
        } });
        t.after(() => prisma.promptTemplate.delete({ where: { id: template.id } }));
        await legacy.freezeInput(project.id, task.id, {
          contextSnapshotId: snapshot.id, promptVersionId: prompt.id, providerId: provider.id,
          renderedSystem: 'T07 isolated system', renderedUser: 'T07 isolated user', variables: {},
          effectiveConfig: { model: 'mock', providerType: 'mock', baseUrl: null },
        });
        const attempt = await legacy.beginAttempt(project.id, task.id);
        if (scenario === 'source_changed') {
          await prisma.generatedDraft.update({ where: { id: source.id }, data: { updatedAt: new Date(source.updatedAt.getTime() + 1000) } });
        }
        const outputs = [{ payload: { content: 'body' } }];
        if (scenario === 'invalid_second_output') outputs.push({ payload: { content: ' ' } });
        const input = { requestHash: attempt.requestHash!, rawOutputText: 'body', outputs };
        if (scenario === 'invalid_second_output') {
          await assert.rejects(legacy.completeAttempt(project.id, task.id, attempt.id, input), /scene body requires content/);
          assert.equal(await prisma.generatedDraft.count({ where: { sourceAttemptId: attempt.id } }), 0);
          assert.equal((await prisma.generatedDraft.findUniqueOrThrow({ where: { id: source.id } })).status, 'pending');
          assert.equal((await prisma.generationTaskAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).status, 'running');
          return;
        }
        const result = await legacy.completeAttempt(project.id, task.id, attempt.id, input);
        assert.equal(result.status, 'succeeded');
        assert.equal(result.drafts.length, 1);
        const draft = result.drafts[0];
        assert.deepEqual({
          previous: draft.previousDraftId, index: draft.outputIndex, task: draft.sourceTaskId, attempt: draft.sourceAttemptId,
          target: draft.targetType, targetId: draft.targetId, type: draft.draftType, preview: draft.textPreview, status: draft.status,
        }, {
          previous: source.id, index: 0, task: task.id, attempt: attempt.id, target: 'scene_version',
          targetId: scene.id, type: 'generateScene', preview: null, status: 'pending',
        });
        assert.deepEqual(draft.generationMetadata, { supersession: scenario === 'source_changed' ? 'source_changed' : 'superseded' });
        assert.equal((await prisma.generatedDraft.findUniqueOrThrow({ where: { id: source.id } })).status,
          scenario === 'source_changed' ? 'pending' : 'superseded');
        assert.deepEqual(await legacy.completeAttempt(project.id, task.id, attempt.id, input), result);
      });
    }
    const intents: Record<GenerationTaskType, TracedExecution['intent']> = {
      generateProjectProfile: 'create', generateStoryEntities: 'story_entities',
      generateVolumes: 'volumes', generateChapterPlans: 'chapter_plans', generateChapterPlan: 'chapter_plan',
      generateChapterScenes: 'chapter_scenes', generateScenePlan: 'scene_plan', generateScene: 'scene_version',
      summarizeScene: 'scene_recap', generateChapter: 'chapter_version', polishChapter: 'chapter_version',
      rewriteChapter: 'chapter_version', summarizeChapter: 'chapter_summary', extractFacts: 'extract_memory',
      reviewWriting: 'review_writing',
    };
    for (const type of GENERATION_TASK_TYPES) {
      await t.test(type, async () => {
        const scope = { projectId: project.id, taskId: '', volumeId: volume.id, planId: plan.id, chapterId: chapter.id, sceneId: scene.id };
        const output = { payload: { content: '完整输出' }, textPreview: '完整输出', metadata: { preserved: true } };
        const outputs = type === 'generateStoryEntities'
          ? [{ ...output, metadata: { kind: 'characters' } }, { ...output, metadata: { kind: 'locations' } }]
          : type === 'summarizeScene'
            ? [{ ...output, metadata: { kind: 'scene_summary' } }, { ...output, metadata: { kind: 'scene_handoff' } }]
            : output;
        const records = generationDraftRecords(type, scope, outputs);
        const previous = await prisma.generatedDraft.create({ data: {
          projectId: project.id, targetType: records[0].targetType, targetId: records[0].targetId,
          draftType: records[0].draftType, payload: { original: true },
        } });
        const sceneTask = ['generateScenePlan', 'generateScene', 'summarizeScene', 'reviewWriting'].includes(type);
        const chapterTask = sceneTask || ['generateChapterScenes', 'generateChapter', 'polishChapter', 'rewriteChapter', 'summarizeChapter', 'extractFacts'].includes(type);
        const payload: Prisma.InputJsonObject = { request: { volumeId: volume.id, planId: plan.id } };
        const input: TracedExecution = {
          payload, taskType: type, intent: intents[type], volumeId: volume.id, planId: plan.id,
          chapterId: chapterTask ? chapter.id : undefined, sceneId: sceneTask ? scene.id : undefined,
          sourceDraftId: type === 'generateStoryEntities' ? undefined : previous.id,
          sourceDraftUpdatedAt: previous.updatedAt, sourceDrafts: [{ id: previous.id, updatedAt: previous.updatedAt }],
          context: {
            projectId: project.id, purpose: 'generate_project_profile', targetType: 'project', targetId: project.id,
            payload, sourceRefs: [{ type: 'project', id: project.id }], tokenEstimate: 10, metadata: {}, builderVersion: 'context-builder-p1',
          },
          messages: type === 'generateStoryEntities' ? storyEntityMessages(payload)
            : type === 'extractFacts' ? extractMemoryMessages(payload)
              : type === 'reviewWriting' ? writingReviewMessages(payload)
                : [{ role: 'system', content: 'T07 isolated system' }, { role: 'user', content: 'T07 isolated user' }],
          temperature: 0.7, maxTokens: 100, parse: () => outputs,
        };
        const result = await execution.execute(input);
        assert.equal(Array.isArray(result), Boolean(GENERATION_OUTPUT_RULES[type].array));
        const saved = Array.isArray(result) ? result : [result];
        assert.equal(saved.length, records.length);
        for (const [index, draft] of saved.entries()) {
          assert.equal(draft.status, 'pending');
          assert.deepEqual([draft.targetType, draft.targetId, draft.draftType], [records[index].targetType, records[index].targetId, records[index].draftType]);
          assert.equal(draft.outputIndex, index);
          assert.equal(draft.previousDraftId, type === 'generateStoryEntities' || type === 'generateProjectProfile' ? null : previous.id);
          const metadata = draft.generationMetadata as Record<string, unknown>;
          if (Array.isArray(result)) assert.equal(metadata.roundId, draft.sourceTaskId);
        }
        assert.equal((await prisma.generatedDraft.findUniqueOrThrow({ where: { id: previous.id } })).status, 'superseded');
        const assembled = await trace.getTrace(project.id, saved[0].sourceTaskId!, true);
        assert.equal(assembled.task.status, 'succeeded');
        assert.equal(assembled.input.providerId, provider.id);
        assert.ok(assembled.input.contextSnapshot && assembled.input.promptRender && assembled.input.promptVersionId);
        assert.equal(assembled.attempts[0].status, 'succeeded');
        assert.equal(assembled.drafts.length, saved.length);
        assert.deepEqual(assembled.warnings, []);
      });
    }
    for (const failure of ['source_changed', 'save_rollback']) {
      await t.test(failure, async () => {
        const source = await prisma.generatedDraft.create({ data: {
          projectId: project.id, targetType: 'story_location', draftType: 'story_entities', payload: {},
        } });
        beforeExecute = failure === 'source_changed' ? async () => {
          await prisma.generatedDraft.update({ where: { id: source.id }, data: { updatedAt: new Date(source.updatedAt.getTime() + 1000) } });
        } : undefined;
        const payload: Prisma.InputJsonObject = { request: { kind: 'locations' } };
        const input: TracedExecution = {
          taskType: 'generateStoryEntities', intent: 'story_entities', payload,
          context: {
            projectId: project.id, purpose: 'generate_locations', targetType: 'project', targetId: project.id,
            payload, sourceRefs: [], tokenEstimate: 10, metadata: {}, builderVersion: 'context-builder-p1',
          },
          sourceDrafts: [{ id: source.id, updatedAt: source.updatedAt }],
          messages: storyEntityMessages(payload),
          temperature: 0.7, maxTokens: 100,
          parse: () => [
            { payload: { name: 'location' }, textPreview: 'location', metadata: { kind: 'locations' } },
            { payload: { name: 'wrong kind' }, textPreview: 'wrong kind', metadata: { kind: 'characters' } },
          ],
        };
        let taskId = '';
        await assert.rejects(execution.execute(input), (error: unknown) => {
          if (!(error instanceof HttpException)) return false;
          const response = error.getResponse() as { details: { taskId: string } };
          taskId = response.details.taskId;
          return error.getStatus() === (failure === 'source_changed' ? 409 : 400);
        });
        assert.equal((await prisma.generatedDraft.findUniqueOrThrow({ where: { id: source.id } })).status, 'pending');
        assert.equal(await prisma.generatedDraft.count({ where: { sourceTaskId: taskId } }), 0);
        assert.equal((await prisma.generationTask.findUniqueOrThrow({ where: { id: taskId } })).status, 'failed');
        assert.equal((await prisma.generationTaskAttempt.findFirstOrThrow({ where: { taskId } })).status, 'failed');
        beforeExecute = undefined;
      });
    }
  });
}
