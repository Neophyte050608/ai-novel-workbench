import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
import { GenerationService } from '../src/modules/generation/generation.service';
import { AiDraftsService } from '../src/modules/ai-drafts/ai-drafts.service';
import { ScenesService } from '../src/modules/scenes/scenes.service';
import { ChaptersService } from '../src/modules/chapters/chapters.service';
import { GenerationReferencesService } from '../src/modules/generation-references/generation-references.service';
import { GenerationTraceService } from '../src/modules/generation/generation-trace.service';
import { ProjectsService } from '../src/modules/projects/projects.service';
import { ContextBuilderService } from '../src/modules/context-builder/context-builder.service';
import { ProjectProfileDraftGenerationService } from '../src/modules/generation/project-profile-draft-generation.service';
import { TracedGenerationExecutionService } from '../src/modules/generation/traced-generation-execution.service';
import { LlmProviderService } from '../src/modules/llm-provider/llm-provider.service';
import { PromptsService } from '../src/modules/prompts/prompts.service';
import { GenerationProgressService } from '../src/modules/generation/generation-progress.service';
import { StoryPreparationGenerationService } from '../src/modules/generation/story-preparation-generation.service';
import { CharactersService } from '../src/modules/characters/characters.service';

async function waitForGeneration(progress: GenerationProgressService, projectId: string, taskId: string) {
  for (let index = 0; index < 100; index++) {
    const state = await progress.get(projectId, taskId);
    if (['succeeded', 'failed', 'canceled'].includes(state.status)) return state;
    await delay(30);
  }
  throw new Error(`Generation ${taskId} did not finish`);
}

async function main() {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  const schema = `generation_trace_${Date.now()}`;
  const admin = new PrismaClient();
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  url.searchParams.set('schema', schema);
  const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  const checks: string[] = [];
  try {
    const deploy = spawnSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: url.toString() }, encoding: 'utf8' });
    assert.equal(deploy.status, 0, deploy.stderr);
    const p = await db.project.create({ data: { title: 'trace test' } });
    const q = await db.project.create({ data: { title: 'other' } });
    const chapters = new ChaptersService(db as any);
    const scenes = new ScenesService(db as any);
    const refs = new GenerationReferencesService(db as any);
    const drafts = new AiDraftsService(db as any, chapters, scenes, refs);
    const gen = new GenerationService(db as any, refs, drafts);
    const chapter = await chapters.createChapter(p.id, { title: 'chapter', orderIndex: 0 });
    const scene = await scenes.createScene(p.id, chapter.id, { title: 'scene', orderIndex: 0 });
    await assert.rejects(scenes.createPlan(p.id, scene.id, { sourceType: 'generated_draft', sourceId: 'fake', outline: 'forged provenance' }));
    await assert.rejects(scenes.createVersion(p.id, scene.id, { sourceType: 'generated_draft', sourceId: 'fake', content: 'forged provenance' }));
    await assert.rejects(scenes.createPlan(p.id, scene.id, { sourceType: ' generated_draft ', sourceId: 'fake', outline: 'forged' }));
    await assert.rejects(scenes.createVersion(p.id, scene.id, { sourceType: ' generated_draft ', sourceId: 'fake', content: 'forged' }));
    const manualPlan = await scenes.createPlan(p.id, scene.id, { outline: 'manual' });
    await assert.rejects(scenes.updatePlan(p.id, manualPlan.id, { sourceType: 'generated_draft', sourceId: 'fake' }));
    const provider = await db.lLMProvider.create({ data: { projectId: p.id, name: 'mock', model: 'model-a', type: 'mock' } });
    const template = await db.promptTemplate.create({ data: { projectId: p.id, name: 'scene', domain: 'scene', task: 'plan' } });
    const version = await db.promptVersion.create({ data: { promptTemplateId: template.id, version: 'scene.plan.v1.0.0', systemPrompt: 'system', userPrompt: 'user' } });
    const context = new ContextBuilderService(db as any);
    const traceService = new GenerationTraceService(db as any);
    const globalProvider = await db.lLMProvider.create({ data: { name: 'global mock', model: 'global-model', type: 'mock', isDefault: true } });
    const revisionOutput = '{"changes":{"summary":"提案简介"}}';
    let failure: 'none' | 'parse' | 'provider' | 'delete' = 'none';
    const profileProvider = new LlmProviderService(db as any, {} as any, {} as any, {
      generateText: async ({ provider: actualProvider, metadata, messages }: any) => {
        const running = await db.generationTask.findUniqueOrThrow({ where: { id: metadata.taskId }, include: { promptRender: true, attempts: true } });
        assert.equal(running.status, 'running');
        assert.equal(running.promptRender?.renderedUser, messages[1].content);
        assert.equal(running.attempts[0].status, 'running');
        assert.equal(running.model, actualProvider.model);
        if (failure === 'provider') throw new Error('mock provider failed');
        if (failure === 'delete') await new ProjectsService(db as any).remove(running.projectId!);
        return {
          text: failure === 'parse' ? 'malformed response' : running.projectId ? revisionOutput : '{"title":"新书候选"}',
          tokenUsage: { totalTokens: 23 },
        };
      },
    } as any);
    const profile = new ProjectProfileDraftGenerationService(
      context, new TracedGenerationExecutionService(db as any, context, drafts, profileProvider, new PromptsService(db as any)),
    );
    const profileDraft = await profile.createProjectProfileDraft(p.id, { instruction: '补写简介', fieldKeys: ['summary'] });
    assert.ok(profileDraft.sourceTaskId && profileDraft.sourceAttemptId);
    const profileTrace = await gen.getTrace(p.id, profileDraft.sourceTaskId, true);
    assert.equal(profileTrace.task.type, 'generateProjectProfile');
    assert.equal(profileTrace.task.status, 'succeeded');
    assert.equal(profileTrace.attempts[0].rawOutputText, revisionOutput);
    assert.equal(profileTrace.input.providerId, provider.id);
    assert.equal(profileTrace.input.contextSnapshot.projectId, p.id);
    assert.deepEqual(profileTrace.warnings, []);
    assert.match(profileTrace.input.promptRender.renderedUser, /补写简介/);
    assert.equal(profileTrace.drafts[0].id, profileDraft.id);
    await drafts.applyDraft(p.id, profileDraft.id);
    assert.equal((await db.project.findUniqueOrThrow({ where: { id: p.id } })).summary, '提案简介');
    await assert.rejects(traceService.getGlobalProfileTrace(profileDraft.sourceTaskId), { status: 404 });
    await assert.rejects(drafts.createProjectFromCandidate(profileDraft.id, { title: 'wrong scope' }), { status: 404 });
    const projectCount = await db.project.count();
    const [newBook, alternative] = await Promise.all([
      profile.createNewProjectProfileCandidate({ idea: '写灯塔故事', model: 'author-selected-model' }),
      profile.createNewProjectProfileCandidate({ idea: '写小镇故事' }),
    ]);
    assert.notEqual(newBook.id, alternative.id);
    assert.equal(await db.project.count(), projectCount);
    assert.equal(await db.promptVersion.count({ where: { version: 'novel.createProfile.v1.0.0' } }), 1);
    const candidateTrace = await traceService.getGlobalProfileTrace(newBook.sourceTaskId!, true);
    assert.equal(candidateTrace.task.projectId, null);
    assert.equal(candidateTrace.input.providerId, globalProvider.id);
    assert.equal((candidateTrace.input.effectiveConfig as any).model, 'author-selected-model');
    assert.equal(candidateTrace.input.contextSnapshot.targetType, 'new_project');
    assert.equal(candidateTrace.drafts[0].status, 'pending');
    assert.deepEqual(candidateTrace.warnings, []);
    await assert.rejects(gen.getTrace(p.id, newBook.sourceTaskId!), { status: 404 });
    await assert.rejects(drafts.applyDraft(p.id, newBook.id), { status: 404 });
    await assert.rejects(drafts.createProjectFromCandidate(newBook.id, { title: '' }), { status: 400 });
    assert.equal(await db.project.count(), projectCount);
    const projectCreations = await Promise.all([
      drafts.createProjectFromCandidate(newBook.id, { title: '作者审核后的新书' }),
      drafts.createProjectFromCandidate(newBook.id, { title: '作者审核后的新书' }),
    ]);
    assert.equal(projectCreations[0].id, projectCreations[1].id);
    assert.equal(await db.project.count(), projectCount + 1);
    const appliedCandidate = (await traceService.getGlobalProfileTrace(newBook.sourceTaskId!)).drafts[0];
    assert.equal(appliedCandidate.appliedTargetId, projectCreations[0].id);
    assert.equal(appliedCandidate.status, 'applied');
    assert.equal((await traceService.getProjectCreationTrace(projectCreations[0].id)).task.id, newBook.sourceTaskId);
    await assert.rejects(traceService.getProjectCreationTrace(q.id), { status: 404 });
    failure = 'parse';
    await assert.rejects(profile.createNewProjectProfileCandidate({ idea: 'bad response' }), { status: 400 });
    const failedParse = await db.generationTask.findFirstOrThrow({ where: { projectId: null, type: 'generateProjectProfile', status: 'failed' } });
    const failureTrace = await traceService.getGlobalProfileTrace(failedParse.id, true);
    assert.equal(failureTrace.attempts[0].rawOutputText, 'malformed response');
    assert.equal((failureTrace.attempts[0].error as any).code, 'parse_error');
    assert.equal(failureTrace.drafts.length, 0);
    failure = 'provider';
    await assert.rejects(profile.createProjectProfileDraft(p.id, { instruction: '补写简介', fieldKeys: ['summary'] }), { status: 502 });
    const failedProvider = await db.generationTask.findFirstOrThrow({ where: { projectId: p.id, type: 'generateProjectProfile', status: 'failed' } });
    assert.equal((failedProvider.error as any).code, 'provider_failed');
    failure = 'delete';
    const disposable = await new ProjectsService(db as any).create({ title: 'delete during generation' });
    await assert.rejects(profile.createProjectProfileDraft(disposable.id, { instruction: '补写简介', fieldKeys: ['summary'] }), { status: 404 });
    const deletedProfileTask = await db.generationTask.findFirstOrThrow({ where: { projectId: disposable.id, type: 'generateProjectProfile' }, include: { attempts: true } });
    assert.equal(deletedProfileTask.status, 'failed');
    assert.equal(deletedProfileTask.attempts[0].rawOutputText, revisionOutput);
    assert.equal(await db.generatedDraft.count({ where: { sourceTaskId: deletedProfileTask.id } }), 0);
    checks.push('project profile revision and global new-book provenance, concurrent creation, failures and scope isolation');

    const characters = new CharactersService(db as any);
    const sourceCharacter = await characters.createCharacter(p.id, { name: '林舟' });
    const targetCharacter = await characters.createCharacter(p.id, { name: '白芷' });
    await characters.confirmCharacter(p.id, sourceCharacter.id);
    await characters.confirmCharacter(p.id, targetCharacter.id);
    const evidence = '林舟和白芷达成同盟。';
    const body = await chapters.createVersion(p.id, chapter.id, { content: evidence });
    await chapters.activateVersion(p.id, chapter.id, body.id);
    const progress = new GenerationProgressService(db as any);
    let streamCalls = 0;
    const storyProvider = new LlmProviderService(db as any, {} as any, {} as any, {
      async *streamText() {
        streamCalls++;
        yield { type: 'delta', text: JSON.stringify({ characters: [], relationships: [{
          sourceKey: sourceCharacter.id, targetKey: targetCharacter.id, relationType: 'ally', label: '同盟', description: evidence, evidence,
        }] }) };
        yield { type: 'done', finishReason: 'stop' };
      },
    } as any);
    const story = new StoryPreparationGenerationService(context, new TracedGenerationExecutionService(
      db as any, context, drafts, storyProvider, new PromptsService(db as any), new ProjectsService(db as any), progress,
    ));
    const request = { kind: 'characters', mode: 'extract', chapterId: chapter.id, sourceType: 'manuscript', requestKey: 'extract-relationships' } as const;
    const starts = await Promise.all([story.generate(p.id, request, true), story.generate(p.id, request, true)]);
    assert.equal(starts[0].taskId, starts[1].taskId);
    assert.equal(starts.filter((start) => start.created).length, 1);
    const taskId = starts[0].taskId;
    const result = await waitForGeneration(progress, p.id, taskId);
    assert.equal(result.status, 'succeeded', result.error);
    assert.equal((await story.generate(p.id, request, true)).taskId, taskId);
    await new ProjectsService(db as any).update(p.id, { summary: '同时保存新卷宗' });
    await chapters.updateVersion(p.id, body.id, { content: `${evidence} 后来两人分开了。` });
    const replay = await story.generate(p.id, request, true);
    assert.deepEqual(replay, { taskId, created: false });
    await assert.rejects(story.generate(p.id, { ...request, instruction: '不同的请求' }, true), { status: 400 });
    const storyTrace = await traceService.getTrace(p.id, taskId, true);
    assert.deepEqual(storyTrace.warnings, []);
    assert.equal(storyTrace.drafts.length, 1);
    assert.equal(storyTrace.drafts[0].targetType, 'story_relationship');
    assert.equal(storyTrace.drafts[0].status, 'pending');
    assert.equal(streamCalls, 1);
    checks.push('relationship-only extraction persists and replays across context changes with a valid input hash');

    const snapshot = await context.createSnapshot(p.id, { purpose: 'generate_scene_plan', chapterId: chapter.id, sceneId: scene.id });
    assert.equal(snapshot.targetId, scene.id);
    assert.equal(snapshot.chapterId, chapter.id);
    const otherChapter = await chapters.createChapter(p.id, { title: 'other chapter' });
    await assert.rejects(context.createSnapshot(p.id, { purpose: 'generate_scene_plan', chapterId: otherChapter.id, sceneId: scene.id }), /chapter/i);
    assert.equal(await db.contextSnapshot.count({ where: { projectId: p.id, purpose: 'generate_scene_plan' } }), 1);
    const input = { chapterId: chapter.id, sceneId: scene.id, type: 'generateScenePlan' as const, input: { guidance: 'write' } };
    const freeze = { contextSnapshotId: snapshot.id, promptVersionId: version.id, providerId: provider.id, renderedSystem: 'system', renderedUser: 'user', variables: { goal: 'frozen' }, effectiveConfig: { model: 'model-a', temperature: 0.4, providerType: 'mock' } };
    const secretTask = await gen.createSceneTask(p.id, input);
    await assert.rejects(gen.freezeInput(p.id, secretTask.id, { ...freeze, variables: { apiKey: 'sentinel' } }), /secret/i);
    assert.equal(await db.promptRender.count({ where: { generationTaskId: secretTask.id } }), 0);
    assert.equal((await db.generationTask.findUniqueOrThrow({ where: { id: secretTask.id } })).inputFrozenAt, null);
    const makeTask = async (extra: object = {}) => {
      const task = await gen.createSceneTask(p.id, { ...input, ...extra });
      await gen.freezeInput(p.id, task.id, freeze);
      return task;
    };
    const task = await gen.createSceneTask(p.id, { ...input, requestKey: 'same-request' });
    assert.equal((await gen.createSceneTask(p.id, { ...input, requestKey: 'same-request' })).id, task.id);
    await assert.rejects(gen.createSceneTask(p.id, { ...input, requestKey: 'same-request', input: { guidance: 'different' } }));
    await assert.rejects(gen.createSceneTask(q.id, input));
    await gen.freezeInput(p.id, task.id, freeze);
    const frozenTask = await db.generationTask.findUniqueOrThrow({ where: { id: task.id } });
    assert.equal((frozenTask.effectiveConfig as any).baseUrl, null);
    await assert.rejects(gen.freezeInput(p.id, task.id, { ...freeze, renderedUser: 'changed' }));
    const first = await gen.beginAttempt(p.id, task.id);
    await gen.failAttempt(p.id, task.id, first.id, { code: 'timeout', message: 'timed out' }, 'partial');
    const second = await gen.beginAttempt(p.id, task.id);
    assert.equal(second.attemptNo, 2);
    assert.equal(first.requestHash, second.requestHash);
    const completion = { requestHash: second.requestHash!, rawOutputText: '{"outline":"raw"}', outputs: [{ payload: { outline: 'raw' }, textPreview: 'preview' }] };
    const races = await Promise.all([gen.completeAttempt(p.id, task.id, second.id, completion), gen.completeAttempt(p.id, task.id, second.id, completion)]);
    assert.equal(races[0].drafts[0].id, races[1].drafts[0].id);
    assert.equal(await db.generatedDraft.count({ where: { sourceAttemptId: second.id } }), 1);
    const foreignOutput = await db.generatedDraft.create({ data: { projectId: q.id, targetType: 'scene_plan', draftType: 'corrupt', sourceAttemptId: second.id, outputIndex: 99, payload: { private: 'foreign' } } });
    await assert.rejects(gen.completeAttempt(p.id, task.id, second.id, completion), /boundary|project/i);
    await db.generatedDraft.delete({ where: { id: foreignOutput.id } });
    assert.equal((await gen.beginAttempt(p.id, task.id)).id, second.id);
    const safeTrace = await gen.getTrace(p.id, task.id);
    assert.ok(!('rawOutputText' in safeTrace.attempts[0]));
    const foreignSnapshot = await db.contextSnapshot.create({ data: { projectId: q.id, purpose: 'generate_scene', payload: {} } });
    await db.generationTask.update({ where: { id: task.id }, data: { contextSnapshotId: foreignSnapshot.id } });
    await assert.rejects(gen.getTrace(p.id, task.id), /boundary|project/i);
    await db.generationTask.update({ where: { id: task.id }, data: { contextSnapshotId: snapshot.id } });
    await assert.rejects(gen.createSceneTask(p.id, { ...input, input: { bad: { nested: undefined } } as any }));
    await assert.rejects(gen.freezeInput(p.id, task.id, { ...freeze, effectiveConfig: { ...freeze.effectiveConfig, temperature: NaN } }));
    await assert.rejects(gen.completeAttempt(p.id, task.id, second.id, { ...completion, rawOutputText: 'different' }));
    const draft = races[0].drafts[0];
    await assert.rejects(drafts.createDraft(p.id, { targetType: 'scene_plan', targetId: scene.id, draftType: 'plan', sourceTaskId: task.id, payload: { outline: 'forged' } }));
    await drafts.updateDraft(p.id, draft.id, { payload: { outline: 'edited' } });
    assert.equal((await db.generationTaskAttempt.findUniqueOrThrow({ where: { id: second.id } })).rawOutputText, completion.rawOutputText);
    const applyRace = await Promise.allSettled([drafts.applyDraft(p.id, draft.id), drafts.applyDraft(p.id, draft.id)]);
    assert.equal(applyRace.filter((r) => r.status === 'fulfilled').length, 1);
    const plan = await db.scenePlan.findFirstOrThrow({ where: { sourceId: draft.id } });
    assert.equal(plan.outline, 'edited');
    await assert.rejects(scenes.updatePlan(p.id, plan.id, { sourceId: 'forged' }));
    const trace = await gen.getTrace(p.id, task.id, true);
    assert.equal(trace.attempts.length, 2);
    assert.equal(trace.drafts[0].appliedTargetId, plan.id);
    assert.equal(trace.input.promptRender.renderedUser, 'user');
    assert.equal((await new GenerationTraceService(db as any).fromSceneResult(p.id, 'scene_plan', plan.id)).task.id, task.id);
    await assert.rejects(gen.getTrace(q.id, task.id));
    checks.push('indexed references, frozen retry input, raw output, idempotent completion, transactional apply and trace');
    const cancelTask = await makeTask();
    const ca = await gen.beginAttempt(p.id, cancelTask.id);
    await Promise.allSettled([gen.cancelTask(p.id, cancelTask.id), gen.completeAttempt(p.id, cancelTask.id, ca.id, { ...completion, requestHash: ca.requestHash! })]);
    const ct = await db.generationTask.findUniqueOrThrow({ where: { id: cancelTask.id } });
    assert.ok(['canceled', 'succeeded'].includes(ct.status));
    assert.equal(await db.generatedDraft.count({ where: { sourceTaskId: ct.id } }), ct.status === 'succeeded' ? 1 : 0);
    checks.push('cancel/complete race preserves one terminal outcome');
    const lateTask = await makeTask();
    const lateAttempt = await gen.beginAttempt(p.id, lateTask.id);
    await gen.cancelTask(p.id, lateTask.id);
    await gen.failAttempt(p.id, lateTask.id, lateAttempt.id, { code: 'parse_error', message: 'late invalid output' }, 'late invalid raw');
    assert.equal((await db.generationTaskAttempt.findUniqueOrThrow({ where: { id: lateAttempt.id } })).rawOutputText, 'late invalid raw');
    assert.equal((await db.generationTask.findUniqueOrThrow({ where: { id: lateTask.id } })).status, 'canceled');
    const sourceTask = await makeTask();
    const sa = await gen.beginAttempt(p.id, sourceTask.id);
    const source = (await gen.completeAttempt(p.id, sourceTask.id, sa.id, { ...completion, requestHash: sa.requestHash! })).drafts[0];
    const feedbackTask = await makeTask({ sourceDraftId: source.id, previousTaskId: sourceTask.id, input: { feedback: 'stronger' } });
    assert.equal((feedbackTask.input as any).sourceDraftSnapshot.payload.outline, 'raw');
    const fa = await gen.beginAttempt(p.id, feedbackTask.id);
    await drafts.updateDraft(p.id, source.id, { textPreview: 'edited during generation' });
    const candidate = (await gen.completeAttempt(p.id, feedbackTask.id, fa.id, { ...completion, requestHash: fa.requestHash! })).drafts[0];
    assert.equal((await drafts.getDraft(p.id, source.id)).status, 'pending');
    assert.equal((candidate.generationMetadata as any).supersession, 'source_changed');
    const cleanFeedback = await makeTask({ sourceDraftId: source.id, previousTaskId: sourceTask.id, input: { feedback: 'again' } });
    const cfa = await gen.beginAttempt(p.id, cleanFeedback.id);
    await gen.completeAttempt(p.id, cleanFeedback.id, cfa.id, { ...completion, requestHash: cfa.requestHash! });
    assert.equal((await drafts.getDraft(p.id, source.id)).status, 'superseded');
    checks.push('feedback keeps edited drafts and supersedes only unchanged pending drafts');
    const beforeBegin = await makeTask();
    const originalSnapshot = await db.contextSnapshot.findUniqueOrThrow({ where: { id: snapshot.id } });
    await db.contextSnapshot.update({ where: { id: snapshot.id }, data: { sceneId: 'wrong-scene' } });
    await assert.rejects(gen.beginAttempt(p.id, beforeBegin.id), /snapshot|context/i);
    await db.contextSnapshot.update({ where: { id: snapshot.id }, data: { sceneId: originalSnapshot.sceneId } });
    checks.push('frozen context references are revalidated before retry');
    const rollbackTask = await makeTask();
    const ra = await gen.beginAttempt(p.id, rollbackTask.id);
    await assert.rejects(gen.completeAttempt(p.id, rollbackTask.id, ra.id, {
      ...completion, requestHash: ra.requestHash!, outputs: [{ payload: { outline: 'valid' } }, { payload: null as any }],
    }));
    assert.equal(await db.generatedDraft.count({ where: { sourceTaskId: rollbackTask.id } }), 0);
    assert.equal((await db.generationTask.findUniqueOrThrow({ where: { id: rollbackTask.id } })).status, 'running');
    await gen.failAttempt(p.id, rollbackTask.id, ra.id, { code: 'parse_error', message: 'bad output' }, 'original invalid output');
    const retry = await gen.beginAttempt(p.id, rollbackTask.id);
    await gen.completeAttempt(p.id, rollbackTask.id, ra.id, { ...completion, requestHash: ra.requestHash! });
    assert.equal(await db.generatedDraft.count({ where: { sourceAttemptId: ra.id } }), 0);
    assert.equal((await db.generationTaskAttempt.findUniqueOrThrow({ where: { id: ra.id } })).rawOutputText, 'original invalid output');
    await gen.completeAttempt(p.id, rollbackTask.id, retry.id, { ...completion, requestHash: retry.requestHash! });
    checks.push('output failure rolls back, stale execution cannot publish or overwrite original response');
    const raceScene = await scenes.createScene(p.id, chapter.id, { title: 'race', orderIndex: 1 });
    const raceSnapshot = await context.createSnapshot(p.id, { purpose: 'generate_scene_plan', chapterId: chapter.id, sceneId: raceScene.id });
    const raceTask = await gen.createSceneTask(p.id, { ...input, sceneId: raceScene.id });
    await gen.freezeInput(p.id, raceTask.id, { ...freeze, contextSnapshotId: raceSnapshot.id });
    const raceAttempt = await gen.beginAttempt(p.id, raceTask.id);
    await Promise.all([
      gen.completeAttempt(p.id, raceTask.id, raceAttempt.id, { ...completion, requestHash: raceAttempt.requestHash! }),
      scenes.deleteScene(p.id, raceScene.id),
    ]);
    const raceFinal = await db.generationTask.findUniqueOrThrow({ where: { id: raceTask.id } });
    assert.equal(await db.generatedDraft.count({ where: { sourceTaskId: raceTask.id } }), raceFinal.status === 'succeeded' ? 1 : 0);
    const raceDraft = await db.generatedDraft.findFirst({ where: { sourceTaskId: raceTask.id } });
    if (raceDraft) {
      await assert.rejects(drafts.applyDraft(p.id, raceDraft.id));
      await drafts.discardDraft(p.id, raceDraft.id);
    }
    checks.push('delete/complete competition shares lifecycle locks, invalid target drafts can still be discarded');
    const bodyScene = await scenes.createScene(p.id, chapter.id, { title: 'body', orderIndex: 2 });
    const bodySnapshot = await context.createSnapshot(p.id, { purpose: 'generate_scene', chapterId: chapter.id, sceneId: bodyScene.id });
    const bodyTask = await gen.createSceneTask(p.id, { ...input, sceneId: bodyScene.id, type: 'generateScene' });
    await gen.freezeInput(p.id, bodyTask.id, { ...freeze, contextSnapshotId: bodySnapshot.id });
    const ba = await gen.beginAttempt(p.id, bodyTask.id);
    const bodyResponse = { requestHash: ba.requestHash!, rawOutputText: 'original body', outputs: [{ payload: { content: 'original body' } }] };
    await assert.rejects(gen.completeAttempt(p.id, bodyTask.id, ba.id, { ...bodyResponse, outputs: [{ payload: { content: { set: 'bad' } } as any }] }));
    const bodyDraft = (await gen.completeAttempt(p.id, bodyTask.id, ba.id, bodyResponse)).drafts[0];
    const bodyApplied = await drafts.applyDraft(p.id, bodyDraft.id, { activate: true });
    const bodyVersion = await scenes.getVersion(p.id, bodyApplied.appliedTargetId!);
    const revisedBody = await scenes.updateVersion(p.id, bodyVersion.id, { content: 'human revision' });
    const bodyTrace = await new GenerationTraceService(db as any).fromSceneResult(p.id, 'scene_version', revisedBody.id);
    assert.equal(bodyTrace.task.id, bodyTask.id);
    assert.equal((await db.generationTaskAttempt.findUniqueOrThrow({ where: { id: ba.id } })).rawOutputText, 'original body');
    checks.push('body provenance survives apply and human revision, invalid payload cannot publish');
    const rollbackDraftTask = await makeTask();
    const rda = await gen.beginAttempt(p.id, rollbackDraftTask.id);
    const rollbackDraft = (await gen.completeAttempt(p.id, rollbackDraftTask.id, rda.id, { ...completion, requestHash: rda.requestHash! })).drafts[0];
    await scenes.archiveScene(p.id, scene.id);
    await assert.rejects(drafts.applyDraft(p.id, rollbackDraft.id));
    await scenes.restoreScene(p.id, scene.id);
    await chapters.updateChapter(p.id, chapter.id, { status: 'archived' });
    await assert.rejects(drafts.applyDraft(p.id, rollbackDraft.id));
    await assert.rejects(context.createSnapshot(p.id, { purpose: 'generate_scene_plan', sceneId: scene.id }), /chapter/i);
    const archivedTrace = await gen.getTrace(p.id, rollbackDraftTask.id);
    assert.equal(archivedTrace.target?.id, scene.id);
    assert.ok(archivedTrace.warnings.some((warning) => warning.code === 'target_unavailable' && warning.id === scene.id));
    await chapters.updateChapter(p.id, chapter.id, { status: 'draft' });
    const failingDb: any = new Proxy(db, {
      get(target, key) {
        if (key === '$transaction') return (fn: any) => target.$transaction((tx) => fn(new Proxy(tx, {
          get(client, property) {
            if (property === 'generatedDraft') return new Proxy(client.generatedDraft, {
              get(model, operation) {
                if (operation === 'update') return async () => { throw new Error('injected final draft state failure'); };
                return Reflect.get(model, operation);
              },
            });
            return Reflect.get(client, property);
          },
        })));
        return Reflect.get(target, key);
      },
    });
    await assert.rejects(new AiDraftsService(failingDb, chapters, scenes, refs).applyDraft(p.id, rollbackDraft.id, { activate: true }));
    assert.equal(await db.scenePlan.count({ where: { sourceId: rollbackDraft.id } }), 0);
    assert.equal((await drafts.getDraft(p.id, rollbackDraft.id)).status, 'pending');
    checks.push('standard generated draft application rolls back target and state together');
    const chapterDrafts = await Promise.all(['chapter candidate A', 'chapter candidate B'].map((content) => drafts.createDraft(p.id, {
      targetType: 'chapter_version', targetId: chapter.id, draftType: 'write', payload: { content },
    })));
    const chapterApplications = await Promise.allSettled(chapterDrafts.map((draft) => drafts.applyDraft(p.id, draft.id, { activate: true })));
    assert.equal(chapterApplications.filter((r) => r.status === 'fulfilled').length, 2, JSON.stringify(chapterApplications));
    checks.push('different chapter drafts can concurrently apply and activate without lock upgrade deadlock');
    const activeTask = await makeTask();
    const activeAttempt = await gen.beginAttempt(p.id, activeTask.id);
    await db.chapter.update({ where: { id: chapter.id }, data: { status: 'archived' } });
    const archived = await gen.completeAttempt(p.id, activeTask.id, activeAttempt.id, { ...completion, requestHash: activeAttempt.requestHash! });
    assert.equal(archived.status, 'failed');
    await db.chapter.update({ where: { id: chapter.id }, data: { status: 'draft' } });
    const projects = new ProjectsService(db as any);
    const parentTask = await makeTask();
    const parentAttempt = await gen.beginAttempt(p.id, parentTask.id);
    await projects.remove(p.id);
    assert.equal((await gen.completeAttempt(p.id, parentTask.id, parentAttempt.id, { ...completion, requestHash: parentAttempt.requestHash! })).status, 'failed');
    await assert.rejects(gen.getTrace(p.id, parentTask.id));
    const retainedAudit = await gen.auditReferences(p.id);
    assert.ok(!retainedAudit.some((issue) => issue.id === task.id && issue.field === 'input'));
    await db.project.update({ where: { id: p.id }, data: { deletedAt: null } });
    checks.push('archived chapter and deleted project block publication and ordinary trace access');
    const deleteTask = await makeTask();
    const da = await gen.beginAttempt(p.id, deleteTask.id);
    await scenes.deleteScene(p.id, scene.id);
    const deleted = await gen.completeAttempt(p.id, deleteTask.id, da.id, { ...completion, requestHash: da.requestHash! });
    assert.equal(deleted.status, 'failed');
    assert.equal(await db.generatedDraft.count({ where: { sourceTaskId: deleteTask.id } }), 0);
    assert.equal((await db.generationTaskAttempt.findUniqueOrThrow({ where: { id: da.id } })).rawOutputText, completion.rawOutputText);
    assert.ok((await gen.getTrace(p.id, task.id)).warnings.some((w) => w.code === 'target_unavailable'));
    checks.push('deleted target retains audit output but cannot receive a draft');
    const corrupt = await db.generatedDraft.create({ data: { projectId: p.id, targetType: 'scene_plan', targetId: scene.id, draftType: 'legacy', sourceTaskId: 'missing', payload: {} } });
    const corruptTask = await db.generationTask.create({ data: { projectId: p.id, chapterId: chapter.id, sceneId: 'missing-scene', type: 'generateScenePlan', previousTaskId: 'missing-task' } });
    const corruptPlan = await db.scenePlan.create({ data: { projectId: p.id, chapterId: chapter.id, sceneId: scene.id, sourceType: 'generated_draft', sourceId: 'missing-draft' } });
    const corruptApplied = await db.generatedDraft.create({ data: { projectId: p.id, targetType: 'scene_plan', targetId: scene.id, draftType: 'manual', payload: {}, status: 'applied', appliedTargetType: 'scene_plan', appliedTargetId: 'missing-result' } });
    const before = await db.generatedDraft.count();
    const audit = await gen.auditReferences(p.id);
    assert.ok(audit.some((issue) => issue.id === corrupt.id && issue.code === 'missing_reference'));
    assert.ok(audit.some((issue) => issue.id === corruptTask.id && issue.code === 'missing_reference' && issue.field === 'sceneId'));
    assert.ok(audit.some((issue) => issue.id === corruptPlan.id && issue.code === 'missing_reference' && issue.field === 'sourceId'));
    assert.ok(audit.some((issue) => issue.id === corruptApplied.id && issue.code === 'missing_reference' && issue.field === 'appliedTargetId'));
    await db.generationTask.update({ where: { id: task.id }, data: { contextSnapshotId: foreignSnapshot.id } });
    const boundaryAudit = await gen.auditReferences(p.id);
    assert.ok(boundaryAudit.some((issue) => issue.id === task.id && issue.code === 'project_mismatch'));
    await db.generationTask.update({ where: { id: task.id }, data: { contextSnapshotId: snapshot.id } });
    assert.equal(await db.generatedDraft.count(), before);
    const attemptMismatch = await db.generationTaskAttempt.create({ data: { taskId: task.id, projectId: q.id, attemptNo: 99, status: 'failed' } });
    await assert.rejects(gen.getTrace(p.id, task.id));
    await db.generationTaskAttempt.delete({ where: { id: attemptMismatch.id } });
    const foreignKeys = await db.$queryRaw<Array<{ table_name: string; column_name: string }>>`SELECT kcu.table_name,kcu.column_name FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu ON tc.constraint_name=kcu.constraint_name AND tc.constraint_schema=kcu.constraint_schema WHERE tc.constraint_type='FOREIGN KEY' AND tc.table_schema=${schema}`;
    assert.ok(!foreignKeys.some((key) => ['sourceAttemptId', 'previousTaskId', 'sourceDraftId'].includes(key.column_name) || key.table_name === 'GenerationTask' && key.column_name === 'sceneId'));
    checks.push('read-only orphan audit and business-reference migration');
    console.log(`Generation traceability: ${checks.length} integration groups passed\n${checks.join('\n')}`);
  } finally {
    await db.$disconnect();
    await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.$disconnect();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
