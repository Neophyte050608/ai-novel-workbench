-- CreateIndex
CREATE INDEX "Ability_projectId_deletedAt_canonStatus_importance_idx" ON "Ability"("projectId", "deletedAt", "canonStatus", "importance");

-- CreateIndex
CREATE INDEX "ChapterSummary_projectId_chapterId_canonStatus_createdAt_idx" ON "ChapterSummary"("projectId", "chapterId", "canonStatus", "createdAt");

-- CreateIndex
CREATE INDEX "Character_projectId_deletedAt_canonStatus_importance_idx" ON "Character"("projectId", "deletedAt", "canonStatus", "importance");

-- CreateIndex
CREATE INDEX "Faction_projectId_deletedAt_canonStatus_importance_idx" ON "Faction"("projectId", "deletedAt", "canonStatus", "importance");

-- CreateIndex
CREATE INDEX "Location_projectId_deletedAt_canonStatus_importance_idx" ON "Location"("projectId", "deletedAt", "canonStatus", "importance");

-- CreateIndex
CREATE INDEX "Species_projectId_deletedAt_canonStatus_importance_idx" ON "Species"("projectId", "deletedAt", "canonStatus", "importance");

-- CreateIndex
CREATE INDEX "StoryItem_projectId_deletedAt_canonStatus_importance_idx" ON "StoryItem"("projectId", "deletedAt", "canonStatus", "importance");

-- CreateIndex
CREATE INDEX "WorldItem_projectId_deletedAt_canonStatus_importance_idx" ON "WorldItem"("projectId", "deletedAt", "canonStatus", "importance");

-- CreateIndex
CREATE INDEX "WorldRule_projectId_deletedAt_canonStatus_importance_idx" ON "WorldRule"("projectId", "deletedAt", "canonStatus", "importance");
