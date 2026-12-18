import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  firstLog: vi.fn(),
  groupLogs: vi.fn(),
  logs: vi.fn(),
  ownsTrainee: vi.fn(),
  program: vi.fn(),
  programs: vi.fn(),
  weights: vi.fn(),
}))

vi.mock("./fitness-data/shared/guards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./fitness-data/shared/guards")>()),
  assertCoachOwnsTrainee: mocks.ownsTrainee,
  ensurePrisma: () => ({
    bodyMetricEntry: { findMany: mocks.weights },
    program: { findFirst: mocks.program, findMany: mocks.programs },
    workoutLog: { findFirst: mocks.firstLog, findMany: mocks.logs, groupBy: mocks.groupLogs },
  }),
}))

import type { SerializedProfile } from "./auth.service"
import { NotFoundError } from "./errors"
import { getCoachProgramReport, listCoachProgramReports } from "./program-report.service"

const coach = { id: "coach-1", role: "coach" } as SerializedProfile
const NOW = new Date("2027-02-01T05:00:00Z")

const set = (setNumber: number) => ({ intensityTag: null, setNumber, targetReps: 10, targetRepsMin: null, weight: 50 })
const program = (overrides: Record<string, unknown> = {}) => ({
  archivedAt: null,
  assignments: [{ assignedAt: new Date("2026-12-09T03:00:00Z") }],
  duration: 2,
  goal: "hypertrophy",
  id: "p1",
  name: "Block 1",
  startDate: null,
  workouts: [{
    exercises: [{ id: "slot-1", sets: [set(1), set(2)], variation: { exercise: { muscleGroup: "Chest" } } }],
    id: "w1",
    name: "Push",
    scheduledDate: null,
    scheduledDay: 1,
    weekIndex: 0,
  }],
  ...overrides,
})
const log = (overrides: Record<string, unknown> = {}) => ({
  completedAt: new Date("2026-12-07T11:00:00Z"),
  exerciseSnapshot: [{
    exercise: { muscleGroup: "Chest", name: "Bench Press" },
    id: "slot-1",
    sets: [1, 2].map((setNumber) => ({ ...set(setNumber), actualReps: 10, completed: true, targetWeight: 50 })),
    variation: { id: "v1", isDefault: true },
  }],
  plannedDate: new Date("2026-12-07T00:00:00Z"),
  startedAt: new Date("2026-12-07T10:00:00Z"),
  totalVolume: 1000,
  workoutId: "w1",
  workoutSnapshot: { name: "Push", scheduledDay: 1, weekIndex: 0 },
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.ownsTrainee.mockResolvedValue({ id: "trainee-1" })
  mocks.program.mockResolvedValue(program())
  mocks.firstLog.mockResolvedValue(null)
  mocks.logs.mockResolvedValue([log()])
  mocks.weights.mockResolvedValue([])
})

describe("getCoachProgramReport access", () => {
  it("refuses anyone who is not a coach", async () => {
    await expect(getCoachProgramReport({ ...coach, role: "trainee" } as SerializedProfile, "trainee-1", "p1", NOW)).rejects.toMatchObject({ status: 403 })
    expect(mocks.program).not.toHaveBeenCalled()
  })

  it("stops at another coach's trainee before reading anything", async () => {
    mocks.ownsTrainee.mockRejectedValue(new NotFoundError("x"))
    await expect(getCoachProgramReport(coach, "someone-else", "p1", NOW)).rejects.toMatchObject({ status: 404 })
    expect(mocks.program).not.toHaveBeenCalled()
  })

  it("looks the program up as this coach's own, and 404s otherwise", async () => {
    mocks.program.mockResolvedValue(null)
    await expect(getCoachProgramReport(coach, "trainee-1", "p2", NOW)).rejects.toMatchObject({ status: 404 })
    expect(mocks.program).toHaveBeenCalledWith(expect.objectContaining({ where: { createdById: "coach-1", id: "p2" } }))
  })

  it("404s on the coach's own program the trainee never had", async () => {
    mocks.program.mockResolvedValue(program({ assignments: [] }))
    await expect(getCoachProgramReport(coach, "trainee-1", "p1", NOW)).rejects.toMatchObject({ status: 404 })
  })
})

describe("getCoachProgramReport", () => {
  it("anchors week 1 on the Monday of the assignment when there is no start date", async () => {
    const report = await getCoachProgramReport(coach, "trainee-1", "p1", NOW)
    expect(report.range).toEqual({ from: "2026-12-07", to: "2026-12-20" })
    expect(report.weeks[0]).toMatchObject({ sessions: { completed: 1, due: 1 }, sets: { completed: 2, planned: 2 }, volumeKg: { completed: 1000, planned: 1000 } })
    expect(report.weeks[1]).toMatchObject({ sessions: { completed: 0, due: 1 }, sets: { planned: 2 } })
  })

  it("keeps working after the trainee is taken off the program", async () => {
    mocks.program.mockResolvedValue(program({ archivedAt: new Date(), assignments: [] }))
    mocks.firstLog.mockResolvedValue({ plannedDate: new Date("2026-12-16T00:00:00Z"), startedAt: new Date("2026-12-16T10:00:00Z") })
    const report = await getCoachProgramReport(coach, "trainee-1", "p1", NOW)
    expect(report.range.from).toBe("2026-12-14")
    expect(report.program).toMatchObject({ archived: true, assigned: false })
  })

  it("files a late Sunday session under the client's week, not the UTC one", async () => {
    // 23:30 on Sunday 13 December in Vietnam, still 16:30 UTC; 00:30 on Monday is 17:30 UTC on Sunday.
    mocks.logs.mockResolvedValue([
      log({ plannedDate: null, startedAt: new Date("2026-12-13T16:30:00Z") }),
      log({ plannedDate: null, startedAt: new Date("2026-12-13T17:30:00Z") }),
    ])
    const report = await getCoachProgramReport(coach, "trainee-1", "p1", NOW)
    expect(report.weeks.map((week) => week.sessions.completed)).toEqual([1, 1])
  })
})

describe("listCoachProgramReports", () => {
  it("puts the running program first and keeps finished ones the trainee has logs on", async () => {
    mocks.groupLogs.mockResolvedValue([{ _count: { _all: 9 }, _max: { startedAt: new Date("2026-12-01") }, programId: "old" }])
    mocks.programs.mockResolvedValue([
      { archivedAt: new Date(), assignments: [], id: "old", name: "Old" },
      { archivedAt: null, assignments: [{ assignedAt: new Date("2026-11-01") }], id: "running", name: "Running" },
    ])
    const programs = await listCoachProgramReports(coach, "trainee-1")
    expect(programs.map((option) => option.id)).toEqual(["running", "old"])
    expect(programs[1]).toMatchObject({ archived: true, assigned: false, logCount: 9 })
    expect(mocks.programs).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ createdById: "coach-1" }) }))
  })
})
