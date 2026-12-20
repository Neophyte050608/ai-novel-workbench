import { BadRequestException, Injectable } from '@nestjs/common';
import { AI_TOOL_MODES, type AiToolMode } from '@ai-novel/shared-types';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { projectProfileAllowedFields, sanitizeProjectProfilePayload, type ProjectProfilePayload } from '../ai-drafts/project-profile-payload';
import { fields, validateWrite } from '../../common/validation/write-input';
import { ReviseProjectProfileDto } from '../ai-drafts/dto/revise-project-profile.dto';
import { createProfileMessages, reviseProfileMessages, projectProfilePromptVersions } from '../prompts/project-profile.prompts';
import { generationRequestHash } from './generation-input';
import { runGenerationPipeline } from './generation-pipeline.helper';
import { TracedGenerationExecutionService, type TracedExecution } from './traced-generation-execution.service';
import type { GeneratedDraft, Prisma } from '@prisma/client';

type CreateProjectProfileDraftDto = {
  idea?: string;
  userGuidance?: string;
  selectedDraftIds?: string[];
  includeDrafts?: boolean;
  providerId?: string;
  model?: string;
  temperature?: number;
  requestKey?: string;
  toolMode?: AiToolMode;
};

const maxTokens = 8000;
const newProjectMaxTokens = 8000;
type ProfileCandidate = {
  id: string; sourceTaskId: string | null; sourceAttemptId: string | null;
  targetType: string; draftType: string; payload: ProjectProfilePayload; textPreview: string;
};

@Injectable()
export class ProjectProfileDraftGenerationService {
  constructor(
    private readonly contextBuilder: ContextBuilderService,
    private readonly execution: TracedGenerationExecutionService,
  ) {}

  async createNewProjectProfileCandidate(dto: CreateProjectProfileDraftDto, streaming?: false): Promise<ProfileCandidate>;
  async createNewProjectProfileCandidate(dto: CreateProjectProfileDraftDto, streaming: true): Promise<{ taskId: string; created: boolean }>;
  async createNewProjectProfileCandidate(dto: CreateProjectProfileDraftDto, streaming = false) {
    this.validateInput(dto);
    const idea = this.trim(dto?.idea);
    const userGuidance = this.trim(dto?.userGuidance);
    if (!idea && !userGuidance) throw new BadRequestException('idea or userGuidance is required');

    const payload = {
      purpose: 'generate_project_profile',
      targetType: 'project',
      ...(idea ? { userInput: idea } : {}),
      ...(userGuidance ? { userGuidance } : {}),
      project: {},
      selectedDrafts: [],
    };
    const input = {
      context: null, payload, intent: 'create' as const,
      taskType: 'generateProjectProfile' as const,
      providerId: this.trim(dto?.providerId),
      model: this.trim(dto?.model),
      temperature: typeof dto?.temperature === 'number' ? dto.temperature : 0.7,
      maxTokens: newProjectMaxTokens,
      messages: createProfileMessages(payload),
      toolExecution: {
        profileKey: 'project_profile.create' as const,
        toolMode: dto?.toolMode,
      },
      parse: (text: string) => {
        const candidate = sanitizeProjectProfilePayload(this.parseJsonObject(text), { requireWritableField: true });
        return { payload: candidate, textPreview: this.buildPreview(candidate) };
      },
    };
    if (streaming) return this.execution.start(input, dto.requestKey);
    const draft = await this.execution.execute(input) as GeneratedDraft;

    return {
      id: draft.id,
      sourceTaskId: draft.sourceTaskId,
      sourceAttemptId: draft.sourceAttemptId,
      targetType: 'project_profile',
      draftType: 'create',
      payload: draft.payload as ProjectProfilePayload,
      textPreview: draft.textPreview ?? '',
    };
  }

  async createProjectProfileDraft(projectId: string, dto: ReviseProjectProfileDto, streaming?: false): Promise<GeneratedDraft>;
  async createProjectProfileDraft(projectId: string, dto: ReviseProjectProfileDto, streaming: true): Promise<{ taskId: string; created: boolean }>;
  async createProjectProfileDraft(projectId: string, dto: ReviseProjectProfileDto, streaming = false) {
    return this.runProjectProfileRevision(projectId, dto, streaming);
  }

  previewProjectProfileDraft(projectId: string, dto: ReviseProjectProfileDto): Promise<TracedExecution['context']> {
    return this.runProjectProfileRevision(projectId, dto, 'preview');
  }

  private runProjectProfileRevision(projectId: string, dto: ReviseProjectProfileDto, streaming: 'preview'): Promise<TracedExecution['context']>;
  private runProjectProfileRevision(projectId: string, dto: ReviseProjectProfileDto, streaming: boolean): Promise<GeneratedDraft | { taskId: string; created: boolean }>;
  private runProjectProfileRevision(projectId: string, dto: ReviseProjectProfileDto, streaming: boolean | 'preview') {
    validateWrite(dto, fields('intent instruction providerId model', {
      fieldKeys: 'strings',
      candidate: 'object',
      temperature: 'number',
      requestKey: 'nonNullString',
      toolMode: 'string',
    }));
    if (dto.toolMode !== undefined && !AI_TOOL_MODES.includes(dto.toolMode)) {
      throw new BadRequestException(`toolMode must be one of: ${AI_TOOL_MODES.join(', ')}`);
    }
    if (dto.requestKey !== undefined && (!this.trim(dto.requestKey) || dto.requestKey.length > 200)) {
      throw new BadRequestException('requestKey must be a non-empty string of at most 200 characters');
    }
    const intent = dto.intent ?? 'revise';
    if (!['revise', 'reimagine'].includes(intent)) throw new BadRequestException('intent must be revise or reimagine');
    const instruction = this.trim(dto.instruction);
    const allowed = new Set<string>(projectProfileAllowedFields.filter((field) => field !== 'compressedStory'));
    if (!instruction || !dto.fieldKeys?.length || dto.fieldKeys.some((field) => !allowed.has(field))) {
      throw new BadRequestException('instruction and allowed project profile fields are required');
    }
    if (intent === 'reimagine' && !dto.fieldKeys.includes('mainPlot')) throw new BadRequestException('reimagine must include mainPlot');
    if (dto.temperature !== undefined && (dto.temperature < 0 || dto.temperature > 2)) throw new BadRequestException('temperature must be between 0 and 2');
    const fieldKeys = [...new Set(dto.fieldKeys)];
    const candidate = dto.candidate ? this.selectedChanges(dto.candidate, fieldKeys, true) : undefined;
    const temperature = typeof dto?.temperature === 'number' ? dto.temperature : 0.7;
    const fingerprint = generationRequestHash({
      intent,
      instruction,
      fieldKeys: [...fieldKeys].sort(),
      candidate: candidate ?? null,
      providerId: this.trim(dto.providerId) ?? null,
      model: this.trim(dto.model) ?? null,
      temperature,
      ...(dto.toolMode !== undefined ? { toolMode: dto.toolMode } : {}),
    });
    const prepare = async (): Promise<TracedExecution> => {
      const context = await this.contextBuilder.preview(projectId, {
        purpose: 'generate_project_profile',
        userGuidance: instruction,
      });
      return {
        context,
        payload: context.payload as Prisma.InputJsonObject,
        intent,
        taskType: 'generateProjectProfile',
        providerId: this.trim(dto?.providerId),
        model: this.trim(dto?.model),
        temperature,
        maxTokens,
        messages: reviseProfileMessages(intent, instruction, fieldKeys, context.payload, candidate),
        toolExecution: {
          profileKey: 'project_profile.revise',
          toolMode: dto.toolMode,
        },
        parse: (text) => this.parseRevision(text, intent, instruction, fieldKeys, context.payload.project),
      };
    };
    if (streaming === 'preview') {
      return runGenerationPipeline(this.execution, projectId, 'generateProjectProfile', dto, streaming, fingerprint, prepare);
    }
    return runGenerationPipeline(this.execution, projectId, 'generateProjectProfile', dto, streaming, fingerprint, prepare) as Promise<GeneratedDraft | { taskId: string; created: boolean }>;
  }

  private parseRevision(text: string, intent: 'revise' | 'reimagine', instruction: string, fieldKeys: string[], current: Record<string, unknown>) {
    const parsed = this.parseJsonObject(text);
    if (!parsed.changes || typeof parsed.changes !== 'object' || Array.isArray(parsed.changes)) throw new BadRequestException('LLM output requires a changes object');
    const note = this.reviewText(parsed.note, 'note');
    const question = this.reviewText(parsed.question, 'question');
    const payload = this.selectedChanges(parsed.changes as Record<string, unknown>, fieldKeys, /清空|清除|删除|置空/.test(instruction));
    if (question && Object.keys(payload).length) throw new BadRequestException('blocking question must not include changes');
    if (!question && !Object.keys(payload).length) throw new BadRequestException('payload must include at least one allowed project profile field');
    const currentValues = Object.fromEntries(fieldKeys.map((key) => [key, current?.[key] ?? null])) as Prisma.InputJsonObject;
    return {
      payload,
      textPreview: question || note || this.buildPreview(payload),
      metadata: { intent, fieldKeys, instruction, note, question, currentValues, clearFieldKeys: Object.keys(payload).filter((key) => payload[key] === null), promptVersion: projectProfilePromptVersions[intent] },
    };
  }

  private selectedChanges(changes: Record<string, unknown>, keys: string[], allowClear: boolean) {
    const selected: Record<string, string | number | null> = {};
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(changes, key)) continue;
      const value = changes[key];
      if (value === null || value === '') {
        if (!allowClear || key === 'title') throw new BadRequestException(`field ${key} cannot be cleared without explicit instruction`);
        selected[key] = null;
      } else if (key === 'estimatedChapters' || key === 'wordsPerChapter') {
        if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > 2147483647) throw new BadRequestException(`field ${key} must be a positive 32-bit integer`);
        selected[key] = value;
      } else {
        if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(`field ${key} must be a non-empty string`);
        selected[key] = value.trim();
      }
    }
    return selected;
  }

  private reviewText(value: unknown, field: string) {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') throw new BadRequestException(`${field} must be a string`);
    return value.trim();
  }

  private parseJsonObject(text: string) {
    const trimmed = text.trim();
    const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1]?.trim() ?? trimmed;
    try {
      const parsed = JSON.parse(fenced);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('not object');
      }
      return parsed as Record<string, unknown>;
    } catch {
      throw new BadRequestException('LLM output must be valid JSON object for project profile draft');
    }
  }

  private buildPreview(payload: Record<string, unknown>) {
    const parts = [payload.title, payload.logline, payload.summary]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .map((value) => value.trim());
    const preview = parts.join('｜') || 'AI 生成基础草案候选';
    return preview.length > 180 ? `${preview.slice(0, 177)}...` : preview;
  }

  private trim(value: string | null | undefined) {
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
  }

  private validateInput(dto: CreateProjectProfileDraftDto) {
    validateWrite(dto, fields('idea userGuidance providerId model', { selectedDraftIds: 'strings', includeDrafts: 'boolean', temperature: 'number', requestKey: 'nonNullString', toolMode: 'string' }));
    if (dto.toolMode !== undefined && !AI_TOOL_MODES.includes(dto.toolMode)) {
      throw new BadRequestException(`toolMode must be one of: ${AI_TOOL_MODES.join(', ')}`);
    }
    if (dto.temperature !== undefined && (dto.temperature < 0 || dto.temperature > 2)) {
      throw new BadRequestException('temperature must be between 0 and 2');
    }
  }
}
