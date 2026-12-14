import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { ChaptersModule } from '../chapters/chapters.module';
import { ScenesModule } from '../scenes/scenes.module';
import { AiDraftsController, NewProjectCandidateController } from './ai-drafts.controller';
import { AiDraftsService } from './ai-drafts.service';
import { GenerationReferencesModule } from '../generation-references/generation-references.module';
import { ProjectsModule } from '../projects/projects.module';
import { CharactersModule } from '../characters/characters.module';
import { LocationsModule } from '../locations/locations.module';
import { RelationshipsModule } from '../relationships/relationships.module';
import { PlanningModule } from '../planning/planning.module';
import { NovelMemoryModule } from '../novel-memory/novel-memory.module';

@Module({
  imports: [PrismaModule, ChaptersModule, ScenesModule, PlanningModule, GenerationReferencesModule, ProjectsModule, CharactersModule, LocationsModule, RelationshipsModule, NovelMemoryModule],
  controllers: [AiDraftsController, NewProjectCandidateController],
  providers: [AiDraftsService],
  exports: [AiDraftsService],
})
export class AiDraftsModule {}
