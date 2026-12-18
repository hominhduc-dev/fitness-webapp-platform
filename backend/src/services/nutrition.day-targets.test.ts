import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ groupBy: vi.fn(), range: vi.fn() }))

vi.mock("../lib/prisma", () => ({ prisma: { meal: { groupBy: mocks.groupBy } } }))
vi.mock("./nutrition-targets.service", () => ({ getNutritionTargetsForDay: vi.fn(), getNutritionTargetsForRange: mocks.range }))

import { listNutritionWeekForUser, type NutritionOwner } from "./nutrition.service"

const target = (calories: number, dayType: "rest" | "training") => ({ calories, carbs: 0, dayType, fat: 0, protein: 0, source: "coach" })

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2027-01-06T05:00:00Z"), toFake: ["Date"] })
  mocks.groupBy.mockResolvedValue([{ _sum: { calories: 1800 }, loggedDate: new Date("2027-01-05T00:00:00Z") }])
  // Training on even dates, rest on odd ones.
  mocks.range.mockImplementation(async (_owner: unknown, from: string) =>
    new Map(Array.from({ length: 7 }, (_, index) => {
      const date = new Date(Date.parse(from) + index * 86_400_000)
      return [date.toISOString().slice(0, 10), date.getUTCDate() % 2 === 0 ? target(2500, "training") : target(2041, "rest")]
    })))
})
afterEach(() => vi.useRealTimers())

describe("listNutritionWeekForUser", () => {
  const owner = { id: "trainee-1" } as NutritionOwner

  it("gives each day its own target next to what was eaten", async () => {
    const week = await listNutritionWeekForUser(owner, "2027-01-04")
    expect(mocks.range).toHaveBeenCalledWith(owner, "2027-01-04", "2027-01-10")
    expect(week.days[0]).toEqual({ calories: 0, date: "2027-01-04", dayType: "training", targetCalories: 2500, targetSource: "coach" })
    expect(week.days[1]).toEqual({ calories: 1800, date: "2027-01-05", dayType: "rest", targetCalories: 2041, targetSource: "coach" })
  })

  it("keeps one number for older app versions: today's, else the requested day's", async () => {
    expect((await listNutritionWeekForUser(owner, "2027-01-05")).targetCalories).toBe(2500)
    expect((await listNutritionWeekForUser(owner, "2026-12-21")).targetCalories).toBe(2041)
  })
})
