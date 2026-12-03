import { Module } from '@nestjs/common';
import { GenerationController, GenerationTraceController } from './generation.controller';
import { GenerationService } from './generation.service';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { GenerationReferencesModule } from './generation-references.module';
import { AiDraftsModule } from '../ai-drafts/ai-drafts.module';
import { PromptsModule } from '../prompts/prompts.module';
import { ContextBuilderModule } from '../context-builder/context-builder.module';
import { LlmProviderModule } from '../llm-provider/llm-provider.module';
import { GenerationTraceService } from './generation-trace.service';

@Module({
  imports: [PrismaModule, GenerationReferencesModule, AiDraftsModule, PromptsModule, ContextBuilderModule, LlmProviderModule],
  controllers: [GenerationController, GenerationTraceController],
  providers: [GenerationService, GenerationTraceService], exports: [GenerationService],
})
export class GenerationModule {}
