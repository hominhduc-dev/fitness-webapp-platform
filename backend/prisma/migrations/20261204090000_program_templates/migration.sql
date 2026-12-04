-- Starter templates: an admin publishes a program as a template, sorted by its
-- existing difficulty (beginner / intermediate / advanced). A trainee adopting
-- one gets a clone that remembers where it came from.

-- AlterTable
ALTER TABLE "Program" ADD COLUMN "isTemplate" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Program" ADD COLUMN "templateSourceId" UUID;

-- CreateIndex
CREATE INDEX "Program_isTemplate_difficulty_idx" ON "Program"("isTemplate", "difficulty");

-- CreateIndex
CREATE INDEX "Program_templateSourceId_idx" ON "Program"("templateSourceId");

-- AddForeignKey
ALTER TABLE "Program" ADD CONSTRAINT "Program_templateSourceId_fkey"
  FOREIGN KEY ("templateSourceId") REFERENCES "Program"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- DOWN (manual):
--   ALTER TABLE "Program" DROP CONSTRAINT "Program_templateSourceId_fkey";
--   DROP INDEX "Program_templateSourceId_idx";
--   DROP INDEX "Program_isTemplate_difficulty_idx";
--   ALTER TABLE "Program" DROP COLUMN "templateSourceId";
--   ALTER TABLE "Program" DROP COLUMN "isTemplate";
