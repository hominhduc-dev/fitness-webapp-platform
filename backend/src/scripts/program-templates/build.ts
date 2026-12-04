/**
 * Pure parts of the template seed: matching catalog slots to library
 * variations, and turning a template definition into Prisma create data.
 * Kept free of the database so both are unit-tested.
 */
import { SetIntensityTag, type Prisma } from "@prisma/client"

import type { ExerciseSlot, PlannedExercise, ProgramTemplateDefinition } from "./catalog"

type LibraryVariation = {
  displayName?: string | null
  equipment?: string | null
  exerciseName: string
  id: string
  isDefault: boolean
  sortOrder: number
  variationName: string
}

type SlotResolution =
  | { alias?: string; label: string; match: "exact" | "fuzzy" | "override"; slotKey: string; variationId: string }
  | { match: "missing"; slotKey: string }

/** Case, accents-as-typed, punctuation and spacing do not count. */
function normalizeName(value: string) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

function tokens(value: string) {
  return normalizeName(value).split(" ").filter(Boolean)
}

function describeVariation(variation: LibraryVariation) {
  const name = variation.displayName?.trim() || variation.exerciseName
  return variation.isDefault || normalizeName(variation.variationName) === normalizeName(name)
    ? name
    : `${name} (${variation.variationName})`
}

function candidateNames(variation: LibraryVariation) {
  return [
    variation.exerciseName,
    variation.displayName ?? "",
    `${variation.exerciseName} ${variation.variationName}`,
    variation.variationName,
  ]
    .map(normalizeName)
    .filter(Boolean)
}

/**
 * Among several matches: the slot's equipment, then the exercise's default
 * variation, then the plainest name. Sorted fully so a rerun always picks the
 * same one.
 */
function pickBest(matches: LibraryVariation[], equipment?: string) {
  const wanted = equipment ? normalizeName(equipment) : ""
  const score = (variation: LibraryVariation) =>
    (wanted && normalizeName(variation.equipment ?? "").includes(wanted) ? 0 : 1) * 4 + (variation.isDefault ? 0 : 1) * 2

  return matches
    .slice()
    .sort(
      (left, right) =>
        score(left) - score(right) ||
        left.exerciseName.length - right.exerciseName.length ||
        left.sortOrder - right.sortOrder ||
        left.id.localeCompare(right.id),
    )[0]
}

/**
 * Resolves one slot. Exact name matches win over everything, alias by alias in
 * catalog order. Only when no alias matches exactly does a fuzzy pass run, where
 * every word of the alias appears in the exercise's name; those are flagged so
 * the dry-run report gets a second look.
 */
function resolveSlot(slotDefinition: ExerciseSlot, library: LibraryVariation[], override?: string): SlotResolution {
  if (override) {
    const variation = library.find((item) => item.id === override)
    return variation
      ? { label: describeVariation(variation), match: "override", slotKey: slotDefinition.key, variationId: variation.id }
      : { match: "missing", slotKey: slotDefinition.key }
  }

  for (const alias of slotDefinition.aliases) {
    const wanted = normalizeName(alias)
    const exact = library.filter((variation) => candidateNames(variation).includes(wanted))
    if (exact.length > 0) {
      const best = pickBest(exact, slotDefinition.equipment)
      return { alias, label: describeVariation(best), match: "exact", slotKey: slotDefinition.key, variationId: best.id }
    }
  }

  for (const alias of slotDefinition.aliases) {
    const wanted = tokens(alias)
    const fuzzy = library.filter((variation) =>
      [variation.exerciseName, variation.displayName ?? ""].some((name) => {
        const have = new Set(tokens(name))
        return wanted.every((token) => have.has(token))
      }),
    )
    if (fuzzy.length > 0) {
      const best = pickBest(fuzzy, slotDefinition.equipment)
      return { alias, label: describeVariation(best), match: "fuzzy", slotKey: slotDefinition.key, variationId: best.id }
    }
  }

  return { match: "missing", slotKey: slotDefinition.key }
}

/** RPE 8 leaves 2 reps in the tank; half points round toward more reserve. */
function rirFromRpe(rpe: number) {
  return Math.max(0, Math.round(10 - rpe))
}

function buildSets(exercise: PlannedExercise, deload: boolean) {
  const setCount = deload ? Math.max(1, Math.round(exercise.sets * 0.6)) : exercise.sets
  const baseRir = rirFromRpe(exercise.rpe)

  return Array.from({ length: setCount }, (_, index) => {
    const isLast = index === setCount - 1
    const pushesLastSet = exercise.failureLastSet || exercise.dropSetLast
    const toZero = !deload && pushesLastSet && isLast
    // Only the last set of such an exercise goes to zero; the ones before it
    // keep a rep back, or the last set would be done on an empty tank.
    const rir = deload ? Math.min(4, baseRir + 2) : toZero ? 0 : pushesLastSet ? Math.max(1, baseRir) : baseRir
    const intensityTag = !toZero ? null : exercise.dropSetLast ? SetIntensityTag.drop_set : SetIntensityTag.failure

    return {
      intensityTag,
      rir,
      setNumber: index + 1,
      targetReps: exercise.reps,
      targetRepsMin: exercise.repsMin ?? null,
    }
  })
}

function buildWeek(template: ProgramTemplateDefinition, resolved: ReadonlyMap<string, string>, weekIndex: number, deload: boolean) {
  return template.workouts.map((workout) => ({
    duration: workout.durationMinutes,
    exercises: {
      create: workout.exercises.map((exercise, index) => {
        const variationId = resolved.get(exercise.slot.key)
        if (!variationId) {
          throw new Error(`Slot "${exercise.slot.key}" is not resolved.`)
        }

        return {
          notes: deload ? "Tuần deload: nhẹ hơn, dừng xa thất bại." : exercise.notes ?? null,
          order: index + 1,
          restTime: exercise.restSeconds,
          sets: { create: buildSets(exercise, deload) },
          variationId,
        }
      }),
    },
    kind: workout.kind,
    name: deload ? `${workout.name} · Deload` : workout.name,
    scheduledDay: workout.scheduledDay,
    weekIndex,
  }))
}

/**
 * Week 1, which repeats for the whole block, plus the deload week when the
 * template has one. The week after a deload would need re-authoring to go back
 * to normal, which is why the catalog places deloads on the final week.
 */
function buildTemplateProgramData(
  template: ProgramTemplateDefinition,
  resolved: ReadonlyMap<string, string>,
  options: { authorId: string; publish: boolean },
): Prisma.ProgramUncheckedCreateInput {
  const workouts = buildWeek(template, resolved, 0, false)
  if (template.deloadWeekIndex !== undefined) {
    workouts.push(...buildWeek(template, resolved, template.deloadWeekIndex, true))
  }

  return {
    createdById: options.authorId,
    description: template.description,
    difficulty: template.difficulty,
    duration: template.durationWeeks,
    goal: template.goal,
    isTemplate: options.publish,
    name: template.name,
    workouts: { create: workouts },
    workoutsPerWeek: template.workouts.length,
  }
}

export { buildTemplateProgramData, normalizeName, resolveSlot, rirFromRpe }
export type { LibraryVariation, SlotResolution }
