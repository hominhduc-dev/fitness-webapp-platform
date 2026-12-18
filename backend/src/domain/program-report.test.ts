import { describe, expect, it } from "vitest"

import { buildProgramReport, type ProgramReportInput, type ReportExercise, type ReportLog, type ReportSet, type ReportWorkout } from "./program-report"

// 2026-12-07 is a Monday.
const ANCHOR = "2026-12-07"

function planSets(count: number, set: ReportSet): ReportSet[] {
  return Array.from({ length: count }, (_, index) => ({ ...set, setNumber: index + 1 }))
}

function exercise(id: string, muscleGroup: string, sets: ReportSet[]): ReportExercise {
  return { id, muscleGroup, sets }
}

// The worked example from the handoff: Day 1 is 3×8-12 @30, Day 3 is 2×12 @20.
const day1: ReportWorkout = {
  exercises: [exercise("slot-1", "Arms", planSets(3, { targetReps: 12, targetRepsMin: 8, weight: 30 }))],
  id: "day-1",
  name: "Day 1",
  scheduledDate: null,
  scheduledDay: 1,
  weekIndex: 0,
}
const day3: ReportWorkout = {
  exercises: [exercise("slot-3", "Arms", planSets(2, { targetReps: 12, weight: 20 }))],
  id: "day-3",
  name: "Day 3",
  scheduledDate: null,
  scheduledDay: 3,
  weekIndex: 0,
}

function logOf(workout: ReportWorkout, day: string, overrides: Partial<ReportLog> = {}): ReportLog {
  return {
    completed: true,
    day,
    exercises: workout.exercises.map((entry) => ({
      ...entry,
      sets: entry.sets.map((set) => ({ ...set, completed: true, targetWeight: set.weight ?? null })),
    })),
    scheduledDay: workout.scheduledDay,
    totalVolume: 1000,
    workoutId: workout.id,
    workoutName: workout.name,
    ...overrides,
  }
}

function report(overrides: Partial<ProgramReportInput> = {}) {
  return buildProgramReport({
    anchorWeekStart: ANCHOR,
    durationWeeks: 2,
    logs: [],
    today: "2027-02-01",
    weights: [],
    workouts: [day1, day3],
    ...overrides,
  })
}

describe("buildProgramReport plan", () => {
  it("matches the handoff's weekly totals", () => {
    const [week] = report().weeks
    expect(week).toMatchObject({
      muscleGroups: [{ completedSets: 0, name: "Arms", plannedSets: 5 }],
      sessions: { completed: 0, due: 2, extra: 0, planned: 2 },
      sets: { planned: 5 },
      volumeKg: { planned: 1380 },
    })
  })

  it("leaves out a day with no exercises", () => {
    const empty = { ...day1, exercises: [], id: "day-2", name: "Day 2", scheduledDay: 2 }
    expect(report({ workouts: [day1, empty, day3] }).weeks[0].sessions.planned).toBe(2)
  })

  it("repeats the last authored week through the rest of the program", () => {
    const { range, weeks } = report({ durationWeeks: 4 })
    expect(weeks.map((week) => week.sets.planned)).toEqual([5, 5, 5, 5])
    expect(weeks.map((week) => week.weekStart)).toEqual(["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"])
    expect(range).toEqual({ from: "2026-12-07", to: "2027-01-03" })
  })

  it("adds a dated session to the week it falls in only", () => {
    const test = { ...day3, id: "test", name: "Test day", scheduledDate: "2026-12-18", scheduledDay: null }
    expect(report({ workouts: [day1, test] }).weeks.map((week) => week.sessions.planned)).toEqual([1, 2])
  })
})

describe("buildProgramReport sessions", () => {
  it("does not call a session missed before its day has passed", () => {
    // Monday of week 2 is past; Wednesday is today.
    const week2 = report({ today: "2026-12-16" }).weeks[1]
    expect(week2).toMatchObject({ sessions: { due: 1, planned: 2 }, sets: { planned: 3 }, status: "current" })
  })

  it("counts today's session once it is trained", () => {
    const week2 = report({ logs: [logOf(day3, "2026-12-16")], today: "2026-12-16" }).weeks[1]
    expect(week2.sessions).toMatchObject({ completed: 1, due: 2 })
  })

  it("marks weeks ahead as upcoming with nothing due", () => {
    const week2 = report({ today: "2026-12-10" }).weeks[1]
    expect(week2).toMatchObject({ sessions: { due: 0, planned: 2 }, status: "upcoming", volumeKg: { planned: 0 } })
  })

  it("matches a session whose workout was recreated by an edit, by name then weekday", () => {
    const renamed = { ...day3, id: "new-3", name: "Pull" }
    const { sessions } = report({
      logs: [logOf(day1, "2026-12-07", { workoutId: "old-1" }), logOf(day3, "2026-12-09", { workoutId: null })],
      workouts: [{ ...day1, id: "new-1" }, renamed],
    }).weeks[0]
    expect(sessions).toEqual({ completed: 2, due: 2, extra: 0, planned: 2 })
  })

  it("lets an exact match win over an earlier loose one", () => {
    const twin = { ...day1, id: "day-1b", scheduledDay: 5 }
    const { sessions } = report({
      logs: [logOf(day1, "2026-12-07", { scheduledDay: null, workoutId: "gone" }), logOf(day1, "2026-12-07")],
      workouts: [day1, twin],
    }).weeks[0]
    expect(sessions).toMatchObject({ completed: 2, extra: 0 })
  })

  it("counts a repeated session as extra, without adding to the plan", () => {
    const { sessions, sets } = report({ logs: [logOf(day1, "2026-12-07"), logOf(day1, "2026-12-08")] }).weeks[0]
    expect(sessions).toMatchObject({ completed: 1, due: 2, extra: 1 })
    expect(sets).toEqual({ completed: 6, planned: 5 })
  })

  it("reports sessions outside the program instead of dropping them", () => {
    const result = report({
      logs: [logOf(day1, "2026-12-06"), logOf(day1, "2026-12-21"), logOf(day1, "2026-12-07", { completed: false })],
    })
    expect(result.excluded).toEqual({ beforeProgram: 1, unfinished: 1 })
    expect(result.weeks.at(-1)).toMatchObject({ sessions: { extra: 1 }, status: "after_program", weekNumber: 3, weekStart: "2026-12-21" })
  })
})

describe("buildProgramReport sets and volume", () => {
  it("keeps a trained week's plan when the coach edits the program later", () => {
    const heavier = { ...day1, exercises: [exercise("slot-1", "Arms", planSets(5, { targetReps: 5, weight: 60 }))] }
    const [week1, week2] = report({ logs: [logOf(day1, "2026-12-07")], workouts: [heavier] }).weeks
    expect(week1).toMatchObject({ sets: { planned: 3 }, volumeKg: { planned: 900 } })
    expect(week2).toMatchObject({ sets: { planned: 5 }, volumeKg: { planned: 1500 } })
  })

  it("does not count a set the trainee added as planned", () => {
    const log = logOf(day1, "2026-12-07")
    const [entry] = log.exercises
    const added = { completed: true, setNumber: 4, targetReps: 10, weight: 30 }
    const week = report({ logs: [{ ...log, exercises: [{ ...entry, sets: [...entry.sets, added] }] }], workouts: [day1] }).weeks[0]
    expect(week.sets).toEqual({ completed: 4, planned: 3 })
  })

  it("borrows the prescribed load from the program for logs that predate it", () => {
    const old = logOf(day1, "2026-12-07", {
      exercises: [exercise("slot-1", "Arms", planSets(3, { completed: true, targetReps: 12, targetRepsMin: 8, weight: 25 }))],
    })
    expect(report({ logs: [old], workouts: [day1] }).weeks[0].volumeKg.planned).toBe(900)
  })

  it("leaves warm-ups out of set counts but inside volume", () => {
    const warm = { ...day1, exercises: [exercise("slot-1", "Arms", [{ intensityTag: "warmup", setNumber: 1, targetReps: 10, weight: 10 }, { setNumber: 2, targetReps: 10, weight: 30 }])] }
    const missed = report({ workouts: [warm] }).weeks[0]
    const trained = report({ logs: [logOf(warm, "2026-12-07")], workouts: [warm] }).weeks[0]
    expect(missed).toMatchObject({ sets: { completed: 0, planned: 1 }, volumeKg: { planned: 400 } })
    expect(trained).toMatchObject({ sets: { completed: 1, planned: 1 }, volumeKg: { planned: 400 } })
  })

  it("does not count a skipped set as completed", () => {
    const log = logOf(day1, "2026-12-07")
    const [entry] = log.exercises
    const sets = entry.sets.map((set, index) => ({ ...set, completed: index > 0 }))
    expect(report({ logs: [{ ...log, exercises: [{ ...entry, sets }] }], workouts: [day1] }).weeks[0].sets).toEqual({ completed: 2, planned: 3 })
  })

  it("counts a swapped exercise under the muscle group that was trained", () => {
    const log = logOf(day1, "2026-12-07")
    const swapped = { ...log, exercises: [{ ...log.exercises[0], muscleGroup: "Back" }] }
    expect(report({ logs: [swapped], workouts: [day1] }).weeks[0].muscleGroups).toEqual([{ completedSets: 3, name: "Back", plannedSets: 3 }])
  })

  it("compares volume only between two weeks that have some", () => {
    const { weeks } = report({
      durationWeeks: 4,
      logs: [
        logOf(day1, "2026-12-07", { totalVolume: 1000 }),
        logOf(day1, "2026-12-14", { totalVolume: 1100 }),
        logOf(day1, "2026-12-28", { totalVolume: 900 }),
      ],
    })
    expect(weeks.map((week) => week.volumeKg.changePct)).toEqual([null, 10, null, null])
  })

  it("adds its weeks up to its totals", () => {
    const { totals, weeks } = report({ durationWeeks: 3, logs: [logOf(day1, "2026-12-07"), logOf(day3, "2026-12-16"), logOf(day1, "2027-01-04")] })
    expect(totals.sets.completed).toBe(weeks.reduce((sum, week) => sum + week.sets.completed, 0))
    expect(totals).toMatchObject({ sessions: { completed: 2, due: 6, extra: 1 }, volumeKg: { completed: 3000 } })
    expect(totals.muscleGroups).toEqual([{ completedSets: 8, name: "Arms", plannedSets: 15 }])
  })
})

describe("buildProgramReport body weight", () => {
  it("averages days, not weigh-ins, and leaves unmeasured weeks empty", () => {
    const { totals, weeks } = report({
      durationWeeks: 3,
      weights: [
        { day: "2026-12-07", weightKg: 80 },
        { day: "2026-12-07", weightKg: 82 },
        { day: "2026-12-09", weightKg: 80 },
        { day: "2026-12-27", weightKg: 79 },
        { day: "2026-12-01", weightKg: 90 },
      ],
    })
    expect(weeks.map((week) => week.averageWeightKg)).toEqual([80.5, null, 79])
    expect(totals.weightKg).toEqual({ first: 80.5, last: 79 })
  })

  it("has no weight at all without a weigh-in", () => {
    expect(report().totals.weightKg).toEqual({ first: null, last: null })
  })
})
