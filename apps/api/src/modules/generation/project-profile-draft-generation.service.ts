import { BadRequestException, Injectable } from '@nestjs/common';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { projectProfileAllowedFields, sanitizeProjectProfilePayload, type ProjectProfilePayload } from '../ai-drafts/project-profile-payload';
import { fields, validateWrite } from '../../common/validation/write-input';
import { ReviseProjectProfileDto } from '../ai-drafts/dto/revise-project-profile.dto';
import { createProfileMessages, reviseProfileMessages, projectProfilePromptVersions } from '../prompts/project-profile.prompts';
import { ProjectProfileExecutionService } from './project-profile-execution.service';
import type { Prisma } from '@prisma/client';

type CreateProjectProfileDraftDto = {
  idea?: string;
  userGuidance?: string;
  selectedDraftIds?: string[];
  includeDrafts?: boolean;
  providerId?: string;
  model?: string;
  temperature?: number;
};

const maxTokens = 1600;

@Injectable()
export class ProjectProfileDraftGenerationService {
  constructor(
    private readonly contextBuilder: ContextBuilderService,
    private readonly execution: ProjectProfileExecutionService,
  ) {}

  async createNewProjectProfileCandidate(dto: CreateProjectProfileDraftDto) {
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
    const draft = await this.execution.execute({
      context: null, payload, intent: 'create',
      providerId: this.trim(dto?.providerId),
      model: this.trim(dto?.model),
      temperature: typeof dto?.temperature === 'number' ? dto.temperature : 0.7,
      maxTokens,
      messages: createProfileMessages(payload),
      parse: (text) => {
        const candidate = sanitizeProjectProfilePayload(this.parseJsonObject(text), { requireWritableField: true });
        return { payload: candidate, textPreview: this.buildPreview(candidate) };
      },
    });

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

  async createProjectProfileDraft(projectId: string, dto: ReviseProjectProfileDto) {
    validateWrite(dto, fields('intent instruction providerId model', { fieldKeys: 'strings', candidate: 'object', temperature: 'number' }));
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
    const context = await this.contextBuilder.preview(projectId, {
      purpose: 'generate_project_profile',
      userGuidance: instruction,
    });
    return this.execution.execute({
      context, payload: context.payload as Prisma.InputJsonObject, intent,
      providerId: this.trim(dto?.providerId),
      model: this.trim(dto?.model),
      temperature: typeof dto?.temperature === 'number' ? dto.temperature : 0.7,
      maxTokens,
      messages: reviseProfileMessages(intent, instruction, fieldKeys, context.payload, candidate),
      parse: (text) => this.parseRevision(text, intent, instruction, fieldKeys, context.payload.project),
    });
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
    if (value === undefined) return '';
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
    validateWrite(dto, fields('idea userGuidance providerId model', { selectedDraftIds: 'strings', includeDrafts: 'boolean', temperature: 'number' }));
    if (dto.temperature !== undefined && (dto.temperature < 0 || dto.temperature > 2)) {
      throw new BadRequestException('temperature must be between 0 and 2');
    }
  }
}
