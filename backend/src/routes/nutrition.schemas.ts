import { NutritionPhase } from "@prisma/client"
import { z } from "zod"

import { MIN_SAFE_DAILY_CALORIES } from "../lib/nutrition/safety"
import { coachNoteTraineeParamsSchema } from "./coach.schemas"

export const nutritionTargetParamsSchema = coachNoteTraineeParamsSchema.extend({
  targetId: z.uuid("targetId không hợp lệ."),
})

const effectiveDate = z.iso.date("Ngày phải có dạng YYYY-MM-DD.")
const reason = z.string().trim().max(500, "Lý do tối đa 500 ký tự.").optional()

/** Upper bounds only catch typos; what is safe or consistent is checked in the service. */
const dailyTargets = {
  fatG: z.number().int().min(0).max(1000),
  proteinG: z.number().int().min(0).max(1000),
  restKcal: z.number().int().min(0).max(10000),
  trainingKcal: z.number().int().min(0).max(10000),
}

export const nutritionTargetBodySchema = z.discriminatedUnion("kind", [
  z.object({
    ...dailyTargets,
    effectiveDate,
    kind: z.literal("phase_start"),
    phase: z.enum(NutritionPhase, "Loại giai đoạn không hợp lệ."),
    phaseLengthWeeks: z.number().int().min(1).max(104),
    reason,
    /** A fraction: 0.005 is 0.5% of body weight a week. */
    targetWeeklyChangePct: z.number().min(0),
  }),
  z.object({ ...dailyTargets, effectiveDate, kind: z.literal("adjustment"), reason }),
  z.object({ effectiveDate, kind: z.literal("end"), reason }),
])

export const nutritionSettingsBodySchema = z.object({
  calorieStepKcal: z.number().int().min(50).max(1000),
  calorieTolerancePct: z.number().min(0.01).max(0.5),
  maintenanceKcal: z.number().int().min(MIN_SAFE_DAILY_CALORIES).max(10000).nullable(),
  minNutritionLogsPerWeek: z.number().int().min(1).max(7),
  minWeighInsPerWeek: z.number().int().min(1).max(7),
  targetCardioMinutes: z.number().int().min(0).max(3000),
  targetCardioSessions: z.number().int().min(0).max(21),
  targetSteps: z.number().int().min(0).max(100000),
  weightTrendToleranceKg: z.number().min(0.01).max(2),
})
