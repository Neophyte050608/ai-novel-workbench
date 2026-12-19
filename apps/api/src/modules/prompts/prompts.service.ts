import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { lockPromptTemplate } from '../../infrastructure/prisma/row-lock';
import { projectProfilePromptVersions, type ProjectProfileIntent } from './project-profile.prompts';
import { storyEntityMessages, storyEntityPromptVersion } from './story-entity.prompts';
import { storyEntityKinds } from '@ai-novel/shared-types';
import { sceneWritingPromptVersions, type SceneWritingPromptIntent } from './scene-writing.prompts';
import { planningPromptVersions, type PlanningPromptIntent } from './planning.prompts';
import { memoryPromptVersions, type MemoryPromptIntent } from './memory.prompts';
import { writingReviewPromptVersions, type WritingReviewPromptIntent } from './writing-review.prompts';

@Injectable()
export class PromptsService {
  constructor(private readonly prisma: PrismaService) {}

  withClient(client: unknown) { return new PromptsService(client as PrismaService); }

  async getVersionForProject(projectId: string, versionId: string) {
    const version = await this.prisma.promptVersion.findFirst({ where: { id: versionId }, include: { promptTemplate: true } });
    if (!version || version.promptTemplate.projectId != null && version.promptTemplate.projectId !== projectId) throw new NotFoundException('prompt version not available in project');
    return version;
  }

  getRender(taskId: string) { return this.prisma.promptRender.findUnique({ where: { generationTaskId: taskId } }); }

  recordRender(data: Prisma.PromptRenderUncheckedCreateInput) { return this.prisma.promptRender.create({ data }); }

  private async getBuiltinVersion(
    templateId: string,
    name: string,
    task: string,
    version: string,
    systemPrompt: string,
    userPrompt: string,
    label: string,
    client: Prisma.TransactionClient,
    versionId = `builtin:${version}`,
    verifyMemoryIdentity = false,
  ) {
    await lockPromptTemplate(client, templateId);
    const template = await client.promptTemplate.upsert({
      where: { id: templateId },
      create: { id: templateId, name, domain: 'novel', task },
      update: {},
    });
    if (verifyMemoryIdentity && (template.name !== name || template.domain !== 'novel' || template.task !== task)) {
      throw new Error(`${label} prompt template changed without a version update: ${version}`);
    }
    const saved = await client.promptVersion.upsert({
      where: { id: versionId },
      create: { id: versionId, promptTemplateId: templateId, version, systemPrompt, userPrompt },
      update: {},
    });
    if (saved.promptTemplateId !== templateId || saved.systemPrompt !== systemPrompt || saved.userPrompt !== userPrompt
      || verifyMemoryIdentity && saved.version !== version) {
      throw new Error(`${label} prompt changed without a version update: ${version}`);
    }
    return saved;
  }

  getProfileVersion(intent: ProjectProfileIntent, systemPrompt: string, userPrompt: string, client: Prisma.TransactionClient) {
    return this.getBuiltinVersion(
      `builtin:project-profile:${intent}`,
      `project-profile-${intent}`,
      intent,
      projectProfilePromptVersions[intent],
      systemPrompt,
      userPrompt,
      'Project profile',
      client,
    );
  }

  getStoryEntityVersion(systemPrompt: string, userPrompt: string, client: Prisma.TransactionClient) {
    const kind = storyEntityKinds.find((candidate) => candidate !== 'characters' && candidate !== 'locations'
      && storyEntityMessages({ request: { kind: candidate } })[0].content === systemPrompt);
    if (!kind && systemPrompt !== storyEntityMessages({ request: { kind: 'characters' } })[0].content) {
      return Promise.reject(new Error(`Story entity prompt changed without a version update: ${storyEntityPromptVersion}`));
    }
    return this.getBuiltinVersion(
      kind ? `builtin:story-entity:generate:${kind}` : 'builtin:story-entity:generate',
      kind ? `story-entity-generate-${kind}` : 'story-entity-generate',
      'generateStoryEntities',
      storyEntityPromptVersion,
      systemPrompt,
      userPrompt,
      'Story entity',
      client,
      kind ? `builtin:${storyEntityPromptVersion}:${kind}` : undefined,
    );
  }

  getSceneWritingVersion(intent: SceneWritingPromptIntent, systemPrompt: string, userPrompt: string, client: Prisma.TransactionClient) {
    const taskByIntent: Record<SceneWritingPromptIntent, string> = {
      chapter_scenes: 'generateChapterScenes',
      scene_plan: 'generateScenePlan',
      scene_version: 'generateScene',
      scene_partial_edit: 'generateScene',
      scene_recap: 'summarizeScene',
      chapter_version: 'polishChapter',
      chapter_summary: 'summarizeChapter',
    };
    return this.getBuiltinVersion(
      `builtin:scene-writing:${intent}`,
      `scene-writing-${intent}`,
      taskByIntent[intent],
      sceneWritingPromptVersions[intent],
      systemPrompt,
      userPrompt,
      'Scene writing',
      client,
    );
  }

  getPlanningVersion(intent: PlanningPromptIntent, systemPrompt: string, userPrompt: string, client: Prisma.TransactionClient) {
    const taskByIntent: Record<PlanningPromptIntent, string> = {
      volumes: 'generateVolumes',
      chapter_plans: 'generateChapterPlans',
      chapter_plan: 'generateChapterPlan',
    };
    return this.getBuiltinVersion(
      `builtin:planning:${intent}`,
      `planning-${intent}`,
      taskByIntent[intent],
      planningPromptVersions[intent],
      systemPrompt,
      userPrompt,
      'Planning',
      client,
    );
  }

  getMemoryVersion(intent: MemoryPromptIntent, systemPrompt: string, userPrompt: string, client: Prisma.TransactionClient) {
    return this.getBuiltinVersion(
      'builtin:memory:extract_memory',
      'memory-extract',
      'extractFacts',
      memoryPromptVersions[intent],
      systemPrompt,
      userPrompt,
      'Memory extraction',
      client,
      undefined,
      true,
    );
  }

  getWritingReviewVersion(
    intent: WritingReviewPromptIntent,
    systemPrompt: string,
    userPrompt: string,
    client: Prisma.TransactionClient,
  ) {
    return this.getBuiltinVersion(
      'builtin:writing-review:review_writing',
      'writing-review',
      'reviewWriting',
      writingReviewPromptVersions[intent],
      systemPrompt,
      userPrompt,
      'Writing review',
      client,
      undefined,
      true,
    );
  }
}
