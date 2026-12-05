import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { lockPromptTemplate } from '../../infrastructure/prisma/row-lock';
import { projectProfilePromptVersions, type ProjectProfileIntent } from './project-profile.prompts';
import { storyEntityPromptVersion } from './story-entity.prompts';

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

  async getProfileVersion(intent: ProjectProfileIntent, systemPrompt: string, userPrompt: string, client: Prisma.TransactionClient) {
    const templateId = `builtin:project-profile:${intent}`;
    await lockPromptTemplate(client, templateId);
    await client.promptTemplate.upsert({
      where: { id: templateId },
      create: { id: templateId, name: `project-profile-${intent}`, domain: 'novel', task: intent },
      update: {},
    });
    const version = projectProfilePromptVersions[intent];
    const saved = await client.promptVersion.upsert({
      where: { id: `builtin:${version}` },
      create: { id: `builtin:${version}`, promptTemplateId: templateId, version, systemPrompt, userPrompt },
      update: {},
    });
    if (saved.promptTemplateId !== templateId || saved.systemPrompt !== systemPrompt || saved.userPrompt !== userPrompt) {
      throw new Error(`Project profile prompt changed without a version update: ${version}`);
    }
    return saved;
  }

  async getStoryEntityVersion(systemPrompt: string, userPrompt: string, client: Prisma.TransactionClient) {
    const templateId = 'builtin:story-entity:generate';
    await lockPromptTemplate(client, templateId);
    await client.promptTemplate.upsert({
      where: { id: templateId },
      create: { id: templateId, name: 'story-entity-generate', domain: 'novel', task: 'generateStoryEntities' },
      update: {},
    });
    const saved = await client.promptVersion.upsert({
      where: { id: `builtin:${storyEntityPromptVersion}` },
      create: { id: `builtin:${storyEntityPromptVersion}`, promptTemplateId: templateId, version: storyEntityPromptVersion, systemPrompt, userPrompt },
      update: {},
    });
    if (saved.promptTemplateId !== templateId || saved.systemPrompt !== systemPrompt || saved.userPrompt !== userPrompt) {
      throw new Error(`Story entity prompt changed without a version update: ${storyEntityPromptVersion}`);
    }
    return saved;
  }
  // TODO: 管理 PromptTemplate、PromptVersion 和渲染。
  getVersioningRule() {
    return '<domain>.<task>.v<major>.<minor>.<patch>';
  }
}
