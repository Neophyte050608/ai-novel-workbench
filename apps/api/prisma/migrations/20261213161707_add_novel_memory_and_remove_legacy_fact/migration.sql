/*
  Warnings:

  - You are about to drop the `Fact` table. If the table is not empty, all the data it contains will be lost.

*/
-- CreateEnum
CREATE TYPE "MemoryEntryType" AS ENUM ('fact', 'thread', 'secret');

-- CreateEnum
CREATE TYPE "MemoryEntryStatus" AS ENUM ('active', 'closed');

-- CreateEnum
CREATE TYPE "MemoryTrustState" AS ENUM ('auto', 'confirmed', 'pinned');

-- CreateEnum
CREATE TYPE "MemoryEntityRole" AS ENUM ('about', 'knows');

-- AlterEnum
ALTER TYPE "GenerationTaskType" ADD VALUE 'reviewWriting';

-- DropForeignKey
ALTER TABLE "Fact" DROP CONSTRAINT "Fact_projectId_fkey";

-- DropTable
DROP TABLE "Fact";

-- DropEnum
DROP TYPE "FactType";

-- CreateTable
CREATE TABLE "MemoryEntry" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "type" "MemoryEntryType" NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "status" "MemoryEntryStatus" NOT NULL DEFAULT 'active',
    "trustState" "MemoryTrustState" NOT NULL DEFAULT 'confirmed',
    "readerKnows" BOOLEAN,
    "importance" INTEGER NOT NULL DEFAULT 3,
    "originChapterId" TEXT,
    "originSceneId" TEXT,
    "originChapterOrder" INTEGER,
    "lastChapterId" TEXT,
    "payoffHintChapterOrder" INTEGER,
    "evidenceSummary" TEXT,
    "supersededById" TEXT,
    "sourceType" TEXT,
    "sourceId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "MemoryEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemoryEntityLink" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "memoryEntryId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "role" "MemoryEntityRole" NOT NULL DEFAULT 'about',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemoryEntityLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MemoryEntry_projectId_status_type_deletedAt_idx" ON "MemoryEntry"("projectId", "status", "type", "deletedAt");

-- CreateIndex
CREATE INDEX "MemoryEntry_projectId_originChapterId_deletedAt_idx" ON "MemoryEntry"("projectId", "originChapterId", "deletedAt");

-- CreateIndex
CREATE INDEX "MemoryEntry_projectId_originChapterOrder_deletedAt_idx" ON "MemoryEntry"("projectId", "originChapterOrder", "deletedAt");

-- CreateIndex
CREATE INDEX "MemoryEntry_projectId_trustState_deletedAt_idx" ON "MemoryEntry"("projectId", "trustState", "deletedAt");

-- CreateIndex
CREATE INDEX "MemoryEntityLink_projectId_entityType_entityId_idx" ON "MemoryEntityLink"("projectId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "MemoryEntityLink_memoryEntryId_idx" ON "MemoryEntityLink"("memoryEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "MemoryEntityLink_memoryEntryId_entityType_entityId_role_key" ON "MemoryEntityLink"("memoryEntryId", "entityType", "entityId", "role");

-- AddForeignKey
ALTER TABLE "MemoryEntry" ADD CONSTRAINT "MemoryEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemoryEntry" ADD CONSTRAINT "MemoryEntry_supersededById_fkey" FOREIGN KEY ("supersededById") REFERENCES "MemoryEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemoryEntityLink" ADD CONSTRAINT "MemoryEntityLink_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemoryEntityLink" ADD CONSTRAINT "MemoryEntityLink_memoryEntryId_fkey" FOREIGN KEY ("memoryEntryId") REFERENCES "MemoryEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
