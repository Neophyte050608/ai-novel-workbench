export class ApplyAiDraftDto {
  activate?: boolean;
  endpointMap?: Record<string, string>;
  existingCharacterId?: string;
  selectedIndexes?: number[];
  allowPinnedOverride?: boolean;
}
