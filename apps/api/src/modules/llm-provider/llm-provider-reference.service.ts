import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

/** Non-secret read projection for generation ownership and configuration checks. */
@Injectable()
export class LlmProviderReferenceService {
  constructor(private readonly prisma: PrismaService) {}
  withClient(client: unknown) { return new LlmProviderReferenceService(client as PrismaService); }

  async get(projectId: string, id: string) {
    const provider = await this.prisma.lLMProvider.findFirst({ where: { id, deletedAt: null, isEnabled: true } });
    if (!provider || provider.projectId != null && provider.projectId !== projectId) throw new NotFoundException('provider unavailable in project');
    return { id: provider.id, type: provider.type, model: provider.model, baseUrl: provider.baseUrl };
  }
}
