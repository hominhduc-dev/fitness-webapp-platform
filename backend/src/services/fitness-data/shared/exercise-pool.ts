import type { Prisma } from "@prisma/client"

import type { CapabilityInput, CapabilityObservation } from "../../../domain/capability-reference"
import { RECENT_PERFORMANCE_WINDOW_DAYS } from "../../../domain/performance-window"
import {
  classifySet,
  countsTowardRecords,
  countsTowardWorkingRange,
  isPerformed,
  performedReps,
  setLoad,
  type SetClassification,
} from "../../../domain/working-set-policy"
import { exerciseRecordKey } from "./analytics"
import {
  getSnapshotExerciseId,
  getSnapshotExerciseName,
  getSnapshotVariationId,
  parseWorkoutLogSnapshotExercises,
  type WorkoutLogSnapshotExercise,
} from "./workout-snapshot"
import { calculateE1RM } from "./e1rm"

/**
 * The trainee's exercise pool: what they have trained, at what loads, and whether
 * those numbers still describe them.
 *
 * Derived, never stored. Every figure here is recomputed from `WorkoutLog`
 * snapshots on read, which is what makes a deleted log correct itself — erase the
 * session where a weight was mistyped and the record goes back to the real one,
 * with no stored aggregate left disagreeing.
 *
 * Eligibility comes from `working-set-policy`, so a figure shown here is the same
 * figure the progress screen and the AI coach see.
 *
 * Observed is not confirmed. Only 1.44% of logged sets carry an `intensityTag`, so
 * a weight range built from real history is mostly made of sets nobody classified.
 * The range therefore ships with `classificationCoverage` and
 * `workingRangeConfirmed` beside it, and a consumer must not present an
 * unconfirmed range as the weight the trainee trains at.
 *
 * Pure: takes already-fetched rows, returns plain data. No Prisma, no auth, no I/O.
 */

type ExercisePoolLogRecord = {
  exerciseSnapshot: Prisma.JsonValue | null
  programId: string | null
  startedAt: Date
  workoutSnapshot: Prisma.JsonValue | null
}

/**
 * - `active` — trained inside the recent window, so the numbers still describe the trainee.
 * - `stale` — trained, but not recently enough to prescribe from without re-testing.
 * - `unknown` — never trained; nothing here but the exercise's name.
 */
type PoolDataStatus = "active" | "stale" | "unknown"

/**
 * A set as the pool reports it, with the policy's verdict already attached.
 *
 * The verdict is computed here, at the one place that still holds the raw snapshot
 * set, and travels with the set from then on. Consumers — including the rest of
 * this file — read `eligibleFor…` instead of re-deriving eligibility, which is how
 * four disagreeing copies of that rule came about in the first place.
 */
type PoolSet = {
  classification: SetClassification
  /** May set a record: performed, loaded, reps logged, and not a warm-up. */
  eligibleForRecords: boolean
  /** May shape the working range: record-eligible, and not a drop set either. */
  eligibleForWorkingRange: boolean
  intensityTag: string | null
  /** False means the trainee skipped it: kept in raw history, counted nowhere. */
  performed: boolean
  reps: number | null
  rir: number | null
  setNumber: number
  tempo: string | null
  weight: number | null
}

type PoolSession = {
  bestE1RM: number | null
  maxWeight: number | null
  programId: string | null
  sets: PoolSet[]
  startedAt: string
  volume: number
  workoutName: string | null
}

type VariationPerformanceProfile = {
  bestEstimated1RM: number | null
  /** Share of performed sets in the recent window whose classification is known, 0–1. */
  classificationCoverage: number | null
  dataStatus: PoolDataStatus
  exerciseId: string | null
  historicalMaxWeight: number | null
  historicalMinWeight: number | null
  lastPerformance: { performedAt: string; reps: number; rir: number | null; weight: number } | null
  lastPerformedAt: string | null
  lastSessionSets: PoolSet[]
  maxWeightAchievedAt: string | null
  maxWeightReps: number | null
  name: string
  /**
   * Recent, load-bearing evidence exists for this exercise.
   *
   * Not a veto: `capability-reference` may still prescribe from older evidence
   * under a discount. This says the evidence is current, which is what a UI should
   * show and what a prescription should prefer.
   */
  hasRecentLoadEvidence: boolean
  recentEstimated1RM: number | null
  recentWorkingMaxWeight: number | null
  recentWorkingMinWeight: number | null
  recentWindowDays: number
  totalSessions: number
  /**
   * Null for history written before variations were snapshotted. Such an entry can
   * be read, but never prescribed from: "Bench Press" alone does not say whether
   * the 90 kg was a barbell or a pair of dumbbells.
   */
  variationId: string | null
  workingRangeConfirmed: boolean
}

type PoolEntry = {
  exerciseId: string | null
  key: string
  name: string
  sessions: PoolSession[]
  variationId: string | null
}

function toFiniteNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

/** The workout the session belonged to, for history context (FR-027). */
function readWorkoutSnapshot(snapshot: Prisma.JsonValue | null) {
  if (typeof snapshot !== "object" || snapshot === null || Array.isArray(snapshot)) {
    return { name: null, programId: null }
  }

  const record = snapshot as Record<string, unknown>
  return {
    name: typeof record.name === "string" && record.name.trim() ? record.name.trim() : null,
    programId: typeof record.programId === "string" && record.programId.trim() ? record.programId.trim() : null,
  }
}

function toPoolSets(exercise: WorkoutLogSnapshotExercise): PoolSet[] {
  return (exercise.sets ?? []).flatMap((set, index) => {
    if (set == null) return []

    return [{
      classification: classifySet(set),
      eligibleForRecords: countsTowardRecords(set),
      eligibleForWorkingRange: countsTowardWorkingRange(set),
      intensityTag: typeof set.intensityTag === "string" ? set.intensityTag : null,
      performed: isPerformed(set),
      reps: performedReps(set),
      rir: toFiniteNumber(set.rir),
      setNumber: toFiniteNumber(set.setNumber) ?? index + 1,
      tempo: typeof set.tempo === "string" ? set.tempo : null,
      weight: setLoad(set),
    }]
  })
}

function toSession(exercise: WorkoutLogSnapshotExercise, log: ExercisePoolLogRecord): PoolSession {
  const sets = toPoolSets(exercise)
  const workout = readWorkoutSnapshot(log.workoutSnapshot)
  let maxWeight: number | null = null
  let bestE1RM: number | null = null
  let volume = 0

  for (const set of sets) {
    if (!set.eligibleForRecords || set.weight == null || set.reps == null) continue

    maxWeight = maxWeight == null ? set.weight : Math.max(maxWeight, set.weight)
    volume += set.weight * set.reps

    const e1rm = calculateE1RM(set.weight, set.reps, set.rir)
    if (e1rm != null) bestE1RM = bestE1RM == null ? e1rm : Math.max(bestE1RM, e1rm)
  }

  return {
    bestE1RM,
    maxWeight,
    programId: log.programId ?? workout.programId,
    sets,
    startedAt: log.startedAt.toISOString(),
    volume: Math.round(volume * 10) / 10,
    workoutName: workout.name,
  }
}

/**
 * Collapse every logged session into one entry per exercise identity.
 *
 * Keyed the same way records are (`exerciseRecordKey`): the variation first, so a
 * rename never splits an entry and two variations of one exercise never merge.
 * The entry is labelled with the exercise's latest name, not the name it had when
 * the oldest session was logged.
 */
function collectPoolEntries(logs: readonly ExercisePoolLogRecord[]) {
  const entries = new Map<string, PoolEntry & { nameDate: number }>()

  for (const log of logs) {
    for (const exercise of parseWorkoutLogSnapshotExercises(log.exerciseSnapshot)) {
      const key = exerciseRecordKey(exercise)
      const name = getSnapshotExerciseName(exercise)
      if (!key) continue

      const existing = entries.get(key)
      const startedAt = log.startedAt.getTime()
      const session = toSession(exercise, log)

      if (!existing) {
        entries.set(key, {
          exerciseId: getSnapshotExerciseId(exercise) ?? null,
          key,
          name: name ?? key,
          nameDate: startedAt,
          sessions: [session],
          variationId: getSnapshotVariationId(exercise) ?? null,
        })
        continue
      }

      existing.sessions.push(session)
      if (name && startedAt >= existing.nameDate) {
        existing.name = name
        existing.nameDate = startedAt
      }
      existing.exerciseId ??= getSnapshotExerciseId(exercise) ?? null
      existing.variationId ??= getSnapshotVariationId(exercise) ?? null
    }
  }

  return Array.from(entries.values()).map(({ nameDate: _nameDate, ...entry }) => ({
    ...entry,
    sessions: entry.sessions.sort((left, right) => right.startedAt.localeCompare(left.startedAt)),
  }))
}

function buildProfile(entry: PoolEntry, now: Date): VariationPerformanceProfile {
  const windowStart = new Date(now.getTime() - RECENT_PERFORMANCE_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString()
  const trained = entry.sessions.filter((session) => session.sets.some((set) => set.performed))
  const recent = entry.sessions.filter((session) => session.startedAt >= windowStart)

  const recordSets = entry.sessions.flatMap((session) => session.sets.filter(
    (set) => set.eligibleForRecords && set.weight != null,
  ))
  const rangeSets = recent.flatMap((session) => session.sets.filter(
    (set) => set.eligibleForWorkingRange && set.weight != null,
  ))
  const recentPerformed = recent.flatMap((session) => session.sets.filter((set) => set.performed))

  const loads = recordSets.flatMap((set) => (set.weight == null ? [] : [set.weight]))
  const rangeLoads = rangeSets.flatMap((set) => (set.weight == null ? [] : [set.weight]))
  const historicalMaxWeight = loads.length > 0 ? Math.max(...loads) : null

  // The session that set the record, and the set inside it — a record means little
  // without the reps that earned it (FR-038).
  const recordSession = historicalMaxWeight == null
    ? null
    : entry.sessions.find((session) => session.maxWeight === historicalMaxWeight) ?? null
  const recordSet = recordSession?.sets
    .filter((set) => set.performed && set.weight === historicalMaxWeight && set.reps != null)
    .sort((left, right) => (right.reps ?? 0) - (left.reps ?? 0))[0] ?? null

  const lastTrained = trained[0] ?? null
  const lastPerformedSets = (lastTrained?.sets ?? []).filter((set) => set.performed)
  const lastEligible = lastPerformedSets
    .filter((set) => set.eligibleForRecords && set.weight != null)
    .sort((left, right) => (right.weight ?? 0) - (left.weight ?? 0))[0] ?? null

  const e1rms = entry.sessions.flatMap((session) => (session.bestE1RM == null ? [] : [session.bestE1RM]))
  const recentE1rms = recent.flatMap((session) => (session.bestE1RM == null ? [] : [session.bestE1RM]))

  const dataStatus: PoolDataStatus = lastTrained == null
    ? "unknown"
    : lastTrained.startedAt >= windowStart ? "active" : "stale"

  return {
    bestEstimated1RM: e1rms.length > 0 ? Math.max(...e1rms) : null,
    classificationCoverage: recentPerformed.length === 0
      ? null
      : recentPerformed.filter((set) => set.classification !== "unknown").length / recentPerformed.length,
    dataStatus,
    exerciseId: entry.exerciseId,
    historicalMaxWeight,
    historicalMinWeight: loads.length > 0 ? Math.min(...loads) : null,
    lastPerformance: lastEligible == null || lastTrained == null
      ? null
      : {
        performedAt: lastTrained.startedAt,
        reps: lastEligible.reps as number,
        rir: lastEligible.rir,
        weight: lastEligible.weight as number,
      },
    lastPerformedAt: lastTrained?.startedAt ?? null,
    lastSessionSets: lastPerformedSets,
    maxWeightAchievedAt: recordSession?.startedAt ?? null,
    maxWeightReps: recordSet?.reps ?? null,
    name: entry.name,
    hasRecentLoadEvidence: entry.variationId != null && dataStatus === "active" && rangeLoads.length > 0,
    recentEstimated1RM: recentE1rms.length > 0 ? Math.max(...recentE1rms) : null,
    recentWindowDays: RECENT_PERFORMANCE_WINDOW_DAYS,
    recentWorkingMaxWeight: rangeLoads.length > 0 ? Math.max(...rangeLoads) : null,
    recentWorkingMinWeight: rangeLoads.length > 0 ? Math.min(...rangeLoads) : null,
    totalSessions: trained.length,
    variationId: entry.variationId,
    // Confirmed only when every set that shaped the range says so itself.
    workingRangeConfirmed: rangeSets.length > 0 && rangeSets.every((set) => set.classification === "working"),
  }
}

/**
 * Every exercise the trainee has logged, most recently trained first (EP-001).
 *
 * Discovery is automatic: training an exercise is what puts it in the pool, so
 * nothing has to be registered and an exercise cannot go missing because a
 * program that used it was deleted.
 */
function buildExercisePool(logs: readonly ExercisePoolLogRecord[], now = new Date()) {
  return collectPoolEntries(logs)
    .map((entry) => buildProfile(entry, now))
    .sort((left, right) => {
      if (left.lastPerformedAt === right.lastPerformedAt) return left.name.localeCompare(right.name)
      if (left.lastPerformedAt == null) return 1
      if (right.lastPerformedAt == null) return -1
      return right.lastPerformedAt.localeCompare(left.lastPerformedAt)
    })
}

/** One exercise's profile, addressed strictly by variation id (EP-003, FR-034). */
function buildVariationProfile(
  logs: readonly ExercisePoolLogRecord[],
  variationId: string,
  now = new Date(),
) {
  const entry = collectPoolEntries(logs).find((candidate) => candidate.variationId === variationId)
  return entry ? buildProfile(entry, now) : null
}

/**
 * The evidence one variation offers for prescribing a load (EP-008).
 *
 * Recent sets come from the same window and the same policy the pool reports, so a
 * weight prescribed here can always be traced to a figure the trainee can see on
 * their own progress screen. The historical best is carried separately and is only
 * reached for when nothing recent exists.
 */
function toCapabilityInput(entry: PoolEntry, now: Date): CapabilityInput {
  const windowStart = new Date(now.getTime() - RECENT_PERFORMANCE_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString()
  const observations = entry.sessions.flatMap((session) => session.sets.flatMap((set) => {
    if (!set.eligibleForWorkingRange || set.weight == null || set.reps == null) return []

    const e1rm = calculateE1RM(set.weight, set.reps, set.rir)
    if (e1rm == null) return []

    return [{ e1rm, observedAt: session.startedAt, reps: set.reps, rir: set.rir, weight: set.weight }]
  }))

  return {
    historicalBest: observations.reduce<CapabilityObservation | null>(
      (best, observation) => (best == null || observation.e1rm > best.e1rm ? observation : best),
      null,
    ),
    recentObservations: observations.filter((observation) => observation.observedAt >= windowStart),
    variationId: entry.variationId,
  }
}

/** No evidence at all — the only honest answer for an exercise never trained. */
const NO_CAPABILITY: CapabilityInput = { historicalBest: null, recentObservations: [], variationId: null }

/**
 * Evidence for many variations from one pass over the history (EP-018).
 *
 * A generator asks about every exercise in a program at once, so walking the
 * trainee's whole log once per exercise would multiply the only expensive step in
 * the request by twenty.
 */
function buildCapabilityInputs(
  logs: readonly ExercisePoolLogRecord[],
  variationIds: readonly string[],
  now = new Date(),
) {
  const wanted = new Set(variationIds)
  const result = new Map<string, CapabilityInput>(Array.from(wanted, (id) => [id, NO_CAPABILITY]))

  for (const entry of collectPoolEntries(logs)) {
    if (entry.variationId == null || !wanted.has(entry.variationId)) continue
    result.set(entry.variationId, toCapabilityInput(entry, now))
  }

  return result
}

function buildCapabilityInput(
  logs: readonly ExercisePoolLogRecord[],
  variationId: string,
  now = new Date(),
): CapabilityInput {
  return buildCapabilityInputs(logs, [variationId], now).get(variationId) ?? NO_CAPABILITY
}

/** One exercise's session-by-session history, newest first (EP-002). */
function buildVariationHistory(
  logs: readonly ExercisePoolLogRecord[],
  variationId: string,
  page: { limit: number; offset: number },
) {
  const entry = collectPoolEntries(logs).find((candidate) => candidate.variationId === variationId)
  if (!entry) return null

  return {
    name: entry.name,
    sessions: entry.sessions.slice(page.offset, page.offset + page.limit),
    total: entry.sessions.length,
    variationId,
  }
}

export {
  buildCapabilityInput,
  buildCapabilityInputs,
  buildExercisePool,
  buildVariationHistory,
  buildVariationProfile,
}
export type {
  ExercisePoolLogRecord,
  PoolDataStatus,
  PoolSession,
  PoolSet,
  VariationPerformanceProfile,
}
