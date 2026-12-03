import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { lockChapter, lockProject, lockScene } from '../../infrastructure/prisma/row-lock';
import { ScenesService } from '../scenes/scenes.service';
import { ChaptersService } from '../chapters/chapters.service';
import { LlmProviderReferenceService } from '../llm-provider/llm-provider-reference.service';

export const sceneTaskTargets = { generateScenePlan: 'scene_plan', generateScene: 'scene_version' } as const;
export type SceneTaskType = keyof typeof sceneTaskTargets;

@Injectable()
export class GenerationReferencesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scenes: ScenesService = new ScenesService(prisma),
    private readonly chapters: ChaptersService = new ChaptersService(prisma),
    private readonly providers: LlmProviderReferenceService = new LlmProviderReferenceService(prisma),
  ) {}

  withClient(client: unknown) {
    return new GenerationReferencesService(client as PrismaService, this.scenes.withClient(client), this.chapters.withClient(client), this.providers.withClient(client));
  }

  async task(projectId: string, taskId: string) {
    const task = await this.prisma.generationTask.findFirst({ where: { id: taskId, projectId } });
    if (!task) throw new NotFoundException('generation task not found in project');
    return task;
  }

  provider(projectId: string, id: string) { return this.providers.get(projectId, id); }

  async ensureProject(projectId: string) {
    const project = await this.prisma.project.findFirst({ where: { id: projectId, deletedAt: null } });
    if (!project) throw new NotFoundException('project unavailable');
  }

  historyScene(projectId: string, sceneId: string) { return this.scenes.getHistoricalScene(projectId, sceneId); }

  historyResult(projectId: string, type: 'scene_plan' | 'scene_version', id: string) {
    return this.scenes.getHistoricalResult(projectId, type, id);
  }

  auditResultPage(projectId: string, type: 'scene_plan' | 'scene_version', after?: string) {
    return this.scenes.auditResultPage(projectId, type, after);
  }

  async target(projectId: string, chapterId: string, sceneId: string, locking = false) {
    if (locking) {
      await lockProject(this.prisma, projectId);
      await lockChapter(this.prisma, projectId, chapterId);
      await lockScene(this.prisma, projectId, sceneId);
    }
    const chapter = await this.chapters.getChapter(projectId, chapterId);
    const scene = await this.scenes.getScene(projectId, sceneId);
    if (scene.chapterId !== chapterId || scene.projectId !== projectId) throw new BadRequestException('scene target does not belong to chapter/project');
    if (chapter.status === 'archived' || (scene as any).canonStatus === 'archived') throw new BadRequestException('target_unavailable');
    return scene;
  }

  async validateDraftSource(projectId: string, draft: { sourceTaskId?: string | null; sourceAttemptId?: string | null; outputIndex?: number | null; targetType: string; targetId?: string | null }, completing = false) {
    if (!draft.sourceTaskId) {
      if (draft.sourceAttemptId != null || draft.outputIndex != null) throw new BadRequestException('generation source must include task, attempt and output index');
      return;
    }
    const task = await this.task(projectId, draft.sourceTaskId);
    if (!task.inputFrozenAt && !draft.sourceAttemptId) return;
    if (!draft.sourceAttemptId || !Number.isInteger(draft.outputIndex) || draft.outputIndex! < 0) throw new BadRequestException('standard generation source requires attempt and output index');
    const attempt = await this.prisma.generationTaskAttempt.findFirst({ where: { id: draft.sourceAttemptId, taskId: task.id, projectId } });
    if (!attempt || attempt.status !== (completing ? 'running' : 'succeeded')) throw new BadRequestException('source attempt is invalid');
    const type = task.type as SceneTaskType;
    if (!(type in sceneTaskTargets) || draft.targetType !== sceneTaskTargets[type] || draft.targetId !== task.sceneId) throw new BadRequestException('draft target does not match generation task');
  }
}
