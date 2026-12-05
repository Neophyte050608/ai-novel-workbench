import { BadRequestException, Body, Controller, Get, Param, Post, Query, Sse, type MessageEvent } from '@nestjs/common';
import { concatMap, distinctUntilChanged, interval, startWith, takeWhile, type Observable } from 'rxjs';
import { GenerationProgressService } from './generation-progress.service';
import { GenerationService } from './generation.service';
import { ReviseProjectProfileDto } from '../ai-drafts/dto/revise-project-profile.dto';
import { ProjectProfileDraftGenerationService } from './project-profile-draft-generation.service';
import { GenerationTraceService } from './generation-trace.service';
import { GenerateStoryEntitiesDto, StoryPreparationGenerationService } from './story-preparation-generation.service';

@Controller()
export class ProjectProfileGenerationController {
  constructor(private readonly profiles: ProjectProfileDraftGenerationService) {}

  @Post('ai-drafts/generation/project-profile')
  createCandidate(@Body() dto: Parameters<ProjectProfileDraftGenerationService['createNewProjectProfileCandidate']>[0]) {
    return this.profiles.createNewProjectProfileCandidate(dto);
  }

  @Post('ai-drafts/generation/project-profile/stream')
  startCandidate(@Body() dto: Parameters<ProjectProfileDraftGenerationService['createNewProjectProfileCandidate']>[0]) {
    return this.profiles.createNewProjectProfileCandidate(dto, true);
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

@Controller('projects/:projectId/ai-drafts/generation')
export class StoryPreparationGenerationController {
  constructor(private readonly storyPreparation: StoryPreparationGenerationService) {}

  @Post('story-entities')
  generate(@Param('projectId') projectId: string, @Body() dto: GenerateStoryEntitiesDto) {
    return this.storyPreparation.generate(projectId, dto);
  }

  @Post('story-entities/stream')
  start(@Param('projectId') projectId: string, @Body() dto: GenerateStoryEntitiesDto) {
    return this.storyPreparation.generate(projectId, dto, true);
  }

  @Post('story-entities/context')
  preview(@Param('projectId') projectId: string, @Body() dto: GenerateStoryEntitiesDto) {
    return this.storyPreparation.preview(projectId, dto);
  }
}

@Controller()
export class GenerationProgressController {
  constructor(private readonly progress: GenerationProgressService) {}

  @Get('generation-tasks/:taskId/progress')
  globalProgress(@Param('taskId') taskId: string) { return this.progress.get(null, taskId); }

  @Get('projects/:projectId/generation-tasks/:taskId/progress')
  projectProgress(@Param('projectId') projectId: string, @Param('taskId') taskId: string) { return this.progress.get(projectId, taskId); }

  @Post('generation-tasks/:taskId/cancel')
  cancelGlobal(@Param('taskId') taskId: string) { return this.progress.cancel(null, taskId); }

  @Post('projects/:projectId/generation-tasks/:taskId/cancel')
  cancelProject(@Param('projectId') projectId: string, @Param('taskId') taskId: string) { return this.progress.cancel(projectId, taskId); }

  @Sse('generation-tasks/:taskId/events')
  globalEvents(@Param('taskId') taskId: string) { return this.events(null, taskId); }

  @Sse('projects/:projectId/generation-tasks/:taskId/events')
  projectEvents(@Param('projectId') projectId: string, @Param('taskId') taskId: string) { return this.events(projectId, taskId); }

  private events(projectId: string | null, taskId: string): Observable<MessageEvent> {
    return interval(200).pipe(
      startWith(0),
      concatMap(() => this.progress.get(projectId, taskId)),
      distinctUntilChanged((a, b) => a.sequence === b.sequence),
      takeWhile((state) => !['succeeded', 'failed', 'canceled'].includes(state.status), true),
      concatMap(async (state) => ({ type: 'progress', id: String(state.sequence), data: state })),
    );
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
