-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LLMProviderType" ADD VALUE 'openai_compatible';
ALTER TYPE "LLMProviderType" ADD VALUE 'anthropic';
ALTER TYPE "LLMProviderType" ADD VALUE 'gemini';
