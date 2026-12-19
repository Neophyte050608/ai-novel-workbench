import { BaseGenerationInputDto } from '../generation.types';

export class GenerateWritingReviewDto extends BaseGenerationInputDto {
  chapterId!: string;
  sceneId?: string;
  excludedMemoryIds?: string[];
  targetWordCount?: number;
}
