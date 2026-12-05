import { BadGatewayException, BadRequestException, Injectable, NotFoundException, Optional, RequestTimeoutException } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { LLMProvider, LLMProviderType, Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { lockProviderDefaults } from '../../infrastructure/prisma/row-lock';
import { DatabaseSecretStore } from '../../infrastructure/secrets/database-secret-store.service';
import { MagpieAdapter } from './adapters/magpie.adapter';
import { MockAdapter } from './adapters/mock.adapter';
import { CreateLlmProviderDto } from './dto/create-llm-provider.dto';
import { MagpieModelsDto } from './dto/magpie-models.dto';
import { TestMagpieConnectionDto } from './dto/test-magpie-connection.dto';
import { UpdateLlmProviderDto } from './dto/update-llm-provider.dto';
import { LlmMessage, LlmProviderError, ResolvedLlmProvider } from './types/llm-provider.types';
import { validateWrite, writeSchemas } from '../../common/validation/write-input';

const DEFAULT_MAGPIE_PORT = 3425;
const DEFAULT_MAGPIE_GATEWAY_KEY = 'magpie-ai-novel-workbench';
const ALLOWED_CONFIG_KEYS = new Set(['timeoutMs', 'maxRetries', 'defaultTemperature', 'defaultMaxTokens']);
const SENSITIVE_KEY_PATTERN = /(api[-_]?key|gateway[-_]?key|secret|token|password|authorization|bearer|credential)/i;

type LlmProviderResponse = Omit<LLMProvider, 'secretRef'> & {
  hasGatewayKey: boolean;
};

type TextRequest = { messages: LlmMessage[]; providerId?: string; model?: string; temperature?: number; maxTokens?: number; metadata?: Record<string, string | undefined> };

@Injectable()
export class LlmProviderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly magpieAdapter: MagpieAdapter,
    private readonly secretStore: DatabaseSecretStore,
    @Optional() private readonly mockAdapter?: MockAdapter,
  ) {}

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
    const baseUrl = this.normalizeBaseUrl(dto.baseUrl);
    const model = this.normalizeModel(dto.model);
    const name = this.normalizeName(dto.name);
    const isDefault = this.optionalBoolean(dto.isDefault, 'isDefault') ?? false;
    const isEnabled = this.optionalBoolean(dto.isEnabled, 'isEnabled') ?? true;
    const gatewayKey = this.normalizeGatewayKey(dto.gatewayKey);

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

      if (gatewayKey) {
        await this.secretStore.setSecretWithClient(tx, secretRef, gatewayKey);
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
    const data: Prisma.LLMProviderUpdateInput = {};
    const gatewayKey = this.normalizeGatewayKey(dto.gatewayKey);
    const clearGatewayKey = this.optionalBoolean(dto.clearGatewayKey, 'clearGatewayKey') ?? false;

    if (dto.name !== undefined) data.name = this.normalizeName(dto.name);
    if (dto.baseUrl !== undefined) data.baseUrl = this.normalizeBaseUrl(dto.baseUrl);
    if (dto.model !== undefined) data.model = this.normalizeModel(dto.model);
    if (dto.config !== undefined) data.config = this.normalizeConfig(dto.config) as Prisma.InputJsonValue;
    if (dto.isEnabled !== undefined) data.isEnabled = this.requiredBoolean(dto.isEnabled, 'isEnabled');

    const provider = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault !== undefined) {
        const isDefault = this.requiredBoolean(dto.isDefault, 'isDefault');
        data.isDefault = isDefault;
        await lockProviderDefaults(tx, existing.projectId);
        if (isDefault) {
          await tx.lLMProvider.updateMany({
            where: { projectId: existing.projectId, deletedAt: null, isDefault: true, id: { not: id } },
            data: { isDefault: false },
          });
        }
      }

      const updated = await tx.lLMProvider.update({ where: { id, deletedAt: null }, data });
      if (clearGatewayKey && updated.secretRef) {
        await this.secretStore.deleteSecretWithClient(tx, updated.secretRef);
      } else if (gatewayKey && updated.secretRef) {
        await this.secretStore.setSecretWithClient(tx, updated.secretRef, gatewayKey);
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
    return {
      providerId: provider.id,
      config: {
        providerType: provider.type,
        model: provider.model,
        baseUrl: base ? `${base.origin}${base.pathname}` : null,
        ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
        ...(input.maxTokens === undefined ? {} : { maxTokens: input.maxTokens }),
        ...(typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) ? { timeoutMs } : {}),
      },
      execute: async (taskId: string) => {
        const metadata = projectId === null ? { taskId } : { taskId, projectId };
        const { result } = await this.generateWithProvider(provider, input, metadata);
        return result;
      },
      stream: (taskId: string, abortSignal: AbortSignal) => this.adapterFor(provider.type).streamText({
        provider,
        messages: input.messages,
        temperature: input.temperature,
        maxTokens: input.maxTokens,
        abortSignal,
        metadata: { ...input.metadata, taskId, ...(projectId ? { projectId } : {}) },
      }),
    };
  }

  async testProvider(id: string) {
    const provider = await this.resolveProvider(id, true);
    return this.magpieAdapter.testConnection({ provider });
  }

  async discoverMagpie() {
    const port = this.readMagpiePort() ?? DEFAULT_MAGPIE_PORT;
    const serviceUrl = `http://127.0.0.1:${port}`;

    try {
      const response = await fetch(`${serviceUrl}/api/hello`, {
        headers: { 'User-Agent': 'ai-novel-workbench' },
        signal: AbortSignal.timeout(2_000),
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
    const { baseUrl, gatewayKey } = await this.resolvePreviewConnection(dto);
    const models = await this.magpieAdapter.listModels(baseUrl, gatewayKey);

    return {
      baseUrl,
      models,
      count: models.length,
    };
  }

  async testMagpieConnection(dto: TestMagpieConnectionDto) {
    validateWrite(dto, writeSchemas.providerTest);
    const { baseUrl, gatewayKey } = await this.resolvePreviewConnection(dto);
    const model = this.normalizeModel(dto.model);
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

  private async resolvePreviewConnection(dto: MagpieModelsDto) {
    const saved = dto.providerId ? await this.resolveProvider(dto.providerId, true) : undefined;
    return {
      baseUrl: this.normalizeBaseUrl(dto.baseUrl ?? saved?.baseUrl),
      gatewayKey: this.normalizeGatewayKey(dto.gatewayKey) || saved?.gatewayKey || DEFAULT_MAGPIE_GATEWAY_KEY,
    };
  }

  private async findProvider(id: string): Promise<LLMProvider> {
    const provider = await this.prisma.lLMProvider.findFirst({ where: { id, deletedAt: null } });
    if (!provider) {
      throw new NotFoundException(`LLMProvider ${id} not found`);
    }
    return provider;
  }

  private async resolveProvider(id: string, magpieOnly = false): Promise<ResolvedLlmProvider> {
    const provider = await this.findProvider(id);
    if (magpieOnly) this.assertSupportedProviderType(provider.type);
    const gatewayKey = provider.secretRef ? await this.secretStore.getSecret(provider.secretRef) : null;

    return {
      id: provider.id,
      name: provider.name,
      type: provider.type,
      baseUrl: provider.baseUrl,
      model: provider.model,
      gatewayKey: gatewayKey || DEFAULT_MAGPIE_GATEWAY_KEY,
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

  private async generateWithProvider(provider: ResolvedLlmProvider, input: { messages: LlmMessage[]; temperature?: number; maxTokens?: number; metadata?: Record<string, string | undefined> }, metadata: Record<string, string | undefined>) {
    const adapter = this.adapterFor(provider.type);
    try {
      const result = await adapter.generateText({
        provider,
        messages: input.messages,
        temperature: input.temperature,
        maxTokens: input.maxTokens,
        metadata: { ...metadata, ...input.metadata },
      });
      return { provider, result };
    } catch (error) {
      throw this.toHttpProviderException(error);
    }
  }

  private adapterFor(type: LLMProviderType) {
    if (type === LLMProviderType.magpie) return this.magpieAdapter;
    if (type === LLMProviderType.mock && this.mockAdapter) return this.mockAdapter;
    throw new BadRequestException(`LLM provider type ${type} is not supported`);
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
        message: '模型生成超时。请检查 Magpie 服务，或在模型设置中增加请求超时时间后重试。',
        details: { retryable: true },
      });
    }
    if (providerError.code === 'AUTH_FAILED' || providerError.code === 'MODEL_NOT_FOUND' || providerError.code === 'INVALID_BASE_URL' || providerError.code === 'MISSING_GATEWAY_KEY') {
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
    return {
      ...safeProvider,
      config: this.redactConfig(safeProvider.config),
      hasGatewayKey: secretRef ? await this.secretStore.hasSecret(secretRef) : false,
    };
  }

  private buildSecretRef(providerId: string): string {
    return `llm-provider:${providerId}:gateway-key`;
  }

  private assertSupportedProviderType(type: LLMProviderType): void {
    if (type !== LLMProviderType.magpie) {
      throw new BadRequestException('Only Magpie provider is supported in the first version');
    }
  }

  private normalizeName(name?: string): string {
    const value = name?.trim() || 'Magpie';
    if (value.length === 0) {
      throw new BadRequestException('name cannot be empty');
    }
    return value;
  }

  private normalizeGatewayKey(gatewayKey?: string | null): string | undefined {
    const value = gatewayKey?.trim();
    return value && value.length > 0 ? value : undefined;
  }

  private normalizeBaseUrl(baseUrl?: string | null): string {
    const value = baseUrl?.trim() || `http://127.0.0.1:${DEFAULT_MAGPIE_PORT}/v1`;
    try {
      const url = new URL(value);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('invalid protocol');
      }
      if (!this.isAllowedLocalMagpieHost(url.hostname)) {
        throw new Error('non-local host');
      }
      return value.replace(/\/+$/, '');
    } catch {
      throw new BadRequestException('baseUrl must be a local Magpie http(s) URL, e.g. http://127.0.0.1:3425/v1');
    }
  }

  private isAllowedLocalMagpieHost(hostname: string): boolean {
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

  private assertNoSensitiveConfig(value: unknown, path = 'config'): void {
    if (!value || typeof value !== 'object') return;
    for (const [key, nestedValue] of Object.entries(value)) {
      const nextPath = `${path}.${key}`;
      if (SENSITIVE_KEY_PATTERN.test(key)) {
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
      result[key] = SENSITIVE_KEY_PATTERN.test(key) ? '[REDACTED]' : this.redactConfig(value as Prisma.JsonValue);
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
