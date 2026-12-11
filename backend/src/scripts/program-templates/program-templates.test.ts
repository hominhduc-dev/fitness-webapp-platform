import { SetIntensityTag } from "@prisma/client"
import { describe, expect, it } from "vitest"

import { buildTemplateProgramData, resolveSlot, rirFromRpe, type LibraryVariation } from "./build"
import { PROGRAM_TEMPLATE_CATALOG, SLOTS, listCatalogSlots } from "./catalog"

function variation(overrides: Partial<LibraryVariation> & Pick<LibraryVariation, "id" | "exerciseName">): LibraryVariation {
  return { equipment: null, isDefault: false, sortOrder: 0, variationName: "Default", ...overrides }
}

type BuiltSet = { intensityTag: SetIntensityTag | null; rir: number; targetReps: number; targetRepsMin: number | null }
type BuiltWorkout = {
  exercises: { create: Array<{ notes: string | null; sets: { create: BuiltSet[] }; variationId: string }> }
  name: string
  scheduledDay: number
  weekIndex: number
}

function build(templateKey: string) {
  const template = PROGRAM_TEMPLATE_CATALOG.find((item) => item.key === templateKey)!
  const resolved = new Map(listCatalogSlots().map((slot) => [slot.key, `var-${slot.key}`]))
  const data = buildTemplateProgramData(template, resolved, { authorId: "coach-1", publish: true })
  return { data, workouts: (data.workouts as { create: BuiltWorkout[] }).create }
}

describe("program template catalog", () => {
  it("covers every level, with unique keys and names", () => {
    expect(new Set(PROGRAM_TEMPLATE_CATALOG.map((template) => template.difficulty))).toEqual(new Set(["beginner", "intermediate", "advanced"]))
    expect(new Set(PROGRAM_TEMPLATE_CATALOG.map((template) => template.key)).size).toBe(PROGRAM_TEMPLATE_CATALOG.length)
    expect(new Set(PROGRAM_TEMPLATE_CATALOG.map((template) => template.name)).size).toBe(PROGRAM_TEMPLATE_CATALOG.length)
  })

  it("says an influencer-style plan is not the athlete's official program", () => {
    PROGRAM_TEMPLATE_CATALOG.filter((template) => template.key.startsWith("style-"))
      .forEach((template) => expect(template.description).toMatch(/không phải giáo án chính thức/))
  })

  it.each(PROGRAM_TEMPLATE_CATALOG.map((template) => [template.key, template] as const))("%s is internally consistent", (_key, template) => {
    const days = template.workouts.map((workout) => workout.scheduledDay)
    expect(new Set(days).size).toBe(days.length)
    days.forEach((day) => expect(day).toBeGreaterThanOrEqual(0))
    days.forEach((day) => expect(day).toBeLessThanOrEqual(6))

    if (template.deloadWeekIndex !== undefined) {
      // A deload anywhere but the last week would also take over every week after it.
      expect(template.deloadWeekIndex).toBe(template.durationWeeks - 1)
    }

    template.workouts.flatMap((workout) => workout.exercises).forEach((exercise) => {
      expect(exercise.sets).toBeGreaterThan(0)
      if (exercise.repsMin !== undefined) expect(exercise.repsMin).toBeLessThanOrEqual(exercise.reps)
      expect(exercise.rpe).toBeGreaterThanOrEqual(6)
      expect(exercise.rpe).toBeLessThanOrEqual(10)
    })
  })

  it("gives every slot a unique key and at least one alias", () => {
    const slots = listCatalogSlots()
    expect(new Set(slots.map((slot) => slot.key)).size).toBe(slots.length)
    slots.forEach((slot) => expect(slot.aliases.length).toBeGreaterThan(0))
  })

  it("never takes a heavy barbell compound to failure", () => {
    const heavy = new Set([SLOTS.backSquat.key, SLOTS.benchPress.key, SLOTS.barbellRow.key, SLOTS.rackPull.key, SLOTS.inclineBarbellPress.key, SLOTS.hackSquat.key, SLOTS.militaryPress.key])
    PROGRAM_TEMPLATE_CATALOG.flatMap((template) => template.workouts.flatMap((workout) => workout.exercises))
      .filter((exercise) => heavy.has(exercise.slot.key))
      .forEach((exercise) => {
        expect(exercise.failureLastSet).toBeFalsy()
        expect(exercise.dropSetLast).toBeFalsy()
      })
  })
})

describe("rirFromRpe", () => {
  it("leaves the reps in reserve RPE implies, rounding half points toward more", () => {
    expect([rirFromRpe(7), rirFromRpe(8), rirFromRpe(8.5), rirFromRpe(9), rirFromRpe(10)]).toEqual([3, 2, 2, 1, 0])
  })
})

describe("resolveSlot", () => {
  const slot = { aliases: ["barbell bench press", "bench press"], equipment: "barbell", key: "bench-press" }

  it("matches a name exactly, ignoring case and punctuation", () => {
    const library = [variation({ exerciseName: "Barbell Bench-Press", id: "v1" })]
    expect(resolveSlot(slot, library)).toMatchObject({ match: "exact", variationId: "v1" })
  })

  it("prefers an earlier alias over a later one", () => {
    const library = [
      variation({ exerciseName: "Bench Press", id: "generic" }),
      variation({ exerciseName: "Barbell Bench Press", id: "barbell" }),
    ]
    expect(resolveSlot(slot, library)).toMatchObject({ alias: "barbell bench press", variationId: "barbell" })
  })

  it("breaks ties by equipment, then the default variation", () => {
    const library = [
      variation({ equipment: "smith machine", exerciseName: "Bench Press", id: "smith", isDefault: true }),
      variation({ equipment: "barbell", exerciseName: "Bench Press", id: "bar" }),
    ]
    expect(resolveSlot(slot, library)).toMatchObject({ variationId: "bar" })
  })

  it("matches a curated display name", () => {
    const library = [variation({ displayName: "Barbell Bench Press", exerciseName: "bench press v. 2", id: "v1" })]
    expect(resolveSlot(slot, library)).toMatchObject({ match: "exact", variationId: "v1" })
  })

  it("falls back to word matching, flagged as fuzzy", () => {
    const library = [variation({ exerciseName: "barbell bench press (wide grip)", id: "wide" })]
    expect(resolveSlot(slot, library)).toMatchObject({ match: "fuzzy", variationId: "wide" })
  })

  it("reports a slot nothing matches", () => {
    expect(resolveSlot(slot, [variation({ exerciseName: "Leg Press", id: "lp" })])).toEqual({ match: "missing", slotKey: "bench-press" })
  })

  it("honours an override, but only to a variation in the shared library", () => {
    const library = [variation({ exerciseName: "Chest Press Machine", id: "machine" })]
    expect(resolveSlot(slot, library, "machine")).toMatchObject({ match: "override", variationId: "machine" })
    expect(resolveSlot(slot, library, "private-or-unknown")).toEqual({ match: "missing", slotKey: "bench-press" })
  })
})

describe("buildTemplateProgramData", () => {
  it("authors week 1 only for a plan without a deload, published under the author", () => {
    const { data, workouts } = build("beginner-full-body-3x")

    expect(data).toMatchObject({ createdById: "coach-1", difficulty: "beginner", duration: 8, isTemplate: true, workoutsPerWeek: 3 })
    expect(workouts.map((workout) => [workout.scheduledDay, workout.weekIndex])).toEqual([[1, 0], [3, 0], [5, 0]])
    const squat = workouts[0].exercises.create[0]
    expect(squat.variationId).toBe("var-back-squat")
    expect(squat.sets.create).toHaveLength(4)
    expect(squat.sets.create.every((set) => set.rir === 2 && set.targetReps === 10 && set.intensityTag === null)).toBe(true)
  })

  it("adds a lighter deload week on the last week", () => {
    const { workouts } = build("intermediate-push-pull-legs-6x")
    const normal = workouts.filter((workout) => workout.weekIndex === 0)
    const deload = workouts.filter((workout) => workout.weekIndex === 5)

    expect(normal).toHaveLength(6)
    expect(deload).toHaveLength(6)
    expect(deload[0].name).toBe("Push 1 · Deload")
    // Bench press: 3 sets at RIR 2 becomes 2 sets at RIR 4.
    expect(normal[0].exercises.create[0].sets.create).toHaveLength(3)
    expect(deload[0].exercises.create[0].sets.create.map((set) => set.rir)).toEqual([4, 4])
  })

  it("takes only the last set of an isolation exercise to failure, and never in the deload", () => {
    const { workouts } = build("advanced-hit-4x")
    const flyNormal = workouts.find((workout) => workout.weekIndex === 0 && workout.name === "Ngực & Tay trước")!.exercises.create[2]
    const flyDeload = workouts.find((workout) => workout.weekIndex === 5 && workout.name.startsWith("Ngực"))!.exercises.create[2]

    expect(flyNormal.sets.create.map((set) => [set.rir, set.intensityTag])).toEqual([[1, null], [0, SetIntensityTag.failure]])
    expect(flyDeload.sets.create.every((set) => set.intensityTag === null && set.rir > 0)).toBe(true)
  })

  it("ends a drop-set exercise on a tagged drop set", () => {
    const { workouts } = build("style-sam-sulek-bro-split-5x")
    const lateralRaise = workouts.find((workout) => workout.weekIndex === 0 && workout.name === "Vai")!.exercises.create[1]

    expect(lateralRaise.sets.create.map((set) => [set.rir, set.intensityTag])).toEqual([
      [1, null], [1, null], [1, null], [1, null], [0, SetIntensityTag.drop_set],
    ])
  })

  it("refuses to build with an unresolved slot", () => {
    const template = PROGRAM_TEMPLATE_CATALOG[0]
    expect(() => buildTemplateProgramData(template, new Map(), { authorId: "coach-1", publish: false })).toThrow(/not resolved/)
  })
})
