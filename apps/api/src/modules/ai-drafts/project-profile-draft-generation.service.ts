import { BadRequestException, Injectable } from '@nestjs/common';
import { ContextBuilderService } from '../context-builder/context-builder.service';
import { LlmProviderService } from '../llm-provider/llm-provider.service';
import { AiDraftsService } from './ai-drafts.service';
import { sanitizeProjectProfilePayload } from './project-profile-payload';
import { fields, validateWrite } from '../../common/validation/write-input';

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
      messages: this.buildMessages({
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

  async createProjectProfileDraft(projectId: string, dto: CreateProjectProfileDraftDto) {
    this.validateInput(dto);
    const idea = this.trim(dto?.idea);
    const userGuidance = this.trim(dto?.userGuidance);
    if (!idea && !userGuidance) throw new BadRequestException('idea or userGuidance is required');

    const context = await this.contextBuilder.preview(projectId, {
      purpose: 'generate_project_profile',
      includeDrafts: dto?.includeDrafts === true,
      selectedDraftIds: Array.isArray(dto?.selectedDraftIds) ? dto.selectedDraftIds : [],
      userInput: idea,
      userGuidance,
    });

    const { provider, result } = await this.llmProvider.generateText(projectId, {
      providerId: this.trim(dto?.providerId),
      model: this.trim(dto?.model),
      temperature: typeof dto?.temperature === 'number' ? dto.temperature : 0.7,
      maxTokens,
      metadata: { purpose: 'generate_project_profile' },
      messages: this.buildMessages(context.payload),
    });

    const rawPayload = this.parseJsonObject(result.text);
    const payload = sanitizeProjectProfilePayload(rawPayload, { requireWritableField: true });
    const textPreview = this.buildPreview(payload);

    return this.aiDrafts.createDraft(projectId, {
      targetType: 'project_profile',
      targetId: projectId,
      draftType: 'update',
      payload,
      textPreview,
      sourceTaskId: null,
      feedback: null,
    });
  }

  private buildMessages(contextPayload: Record<string, unknown>) {
    return [
      {
        role: 'system' as const,
        content: [
          '你是小说项目策划助手。请根据上下文生成或补全同一份小说基础草案候选。',
          '工作顺序：先在内部构思一整部长篇小说的完整主线闭环，再基于这个完整故事雏形提炼基础草案字段。',
          '只输出一个 JSON 对象，不要 Markdown，不要解释。',
          'JSON 允许字段：compressedStory, title, subtitle, logline, summary, premise, coreIdea, mainPlot, storySeed, worldview, eraBackground, writingStyle, tone, pov, protagonist, targetLength, estimatedChapters, wordsPerChapter。',
          'compressedStory 是必填的“完整故事雏形/压缩故事”，必须覆盖开端、冲突升级、中期转折、高潮、结局；它应先于其他基础字段被用户审查。',
          '随后再输出标题、简介、故事核心、世界观、风格、篇幅等基础字段；mainPlot 可从 compressedStory 中提炼为更短主线。',
          '不要输出 projectId、status、deletedAt、metadata、genreIds、tagIds 或任何受控字段。',
          'estimatedChapters 和 wordsPerChapter 必须是正整数；其他字段使用中文字符串或 null。',
        ].join('\n'),
      },
      {
        role: 'user' as const,
        content: `上下文 JSON：\n${JSON.stringify(contextPayload, null, 2)}\n\n请输出同一份小说基础草案候选 JSON。`,
      },
    ];
  }

  private parseJsonObject(text: string) {
    const trimmed = text.trim();
    const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1]?.trim() ?? trimmed;
    const start = fenced.indexOf('{');
    const end = fenced.lastIndexOf('}');
    if (start < 0 || end <= start) throw new BadRequestException('LLM output must be valid JSON object for project profile draft');
    try {
      const parsed = JSON.parse(fenced.slice(start, end + 1));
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
