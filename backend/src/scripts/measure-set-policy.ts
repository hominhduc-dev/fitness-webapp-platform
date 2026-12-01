/**
 * READ-ONLY measurement: how much would a unified working-set policy move the
 * numbers already shown to users?
 *
 * Compares today's rules against a candidate policy that (a) excludes
 * `intensityTag = "warmup"` sets and (b) keeps counting sets whose `completed`
 * flag is absent (older snapshots), so no historical PR silently disappears.
 *
 * Touches nothing: only `count` and `findMany`.
 */

import { prisma } from "../lib/prisma"
import { getBestE1RMFromSets } from "../services/fitness-data/shared/e1rm"
import {
  getSnapshotExerciseId,
  getSnapshotExerciseName,
  getSnapshotMaxWeight,
  getSnapshotVariationId,
  parseWorkoutLogSnapshotExercises,
  type WorkoutLogSnapshotExercise,
} from "../services/fitness-data/shared/workout-snapshot"

const BATCH = 200

/** Same three-tier identity the analytics use (`exerciseRecordKey`). */
function recordKey(exercise: WorkoutLogSnapshotExercise) {
  const variationId = getSnapshotVariationId(exercise)
  if (variationId) return `variation:${variationId}`
  const exerciseId = getSnapshotExerciseId(exercise)
  if (exerciseId) return `exercise:${exerciseId}`
  const name = getSnapshotExerciseName(exercise)
  return name ? `name:${name}` : null
}

function withoutWarmups(exercise: WorkoutLogSnapshotExercise): WorkoutLogSnapshotExercise {
  return { ...exercise, sets: (exercise.sets ?? []).filter((set) => set?.intensityTag !== "warmup") }
}

/** Volume exactly as `calculateWorkoutVolume` computes the stored column. */
function volumeOf(exercise: WorkoutLogSnapshotExercise) {
  let volume = 0
  for (const set of exercise.sets ?? []) {
    if (!set?.completed || !set.weight) continue
    const reps = set.actualReps ?? set.targetReps ?? 0
    volume += set.weight * reps
  }
  return volume
}

async function main() {
  if (!prisma) throw new Error("DATABASE_URL is required.")
  const db = prisma

  const [users, logs] = await Promise.all([
    db.user.count({ where: { role: "trainee" } }),
    db.workoutLog.count(),
  ])

  // Set-level tallies
  let setsTotal = 0
  let setsWarmup = 0
  let setsCompletedTrue = 0
  let setsCompletedFalse = 0
  let setsCompletedMissing = 0
  let setsWarmupWithWeight = 0
  let setsWithWeight = 0
  let setsTaggedAtAll = 0
  let setsDropSet = 0
  // Sets that only a `targetReps` fallback keeps countable: WSP-05 says a weighted
  // set with no logged reps is not weight-based performance, so these are the rows
  // a strict `performedReps` would drop out of e1RM.
  let setsRepsFromTargetOnly = 0

  // Volume impact
  let volumeNow = 0
  let volumeNew = 0
  let logsWithWarmup = 0
  let logsWithMissingFlag = 0

  // Per (user, exercise identity) records under both rule sets
  type Rec = { e1rmNew: number; e1rmNow: number; weightNew: number; weightNow: number }
  const records = new Map<string, Rec>()
  const keyKinds = { exercise: 0, name: 0, variation: 0 }
  const seenKeys = new Set<string>()

  for (let skip = 0; skip < logs; skip += BATCH) {
    const batch = await db.workoutLog.findMany({
      orderBy: { id: "asc" },
      select: { exerciseSnapshot: true, totalVolume: true, userId: true },
      skip,
      take: BATCH,
    })

    for (const log of batch) {
      let logHasWarmup = false
      let logHasMissingFlag = false

      for (const exercise of parseWorkoutLogSnapshotExercises(log.exerciseSnapshot)) {
        const key = recordKey(exercise)
        const sets = exercise.sets ?? []

        for (const set of sets) {
          if (!set) continue
          setsTotal += 1
          if (set.intensityTag != null) setsTaggedAtAll += 1
          const hasWeight = typeof set.weight === "number" && set.weight > 0
          if (hasWeight) setsWithWeight += 1
          if (set.intensityTag === "warmup") {
            setsWarmup += 1
            logHasWarmup = true
            if (hasWeight) setsWarmupWithWeight += 1
          }
          if (set.intensityTag === "drop_set") setsDropSet += 1
          if (
            set.completed !== false &&
            hasWeight &&
            (typeof set.actualReps !== "number" || set.actualReps <= 0) &&
            typeof set.targetReps === "number" && set.targetReps > 0
          ) {
            setsRepsFromTargetOnly += 1
          }
          if (set.completed === true) setsCompletedTrue += 1
          else if (set.completed === false) setsCompletedFalse += 1
          else {
            setsCompletedMissing += 1
            logHasMissingFlag = true
          }
        }

        volumeNow += volumeOf(exercise)
        volumeNew += volumeOf(withoutWarmups(exercise))

        if (!key) continue
        if (!seenKeys.has(key)) {
          seenKeys.add(key)
          keyKinds[key.split(":")[0] as keyof typeof keyKinds] += 1
        }

        const stripped = withoutWarmups(exercise)
        const wNow = getSnapshotMaxWeight(exercise) ?? 0
        const wNew = getSnapshotMaxWeight(stripped) ?? 0
        const eNow = getBestE1RMFromSets(sets)?.e1rm ?? 0
        const eNew = getBestE1RMFromSets(stripped.sets ?? [])?.e1rm ?? 0

        const id = `${log.userId}|${key}`
        const current = records.get(id) ?? { e1rmNew: 0, e1rmNow: 0, weightNew: 0, weightNow: 0 }
        records.set(id, {
          e1rmNew: Math.max(current.e1rmNew, eNew),
          e1rmNow: Math.max(current.e1rmNow, eNow),
          weightNew: Math.max(current.weightNew, wNew),
          weightNow: Math.max(current.weightNow, wNow),
        })
      }

      if (logHasWarmup) logsWithWarmup += 1
      if (logHasMissingFlag) logsWithMissingFlag += 1
    }
  }

  let prWeightChanged = 0
  let prE1rmChanged = 0
  let worstE1rmDropPct = 0
  const examples: string[] = []

  for (const [id, rec] of records) {
    if (rec.weightNow !== rec.weightNew) prWeightChanged += 1
    if (rec.e1rmNow !== rec.e1rmNew) {
      prE1rmChanged += 1
      const dropPct = rec.e1rmNow > 0 ? ((rec.e1rmNow - rec.e1rmNew) / rec.e1rmNow) * 100 : 0
      if (dropPct > worstE1rmDropPct) worstE1rmDropPct = dropPct
      if (examples.length < 5) {
        examples.push(`${id.split("|")[1]}  e1RM ${rec.e1rmNow} -> ${rec.e1rmNew} kg  (-${dropPct.toFixed(1)}%)`)
      }
    }
  }

  const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(2)}%` : "n/a")

  console.log(`
TRAINEES ${users}   WORKOUT LOGS ${logs}   EXERCISE-IDENTITIES ${records.size}

SETS
  total                      ${setsTotal}
  with a weight > 0          ${setsWithWeight}   ${pct(setsWithWeight, setsTotal)}
  carrying any intensityTag  ${setsTaggedAtAll}   ${pct(setsTaggedAtAll, setsTotal)}
  tagged warmup              ${setsWarmup}   ${pct(setsWarmup, setsTotal)}
    ...of those, with weight ${setsWarmupWithWeight}
  tagged drop_set            ${setsDropSet}   ${pct(setsDropSet, setsTotal)}
  reps only from targetReps  ${setsRepsFromTargetOnly}   ${pct(setsRepsFromTargetOnly, setsTotal)}
  completed === true         ${setsCompletedTrue}   ${pct(setsCompletedTrue, setsTotal)}
  completed === false        ${setsCompletedFalse}   ${pct(setsCompletedFalse, setsTotal)}
  completed MISSING          ${setsCompletedMissing}   ${pct(setsCompletedMissing, setsTotal)}

LOGS AFFECTED
  containing a warmup set    ${logsWithWarmup}   ${pct(logsWithWarmup, logs)}
  containing a missing flag  ${logsWithMissingFlag}   ${pct(logsWithMissingFlag, logs)}

IDENTITY KEY USED
  variation:<id>             ${keyKinds.variation}
  exercise:<id>  (fallback)  ${keyKinds.exercise}
  name:<string>  (fallback)  ${keyKinds.name}

RECORDS THAT WOULD MOVE  (per trainee x exercise)
  max weight changes         ${prWeightChanged}   ${pct(prWeightChanged, records.size)}
  best e1RM changes          ${prE1rmChanged}   ${pct(prE1rmChanged, records.size)}
  worst single e1RM drop     -${worstE1rmDropPct.toFixed(1)}%
${examples.length > 0 ? `  examples:\n${examples.map((line) => `    ${line}`).join("\n")}` : "  (none)"}

VOLUME (the stored totalVolume column)
  sum, today's rule          ${Math.round(volumeNow)} kg
  sum, warmups excluded      ${Math.round(volumeNew)} kg
  difference                 ${Math.round(volumeNow - volumeNew)} kg   ${pct(volumeNow - volumeNew, volumeNow)}
`)
}

main()
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
  .finally(() => prisma?.$disconnect())
