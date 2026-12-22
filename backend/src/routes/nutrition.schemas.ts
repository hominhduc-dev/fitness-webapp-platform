import { CardioIntensity, DayType, NutritionPhase } from "@prisma/client"
import { z } from "zod"

import { isMonday, weekIndexOf } from "../domain/calendar-day"
import { MIN_SAFE_DAILY_CALORIES } from "../lib/nutrition/safety"
import { coachNoteTraineeParamsSchema } from "./coach.schemas"

export const nutritionTargetParamsSchema = coachNoteTraineeParamsSchema.extend({
  targetId: z.uuid("targetId không hợp lệ."),
})

export const trackingDayParamsSchema = z.object({ date: z.iso.date("Ngày phải có dạng YYYY-MM-DD.") })
export const coachTrackingDayParamsSchema = coachNoteTraineeParamsSchema.extend(trackingDayParamsSchema.shape)

const monday = z.iso.date("Ngày phải có dạng YYYY-MM-DD.").refine(isMonday, "Tuần phải bắt đầu vào thứ Hai.")
const MAX_WEEKS = 52

/** First and last week to load, each named by its Monday. */
export const nutritionWeeksQuerySchema = z
  .object({ from: monday, to: monday })
  .refine(({ from, to }) => from <= to, "Tuần bắt đầu phải trước tuần kết thúc.")
  .refine(({ from, to }) => weekIndexOf(to, from) < MAX_WEEKS, `Chỉ xem được tối đa ${MAX_WEEKS} tuần mỗi lần.`)

export const nutritionWeekParamsSchema = coachNoteTraineeParamsSchema.extend({ weekStart: monday })
/** A blank note clears the week's note. */
export const nutritionWeekNoteBodySchema = z.object({ body: z.string().trim().max(2000, "Ghi chú tối đa 2000 ký tự.") })

const dayType = z.enum(DayType, "Loại ngày không hợp lệ.")
export const coachDayTypeBodySchema = z.object({ dayType })

/** A field left out keeps its value; null clears it. */
export const dayTrackingBodySchema = z
  .object({
    cardio: z
      .object({
        intensity: z.enum(CardioIntensity, "Cường độ không hợp lệ.").nullish(),
        minutes: z.number().int("Số phút cardio phải là số nguyên.").min(1, "Cardio phải từ 1 phút.").max(600, "Cardio tối đa 600 phút mỗi ngày."),
      })
      .nullish(),
    dayType: dayType.optional(),
    steps: z.number().int("Số bước phải là số nguyên.").min(0, "Số bước không được âm.").max(100000, "Số bước tối đa 100.000 mỗi ngày.").nullish(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), "Chưa có thông tin nào để lưu.")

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
