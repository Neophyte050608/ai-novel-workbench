import { Module } from '@nestjs/common';
import { GenerationController, GenerationTraceController, ProjectProfileGenerationController } from './generation.controller';
import { GenerationService } from './generation.service';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { GenerationReferencesModule } from '../generation-references/generation-references.module';
import { AiDraftsModule } from '../ai-drafts/ai-drafts.module';
import { PromptsModule } from '../prompts/prompts.module';
import { ContextBuilderModule } from '../context-builder/context-builder.module';
import { LlmProviderModule } from '../llm-provider/llm-provider.module';
import { GenerationTraceService } from './generation-trace.service';
import { ProjectProfileDraftGenerationService } from './project-profile-draft-generation.service';
import { ProjectProfileExecutionService } from './project-profile-execution.service';
import { ProjectsModule } from '../projects/projects.module';

@Module({
  imports: [PrismaModule, GenerationReferencesModule, AiDraftsModule, PromptsModule, ContextBuilderModule, LlmProviderModule, ProjectsModule],
  controllers: [GenerationController, GenerationTraceController, ProjectProfileGenerationController],
  providers: [GenerationService, GenerationTraceService, ProjectProfileDraftGenerationService, ProjectProfileExecutionService], exports: [GenerationService],
})
export class GenerationModule {}
