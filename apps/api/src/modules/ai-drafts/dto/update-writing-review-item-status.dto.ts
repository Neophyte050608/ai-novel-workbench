import type { UpdateWritingReviewItemStatusInput, WritingReviewItemStatus } from '@ai-novel/shared-types';

export class UpdateWritingReviewItemStatusDto implements UpdateWritingReviewItemStatusInput {
  status!: WritingReviewItemStatus;
}
