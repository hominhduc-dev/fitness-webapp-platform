import { describe, expect, it } from "vitest"

import { nutritionSettingsBodySchema, nutritionTargetBodySchema } from "./nutrition.schemas"

const daily = { fatG: 60, proteinG: 190, restKcal: 2041, trainingKcal: 2500 }
const phase = { ...daily, effectiveDate: "2027-01-04", kind: "phase_start", phase: "cutting", phaseLengthWeeks: 8, targetWeeklyChangePct: 0.005 }
const accepts = (body: unknown) => nutritionTargetBodySchema.safeParse(body).success

describe("nutritionTargetBodySchema", () => {
  it("asks each kind for its own fields", () => {
    expect(accepts(phase)).toBe(true)
    expect(accepts({ ...phase, phase: undefined })).toBe(false)
    expect(accepts({ ...daily, effectiveDate: "2027-01-20", kind: "adjustment" })).toBe(true)
    expect(accepts({ effectiveDate: "2027-01-20", kind: "adjustment" })).toBe(false)
    expect(accepts({ effectiveDate: "2027-01-20", kind: "end" })).toBe(true)
  })

  it("drops phase fields sent with a change, so they cannot restart the phase", () => {
    expect(nutritionTargetBodySchema.parse({ ...phase, kind: "adjustment" })).not.toHaveProperty("phase")
  })

  it("rejects dates that do not exist and calories that are not whole numbers", () => {
    expect(accepts({ ...phase, effectiveDate: "2027-02-30" })).toBe(false)
    expect(accepts({ ...phase, effectiveDate: "04/01/2027" })).toBe(false)
    expect(accepts({ ...phase, trainingKcal: 2500.5 })).toBe(false)
    expect(accepts({ ...phase, trainingKcal: "2500" })).toBe(false)
  })
})

describe("nutritionSettingsBodySchema", () => {
  const settings = {
    calorieStepKcal: 200, calorieTolerancePct: 0.1, maintenanceKcal: null, minNutritionLogsPerWeek: 5, minWeighInsPerWeek: 4,
    targetCardioMinutes: 60, targetCardioSessions: 2, targetSteps: 10000, weightTrendToleranceKg: 0.15,
  }

  it("takes a full set and rejects a tolerance typed as a percentage", () => {
    expect(nutritionSettingsBodySchema.safeParse(settings).success).toBe(true)
    expect(nutritionSettingsBodySchema.safeParse({ ...settings, calorieTolerancePct: 10 }).success).toBe(false)
    expect(nutritionSettingsBodySchema.safeParse({ ...settings, minWeighInsPerWeek: 8 }).success).toBe(false)
    expect(nutritionSettingsBodySchema.safeParse({ ...settings, maintenanceKcal: 900 }).success).toBe(false)
  })
})
