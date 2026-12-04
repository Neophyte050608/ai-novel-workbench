import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { PlanningController } from './planning.controller';
import { PlanningService } from './planning.service';

@Module({
  imports: [PrismaModule],
  exports: [PlanningService],
  controllers: [PlanningController],
  providers: [PlanningService],
})
export class PlanningModule {}
