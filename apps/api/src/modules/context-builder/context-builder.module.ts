import { Module } from '@nestjs/common';
import { ContextBuilderController } from './context-builder.controller';
import { ContextBuilderService } from './context-builder.service';
import { ProjectsModule } from '../projects/projects.module';
import { PlanningModule } from '../planning/planning.module';
import { ChaptersModule } from '../chapters/chapters.module';
import { ScenesModule } from '../scenes/scenes.module';
import { AiDraftsModule } from '../ai-drafts/ai-drafts.module';
import { CharactersModule } from '../characters/characters.module';
import { LocationsModule } from '../locations/locations.module';
import { FactionsModule } from '../factions/factions.module';
import { SpeciesModule } from '../species/species.module';
import { WorldRulesModule } from '../world-rules/world-rules.module';
import { WorldItemsModule } from '../world-items/world-items.module';
import { StoryItemsModule } from '../story-items/story-items.module';
import { AbilitiesModule } from '../abilities/abilities.module';
import { RelationshipsModule } from '../relationships/relationships.module';
import { NovelMemoryModule } from '../novel-memory/novel-memory.module';

@Module({
  imports: [
    ProjectsModule, PlanningModule, ChaptersModule, ScenesModule, AiDraftsModule,
    CharactersModule, LocationsModule, FactionsModule, SpeciesModule, WorldRulesModule,
    WorldItemsModule, StoryItemsModule, AbilitiesModule, RelationshipsModule, NovelMemoryModule,
  ],
  controllers: [ContextBuilderController],
  providers: [ContextBuilderService],
  exports: [ContextBuilderService],
})
export class ContextBuilderModule {}
