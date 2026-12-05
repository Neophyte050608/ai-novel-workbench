ALTER TABLE "Character" ADD COLUMN "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "roleType" TEXT,
  ADD COLUMN "fieldStatus" JSONB;
ALTER TABLE "Location" ADD COLUMN "fieldStatus" JSONB;
ALTER TABLE "Relationship" ADD COLUMN "label" TEXT;
