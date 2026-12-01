/**
 * One rule for what a logged set counts as.
 *
 * Four places used to decide this independently and disagreed: `getSnapshotMaxWeight`
 * counted warm-ups and sets with no `completed` flag, `getBestE1RMFromSets` counted
 * warm-ups but not missing flags, the volume engine excluded both, and the AI
 * progression context excluded both *and* refused to fall back to `targetReps`. The
 * same session could therefore produce a weight PR with no matching e1RM peak, and
 * the coach prompt could quote a number the trainee never saw on screen.
 *
 * Classification is three-valued and stays that way. Only 1.44% of logged sets carry
 * any `intensityTag`, so "not tagged warm-up" does not mean "working set" — it mostly
 * means nobody said. An untagged set is therefore eligible for analytics (dropping it
 * would discard almost every set on record) but is never promoted to `working`, and no
 * weight-ratio heuristic guesses for it: a light set may be a warm-up, a deload, a
 * back-off or a ramp-up, and the load alone cannot tell them apart. Turning that guess
 * into a stored classification would make an assumption look like data.
 *
 * Classification and eligibility are separate questions. `classifySet` answers what a
 * set *is*; the `countsToward…` predicates answer which metric may *use* it. Gates that
 * belong to one metric stay with that metric — the volume engine also drops sets taken
 * at more than 4 RIR, which are not hard sets even when they are working sets.
 *
 * Pure: no Prisma, no I/O.
 */

/**
 * - `warmup` — explicitly tagged as a warm-up by the coach's plan.
 * - `working` — explicitly tagged as something else (top set, back-off, drop set…).
 * - `unknown` — untagged, which is the overwhelming majority of real history.
 */
type SetClassification = "unknown" | "warmup" | "working"

/** The subset of a snapshot set this policy reads. */
type PolicySet = {
  actualReps?: number | null
  /** `null` reads the same as absent: the flag is unknown, not a refusal. */
  completed?: boolean | null
  intensityTag?: string | null
  rir?: number | null
  targetReps?: number | null
  weight?: number | null
}

/**
 * Tags whose load must not define a working weight range. A warm-up is light by
 * design; a drop set's load is cut mid-exercise to chase failure, so it describes
 * the end of a set rather than a weight the trainee trains at.
 */
const TAGS_OUTSIDE_WORKING_RANGE = new Set(["drop_set", "warmup"])

/**
 * Whether the trainee actually performed the set.
 *
 * `false` means they skipped it. `undefined` predates the flag, so it counts as
 * performed rather than silently erasing older history — no trainee should lose a
 * record to a schema change. No row in the database holds `false` today, so that
 * branch is covered by fixtures only.
 */
function isPerformed(set: PolicySet | null | undefined): boolean {
  return set != null && set.completed !== false
}

function classifySet(set: PolicySet | null | undefined): SetClassification {
  if (set?.intensityTag == null) return "unknown"
  return set.intensityTag === "warmup" ? "warmup" : "working"
}

/**
 * Reps the trainee is recorded as having done. Strictly what was logged: a weighted
 * set with no logged reps is not evidence of weight-based performance, whatever the
 * plan asked for.
 */
function performedReps(set: PolicySet): number | null {
  const reps = set.actualReps
  return typeof reps === "number" && reps > 0 ? reps : null
}

/**
 * Reps credited to the set when the plan may stand in for a missing log — volume
 * totals and plan-shaped readouts, never records.
 */
function plannedReps(set: PolicySet): number | null {
  const reps = set.actualReps ?? set.targetReps
  return typeof reps === "number" && reps > 0 ? reps : null
}

/** An external load worth comparing. Bodyweight work reports no weight at all. */
function setLoad(set: PolicySet): number | null {
  return typeof set.weight === "number" && set.weight > 0 ? set.weight : null
}

/**
 * Whether this set may set a personal record — heaviest load and best e1RM.
 *
 * Warm-ups are out: on a light exercise a 12-rep warm-up can out-estimate the top
 * set it was warming up for. A drop set stays in, because the reps were genuinely
 * performed at that load.
 */
function countsTowardRecords(set: PolicySet | null | undefined): boolean {
  if (!isPerformed(set) || set == null) return false
  if (classifySet(set) === "warmup") return false
  return setLoad(set) != null && performedReps(set) != null
}

/**
 * Whether this set may define the trainee's working weight range — the band read
 * when prescribing a load for the next session.
 *
 * Untagged sets are included, so the range is *observed*, not confirmed: pair it with
 * `classificationCoverage` before presenting it as the weight the trainee trains at.
 */
function countsTowardWorkingRange(set: PolicySet | null | undefined): boolean {
  if (!countsTowardRecords(set)) return false
  return !TAGS_OUTSIDE_WORKING_RANGE.has(set?.intensityTag ?? "")
}

/** A set whose tag confirms it is working weight, as opposed to merely untagged. */
function isVerifiedWorkingSet(set: PolicySet | null | undefined): boolean {
  return countsTowardWorkingRange(set) && classifySet(set) === "working"
}

/**
 * The share of performed sets whose classification is known, 0–1.
 *
 * Provenance for every range built from these sets: at 0 the range may be nothing but
 * warm-ups, and a consumer must not call it a confirmed working range. Returns `null`
 * when there is no performed set to judge.
 */
function classificationCoverage(sets: readonly (PolicySet | null | undefined)[]): number | null {
  const performed = sets.filter((set) => isPerformed(set))
  if (performed.length === 0) return null
  const classified = performed.filter((set) => classifySet(set) !== "unknown")
  return classified.length / performed.length
}

export {
  classificationCoverage,
  classifySet,
  countsTowardRecords,
  countsTowardWorkingRange,
  isPerformed,
  isVerifiedWorkingSet,
  performedReps,
  plannedReps,
  setLoad,
}
export type { PolicySet, SetClassification }
