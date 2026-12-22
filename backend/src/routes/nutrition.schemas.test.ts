import { describe, expect, it } from "vitest"

import {
  coachDayTypeBodySchema,
  coachTrackingDayParamsSchema,
  dayTrackingBodySchema,
  nutritionSettingsBodySchema,
  nutritionTargetBodySchema,
  nutritionWeekNoteBodySchema,
  nutritionWeeksQuerySchema,
} from "./nutrition.schemas"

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

describe("one day's tracking", () => {
  it("takes any part of the day and tells clearing apart from leaving out", () => {
    expect(dayTrackingBodySchema.parse({ steps: null })).toEqual({ steps: null })
    expect(dayTrackingBodySchema.parse({ cardio: { minutes: 30 } })).toEqual({ cardio: { minutes: 30 } })
    expect(dayTrackingBodySchema.parse({ dayType: "rest" })).toEqual({ dayType: "rest" })
  })

  it.each([
    [{}],
    [{ unknown: 1 }],
    [{ dayType: null }],
    [{ dayType: "off" }],
    [{ steps: -1 }],
    [{ steps: 12.5 }],
    [{ steps: 100001 }],
    [{ cardio: { minutes: 0 } }],
    [{ cardio: { minutes: 601 } }],
    [{ cardio: { intensity: "low" } }],
    [{ cardio: { intensity: "extreme", minutes: 10 } }],
  ])("refuses %j", (body) => {
    expect(dayTrackingBodySchema.safeParse(body).success).toBe(false)
  })

  it("lets a coach send the day type and nothing else", () => {
    expect(coachDayTypeBodySchema.parse({ dayType: "training", steps: 5 })).toEqual({ dayType: "training" })
    expect(coachTrackingDayParamsSchema.safeParse({ date: "2027-02-30", traineeId: "00000000-0000-4000-8000-000000000002" }).success).toBe(false)
  })
})

describe("nutritionWeeksQuerySchema", () => {
  const accepts = (from: string, to: string) => nutritionWeeksQuerySchema.safeParse({ from, to }).success

  it("takes up to a year of weeks named by their Mondays", () => {
    expect(accepts("2027-01-04", "2027-01-04")).toBe(true)
    expect(accepts("2027-01-04", "2027-12-27")).toBe(true)
    expect(accepts("2027-01-04", "2028-01-03")).toBe(false)
    expect(accepts("2027-01-11", "2027-01-04")).toBe(false)
  })

  it("refuses other days and text that is no date, without throwing", () => {
    expect(accepts("2027-01-05", "2027-01-11")).toBe(false)
    expect(accepts("2027-01-04", "soon")).toBe(false)
  })
})

describe("nutritionWeekNoteBodySchema", () => {
  it("trims, so a note of spaces clears the week", () => {
    expect(nutritionWeekNoteBodySchema.parse({ body: "  " })).toEqual({ body: "" })
    expect(nutritionWeekNoteBodySchema.safeParse({ body: "x".repeat(2001) }).success).toBe(false)
  })
})
