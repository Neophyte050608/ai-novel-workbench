import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { NovelMemoryController } from './novel-memory.controller';
import { NovelMemoryService } from './novel-memory.service';
import { MemoryRetrievalService } from './memory-retrieval.service';

@Module({
  imports: [PrismaModule],
  controllers: [NovelMemoryController],
  providers: [NovelMemoryService, MemoryRetrievalService],
  exports: [NovelMemoryService, MemoryRetrievalService],
})
export class NovelMemoryModule {}
