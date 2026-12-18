-- Coach-set nutrition targets with effective dates, plus what the daily and
-- weekly tracking needs that no existing table holds. Additive: without rows in
-- these tables every trainee keeps using the goals on "User".
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- CreateEnum
CREATE TYPE "NutritionPhase" AS ENUM ('cutting', 'bulking', 'maintenance');

-- CreateEnum
CREATE TYPE "NutritionTargetKind" AS ENUM ('phase_start', 'adjustment', 'end');

-- CreateEnum
CREATE TYPE "DayType" AS ENUM ('training', 'rest');

-- CreateEnum
CREATE TYPE "DayTypeSource" AS ENUM ('schedule', 'manual');

-- CreateEnum
CREATE TYPE "CardioIntensity" AS ENUM ('low', 'moderate', 'high');

-- CreateTable
CREATE TABLE "NutritionTarget" (
    "id" UUID NOT NULL,
    "traineeId" UUID NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "kind" "NutritionTargetKind" NOT NULL,
    "trainingKcal" INTEGER,
    "restKcal" INTEGER,
    "proteinG" INTEGER,
    "fatG" INTEGER,
    "phase" "NutritionPhase",
    "targetWeeklyChangePct" DOUBLE PRECISION,
    "phaseLengthWeeks" INTEGER,
    "reason" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NutritionTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyTrackingEntry" (
    "id" UUID NOT NULL,
    "traineeId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "dayType" "DayType",
    "dayTypeSource" "DayTypeSource",
    "steps" INTEGER,
    "cardioMinutes" INTEGER,
    "cardioIntensity" "CardioIntensity",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyTrackingEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NutritionSettings" (
    "traineeId" UUID NOT NULL,
    "maintenanceKcal" INTEGER,
    "minWeighInsPerWeek" INTEGER NOT NULL DEFAULT 4,
    "minNutritionLogsPerWeek" INTEGER NOT NULL DEFAULT 5,
    "calorieTolerancePct" DOUBLE PRECISION NOT NULL DEFAULT 0.1,
    "weightTrendToleranceKg" DOUBLE PRECISION NOT NULL DEFAULT 0.15,
    "calorieStepKcal" INTEGER NOT NULL DEFAULT 200,
    "targetSteps" INTEGER NOT NULL DEFAULT 10000,
    "targetCardioSessions" INTEGER NOT NULL DEFAULT 2,
    "targetCardioMinutes" INTEGER NOT NULL DEFAULT 60,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NutritionSettings_pkey" PRIMARY KEY ("traineeId")
);

-- CreateTable
CREATE TABLE "WeeklyNutritionNote" (
    "traineeId" UUID NOT NULL,
    "weekStart" DATE NOT NULL,
    "coachId" UUID,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeeklyNutritionNote_pkey" PRIMARY KEY ("traineeId","weekStart")
);

-- CreateIndex
CREATE INDEX "NutritionTarget_createdById_idx" ON "NutritionTarget"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "NutritionTarget_traineeId_effectiveDate_key" ON "NutritionTarget"("traineeId", "effectiveDate");

-- CreateIndex
CREATE UNIQUE INDEX "DailyTrackingEntry_traineeId_date_key" ON "DailyTrackingEntry"("traineeId", "date");

-- CreateIndex
CREATE INDEX "WeeklyNutritionNote_coachId_idx" ON "WeeklyNutritionNote"("coachId");

-- AddForeignKey
ALTER TABLE "NutritionTarget" ADD CONSTRAINT "NutritionTarget_traineeId_fkey" FOREIGN KEY ("traineeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NutritionTarget" ADD CONSTRAINT "NutritionTarget_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyTrackingEntry" ADD CONSTRAINT "DailyTrackingEntry_traineeId_fkey" FOREIGN KEY ("traineeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NutritionSettings" ADD CONSTRAINT "NutritionSettings_traineeId_fkey" FOREIGN KEY ("traineeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyNutritionNote" ADD CONSTRAINT "WeeklyNutritionNote_traineeId_fkey" FOREIGN KEY ("traineeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyNutritionNote" ADD CONSTRAINT "WeeklyNutritionNote_coachId_fkey" FOREIGN KEY ("coachId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Each kind carries exactly the numbers it needs, so a day can never resolve to
-- a target with holes in it. The API rejects these first, with a readable message.
ALTER TABLE "NutritionTarget" ADD CONSTRAINT "NutritionTarget_shape_check" CHECK (
  CASE "kind"
    WHEN 'end' THEN num_nonnulls("trainingKcal", "restKcal", "proteinG", "fatG", "phase", "targetWeeklyChangePct", "phaseLengthWeeks") = 0
    WHEN 'adjustment' THEN num_nonnulls("trainingKcal", "restKcal", "proteinG", "fatG") = 4
      AND num_nonnulls("phase", "targetWeeklyChangePct", "phaseLengthWeeks") = 0
    ELSE num_nonnulls("trainingKcal", "restKcal", "proteinG", "fatG", "phase", "targetWeeklyChangePct", "phaseLengthWeeks") = 7
  END
);

-- No Data API policies: only the privileged Prisma backend reads or writes these.
DO $$
DECLARE
  table_name TEXT;
  role_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['NutritionTarget', 'DailyTrackingEntry', 'NutritionSettings', 'WeeklyNutritionNote'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC', table_name);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON %I FROM %I', table_name, role_name);
      END IF;
    END LOOP;
  END LOOP;
END $$;

COMMIT;

-- DOWN (manual):
--   DROP TABLE IF EXISTS "WeeklyNutritionNote";
--   DROP TABLE IF EXISTS "NutritionSettings";
--   DROP TABLE IF EXISTS "DailyTrackingEntry";
--   DROP TABLE IF EXISTS "NutritionTarget";
--   DROP TYPE IF EXISTS "CardioIntensity";
--   DROP TYPE IF EXISTS "DayTypeSource";
--   DROP TYPE IF EXISTS "DayType";
--   DROP TYPE IF EXISTS "NutritionTargetKind";
--   DROP TYPE IF EXISTS "NutritionPhase";
