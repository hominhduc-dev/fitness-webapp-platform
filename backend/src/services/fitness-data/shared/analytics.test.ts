import { afterEach, describe, expect, it, vi } from "vitest"

import { withRequestContext } from "../../../lib/logger"
import {
  buildPersonalRecords,
  calculateWeeklyWorkoutStreak,
  detectRecentPRs,
  type ProgressAnalyticsLogRecord,
} from "./analytics"

afterEach(() => {
  vi.useRealTimers()
})

function inZone<T>(timeZone: string, callback: () => T) {
  return withRequestContext({ method: "GET", path: "/test", requestId: "test-request", timeZone }, callback)
}

/** Only `startedAt` matters to the streak; the rest of the record is ignored. */
function logsAt(...instants: string[]): ProgressAnalyticsLogRecord[] {
  return instants.map((instant) => ({
    exerciseSnapshot: null,
    startedAt: new Date(instant),
    totalVolume: 0,
  }))
}

/** Midday UTC, which is the same calendar day in every zone this app serves. */
function logsOn(...days: string[]): ProgressAnalyticsLogRecord[] {
  return logsAt(...days.map((day) => `${day}T10:00:00.000Z`))
}

describe("calculateWeeklyWorkoutStreak", () => {
  // 2026-09-16 is a Wednesday, so its week runs Mon 14th to Sun 20th.
  const wednesday = new Date("2026-09-16T12:00:00.000Z")

  it("counts nothing without a single workout", () => {
    vi.setSystemTime(wednesday)
    expect(inZone("UTC", () => calculateWeeklyWorkoutStreak([]))).toBe(0)
  })

  it("counts a week from one workout, whichever day it fell on", () => {
    vi.setSystemTime(wednesday)
    expect(inZone("UTC", () => calculateWeeklyWorkoutStreak(logsOn("2026-09-14")))).toBe(1)
    expect(inZone("UTC", () => calculateWeeklyWorkoutStreak(logsOn("2026-09-20")))).toBe(1)
  })

  it("does not count a week twice when it holds several workouts", () => {
    vi.setSystemTime(wednesday)
    expect(inZone("UTC", () => calculateWeeklyWorkoutStreak(logsOn("2026-09-14", "2026-09-16", "2026-09-20")))).toBe(1)
  })

  it("keeps the streak across weeks trained on different days", () => {
    vi.setSystemTime(wednesday)
    // Sun 6th (week of Aug 31), Tue 8th and Sat 12th (week of Sep 7), Mon 14th.
    const streak = inZone("UTC", () =>
      calculateWeeklyWorkoutStreak(logsOn("2026-09-06", "2026-09-08", "2026-09-12", "2026-09-14")),
    )
    expect(streak).toBe(3)
  })

  it("breaks on a week with no workout at all", () => {
    vi.setSystemTime(wednesday)
    // Week of Sep 7 is empty, so only this week counts.
    expect(inZone("UTC", () => calculateWeeklyWorkoutStreak(logsOn("2026-08-31", "2026-09-16")))).toBe(1)
  })

  it("keeps last week's streak while this week is still empty", () => {
    vi.setSystemTime(wednesday)
    expect(inZone("UTC", () => calculateWeeklyWorkoutStreak(logsOn("2026-09-07", "2026-09-11")))).toBe(1)
  })

  it("drops to zero once a whole week has passed untrained", () => {
    vi.setSystemTime(wednesday)
    // Newest workout is in the week of Aug 31 — last week (Sep 7) is empty.
    expect(inZone("UTC", () => calculateWeeklyWorkoutStreak(logsOn("2026-08-31")))).toBe(0)
  })

  it("splits Sunday from Monday, because the week starts on Monday", () => {
    vi.setSystemTime(wednesday)
    // Sun 13th closes one week and Mon 14th opens the next: two weeks, not one.
    expect(inZone("UTC", () => calculateWeeklyWorkoutStreak(logsOn("2026-09-13", "2026-09-14")))).toBe(2)
  })

  it("buckets a workout by the trainee's own calendar day, not by UTC", () => {
    vi.setSystemTime(wednesday)
    // 19:00 UTC on Sunday the 13th is 02:00 on Monday the 14th in +07:00, so
    // the same instant falls in a different week depending on the zone.
    const logs = logsAt("2026-09-13T19:00:00.000Z", "2026-09-09T10:00:00.000Z")

    // In Ho Chi Minh City that is this week plus last week.
    expect(inZone("Asia/Ho_Chi_Minh", () => calculateWeeklyWorkoutStreak(logs))).toBe(2)
    // In UTC both land in last week, which the empty current week still carries.
    expect(inZone("UTC", () => calculateWeeklyWorkoutStreak(logs))).toBe(1)
  })
})

function liftLog(day: string, name: string, sets: Array<{ reps: number; weight: number }>): ProgressAnalyticsLogRecord {
  return {
    exerciseSnapshot: [
      {
        exercise: { id: "exercise-bench", name },
        sets: sets.map((set, index) => ({ actualReps: set.reps, completed: true, setNumber: index + 1, weight: set.weight })),
        variation: { id: "variation-bench", isDefault: true, name: "Default" },
      },
    ],
    startedAt: new Date(`${day}T10:00:00.000Z`),
    totalVolume: 0,
  }
}

describe("personal records", () => {
  it("keeps a record when the exercise is renamed, under its latest name", () => {
    const records = buildPersonalRecords([
      liftLog("2026-09-01", "Bench Press", [{ reps: 5, weight: 100 }]),
      liftLog("2026-09-08", "Barbell Bench Press", [{ reps: 5, weight: 95 }]),
    ])

    expect(records).toEqual([
      { date: new Date("2026-09-01T10:00:00.000Z"), exercise: "Barbell Bench Press", weight: 100 },
    ])
  })

  it("does not reset the baseline when the exercise is renamed", () => {
    const prs = detectRecentPRs(
      [
        liftLog("2026-09-01", "Bench Press", [{ reps: 5, weight: 100 }]),
        liftLog("2026-09-15", "Barbell Bench Press", [{ reps: 5, weight: 97.5 }]),
      ],
      new Date("2026-09-10T00:00:00.000Z"),
      new Date("2026-09-20T00:00:00.000Z"),
    )

    expect(prs).toEqual([])
  })

  it("counts a heavier top set as a weight PR when the e1RM did not move", () => {
    const prs = detectRecentPRs(
      [
        liftLog("2026-09-01", "Bench Press", [{ reps: 8, weight: 100 }]),
        liftLog("2026-09-15", "Bench Press", [{ reps: 1, weight: 110 }]),
      ],
      new Date("2026-09-10T00:00:00.000Z"),
      new Date("2026-09-20T00:00:00.000Z"),
    )

    expect(prs).toEqual([
      expect.objectContaining({ delta: 10, exerciseName: "Bench Press", type: "weight", value: 110 }),
    ])
  })

  it("reports an e1RM PR ahead of a weight PR for the same lift", () => {
    const prs = detectRecentPRs(
      [
        liftLog("2026-09-01", "Bench Press", [{ reps: 5, weight: 100 }]),
        liftLog("2026-09-15", "Bench Press", [{ reps: 5, weight: 105 }]),
      ],
      new Date("2026-09-10T00:00:00.000Z"),
      new Date("2026-09-20T00:00:00.000Z"),
    )

    expect(prs).toEqual([expect.objectContaining({ type: "e1rm", value: 105 })])
  })
})

type PolicySetFixture = { completed?: boolean; reps?: number | null; tag?: string; weight: number }

/** One session of one lift, with per-set flags the record rules have to respect. */
function sessionLog(day: string, sets: PolicySetFixture[]): ProgressAnalyticsLogRecord {
  return {
    exerciseSnapshot: [
      {
        exercise: { id: "exercise-bench", name: "Bench Press" },
        sets: sets.map((set, index) => ({
          actualReps: set.reps === undefined ? 8 : set.reps,
          completed: set.completed ?? true,
          intensityTag: set.tag,
          setNumber: index + 1,
          weight: set.weight,
        })),
        variation: { id: "variation-bench", isDefault: true, name: "Default" },
      },
    ],
    startedAt: new Date(`${day}T10:00:00.000Z`),
    totalVolume: 0,
  }
}

const WINDOW_START = new Date("2026-09-10T00:00:00.000Z")
const WINDOW_END = new Date("2026-09-20T00:00:00.000Z")

describe("set policy applied to records", () => {
  it("WSP-09: does not call a first-ever session a personal record", () => {
    // With no history to beat, measuring against zero would report the whole
    // lift as the improvement — "+66 kg PR" on someone's first bench session.
    expect(detectRecentPRs([sessionLog("2026-09-15", [{ reps: 8, weight: 60 }])], WINDOW_START, WINDOW_END))
      .toEqual([])
  })

  it("WSP-10: recalculates the historical max once the heaviest session is gone", () => {
    const heaviest = sessionLog("2026-09-01", [{ reps: 3, weight: 100 }])
    const lighter = sessionLog("2026-09-08", [{ reps: 8, weight: 90 }])

    expect(buildPersonalRecords([heaviest, lighter])[0]).toMatchObject({ weight: 100 })
    // Deleting a WorkoutLog is a hard delete, so the record simply recomputes.
    expect(buildPersonalRecords([lighter])[0]).toMatchObject({ weight: 90 })
  })

  it("WSP-03: leaves a warm-up out of the e1RM record even when it estimates higher", () => {
    // Epley: the 20 kg x 15 warm-up estimates 30 kg, above the 25 kg x 3 top set's 27.5 kg.
    const prs = detectRecentPRs(
      [
        sessionLog("2026-09-01", [{ reps: 3, tag: "top_set", weight: 20 }]),
        sessionLog("2026-09-15", [
          { reps: 15, tag: "warmup", weight: 20 },
          { reps: 3, tag: "top_set", weight: 25 },
        ]),
      ],
      WINDOW_START,
      WINDOW_END,
    )

    expect(prs).toEqual([expect.objectContaining({ type: "e1rm", value: 25 })])
  })

  it("WSP-04: ignores a set the trainee skipped, however heavy it was", () => {
    const prs = detectRecentPRs(
      [
        sessionLog("2026-09-01", [{ reps: 5, weight: 90 }]),
        sessionLog("2026-09-15", [{ completed: false, reps: 5, weight: 120 }]),
      ],
      WINDOW_START,
      WINDOW_END,
    )

    expect(prs).toEqual([])
  })

  it("WSP-05: ignores a weighted set whose reps were never logged", () => {
    const prs = detectRecentPRs(
      [
        sessionLog("2026-09-01", [{ reps: 5, weight: 90 }]),
        sessionLog("2026-09-15", [{ reps: null, weight: 120 }]),
      ],
      WINDOW_START,
      WINDOW_END,
    )

    expect(prs).toEqual([])
  })

  it("WSP-02: counts an untagged set, which is nearly all real history", () => {
    const prs = detectRecentPRs(
      [
        sessionLog("2026-09-01", [{ reps: 5, weight: 90 }]),
        sessionLog("2026-09-15", [{ reps: 5, weight: 95 }]),
      ],
      WINDOW_START,
      WINDOW_END,
    )

    expect(prs).toEqual([expect.objectContaining({ type: "e1rm", value: 95 })])
  })
})
