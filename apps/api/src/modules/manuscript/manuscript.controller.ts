import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ManuscriptService,
  type ManuscriptReadQuery,
  type ManuscriptReadinessQuery,
  type ManuscriptTocQuery,
} from './manuscript.service';

@Controller('projects/:projectId/manuscript')
export class ManuscriptController {
  constructor(private readonly manuscriptService: ManuscriptService) {}

  @Get('toc')
  getToc(@Param('projectId') projectId: string, @Query() query: ManuscriptTocQuery) {
    return this.manuscriptService.getToc(projectId, query);
  }

  @Get('read')
  read(@Param('projectId') projectId: string, @Query() query: ManuscriptReadQuery) {
    return this.manuscriptService.readManuscript(projectId, query);
  }

  @Get('readiness')
  getReadiness(@Param('projectId') projectId: string, @Query() query: ManuscriptReadinessQuery) {
    return this.manuscriptService.getReadiness(projectId, query);
  }
}
