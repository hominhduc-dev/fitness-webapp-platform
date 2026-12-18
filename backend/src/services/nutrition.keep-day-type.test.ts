import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findFood: vi.fn(),
  findPlanned: vi.fn(),
  keep: vi.fn(),
  upsertMeal: vi.fn(),
}))

vi.mock("../lib/prisma", () => {
  const db = {
    $transaction: (run: (tx: unknown) => unknown) => run(db),
    food: { findFirst: mocks.findFood },
    meal: { findMany: mocks.findPlanned, update: vi.fn(), upsert: mocks.upsertMeal },
  }
  return { prisma: db }
})
vi.mock("./daily-tracking.service", () => ({ getDayTracking: vi.fn(), keepDayType: mocks.keep }))

import type { SerializedProfile } from "./auth.service"
import { addMealItemForUser, consumePlannedMealsForUser } from "./nutrition.service"

const trainee = { coachId: "coach-1", id: "trainee-1" } as SerializedProfile
const food = {
  calories: 200, carbs: 20, fat: 5, id: "food-1", name: "Cơm", nutrients: [], protein: 10,
  servingAmount: 100, servingLabel: "100 g", servingUnit: "g",
}
const add = (status?: string) =>
  addMealItemForUser(trainee, { amountUnit: "serving", amountValue: 1, date: "2027-01-05", foodId: "food-1", mealType: "lunch", status })

beforeEach(() => {
  vi.resetAllMocks()
  mocks.findFood.mockResolvedValue(food)
  mocks.upsertMeal.mockResolvedValue({ id: "meal-1", items: [], loggedDate: new Date("2027-01-05"), recordedAt: new Date(), type: "lunch" })
})

describe("logging food keeps the day type", () => {
  it("when food is eaten, before the meal is written", async () => {
    await add()
    expect(mocks.keep).toHaveBeenCalledWith(expect.anything(), trainee, "2027-01-05")
    expect(mocks.keep.mock.invocationCallOrder[0]).toBeLessThan(mocks.upsertMeal.mock.invocationCallOrder[0])
  })

  it("but not when a meal is only planned", async () => {
    await add("planned")
    expect(mocks.upsertMeal).toHaveBeenCalled()
    expect(mocks.keep).not.toHaveBeenCalled()
  })

  it("and not when there was nothing to log", async () => {
    mocks.findFood.mockResolvedValue(null)
    await expect(add()).rejects.toMatchObject({ status: 404 })
    mocks.findPlanned.mockResolvedValue([])
    await expect(consumePlannedMealsForUser(trainee, "2027-01-05")).rejects.toMatchObject({ status: 404 })
    expect(mocks.keep).not.toHaveBeenCalled()
  })

  it("when a planned meal is confirmed as eaten", async () => {
    mocks.findPlanned.mockResolvedValue([{ id: "plan-1", items: [], name: "Bữa trưa", type: "lunch" }])
    mocks.keep.mockRejectedValue(new Error("stop here"))
    await expect(consumePlannedMealsForUser(trainee, "2027-01-05")).rejects.toThrow("stop here")
    expect(mocks.keep).toHaveBeenCalledWith(expect.anything(), trainee, "2027-01-05")
    expect(mocks.upsertMeal).not.toHaveBeenCalled()
  })
})
