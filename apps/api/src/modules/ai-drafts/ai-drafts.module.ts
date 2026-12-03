import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { ChaptersModule } from '../chapters/chapters.module';
import { ContextBuilderModule } from '../context-builder/context-builder.module';
import { LlmProviderModule } from '../llm-provider/llm-provider.module';
import { ScenesModule } from '../scenes/scenes.module';
import { AiDraftsController, GlobalAiDraftsController } from './ai-drafts.controller';
import { AiDraftsService } from './ai-drafts.service';
import { ProjectProfileDraftGenerationService } from './project-profile-draft-generation.service';
import { GenerationReferencesModule } from '../generation/generation-references.module';

@Module({
  imports: [PrismaModule, ChaptersModule, ScenesModule, ContextBuilderModule, LlmProviderModule, GenerationReferencesModule],
  controllers: [AiDraftsController, GlobalAiDraftsController],
  providers: [AiDraftsService, ProjectProfileDraftGenerationService],
  exports: [AiDraftsService],
})
export class AiDraftsModule {}
