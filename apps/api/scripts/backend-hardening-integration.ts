import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { ProjectsService } from '../src/modules/projects/projects.service';
import { CharactersService } from '../src/modules/characters/characters.service';
import { ChaptersService } from '../src/modules/chapters/chapters.service';
import { ScenesService } from '../src/modules/scenes/scenes.service';
import { AiDraftsService } from '../src/modules/ai-drafts/ai-drafts.service';
import { PlanningService } from '../src/modules/planning/planning.service';
import { ContextBuilderService } from '../src/modules/context-builder/context-builder.service';
import { LocationsService } from '../src/modules/locations/locations.service';
import { LlmProviderService } from '../src/modules/llm-provider/llm-provider.service';
import { RelationshipsService } from '../src/modules/relationships/relationships.service';

// Run only on local PostgreSQL. A separate schema permits real independent
// transaction/connection tests without changing the user's novels.
async function main() {
  const admin = new PrismaClient();
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'integration requires a local database');
  const schema = `backend_hardening_${Date.now()}`;
  url.searchParams.set('schema', schema);
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  const passed: string[] = [];
  try {
    const deployed = spawnSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: process.cwd(), env: { ...process.env, DATABASE_URL: url.toString() }, encoding: 'utf8',
    });
    if (deployed.status !== 0) throw new Error(`temporary schema migration failed: ${deployed.stderr}`);
    const projects = new ProjectsService(db as any);
    const characters = new CharactersService(db as any);
    const chapters = new ChaptersService(db as any);
    const scenes = new ScenesService(db as any);
    const drafts = new AiDraftsService(db as any, chapters, scenes);
    const planning = new PlanningService(db as any);
    const context = new ContextBuilderService(db as any);
    const p = await projects.create({ title: 'isolated review' });
    const q = await projects.create({ title: 'other isolated review' });
    const chapter = await chapters.createChapter(p.id, { title: 'chapter', orderIndex: 0 });
    const cv = await chapters.createVersion(p.id, chapter.id, { content: 'original chapter' });
    await chapters.activateVersion(p.id, chapter.id, cv.id);
    await assert.rejects(projects.update(p.id, { chapters: { deleteMany: {} } } as any));
    assert.equal(await db.chapterVersion.count({ where: { id: cv.id } }), 1);
    passed.push('P0-01 nested deletion rejected, original text retained');
    const person = await characters.createCharacter(p.id, { name: 'A', personality: 'brave', motivation: 'rescue', background: 'traveller' });
    await assert.rejects(characters.updateCharacter(p.id, person.id, { projectId: q.id } as any));
    await assert.rejects(characters.updateCharacter(p.id, person.id, { canonStatus: 'confirmed' } as any));
    await characters.confirmCharacter(p.id, person.id);
    const revised = await chapters.updateVersion(p.id, cv.id, { content: 'revised chapter' });
    assert.notEqual(revised.id, cv.id);
    assert.equal((await chapters.getVersion(p.id, cv.id)).content, 'original chapter');
    assert.equal((await chapters.getChapter(p.id, chapter.id)).currentVersionId, revised.id);
    passed.push('P1-02 immutable chapter revisions and current pointer');
    const scene = await scenes.createScene(p.id, chapter.id, { orderIndex: 0, povCharacterId: person.id });
    const sv = await scenes.createVersion(p.id, scene.id, { content: 'original scene' });
    await scenes.activateVersion(p.id, scene.id, sv.id);
    const sv2 = await scenes.updateVersion(p.id, sv.id, { content: 'revised scene' });
    assert.equal((await scenes.getVersion(p.id, sv.id)).content, 'original scene');
    assert.equal(sv2.basedOnVersionId, sv.id);
    assert.equal((await scenes.getScene(p.id, scene.id)).currentVersionId, sv2.id);
    const draft = await drafts.createDraft(p.id, { targetType: 'scene_version', targetId: scene.id, draftType: 'write', payload: { content: 'AI candidate' } });
    const applied = await Promise.allSettled([drafts.applyDraft(p.id, draft.id, { activate: true }), drafts.applyDraft(p.id, draft.id, { activate: true })]);
    assert.equal(applied.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(await db.sceneVersion.count({ where: { sourceId: draft.id } }), 1);
    passed.push('P1-03 independent connections create exactly one draft result');
    const raced = await drafts.createDraft(p.id, { targetType: 'project_profile', targetId: p.id, draftType: 'update', payload: { title: 'raced' } });
    const stateRace = await Promise.allSettled([drafts.applyDraft(p.id, raced.id), drafts.discardDraft(p.id, raced.id)]);
    assert.equal(stateRace.filter((result) => result.status === 'fulfilled').length, 1);
    passed.push('P1-03 apply/discard race has one successful transition');
    const profile = await projects.update(p.id, { summary: 'original summary', tone: 'original tone' });
    const revision = await drafts.createDraft(p.id, {
      targetType: 'project_profile', targetId: p.id, draftType: 'update', payload: { summary: 'AI summary' },
    }, {
      intent: 'revise', fieldKeys: ['summary', 'tone'], currentValues: { summary: profile.summary, tone: profile.tone }, clearFieldKeys: [],
    });
    await assert.rejects(drafts.updateDraft(p.id, revision.id, { payload: { summary: '  ' } }), /clear/i);
    await projects.update(p.id, { tone: 'manual tone' });
    await drafts.applyDraft(p.id, revision.id);
    assert.equal((await projects.get(p.id)).tone, 'manual tone');
    const outdated = await drafts.createDraft(p.id, {
      targetType: 'project_profile', targetId: p.id, draftType: 'update', payload: { summary: 'stale suggestion' },
    }, {
      intent: 'revise', fieldKeys: ['summary'], currentValues: { summary: 'AI summary' }, clearFieldKeys: [],
    });
    await projects.update(p.id, { summary: 'manual summary' });
    await assert.rejects(drafts.applyDraft(p.id, outdated.id), { status: 409 });
    assert.equal((await drafts.getDraft(p.id, outdated.id)).status, 'pending');
    assert.equal((await projects.get(p.id)).summary, 'manual summary');
    const clear = await drafts.createDraft(p.id, {
      targetType: 'project_profile', targetId: p.id, draftType: 'update', payload: { summary: null },
    }, {
      intent: 'revise', fieldKeys: ['summary'], currentValues: { summary: 'manual summary' }, clearFieldKeys: ['summary'],
    });
    await drafts.applyDraft(p.id, clear.id);
    assert.equal((await projects.get(p.id)).summary, null);
    passed.push('profile application preserves manual edits and requires explicit field clears');
    const singleConnectionUrl = new URL(url);
    singleConnectionUrl.searchParams.set('connection_limit', '1');
    singleConnectionUrl.searchParams.set('pool_timeout', '1');
    const singleConnection = new PrismaClient({ datasources: { db: { url: singleConnectionUrl.toString() } } });
    try {
      const singleConnectionDrafts = new AiDraftsService(singleConnection as any);
      const draft = await singleConnectionDrafts.createDraft(p.id, {
        targetType: 'project_profile', targetId: p.id, draftType: 'update', payload: { logline: 'single connection' },
      });
      await singleConnectionDrafts.applyDraft(p.id, draft.id);
      assert.equal((await projects.get(p.id)).logline, 'single connection');
    } finally {
      await singleConnection.$disconnect();
    }
    passed.push('draft lifecycle runs with a single database connection');
    const failure = await drafts.createDraft(p.id, { targetType: 'scene_version', targetId: scene.id, draftType: 'write', payload: { content: 'must rollback' } });
    const beforeFailure = await scenes.getScene(p.id, scene.id);
    const failingDb: any = new Proxy(db, {
      get(target, key) {
        if (key === '$transaction') return (fn: any) => target.$transaction((tx) => fn(new Proxy(tx, {
          get(client, property) {
            if (property === 'generatedDraft') return new Proxy(client.generatedDraft, {
              get(model, operation) {
                if (operation === 'update') return async () => { throw new Error('injected final status failure'); };
                return Reflect.get(model, operation);
              },
            });
            return Reflect.get(client, property);
          },
        })));
        return Reflect.get(target, key);
      },
    });
    await assert.rejects(new AiDraftsService(failingDb, chapters, scenes).applyDraft(p.id, failure.id, { activate: true }));
    assert.equal(await db.sceneVersion.count({ where: { sourceId: failure.id } }), 0);
    assert.equal((await scenes.getScene(p.id, scene.id)).currentVersionId, beforeFailure.currentVersionId);
    assert.equal((await drafts.getDraft(p.id, failure.id)).status, 'pending');
    passed.push('P1-03 target insert and activation roll back on final status failure');
    const failChapterActivation = (client: object): any => new Proxy(client, {
      get(target, key, receiver) {
        if (key === '$transaction') return (fn: any) => db.$transaction((tx) => fn(failChapterActivation(tx)));
        if (key === 'chapter') return new Proxy(db.chapter, {
          get(model, operation) {
            if (operation === 'update') return async () => { throw new Error('injected chapter activation failure'); };
            return Reflect.get(model, operation);
          },
        });
        return Reflect.get(target, key, receiver);
      },
    });
    const chapterVersionCount = await db.chapterVersion.count({ where: { chapterId: chapter.id } });
    await assert.rejects(new ChaptersService(failChapterActivation(db)).assembleFromScenes(p.id, chapter.id, { activate: true }), /injected chapter activation failure/);
    assert.equal(await db.chapterVersion.count({ where: { chapterId: chapter.id } }), chapterVersionCount);
    await assert.rejects(chapters.assembleFromScenes(p.id, chapter.id, { changeSummary: 42 } as any), { status: 400 });
    passed.push('chapter assembly validates input and rolls back the new version if activation fails');
    const summary = await scenes.createSummary(p.id, scene.id, { summary: 'confirmed original' });
    await scenes.confirmSummary(p.id, summary.id);
    assert.equal((await scenes.updateSummary(p.id, summary.id, { summary: 'new candidate' })).canonStatus, 'draft');
    const handoff = await scenes.createHandoff(p.id, scene.id, { readerKnows: ['original'] });
    await scenes.confirmHandoff(p.id, handoff.id);
    assert.equal((await scenes.updateHandoff(p.id, handoff.id, { readerKnows: ['new'] })).canonStatus, 'draft');
    const cs = await chapters.createSummary(p.id, chapter.id, { summary: 'original' });
    await chapters.confirmSummary(p.id, cs.id);
    assert.equal((await chapters.updateSummary(p.id, cs.id, { summary: 'new' })).canonStatus, 'draft');
    passed.push('P1-04 summary and handoff edits invalidate confirmation');
    const scenePreview = await context.preview(p.id, { purpose: 'generate_scene', sceneId: scene.id, userInput: 'rescue', userGuidance: 'first person' });
    assert.equal(scenePreview.payload.related.povCharacter.personality, 'brave');
    assert.equal(scenePreview.payload.related.povCharacter.motivation, 'rescue');
    assert.equal(scenePreview.payload.userInput, 'rescue');
    const chapterSnapshot = await context.createSnapshot(p.id, { purpose: 'generate_chapter', chapterId: chapter.id, userGuidance: 'first person' });
    assert.equal((chapterSnapshot.payload as any).userGuidance, 'first person');
    passed.push('P1-06/P2-04 character fields and instructions survive snapshots');
    const current = await scenes.getScene(p.id, scene.id);
    await scenes.deleteVersion(p.id, current.currentVersionId!);
    assert.equal((await scenes.getScene(p.id, scene.id)).currentVersionId, null);
    const plan = await scenes.createPlan(p.id, scene.id, { outline: 'plan' });
    await scenes.activatePlan(p.id, scene.id, plan.id);
    await scenes.deletePlan(p.id, plan.id);
    assert.equal((await scenes.getScene(p.id, scene.id)).currentPlanId, null);
    passed.push('P2-01 deleting active resources clears pointers');
    const concurrentVersion = await scenes.createVersion(p.id, scene.id, { content: 'activation deletion race' });
    await Promise.allSettled([scenes.activateVersion(p.id, scene.id, concurrentVersion.id), scenes.deleteVersion(p.id, concurrentVersion.id)]);
    assert.equal((await scenes.getScene(p.id, scene.id)).currentVersionId, null);
    const concurrentPlan = await scenes.createPlan(p.id, scene.id, { outline: 'activation deletion race' });
    await Promise.allSettled([scenes.activatePlan(p.id, scene.id, concurrentPlan.id), scenes.deletePlan(p.id, concurrentPlan.id)]);
    assert.equal((await scenes.getScene(p.id, scene.id)).currentPlanId, null);
    passed.push('P2-01 activation/deletion races cannot restore deleted pointers');
    const cp = await planning.createChapterPlan(p.id, { title: 'race chapter creation' });
    const created = await Promise.allSettled([planning.createChapterFromPlan(p.id, cp.id), planning.createChapterFromPlan(p.id, cp.id)]);
    assert.equal(created.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(await db.chapter.count({ where: { title: 'race chapter creation' } }), 1);
    passed.push('P2-02 independent connections create one chapter per plan');
    const volume = await planning.createVolume(p.id, { title: 'concurrent chapter allocation' });
    const plans = await Promise.all(Array.from({ length: 8 }, (_, index) =>
      planning.createChapterPlan(p.id, { volumeId: volume.id, title: `concurrent plan ${index}` })));
    await Promise.all(plans.map((entry) => planning.createChapterFromPlan(p.id, entry.id)));
    const ordered = await chapters.listChapters(p.id);
    assert.equal(new Set(ordered.map((entry) => entry.orderIndex)).size, ordered.length);
    const reversedIds = ordered.map((entry) => entry.id).reverse();
    assert.deepEqual((await chapters.reorderChapters(p.id, { chapterIds: reversedIds })).map((entry) => entry.id), reversedIds);
    await assert.rejects(chapters.createChapter(p.id, { title: 'duplicate order', orderIndex: 0 }), { status: 409 });
    await assert.rejects(chapters.updateChapter(p.id, reversedIds[1], { orderIndex: 0 }), { status: 409 });
    const legacyFirst = await db.chapter.create({ data: { projectId: p.id, title: 'previous legacy chapter', orderIndex: 999, createdAt: new Date('2026-01-01') } });
    const legacySecond = await db.chapter.create({ data: { projectId: p.id, title: 'current legacy chapter', orderIndex: 999, createdAt: new Date('2026-01-02') } });
    const legacySummary = await chapters.createSummary(p.id, legacyFirst.id, { summary: 'same chapter order' });
    await chapters.confirmSummary(p.id, legacySummary.id);
    const previous = await chapters.listPreviousConfirmedSummaries(p.id, legacySecond, 1);
    assert.equal(previous[0]?.id, legacySummary.id);
    const archiveTestChapter = await chapters.createChapter(p.id, { title: 'no current plan' });
    const archived = await planning.createChapterPlan(p.id, { chapterId: archiveTestChapter.id, title: 'archived plan', status: 'archived' });
    assert.equal(await planning.findChapterPlanForContext(p.id, archiveTestChapter.id), null);
    assert.equal(archived.canonStatus, 'archived');
    assert.equal((await planning.updateChapterPlan(p.id, archived.id, { status: 'planned' })).canonStatus, 'draft');
    const legacy = await db.chapterPlan.update({ where: { id: archived.id }, data: { status: 'archived', canonStatus: 'draft' } });
    assert.equal(await planning.findChapterPlanForContext(p.id, legacy.chapterId!), null);
    passed.push('chapter allocation is project-wide and archived plans stay out of context');
    const otherCharacter = await characters.createCharacter(p.id, { name: 'relationship endpoint' });
    await characters.confirmCharacter(p.id, otherCharacter.id);
    const relationships = new RelationshipsService(db as any);
    const relation = { sourceType: 'character', sourceId: person.id, targetType: 'character', targetId: otherCharacter.id,
      relationType: 'ally', direction: 'bidirectional' };
    const reverse = { ...relation, sourceId: otherCharacter.id, targetId: person.id };
    const candidate = await drafts.createDraft(p.id, {
      targetType: 'story_relationship', draftType: 'story_entities',
      payload: { sourceKey: 'from', targetKey: 'to', relationType: 'ally', label: '同盟', description: '合作', direction: 'bidirectional' },
    }, { schemaVersion: 2 });
    const writes = await Promise.allSettled([
      relationships.createRelationship(p.id, { ...relation, canonStatus: 'confirmed' }),
      drafts.applyDraft(p.id, candidate.id, { endpointMap: { from: reverse.sourceId, to: reverse.targetId } }),
    ]);
    assert.equal(writes.filter((result) => result.status === 'fulfilled').length, 1);
    await assert.rejects(relationships.createRelationship(p.id, reverse), { status: 409 });
    assert.equal((await relationships.listConfirmedForContext(p.id, 12)).length, 1);
    await characters.archiveCharacter(p.id, otherCharacter.id);
    assert.equal((await relationships.listConfirmedForContext(p.id, 12)).length, 0);
    passed.push('manual and AI relationship writes share duplicate validation and archived endpoints stay out of context');
    const local = await db.lLMProvider.create({ data: { projectId: p.id, name: 'scoped', model: 'scoped', type: 'magpie', isDefault: true } });
    await db.lLMProvider.create({ data: { name: 'global', model: 'global', type: 'magpie', isDefault: true } });
    const providers = new LlmProviderService(db as any, { generateText: async () => ({ text: 'ok' }) } as any, { hasSecret: async () => false } as any);
    const generation = await providers.generateText(p.id, { messages: [] });
    assert.equal(generation.provider.id, local.id);
    passed.push('P2-03 actual PostgreSQL null sorting prefers project provider');
    const providerInputs = ['A', 'B', 'C'].map((name) => ({ projectId: q.id, name, model: 'scoped', isDefault: true }));
    const configured = await Promise.all(providerInputs.map((input) => providers.create(input)));
    assert.equal(await db.lLMProvider.count({ where: { projectId: q.id, deletedAt: null, isDefault: true } }), 1);
    await Promise.all([
      providers.setDefault(configured[0].id),
      providers.update(configured[1].id, { isDefault: true }),
      providers.setDefault(configured[2].id),
    ]);
    assert.equal(await db.lLMProvider.count({ where: { projectId: q.id, deletedAt: null, isDefault: true } }), 1);
    assert.equal(await db.lLMProvider.count({ where: { projectId: null, deletedAt: null, isDefault: true } }), 1);
    passed.push('concurrent provider creation and default switches keep one default per scope');
    const locations = new LocationsService(db as any);
    const a = await locations.createLocation(p.id, { name: 'A' });
    const b = await locations.createLocation(p.id, { name: 'B', parentId: a.id });
    await assert.rejects(locations.updateLocation(p.id, a.id, { parentId: b.id }), /ancestor cycle/);
    passed.push('P2-05 ancestor cycle rejected');
    const rootA = await locations.createLocation(p.id, { name: 'race root A' });
    const rootB = await locations.createLocation(p.id, { name: 'race root B' });
    const parents = await Promise.allSettled([locations.updateLocation(p.id, rootA.id, { parentId: rootB.id }), locations.updateLocation(p.id, rootB.id, { parentId: rootA.id })]);
    assert.equal(parents.filter((result) => result.status === 'fulfilled').length, 1);
    passed.push('P2-05 simultaneous parent changes cannot create a cycle');
    await chapters.deleteChapter(p.id, chapter.id);
    await assert.rejects(scenes.createVersion(p.id, scene.id, { content: 'forbidden' }));
    await projects.remove(p.id);
    await assert.rejects(scenes.getScene(p.id, scene.id));
    await assert.rejects(characters.getCharacter(p.id, person.id));
    await assert.rejects(drafts.getDraft(p.id, draft.id));
    passed.push('P1-05 deleted parents block direct child access and writes');
    await assert.rejects(projects.create({ title: 'invalid', genreIds: 'bad' } as any));
    await assert.rejects(providers.listMagpieModels({ baseUrl: 42 } as any));
    passed.push('P2-06 malformed input rejected before database/provider calls');
  } finally {
    await db.$disconnect();
    await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.$disconnect();
  }
  console.log(JSON.stringify({ temporarySchemaRemoved: true, checks: passed }, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
