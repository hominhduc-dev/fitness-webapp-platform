import type { Prisma } from "@prisma/client"

import {
  groundPrescribedWeight,
  prescribeInitialLoad,
  resolveCapabilityReference,
} from "../domain/capability-reference"
import { resolveLoadIncrement } from "../domain/load-increment"
import type { SerializedProfile } from "./auth.service"
import { NotFoundError } from "./errors"
import {
  buildCapabilityInputs,
  buildExercisePool,
  buildVariationHistory,
  buildVariationProfile,
  type ExercisePoolLogRecord,
} from "./fitness-data/shared/exercise-pool"
import { assertCoach, assertCoachOwnsTrainee, assertTrainee, ensurePrisma } from "./fitness-data/shared/guards"

/**
 * The trainee's exercise pool, read straight from their workout history.
 *
 * No table of its own and no materialized aggregate: the read model in
 * `shared/exercise-pool` recomputes everything from the immutable snapshots, so a
 * deleted log needs no invalidation anywhere and a coach editing a program cannot
 * move a number the trainee already earned.
 *
 * Role enforcement sits here, not in the route, so an AI tool call or a script
 * reaches the same check.
 */

const poolLogSelect = {
  exerciseSnapshot: true,
  programId: true,
  startedAt: true,
  workoutSnapshot: true,
} satisfies Prisma.WorkoutLogSelect

/**
 * The trainee's whole history. Unbounded on purpose: a personal record is defined
 * over everything they have ever logged, and cutting the query would silently cap
 * it. Worth revisiting against a real benchmark, not a guess — see EP-018.
 */
async function loadPoolLogs(userId: string): Promise<ExercisePoolLogRecord[]> {
  const db = ensurePrisma()

  return db.workoutLog.findMany({
    orderBy: { startedAt: "desc" },
    select: poolLogSelect,
    where: { userId },
  })
}

/** Every exercise this trainee has trained, most recently trained first. */
async function getExercisePoolForCurrentTrainee(profile: SerializedProfile) {
  assertTrainee(profile)

  return { exercises: buildExercisePool(await loadPoolLogs(profile.id)) }
}

/** A coach may ground a program in the history of a trainee they coach. */
async function getExercisePoolForCoachTrainee(profile: SerializedProfile, traineeId: string) {
  assertCoach(profile)
  await assertCoachOwnsTrainee(profile.id, traineeId)

  return { exercises: buildExercisePool(await loadPoolLogs(traineeId)) }
}

/** One exercise's performance profile, addressed by variation id. */
async function getVariationProfileForCurrentTrainee(profile: SerializedProfile, variationId: string) {
  assertTrainee(profile)

  const profileData = buildVariationProfile(await loadPoolLogs(profile.id), variationId)

  if (!profileData) {
    throw new NotFoundError("Trainee chưa có dữ liệu tập luyện cho bài tập này.")
  }

  return profileData
}

/** One exercise's session-by-session history, newest first. */
async function getVariationHistoryForCurrentTrainee(
  profile: SerializedProfile,
  variationId: string,
  page: { limit: number; offset: number },
) {
  assertTrainee(profile)

  const history = buildVariationHistory(await loadPoolLogs(profile.id), variationId, page)

  if (!history) {
    throw new NotFoundError("Trainee chưa có dữ liệu tập luyện cho bài tập này.")
  }

  return history
}

/**
 * RIR to assume when the generator did not say. The same default the overload
 * engine uses, so a first session and its follow-up are programmed to one standard.
 */
const DEFAULT_TARGET_RIR = 2

type GeneratedExercise = {
  reps: number
  rir?: number | null
  variationId: string
  weight?: number | null
}

/**
 * Replace the weights a generator proposed with weights the trainee's own history
 * supports (EP-012, EP-013, EP-014).
 *
 * The model keeps the exercise, the sets and the reps; the load is decided here.
 * Where there is no evidence the weight comes back `null` — the first session
 * establishes it, exactly as `establish_baseline` already intends — rather than
 * shipping a number nobody can justify.
 *
 * One pass over the history for the whole program (EP-018), and one query for the
 * equipment grids, so the cost does not scale with the number of exercises.
 */
async function groundGeneratedWeights(
  userId: string,
  exercises: readonly GeneratedExercise[],
  now = new Date(),
) {
  if (exercises.length === 0) return []

  const db = ensurePrisma()
  const variationIds = Array.from(new Set(exercises.map((exercise) => exercise.variationId)))
  const [logs, variations] = await Promise.all([
    loadPoolLogs(userId),
    db.variation.findMany({
      select: { equipment: true, id: true, loadIncrementKg: true },
      where: { id: { in: variationIds } },
    }),
  ])

  const capabilities = buildCapabilityInputs(logs, variationIds, now)
  const increments = new Map(variations.map((variation) => [
    variation.id,
    resolveLoadIncrement(variation.loadIncrementKg, variation.equipment),
  ]))

  return exercises.map((exercise) => {
    const target = { reps: exercise.reps, rir: exercise.rir ?? DEFAULT_TARGET_RIR }
    const capability = resolveCapabilityReference(
      capabilities.get(exercise.variationId) ?? { historicalBest: null, recentObservations: [], variationId: null },
      target,
    )
    const prescription = prescribeInitialLoad(
      capability,
      target,
      increments.get(exercise.variationId) ?? null,
    )

    return { ...groundPrescribedWeight(exercise.weight, prescription), variationId: exercise.variationId }
  })
}

export {
  getExercisePoolForCoachTrainee,
  getExercisePoolForCurrentTrainee,
  getVariationHistoryForCurrentTrainee,
  getVariationProfileForCurrentTrainee,
  groundGeneratedWeights,
}
