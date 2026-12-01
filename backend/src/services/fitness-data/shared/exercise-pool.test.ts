import { describe, expect, it } from "vitest"

import {
  buildCapabilityInput,
  buildCapabilityInputs,
  buildExercisePool,
  buildVariationHistory,
  buildVariationProfile,
  type ExercisePoolLogRecord,
} from "./exercise-pool"

const NOW = new Date("2026-12-01T12:00:00.000Z")
/** 60 days before NOW is 2026-10-02, so these sit either side of the window. */
const INSIDE_WINDOW = "2026-11-20"
const OUTSIDE_WINDOW = "2026-06-01"

type SetFixture = {
  completed?: boolean
  reps?: number | null
  rir?: number | null
  tag?: string
  weight?: number | null
}

type ExerciseFixture = {
  exerciseId?: string
  name?: string
  sets: SetFixture[]
  variationId?: string | null
  variationName?: string
}

function log(day: string, exercises: ExerciseFixture[], workout = "Push A"): ExercisePoolLogRecord {
  return {
    exerciseSnapshot: exercises.map((exercise) => ({
      exercise: { id: exercise.exerciseId ?? "exercise-bench", name: exercise.name ?? "Bench Press" },
      sets: exercise.sets.map((set, index) => ({
        actualReps: set.reps === undefined ? 8 : set.reps,
        completed: set.completed ?? true,
        intensityTag: set.tag,
        rir: set.rir,
        setNumber: index + 1,
        weight: set.weight === undefined ? 60 : set.weight,
      })),
      variation: exercise.variationId === null
        ? undefined
        : {
          id: exercise.variationId ?? "variation-barbell",
          isDefault: exercise.variationName == null,
          name: exercise.variationName ?? "Default",
        },
    })),
    programId: "program-1",
    startedAt: new Date(`${day}T10:00:00.000Z`),
    workoutSnapshot: { name: workout, programId: "program-1" },
  }
}

describe("buildExercisePool", () => {
  it("EP-001: discovers an exercise from the act of training it", () => {
    const pool = buildExercisePool([log(INSIDE_WINDOW, [{ sets: [{ reps: 8, weight: 60 }] }])], NOW)

    expect(pool).toHaveLength(1)
    expect(pool[0]).toMatchObject({
      dataStatus: "active",
      name: "Bench Press",
      totalSessions: 1,
      variationId: "variation-barbell",
    })
  })

  it("EP-001: keeps two variations of one exercise apart", () => {
    const pool = buildExercisePool([
      log(INSIDE_WINDOW, [
        { sets: [{ reps: 3, weight: 90 }], variationId: "variation-barbell", variationName: "Barbell" },
        { sets: [{ reps: 10, weight: 30 }], variationId: "variation-dumbbell", variationName: "Dumbbell" },
      ]),
    ], NOW)

    expect(pool.map((entry) => [entry.name, entry.historicalMaxWeight])).toEqual([
      ["Bench Press (Barbell)", 90],
      ["Bench Press (Dumbbell)", 30],
    ])
  })

  it("keeps one entry across a rename, labelled with the latest name", () => {
    const pool = buildExercisePool([
      log("2026-11-01", [{ name: "Bench Press", sets: [{ reps: 5, weight: 80 }] }]),
      log(INSIDE_WINDOW, [{ name: "Barbell Bench Press", sets: [{ reps: 5, weight: 85 }] }]),
    ], NOW)

    expect(pool).toHaveLength(1)
    expect(pool[0]).toMatchObject({ historicalMaxWeight: 85, name: "Barbell Bench Press", totalSessions: 2 })
  })

  it("orders the pool by what was trained most recently", () => {
    const pool = buildExercisePool([
      log(OUTSIDE_WINDOW, [{ exerciseId: "exercise-squat", name: "Squat", sets: [{ weight: 100 }], variationId: "variation-squat" }]),
      log(INSIDE_WINDOW, [{ sets: [{ weight: 60 }] }]),
    ], NOW)

    expect(pool.map((entry) => entry.name)).toEqual(["Bench Press", "Squat"])
  })
})

describe("records and recent range", () => {
  it("EP-003: reports the record with the reps and date that earned it", () => {
    const profile = buildVariationProfile([
      log("2026-11-10", [{ sets: [{ reps: 3, weight: 90 }] }]),
      log(INSIDE_WINDOW, [{ sets: [{ reps: 8, weight: 80 }] }]),
    ], "variation-barbell", NOW)

    expect(profile).toMatchObject({
      historicalMaxWeight: 90,
      maxWeightAchievedAt: "2026-11-10T10:00:00.000Z",
      maxWeightReps: 3,
    })
  })

  it("keeps an all-time record that predates the recent window", () => {
    const profile = buildVariationProfile([
      log(OUTSIDE_WINDOW, [{ sets: [{ reps: 3, weight: 120 }] }]),
      log(INSIDE_WINDOW, [{ sets: [{ reps: 8, weight: 80 }] }]),
    ], "variation-barbell", NOW)

    // The record stands; only the recent range narrows to what is still current.
    expect(profile).toMatchObject({
      historicalMaxWeight: 120,
      recentWorkingMaxWeight: 80,
    })
  })

  it("EP-009/FR-047: calls an exercise stale once nothing recent is left", () => {
    const profile = buildVariationProfile([log(OUTSIDE_WINDOW, [{ sets: [{ weight: 80 }] }])], "variation-barbell", NOW)

    expect(profile).toMatchObject({
      dataStatus: "stale",
      hasRecentLoadEvidence: false,
      recentWorkingMaxWeight: null,
    })
  })

  it("WSP-03: leaves a warm-up out of the range while keeping it in raw history", () => {
    const profile = buildVariationProfile([
      log(INSIDE_WINDOW, [{ sets: [{ reps: 15, tag: "warmup", weight: 20 }, { reps: 8, tag: "top_set", weight: 80 }] }]),
    ], "variation-barbell", NOW)

    expect(profile).toMatchObject({
      historicalMinWeight: 80,
      recentWorkingMinWeight: 80,
      workingRangeConfirmed: true,
    })
    // Still visible as something that happened, just not as performance.
    expect(profile?.lastSessionSets.map((set) => [set.weight, set.classification])).toEqual([
      [20, "warmup"],
      [80, "working"],
    ])
  })

  it("keeps a drop set as a record but out of the working range", () => {
    const profile = buildVariationProfile([
      log(INSIDE_WINDOW, [{ sets: [{ reps: 8, tag: "top_set", weight: 80 }, { reps: 6, tag: "drop_set", weight: 50 }] }]),
    ], "variation-barbell", NOW)

    expect(profile).toMatchObject({ historicalMinWeight: 50, recentWorkingMinWeight: 80 })
  })

  it("FR-049: reports null rather than zero when there is no load to report", () => {
    const profile = buildVariationProfile([
      log(INSIDE_WINDOW, [{ sets: [{ reps: 12, weight: null }] }]),
    ], "variation-barbell", NOW)

    expect(profile).toMatchObject({
      bestEstimated1RM: null,
      dataStatus: "active",
      historicalMaxWeight: null,
      hasRecentLoadEvidence: false,
      totalSessions: 1,
    })
  })
})

describe("provenance", () => {
  it("WSP-07: reports an untagged range as observed, never confirmed", () => {
    // The ramp-up from the SRS: nothing here says which of these is a warm-up.
    const profile = buildVariationProfile([
      log(INSIDE_WINDOW, [{ sets: [
        { reps: 15, weight: 20 },
        { reps: 12, weight: 40 },
        { reps: 12, weight: 60 },
        { reps: 8, weight: 80 },
        { reps: 3, weight: 90 },
      ] }]),
    ], "variation-barbell", NOW)

    expect(profile).toMatchObject({
      classificationCoverage: 0,
      recentWorkingMaxWeight: 90,
      recentWorkingMinWeight: 20,
      workingRangeConfirmed: false,
    })
  })

  it("WSP-08: reports partial coverage for a session only half classified", () => {
    const profile = buildVariationProfile([
      log(INSIDE_WINDOW, [{ sets: [{ tag: "top_set", weight: 80 }, { weight: 60 }] }]),
    ], "variation-barbell", NOW)

    expect(profile).toMatchObject({ classificationCoverage: 0.5, workingRangeConfirmed: false })
  })

  it("FR-034: refuses to prescribe from history with no variation of its own", () => {
    const pool = buildExercisePool([log(INSIDE_WINDOW, [{ sets: [{ weight: 80 }], variationId: null }])], NOW)

    expect(pool[0]).toMatchObject({ hasRecentLoadEvidence: false, variationId: null })
    // And it cannot be addressed as a variation at all.
    expect(buildVariationProfile([log(INSIDE_WINDOW, [{ sets: [{ weight: 80 }], variationId: null }])], "exercise-bench", NOW))
      .toBeNull()
  })
})

describe("sessions", () => {
  it("WSP-04: counts a session the trainee skipped entirely as untrained", () => {
    const profile = buildVariationProfile([
      log(INSIDE_WINDOW, [{ sets: [{ completed: false, weight: 120 }] }]),
    ], "variation-barbell", NOW)

    expect(profile).toMatchObject({
      dataStatus: "unknown",
      historicalMaxWeight: null,
      lastPerformedAt: null,
      lastSessionSets: [],
      totalSessions: 0,
    })
  })

  it("FR-029: returns the last session's performed sets with their effort", () => {
    const profile = buildVariationProfile([
      log("2026-11-01", [{ sets: [{ reps: 10, weight: 70 }] }]),
      log(INSIDE_WINDOW, [{ sets: [
        { reps: 12, rir: 3, weight: 60 },
        { reps: 8, rir: 1, weight: 80 },
        { completed: false, reps: null, weight: 90 },
      ] }]),
    ], "variation-barbell", NOW)

    expect(profile?.lastPerformance).toEqual({
      performedAt: "2026-11-20T10:00:00.000Z",
      reps: 8,
      rir: 1,
      weight: 80,
    })
    expect(profile?.lastSessionSets).toHaveLength(2)
  })
})

describe("buildVariationHistory", () => {
  const logs = [
    log("2026-11-01", [{ sets: [{ reps: 8, weight: 70 }] }], "Push A"),
    log("2026-11-10", [{ sets: [{ reps: 8, weight: 75 }] }], "Push B"),
    log(INSIDE_WINDOW, [{ sets: [{ reps: 8, weight: 80 }] }], "Push C"),
  ]

  it("EP-002: returns sessions newest first, with their workout context", () => {
    const history = buildVariationHistory(logs, "variation-barbell", { limit: 10, offset: 0 })

    expect(history?.total).toBe(3)
    expect(history?.sessions.map((session) => [session.workoutName, session.maxWeight])).toEqual([
      ["Push C", 80],
      ["Push B", 75],
      ["Push A", 70],
    ])
    expect(history?.sessions[0]).toMatchObject({ programId: "program-1", volume: 640 })
  })

  it("FR-031: pages without losing the total", () => {
    const history = buildVariationHistory(logs, "variation-barbell", { limit: 2, offset: 2 })

    expect(history?.total).toBe(3)
    expect(history?.sessions.map((session) => session.workoutName)).toEqual(["Push A"])
  })

  it("returns nothing for a variation the trainee has never logged", () => {
    expect(buildVariationHistory(logs, "variation-never-trained", { limit: 10, offset: 0 })).toBeNull()
  })
})

describe("buildCapabilityInputs", () => {
  it("EP-008: offers only recent, range-eligible sets as current evidence", () => {
    const capability = buildCapabilityInput([
      log(OUTSIDE_WINDOW, [{ sets: [{ reps: 3, weight: 120 }] }]),
      log(INSIDE_WINDOW, [{ sets: [{ reps: 15, tag: "warmup", weight: 20 }, { reps: 8, weight: 80 }] }]),
    ], "variation-barbell", NOW)

    expect(capability.recentObservations.map((observation) => observation.weight)).toEqual([80])
    // The all-time best stays available for when nothing recent is left.
    expect(capability.historicalBest?.weight).toBe(120)
  })

  it("EP-011: reports no evidence for an exercise never trained", () => {
    const capability = buildCapabilityInput([log(INSIDE_WINDOW, [{ sets: [{ weight: 80 }] }])], "variation-squat", NOW)

    expect(capability).toEqual({ historicalBest: null, recentObservations: [], variationId: null })
  })

  it("EP-018: answers for several variations from one pass over the history", () => {
    const capabilities = buildCapabilityInputs([
      log(INSIDE_WINDOW, [
        { sets: [{ reps: 8, weight: 80 }], variationId: "variation-barbell", variationName: "Barbell" },
        { sets: [{ reps: 10, weight: 30 }], variationId: "variation-dumbbell", variationName: "Dumbbell" },
      ]),
    ], ["variation-barbell", "variation-dumbbell", "variation-squat"], NOW)

    expect(capabilities.get("variation-barbell")?.recentObservations).toHaveLength(1)
    expect(capabilities.get("variation-dumbbell")?.recentObservations).toHaveLength(1)
    expect(capabilities.get("variation-squat")).toMatchObject({ variationId: null })
  })
})
