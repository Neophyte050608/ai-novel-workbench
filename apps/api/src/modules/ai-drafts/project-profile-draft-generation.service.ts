import { BadRequestException, Injectable } from '@nestjs/common';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { LlmProviderService } from '../llm-provider/llm-provider.service';
import { AiDraftsService } from './ai-drafts.service';
import { projectProfileAllowedFields, sanitizeProjectProfilePayload } from './project-profile-payload';
import { fields, validateWrite } from '../../common/validation/write-input';
import { ReviseProjectProfileDto } from './dto/revise-project-profile.dto';
import { createProfileMessages, reviseProfileMessages, projectProfilePromptVersions } from '../prompts/project-profile.prompts';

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
    private readonly aiDrafts: AiDraftsService,
    private readonly llmProvider: LlmProviderService,
  ) {}

  async createNewProjectProfileCandidate(dto: CreateProjectProfileDraftDto) {
    this.validateInput(dto);
    const idea = this.trim(dto?.idea);
    const userGuidance = this.trim(dto?.userGuidance);
    if (!idea && !userGuidance) throw new BadRequestException('idea or userGuidance is required');

    const { result } = await this.llmProvider.generateGlobalText({
      providerId: this.trim(dto?.providerId),
      model: this.trim(dto?.model),
      temperature: typeof dto?.temperature === 'number' ? dto.temperature : 0.7,
      maxTokens,
      metadata: { purpose: 'generate_project_profile' },
      messages: createProfileMessages({
        purpose: 'generate_project_profile',
        targetType: 'project',
        userInput: idea,
        userGuidance,
        project: {},
        selectedDrafts: [],
      }),
    });

    const rawPayload = this.parseJsonObject(result.text);
    const payload = sanitizeProjectProfilePayload(rawPayload, { requireWritableField: true });
    return {
      targetType: 'project_profile',
      draftType: 'create',
      payload,
      textPreview: this.buildPreview(payload),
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
    const { result } = await this.llmProvider.generateText(projectId, {
      providerId: this.trim(dto?.providerId),
      model: this.trim(dto?.model),
      temperature: typeof dto?.temperature === 'number' ? dto.temperature : 0.7,
      maxTokens,
      metadata: { purpose: 'generate_project_profile' },
      messages: reviseProfileMessages(intent, instruction, fieldKeys, context.payload, candidate),
    });
    const parsed = this.parseJsonObject(result.text);
    if (!parsed.changes || typeof parsed.changes !== 'object' || Array.isArray(parsed.changes)) throw new BadRequestException('LLM output requires a changes object');
    const note = this.reviewText(parsed.note, 'note');
    const question = this.reviewText(parsed.question, 'question');
    const payload = this.selectedChanges(parsed.changes as Record<string, unknown>, fieldKeys, /清空|清除|删除|置空/.test(instruction));
    if (question && Object.keys(payload).length) throw new BadRequestException('blocking question must not include changes');
    if (!question && !Object.keys(payload).length) throw new BadRequestException('payload must include at least one allowed project profile field');
    const currentValues = Object.fromEntries(fieldKeys.map((key) => [key, context.payload.project?.[key] ?? null]));
    return this.aiDrafts.createDraft(projectId, {
      targetType: 'project_profile',
      targetId: projectId,
      draftType: 'update',
      payload,
      textPreview: question || note || this.buildPreview(payload),
      sourceTaskId: null,
      feedback: null,
    }, { intent, fieldKeys, instruction, note, question, currentValues, clearFieldKeys: Object.keys(payload).filter((key) => payload[key] === null), promptVersion: projectProfilePromptVersions[intent] });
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
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw new BadRequestException(`field ${key} must be a positive integer`);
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
