import { BadRequestException, Body, Controller, Get, Param, Post, Query, Sse, type MessageEvent } from '@nestjs/common';
import { distinctUntilChanged, from, map, mergeAll, type Observable } from 'rxjs';
import { GenerationProgressService } from './generation-progress.service';
import { MemoryExtractionDto, MemoryExtractionService } from './memory-extraction.service';
import { GenerateWritingReviewDto, WritingReviewGenerationService } from './writing-review-generation.service';
import { GenerationService } from './generation.service';
import { ReviseProjectProfileDto } from '../ai-drafts/dto/revise-project-profile.dto';
import { ProjectProfileDraftGenerationService } from './project-profile-draft-generation.service';
import { GenerationTraceService } from './generation-trace.service';
import { GenerationAnalyticsService, parseAnalyticsDays } from './generation-analytics.service';
import { GenerateStoryEntitiesDto, StoryPreparationGenerationService } from './story-preparation-generation.service';
import {
  GenerateChapterScenesDto,
  GenerateChapterSummaryDto,
  GenerateChapterVersionDto,
  GenerateScenePlanDto,
  GenerateSceneRecapDto,
  GenerateSceneVersionDto,
  PartialEditSceneVersionDto,
  SceneWritingGenerationService,
} from './scene-writing-generation.service';
import {
  GenerateChapterPlanDto,
  GenerateChapterPlansDto,
  GenerateVolumesDto,
  PlanningGenerationService,
} from './planning-generation.service';

@Controller('projects/:projectId/ai-drafts/generation')
export class MemoryExtractionGenerationController {
  constructor(private readonly memory: MemoryExtractionService) {}

  @Post('memory-extraction')
  extract(@Param('projectId') projectId: string, @Body() dto: MemoryExtractionDto) {
    return this.memory.extract(projectId, dto);
  }

  @Post('memory-extraction/stream')
  stream(@Param('projectId') projectId: string, @Body() dto: MemoryExtractionDto) {
    return this.memory.extract(projectId, dto, true);
  }

  @Post('memory-extraction/context')
  preview(@Param('projectId') projectId: string, @Body() dto: MemoryExtractionDto) {
    return this.memory.preview(projectId, dto);
  }
}

@Controller('projects/:projectId/ai-drafts/generation')
export class WritingReviewGenerationController {
  constructor(private readonly writingReview: WritingReviewGenerationService) {}

  @Post('writing-review')
  review(@Param('projectId') projectId: string, @Body() dto: GenerateWritingReviewDto) {
    return this.writingReview.review(projectId, dto);
  }

  @Post('writing-review/stream')
  stream(@Param('projectId') projectId: string, @Body() dto: GenerateWritingReviewDto) {
    return this.writingReview.review(projectId, dto, true);
  }

  @Post('writing-review/context')
  preview(@Param('projectId') projectId: string, @Body() dto: GenerateWritingReviewDto) {
    return this.writingReview.preview(projectId, dto);
  }
}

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

  @Post('projects/:projectId/ai-drafts/generation/project-profile/stream')
  startRevise(@Param('projectId') projectId: string, @Body() dto: ReviseProjectProfileDto) {
    return this.profiles.createProjectProfileDraft(projectId, dto, true);
  }

  @Post('projects/:projectId/ai-drafts/generation/project-profile/context')
  previewRevise(@Param('projectId') projectId: string, @Body() dto: ReviseProjectProfileDto) {
    return this.profiles.previewProjectProfileDraft(projectId, dto);
  }
}

@Controller('generation-tasks')
export class GenerationController {
  constructor(private readonly generation: GenerationService, private readonly traces: GenerationTraceService) {}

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

@Controller('projects/:projectId/ai-drafts/generation')
export class PlanningGenerationController {
  constructor(private readonly planning: PlanningGenerationService) {}

  @Post('volumes')
  generateVolumes(@Param('projectId') projectId: string, @Body() dto: GenerateVolumesDto) {
    return this.planning.generateVolumes(projectId, dto);
  }

  @Post('volumes/stream')
  startVolumes(@Param('projectId') projectId: string, @Body() dto: GenerateVolumesDto) {
    return this.planning.generateVolumes(projectId, dto, true);
  }

  @Post('volumes/context')
  previewVolumes(@Param('projectId') projectId: string, @Body() dto: GenerateVolumesDto) {
    return this.planning.previewVolumes(projectId, dto);
  }

  @Post('chapter-plans')
  generateChapterPlans(@Param('projectId') projectId: string, @Body() dto: GenerateChapterPlansDto) {
    return this.planning.generateChapterPlans(projectId, dto);
  }

  @Post('chapter-plans/stream')
  startChapterPlans(@Param('projectId') projectId: string, @Body() dto: GenerateChapterPlansDto) {
    return this.planning.generateChapterPlans(projectId, dto, true);
  }

  @Post('chapter-plans/context')
  previewChapterPlans(@Param('projectId') projectId: string, @Body() dto: GenerateChapterPlansDto) {
    return this.planning.previewChapterPlans(projectId, dto);
  }

  @Post('chapter-plan')
  generateChapterPlan(@Param('projectId') projectId: string, @Body() dto: GenerateChapterPlanDto) {
    return this.planning.generateChapterPlan(projectId, dto);
  }

  @Post('chapter-plan/stream')
  startChapterPlan(@Param('projectId') projectId: string, @Body() dto: GenerateChapterPlanDto) {
    return this.planning.generateChapterPlan(projectId, dto, true);
  }

  @Post('chapter-plan/context')
  previewChapterPlan(@Param('projectId') projectId: string, @Body() dto: GenerateChapterPlanDto) {
    return this.planning.previewChapterPlan(projectId, dto);
  }
}

@Controller('projects/:projectId/ai-drafts/generation')
export class SceneWritingGenerationController {
  constructor(private readonly sceneWriting: SceneWritingGenerationService) {}

  @Post('scene-version/partial-edit')
  partialEditSceneVersion(@Param('projectId') projectId: string, @Body() dto: PartialEditSceneVersionDto) {
    return this.sceneWriting.partialEditSceneVersion(projectId, dto);
  }

  @Post('scene-version/partial-edit/stream')
  startPartialEditSceneVersion(@Param('projectId') projectId: string, @Body() dto: PartialEditSceneVersionDto) {
    return this.sceneWriting.partialEditSceneVersion(projectId, dto, true);
  }

  @Post('scene-version/partial-edit/context')
  previewPartialEditSceneVersion(@Param('projectId') projectId: string, @Body() dto: PartialEditSceneVersionDto) {
    return this.sceneWriting.previewPartialEditSceneVersion(projectId, dto);
  }

  @Post('chapter-scenes')
  generateChapterScenes(@Param('projectId') projectId: string, @Body() dto: GenerateChapterScenesDto) {
    return this.sceneWriting.generateChapterScenes(projectId, dto);
  }

  @Post('chapter-scenes/stream')
  startChapterScenes(@Param('projectId') projectId: string, @Body() dto: GenerateChapterScenesDto) {
    return this.sceneWriting.generateChapterScenes(projectId, dto, true);
  }

  @Post('chapter-scenes/context')
  previewChapterScenes(@Param('projectId') projectId: string, @Body() dto: GenerateChapterScenesDto) {
    return this.sceneWriting.previewChapterScenes(projectId, dto);
  }

  @Post('scene-plan')
  generateScenePlan(@Param('projectId') projectId: string, @Body() dto: GenerateScenePlanDto) {
    return this.sceneWriting.generateScenePlan(projectId, dto);
  }

  @Post('scene-plan/stream')
  startScenePlan(@Param('projectId') projectId: string, @Body() dto: GenerateScenePlanDto) {
    return this.sceneWriting.generateScenePlan(projectId, dto, true);
  }

  @Post('scene-plan/context')
  previewScenePlan(@Param('projectId') projectId: string, @Body() dto: GenerateScenePlanDto) {
    return this.sceneWriting.previewScenePlan(projectId, dto);
  }

  @Post('scene-version')
  generateSceneVersion(@Param('projectId') projectId: string, @Body() dto: GenerateSceneVersionDto) {
    return this.sceneWriting.generateSceneVersion(projectId, dto);
  }

  @Post('scene-version/stream')
  startSceneVersion(@Param('projectId') projectId: string, @Body() dto: GenerateSceneVersionDto) {
    return this.sceneWriting.generateSceneVersion(projectId, dto, true);
  }

  @Post('scene-version/context')
  previewSceneVersion(@Param('projectId') projectId: string, @Body() dto: GenerateSceneVersionDto) {
    return this.sceneWriting.previewSceneVersion(projectId, dto);
  }

  @Post('scene-recap')
  generateSceneRecap(@Param('projectId') projectId: string, @Body() dto: GenerateSceneRecapDto) {
    return this.sceneWriting.generateSceneRecap(projectId, dto);
  }

  @Post('scene-recap/stream')
  startSceneRecap(@Param('projectId') projectId: string, @Body() dto: GenerateSceneRecapDto) {
    return this.sceneWriting.generateSceneRecap(projectId, dto, true);
  }

  @Post('scene-recap/context')
  previewSceneRecap(@Param('projectId') projectId: string, @Body() dto: GenerateSceneRecapDto) {
    return this.sceneWriting.previewSceneRecap(projectId, dto);
  }

  @Post('chapter-version')
  generateChapterVersion(@Param('projectId') projectId: string, @Body() dto: GenerateChapterVersionDto) {
    return this.sceneWriting.generateChapterVersion(projectId, dto);
  }

  @Post('chapter-version/stream')
  startChapterVersion(@Param('projectId') projectId: string, @Body() dto: GenerateChapterVersionDto) {
    return this.sceneWriting.generateChapterVersion(projectId, dto, true);
  }

  @Post('chapter-version/context')
  previewChapterVersion(@Param('projectId') projectId: string, @Body() dto: GenerateChapterVersionDto) {
    return this.sceneWriting.previewChapterVersion(projectId, dto);
  }

  @Post('chapter-summary')
  generateChapterSummary(@Param('projectId') projectId: string, @Body() dto: GenerateChapterSummaryDto) {
    return this.sceneWriting.generateChapterSummary(projectId, dto);
  }

  @Post('chapter-summary/stream')
  startChapterSummary(@Param('projectId') projectId: string, @Body() dto: GenerateChapterSummaryDto) {
    return this.sceneWriting.generateChapterSummary(projectId, dto, true);
  }

  @Post('chapter-summary/context')
  previewChapterSummary(@Param('projectId') projectId: string, @Body() dto: GenerateChapterSummaryDto) {
    return this.sceneWriting.previewChapterSummary(projectId, dto);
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
    return from(this.progress.stream(projectId, taskId)).pipe(
      mergeAll(),
      distinctUntilChanged((a, b) => a.sequence === b.sequence && a.status === b.status),
      map((state) => ({ type: 'progress', id: String(state.sequence), data: state })),
    );
  }
}

function parseExpand(value?: string) {
  if (value !== undefined && !['true', 'false'].includes(value)) throw new BadRequestException('expand must be true or false');
  return value === 'true';
}

@Controller('projects/:projectId/generation-tasks')
export class GenerationTraceController {
  constructor(
    private readonly generation: GenerationService,
    private readonly traces: GenerationTraceService,
    private readonly analytics?: GenerationAnalyticsService,
  ) {}

  @Get('analytics')
  getAnalytics(@Param('projectId') projectId: string, @Query('days') days?: string) {
    if (!this.analytics) {
      throw new BadRequestException('GenerationAnalyticsService is not configured');
    }
    return this.analytics.getProjectAnalytics(projectId, { days: parseAnalyticsDays(days) });
  }

  @Get('project-creation/trace')
  creationTrace(@Param('projectId') projectId: string, @Query('expand') expand?: string) {
    return this.traces.getProjectCreationTrace(projectId, parseExpand(expand));
  }

  @Get(':taskId/trace')
  trace(@Param('projectId') projectId: string, @Param('taskId') taskId: string, @Query('expand') expand?: string) {
    return this.generation.getTrace(projectId, taskId, parseExpand(expand));
  }
}
