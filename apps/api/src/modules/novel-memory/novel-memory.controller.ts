import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { NovelMemoryService } from './novel-memory.service';
import { CreateMemoryEntryDto } from './dto/create-memory-entry.dto';
import { MemoryEntryActionDto, UpdateMemoryEntryDto } from './dto/update-memory-entry.dto';
import { ListMemoryEntriesDto } from './dto/list-memory-entries.dto';

@Controller('projects/:projectId/memories')
export class NovelMemoryController {
  constructor(private readonly memory: NovelMemoryService) {}

  @Get()
  list(@Param('projectId') projectId: string, @Query() dto: ListMemoryEntriesDto) {
    return this.memory.listEntries(projectId, dto);
  }

  @Get('overview')
  overview(@Param('projectId') projectId: string) {
    return this.memory.overview(projectId);
  }

  @Get(':entryId')
  get(@Param('projectId') projectId: string, @Param('entryId') entryId: string) {
    return this.memory.getEntry(projectId, entryId);
  }

  @Post()
  create(@Param('projectId') projectId: string, @Body() dto: CreateMemoryEntryDto) {
    return this.memory.createEntry(projectId, dto);
  }

  @Patch(':entryId')
  update(@Param('projectId') projectId: string, @Param('entryId') entryId: string, @Body() dto: UpdateMemoryEntryDto) {
    return this.memory.updateEntry(projectId, entryId, dto);
  }

  @Delete(':entryId')
  delete(@Param('projectId') projectId: string, @Param('entryId') entryId: string, @Body() dto: MemoryEntryActionDto = {}) {
    return this.memory.deleteEntry(projectId, entryId, dto);
  }

  @Post(':entryId/close')
  close(@Param('projectId') projectId: string, @Param('entryId') entryId: string, @Body() dto: MemoryEntryActionDto = {}) {
    return this.memory.closeEntry(projectId, entryId, dto);
  }

  @Post(':entryId/reopen')
  reopen(@Param('projectId') projectId: string, @Param('entryId') entryId: string, @Body() dto: MemoryEntryActionDto = {}) {
    return this.memory.reopenEntry(projectId, entryId, dto);
  }

  @Post(':entryId/pin')
  pin(@Param('projectId') projectId: string, @Param('entryId') entryId: string) {
    return this.memory.pinEntry(projectId, entryId);
  }
}
