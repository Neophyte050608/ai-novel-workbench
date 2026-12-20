import { Injectable, NotFoundException } from '@nestjs/common';
import type { AiToolCallTraceItem, AiToolSourceRef } from '@ai-novel/shared-types';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { GenerationReferencesService } from '../generation-references/generation-references.service';
import { PromptsService } from '../prompts/prompts.service';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import { generationRequestHash } from './generation-input';
import type { GenerationTask, GenerationTaskAttempt } from '@prisma/client';
import type { GenerationTaskType } from './generation.types';

export type TraceWarning = { code: string; id: string; field?: string };

@Injectable()
export class GenerationTraceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly references: GenerationReferencesService = new GenerationReferencesService(prisma),
    private readonly drafts: AiDraftsService = new AiDraftsService(prisma),
    private readonly prompts: PromptsService = new PromptsService(prisma),
    private readonly context: ContextBuilderService = new ContextBuilderService(prisma),
  ) {}

  async getTrace(projectId: string, taskId: string, expand = false) {
    await this.references.ensureProject(projectId);
    return this.assembleTrace(projectId, taskId, expand);
  }

  getGlobalProfileTrace(taskId: string, expand = false) {
    return this.assembleTrace(null, taskId, expand);
  }

  async getProjectCreationTrace(projectId: string, expand = false) {
    await this.references.ensureProject(projectId);
    const candidate = await this.drafts.findNewProjectSource(projectId);
    if (!candidate?.sourceTaskId) throw new NotFoundException('Project creation has no generation trace');
    return this.getGlobalProfileTrace(candidate.sourceTaskId, expand);
  }

  private async assembleTrace(projectId: string | null, taskId: string, expand = false) {
    const task = await this.references.task(projectId, taskId);
    if (projectId === null && task.type !== 'generateProjectProfile') throw new NotFoundException('new project generation task not found');
    const warnings: TraceWarning[] = [];
    const target = projectId && task.sceneId ? await this.references.historyScene(projectId, task.sceneId) : null;
    if (projectId && task.sceneId) {
      const chapter = target ? await this.references.historyChapter(projectId, target.chapterId) : null;
      if (!target || target.deletedAt || target.canonStatus === 'archived' || target.chapterId !== task.chapterId
        || !chapter || chapter.deletedAt || chapter.status === 'archived') {
        warnings.push({ code: 'target_unavailable', id: task.sceneId });
      }
    } else if (projectId && ['generateChapterScenes', 'generateChapter', 'polishChapter', 'rewriteChapter', 'summarizeChapter', 'extractFacts', 'reviewWriting'].includes(task.type) && task.chapterId) {
      const chapter = await this.references.historyChapter(projectId, task.chapterId);
      if (!chapter || chapter.deletedAt || chapter.status === 'archived') {
        warnings.push({ code: 'target_unavailable', id: task.chapterId });
      }
    }
    const attempts = await this.prisma.generationTaskAttempt.findMany({ where: { taskId }, orderBy: { attemptNo: 'asc' } });
    if (attempts.some((attempt) => attempt.projectId !== projectId && (attempt.projectId !== null || task.inputFrozenAt))) throw new NotFoundException('attempt project boundary mismatch');
    const drafts = await this.drafts.listTaskDrafts(projectId, taskId);
    const render = await this.prompts.getRender(taskId);
    let snapshot: Awaited<ReturnType<ContextBuilderService['getSnapshot']>> | null = null;
    if (task.contextSnapshotId) {
      try {
        snapshot = await this.context.getTraceSnapshot(projectId, task.contextSnapshotId);
        if (!snapshot) warnings.push({ code: 'missing_reference', id: task.id, field: 'contextSnapshotId' });
      }
      catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
        warnings.push({ code: 'missing_reference', id: task.id, field: 'contextSnapshotId' });
      }
    }
    if (task.inputFrozenAt && !render) warnings.push({ code: 'missing_reference', id: task.id, field: 'promptRender' });
    if (render && task.effectiveConfig && snapshot) {
      const hash = generationRequestHash({ messages: [{ role: 'system', content: render.renderedSystem }, { role: 'user', content: render.renderedUser }], config: task.effectiveConfig, context: snapshot.payload });
      if (hash !== render.renderedHash || attempts.some((attempt) => attempt.requestHash && attempt.requestHash !== hash)) warnings.push({ code: 'input_integrity_mismatch', id: task.id });
    }
    if (!task.inputFrozenAt && task.type !== 'generateProjectProfile') warnings.push({ code: 'legacy_incomplete', id: task.id });
    for (const draft of drafts) {
      if (!draft.sourceAttemptId) warnings.push({ code: 'legacy_incomplete', id: draft.id, field: 'sourceAttemptId' });
      else if (!attempts.some((attempt) => attempt.id === draft.sourceAttemptId)) warnings.push({ code: 'missing_reference', id: draft.id, field: 'sourceAttemptId' });
      if (projectId) warnings.push(...await this.checkAppliedResult(projectId, draft));
    }
    const toolTraceEvents = typeof this.prisma.generationEvent?.findMany === 'function'
      ? await this.prisma.generationEvent.findMany({
          where: { taskId, type: 'tool_trace' },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    const toolTraceByAttempt = new Map<string, Record<string, unknown>>();
    const allToolCalls: AiToolCallTraceItem[] = [];
    const toolSourceRefMap = new Map<string, AiToolSourceRef>();
    for (const event of toolTraceEvents) {
      const payload = event.payload && typeof event.payload === 'object' && !Array.isArray(event.payload)
        ? (event.payload as Record<string, unknown>)
        : null;
      if (!payload) continue;
      if (typeof payload.attemptId === 'string') {
        toolTraceByAttempt.set(payload.attemptId, payload);
      }
      if (Array.isArray(payload.toolCalls)) {
        for (const item of payload.toolCalls) {
          if (item && typeof item === 'object') {
            allToolCalls.push(item as AiToolCallTraceItem);
          }
        }
      }
      if (Array.isArray(payload.toolSourceRefs)) {
        for (const ref of payload.toolSourceRefs) {
          if (ref && typeof ref === 'object' && typeof (ref as AiToolSourceRef).type === 'string' && typeof (ref as AiToolSourceRef).id === 'string') {
            const typed = ref as AiToolSourceRef;
            toolSourceRefMap.set(`${typed.type}:${typed.id}`, typed);
          }
        }
      }
    }
    return {
      task: {
        id: task.id, projectId, chapterId: task.chapterId, sceneId: task.sceneId, type: task.type, status: task.status,
        previousTaskId: task.previousTaskId, sourceDraftId: task.sourceDraftId, inputFrozenAt: task.inputFrozenAt,
        error: ([
          'generateProjectProfile',
          'generateStoryEntities',
          'generateVolumes',
          'generateChapterPlans',
          'generateChapterPlan',
          'generateChapterScenes',
          'generateScenePlan',
          'generateScene',
          'summarizeScene',
          'generateChapter',
          'polishChapter',
          'rewriteChapter',
          'summarizeChapter',
          'extractFacts',
          'reviewWriting',
        ] satisfies GenerationTaskType[]).includes(task.type as GenerationTaskType) ? task.error : undefined,
      },
      target,
      input: {
        promptVersionId: task.promptVersionId,
        providerId: task.providerId,
        contextSnapshot: snapshot ? (expand ? snapshot : { id: snapshot.id, purpose: snapshot.purpose, sourceRefs: snapshot.sourceRefs, tokenEstimate: snapshot.tokenEstimate }) : null,
        promptRender: render ? (expand ? render : { id: render.id, promptVersionId: render.promptVersionId, renderedHash: render.renderedHash }) : null,
        effectiveConfig: task.effectiveConfig,
      },
      attempts: attempts.map(({ rawOutputText, outputPayload, ...attempt }) => {
        const toolTrace = toolTraceByAttempt.get(attempt.id);
        return {
          ...(expand ? { ...attempt, rawOutputText, outputPayload } : attempt),
          ...(toolTrace ? { toolTrace } : {}),
        };
      }),
      drafts: drafts.map(({ payload, ...draft }) => expand ? { ...draft, payload } : draft),
      toolCalls: allToolCalls,
      toolSourceRefs: [...toolSourceRefMap.values()],
      warnings,
    };
  }

  async auditReferences(projectId: string) {
    const issues: TraceWarning[] = [];
    // Bounded pages, including retained soft-deleted rows; no mutation or "repair".
    let cursor: string | undefined;
    for (;;) {
      const page = await this.drafts.auditPage(projectId, cursor);
      if (!page.length) break;
      for (const draft of page) {
        issues.push(...await this.checkAppliedResult(projectId, draft));
        if (!draft.sourceTaskId) continue;
        const task = await this.prisma.generationTask.findUnique({ where: { id: draft.sourceTaskId } });
        if (!task) issues.push({ code: 'missing_reference', id: draft.id, field: 'sourceTaskId' });
        else if (task.projectId !== draft.projectId) issues.push({ code: 'project_mismatch', id: draft.id, field: 'sourceTaskId' });
        else if (task.type === 'extractFacts') {
          const chapter = task.chapterId?.trim() ? await this.references.historyChapter(projectId, task.chapterId) : null;
          if (!chapter || draft.targetType !== 'memory_proposal' || draft.targetId !== task.chapterId || draft.draftType !== 'extractFacts') {
            issues.push({ code: 'target_mismatch', id: draft.id });
          }
        } else if (task.type === 'reviewWriting') {
          const chapter = task.chapterId?.trim() ? await this.references.historyChapter(projectId, task.chapterId) : null;
          const sceneId = task.sceneId;
          const hasScene = sceneId !== null && sceneId !== undefined;
          const scene = hasScene && sceneId.trim() ? await this.references.historyScene(projectId, sceneId) : null;
          const expectedTargetId = sceneId ?? task.chapterId;
          if (
            !chapter
            || (hasScene && (!scene || scene.chapterId !== task.chapterId))
            || !expectedTargetId
            || draft.targetType !== 'writing_review'
            || draft.targetId !== expectedTargetId
            || draft.draftType !== 'reviewWriting'
          ) {
            issues.push({ code: 'target_mismatch', id: draft.id });
          }
        } else if (task.sceneId && task.sceneId !== draft.targetId) issues.push({ code: 'target_mismatch', id: draft.id });
        if (draft.sourceAttemptId) {
          const attempt = await this.prisma.generationTaskAttempt.findUnique({ where: { id: draft.sourceAttemptId } });
          if (!attempt) issues.push({ code: 'missing_reference', id: draft.id, field: 'sourceAttemptId' });
          else if (attempt.taskId !== draft.sourceTaskId || attempt.projectId !== draft.projectId) issues.push({ code: 'project_mismatch', id: draft.id, field: 'sourceAttemptId' });
        } else issues.push({ code: 'legacy_incomplete', id: draft.id });
      }
      cursor = page[page.length - 1].id;
    }
    cursor = undefined;
    for (;;) {
      const page: GenerationTask[] = await this.prisma.generationTask.findMany({ where: { projectId, ...(cursor ? { id: { gt: cursor } } : {}) }, orderBy: { id: 'asc' }, take: 100 });
      if (!page.length) break;
      for (const task of page) {
        if (task.sceneId) {
          const scene = await this.references.historyScene(projectId, task.sceneId);
          if (!scene) issues.push({ code: 'missing_reference', id: task.id, field: 'sceneId' });
          else if (scene.chapterId !== task.chapterId) issues.push({ code: 'target_mismatch', id: task.id, field: 'sceneId' });
        }
        if (task.previousTaskId) {
          const previous = await this.prisma.generationTask.findUnique({ where: { id: task.previousTaskId } });
          if (!previous) issues.push({ code: 'missing_reference', id: task.id, field: 'previousTaskId' });
          else if (previous.projectId !== projectId) issues.push({ code: 'project_mismatch', id: task.id, field: 'previousTaskId' });
        }
        if (task.sourceDraftId) {
          try {
            const source = await this.drafts.getHistoricalDraft(projectId, task.sourceDraftId);
            const taskInput = (task.input && typeof task.input === 'object' ? task.input : {}) as Record<string, any>;
            const request = (taskInput.request && typeof taskInput.request === 'object' ? taskInput.request : {}) as Record<string, any>;
            if (task.type === 'extractFacts') {
              const chapter = task.chapterId?.trim() ? await this.references.historyChapter(projectId, task.chapterId) : null;
              if (!chapter || source.targetType !== 'memory_proposal' || source.targetId !== task.chapterId || source.draftType !== 'extractFacts') {
                issues.push({ code: 'target_mismatch', id: task.id, field: 'sourceDraftId' });
              }
            } else if (task.type === 'reviewWriting') {
              const chapter = task.chapterId?.trim() ? await this.references.historyChapter(projectId, task.chapterId) : null;
              const sceneId = task.sceneId;
              const hasScene = sceneId !== null && sceneId !== undefined;
              const scene = hasScene && sceneId.trim() ? await this.references.historyScene(projectId, sceneId) : null;
              const expectedTargetId = sceneId ?? task.chapterId;
              if (
                !chapter
                || (hasScene && (!scene || scene.chapterId !== task.chapterId))
                || !expectedTargetId
                || source.targetType !== 'writing_review'
                || source.targetId !== expectedTargetId
                || source.draftType !== 'reviewWriting'
              ) {
                issues.push({ code: 'target_mismatch', id: task.id, field: 'sourceDraftId' });
              }
            } else {
              const expectedTargetId = task.type === 'generateVolumes'
                ? projectId
                : task.type === 'generateChapterPlans'
                  ? (typeof request.volumeId === 'string' && request.volumeId.trim() ? request.volumeId.trim() : projectId)
                  : task.type === 'generateChapterPlan'
                    ? (typeof request.planId === 'string' && request.planId.trim() ? request.planId.trim() : null)
                    : ['generateChapterScenes', 'generateChapter', 'polishChapter', 'rewriteChapter', 'summarizeChapter'].includes(task.type)
                      ? task.chapterId
                      : task.sceneId;
              if (source.targetId !== expectedTargetId) issues.push({ code: 'target_mismatch', id: task.id, field: 'sourceDraftId' });
            }
          } catch (error) {
            if (!(error instanceof NotFoundException)) throw error;
            issues.push({ code: 'missing_reference', id: task.id, field: 'sourceDraftId' });
          }
        }
        if (task.inputFrozenAt) {
          try {
            const trace = await this.assembleTrace(projectId, task.id);
            issues.push(...trace.warnings.filter((warning) => warning.code !== 'target_unavailable'));
          } catch (error) {
            if (!(error instanceof NotFoundException) && (error as { getStatus?: () => number }).getStatus?.() !== 400) throw error;
            issues.push({ code: error instanceof NotFoundException ? 'missing_reference' : 'project_mismatch', id: task.id, field: 'input' });
          }
        }
      }
      cursor = page[page.length - 1].id;
    }
    cursor = undefined;
    for (;;) {
      const page: GenerationTaskAttempt[] = await this.prisma.generationTaskAttempt.findMany({ where: { projectId, ...(cursor ? { id: { gt: cursor } } : {}) }, orderBy: { id: 'asc' }, take: 100 });
      if (!page.length) break;
      for (const attempt of page) {
        const task = await this.prisma.generationTask.findUnique({ where: { id: attempt.taskId } });
        if (!task) issues.push({ code: 'missing_reference', id: attempt.id, field: 'taskId' });
        else if (task.projectId !== projectId) issues.push({ code: 'project_mismatch', id: attempt.id, field: 'taskId' });
      }
      cursor = page[page.length - 1].id;
    }
    for (const type of ['scene_plan', 'scene_version'] as const) {
      cursor = undefined;
      for (;;) {
        const page: Array<{ id: string; chapterId?: string; sceneId: string; sourceType: string | null; sourceId: string | null }> = await this.references.auditResultPage(projectId, type, cursor);
        if (!page.length) break;
        for (const result of page) {
          if (result.sourceType !== 'generated_draft') continue;
          try {
            if (!result.sourceId) throw new NotFoundException('missing source');
            const draft = await this.drafts.getHistoricalDraft(projectId, result.sourceId);
            const fromChapterScenes = type === 'scene_plan' && draft.targetType === 'chapter_scenes'
              && draft.targetId === result.chapterId && draft.appliedTargetType === 'chapter_scenes' && draft.status === 'applied';
            if (!fromChapterScenes && (draft.targetId !== result.sceneId || draft.targetType !== type || draft.appliedTargetId !== result.id || draft.status !== 'applied')) {
              issues.push({ code: 'target_mismatch', id: result.id, field: 'sourceId' });
            }
          } catch (error) {
            if (!(error instanceof NotFoundException)) throw error;
            issues.push({ code: 'missing_reference', id: result.id, field: 'sourceId' });
          }
        }
        cursor = page[page.length - 1].id;
      }
    }
    return issues;
  }

  private async checkAppliedResult(projectId: string, draft: { id: string; targetId: string | null; appliedTargetType: string | null; appliedTargetId: string | null; status: string }) {
    const issues: TraceWarning[] = [];
    if (draft.status !== 'applied' || !['scene_plan', 'scene_version'].includes(draft.appliedTargetType ?? '')) return issues;
    const result = draft.appliedTargetId ? await this.references.historyResult(projectId, draft.appliedTargetType as 'scene_plan' | 'scene_version', draft.appliedTargetId) : null;
    if (!result) issues.push({ code: 'missing_reference', id: draft.id, field: 'appliedTargetId' });
    else if (result.sceneId !== draft.targetId || result.sourceType !== 'generated_draft' || result.sourceId !== draft.id) issues.push({ code: 'target_mismatch', id: draft.id, field: 'appliedTargetId' });
    return issues;
  }

  async fromDraft(projectId: string, draftId: string, expand = false) {
    const draft = await this.drafts.getHistoricalDraft(projectId, draftId);
    return draft.sourceTaskId ? this.getTrace(projectId, draft.sourceTaskId, expand) : { warnings: [{ code: 'legacy_incomplete', id: draft.id }] };
  }

  async fromSceneResult(projectId: string, type: 'scene_plan' | 'scene_version', resultId: string, expand = false): Promise<Awaited<ReturnType<GenerationTraceService['fromDraft']>>> {
    const visited = new Set<string>();
    let id = resultId;
    for (;;) {
      if (visited.has(id)) return { warnings: [{ code: 'reference_cycle', id }] };
      visited.add(id);
      const result = await this.references.historyResult(projectId, type, id);
      if (!result) return { warnings: [{ code: 'missing_reference', id }] };
      if (result.sourceType === 'generated_draft' && result.sourceId) return this.fromDraft(projectId, result.sourceId, expand);
      if (type === 'scene_version' && 'basedOnVersionId' in result && result.basedOnVersionId) {
        id = result.basedOnVersionId as string;
        continue;
      }
      return { warnings: [{ code: 'legacy_incomplete', id: result.id }] };
    }
  }
}
