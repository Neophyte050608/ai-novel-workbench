import { strict as assert } from 'node:assert';
import { BadRequestException } from '@nestjs/common';
import { ProjectProfileDraftGenerationService } from './project-profile-draft-generation.service';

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
    async createDraft(projectId: string, dto: AnyRecord) {
      const draft = { id: `draft-${createdDrafts.length + 1}`, projectId, status: 'pending', ...dto };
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
      compressedStory: '开端：少女得到星星。冲突升级：各城邦争夺星核。中期转折：星星其实保存旧王意识。高潮：少女切断王座控制。结局：星门向普通人开放。',
      title: '星海遗民',
      logline: '少女追索星门王座。',
      estimatedChapters: 30,
    }),
  });

  const draft = await service.createProjectProfileDraft('project-1', {
    idea: '废土里捡到一颗会说话的星星',
    userGuidance: '轻喜剧',
    selectedDraftIds: ['draft-old'],
    includeDrafts: true,
    temperature: 0.4,
  });

  assert.equal(contextBuilder.previewCalls[0].dto.purpose, 'generate_project_profile');
  assert.equal(contextBuilder.previewCalls[0].dto.userInput, '废土里捡到一颗会说话的星星');
  assert.equal(contextBuilder.previewCalls[0].dto.includeDrafts, true);
  assert.equal(llmProvider.generateCalls[0].input.temperature, 0.4);
  assert.equal(createdDrafts.length, 1);
  assert.equal(draft.targetType, 'project_profile');
  assert.equal(draft.targetId, 'project-1');
  assert.equal(draft.draftType, 'update');
  const payload = draft.payload as AnyRecord;
  assert.equal(payload.compressedStory, '开端：少女得到星星。冲突升级：各城邦争夺星核。中期转折：星星其实保存旧王意识。高潮：少女切断王座控制。结局：星门向普通人开放。');
  assert.equal(payload.title, '星海遗民');
  assert.equal(payload.estimatedChapters, 30);
  assert.match(draft.textPreview ?? '', /星海遗民/);
  assert.match(llmProvider.generateCalls[0].input.messages[0].content, /完整故事雏形/);
}

async function testDoesNotCreateDraftWhenProviderOutputIsInvalidJson() {
  const { service, createdDrafts } = createService({ providerText: '不是 JSON' });

  await assert.rejects(
    () => service.createProjectProfileDraft('project-1', { idea: '想法' }),
    (error) => error instanceof BadRequestException && /valid JSON/.test(error.message),
  );
  assert.equal(createdDrafts.length, 0);
}

async function testDoesNotCreateDraftWithoutAllowedPayloadFields() {
  const { service, createdDrafts } = createService({ providerText: '{"status":"archived","metadata":{"x":1}}' });

  await assert.rejects(
    () => service.createProjectProfileDraft('project-1', { idea: '想法' }),
    (error) => error instanceof BadRequestException && /allowed project profile field/.test(error.message),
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
