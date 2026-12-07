-- User-defined deliverables: name + immutable format + tab position, per-version upload note.

-- CreateEnum
CREATE TYPE "Format" AS ENUM ('TEXT', 'HTML', 'VIDEO');

-- AlterTable (defaults only so the backfill below can run on non-empty databases)
ALTER TABLE "Deliverable" ADD COLUMN "name" TEXT NOT NULL DEFAULT 'Unnamed';
ALTER TABLE "Deliverable" ADD COLUMN "format" "Format" NOT NULL DEFAULT 'TEXT';
ALTER TABLE "Deliverable" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Version" ADD COLUMN "note" TEXT;

-- Backfill from the old kind column
UPDATE "Deliverable" SET
  "name" = CASE "kind"::text WHEN 'OUTLINE' THEN 'Outline' WHEN 'SCRIPT' THEN 'Script' ELSE 'Video' END,
  "format" = CASE "kind"::text
    WHEN 'OUTLINE' THEN 'TEXT'::"Format"
    WHEN 'SCRIPT' THEN 'HTML'::"Format"
    ELSE 'VIDEO'::"Format" END,
  "position" = CASE "kind"::text WHEN 'OUTLINE' THEN 0 WHEN 'SCRIPT' THEN 1 ELSE 2 END;

-- Drop the temporary defaults
ALTER TABLE "Deliverable" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "Deliverable" ALTER COLUMN "format" DROP DEFAULT;
ALTER TABLE "Deliverable" ALTER COLUMN "position" DROP DEFAULT;

-- Replace the one-per-kind constraint with one-per-name
DROP INDEX "Deliverable_projectId_kind_key";
ALTER TABLE "Deliverable" DROP COLUMN "kind";
CREATE UNIQUE INDEX "Deliverable_projectId_name_key" ON "Deliverable"("projectId", "name");

-- DropEnum
DROP TYPE "Kind";
