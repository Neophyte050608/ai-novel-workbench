import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { NovelMemoryController } from './novel-memory.controller';
import { NovelMemoryService } from './novel-memory.service';

@Module({
  imports: [PrismaModule],
  controllers: [NovelMemoryController],
  providers: [NovelMemoryService],
  exports: [NovelMemoryService],
})
export class NovelMemoryModule {}
