import { BadRequestException, Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { GenerationService } from './generation.service';
import { ReviseProjectProfileDto } from '../ai-drafts/dto/revise-project-profile.dto';
import { ProjectProfileDraftGenerationService } from './project-profile-draft-generation.service';
import { GenerationTraceService } from './generation-trace.service';

@Controller()
export class ProjectProfileGenerationController {
  constructor(private readonly profiles: ProjectProfileDraftGenerationService) {}

  @Post('ai-drafts/generation/project-profile')
  createCandidate(@Body() dto: Parameters<ProjectProfileDraftGenerationService['createNewProjectProfileCandidate']>[0]) {
    return this.profiles.createNewProjectProfileCandidate(dto);
  }

  @Post('projects/:projectId/ai-drafts/generation/project-profile')
  revise(@Param('projectId') projectId: string, @Body() dto: ReviseProjectProfileDto) {
    return this.profiles.createProjectProfileDraft(projectId, dto);
  }
}

@Controller('generation-tasks')
export class GenerationController {
  constructor(private readonly generation: GenerationService, private readonly traces: GenerationTraceService) {}

  @Get('placeholder')
  placeholder() {
    return this.generation.createPlaceholderTask();
  }

  @Get(':taskId/trace')
  trace(@Param('taskId') taskId: string, @Query('expand') expand?: string) {
    return this.traces.getGlobalProfileTrace(taskId, parseExpand(expand));
  }
}

function parseExpand(value?: string) {
  if (value !== undefined && !['true', 'false'].includes(value)) throw new BadRequestException('expand must be true or false');
  return value === 'true';
}

@Controller('projects/:projectId/generation-tasks')
export class GenerationTraceController {
  constructor(private readonly generation: GenerationService, private readonly traces: GenerationTraceService) {}

  @Get('project-creation/trace')
  creationTrace(@Param('projectId') projectId: string, @Query('expand') expand?: string) {
    return this.traces.getProjectCreationTrace(projectId, parseExpand(expand));
  }

  @Get(':taskId/trace')
  trace(@Param('projectId') projectId: string, @Param('taskId') taskId: string, @Query('expand') expand?: string) {
    return this.generation.getTrace(projectId, taskId, parseExpand(expand));
  }
}
