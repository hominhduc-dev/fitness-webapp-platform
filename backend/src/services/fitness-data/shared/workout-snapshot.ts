import type { Prisma } from "@prisma/client"

import { countsTowardRecords } from "../../../domain/working-set-policy"
import { getBestE1RMFromSets } from "./e1rm"

/**
 * Readers for the exercise snapshot stored on every `WorkoutLog`.
 *
 * The snapshot is a JSON copy of the workout as it was when the trainee performed
 * it, so history stays correct after a coach edits or deletes the program. Being
 * JSON, it is untyped at the database boundary and may have been written by an
 * older version of the app — every accessor here therefore returns `undefined`
 * rather than throwing on a shape it does not recognise.
 */

type WorkoutLogSnapshotSet = {
  actualReps?: number | null
  completed?: boolean
  /** The method the coach prescribed for this set, copied from the plan. */
  intensityTag?: string | null
  rir?: number | null
  setNumber?: number | null
  targetRepsMin?: number | null
  targetReps?: number | null
  /** The effort the coach prescribed for this set, copied from the plan; `rir` is what was logged. */
  targetRir?: number | null
  /** The load the coach prescribed; `weight` is what was lifted. Absent on a set the trainee added. */
  targetWeight?: number | null
  /** The rep cadence prescribed for this set, copied from the plan, e.g. "3-1-1-0". */
  tempo?: string | null
  weight?: number | null
}

type WorkoutLogSnapshotExercise = {
  /** The program slot the exercise was trained from. */
  id?: string | null
  exercise?: {
    id?: string | null
    muscleGroup?: string | null
    name?: string | null
  } | null
  variation?: {
    activityType?: string | null
    id?: string | null
    isDefault?: boolean | null
    name?: string | null
    primaryMuscles?: string[] | null
    secondaryMuscles?: string[] | null
  } | null
  sets?: WorkoutLogSnapshotSet[] | null
}

function toFiniteNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function parseWorkoutLogSnapshotExercises(snapshot: Prisma.JsonValue | null) {
  if (!Array.isArray(snapshot)) {
    return [] as WorkoutLogSnapshotExercise[]
  }

  return snapshot.filter((item): item is WorkoutLogSnapshotExercise => typeof item === "object" && item !== null)
}

function getSnapshotExerciseId(exercise: WorkoutLogSnapshotExercise) {
  const exerciseId = exercise.exercise?.id?.trim()
  return exerciseId || undefined
}

/**
 * The display name for analytics grouping: "Bench Press (Incline)", or just
 * "Bench Press" when the variation is the default one.
 */
function getSnapshotExerciseName(exercise: WorkoutLogSnapshotExercise) {
  const baseName = exercise.exercise?.name?.trim()

  if (!baseName) {
    return undefined
  }

  const variationName = exercise.variation?.name?.trim()
  const isDefaultVariation =
    exercise.variation?.isDefault === true || !variationName || variationName.toLowerCase() === "default"

  if (isDefaultVariation) {
    return baseName
  }

  return `${baseName} (${variationName})`
}

function getSnapshotVariationId(exercise: WorkoutLogSnapshotExercise) {
  const variationId = exercise.variation?.id?.trim()
  return variationId || undefined
}

function getSnapshotPrimaryMuscles(exercise: WorkoutLogSnapshotExercise) {
  return (exercise.variation?.primaryMuscles ?? []).filter(
    (muscle): muscle is string => typeof muscle === "string" && muscle.trim().length > 0,
  )
}

function getSnapshotSecondaryMuscles(exercise: WorkoutLogSnapshotExercise) {
  return (exercise.variation?.secondaryMuscles ?? []).filter(
    (muscle): muscle is string => typeof muscle === "string" && muscle.trim().length > 0,
  )
}

function getSnapshotMuscleGroup(exercise: WorkoutLogSnapshotExercise) {
  const muscleGroup = exercise.exercise?.muscleGroup?.trim()
  return muscleGroup || undefined
}

/**
 * Heaviest record-eligible set, used for personal records and strength progression.
 *
 * Eligibility comes from `working-set-policy`, the same rule `getSnapshotMaxE1RM`
 * applies, so the two can no longer disagree about a session.
 */
function getSnapshotMaxWeight(exercise: WorkoutLogSnapshotExercise) {
  let maxWeight: number | undefined

  for (const set of exercise.sets ?? []) {
    if (!countsTowardRecords(set)) {
      continue
    }

    const weight = toFiniteNumber(set?.weight)

    if (weight == null || weight <= 0) {
      continue
    }

    maxWeight = maxWeight == null ? weight : Math.max(maxWeight, weight)
  }

  return maxWeight
}

/** Best estimated 1-rep max across the record-eligible sets in this exercise. */
function getSnapshotMaxE1RM(exercise: WorkoutLogSnapshotExercise) {
  return getBestE1RMFromSets(exercise.sets ?? [])
}

/** Total volume (weight × reps) for all completed sets in this exercise. */
function getSnapshotExerciseVolume(exercise: WorkoutLogSnapshotExercise) {
  let volume = 0

  for (const set of exercise.sets ?? []) {
    if (set?.completed === false) continue

    const weight = toFiniteNumber(set?.weight)
    if (weight == null || weight <= 0) continue

    const reps = toFiniteNumber(set?.actualReps) ?? toFiniteNumber(set?.targetReps) ?? 0
    if (reps <= 0) continue

    volume += weight * reps
  }

  return volume
}

export {
  getSnapshotExerciseId,
  getSnapshotExerciseName,
  getSnapshotExerciseVolume,
  getSnapshotMaxE1RM,
  getSnapshotMaxWeight,
  getSnapshotMuscleGroup,
  getSnapshotPrimaryMuscles,
  getSnapshotSecondaryMuscles,
  getSnapshotVariationId,
  parseWorkoutLogSnapshotExercises,
  toFiniteNumber,
}
export type { WorkoutLogSnapshotExercise, WorkoutLogSnapshotSet }
