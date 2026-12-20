import { Module } from '@nestjs/common';
import { AnthropicAdapter } from './adapters/anthropic.adapter';
import { GeminiAdapter } from './adapters/gemini.adapter';
import { MagpieAdapter } from './adapters/magpie.adapter';
import { MockAdapter } from './adapters/mock.adapter';
import { OpenAiCompatibleAdapter } from './adapters/openai-compatible.adapter';
import { LlmProviderController } from './llm-provider.controller';
import { LlmProviderService } from './llm-provider.service';
import { LlmProviderReferenceService } from './llm-provider-reference.service';

@Module({
  controllers: [LlmProviderController],
  providers: [
    LlmProviderService,
    LlmProviderReferenceService,
    MagpieAdapter,
    OpenAiCompatibleAdapter,
    AnthropicAdapter,
    GeminiAdapter,
    MockAdapter,
  ],
  exports: [
    LlmProviderService,
    LlmProviderReferenceService,
    MagpieAdapter,
    OpenAiCompatibleAdapter,
    AnthropicAdapter,
    GeminiAdapter,
    MockAdapter,
  ],
})
export class LlmProviderModule {}
