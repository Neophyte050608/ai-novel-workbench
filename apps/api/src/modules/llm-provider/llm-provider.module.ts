import { Module } from '@nestjs/common';
import { MagpieAdapter } from './adapters/magpie.adapter';
import { MockAdapter } from './adapters/mock.adapter';
import { LlmProviderController } from './llm-provider.controller';
import { LlmProviderService } from './llm-provider.service';
import { LlmProviderReferenceService } from './llm-provider-reference.service';

@Module({
  controllers: [LlmProviderController],
  providers: [LlmProviderService, LlmProviderReferenceService, MagpieAdapter, MockAdapter],
  exports: [LlmProviderService, LlmProviderReferenceService, MagpieAdapter, MockAdapter],
})
export class LlmProviderModule {}
