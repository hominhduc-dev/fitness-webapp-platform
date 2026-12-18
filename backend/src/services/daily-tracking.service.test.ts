import { beforeEach, describe, expect, it, vi } from "vitest"

type Entry = { date: Date; traineeId: string } & Record<string, unknown>

/** Just enough of the table: one row per trainee and day. */
const store = vi.hoisted(() => ({
  entries: [] as Entry[],
  ownsTrainee: vi.fn(),
  targets: vi.fn(),
  trainingDays: vi.fn(),
  watch: vi.fn(),
}))

vi.mock("../lib/prisma", () => ({ prisma: null }))
vi.mock("./nutrition-targets.service", () => ({ getNutritionTargetsForDay: store.targets }))
vi.mock("./fitness-data/training-days", () => ({ listTrainingDays: store.trainingDays }))
vi.mock("./fitness-data/shared/guards", async (importOriginal) => {
  type Key = { date: Date; traineeId: string }
  const find = (key: Key) => store.entries.find((row) => row.traineeId === key.traineeId && row.date.getTime() === key.date.getTime())
  const db = {
    dailyTrackingEntry: {
      createMany: async ({ data }: { data: Entry[] }) => {
        store.entries.push(...data.filter((row) => !find(row)))
      },
      findUnique: async ({ where }: { where: { traineeId_date: Key } }) => find(where.traineeId_date) ?? null,
      updateMany: async ({ data, where }: { data: object; where: Key & { dayType: null } }) => {
        const row = find(where)
        if (row && row.dayType == null) Object.assign(row, data)
      },
      upsert: async ({ create, update, where }: { create: Entry; update: object; where: { traineeId_date: Key } }) => {
        const row = find(where.traineeId_date)
        if (row) Object.assign(row, update)
        else store.entries.push({ ...create })
      },
    },
    healthDailySummary: { findUnique: store.watch },
  }
  return {
    ...(await importOriginal<typeof import("./fitness-data/shared/guards")>()),
    assertCoachOwnsTrainee: store.ownsTrainee,
    ensurePrisma: () => db,
  }
})

import type { SerializedProfile } from "./auth.service"
import { getDayTracking, keepDayType, saveCoachDayType, saveDayTrackingForUser } from "./daily-tracking.service"
import { NotFoundError } from "./errors"
import { ensurePrisma } from "./fitness-data/shared/guards"

const trainee = { coachId: "coach-1", id: "trainee-1", role: "trainee" } as SerializedProfile
const coach = { id: "coach-1", role: "coach" } as SerializedProfile
const DAY = "2027-01-05"
const NOW = new Date("2027-01-05T05:00:00Z")

const save = (input: Parameters<typeof saveDayTrackingForUser>[2], day = DAY) => saveDayTrackingForUser(trainee, day, input, NOW)
const logFood = (profile = trainee) => keepDayType(ensurePrisma(), profile, DAY, NOW)

beforeEach(() => {
  vi.clearAllMocks()
  store.entries = []
  store.ownsTrainee.mockResolvedValue(trainee)
  store.targets.mockResolvedValue({ calories: 2500, carbs: 300, dayType: "training", fat: 60, protein: 190, source: "coach" })
  store.trainingDays.mockResolvedValue(new Set([DAY]))
  store.watch.mockResolvedValue(null)
})

describe("the day type once food is logged", () => {
  it("is kept from the schedule, and later program edits do not change it", async () => {
    await logFood()
    expect(store.entries).toMatchObject([{ dayType: "training", dayTypeSource: "schedule" }])

    store.trainingDays.mockResolvedValue(new Set())
    await logFood()
    expect(store.entries).toMatchObject([{ dayType: "training", dayTypeSource: "schedule" }])
  })

  it("keeps a day without a session as rest", async () => {
    store.trainingDays.mockResolvedValue(new Set())
    await logFood()
    expect(store.entries).toMatchObject([{ dayType: "rest" }])
  })

  it("never replaces a type set by hand", async () => {
    await save({ dayType: "rest" })
    await logFood()
    expect(store.entries).toMatchObject([{ dayType: "rest", dayTypeSource: "manual" }])
  })

  it("is added to a day that only has steps so far", async () => {
    await save({ steps: 8000 })
    await logFood()
    expect(store.entries).toMatchObject([{ dayType: "training", dayTypeSource: "schedule", steps: 8000 }])
  })

  it("can still be changed by hand afterwards", async () => {
    await logFood()
    await save({ dayType: "rest" })
    expect(store.entries).toMatchObject([{ dayType: "rest", dayTypeSource: "manual" }])
  })

  it("is not kept for a trainee without a coach", async () => {
    await logFood({ ...trainee, coachId: null } as SerializedProfile)
    expect(store.entries).toEqual([])
  })
})

describe("steps and cardio", () => {
  it("changes only the fields that were sent, and null clears one", async () => {
    await save({ cardio: { intensity: "moderate", minutes: 30 }, steps: 8000 })
    expect((await save({ dayType: "rest" })).tracking).toEqual({
      cardio: { intensity: "moderate", minutes: 30 }, steps: 8000, stepsSource: "manual",
    })
    expect((await save({ cardio: null })).tracking).toEqual({ cardio: null, steps: 8000, stepsSource: "manual" })
    expect(store.entries).toMatchObject([{ cardioIntensity: null, cardioMinutes: null, dayType: "rest" }])
  })

  it("puts a typed number, zero included, before the watch and falls back when it is cleared", async () => {
    store.watch.mockResolvedValue({ steps: 9100 })
    expect(await getDayTracking("trainee-1", DAY)).toMatchObject({ steps: 9100, stepsSource: "watch" })
    expect((await save({ steps: 0 })).tracking).toMatchObject({ steps: 0, stepsSource: "manual" })
    expect((await save({ steps: null })).tracking).toMatchObject({ steps: 9100, stepsSource: "watch" })
  })

  it("cannot be entered for a day to come, though its type can be planned", async () => {
    await expect(save({ steps: 8000 }, "2027-01-06")).rejects.toMatchObject({ code: "VALIDATION_FAILED" })
    await expect(save({ cardio: { minutes: 20 } }, "2027-01-06")).rejects.toMatchObject({ code: "VALIDATION_FAILED" })
    expect(store.entries).toEqual([])
    await save({ dayType: "rest" }, "2027-01-06")
    expect(store.entries).toHaveLength(1)
  })

  it("reads today in the trainee's calendar, not in UTC", async () => {
    // 06:00 on the 6th in Vietnam is still the 5th in UTC.
    await saveDayTrackingForUser(trainee, "2027-01-06", { steps: 100 }, new Date("2027-01-05T23:00:00Z"))
    expect(store.entries).toMatchObject([{ steps: 100 }])
  })
})

describe("who may change a day", () => {
  it("answers with the targets the day now has", async () => {
    expect(await save({ dayType: "training" })).toEqual({
      date: DAY,
      dayType: "training",
      targetSource: "coach",
      targets: { calories: 2500, carbs: 300, fat: 60, protein: 190 },
      tracking: { cardio: null, steps: null, stepsSource: null },
    })
  })

  it("lets a coach change the type for their own trainee only", async () => {
    await saveCoachDayType(coach, "trainee-1", DAY, "rest", NOW)
    expect(store.entries).toMatchObject([{ dayType: "rest", dayTypeSource: "manual", traineeId: "trainee-1" }])

    store.ownsTrainee.mockRejectedValue(new NotFoundError("Không tìm thấy trainee thuộc coach này."))
    await expect(saveCoachDayType(coach, "trainee-2", DAY, "rest", NOW)).rejects.toMatchObject({ status: 404 })
    expect(store.entries).toHaveLength(1)
  })

  it("keeps each route to its own role", async () => {
    await expect(saveCoachDayType(trainee, "trainee-1", DAY, "rest", NOW)).rejects.toMatchObject({ status: 403 })
    await expect(saveDayTrackingForUser(coach, DAY, { steps: 1 }, NOW)).rejects.toMatchObject({ status: 403 })
  })
})
