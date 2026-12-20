import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { ManuscriptModule } from '../manuscript/manuscript.module';
import { RelationshipsModule } from '../relationships/relationships.module';
import { SearchModule } from '../search/search.module';
import { ToolLoopRunnerService } from './tool-loop-runner.service';
import { ToolRegistryService } from './tool-registry.service';
import { AssetQueryHelper } from './tools/asset-query.helper';
import { CheckContinuityRulesTool } from './tools/check-continuity-rules.tool';
import { GetAssetProfileTool } from './tools/get-asset-profile.tool';
import { GetEntityNetworkTool } from './tools/get-entity-network.tool';
import { GetProjectBibleTool } from './tools/get-project-bible.tool';
import { ListAssetsIndexTool } from './tools/list-assets-index.tool';
import { QueryMemoriesTool } from './tools/query-memories.tool';
import { ReadStoryExcerptTool } from './tools/read-story-excerpt.tool';
import { SearchStoryTool } from './tools/search-story.tool';

@Module({
  imports: [PrismaModule, ManuscriptModule, SearchModule, RelationshipsModule],
  providers: [
    AssetQueryHelper,
    GetProjectBibleTool,
    ListAssetsIndexTool,
    GetAssetProfileTool,
    GetEntityNetworkTool,
    SearchStoryTool,
    ReadStoryExcerptTool,
    QueryMemoriesTool,
    CheckContinuityRulesTool,
    ToolRegistryService,
    ToolLoopRunnerService,
  ],
  exports: [ToolRegistryService, ToolLoopRunnerService],
})
export class AiToolsModule {}
