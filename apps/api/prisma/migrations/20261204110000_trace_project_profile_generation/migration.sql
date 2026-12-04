-- AlterEnum
ALTER TYPE "GenerationTaskType" ADD VALUE 'generateProjectProfile';

-- AlterTable
ALTER TABLE "ContextSnapshot" ALTER COLUMN "projectId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "GeneratedDraft" ALTER COLUMN "projectId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "GenerationTask" ALTER COLUMN "projectId" DROP NOT NULL;
