// @vitest-environment node
import { readFileSync } from "node:fs"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildPlannedSessions, buildWorkoutLogsFile } from "@/components/workout-export-excel"
import type { ProgramReport } from "@/lib/fitness/api"
import type { Workout } from "@/lib/types"

const workout = (overrides: Partial<Workout> = {}) => ({
  exercises: [{
    exercise: { id: "e1", muscleGroup: "Chest", name: "Bench Press" },
    id: "slot-1",
    order: 1,
    sets: [{ completed: false, id: "s1", setNumber: 1, targetReps: 10, weight: 50 }],
    variation: { id: "v1", isDefault: true, name: "Barbell" },
  }],
  id: "w1",
  name: "Push",
  programId: "p1",
  scheduledDay: 1,
  weekIndex: 0,
  ...overrides,
}) as unknown as Workout

const week = (overrides: Partial<ProgramReport["weeks"][number]> = {}): ProgramReport["weeks"][number] => ({
  averageWeightKg: 80.5,
  muscleGroups: [],
  sessions: { completed: 1, due: 1, extra: 0, planned: 1 },
  sets: { completed: 3, planned: 3 },
  status: "done",
  volumeKg: { changePct: null, completed: 1000, planned: 1200 },
  weekNumber: 1,
  weekStart: "2026-09-07",
  ...overrides,
})

const report: ProgramReport = {
  excluded: { beforeProgram: 0, unfinished: 2 },
  lifts: [{ name: "Bench Press", status: "progressing" }],
  program: { archived: false, assigned: true, durationWeeks: 2, goal: null, id: "p1", name: "Block 1" },
  range: { from: "2026-09-07", to: "2026-09-20" },
  totals: {
    muscleGroups: [{ completedSets: 5, name: "Chest", plannedSets: 6 }],
    sessions: { completed: 1, due: 2, extra: 0, planned: 2 },
    sets: { completed: 3, planned: 6 },
    volumeKg: { completed: 1000, planned: 2400 },
    weightKg: { first: 80.5, last: 80 },
  },
  weeks: [week(), week({ volumeKg: { changePct: -12.5, completed: 875, planned: 1200 }, weekNumber: 2, weekStart: "2026-09-14" })],
}

describe("buildPlannedSessions", () => {
  it("repeats the last authored week through the end of the program", () => {
    const planned = buildPlannedSessions([workout()], "2026-09-07", 3)
    expect(planned.map((session) => session.date)).toEqual(["2026-09-07", "2026-09-14", "2026-09-21"])
  })

  it("uses a week's own sessions from where it was authored", () => {
    const planned = buildPlannedSessions([workout(), workout({ id: "w2", scheduledDay: 0, weekIndex: 1 })], "2026-09-07", 3)
    expect(planned.map((session) => [session.date, session.workout.id])).toEqual([
      ["2026-09-07", "w1"],
      ["2026-09-20", "w2"],
      ["2026-09-27", "w2"],
    ])
  })

  it("keeps a workout pinned to a date on that date, once", () => {
    const planned = buildPlannedSessions([workout({ scheduledDate: new Date("2026-09-10T00:00:00.000Z") })], "2026-09-07", 3)
    expect(planned.map((session) => session.date)).toEqual(["2026-09-10"])
  })
})

describe("buildWorkoutLogsFile", () => {
  beforeEach(() => {
    const template = readFileSync("public/templates/trainee-weekly-report-template.xlsx")
    vi.stubGlobal("fetch", vi.fn(async () => ({
      arrayBuffer: async () => template.buffer.slice(template.byteOffset, template.byteOffset + template.byteLength),
      ok: true,
    })))
  })
  afterEach(() => vi.unstubAllGlobals())

  const load = async (options: Partial<Parameters<typeof buildWorkoutLogsFile>[1]>) => {
    const file = await buildWorkoutLogsFile([], {
      from: "2026-09-07",
      label: "Block 1",
      plannedSessions: buildPlannedSessions([workout()], "2026-09-07", 2),
      programStartDate: "2026-09-07",
      to: "2026-09-21",
      ...options,
    })
    const ExcelJS = await import("exceljs")
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(file.buffer)
    return workbook
  }

  it("opens on the summary and gives a repeated week its own sheet of missed sessions", async () => {
    const workbook = await load({ programReport: report, subjectName: "An" })
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      "Program Summary", "Week 1", "Week 2", "Weight Tracking", "Sessions", "Raw Sets",
    ])

    const rows = workbook.getWorksheet("Program Summary")!.getSheetValues().filter(Array.isArray).map((row) => row.slice(1))
    expect(rows).toContainEqual(["Sessions", 1, 2])
    expect(rows).toContainEqual([2, "2026-09-14", 1, 1, 0, 3, 3, 875, 1200, -0.125, 80.5, "Done"])
    expect(rows).toContainEqual(["Chest", 5, 6])
    // Whole numbers must not show a dangling separator ("875.").
    const week = workbook.getWorksheet("Program Summary")!.getRows(1, 60)!.find((row) => row.getCell(2).value === "2026-09-14")!
    expect([week.getCell(8).numFmt, week.getCell(11).numFmt]).toEqual(["#,##0", "#,##0.0"])
    expect(rows).toContainEqual(["Bench Press", "Progressing"])
    expect(rows).toContainEqual(["Unfinished sessions not counted: 2."])
  }, 30_000)

  it("adds no summary without a report, as in the trainee's own export", async () => {
    const workbook = await load({})
    expect(workbook.worksheets[0].name).toBe("Week 1")
  }, 30_000)
})
