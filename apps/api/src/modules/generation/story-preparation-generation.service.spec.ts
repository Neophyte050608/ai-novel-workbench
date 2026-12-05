import { strict as assert } from 'node:assert';
import { BadRequestException } from '@nestjs/common';
import { StoryPreparationGenerationService } from './story-preparation-generation.service';
import { test } from 'node:test';
import { storyCharacterFields, storyLocationFields } from '@ai-novel/shared-types';

type AnyRecord = Record<string, any>;

function createService(providerText: string) {
  const contextBuilder = {
    async storyPreparationDetails() { return {}; },
    async getStoryFeedbackSources() { return []; },
    previewCalls: [] as AnyRecord[],
    async preview(projectId: string, dto: AnyRecord) {
      this.previewCalls.push({ projectId, dto });
      return {
        projectId, purpose: dto.purpose, targetType: 'project', targetId: projectId,
        payload: { project: { id: projectId, title: '雾港' }, request: { kind: dto.purpose === 'generate_characters' ? 'characters' : 'locations', count: dto.count }, confirmed: { characters: [], locations: [], relationships: [] }, selectedDrafts: [] },
        sourceRefs: [{ type: 'project', id: projectId }], tokenEstimate: 100, metadata: {}, builderVersion: 'context-builder-p1',
      };
    },
  };
  const execution = {
    inputs: [] as AnyRecord[],
    async execute(input: AnyRecord) {
      this.inputs.push(input);
      return input.parse(providerText);
    },
  };
  return { contextBuilder, execution, service: new StoryPreparationGenerationService(contextBuilder as any, execution as any) };
}

function completeCharacter(values: AnyRecord) {
  return { ...Object.fromEntries(storyCharacterFields.map((field) => [field.key, field.numeric ? 5 : field.list ? [] : '设定'])),
    roleType: 'supporting', fieldStatus: {}, ...values };
}

function completeLocation(values: AnyRecord) {
  return { ...Object.fromEntries(storyLocationFields.map((field) => [field.key, field.numeric ? 5 : field.list ? [] : '设定'])),
    fieldStatus: {}, ...values };
}

test('character generation requests the character purpose with count and parses characters plus relationships', async () => {
  const { service, contextBuilder, execution } = createService(JSON.stringify({
    characters: [
      completeCharacter({ key: 'c1', name: '林砚', role: '主角', motivation: '查清父亲失踪', importance: 9, status: 'confirmed', projectId: 'hack' }),
      completeCharacter({ key: 'c2', name: '周渡', role: '对手', motivation: '阻止调查', importance: 7 }),
    ],
    locations: [{ key: 'l1', name: '港口', summary: '不应出现在人物结果中' }],
    relationships: [{ sourceKey: 'c1', targetKey: 'c2', relationType: 'rival', label: '对手', description: '表面合作，互相试探' }],
  }));

  const outputs = await service.generate('project-1', { kind: 'characters', count: 2, instruction: '保留主角身份' }) as AnyRecord[];

  assert.equal(contextBuilder.previewCalls[0].dto.purpose, 'generate_characters');
  assert.equal(contextBuilder.previewCalls[0].dto.count, 2);
  assert.equal(contextBuilder.previewCalls[0].dto.userGuidance, '保留主角身份');
  assert.equal(execution.inputs[0].taskType, 'generateStoryEntities');
  assert.equal(outputs.length, 3);
  assert.equal(outputs[0].payload.name, '林砚');
  assert.equal(outputs[0].payload.key, 'c1');
  assert.equal(outputs[0].payload.status, undefined);
  assert.equal(outputs[0].payload.projectId, undefined);
  assert.equal(outputs[0].metadata.kind, 'characters');
  assert.equal(outputs[2].metadata.kind, 'relationships');
  assert.equal(outputs[2].payload.sourceKey, 'c1');
});

test('location generation only keeps location fields and accepts the requested count', async () => {
  const { service, contextBuilder } = createService(JSON.stringify({
    characters: [{ key: 'c1', name: '林砚' }],
    locations: [
      completeLocation({ key: 'l1', name: '旧灯塔', narrativeRole: '开篇冲突发生地', importance: 6, canonStatus: 'confirmed' }),
      completeLocation({ key: 'l2', name: '缉私码头', narrativeRole: '对峙', importance: 5 }),
    ],
  }));

  const outputs = await service.generate('project-1', { kind: 'locations', count: 2 }) as AnyRecord[];

  assert.equal(contextBuilder.previewCalls[0].dto.purpose, 'generate_locations');
  assert.equal(outputs.length, 2);
  assert.equal(outputs[0].payload.name, '旧灯塔');
  assert.equal(outputs[0].payload.canonStatus, undefined);
  assert.equal(outputs[1].payload.name, '缉私码头');
});

test('invalid kind, count and empty output are rejected', async () => {
  const { service } = createService('{"characters":[],"locations":[],"relationships":[]}');
  await assert.rejects(() => service.generate('project-1', { kind: 'factions' as any }), /characters or locations/);
  await assert.rejects(() => service.generate('project-1', { kind: 'characters', count: 11 }), /between 1 and 10/);
  await assert.rejects(() => service.generate('project-1', { kind: 'characters', count: 1 }), (error) => error instanceof BadRequestException && /usable story entity/.test(error.message));
});

test('ambiguous keys, wrong field types and invalid temperature fail before publishing', async () => {
  const duplicate = createService(JSON.stringify({ characters: [completeCharacter({ key: 'x', name: '甲' }), completeCharacter({ key: 'x', name: '乙' })] }));
  await assert.rejects(() => duplicate.service.generate('project-1', { kind: 'characters', count: 2 }), /unique/);
  const invalidName = createService('{"characters":[{"name":123}]}');
  await assert.rejects(() => invalidName.service.generate('project-1', { kind: 'characters' }), /字段/);
  const invalidImportance = createService('{"locations":[{"name":"码头","importance":"9"}]}');
  await assert.rejects(() => invalidImportance.service.generate('project-1', { kind: 'locations' }), /重要度/);
  await assert.rejects(() => duplicate.service.generate('project-1', { kind: 'characters', temperature: 3 }), /temperature/);
});

test('dangling relationships and short output fail before publishing', async () => {
  const { service } = createService(JSON.stringify({ characters: [completeCharacter({ key: 'c1', name: '林砚' })],
    relationships: [{ sourceKey: 'c1', targetKey: 'missing', relationType: 'rival', label: '对手', description: '冲突' }] }));
  await assert.rejects(() => service.generate('project-1', { kind: 'characters', count: 1 }), /悬空/);
  await assert.rejects(() => service.generate('project-1', { kind: 'characters', count: 5 }), /数量/);
});

test('feedback-only relationships permit zero new dossiers and preserve the requested kind', async () => {
  const { service, contextBuilder } = createService(JSON.stringify({
    characters: [],
    relationships: [{ sourceKey: 'existing1', targetKey: 'existing2', relationType: 'ally', label: '同行', description: '彼此扶持' }],
  }));
  contextBuilder.getStoryFeedbackSources = async () => [{
    id: 'relation', targetId: null, targetType: 'story_relationship', updatedAt: new Date(),
    payload: { sourceKey: 'existing1', targetKey: 'existing2' },
  }] as any;
  const originalPreview = contextBuilder.preview.bind(contextBuilder);
  contextBuilder.preview = async (id, input) => {
    const context = await originalPreview(id, input);
    (context.payload as AnyRecord).existingNames = { characters: [{ id: 'existing1' }, { id: 'existing2' }] };
    return context;
  };
  const outputs = await service.generate('p', { kind: 'characters', mode: 'add', count: 0, feedback: '调整关系', sourceDraftIds: ['relation'] }) as AnyRecord[];
  assert.equal(outputs.length, 1);
  assert.equal(outputs[0].metadata.kind, 'relationships');
  contextBuilder.getStoryFeedbackSources = async () => [];
  await assert.rejects(() => service.generate('p', { kind: 'characters', mode: 'add', count: 0 }), /数量|count/);
});

test('adjusting a story character retains its original identity requirement', async () => {
  const { service, contextBuilder } = createService(JSON.stringify({ characters: [completeCharacter({ key: 'c1', name: '替换的配角' })] }));
  contextBuilder.getStoryFeedbackSources = async () => [{
    id: 'character', targetId: null, targetType: 'story_character', updatedAt: new Date(),
    payload: { key: 'c1', name: '砾', aliases: [], roleType: 'protagonist', castKey: 'r1' },
    generationMetadata: { requiredIdentity: { name: '砾', aliases: [], roleType: 'protagonist', castKey: 'r1' } },
  }] as any;
  await assert.rejects(() => service.generate('p', { kind: 'characters', count: 1, feedback: '细化动机', sourceDraftIds: ['character'] }), /身份|砾/);
});

test('feedback mode must agree with the kind of revision source', async () => {
  const { service, contextBuilder } = createService('{}');
  contextBuilder.storyPreparationDetails = async () => ({
    completionTargets: [{ targetId: 'r1', current: {}, missingFields: ['kind'] }],
  }) as any;
  contextBuilder.getStoryFeedbackSources = async () => [{
    id: 'relation', targetId: 'r1', targetType: 'story_relationship', updatedAt: new Date(), payload: {},
    generationMetadata: { mode: 'classify' },
  }] as any;
  await assert.rejects(() => service.generate('p', {
    kind: 'characters', mode: 'complete', targetIds: ['r1'], sourceDraftIds: ['relation'], feedback: '调整',
  }), /不一致/);
});
