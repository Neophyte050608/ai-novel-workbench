import { BadRequestException, Controller, Get, Param, Query } from '@nestjs/common';
import { GenerationService } from './generation.service';

@Controller('generation-tasks')
export class GenerationController {
  constructor(private readonly generation: GenerationService) {}

  @Get('placeholder')
  placeholder() {
    return this.generation.createPlaceholderTask();
  }
}

@Controller('projects/:projectId/generation-tasks')
export class GenerationTraceController {
  constructor(private readonly generation: GenerationService) {}

  @Get(':taskId/trace')
  trace(@Param('projectId') projectId: string, @Param('taskId') taskId: string, @Query('expand') expand?: string) {
    if (expand !== undefined && !['true', 'false'].includes(expand)) throw new BadRequestException('expand must be true or false');
    return this.generation.getTrace(projectId, taskId, expand === 'true');
  }
}
