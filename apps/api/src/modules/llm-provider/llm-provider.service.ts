import { BadGatewayException, BadRequestException, Injectable, NotFoundException, Optional, RequestTimeoutException } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { LLMProvider, LLMProviderType, Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { lockProviderDefaults } from '../../infrastructure/prisma/row-lock';
import { DatabaseSecretStore } from '../../infrastructure/secrets/database-secret-store.service';
import { AnthropicAdapter, DEFAULT_ANTHROPIC_BASE_URL } from './adapters/anthropic.adapter';
import { DEFAULT_GEMINI_BASE_URL, GeminiAdapter } from './adapters/gemini.adapter';
import { extractConfigNumber, LlmModelInfo } from './adapters/http-transport';
import { LlmProviderAdapter } from './adapters/llm-provider-adapter.interface';
import { MagpieAdapter } from './adapters/magpie.adapter';
import { MockAdapter } from './adapters/mock.adapter';
import { DEFAULT_OPENAI_COMPATIBLE_BASE_URL, OpenAiCompatibleAdapter } from './adapters/openai-compatible.adapter';
import { CreateLlmProviderDto } from './dto/create-llm-provider.dto';
import { MagpieModelsDto } from './dto/magpie-models.dto';
import { ProviderModelsDto } from './dto/provider-models.dto';
import { TestMagpieConnectionDto } from './dto/test-magpie-connection.dto';
import { TestProviderConnectionDto } from './dto/test-provider-connection.dto';
import { UpdateLlmProviderDto } from './dto/update-llm-provider.dto';
import {
  LlmMessage,
  LlmProviderError,
  LlmToolChoice,
  LlmToolDefinition,
  ResolvedLlmProvider,
} from './types/llm-provider.types';
import { validateWrite, writeSchemas } from '../../common/validation/write-input';

const DEFAULT_MAGPIE_PORT = 3425;
const DEFAULT_MAGPIE_BASE_URL = `http://127.0.0.1:${DEFAULT_MAGPIE_PORT}/v1`;
const DEFAULT_MAGPIE_GATEWAY_KEY = 'magpie-ai-novel-workbench';
const ALLOWED_CONFIG_KEYS = new Set(['timeoutMs', 'maxRetries', 'defaultTemperature', 'defaultMaxTokens']);
const SENSITIVE_KEY_PATTERN = /(api[-_]?key|gateway[-_]?key|secret|token|password|authorization|bearer|credential)/i;

const SUPPORTED_USER_PROVIDER_TYPES = new Set<LLMProviderType>([
  LLMProviderType.magpie,
  LLMProviderType.openai_compatible,
  LLMProviderType.anthropic,
  LLMProviderType.gemini,
]);

const DEFAULT_PROVIDER_NAMES: Record<LLMProviderType, string> = {
  [LLMProviderType.magpie]: 'Magpie',
  [LLMProviderType.openai_compatible]: 'OpenAI Compatible',
  [LLMProviderType.anthropic]: 'Anthropic',
  [LLMProviderType.gemini]: 'Gemini',
  [LLMProviderType.mock]: 'Mock',
};

type LlmProviderResponse = Omit<LLMProvider, 'secretRef'> & {
  hasGatewayKey: boolean;
  hasApiKey: boolean;
};

type TextRequest = {
  messages: LlmMessage[];
  tools?: LlmToolDefinition[];
  toolChoice?: LlmToolChoice;
  providerId?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  metadata?: Record<string, string | undefined>;
};

export type TextGenerationTurnInput = {
  messages: LlmMessage[];
  tools?: LlmToolDefinition[];
  toolChoice?: LlmToolChoice;
  abortSignal?: AbortSignal;
};

type ModelDiscoveryAdapter = {
  listModels(baseUrl: string, apiKey?: string | null): Promise<LlmModelInfo[]>;
};

@Injectable()
export class LlmProviderService {
  private readonly openAiCompatibleAdapter: OpenAiCompatibleAdapter;
  private readonly anthropicAdapter: AnthropicAdapter;
  private readonly geminiAdapter: GeminiAdapter;

  constructor(
    private readonly prisma: PrismaService,
    private readonly magpieAdapter: MagpieAdapter,
    private readonly secretStore: DatabaseSecretStore,
    @Optional() private readonly mockAdapter?: MockAdapter,
    @Optional() openAiCompatibleAdapter?: OpenAiCompatibleAdapter,
    @Optional() anthropicAdapter?: AnthropicAdapter,
    @Optional() geminiAdapter?: GeminiAdapter,
  ) {
    this.openAiCompatibleAdapter = openAiCompatibleAdapter ?? new OpenAiCompatibleAdapter();
    this.anthropicAdapter = anthropicAdapter ?? new AnthropicAdapter();
    this.geminiAdapter = geminiAdapter ?? new GeminiAdapter();
  }

  async list(): Promise<LlmProviderResponse[]> {
    const providers = await this.prisma.lLMProvider.findMany({
      where: { deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });

    return Promise.all(providers.map((provider) => this.toResponse(provider)));
  }

  async get(id: string): Promise<LlmProviderResponse> {
    const provider = await this.findProvider(id);
    return this.toResponse(provider);
  }

  async create(dto: CreateLlmProviderDto): Promise<LlmProviderResponse> {
    validateWrite(dto, writeSchemas.providerCreate);
    const type = dto.type ?? LLMProviderType.magpie;
    this.assertSupportedProviderType(type);
    const baseUrl = this.normalizeBaseUrl(type, dto.baseUrl);
    const model = this.normalizeModel(dto.model);
    const name = this.normalizeName(dto.name, true, type);
    const isDefault = this.optionalBoolean(dto.isDefault, 'isDefault') ?? false;
    const isEnabled = this.optionalBoolean(dto.isEnabled, 'isEnabled') ?? true;
    if (isDefault && !isEnabled) {
      throw new BadRequestException('A disabled LLM provider cannot be set as default');
    }
    const apiKey = this.resolveSecretInput(dto.gatewayKey, dto.apiKey);
    if (this.requiresApiKey(type, baseUrl) && !apiKey) {
      throw new BadRequestException(`apiKey is required for ${type} provider`);
    }

    const provider = await this.prisma.$transaction(async (tx) => {
      if (isDefault) {
        await lockProviderDefaults(tx, dto.projectId ?? null);
        await tx.lLMProvider.updateMany({
          where: { projectId: dto.projectId ?? null, deletedAt: null, isDefault: true },
          data: { isDefault: false },
        });
      }

      const created = await tx.lLMProvider.create({
        data: {
          projectId: dto.projectId,
          name,
          type,
          baseUrl,
          model,
          config: this.normalizeConfig(dto.config),
          isDefault,
          isEnabled,
        },
      });

      const secretRef = this.buildSecretRef(created.id);
      const updated = await tx.lLMProvider.update({
        where: { id: created.id },
        data: { secretRef },
      });

      if (apiKey) {
        await this.secretStore.setSecretWithClient(tx, secretRef, apiKey);
      }

      return updated;
    });

    return this.toResponse(provider);
  }

  async update(id: string, dto: UpdateLlmProviderDto): Promise<LlmProviderResponse> {
    validateWrite(dto, writeSchemas.providerUpdate);
    if (!dto || Object.keys(dto).length === 0) {
      throw new BadRequestException('request body cannot be empty');
    }

    const existing = await this.findProvider(id);
    this.assertSupportedProviderType(existing.type);
    const data: Prisma.LLMProviderUpdateInput = {};
    const apiKey = this.resolveSecretInput(dto.gatewayKey, dto.apiKey);
    const clearKey = this.resolveClearSecretInput(dto.clearGatewayKey, dto.clearApiKey);
    if (clearKey && apiKey) {
      throw new BadRequestException('clearGatewayKey/clearApiKey and gatewayKey/apiKey cannot be used together');
    }

    const nextBaseUrl = dto.baseUrl !== undefined
      ? this.normalizeBaseUrl(existing.type, dto.baseUrl, false)
      : (existing.baseUrl ?? this.defaultBaseUrl(existing.type));

    if (this.requiresApiKey(existing.type, nextBaseUrl)) {
      if (clearKey) {
        throw new BadRequestException(`apiKey cannot be cleared for ${existing.type} provider`);
      }
      const hasStoredSecret = existing.secretRef ? await this.secretStore.hasSecret(existing.secretRef) : false;
      if (!apiKey && !hasStoredSecret) {
        throw new BadRequestException(`apiKey is required for ${existing.type} provider`);
      }
    }

    if (dto.name !== undefined) data.name = this.normalizeName(dto.name, false, existing.type);
    if (dto.baseUrl !== undefined) data.baseUrl = nextBaseUrl;
    if (dto.model !== undefined) data.model = this.normalizeModel(dto.model);
    if (dto.config !== undefined) data.config = this.normalizeConfig(dto.config) as Prisma.InputJsonValue;
    const requestedIsEnabled = dto.isEnabled !== undefined ? this.requiredBoolean(dto.isEnabled, 'isEnabled') : undefined;
    const requestedIsDefault = dto.isDefault !== undefined ? this.requiredBoolean(dto.isDefault, 'isDefault') : undefined;
    if (requestedIsEnabled !== undefined) data.isEnabled = requestedIsEnabled;

    const provider = await this.prisma.$transaction(async (tx) => {
      let current = existing;
      if (requestedIsDefault !== undefined || requestedIsEnabled !== undefined) {
        await lockProviderDefaults(tx, existing.projectId);
        const latest = await tx.lLMProvider.findFirst({ where: { id, deletedAt: null } });
        if (!latest) {
          throw new NotFoundException(`LLMProvider ${id} not found`);
        }
        current = latest;
        const nextIsEnabled = requestedIsEnabled ?? current.isEnabled;
        const nextIsDefault = requestedIsDefault ?? (requestedIsEnabled === false ? false : current.isDefault);
        if (nextIsDefault && !nextIsEnabled) {
          throw new BadRequestException('A disabled LLM provider cannot be set as default');
        }
        if (requestedIsDefault !== undefined || (requestedIsEnabled === false && current.isDefault)) {
          data.isDefault = nextIsDefault;
        }
        if (nextIsDefault) {
          await tx.lLMProvider.updateMany({
            where: { projectId: current.projectId, deletedAt: null, isDefault: true, id: { not: id } },
            data: { isDefault: false },
          });
        }
      }

      if (apiKey && !current.secretRef) {
        data.secretRef = this.buildSecretRef(id);
      }

      const updated = await tx.lLMProvider.update({ where: { id, deletedAt: null }, data });
      if (clearKey && updated.secretRef) {
        await this.secretStore.deleteSecretWithClient(tx, updated.secretRef);
      } else if (apiKey && updated.secretRef) {
        await this.secretStore.setSecretWithClient(tx, updated.secretRef, apiKey);
      }

      return updated;
    });

    return this.toResponse(provider);
  }

  async remove(id: string): Promise<LlmProviderResponse> {
    const existing = await this.findProvider(id);
    const provider = await this.prisma.$transaction(async (tx) => {
      await lockProviderDefaults(tx, existing.projectId);
      const updated = await tx.lLMProvider.update({
        where: { id, deletedAt: null },
        data: { deletedAt: new Date(), isEnabled: false, isDefault: false },
      });

      if (existing.secretRef) {
        await this.secretStore.deleteSecretWithClient(tx, existing.secretRef);
      }

      return updated;
    });

    return this.toResponse(provider);
  }

  async setDefault(id: string): Promise<LlmProviderResponse> {
    const existing = await this.findProvider(id);

    const provider = await this.prisma.$transaction(async (tx) => {
      await lockProviderDefaults(tx, existing.projectId);
      await tx.lLMProvider.updateMany({
        where: { projectId: existing.projectId, deletedAt: null, isDefault: true, id: { not: id } },
        data: { isDefault: false },
      });

      return tx.lLMProvider.update({
        where: { id, deletedAt: null },
        data: { isDefault: true, isEnabled: true },
      });
    });

    return this.toResponse(provider);
  }

  async generateText(projectId: string, input: TextRequest) {
    const provider = await this.resolveGenerationProvider(projectId, input.providerId, input.model);
    return this.generateWithProvider(provider, input, { projectId });
  }

  async generateGlobalText(input: TextRequest) {
    const provider = await this.resolveGlobalGenerationProvider(input.providerId, input.model);
    return this.generateWithProvider(provider, input, {});
  }

  async prepareTextGeneration(projectId: string | null, input: TextRequest) {
    const provider = projectId === null
      ? await this.resolveGlobalGenerationProvider(input.providerId, input.model)
      : await this.resolveGenerationProvider(projectId, input.providerId, input.model);
    const base = provider.baseUrl ? new URL(provider.baseUrl) : null;
    const timeoutMs = (provider.config as { timeoutMs?: unknown } | null)?.timeoutMs;
    const effectiveMaxTokens = this.resolveMaxTokens(provider, input.maxTokens);
    const effectiveInput: TextRequest = {
      ...input,
      ...(effectiveMaxTokens === undefined ? {} : { maxTokens: effectiveMaxTokens }),
    };
    return {
      providerId: provider.id,
      config: {
        providerType: provider.type,
        model: provider.model,
        baseUrl: base ? `${base.origin}${base.pathname.replace(/\/+$/, '')}` : null,
        ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
        ...(effectiveMaxTokens === undefined ? {} : { maxTokens: effectiveMaxTokens }),
        ...(typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) ? { timeoutMs } : {}),
      },
      execute: async (taskId: string) => {
        const metadata = projectId === null ? { taskId } : { taskId, projectId };
        const { result } = await this.generateWithProvider(provider, effectiveInput, metadata);
        return result;
      },
      executeTurn: async (taskId: string, turn: TextGenerationTurnInput) => {
        const metadata = projectId === null ? { taskId } : { taskId, projectId };
        const adapter = this.adapterFor(provider.type);
        try {
          return await adapter.generateText({
            provider,
            messages: turn.messages,
            tools: turn.tools,
            toolChoice: turn.toolChoice,
            temperature: input.temperature,
            maxTokens: effectiveMaxTokens,
            abortSignal: turn.abortSignal,
            metadata: { ...metadata, ...input.metadata },
          });
        } catch (error) {
          const providerError = this.asProviderError(error);
          if (providerError?.code === 'TOOLS_NOT_SUPPORTED') {
            throw providerError;
          }
          throw this.toHttpProviderException(error);
        }
      },
      stream: (taskId: string, abortSignal: AbortSignal) => this.adapterFor(provider.type).streamText({
        provider,
        messages: input.messages,
        tools: input.tools,
        toolChoice: input.toolChoice,
        temperature: input.temperature,
        maxTokens: effectiveMaxTokens,
        abortSignal,
        metadata: { ...input.metadata, taskId, ...(projectId ? { projectId } : {}) },
      }),
      streamTurn: (taskId: string, turn: TextGenerationTurnInput) => this.adapterFor(provider.type).streamText({
        provider,
        messages: turn.messages,
        tools: turn.tools,
        toolChoice: turn.toolChoice,
        temperature: input.temperature,
        maxTokens: effectiveMaxTokens,
        abortSignal: turn.abortSignal,
        metadata: { ...input.metadata, taskId, ...(projectId ? { projectId } : {}) },
      }),
    };
  }

  async testProvider(id: string) {
    const provider = await this.resolveProvider(id, true);
    return this.adapterFor(provider.type).testConnection({ provider });
  }

  async listSavedProviderModels(id: string) {
    const provider = await this.resolveProvider(id, true);
    const baseUrl = this.normalizeBaseUrl(provider.type, provider.baseUrl);
    if (this.requiresApiKey(provider.type, baseUrl) && !provider.gatewayKey) {
      throw new BadRequestException(`apiKey is required for ${provider.type} provider`);
    }

    try {
      const models = await this.modelDiscoveryAdapterFor(provider.type).listModels(baseUrl, provider.gatewayKey);
      return {
        providerId: provider.id,
        type: provider.type,
        baseUrl,
        models,
        count: models.length,
      };
    } catch (error) {
      throw this.toHttpProviderException(error);
    }
  }

  async discoverMagpie() {
    const port = this.readMagpiePort() ?? DEFAULT_MAGPIE_PORT;
    const serviceUrl = `http://127.0.0.1:${port}`;

    try {
      const response = await fetch(`${serviceUrl}/api/hello`, {
        headers: { 'User-Agent': 'ai-novel-workbench' },
        signal: AbortSignal.timeout(2_000),
        redirect: 'error',
      });

      if (!response.ok) {
        return {
          found: false,
          message: `Magpie responded with status ${response.status}`,
        };
      }

      const data = await response.json();
      if (data?.name !== 'magpie') {
        return {
          found: false,
          message: 'Local service is not Magpie',
        };
      }

      return {
        found: true,
        baseUrl: `${serviceUrl}/v1`,
        version: typeof data.version === 'string' ? data.version : undefined,
        message: 'Magpie detected',
      };
    } catch {
      return {
        found: false,
        baseUrl: `${serviceUrl}/v1`,
        message: 'Magpie is not running or cannot be reached',
      };
    }
  }

  async listMagpieModels(dto: MagpieModelsDto) {
    validateWrite(dto, writeSchemas.providerModels);
    const { baseUrl, gatewayKey } = await this.resolvePreviewConnection(dto, LLMProviderType.magpie);
    try {
      const models = await this.magpieAdapter.listModels(baseUrl, gatewayKey);

      return {
        baseUrl,
        models,
        count: models.length,
      };
    } catch (error) {
      throw this.toHttpProviderException(error);
    }
  }

  async testMagpieConnection(dto: TestMagpieConnectionDto) {
    validateWrite(dto, writeSchemas.providerTest);
    const { baseUrl, gatewayKey, saved } = await this.resolvePreviewConnection(dto, LLMProviderType.magpie);
    const model = this.normalizeModel(dto.model ?? saved?.model);
    const provider: ResolvedLlmProvider = {
      id: 'magpie-preview',
      name: 'Magpie',
      type: LLMProviderType.magpie,
      baseUrl,
      model,
      gatewayKey,
    };

    return this.magpieAdapter.testConnection({ provider });
  }

  async listProviderModels(dto: ProviderModelsDto) {
    validateWrite(dto, writeSchemas.providerModels);
    const { type, baseUrl, gatewayKey } = await this.resolvePreviewConnection(dto);
    if (this.requiresApiKey(type, baseUrl) && !gatewayKey) {
      throw new BadRequestException(`apiKey is required for ${type} provider`);
    }

    try {
      const models = await this.modelDiscoveryAdapterFor(type).listModels(baseUrl, gatewayKey);
      return {
        type,
        baseUrl,
        models,
        count: models.length,
      };
    } catch (error) {
      throw this.toHttpProviderException(error);
    }
  }

  async testProviderConnection(dto: TestProviderConnectionDto) {
    validateWrite(dto, writeSchemas.providerTest);
    const { type, baseUrl, gatewayKey, saved } = await this.resolvePreviewConnection(dto);
    if (this.requiresApiKey(type, baseUrl) && !gatewayKey) {
      throw new BadRequestException(`apiKey is required for ${type} provider`);
    }

    const model = this.normalizeModel(dto.model ?? (saved && saved.type === type ? saved.model : undefined));
    const provider: ResolvedLlmProvider = {
      id: saved && saved.type === type ? saved.id : `${type}-preview`,
      name: saved && saved.type === type ? saved.name : DEFAULT_PROVIDER_NAMES[type],
      type,
      baseUrl,
      model,
      gatewayKey,
      config: saved && saved.type === type ? saved.config : undefined,
    };

    return this.adapterFor(type).testConnection({ provider });
  }

  private async resolvePreviewConnection(dto: ProviderModelsDto, forcedType?: LLMProviderType) {
    const saved = dto.providerId ? await this.resolveProvider(dto.providerId, true) : undefined;
    if (forcedType && dto.type && dto.type !== forcedType) {
      throw new BadRequestException(`Provider type must be ${forcedType} for this endpoint`);
    }
    if (forcedType && saved && saved.type !== forcedType) {
      throw new BadRequestException(`Saved provider ${saved.id} is not of type ${forcedType}`);
    }

    const type = forcedType ?? dto.type ?? saved?.type ?? LLMProviderType.magpie;
    this.assertSupportedProviderType(type);

    const requestedBaseUrl = dto.baseUrl?.trim();
    const savedMatchesType = Boolean(saved && saved.type === type);
    const baseUrl = this.normalizeBaseUrl(type, requestedBaseUrl || (savedMatchesType ? saved?.baseUrl : undefined));
    const savedBaseUrl = savedMatchesType && saved?.baseUrl ? this.normalizeBaseUrl(type, saved.baseUrl) : undefined;
    const sameEndpoint = Boolean(savedMatchesType && (!requestedBaseUrl || baseUrl === savedBaseUrl));
    const providedKey = this.resolveSecretInput(dto.gatewayKey, dto.apiKey);
    const fallbackKey = type === LLMProviderType.magpie ? DEFAULT_MAGPIE_GATEWAY_KEY : undefined;

    return {
      type,
      baseUrl,
      gatewayKey: providedKey || (sameEndpoint ? saved?.gatewayKey : undefined) || fallbackKey,
      saved,
    };
  }

  private async findProvider(id: string): Promise<LLMProvider> {
    const provider = await this.prisma.lLMProvider.findFirst({ where: { id, deletedAt: null } });
    if (!provider) {
      throw new NotFoundException(`LLMProvider ${id} not found`);
    }
    return provider;
  }

  private async resolveProvider(id: string, userSupportedOnly = false): Promise<ResolvedLlmProvider> {
    const provider = await this.findProvider(id);
    if (userSupportedOnly) this.assertSupportedProviderType(provider.type);
    const storedSecret = provider.secretRef ? await this.secretStore.getSecret(provider.secretRef) : null;
    const fallbackKey = provider.type === LLMProviderType.magpie ? DEFAULT_MAGPIE_GATEWAY_KEY : undefined;

    return {
      id: provider.id,
      name: provider.name,
      type: provider.type,
      baseUrl: provider.baseUrl,
      model: provider.model,
      gatewayKey: storedSecret || fallbackKey,
      config: provider.config,
    };
  }

  private async resolveGenerationProvider(projectId: string, providerId?: string, modelOverride?: string): Promise<ResolvedLlmProvider> {
    const provider = providerId
      ? await this.findProvider(providerId)
      : await this.prisma.lLMProvider.findFirst({
        where: { deletedAt: null, isEnabled: true, OR: [{ projectId }, { projectId: null }] },
        orderBy: [{ projectId: { sort: 'desc', nulls: 'last' } }, { isDefault: 'desc' }, { updatedAt: 'desc' }],
      });
    if (!provider || !provider.isEnabled) {
      throw new BadRequestException('No enabled LLM provider is available for this project');
    }
    if (provider.projectId && provider.projectId !== projectId) {
      throw new BadRequestException('LLM provider does not belong to this project');
    }
    const resolved = await this.resolveProvider(provider.id);
    return { ...resolved, model: modelOverride?.trim() || resolved.model };
  }

  private async resolveGlobalGenerationProvider(providerId?: string, modelOverride?: string): Promise<ResolvedLlmProvider> {
    const provider = providerId
      ? await this.findProvider(providerId)
      : await this.prisma.lLMProvider.findFirst({
        where: { deletedAt: null, isEnabled: true, projectId: null },
        orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
      });
    if (!provider || !provider.isEnabled) {
      throw new BadRequestException('No enabled global LLM provider is available');
    }
    if (provider.projectId) {
      throw new BadRequestException('Global generation can only use global LLM providers');
    }
    const resolved = await this.resolveProvider(provider.id);
    return { ...resolved, model: modelOverride?.trim() || resolved.model };
  }

  private resolveMaxTokens(provider: ResolvedLlmProvider, requestedMaxTokens?: number): number | undefined {
    const configuredDefault = extractConfigNumber(provider.config, 'defaultMaxTokens');
    const validConfigured = configuredDefault !== undefined && configuredDefault > 0
      ? Math.floor(configuredDefault)
      : undefined;
    if (requestedMaxTokens !== undefined && validConfigured !== undefined) {
      return Math.min(requestedMaxTokens, validConfigured);
    }
    return requestedMaxTokens ?? validConfigured;
  }

  private async generateWithProvider(
    provider: ResolvedLlmProvider,
    input: {
      messages: LlmMessage[];
      tools?: LlmToolDefinition[];
      toolChoice?: LlmToolChoice;
      temperature?: number;
      maxTokens?: number;
      metadata?: Record<string, string | undefined>;
    },
    metadata: Record<string, string | undefined>,
  ) {
    const adapter = this.adapterFor(provider.type);
    const effectiveMaxTokens = this.resolveMaxTokens(provider, input.maxTokens);
    try {
      const result = await adapter.generateText({
        provider,
        messages: input.messages,
        tools: input.tools,
        toolChoice: input.toolChoice,
        temperature: input.temperature,
        maxTokens: effectiveMaxTokens,
        metadata: { ...metadata, ...input.metadata },
      });
      return { provider, result };
    } catch (error) {
      throw this.toHttpProviderException(error);
    }
  }

  private adapterFor(type: LLMProviderType): LlmProviderAdapter {
    if (type === LLMProviderType.magpie) return this.magpieAdapter;
    if (type === LLMProviderType.openai_compatible) return this.openAiCompatibleAdapter;
    if (type === LLMProviderType.anthropic) return this.anthropicAdapter;
    if (type === LLMProviderType.gemini) return this.geminiAdapter;
    if (type === LLMProviderType.mock && this.mockAdapter) return this.mockAdapter;
    throw new BadRequestException(`LLM provider type ${type} is not supported`);
  }

  private modelDiscoveryAdapterFor(type: LLMProviderType): ModelDiscoveryAdapter {
    if (type === LLMProviderType.magpie) return this.magpieAdapter;
    if (type === LLMProviderType.openai_compatible) return this.openAiCompatibleAdapter;
    if (type === LLMProviderType.anthropic) return this.anthropicAdapter;
    if (type === LLMProviderType.gemini) return this.geminiAdapter;
    throw new BadRequestException(`Model discovery is not supported for LLM provider type ${type}`);
  }

  private toHttpProviderException(error: unknown) {
    const providerError = this.asProviderError(error);
    if (!providerError) {
      return new BadGatewayException(error instanceof Error ? error.message : 'LLM provider request failed');
    }

    const message = providerError.message || 'LLM provider request failed';
    if (providerError.code === 'TIMEOUT') {
      return new RequestTimeoutException({
        error: 'TIMEOUT',
        message: '模型生成超时。请检查模型服务连接状态，或在模型设置中增加请求超时时间后重试。',
        details: { retryable: true },
      });
    }
    if (providerError.code === 'AUTH_FAILED' || providerError.code === 'MODEL_NOT_FOUND' || providerError.code === 'INVALID_BASE_URL' || providerError.code === 'MISSING_GATEWAY_KEY' || providerError.code === 'ABORTED') {
      return new BadRequestException(message);
    }
    return new BadGatewayException(message);
  }

  private asProviderError(error: unknown): LlmProviderError | null {
    if (!error || typeof error !== 'object') return null;
    const raw = error as Partial<LlmProviderError>;
    if (typeof raw.code !== 'string' || typeof raw.message !== 'string') return null;
    return raw as LlmProviderError;
  }

  private async toResponse(provider: LLMProvider): Promise<LlmProviderResponse> {
    const { secretRef, ...safeProvider } = provider;
    const hasSecret = secretRef ? await this.secretStore.hasSecret(secretRef) : false;
    return {
      ...safeProvider,
      config: this.redactConfig(safeProvider.config),
      hasGatewayKey: hasSecret,
      hasApiKey: hasSecret,
    };
  }

  private buildSecretRef(providerId: string): string {
    return `llm-provider:${providerId}:gateway-key`;
  }

  private assertSupportedProviderType(type: LLMProviderType): void {
    if (!SUPPORTED_USER_PROVIDER_TYPES.has(type)) {
      throw new BadRequestException(`Unsupported LLM provider type: ${String(type)}. Supported types: magpie, openai_compatible, anthropic, gemini`);
    }
  }

  private defaultBaseUrl(type: LLMProviderType): string {
    switch (type) {
      case LLMProviderType.openai_compatible:
        return DEFAULT_OPENAI_COMPATIBLE_BASE_URL;
      case LLMProviderType.anthropic:
        return DEFAULT_ANTHROPIC_BASE_URL;
      case LLMProviderType.gemini:
        return DEFAULT_GEMINI_BASE_URL;
      case LLMProviderType.magpie:
      default:
        return DEFAULT_MAGPIE_BASE_URL;
    }
  }

  private normalizeName(name?: string | null, allowDefault = true, type: LLMProviderType = LLMProviderType.magpie): string {
    if (name === undefined && allowDefault) {
      return DEFAULT_PROVIDER_NAMES[type] ?? 'LLM Provider';
    }
    const value = typeof name === 'string' ? name.trim() : '';
    if (value.length === 0) {
      throw new BadRequestException('name cannot be empty');
    }
    return value;
  }

  private normalizeGatewayKey(gatewayKey?: string | null): string | undefined {
    const value = gatewayKey?.trim();
    return value && value.length > 0 ? value : undefined;
  }

  private resolveSecretInput(gatewayKey?: string | null, apiKey?: string | null): string | undefined {
    const normalizedGatewayKey = this.normalizeGatewayKey(gatewayKey);
    const normalizedApiKey = this.normalizeGatewayKey(apiKey);
    if (normalizedGatewayKey && normalizedApiKey && normalizedGatewayKey !== normalizedApiKey) {
      throw new BadRequestException('apiKey and gatewayKey cannot have different values');
    }
    return normalizedApiKey ?? normalizedGatewayKey;
  }

  private resolveClearSecretInput(clearGatewayKey?: boolean, clearApiKey?: boolean): boolean {
    const clearGateway = this.optionalBoolean(clearGatewayKey, 'clearGatewayKey');
    const clearApi = this.optionalBoolean(clearApiKey, 'clearApiKey');
    if (clearGateway !== undefined && clearApi !== undefined && clearGateway !== clearApi) {
      throw new BadRequestException('clearApiKey and clearGatewayKey cannot have conflicting values');
    }
    return clearApi ?? clearGateway ?? false;
  }

  private requiresApiKey(type: LLMProviderType, baseUrl: string): boolean {
    if (type === LLMProviderType.anthropic || type === LLMProviderType.gemini) {
      return true;
    }
    if (type === LLMProviderType.openai_compatible) {
      return !this.isLocalUrl(baseUrl);
    }
    return false;
  }

  private normalizeBaseUrl(type: LLMProviderType, baseUrl?: string | null, allowDefault = true): string {
    const trimmed = typeof baseUrl === 'string' ? baseUrl.trim() : '';
    const value = trimmed || (allowDefault ? this.defaultBaseUrl(type) : '');
    const invalidMessage = type === LLMProviderType.magpie
      ? 'baseUrl must be a local Magpie http(s) URL, e.g. http://127.0.0.1:3425/v1'
      : 'baseUrl must be a valid http(s) URL without credentials, query, or hash';

    if (!value) {
      throw new BadRequestException(invalidMessage);
    }
    try {
      const url = new URL(value);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('invalid protocol');
      }
      if (url.username || url.password || url.search || url.hash) {
        throw new Error('unexpected url parts');
      }
      if (type === LLMProviderType.magpie && !this.isLocalHost(url.hostname)) {
        throw new Error('non-local host');
      }
      const normalizedPath = url.pathname.replace(/\/+$/, '');
      return `${url.origin}${normalizedPath}`;
    } catch {
      throw new BadRequestException(invalidMessage);
    }
  }

  private isLocalUrl(value: string): boolean {
    try {
      return this.isLocalHost(new URL(value).hostname);
    } catch {
      return false;
    }
  }

  private isLocalHost(hostname: string): boolean {
    return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(hostname.toLowerCase());
  }

  private normalizeModel(model?: string | null): string {
    const value = model?.trim();
    if (!value) {
      throw new BadRequestException('model is required');
    }
    return value;
  }

  private normalizeConfig(config?: Record<string, unknown>): Prisma.InputJsonObject | undefined {
    if (config === undefined) {
      return undefined;
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      throw new BadRequestException('config must be an object');
    }
    this.assertNoSensitiveConfig(config);

    const normalized: Record<string, number> = {};
    for (const [key, value] of Object.entries(config)) {
      if (!ALLOWED_CONFIG_KEYS.has(key)) {
        throw new BadRequestException(`Unsupported config key: ${key}`);
      }
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new BadRequestException(`config.${key} must be a finite number`);
      }
      normalized[key] = value;
    }
    return normalized as Prisma.InputJsonObject;
  }

  private isSensitiveConfigKey(key: string): boolean {
    return !ALLOWED_CONFIG_KEYS.has(key) && SENSITIVE_KEY_PATTERN.test(key);
  }

  private assertNoSensitiveConfig(value: unknown, path = 'config'): void {
    if (!value || typeof value !== 'object') return;
    for (const [key, nestedValue] of Object.entries(value)) {
      const nextPath = `${path}.${key}`;
      if (this.isSensitiveConfigKey(key)) {
        throw new BadRequestException(`${nextPath} must be stored in SecretStore, not config`);
      }
      this.assertNoSensitiveConfig(nestedValue, nextPath);
    }
  }

  private redactConfig(config: Prisma.JsonValue): Prisma.JsonValue {
    if (!config || typeof config !== 'object') return config;
    if (Array.isArray(config)) return config.map((item) => this.redactConfig(item));

    const result: Record<string, Prisma.JsonValue> = {};
    for (const [key, value] of Object.entries(config)) {
      result[key] = this.isSensitiveConfigKey(key) ? '[REDACTED]' : this.redactConfig(value as Prisma.JsonValue);
    }
    return result;
  }

  private optionalBoolean(value: unknown, fieldName: string): boolean | undefined {
    if (value === undefined) return undefined;
    return this.requiredBoolean(value, fieldName);
  }

  private requiredBoolean(value: unknown, fieldName: string): boolean {
    if (typeof value !== 'boolean') {
      throw new BadRequestException(`${fieldName} must be a boolean`);
    }
    return value;
  }

  private readMagpiePort(): number | null {
    const configHome = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
    const settingsPath = join(configHome, 'magpie', 'settings.json');
    if (!existsSync(settingsPath)) {
      return null;
    }

    try {
      const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
      const port = Number(settings?.port);
      return Number.isInteger(port) && port > 0 ? port : null;
    } catch {
      return null;
    }
  }
}
