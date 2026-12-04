import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { ChaptersController } from './chapters.controller';
import { ChaptersService } from './chapters.service';
import { PlanningModule } from '../planning/planning.module';
import { ProjectsModule } from '../projects/projects.module';
import { ScenesModule } from '../scenes/scenes.module';

@Module({
  imports: [PrismaModule, ScenesModule, ProjectsModule, PlanningModule],
  controllers: [ChaptersController],
  providers: [ChaptersService],
  exports: [ChaptersService],
})
export class ChaptersModule {}
