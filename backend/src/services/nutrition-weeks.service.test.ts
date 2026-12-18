import { beforeEach, describe, expect, it, vi } from "vitest"

const store = vi.hoisted(() => ({
  deleteNotes: vi.fn(),
  entries: vi.fn(),
  meals: vi.fn(),
  notes: vi.fn(),
  ownsTrainee: vi.fn(),
  settings: vi.fn(),
  targets: vi.fn(),
  trainingDays: vi.fn(),
  upsertNote: vi.fn(),
  watch: vi.fn(),
  weights: vi.fn(),
}))

vi.mock("../lib/prisma", () => ({ prisma: null }))
vi.mock("./nutrition-targets.service", () => ({ loadNutritionSettings: store.settings, loadNutritionTargetRows: store.targets }))
vi.mock("./fitness-data/training-days", () => ({ listTrainingDays: store.trainingDays }))
vi.mock("./fitness-data/shared/guards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./fitness-data/shared/guards")>()),
  assertCoachOwnsTrainee: store.ownsTrainee,
  ensurePrisma: () => ({
    bodyMetricEntry: { findMany: store.weights },
    dailyTrackingEntry: { findMany: store.entries },
    healthDailySummary: { findMany: store.watch },
    meal: { groupBy: store.meals },
    weeklyNutritionNote: { deleteMany: store.deleteNotes, findMany: store.notes, upsert: store.upsertNote },
  }),
}))

import { DEFAULT_NUTRITION_SETTINGS } from "../domain/nutrition-tracking"
import type { SerializedProfile } from "./auth.service"
import { NotFoundError } from "./errors"
import { getCoachNutritionWeeks, saveWeeklyNutritionNote } from "./nutrition-weeks.service"

const coach = { id: "coach-1", role: "coach" } as SerializedProfile
const trainee = { id: "trainee-1", role: "trainee" } as SerializedProfile
const NOW = new Date("2027-01-14T05:00:00Z")
const date = (key: string) => new Date(`${key}T00:00:00.000Z`)
const meal = (day: string, calories: number, protein: number | null = 150) => ({ _sum: { calories, protein }, loggedDate: date(day) })
const load = (from = "2027-01-04", to = "2027-01-11") => getCoachNutritionWeeks(coach, "trainee-1", { from, to }, NOW)

beforeEach(() => {
  vi.resetAllMocks()
  for (const rows of [store.entries, store.meals, store.notes, store.watch, store.weights]) rows.mockResolvedValue([])
  store.ownsTrainee.mockResolvedValue(trainee)
  store.settings.mockResolvedValue(DEFAULT_NUTRITION_SETTINGS)
  store.trainingDays.mockResolvedValue(new Set(["2027-01-05"]))
  store.targets.mockResolvedValue([{
    effectiveDate: "2027-01-04", fatG: 60, kind: "phase_start", phase: "cutting", phaseLengthWeeks: 8,
    proteinG: 190, restKcal: 2000, targetWeeklyChangePct: 0.005, trainingKcal: 2500,
  }])
})

describe("getCoachNutritionWeeks", () => {
  it("is for the trainee's own coach only", async () => {
    await expect(getCoachNutritionWeeks(trainee, "trainee-1", { from: "2027-01-04", to: "2027-01-04" })).rejects.toMatchObject({ status: 403 })
    store.ownsTrainee.mockRejectedValue(new NotFoundError("Không tìm thấy trainee thuộc coach này."))
    await expect(load()).rejects.toMatchObject({ status: 404 })
    expect(store.meals).not.toHaveBeenCalled()
  })

  it("returns every week with its seven days, held to the target of each day's type", async () => {
    store.meals.mockResolvedValue([meal("2027-01-05", 2450), meal("2027-01-06", 2450), meal("2027-01-14", 900)])
    store.entries.mockResolvedValue([{ cardioMinutes: 30, date: date("2027-01-05"), dayType: null, steps: null }])
    const weeks = await load()

    expect(weeks.map((week) => [week.weekStart, week.status, week.days.length])).toEqual([["2027-01-04", "done", 7], ["2027-01-11", "current", 7]])
    expect(weeks[0].days[1]).toMatchObject({ cardioMinutes: 30, dayType: "training", kcal: 2450, onTarget: true, targetKcal: 2500 })
    expect(weeks[0].days[2]).toMatchObject({ dayType: "rest", onTarget: false, targetKcal: 2000 })
    expect(weeks[0].days[3]).toMatchObject({ kcal: null, onTarget: null, targetKcal: 2000 })
    expect(weeks[0]).toMatchObject({ adherence: { countedDays: 2, onTargetDays: 1 }, cardioSessions: 1, loggedDays: 2 })
    // Today is still being logged, so it is not called a miss.
    expect(weeks[1].days[3]).toMatchObject({ day: "2027-01-14", kcal: 900, onTarget: null })
  })

  it("keeps a saved day type over the schedule, and typed steps over the watch", async () => {
    store.entries.mockResolvedValue([{ cardioMinutes: null, date: date("2027-01-05"), dayType: "rest", steps: 7000 }])
    store.watch.mockResolvedValue([{ date: date("2027-01-05"), steps: 9000 }, { date: date("2027-01-06"), steps: 8000 }])
    const [{ days }] = await load()
    expect(days.slice(1, 3)).toMatchObject([{ dayType: "rest", steps: 7000, targetKcal: 2000 }, { steps: 8000 }])
  })

  it("reads three weeks further back, so the first week already has its change", async () => {
    // 23:30 on Sunday in Vietnam belongs to the week before.
    store.weights.mockResolvedValue([
      { recordedAt: new Date("2027-01-03T16:30:00Z"), weightKg: 84 },
      { recordedAt: new Date("2027-01-04T00:00:00Z"), weightKg: 83.16 },
    ])
    const [first] = await load()
    expect(first.averageWeightKg).toBeCloseTo(83.16)
    expect(first.changePct).toBeCloseTo(-0.01)
    expect(first.days[0].weightKg).toBeCloseTo(83.16)
    expect(store.meals.mock.calls[0][0].where).toMatchObject({ loggedDate: { gte: date("2026-12-14"), lte: date("2027-01-17") }, status: "consumed" })
    expect(store.trainingDays.mock.calls[0].slice(1, 4)).toEqual(["trainee-1", "2026-12-14", "2027-01-17"])
  })

  it("adds the coach's own note to its week, not one left by another coach", async () => {
    store.notes.mockResolvedValue([{ body: "Check weekends", weekStart: date("2027-01-04") }])
    expect((await load()).map((week) => week.note)).toEqual(["Check weekends", null])
    expect(store.notes.mock.calls[0][0].where).toMatchObject({ coachId: "coach-1" })
  })
})

describe("saveWeeklyNutritionNote", () => {
  it("writes one note a week, and a blank one removes it", async () => {
    await saveWeeklyNutritionNote(coach, "trainee-1", "2027-01-04", "Check weekends")
    const key = { traineeId: "trainee-1", weekStart: date("2027-01-04") }
    expect(store.upsertNote).toHaveBeenCalledWith(expect.objectContaining({ where: { traineeId_weekStart: key } }))

    expect(await saveWeeklyNutritionNote(coach, "trainee-1", "2027-01-04", "")).toEqual({ note: null, weekStart: "2027-01-04" })
    expect(store.deleteNotes).toHaveBeenCalledWith({ where: { ...key, coachId: "coach-1" } })
  })

  it("writes nothing for another coach's trainee", async () => {
    store.ownsTrainee.mockRejectedValue(new NotFoundError("Không tìm thấy trainee thuộc coach này."))
    await expect(saveWeeklyNutritionNote(coach, "trainee-2", "2027-01-04", "x")).rejects.toMatchObject({ status: 404 })
    expect(store.upsertNote).not.toHaveBeenCalled()
  })
})
