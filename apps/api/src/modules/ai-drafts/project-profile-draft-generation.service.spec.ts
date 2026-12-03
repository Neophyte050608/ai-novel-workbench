import { strict as assert } from 'node:assert';
import { BadRequestException } from '@nestjs/common';
import { ProjectProfileDraftGenerationService } from './project-profile-draft-generation.service';
import { test } from 'node:test';

type AnyRecord = Record<string, any>;

function createService(options: { providerText?: string; providers?: AnyRecord[] } = {}) {
  const createdDrafts: AnyRecord[] = [];
  const contextBuilder = {
    previewCalls: [] as AnyRecord[],
    async preview(projectId: string, dto: AnyRecord) {
      this.previewCalls.push({ projectId, dto });
      return {
        projectId,
        purpose: 'generate_project_profile',
        targetType: 'project',
        targetId: projectId,
        payload: {
          project: { id: projectId, title: '旧标题', summary: '旧简介' },
          genres: [{ id: 'genre-1', name: '科幻' }],
          tags: [{ id: 'tag-1', name: '废土' }],
          userInput: dto.userInput,
          userGuidance: dto.userGuidance,
          selectedDrafts: [],
        },
        sourceRefs: [{ type: 'project', id: projectId, label: '旧标题' }],
        tokenEstimate: 120,
        metadata: {},
        builderVersion: 'context-builder-p1',
      };
    },
  };
  const aiDrafts = {
    async createDraft(projectId: string, dto: AnyRecord, metadata?: AnyRecord) {
      const draft = { id: `draft-${createdDrafts.length + 1}`, projectId, status: 'pending', ...dto, generationMetadata: metadata };
      createdDrafts.push(draft);
      return draft;
    },
  };
  const llmProvider = {
    generateCalls: [] as AnyRecord[],
    generateGlobalCalls: [] as AnyRecord[],
    async generateText(projectId: string, input: AnyRecord) {
      this.generateCalls.push({ projectId, input });
      if (!options.providers?.length && options.providers !== undefined) throw new BadRequestException('No enabled LLM provider is available');
      return {
        provider: { id: input.providerId ?? 'provider-1', model: input.model ?? 'novel-model' },
        result: { text: options.providerText ?? '{"title":"星海遗民","logline":"少女追索星门王座。","estimatedChapters":30}' },
      };
    },
    async generateGlobalText(input: AnyRecord) {
      this.generateGlobalCalls.push({ input });
      if (!options.providers?.length && options.providers !== undefined) throw new BadRequestException('No enabled LLM provider is available');
      return {
        provider: { id: input.providerId ?? 'provider-1', model: input.model ?? 'novel-model' },
        result: { text: options.providerText ?? '{"title":"星海遗民","logline":"少女追索星门王座。","estimatedChapters":30}' },
      };
    },
  };

  return {
    contextBuilder,
    aiDrafts,
    llmProvider,
    createdDrafts,
    service: new ProjectProfileDraftGenerationService(contextBuilder as any, aiDrafts as any, llmProvider as any),
  };
}

async function testCreatesNewProjectProfileCandidateWithoutPersistingDraft() {
  const { service, llmProvider, createdDrafts } = createService({
    providerText: JSON.stringify({
      compressedStory: '少女在废土拾得会说话的星星，踏上寻找星门的旅程；冲突升级后她发现星星是旧王朝核心；中期转折揭示自己是钥匙；高潮中她拒绝复辟并重启星门；结局里幸存者建立新航线。',
      title: '星海遗民',
      logline: '少女追索星门王座。',
      estimatedChapters: 30,
    }),
  });

  const candidate = await service.createNewProjectProfileCandidate({
    idea: '废土里捡到一颗会说话的星星',
    userGuidance: '先适合新建小说确认页审查',
    temperature: 0.5,
  });

  assert.equal(llmProvider.generateGlobalCalls[0].input.temperature, 0.5);
  assert.equal(llmProvider.generateGlobalCalls[0].input.metadata.purpose, 'generate_project_profile');
  assert.equal(createdDrafts.length, 0);
  assert.equal(candidate.payload.compressedStory, '少女在废土拾得会说话的星星，踏上寻找星门的旅程；冲突升级后她发现星星是旧王朝核心；中期转折揭示自己是钥匙；高潮中她拒绝复辟并重启星门；结局里幸存者建立新航线。');
  assert.equal(candidate.payload.title, '星海遗民');
  assert.equal(candidate.payload.estimatedChapters, 30);
  assert.match(candidate.textPreview, /星海遗民/);
  assert.match(llmProvider.generateGlobalCalls[0].input.messages[0].content, /compressedStory/);
  assert.match(llmProvider.generateGlobalCalls[0].input.messages[0].content, /开端、冲突升级、中期转折、高潮、结局/);
}

async function testCreatesProjectProfileDraftFromProviderJson() {
  const { service, contextBuilder, llmProvider, createdDrafts } = createService({
    providerText: JSON.stringify({
      changes: { title: '星海遗民', logline: '少女追索星门王座。', estimatedChapters: 30 },
      note: '', question: '',
    }),
  });

  const draft = await service.createProjectProfileDraft('project-1', {
    instruction: '修改标题，强调轻喜剧',
    fieldKeys: ['title', 'estimatedChapters'],
    temperature: 0.4,
  });

  assert.equal(contextBuilder.previewCalls[0].dto.purpose, 'generate_project_profile');
  assert.equal(contextBuilder.previewCalls[0].dto.userGuidance, '修改标题，强调轻喜剧');
  assert.equal(llmProvider.generateCalls[0].input.temperature, 0.4);
  assert.equal(createdDrafts.length, 1);
  assert.equal(draft.targetType, 'project_profile');
  assert.equal(draft.targetId, 'project-1');
  assert.equal(draft.draftType, 'update');
  const payload = draft.payload as AnyRecord;
  assert.equal(payload.compressedStory, undefined);
  assert.equal(payload.title, '星海遗民');
  assert.equal(payload.estimatedChapters, 30);
  assert.match(draft.textPreview ?? '', /星海遗民/);
  assert.match(llmProvider.generateCalls[0].input.messages[0].content, /指定/);
}

async function testDoesNotCreateDraftWhenProviderOutputIsInvalidJson() {
  const { service, createdDrafts } = createService({ providerText: '不是 JSON' });

  await assert.rejects(
    () => service.createProjectProfileDraft('project-1', { instruction: '调整简介', fieldKeys: ['summary'] }),
    (error) => error instanceof BadRequestException && /valid JSON/.test(error.message),
  );
  assert.equal(createdDrafts.length, 0);
}

async function testDoesNotCreateDraftWithoutAllowedPayloadFields() {
  const { service, createdDrafts } = createService({ providerText: '{"status":"archived","metadata":{"x":1}}' });

  await assert.rejects(
    () => service.createProjectProfileDraft('project-1', { instruction: '调整简介', fieldKeys: ['summary'] }),
    (error) => error instanceof BadRequestException && /changes object|allowed project profile field/.test(error.message),
  );
  assert.equal(createdDrafts.length, 0);
}

async function run() {
  await testCreatesNewProjectProfileCandidateWithoutPersistingDraft();
  await testCreatesProjectProfileDraftFromProviderJson();
  await testDoesNotCreateDraftWhenProviderOutputIsInvalidJson();
  await testDoesNotCreateDraftWithoutAllowedPayloadFields();
  console.log('project profile draft generation service behavior tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});

test('existing novel changes only selected fields and records review note without applying', async () => {
  const { service, llmProvider, createdDrafts } = createService({ providerText: JSON.stringify({
    changes: { summary: '新的简介', title: '越界标题', compressedStory: '不要重新开书', status: 'archived' },
    note: '压缩背景说明', question: '',
  }) });
  const result = await service.createProjectProfileDraft('project-1', { instruction: '缩短简介', fieldKeys: ['summary'] });
  assert.deepEqual(result.payload, { summary: '新的简介' });
  assert.equal((result.generationMetadata as AnyRecord).note, '压缩背景说明');
  assert.equal(createdDrafts.length, 1);
  assert.match(llmProvider.generateCalls[0].input.messages[0].content, /不重新构思/);
  assert.match(llmProvider.generateCalls[0].input.messages[1].content, /summary/);
});

test('blocking question is preserved as review metadata with no applyable payload', async () => {
  const { service } = createService({ providerText: '{"changes":{},"note":"当前设定需要澄清","question":"主角是否仍为灯塔守夜人？"}' });
  const result = await service.createProjectProfileDraft('project-1', { instruction: '把主角改成反派', fieldKeys: ['protagonist'] });
  assert.deepEqual(result.payload, {});
  assert.equal((result.generationMetadata as AnyRecord).question, '主角是否仍为灯塔守夜人？');
});

test('feedback can use a previously cleared candidate without interpreting it as a new clear request', async () => {
  const { service, llmProvider } = createService({ providerText: '{"changes":{"summary":"重新补写的简介"},"note":"","question":""}' });
  const result = await service.createProjectProfileDraft('project-1', { instruction: '现在补写简介', fieldKeys: ['summary'], candidate: { summary: null } });
  assert.deepEqual(result.payload, { summary: '重新补写的简介' });
  assert.match(llmProvider.generateCalls[0].input.messages[1].content, /"summary": null/);
});

test('reimagine is explicit and outputs the selected mainPlot rather than a new project', async () => {
  const { service, llmProvider } = createService({ providerText: '{"changes":{"mainPlot":"新的主线"},"note":"","question":""}' });
  const result = await service.createProjectProfileDraft('project-1', { intent: 'reimagine', instruction: '重新构思结局', fieldKeys: ['mainPlot'] });
  assert.deepEqual(result.payload, { mainPlot: '新的主线' });
  assert.match(llmProvider.generateCalls[0].input.messages[0].content, /替代故事/);
});

test('existing request rejects missing/controlled fields and malformed output before saving', async () => {
  const { service, llmProvider } = createService();
  await assert.rejects(service.createProjectProfileDraft('p', { instruction: '修改', fieldKeys: [] }));
  await assert.rejects(service.createProjectProfileDraft('p', { instruction: '修改', fieldKeys: ['status'] as any }));
  await assert.rejects(service.createProjectProfileDraft('p', { idea: '旧入口' } as any));
  assert.equal(llmProvider.generateCalls.length, 0);
  for (const text of [
    '这里是结果：{"changes":{"summary":"简介"}}',
    '{"changes":{"summary":{"set":"bad"}},"note":"","question":""}',
    '{"changes":{"summary":null},"note":"","question":""}',
  ]) {
    const next = createService({ providerText: text });
    await assert.rejects(next.service.createProjectProfileDraft('p', { instruction: '修改简介', fieldKeys: ['summary'] }));
    assert.equal(next.createdDrafts.length, 0);
  }
});
