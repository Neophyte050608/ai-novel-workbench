import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { ChaptersModule } from '../chapters/chapters.module';
import { ScenesModule } from '../scenes/scenes.module';
import { GenerationReferencesService } from './generation-references.service';
import { LlmProviderModule } from '../llm-provider/llm-provider.module';
import { PlanningModule } from '../planning/planning.module';

@Module({ imports: [PrismaModule, ChaptersModule, ScenesModule, LlmProviderModule, PlanningModule], providers: [GenerationReferencesService], exports: [GenerationReferencesService] })
export class GenerationReferencesModule {}
