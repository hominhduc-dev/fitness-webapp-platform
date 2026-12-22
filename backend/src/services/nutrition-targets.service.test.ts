import { Prisma } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

type Row = Record<string, unknown> & { effectiveDate: Date; id: string; kind: string; traineeId: string }

/** Just enough of the table for the rules: filter, sort, upsert and delete. */
const store = vi.hoisted(() => ({
  assignments: vi.fn(),
  entries: vi.fn(),
  logs: vi.fn(),
  notify: vi.fn(),
  ownsTrainee: vi.fn(),
  rows: [] as Row[],
  settings: vi.fn(),
  transaction: vi.fn(),
  upsertSettings: vi.fn(),
}))

vi.mock("../lib/prisma", () => ({ prisma: null, retryTransaction: (fn: () => Promise<unknown>) => fn() }))
vi.mock("./notifications/nutrition-target-notifications", () => ({ notifyTraineeOfNutritionTargets: store.notify }))
vi.mock("./fitness-data/shared/guards", async (importOriginal) => {
  const inScope = (row: Row, traineeId: string | { in: string[] }) =>
    typeof traineeId === "string" ? row.traineeId === traineeId : traineeId.in.includes(row.traineeId)
  const db = {
    $transaction: (run: (tx: unknown) => unknown, options: unknown) => {
      store.transaction(options)
      return run(db)
    },
    dailyTrackingEntry: { findMany: store.entries },
    nutritionSettings: { findUnique: store.settings, upsert: store.upsertSettings },
    nutritionTarget: {
      createMany: async ({ data }: { data: Row[] }) => {
        store.rows.push(...data.map((row) => ({ ...row, createdAt: new Date(0), id: `${row.traineeId}-${row.kind}` })))
      },
      delete: async ({ where }: { where: { id: string } }) => {
        store.rows = store.rows.filter((row) => row.id !== where.id)
      },
      deleteMany: async ({ where }: { where: { effectiveDate: { gte: Date }; traineeId: { in: string[] } } }) => {
        store.rows = store.rows.filter((row) => !(inScope(row, where.traineeId) && row.effectiveDate >= where.effectiveDate.gte))
      },
      findMany: async ({ distinct, where }: { distinct?: string[]; where: { traineeId: string | { in: string[] } } }) => {
        const rows = store.rows
          .filter((row) => inScope(row, where.traineeId))
          .sort((left, right) => left.effectiveDate.getTime() - right.effectiveDate.getTime())
        return distinct ? [...new Map(rows.map((row) => [row.traineeId, row])).values()] : rows
      },
      upsert: async ({ create, update, where }: { create: Row; update: Row; where: { traineeId_effectiveDate: { effectiveDate: Date; traineeId: string } } }) => {
        const key = where.traineeId_effectiveDate
        const row = store.rows.find((entry) => entry.traineeId === key.traineeId && entry.effectiveDate.getTime() === key.effectiveDate.getTime())
        if (row) Object.assign(row, update)
        else store.rows.push({ ...create, createdAt: new Date(0), id: `target-${store.rows.length + 1}` })
      },
    },
  }
  Object.assign(db, { programAssignment: { findMany: store.assignments }, workoutLog: { findMany: store.logs } })
  return {
    ...(await importOriginal<typeof import("./fitness-data/shared/guards")>()),
    assertCoachOwnsTrainee: store.ownsTrainee,
    ensurePrisma: () => db,
  }
})

import type { SerializedProfile } from "./auth.service"
import { NotFoundError } from "./errors"
import {
  averageNutritionTargets,
  deleteCoachNutritionTarget,
  endNutritionTargets,
  getCoachNutritionSettings,
  getCoachNutritionTargets,
  getNutritionTargetsForDay,
  getNutritionTargetsForRange,
  saveCoachNutritionSettings,
  saveCoachNutritionTarget,
  type NutritionTargetInput,
} from "./nutrition-targets.service"
import { ensurePrisma } from "./fitness-data/shared/guards"

const coach = { id: "coach-1", role: "coach" } as SerializedProfile
const trainee = { id: "trainee-1", role: "trainee" } as SerializedProfile
// Monday 4 January 2027, 06:00 in Vietnam: still Sunday in UTC.
const MONDAY = new Date("2027-01-03T23:00:00Z")
const NEXT_WEEK = new Date("2027-01-13T05:00:00Z")

const phase: NutritionTargetInput = {
  effectiveDate: "2027-01-04", fatG: 60, kind: "phase_start", phase: "maintenance", phaseLengthWeeks: 4,
  proteinG: 190, restKcal: 2041, targetWeeklyChangePct: 0, trainingKcal: 2500,
}
const change: NutritionTargetInput = { effectiveDate: "2027-01-20", fatG: 60, kind: "adjustment", proteinG: 190, reason: "Plateau", restKcal: 2150, trainingKcal: 2600 }
const save = (input: NutritionTargetInput, now = MONDAY) => saveCoachNutritionTarget(coach, "trainee-1", input, now)
const history = () => store.rows.map((row) => `${row.effectiveDate.toISOString().slice(0, 10)} ${row.kind}`)

beforeEach(() => {
  vi.clearAllMocks()
  store.rows = []
  store.assignments.mockResolvedValue([])
  store.entries.mockResolvedValue([])
  store.logs.mockResolvedValue([])
  store.ownsTrainee.mockResolvedValue({ id: "trainee-1" })
})

describe("access", () => {
  it("is for coaches only", async () => {
    await expect(getCoachNutritionTargets(trainee, "trainee-1")).rejects.toMatchObject({ status: 403 })
    await expect(saveCoachNutritionTarget(trainee, "trainee-1", phase)).rejects.toMatchObject({ status: 403 })
    await expect(deleteCoachNutritionTarget(trainee, "trainee-1", "x")).rejects.toMatchObject({ status: 403 })
    await expect(getCoachNutritionSettings(trainee, "trainee-1")).rejects.toMatchObject({ status: 403 })
  })

  it("answers 404 for another coach's trainee, and writes nothing", async () => {
    store.ownsTrainee.mockRejectedValue(new NotFoundError("Không tìm thấy trainee thuộc coach này."))
    await expect(getCoachNutritionTargets(coach, "trainee-2")).rejects.toMatchObject({ status: 404 })
    await expect(saveCoachNutritionTarget(coach, "trainee-2", phase, MONDAY)).rejects.toMatchObject({ status: 404 })
    await expect(deleteCoachNutritionTarget(coach, "trainee-2", "x", MONDAY)).rejects.toMatchObject({ status: 404 })
    await expect(saveCoachNutritionSettings(coach, "trainee-2", {} as never)).rejects.toMatchObject({ status: 404 })
    expect(store.rows).toEqual([])
    expect(store.upsertSettings).not.toHaveBeenCalled()
  })
})

describe("saveCoachNutritionTarget", () => {
  it("answers with the history newest first and what applies today", async () => {
    await save(phase)
    const result = await save(change, NEXT_WEEK)

    expect(result.targets.map((target) => [target.effectiveDate, target.kind, target.locked, target.reason])).toEqual([
      ["2027-01-20", "adjustment", false, "Plateau"],
      ["2027-01-04", "phase_start", true, null],
    ])
    expect(result.current).toMatchObject({ phase: { phase: "maintenance", weekInPhase: 2 }, trainingKcal: 2500 })
    expect(store.transaction).toHaveBeenCalledWith({ isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
  })

  it("replaces a row on the same day and clears what the new kind has no use for", async () => {
    await save(phase)
    await save({ ...phase, effectiveDate: "2027-02-01", phase: "cutting", targetWeeklyChangePct: 0.005 })
    await save({ ...change, effectiveDate: "2027-02-01" })
    expect(store.rows).toHaveLength(2)
    expect(store.rows[1]).toMatchObject({ kind: "adjustment", phase: null, phaseLengthWeeks: null, targetWeeklyChangePct: null })
  })

  it("refuses to touch a past day, and says which rule was broken", async () => {
    await save(phase)
    await expect(save({ ...phase, trainingKcal: 2700 }, NEXT_WEEK)).rejects.toMatchObject({ details: [{ code: "backdated" }], status: 422 })
    await expect(save({ ...change, effectiveDate: "2027-01-12" }, NEXT_WEEK)).rejects.toMatchObject({ details: [{ code: "backdated" }] })
    expect(store.rows).toHaveLength(1)
    expect(store.rows[0].trainingKcal).toBe(2500)
  })

  it("takes a late start for a trainee with no history", async () => {
    expect((await save(phase, NEXT_WEEK)).current).toMatchObject({ phase: { weekInPhase: 2 } })
  })

  it("refuses to end a phase that a later change depends on", async () => {
    await save(phase)
    await save(change)
    await expect(save({ effectiveDate: "2027-01-15", kind: "end" })).rejects.toMatchObject({ status: 409 })
    expect((await save({ effectiveDate: "2027-01-25", kind: "end" })).targets).toHaveLength(3)
  })
})

describe("deleteCoachNutritionTarget", () => {
  it("removes today's or a later row, never a past one", async () => {
    await save(phase)
    await save(change)
    const [later, first] = (await getCoachNutritionTargets(coach, "trainee-1", NEXT_WEEK)).targets
    await expect(deleteCoachNutritionTarget(coach, "trainee-1", first.id, NEXT_WEEK)).rejects.toMatchObject({ status: 409 })
    expect((await deleteCoachNutritionTarget(coach, "trainee-1", later.id, NEXT_WEEK)).targets).toHaveLength(1)
  })

  it("keeps a phase that a later change depends on", async () => {
    await save(phase)
    await save(change)
    const first = (await getCoachNutritionTargets(coach, "trainee-1", MONDAY)).targets[1]
    await expect(deleteCoachNutritionTarget(coach, "trainee-1", first.id, MONDAY)).rejects.toMatchObject({ status: 409 })
    expect(store.rows).toHaveLength(2)
  })

  it("answers 404 for a target of someone else", async () => {
    await expect(deleteCoachNutritionTarget(coach, "trainee-1", "other", MONDAY)).rejects.toMatchObject({ status: 404 })
  })
})

describe("telling the trainee", () => {
  it("sends the day and the new calories, an end, and a cancelled change", async () => {
    await save(phase)
    await save(change)
    await save({ effectiveDate: "2027-02-01", kind: "end" })
    const [end] = (await getCoachNutritionTargets(coach, "trainee-1", MONDAY)).targets
    await deleteCoachNutritionTarget(coach, "trainee-1", end.id, MONDAY)

    expect(store.notify.mock.calls.map(([notice]) => notice)).toEqual([
      { change: "set", effectiveDate: "2027-01-04", restKcal: 2041, traineeId: "trainee-1", trainingKcal: 2500 },
      { change: "set", effectiveDate: "2027-01-20", restKcal: 2150, traineeId: "trainee-1", trainingKcal: 2600 },
      { change: "ended", effectiveDate: "2027-02-01", traineeId: "trainee-1" },
      { change: "cancelled", effectiveDate: "2027-02-01", traineeId: "trainee-1" },
    ])
  })

  it("stays quiet when nothing changed for them or the save was refused", async () => {
    await save(phase)
    await save({ ...phase, reason: "Only the coach reads this" })
    await expect(save({ ...phase, trainingKcal: 900 })).rejects.toMatchObject({ status: 422 })
    expect(store.notify).toHaveBeenCalledTimes(1)
  })
})

describe("endNutritionTargets", () => {
  const end = (ids: string[], now = NEXT_WEEK) => endNutritionTargets(ensurePrisma() as unknown as Prisma.TransactionClient, ids, now)

  it("ends a running phase today, drops what was planned and keeps the past", async () => {
    await save(phase)
    await save(change)
    await end(["trainee-1"])
    expect(history()).toEqual(["2027-01-04 phase_start", "2027-01-13 end"])

    // A second call, as when the next coach connects, changes nothing.
    await end(["trainee-1"], new Date("2027-01-15T05:00:00Z"))
    expect(history()).toEqual(["2027-01-04 phase_start", "2027-01-13 end"])
  })

  it("leaves no trace of targets that never took effect", async () => {
    await save(phase, new Date("2027-01-01T05:00:00Z"))
    await end(["trainee-1"], new Date("2027-01-02T05:00:00Z"))
    expect(store.rows).toEqual([])
  })

  it("handles every trainee of a coach at once and nobody else", async () => {
    for (const id of ["trainee-1", "trainee-2", "trainee-3"]) await saveCoachNutritionTarget(coach, id, phase, MONDAY)
    await end(["trainee-1", "trainee-2", "without-targets"])
    expect(store.rows.filter((row) => row.kind === "end").map((row) => row.traineeId)).toEqual(["trainee-1", "trainee-2"])
  })
})

describe("the target a day is held to", () => {
  const owner = { coachId: "coach-1", dailyCalorieGoal: 2300, dailyCarbsGoal: 250, dailyFatGoal: 65, dailyProteinGoal: 150, id: "trainee-1" }
  const own = { calories: 2300, carbs: 250, dayType: null, fat: 65, protein: 150, source: "profile" }
  const workout = (id: string, scheduledDay: number) => ({ id, name: id, scheduledDate: null, scheduledDay, weekIndex: 0 })
  // Sessions on Monday, Wednesday and Friday.
  const program = {
    assignedAt: new Date("2027-01-01T05:00:00Z"),
    program: { createdById: "coach-1", duration: 8, startDate: new Date("2027-01-04T00:00:00Z"), workouts: [workout("A", 1), workout("B", 3), workout("C", 5)] },
  }
  const range = async (from: string, to: string, now = MONDAY) =>
    [...(await getNutritionTargetsForRange(owner, from, to, now))].map(([day, target]) => `${day.slice(5)} ${target.dayType ?? target.source} ${target.calories}`)

  it("is the trainee's own goal when the coach has set none, without looking further", async () => {
    expect(await getNutritionTargetsForDay(owner, "2027-01-04", MONDAY)).toEqual(own)
    expect(store.assignments).not.toHaveBeenCalled()
    expect(store.entries).not.toHaveBeenCalled()
  })

  it("is the trainee's own goal without a coach, even with targets left running", async () => {
    await save(phase)
    expect(await getNutritionTargetsForDay({ ...owner, coachId: null }, "2027-01-04", MONDAY)).toEqual(own)
  })

  it("follows the schedule for training and rest days, and works out the carbs", async () => {
    await save(phase)
    store.assignments.mockResolvedValue([program])
    expect(await getNutritionTargetsForDay(owner, "2027-01-04", MONDAY)).toEqual({
      calories: 2500, carbs: 300, dayType: "training", fat: 60, protein: 190, source: "coach",
    })
    expect(await getNutritionTargetsForDay(owner, "2027-01-05", MONDAY)).toMatchObject({ calories: 2041, carbs: 185, dayType: "rest" })
  })

  it("changes source and numbers on the day they take effect, not before", async () => {
    await save(phase)
    await save(change)
    store.assignments.mockResolvedValue([program])
    expect(await range("2027-01-02", "2027-01-05")).toEqual(["01-02 profile 2300", "01-03 profile 2300", "01-04 training 2500", "01-05 rest 2041"])
    expect(await range("2027-01-18", "2027-01-21")).toEqual(["01-18 training 2500", "01-19 rest 2041", "01-20 training 2600", "01-21 rest 2150"])
  })

  it("moves the training day with a session the trainee is behind on", async () => {
    await save(phase)
    store.assignments.mockResolvedValue([program])
    // Monday's session was missed, so on Tuesday it is today's and Monday was a rest day.
    expect(await range("2027-01-04", "2027-01-05", new Date("2027-01-05T05:00:00Z"))).toEqual(["01-04 rest 2041", "01-05 training 2500"])
  })

  it("counts a past day as training when something was trained, even if the workout is gone", async () => {
    await save(phase)
    store.logs.mockResolvedValue([
      { id: "log", plannedDate: null, startedAt: new Date("2027-01-05T12:00:00Z"), workout: null, workoutId: null, workoutSnapshot: { id: "A", name: "A", scheduledDay: 1 } },
    ])
    expect(await range("2027-01-04", "2027-01-06", NEXT_WEEK)).toEqual(["01-04 rest 2041", "01-05 training 2500", "01-06 rest 2041"])
  })

  it("keeps a saved day type over the schedule", async () => {
    await save(phase)
    store.assignments.mockResolvedValue([program])
    store.entries.mockResolvedValue([{ date: new Date("2027-01-04T00:00:00Z"), dayType: "rest" }])
    expect(await range("2027-01-04", "2027-01-04")).toEqual(["01-04 rest 2041"])
  })

  it("averages over the days given, and has no average for none", async () => {
    await save(phase)
    store.assignments.mockResolvedValue([program])
    const targets = await getNutritionTargetsForRange(owner, "2027-01-04", "2027-01-05", MONDAY)
    expect(averageNutritionTargets([...targets.values()])).toEqual({ calories: 2271, protein: 190 })
    expect(averageNutritionTargets([])).toBeNull()
  })
})

describe("settings", () => {
  it("falls back to the defaults until the coach saves some", async () => {
    store.settings.mockResolvedValue(null)
    expect(await getCoachNutritionSettings(coach, "trainee-1")).toMatchObject({ calorieTolerancePct: 0.1, maintenanceKcal: null, minWeighInsPerWeek: 4, targetSteps: 10000 })
  })
})
