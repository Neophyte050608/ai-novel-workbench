import { Controller, Get, Param, Query } from '@nestjs/common';
import { SearchService, type ProjectSearchQuery } from './search.service';

@Controller('projects/:projectId/search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get('')
  search(@Param('projectId') projectId: string, @Query() query: ProjectSearchQuery) {
    return this.searchService.search(projectId, query);
  }
}
