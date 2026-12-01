import { describe, expect, it } from "vitest"

import {
  groundPrescribedWeight,
  prescribeInitialLoad,
  resolveCapabilityReference,
  type CapabilityInput,
  type CapabilityObservation,
} from "./capability-reference"

/** 80 kg x 8 at 1 RIR estimates a 104 kg single under Epley. */
const EIGHT_AT_80: CapabilityObservation = {
  e1rm: 104,
  observedAt: "2026-11-20T10:00:00.000Z",
  reps: 8,
  rir: 1,
  weight: 80,
}

function input(overrides: Partial<CapabilityInput> = {}): CapabilityInput {
  return { historicalBest: null, recentObservations: [], variationId: "variation-barbell", ...overrides }
}

const BARBELL = 2.5

describe("resolveCapabilityReference", () => {
  it("EP-011: knows nothing about an exercise never trained", () => {
    expect(resolveCapabilityReference(input(), { reps: 8 })).toEqual({ observation: null, source: "unknown" })
  })

  it("FR-034: refuses history that never recorded which variation was trained", () => {
    const resolved = resolveCapabilityReference(
      input({ recentObservations: [EIGHT_AT_80], variationId: null }),
      { reps: 8 },
    )

    expect(resolved).toEqual({ observation: null, source: "unknown" })
  })

  it("EP-010: prefers recent evidence at the reps being programmed", () => {
    const resolved = resolveCapabilityReference(input({ recentObservations: [EIGHT_AT_80] }), { reps: 10 })

    // 8 reps against a target of 10 is inside the comparability tolerance.
    expect(resolved.source).toBe("recent_matching_reps")
  })

  it("EP-010: marks evidence from a distant rep range as translated", () => {
    const resolved = resolveCapabilityReference(input({ recentObservations: [EIGHT_AT_80] }), { reps: 15 })

    expect(resolved.source).toBe("recent_other_reps")
  })

  it("picks the closest rep range over the heavier set", () => {
    const heavySingle = { ...EIGHT_AT_80, e1rm: 110, reps: 1, weight: 100 }
    const resolved = resolveCapabilityReference(
      input({ recentObservations: [heavySingle, EIGHT_AT_80] }),
      { reps: 8 },
    )

    expect(resolved.observation).toEqual(EIGHT_AT_80)
  })

  it("breaks a tie on rep range with the more recent session", () => {
    const older = { ...EIGHT_AT_80, observedAt: "2026-10-20T10:00:00.000Z", weight: 85 }
    const resolved = resolveCapabilityReference(
      input({ recentObservations: [older, EIGHT_AT_80] }),
      { reps: 8 },
    )

    expect(resolved.observation?.observedAt).toBe("2026-11-20T10:00:00.000Z")
  })

  it("FR-055: falls back to old evidence only when nothing recent exists", () => {
    const resolved = resolveCapabilityReference(input({ historicalBest: EIGHT_AT_80 }), { reps: 8 })

    expect(resolved.source).toBe("historical")
  })
})

describe("prescribeInitialLoad", () => {
  it("refuses to name a weight with no evidence", () => {
    const prescription = prescribeInitialLoad(
      { observation: null, source: "unknown" },
      { reps: 8, rir: 2 },
      BARBELL,
    )

    expect(prescription).toMatchObject({ reason: "no_capability", weight: null })
  })

  it("FR-060: names no weight for work that has no external load", () => {
    const prescription = prescribeInitialLoad(
      { observation: EIGHT_AT_80, source: "recent_matching_reps" },
      { reps: 8, rir: 2 },
      null,
    )

    expect(prescription).toMatchObject({ reason: "no_external_load", weight: null })
  })

  it("translates an e1RM into a load for the programmed reps and RIR", () => {
    // 104 kg e1RM, 8 reps at 2 RIR = 10 effective reps: 104 / (1 + 10/30) = 78 kg,
    // rounded down to the barbell's 2.5 kg grid.
    const prescription = prescribeInitialLoad(
      { observation: EIGHT_AT_80, source: "recent_matching_reps" },
      { reps: 8, rir: 2 },
      BARBELL,
    )

    expect(prescription).toMatchObject({ reason: "prescribed", source: "recent_matching_reps", weight: 77.5 })
  })

  it("asks for more load when the target RIR is higher, not less", () => {
    const easy = prescribeInitialLoad({ observation: EIGHT_AT_80, source: "recent_matching_reps" }, { reps: 8, rir: 0 }, BARBELL)
    const hard = prescribeInitialLoad({ observation: EIGHT_AT_80, source: "recent_matching_reps" }, { reps: 8, rir: 3 }, BARBELL)

    // Leaving reps in reserve means the set is effectively longer, so lighter.
    expect(easy.weight as number).toBeGreaterThan(hard.weight as number)
  })

  it("discounts a translated rep range, and old evidence further", () => {
    const translated = prescribeInitialLoad({ observation: EIGHT_AT_80, source: "recent_other_reps" }, { reps: 8, rir: 2 }, BARBELL)
    const historical = prescribeInitialLoad({ observation: EIGHT_AT_80, source: "historical" }, { reps: 8, rir: 2 }, BARBELL)

    expect(translated.weight).toBe(75)
    expect(historical.weight).toBe(70)
  })

  it("lands on the equipment's own grid", () => {
    const machine = prescribeInitialLoad({ observation: EIGHT_AT_80, source: "recent_matching_reps" }, { reps: 8, rir: 2 }, 5)

    expect(machine.weight).toBe(80)
  })

  it("never rounds a real capability down to nothing", () => {
    const tiny = { ...EIGHT_AT_80, e1rm: 3, weight: 2 }
    const prescription = prescribeInitialLoad({ observation: tiny, source: "recent_matching_reps" }, { reps: 20, rir: 2 }, 5)

    expect(prescription.weight).toBe(5)
  })
})

describe("groundPrescribedWeight", () => {
  const prescribed = prescribeInitialLoad(
    { observation: EIGHT_AT_80, source: "recent_matching_reps" },
    { reps: 8, rir: 2 },
    BARBELL,
  )

  it("EP-014: clears an invented weight when nothing supports it", () => {
    const unsupported = prescribeInitialLoad({ observation: null, source: "unknown" }, { reps: 8 }, BARBELL)

    expect(groundPrescribedWeight(100, unsupported)).toMatchObject({
      action: "cleared",
      proposedWeight: 100,
      weight: null,
    })
  })

  it("fills a weight the generator left empty", () => {
    expect(groundPrescribedWeight(null, prescribed)).toMatchObject({ action: "filled", weight: 77.5 })
  })

  it("accepts a proposal the evidence supports", () => {
    expect(groundPrescribedWeight(80, prescribed)).toMatchObject({ action: "accepted", weight: 80 })
  })

  it("corrects a proposal that is too heavy for the evidence", () => {
    expect(groundPrescribedWeight(120, prescribed)).toMatchObject({
      action: "corrected",
      prescribedWeight: 77.5,
      proposedWeight: 120,
      weight: 77.5,
    })
  })

  it("corrects a proposal so light the session would be pointless", () => {
    expect(groundPrescribedWeight(20, prescribed)).toMatchObject({ action: "corrected", weight: 77.5 })
  })

  it("EP-017: reports where the weight came from", () => {
    expect(groundPrescribedWeight(80, prescribed)).toMatchObject({
      observedAt: "2026-11-20T10:00:00.000Z",
      source: "recent_matching_reps",
    })
  })

  it("treats a zero or negative proposal as no proposal at all", () => {
    expect(groundPrescribedWeight(0, prescribed)).toMatchObject({ action: "filled", weight: 77.5 })
    expect(groundPrescribedWeight(-5, prescribed)).toMatchObject({ action: "filled", weight: 77.5 })
  })
})
