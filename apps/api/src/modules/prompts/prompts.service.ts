import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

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
  // TODO: 管理 PromptTemplate、PromptVersion 和渲染。
  getVersioningRule() {
    return '<domain>.<task>.v<major>.<minor>.<patch>';
  }
}
