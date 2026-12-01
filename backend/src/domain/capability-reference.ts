/**
 * What the trainee can lift on an exercise today, and what to put on the bar for a
 * session that has no history of its own yet.
 *
 * This is not progression. `progressive-overload.ts` answers "they did this last
 * week, what now" and deliberately refuses to answer when there is no last week —
 * it returns `establish_baseline` with no sets at all. That refusal is correct for
 * a program already running, and useless when a program is being created: the
 * generator then has nothing to write in the weight field and an LLM fills it from
 * nowhere. This module is the missing half: evidence in, a loadable weight out, or
 * an explicit refusal that the caller must respect rather than paper over.
 *
 * Capability is kept apart from the record on purpose. A 90 kg single from eight
 * months ago is a personal record; it is not what to programme for a set of 12
 * today. So the resolver prefers recent evidence at a comparable rep range, falls
 * back to recent evidence at any rep range, then to old evidence under a discount,
 * and otherwise says it does not know.
 *
 * Pure: no Prisma, no I/O.
 */

import { roundTo } from "./load-increment"

/**
 * - `recent_matching_reps` — recent, and at roughly the reps being programmed.
 * - `recent_other_reps` — recent, but at a different rep range: translated via e1RM.
 * - `historical` — nothing recent; older evidence, discounted.
 * - `unknown` — no usable evidence. Nothing may be prescribed from this.
 */
type CapabilitySource = "historical" | "recent_matching_reps" | "recent_other_reps" | "unknown"

/** How far a performance's reps may sit from the target and still count as comparable. */
const MATCHING_REPS_TOLERANCE = 2

/**
 * Trust applied to the e1RM before it becomes a working weight. Translating across
 * rep ranges and reaching back past the recent window both add error, and the error
 * that matters is the one that puts too much on the bar.
 *
 * `historical` is a flat 0.9 by decision, not for want of a better curve. Sliding it
 * by how old the evidence is was considered and rejected: it would read as precision
 * the data does not have, since nothing here knows whether those months were a
 * layoff, an injury or training logged somewhere else. A single conservative step
 * down, which the first session then corrects, is the honest version. Roughly half of
 * all prescriptions resolve through this factor, so change it deliberately.
 */
const SOURCE_FACTOR: Record<Exclude<CapabilitySource, "unknown">, number> = {
  historical: 0.9,
  recent_matching_reps: 1,
  recent_other_reps: 0.95,
}

/** One eligible set, already filtered by the working-set policy. */
type CapabilityObservation = {
  e1rm: number
  observedAt: string
  reps: number
  rir: number | null
  weight: number
}

type CapabilityInput = {
  /** Newest first. Only sets inside the recent window belong here. */
  recentObservations: readonly CapabilityObservation[]
  /** The best all-time observation, used only when nothing recent exists. */
  historicalBest: CapabilityObservation | null
  /** Null for history that never recorded which variation was trained (FR-034). */
  variationId: string | null
}

type CapabilityReference = {
  /** The evidence itself, so a recommendation can always be explained. */
  observation: CapabilityObservation | null
  source: CapabilitySource
}

type PrescriptionTarget = {
  reps: number
  rir?: number | null
}

/**
 * - `prescribed` — a grounded weight.
 * - `no_capability` — no usable evidence; the caller must leave the weight empty.
 * - `no_external_load` — bodyweight or band work, which progresses on reps.
 */
type PrescriptionReason = "no_capability" | "no_external_load" | "prescribed"

type InitialPrescription = {
  reason: PrescriptionReason
  source: CapabilitySource
  /** The evidence the weight came from, for provenance (EP-017). */
  observation: CapabilityObservation | null
  weight: number | null
}

/**
 * Pick the evidence that best describes what the trainee can do for `target`.
 *
 * Closest rep range wins, because translating 90 kg x 1 into a set of 12 compounds
 * the e1RM formula's error; ties go to the more recent session, then the heavier
 * set. A variation with no id is refused outright: "Bench Press" alone does not say
 * whether that 90 kg was a barbell or a pair of dumbbells.
 */
function resolveCapabilityReference(input: CapabilityInput, target: PrescriptionTarget): CapabilityReference {
  if (input.variationId == null) {
    return { observation: null, source: "unknown" }
  }

  const best = input.recentObservations.reduce<CapabilityObservation | null>((candidate, observation) => {
    if (!candidate) return observation

    const candidateGap = Math.abs(candidate.reps - target.reps)
    const gap = Math.abs(observation.reps - target.reps)
    if (gap !== candidateGap) return gap < candidateGap ? observation : candidate

    if (observation.observedAt !== candidate.observedAt) {
      return observation.observedAt > candidate.observedAt ? observation : candidate
    }

    return observation.weight > candidate.weight ? observation : candidate
  }, null)

  if (best) {
    return {
      observation: best,
      source: Math.abs(best.reps - target.reps) <= MATCHING_REPS_TOLERANCE
        ? "recent_matching_reps"
        : "recent_other_reps",
    }
  }

  return input.historicalBest
    ? { observation: input.historicalBest, source: "historical" }
    : { observation: null, source: "unknown" }
}

/**
 * The weight to programme for `target`, on the equipment's own grid.
 *
 * Inverse Epley: an e1RM of E supports `E / (1 + reps / 30)` for that many reps.
 * The target's RIR is added to the reps first — a set of 8 left with 2 in reserve
 * is a set of 10 worth of load, which is the whole point of programming by RIR.
 *
 * Returns `null` with a reason rather than a guess. A caller that cannot get a
 * weight here must leave the field empty and let the first session establish it;
 * inventing one is what this module exists to prevent.
 */
function prescribeInitialLoad(
  capability: CapabilityReference,
  target: PrescriptionTarget,
  loadIncrementKg: number | null,
): InitialPrescription {
  const { observation, source } = capability

  if (source === "unknown" || observation == null) {
    return { observation: null, reason: "no_capability", source: "unknown", weight: null }
  }

  if (loadIncrementKg == null || loadIncrementKg <= 0) {
    return { observation, reason: "no_external_load", source, weight: null }
  }

  const effectiveReps = target.reps + Math.max(0, target.rir ?? 0)
  if (!Number.isFinite(effectiveReps) || effectiveReps <= 0) {
    return { observation, reason: "no_capability", source, weight: null }
  }

  const supported = observation.e1rm / (1 + effectiveReps / 30)
  const weight = roundTo(supported * SOURCE_FACTOR[source], loadIncrementKg)

  // A grid coarser than the weight itself can round to nothing; one step is the
  // lightest real option.
  return {
    observation,
    reason: "prescribed",
    source,
    weight: weight > 0 ? weight : loadIncrementKg,
  }
}

/**
 * - `accepted` — the generator's weight is consistent with the evidence.
 * - `corrected` — it was not, and was replaced by the grounded weight.
 * - `filled` — the generator left it empty and the evidence supplied one.
 * - `cleared` — there is no evidence, so the invented weight was removed.
 */
type GroundingAction = "accepted" | "cleared" | "corrected" | "filled"

type GroundedWeight = {
  action: GroundingAction
  observedAt: string | null
  /** What the evidence supports, whether or not it was used. */
  prescribedWeight: number | null
  proposedWeight: number | null
  source: CapabilitySource
  weight: number | null
}

/**
 * Accept a proposal this far above the grounded weight. Asymmetric on purpose: too
 * heavy is the one that hurts someone, too light only wastes a session, so the band
 * is tight above and loose below.
 */
const PROPOSAL_CEILING = 1.05
const PROPOSAL_FLOOR = 0.6

/**
 * Decide the weight that actually gets written, given what the generator proposed.
 *
 * The model may pick exercises, sets and reps; it does not get the final say on
 * load. With no evidence the field is emptied rather than trusted — a number no
 * one can justify is worse than an empty field the first session will fill.
 */
function groundPrescribedWeight(
  proposedWeight: number | null | undefined,
  prescription: InitialPrescription,
): GroundedWeight {
  const proposed = typeof proposedWeight === "number" && proposedWeight > 0 ? proposedWeight : null
  const base = {
    observedAt: prescription.observation?.observedAt ?? null,
    prescribedWeight: prescription.weight,
    proposedWeight: proposed,
    source: prescription.source,
  }

  if (prescription.reason !== "prescribed" || prescription.weight == null) {
    return { ...base, action: "cleared", weight: null }
  }

  if (proposed == null) {
    return { ...base, action: "filled", weight: prescription.weight }
  }

  const withinBand = proposed <= prescription.weight * PROPOSAL_CEILING
    && proposed >= prescription.weight * PROPOSAL_FLOOR

  return withinBand
    ? { ...base, action: "accepted", weight: proposed }
    : { ...base, action: "corrected", weight: prescription.weight }
}

export {
  groundPrescribedWeight,
  MATCHING_REPS_TOLERANCE,
  prescribeInitialLoad,
  PROPOSAL_CEILING,
  PROPOSAL_FLOOR,
  resolveCapabilityReference,
}
export type {
  CapabilityInput,
  CapabilityObservation,
  CapabilityReference,
  CapabilitySource,
  GroundedWeight,
  GroundingAction,
  InitialPrescription,
  PrescriptionTarget,
}
