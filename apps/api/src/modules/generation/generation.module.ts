import { Module } from '@nestjs/common';
import { GenerationController, GenerationTraceController, ProjectProfileGenerationController, StoryPreparationGenerationController, PlanningGenerationController, SceneWritingGenerationController, GenerationProgressController, MemoryExtractionGenerationController, WritingReviewGenerationController } from './generation.controller';
import { GenerationProgressService } from './generation-progress.service';
import { GenerationProgressBus } from './generation-progress-bus';
import { GenerationService } from './generation.service';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { GenerationReferencesModule } from '../generation-references/generation-references.module';
import { AiDraftsModule } from '../ai-drafts/ai-drafts.module';
import { PromptsModule } from '../prompts/prompts.module';
import { ContextBuilderModule } from '../context-builder/context-builder.module';
import { LlmProviderModule } from '../llm-provider/llm-provider.module';
import { GenerationTraceService } from './generation-trace.service';
import { GenerationAnalyticsService } from './generation-analytics.service';
import { ProjectProfileDraftGenerationService } from './project-profile-draft-generation.service';
import { TracedGenerationExecutionService } from './traced-generation-execution.service';
import { ProjectsModule } from '../projects/projects.module';
import { StoryPreparationGenerationService } from './story-preparation-generation.service';
import { PlanningGenerationService } from './planning-generation.service';
import { SceneWritingGenerationService } from './scene-writing-generation.service';
import { MemoryExtractionService } from './memory-extraction.service';
import { WritingReviewGenerationService } from './writing-review-generation.service';
import { ChaptersModule } from '../chapters/chapters.module';
import { AiToolsModule } from '../ai-tools/ai-tools.module';

@Module({
  imports: [PrismaModule, GenerationReferencesModule, AiDraftsModule, PromptsModule, ContextBuilderModule, LlmProviderModule, ProjectsModule, ChaptersModule, AiToolsModule],
  controllers: [GenerationController, GenerationTraceController, ProjectProfileGenerationController, StoryPreparationGenerationController, PlanningGenerationController, SceneWritingGenerationController, GenerationProgressController, MemoryExtractionGenerationController, WritingReviewGenerationController],
  providers: [GenerationService, GenerationTraceService, GenerationAnalyticsService, ProjectProfileDraftGenerationService, TracedGenerationExecutionService, StoryPreparationGenerationService, PlanningGenerationService, SceneWritingGenerationService, GenerationProgressService, GenerationProgressBus, MemoryExtractionService, WritingReviewGenerationService], exports: [GenerationService],
})
export class GenerationModule {}
