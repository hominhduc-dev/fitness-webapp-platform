import { describe, expect, it } from "vitest"

import { carbsFor, mondayOf, suggestDailyKcal } from "./nutrition-plan"

// The same figures as backend/src/domain/nutrition-tracking.test.ts, from the coach's workbook.
describe("suggestDailyKcal", () => {
  const input = { maintenanceKcal: 2500, phase: "cutting" as const, weeklyChangePercent: 0.5, weightKg: 83.76 }

  it("takes calories off for a cut, adds them for a bulk and leaves maintenance alone", () => {
    expect(suggestDailyKcal(input)).toBe(2500 - 461)
    expect(suggestDailyKcal({ ...input, phase: "bulking" })).toBe(2500 + 461)
    expect(suggestDailyKcal({ ...input, phase: "maintenance" })).toBe(2500)
  })
})

it("leaves the carbs that protein and fat do not cover", () => {
  expect(carbsFor(2500, { fatG: 60, proteinG: 190 })).toBe(300)
  expect(carbsFor(2041, { fatG: 60, proteinG: 190 })).toBe(185.25)
})

it("finds the Monday of a week, Sunday included", () => {
  expect(["2027-01-04", "2027-01-07", "2027-01-10"].map(mondayOf)).toEqual(["2027-01-04", "2027-01-04", "2027-01-04"])
})
