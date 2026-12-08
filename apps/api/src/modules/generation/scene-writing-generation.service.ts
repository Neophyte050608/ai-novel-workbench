import { BadRequestException, Injectable } from '@nestjs/common';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { AiDraftsService } from '../ai-drafts/ai-drafts.service';
import {
  chapterScenesMessages, chapterSummaryMessages, chapterVersionMessages,
  scenePlanMessages, sceneRecapMessages, sceneVersionMessages,
} from '../prompts/scene-writing.prompts';
import { TracedGenerationExecutionService, type TracedExecution } from './traced-generation-execution.service';
import { BaseGenerationInputDto } from './generation.types';
import {
  generationFingerprint, prepareGenerationExecution, resolveSourceDraftsBatch,
  runGenerationPipeline, trimGenerationText as trim, validateCommonGenerationInput,
} from './generation-pipeline.helper';
import {
  parseChapterScenesOutput, parseChapterSummaryOutput, parseChapterVersionOutput,
  parseScenePlanOutput, parseSceneRecapOutput, parseSceneVersionOutput,
  type ChapterVersionGenerationMode, type SceneRecapScope,
} from './scene-writing-output';

export class GenerateChapterScenesDto extends BaseGenerationInputDto {
  chapterId!: string;
  count?: number;
  sourceDraftId?: string;
  previousChapterCount?: number;
}
export class GenerateScenePlanDto extends BaseGenerationInputDto {
  chapterId?: string;
  sceneId!: string;
  sourceDraftId?: string;
  previousChapterCount?: number;
}
export type SceneVersionGenerationMode = 'draft' | 'polish' | 'rewrite';
export class GenerateSceneVersionDto extends BaseGenerationInputDto {
  chapterId?: string;
  sceneId!: string;
  sourceDraftId?: string;
  previousChapterCount?: number;
  mode?: SceneVersionGenerationMode;
  targetWordCount?: number;
}
export class GenerateSceneRecapDto extends BaseGenerationInputDto {
  chapterId?: string;
  sceneId!: string;
  scope?: SceneRecapScope;
  sourceDraftId?: string;
  sourceDraftIds?: string[];
}
export class GenerateChapterVersionDto extends BaseGenerationInputDto {
  chapterId!: string;
  mode?: ChapterVersionGenerationMode;
  targetWordCount?: number;
  sourceDraftId?: string;
  previousChapterCount?: number;
}
export class GenerateChapterSummaryDto extends BaseGenerationInputDto {
  chapterId!: string;
  sourceDraftId?: string;
  previousChapterCount?: number;
}

type WritingTask = 'chapterScenes' | 'scenePlan' | 'sceneVersion' | 'sceneRecap' | 'chapterVersion' | 'chapterSummary';
type WritingInput = BaseGenerationInputDto & {
  chapterId?: string; sceneId?: string; count?: number; mode?: ChapterVersionGenerationMode;
  scope?: SceneRecapScope; sourceDraftId?: string; sourceDraftIds?: string[];
  previousChapterCount?: number; targetWordCount?: number;
};
const writingTasks = {
  chapterScenes: {
    taskType: 'generateChapterScenes', intent: 'chapter_scenes', purpose: 'generate_chapter_scenes',
    target: 'chapter_scenes', temperature: 0.7, maxTokens: 2800,
    messages: chapterScenesMessages, parse: parseChapterScenesOutput,
  },
  scenePlan: {
    taskType: 'generateScenePlan', intent: 'scene_plan', purpose: 'generate_scene_plan',
    target: 'scene_plan', temperature: 0.7, maxTokens: 2400,
    messages: scenePlanMessages, parse: parseScenePlanOutput,
  },
  sceneVersion: {
    taskType: 'generateScene', intent: 'scene_version', purpose: 'generate_scene',
    target: 'scene_version', temperature: 0.78, maxTokens: 3200,
    messages: sceneVersionMessages, parse: parseSceneVersionOutput,
  },
  sceneRecap: {
    taskType: 'summarizeScene', intent: 'scene_recap', purpose: 'summarize_scene',
    target: 'scene_summary', temperature: 0.35, maxTokens: 2800,
    messages: sceneRecapMessages, parse: parseSceneRecapOutput,
  },
  chapterVersion: {
    taskType: 'generateChapter', intent: 'chapter_version', purpose: 'generate_chapter',
    target: 'chapter_version', temperature: 0.78, maxTokens: 4000,
    messages: chapterVersionMessages, parse: parseChapterVersionOutput,
  },
  chapterSummary: {
    taskType: 'summarizeChapter', intent: 'chapter_summary', purpose: 'summarize_chapter',
    target: 'chapter_summary', temperature: 0.35, maxTokens: 2400,
    messages: chapterSummaryMessages, parse: parseChapterSummaryOutput,
  },
} as const;
const chapterModes = { draft: 'generateChapter', transition: 'polishChapter', polish: 'polishChapter', rewrite: 'rewriteChapter' } as const;
const versionTemperatures = { draft: 0.78, transition: 0.5, polish: 0.55, rewrite: 0.78 };
const recapTargets = { summary: ['scene_summary'], handoff: ['scene_handoff'], both: ['scene_summary', 'scene_handoff'] };

@Injectable()
export class SceneWritingGenerationService {
  constructor(
    private readonly contextBuilder: ContextBuilderService,
    private readonly drafts: AiDraftsService,
    private readonly execution: TracedGenerationExecutionService,
  ) {}

  async generateChapterScenes(projectId: string, dto: GenerateChapterScenesDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateChapterScenes(projectId: string, dto: GenerateChapterScenesDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateChapterScenes(projectId: string, dto: GenerateChapterScenesDto, streaming = false) {
    return this.runSceneWritingTask('chapterScenes', projectId, dto, streaming);
  }
  previewChapterScenes(projectId: string, dto: GenerateChapterScenesDto) {
    return this.runSceneWritingTask('chapterScenes', projectId, dto, 'preview');
  }
  async generateScenePlan(projectId: string, dto: GenerateScenePlanDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateScenePlan(projectId: string, dto: GenerateScenePlanDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateScenePlan(projectId: string, dto: GenerateScenePlanDto, streaming = false) {
    return this.runSceneWritingTask('scenePlan', projectId, dto, streaming);
  }
  previewScenePlan(projectId: string, dto: GenerateScenePlanDto) {
    return this.runSceneWritingTask('scenePlan', projectId, dto, 'preview');
  }
  async generateSceneVersion(projectId: string, dto: GenerateSceneVersionDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateSceneVersion(projectId: string, dto: GenerateSceneVersionDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateSceneVersion(projectId: string, dto: GenerateSceneVersionDto, streaming = false) {
    return this.runSceneWritingTask('sceneVersion', projectId, dto, streaming);
  }
  previewSceneVersion(projectId: string, dto: GenerateSceneVersionDto) {
    return this.runSceneWritingTask('sceneVersion', projectId, dto, 'preview');
  }
  async generateSceneRecap(projectId: string, dto: GenerateSceneRecapDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateSceneRecap(projectId: string, dto: GenerateSceneRecapDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateSceneRecap(projectId: string, dto: GenerateSceneRecapDto, streaming = false) {
    return this.runSceneWritingTask('sceneRecap', projectId, dto, streaming);
  }
  previewSceneRecap(projectId: string, dto: GenerateSceneRecapDto) {
    return this.runSceneWritingTask('sceneRecap', projectId, dto, 'preview');
  }
  async generateChapterVersion(projectId: string, dto: GenerateChapterVersionDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateChapterVersion(projectId: string, dto: GenerateChapterVersionDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateChapterVersion(projectId: string, dto: GenerateChapterVersionDto, streaming = false) {
    return this.runSceneWritingTask('chapterVersion', projectId, dto, streaming);
  }
  previewChapterVersion(projectId: string, dto: GenerateChapterVersionDto) {
    return this.runSceneWritingTask('chapterVersion', projectId, dto, 'preview');
  }
  async generateChapterSummary(projectId: string, dto: GenerateChapterSummaryDto, streaming?: false): ReturnType<TracedGenerationExecutionService['execute']>;
  async generateChapterSummary(projectId: string, dto: GenerateChapterSummaryDto, streaming: true): ReturnType<TracedGenerationExecutionService['start']>;
  async generateChapterSummary(projectId: string, dto: GenerateChapterSummaryDto, streaming = false) {
    return this.runSceneWritingTask('chapterSummary', projectId, dto, streaming);
  }
  previewChapterSummary(projectId: string, dto: GenerateChapterSummaryDto) {
    return this.runSceneWritingTask('chapterSummary', projectId, dto, 'preview');
  }

  private runSceneWritingTask(task: WritingTask, projectId: string, dto: WritingInput, streaming: 'preview'): Promise<TracedExecution['context']>;
  private runSceneWritingTask(task: WritingTask, projectId: string, dto: WritingInput, streaming: boolean): ReturnType<TracedGenerationExecutionService['execute']> | ReturnType<TracedGenerationExecutionService['start']>;
  private runSceneWritingTask(task: WritingTask, projectId: string, dto: WritingInput, streaming: boolean | 'preview') {
    this.validateInput(task, dto);
    const spec = writingTasks[task];
    const mode = dto.mode ?? (task === 'chapterVersion' ? 'transition' : 'draft');
    const taskType = task === 'chapterVersion' ? chapterModes[mode] : spec.taskType;
    const fingerprintFields: Record<string, unknown> = {
      chapterId: trim(dto.chapterId) ?? null,
      sourceDraftId: trim(dto.sourceDraftId) ?? null,
      temperature: dto.temperature ?? spec.temperature,
    };
    if (task.startsWith('scene')) fingerprintFields.sceneId = trim(dto.sceneId) ?? null;
    if (task === 'sceneRecap') Object.assign(fingerprintFields, { scope: dto.scope ?? 'both', sourceDraftIds: dto.sourceDraftIds ?? [] });
    else fingerprintFields.previousChapterCount = dto.previousChapterCount ?? 2;
    if (task === 'chapterScenes') fingerprintFields.count = dto.count ?? 3;
    if (task === 'chapterVersion' || task === 'sceneVersion') {
      Object.assign(fingerprintFields, { mode, targetWordCount: dto.targetWordCount ?? null, temperature: dto.temperature ?? versionTemperatures[mode] });
    }
    const fingerprint = generationFingerprint(dto, fingerprintFields);
    const prepare = () => this.prepareInput(task, projectId, dto, mode);
    if (streaming === 'preview') return runGenerationPipeline(this.execution, projectId, taskType, dto, streaming, fingerprint, prepare);
    return runGenerationPipeline(this.execution, projectId, taskType, dto, streaming, fingerprint, prepare);
  }

  private validateInput(task: WritingTask, dto: WritingInput) {
    const sceneTask = task.startsWith('scene');
    const extra = {
      sourceDraftId: 'string',
      chapterId: sceneTask ? 'string' : 'nonNullString',
      ...(sceneTask ? { sceneId: 'nonNullString' } : {}),
      ...(task === 'sceneRecap' ? { scope: 'string', sourceDraftIds: 'strings' } : { previousChapterCount: 'integer' }),
      ...(task === 'chapterScenes' ? { count: 'integer' } : {}),
      ...(task === 'sceneVersion' || task === 'chapterVersion' ? { mode: 'string', targetWordCount: 'integer' } : {}),
    } as Parameters<typeof validateCommonGenerationInput>[1];
    validateCommonGenerationInput(dto, extra, { previous: true });
    const required = sceneTask ? 'sceneId' : 'chapterId';
    if (!trim(dto[required])) throw new BadRequestException(`${required} is required`);
    if (task === 'chapterScenes' && ((dto.count ?? 3) < 1 || (dto.count ?? 3) > 6)) throw new BadRequestException('count must be an integer between 1 and 6');
    if (task === 'sceneRecap' && !['both', 'summary', 'handoff'].includes(dto.scope ?? 'both')) throw new BadRequestException('scope must be both, summary, or handoff');
    if (task === 'sceneVersion' && !['draft', 'polish', 'rewrite'].includes(dto.mode ?? 'draft')) throw new BadRequestException('mode must be draft, polish, or rewrite');
    if (task === 'chapterVersion' && !['transition', 'polish', 'rewrite', 'draft'].includes(dto.mode ?? 'transition')) throw new BadRequestException('mode must be transition, polish, rewrite, or draft');
    if (dto.targetWordCount !== undefined) {
      const [min, max] = task === 'sceneVersion' ? [300, 6000] : [500, 12000];
      if (dto.targetWordCount < min || dto.targetWordCount > max) throw new BadRequestException(`targetWordCount must be an integer between ${min} and ${max}`);
    }
  }

  private async prepareInput(task: WritingTask, projectId: string, dto: WritingInput, mode: ChapterVersionGenerationMode) {
    const spec = writingTasks[task];
    const sceneId = trim(dto.sceneId);
    let chapterId = trim(dto.chapterId);
    const scope = dto.scope ?? 'both';
    const sourceIds = [...(dto.sourceDraftId ? [dto.sourceDraftId] : []), ...(task === 'sceneRecap' ? dto.sourceDraftIds ?? [] : [])];
    const sources = await resolveSourceDraftsBatch(this.drafts, projectId, sourceIds, {
      types: task === 'sceneRecap' ? recapTargets[scope] : [spec.target],
      id: task.startsWith('scene') ? sceneId! : chapterId!,
    });
    const count = dto.count ?? 3;
    const context = await this.contextBuilder.preview(projectId, {
      purpose: spec.purpose, chapterId, ...(sceneId ? { sceneId } : {}),
      ...(task === 'chapterScenes' ? { count } : {}),
      ...(task !== 'sceneRecap' ? { previousChapterCount: dto.previousChapterCount ?? 2 } : {}),
      userGuidance: trim(dto.instruction),
      selectedDraftIds: [...new Set([...(dto.selectedDraftIds ?? []), ...sources.map((source) => source.id)])],
    });
    if (task.startsWith('scene')) {
      const scene = context.payload.scene as { chapterId?: string } | undefined;
      chapterId = scene?.chapterId ?? chapterId;
      if (!chapterId) throw new BadRequestException('scene chapterId could not be resolved');
    }
    const request: Record<string, unknown> = { ...(context.payload.request as Record<string, unknown>), feedback: trim(dto.feedback) ?? null };
    let temperature: number = spec.temperature;
    let maxTokens: number = spec.maxTokens;
    if (task === 'chapterScenes') {
      request.count = count;
      maxTokens = Math.max(2800, count * 900);
    }
    if (task === 'sceneRecap') request.scope = scope;
    if (task === 'sceneVersion' || task === 'chapterVersion') {
      const version = context.payload.currentVersion as { content?: string; wordCount?: number } | null;
      if (mode !== 'draft' && !version?.content?.trim()) throw new BadRequestException(task === 'sceneVersion'
        ? '当前场景尚未激活正文版本，无法润色或改写，请先使用「按计划起草」'
        : '当前章节尚未激活正文版本，无法衔接、润色或改写。请先装配场景正文，或切换到「按章纲起草」');
      const project = context.payload.project as { wordsPerChapter?: number } | undefined;
      let inferredWordCount = task === 'sceneVersion' ? 1500 : 3000;
      if (project?.wordsPerChapter && project.wordsPerChapter > 0) {
        const scenes = Array.isArray(context.payload.chapterScenes) ? context.payload.chapterScenes : [];
        inferredWordCount = task === 'sceneVersion'
          ? Math.min(3000, Math.max(600, Math.round(project.wordsPerChapter / Math.max(scenes.length, 1))))
          : Math.min(12000, Math.max(800, project.wordsPerChapter));
      }
      if (task === 'chapterVersion' && mode !== 'draft' && typeof version?.wordCount === 'number' && version.wordCount >= 500) inferredWordCount = Math.min(12000, version.wordCount);
      const targetWordCount = dto.targetWordCount ?? inferredWordCount;
      Object.assign(request, { mode, targetWordCount });
      temperature = versionTemperatures[mode];
      maxTokens = task === 'sceneVersion'
        ? Math.min(8192, Math.max(3200, Math.round(targetWordCount * 2.2)))
        : Math.min(12000, Math.max(4000, Math.round(targetWordCount * 2.2)));
    }
    const adjustmentSource = task === 'sceneRecap'
      ? sources.map((source) => ({ id: source.id, targetType: source.targetType, payload: source.payload, candidate: true }))
      : sources[0] && { id: sources[0].id, payload: sources[0].payload, candidate: true };
    const payload = { ...context.payload, request, ...(sources.length ? { adjustmentSource } : {}) };
    return prepareGenerationExecution(dto, context, payload, {
      taskType: task === 'chapterVersion' ? chapterModes[mode] : spec.taskType,
      intent: spec.intent, chapterId, sceneId, maxTokens, messages: spec.messages(payload),
      parse: (text) => task === 'sceneRecap' ? parseSceneRecapOutput(text, payload, scope) : spec.parse(text, payload),
    }, temperature, sources.map((source) => ({ id: source.id, updatedAt: source.updatedAt, supersede: true })));
  }
}
