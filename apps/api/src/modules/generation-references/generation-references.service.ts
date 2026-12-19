import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { storyEntityKinds, storyEntityRegistry, type StoryEntityKind } from '@ai-novel/shared-types';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { lockChapter, lockChapterPlan, lockProject, lockScene } from '../../infrastructure/prisma/row-lock';
import { ScenesService } from '../scenes/scenes.service';
import { ChaptersService } from '../chapters/chapters.service';
import { LlmProviderReferenceService } from '../llm-provider/llm-provider-reference.service';
import { PlanningService } from '../planning/planning.service';
import { chapterTaskTargets, planningTaskTargets, sceneRecapTaskTargets, sceneTaskTargets, standardGenerationTaskTypes, storyEntityTaskTargets, type ChapterTaskType, type PlanningTaskType, type SceneTaskType } from './generation.contracts';

@Injectable()
export class GenerationReferencesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scenes: ScenesService = new ScenesService(prisma),
    private readonly chapters: ChaptersService = new ChaptersService(prisma),
    private readonly providers: LlmProviderReferenceService = new LlmProviderReferenceService(prisma),
    private readonly planning: PlanningService = new PlanningService(prisma),
  ) {}

  withClient(client: unknown) {
    return new GenerationReferencesService(client as PrismaService, this.scenes.withClient(client), this.chapters.withClient(client), this.providers.withClient(client), this.planning.withClient(client));
  }

  async task(projectId: string | null, taskId: string) {
    const task = await this.findTask(projectId, taskId);
    if (!task) throw new NotFoundException('generation task not found in project');
    return task;
  }

  findTask(projectId: string | null, taskId: string) {
    return this.prisma.generationTask.findFirst({ where: { id: taskId, projectId } });
  }

  provider(projectId: string, id: string) { return this.providers.get(projectId, id); }

  async ensureProject(projectId: string) {
    const project = await this.prisma.project.findFirst({ where: { id: projectId, deletedAt: null } });
    if (!project) throw new NotFoundException('project unavailable');
  }

  historyScene(projectId: string, sceneId: string) { return this.scenes.getHistoricalScene(projectId, sceneId); }

  historyChapter(projectId: string, chapterId: string) { return this.chapters.getHistoricalChapter(projectId, chapterId); }

  historyResult(projectId: string, type: 'scene_plan' | 'scene_version', id: string) {
    return this.scenes.getHistoricalResult(projectId, type, id);
  }

  auditResultPage(projectId: string, type: 'scene_plan' | 'scene_version', after?: string) {
    return this.scenes.auditResultPage(projectId, type, after);
  }

  async chapterTarget(projectId: string, chapterId: string, locking = false) {
    if (locking) {
      await lockProject(this.prisma, projectId);
      await lockChapter(this.prisma, projectId, chapterId);
    }
    const chapter = await this.chapters.getChapter(projectId, chapterId);
    if (chapter.status === 'archived') throw new BadRequestException('target_unavailable');
    return chapter;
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
    if (chapter.status === 'archived' || scene.canonStatus === 'archived') throw new BadRequestException('target_unavailable');
    return scene;
  }

  async planningVolumeTarget(projectId: string, volumeId: string, locking = false) {
    if (locking) await lockProject(this.prisma, projectId);
    await this.ensureProject(projectId);
    const volume = await this.planning.findActiveVolume(projectId, volumeId);
    if (!volume) throw new BadRequestException('target_unavailable');
    return volume;
  }

  async planningChapterPlanTarget(projectId: string, planId: string, locking = false) {
    if (locking) {
      await lockProject(this.prisma, projectId);
      await lockChapterPlan(this.prisma, projectId, planId);
    }
    await this.ensureProject(projectId);
    const plan = await this.planning.findActiveChapterPlan(projectId, planId);
    if (!plan || plan.status === 'archived' || plan.canonStatus === 'archived') {
      throw new BadRequestException('target_unavailable');
    }
    return plan;
  }

  async validateDraftSource(projectId: string | null, draft: { sourceTaskId?: string | null; sourceAttemptId?: string | null; outputIndex?: number | null; targetType: string; targetId?: string | null }, completing = false) {
    if (!draft.sourceTaskId) {
      if (projectId === null || draft.sourceAttemptId != null || draft.outputIndex != null) throw new BadRequestException('generation source must include task, attempt and output index');
      return;
    }
    const task = await this.task(projectId, draft.sourceTaskId);
    if (!task.inputFrozenAt && !draft.sourceAttemptId && !(standardGenerationTaskTypes as readonly string[]).includes(task.type)) return;
    if (!draft.sourceAttemptId || !Number.isInteger(draft.outputIndex) || draft.outputIndex! < 0) throw new BadRequestException('standard generation source requires attempt and output index');
    const attempt = await this.prisma.generationTaskAttempt.findFirst({ where: { id: draft.sourceAttemptId, taskId: task.id, projectId } });
    if (!attempt || attempt.status !== (completing ? 'running' : 'succeeded')) throw new BadRequestException('source attempt is invalid');
    if (task.type === 'extractFacts') {
      if (!projectId || !task.inputFrozenAt || task.status !== (completing ? 'running' : 'succeeded')
        || !task.chapterId || draft.targetType !== 'memory_proposal'
        || draft.targetId !== task.chapterId || draft.outputIndex !== 0) {
        throw new BadRequestException('draft target does not match memory extraction generation task');
      }
      if (task.sceneId) await this.target(projectId, task.chapterId, task.sceneId);
      else await this.chapterTarget(projectId, task.chapterId);
      return;
    }
    if (task.type === 'reviewWriting') {
      const expectedTargetId = task.sceneId ?? task.chapterId;
      if (!projectId || !task.inputFrozenAt || task.status !== (completing ? 'running' : 'succeeded')
        || !task.chapterId || !expectedTargetId || draft.targetType !== 'writing_review'
        || draft.targetId !== expectedTargetId || draft.outputIndex !== 0) {
        throw new BadRequestException('draft target does not match writing review generation task');
      }
      if (task.sceneId) await this.target(projectId, task.chapterId, task.sceneId);
      else await this.chapterTarget(projectId, task.chapterId);
      return;
    }
    if (task.type === 'generateProjectProfile') {
      if (!task.inputFrozenAt || task.status !== (completing ? 'running' : 'succeeded')
        || draft.targetType !== 'project_profile' || draft.targetId !== projectId || draft.outputIndex !== 0) {
        throw new BadRequestException('draft target does not match project profile generation task');
      }
      return;
    }
    if (task.type in planningTaskTargets) {
      const expectedTargetType = planningTaskTargets[task.type as PlanningTaskType];
      const input = (task.input && typeof task.input === 'object' ? task.input : {}) as Record<string, any>;
      const request = (input.request && typeof input.request === 'object' ? input.request : {}) as Record<string, any>;
      const expectedTargetId = task.type === 'generateVolumes'
        ? projectId
        : task.type === 'generateChapterPlans'
          ? (typeof request.volumeId === 'string' && request.volumeId.trim() ? request.volumeId.trim() : projectId)
          : (typeof request.planId === 'string' && request.planId.trim() ? request.planId.trim() : null);
      if (!task.inputFrozenAt || task.status !== (completing ? 'running' : 'succeeded')
        || !expectedTargetId || draft.targetType !== expectedTargetType
        || draft.targetId !== expectedTargetId || draft.outputIndex !== 0) {
        throw new BadRequestException(`draft target does not match ${task.type} generation task`);
      }
      return;
    }
    if (task.type in chapterTaskTargets) {
      const expectedTargetType = chapterTaskTargets[task.type as ChapterTaskType];
      if (!task.inputFrozenAt || task.status !== (completing ? 'running' : 'succeeded')
        || !task.chapterId || task.sceneId != null
        || draft.targetType !== expectedTargetType || draft.targetId !== task.chapterId || draft.outputIndex !== 0) {
        throw new BadRequestException(`draft target does not match ${task.type} generation task`);
      }
      return;
    }
    if (task.type === 'summarizeScene') {
      if (!task.inputFrozenAt || task.status !== (completing ? 'running' : 'succeeded')
        || !task.chapterId || !task.sceneId
        || !(sceneRecapTaskTargets as readonly string[]).includes(draft.targetType)
        || draft.targetId !== task.sceneId || (draft.outputIndex !== 0 && draft.outputIndex !== 1)) {
        throw new BadRequestException('draft target does not match scene recap generation task');
      }
      return;
    }
    if (task.type === 'generateStoryEntities') {
      if (!task.inputFrozenAt || task.status !== (completing ? 'running' : 'succeeded')
        || !(storyEntityTaskTargets as readonly string[]).includes(draft.targetType)) {
        throw new BadRequestException('draft target does not match story entity generation task');
      }
      const input = task.input as Record<string, any>;
      const request = input?.request ?? {};
      if (request.kind !== undefined && !storyEntityKinds.includes(request.kind)) throw new BadRequestException('invalid story entity kind');
      if (request.kind === undefined && !['story_character', 'story_location', 'story_relationship', 'story_cast'].includes(draft.targetType)) {
        throw new BadRequestException('story draft category requires a source kind');
      }
      if (request.kind && ['cast', 'prepare', 'classify'].includes(request.mode) && request.kind !== 'characters') {
        throw new BadRequestException('story draft category does not match source mode');
      }
      if (request.mode && !['cast', 'prepare', 'add', 'complete', 'classify', 'extract'].includes(request.mode)) throw new BadRequestException('invalid story entity mode');
      const expected = request.mode === 'cast' ? ['story_cast'] : request.mode === 'classify' ? ['story_relationship']
        : request.kind && request.kind !== 'characters' ? [storyEntityRegistry[request.kind as StoryEntityKind].targetType] : ['story_character', 'story_relationship'];
      if (request.kind && !expected.includes(draft.targetType)) throw new BadRequestException('story draft category does not match source request');
      if (draft.targetId != null) {
        const snapshot = await this.prisma.contextSnapshot.findFirst({ where: { id: task.contextSnapshotId!, projectId } });
        const payload = snapshot?.payload as Record<string, any> | undefined;
        const targets = request.mode === 'complete' ? payload?.completionTargets : request.mode === 'classify' ? payload?.relationshipTargets : [];
        if (!Array.isArray(targets) || !targets.some((target) => target.targetId === draft.targetId)) throw new BadRequestException('story revision target does not match source request');
      } else if (['complete', 'classify'].includes(request.mode)) throw new BadRequestException('story revision requires a target');
      return;
    }
    const type = task.type as SceneTaskType;
    if (!(type in sceneTaskTargets) || !task.inputFrozenAt || task.status !== (completing ? 'running' : 'succeeded')
      || !task.chapterId || !task.sceneId
      || draft.targetType !== sceneTaskTargets[type] || draft.targetId !== task.sceneId) {
      throw new BadRequestException('draft target does not match generation task');
    }
  }

  async validateStoryMaterial(projectId: string, material: Record<string, any>) {
    if (!material.chapterId || !material.id || !['scene_plan', 'scene_version', 'chapter_plan', 'chapter_version'].includes(material.type)
      || material.type.startsWith('scene_') !== Boolean(material.sceneId)) throw new BadRequestException('创作材料来源无效');
    await lockChapter(this.prisma, projectId, material.chapterId, true);
    let current: { id: string; updatedAt: Date; canonStatus?: string } | null;
    if (material.sceneId) {
      const chapter = await this.chapters.getChapter(projectId, material.chapterId);
      if (chapter.status === 'archived') throw new BadRequestException('来源章节不可用');
      await lockScene(this.prisma, projectId, material.sceneId);
      if (material.type === 'scene_plan') await this.prisma.$queryRaw`SELECT "id" FROM "ScenePlan" WHERE "id" = ${material.id} AND "projectId" = ${projectId} FOR UPDATE`;
      else await this.prisma.$queryRaw`SELECT "id" FROM "SceneVersion" WHERE "id" = ${material.id} AND "projectId" = ${projectId} FOR UPDATE`;
      const profile = await this.scenes.getProfile(projectId, material.sceneId);
      if (profile.scene.canonStatus === 'archived' || profile.scene.chapterId !== material.chapterId) throw new BadRequestException('来源场景不可用');
      current = material.type === 'scene_plan' ? profile.currentPlan : profile.currentVersion;
    } else {
      if (material.type === 'chapter_plan') await this.prisma.$queryRaw`SELECT "id" FROM "ChapterPlan" WHERE "id" = ${material.id} AND "projectId" = ${projectId} FOR UPDATE`;
      const profile = await this.chapters.getProfile(projectId, material.chapterId);
      if (profile.chapter.status === 'archived') throw new BadRequestException('来源章节不可用');
      current = material.type === 'chapter_plan'
        ? await new PlanningService(this.prisma).findChapterPlanForContext(projectId, material.chapterId) : profile.currentVersion;
    }
    if (!current || current.canonStatus === 'archived' || current.id !== material.id || current.updatedAt.toISOString() !== material.updatedAt) throw new BadRequestException('来源材料已修改或切换版本，请重新提取');
  }
}
