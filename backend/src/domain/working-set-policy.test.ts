import { describe, expect, it } from "vitest"

import {
  classificationCoverage,
  classifySet,
  countsTowardRecords,
  countsTowardWorkingRange,
  isPerformed,
  isVerifiedWorkingSet,
  performedReps,
  plannedReps,
  type PolicySet,
} from "./working-set-policy"

function set(overrides: Partial<PolicySet> = {}): PolicySet {
  return { actualReps: 10, completed: true, weight: 60, ...overrides }
}

describe("classifySet", () => {
  it("WSP-01: reads an explicit tag other than warm-up as a working set", () => {
    expect(classifySet(set({ intensityTag: "top_set" }))).toBe("working")
    expect(classifySet(set({ intensityTag: "back_off" }))).toBe("working")
    expect(classifySet(set({ intensityTag: "failure" }))).toBe("working")
  })

  it("WSP-03: reads the warm-up tag as a warm-up", () => {
    expect(classifySet(set({ intensityTag: "warmup" }))).toBe("warmup")
  })

  it("WSP-02: leaves an untagged set unknown rather than assuming it is working", () => {
    expect(classifySet(set())).toBe("unknown")
    expect(classifySet(set({ intensityTag: null }))).toBe("unknown")
  })

  it("WSP-06: does not infer a warm-up from a light load", () => {
    // 20 kg next to a 90 kg top set could be a ramp-up, a deload or a back-off.
    expect(classifySet(set({ weight: 20 }))).toBe("unknown")
    expect(countsTowardWorkingRange(set({ weight: 20 }))).toBe(true)
  })
})

describe("isPerformed", () => {
  it("WSP-04: rejects a set the trainee skipped", () => {
    expect(isPerformed(set({ completed: false }))).toBe(false)
  })

  it("treats a missing or null flag as performed, so older history survives", () => {
    expect(isPerformed(set({ completed: undefined }))).toBe(true)
    expect(isPerformed(set({ completed: null }))).toBe(true)
  })

  it("rejects nothing at all", () => {
    expect(isPerformed(null)).toBe(false)
    expect(isPerformed(undefined)).toBe(false)
  })
})

describe("reps", () => {
  it("WSP-05: credits no reps to a set whose reps were never logged", () => {
    expect(performedReps(set({ actualReps: null, targetReps: 12 }))).toBeNull()
  })

  it("lets the plan stand in for a missing log only where reps are not performance", () => {
    expect(plannedReps(set({ actualReps: null, targetReps: 12 }))).toBe(12)
  })

  it("rejects a non-positive rep count from either source", () => {
    expect(performedReps(set({ actualReps: 0 }))).toBeNull()
    expect(plannedReps(set({ actualReps: 0, targetReps: 0 }))).toBeNull()
  })
})

describe("countsTowardRecords", () => {
  it("WSP-01/WSP-02: accepts a performed working set and a performed unknown set", () => {
    expect(countsTowardRecords(set({ intensityTag: "top_set" }))).toBe(true)
    expect(countsTowardRecords(set())).toBe(true)
  })

  it("WSP-03: refuses a warm-up, which could otherwise out-estimate the top set", () => {
    expect(countsTowardRecords(set({ intensityTag: "warmup" }))).toBe(false)
  })

  it("WSP-04: refuses a skipped set", () => {
    expect(countsTowardRecords(set({ completed: false }))).toBe(false)
  })

  it("WSP-05: refuses a weighted set with no logged reps", () => {
    expect(countsTowardRecords(set({ actualReps: null, targetReps: 12 }))).toBe(false)
  })

  it("refuses a set with no external load, which sets no weight record", () => {
    expect(countsTowardRecords(set({ weight: 0 }))).toBe(false)
    expect(countsTowardRecords(set({ weight: null }))).toBe(false)
  })

  it("accepts a drop set, whose reps were genuinely performed at that load", () => {
    expect(countsTowardRecords(set({ intensityTag: "drop_set" }))).toBe(true)
  })
})

describe("countsTowardWorkingRange", () => {
  it("excludes a drop set, whose load is cut mid-exercise to chase failure", () => {
    expect(countsTowardWorkingRange(set({ intensityTag: "drop_set" }))).toBe(false)
  })

  it("excludes a warm-up and keeps everything records keep", () => {
    expect(countsTowardWorkingRange(set({ intensityTag: "warmup" }))).toBe(false)
    expect(countsTowardWorkingRange(set({ intensityTag: "top_set" }))).toBe(true)
    expect(countsTowardWorkingRange(set())).toBe(true)
  })
})

describe("isVerifiedWorkingSet", () => {
  it("WSP-08: separates a confirmed working set from a merely untagged one", () => {
    expect(isVerifiedWorkingSet(set({ intensityTag: "top_set" }))).toBe(true)
    expect(isVerifiedWorkingSet(set())).toBe(false)
  })
})

describe("classificationCoverage", () => {
  it("WSP-07: reports no coverage when every set is untagged", () => {
    const sets = [set({ weight: 20 }), set({ weight: 40 }), set({ weight: 60 })]

    expect(classificationCoverage(sets)).toBe(0)
    // The sets stay usable: an unconfirmed range is still a range.
    expect(sets.every((entry) => countsTowardWorkingRange(entry))).toBe(true)
  })

  it("WSP-08: reports partial coverage for a mix, counting the warm-up as classified", () => {
    expect(classificationCoverage([
      set({ intensityTag: "warmup", weight: 20 }),
      set({ intensityTag: "top_set", weight: 90 }),
      set(),
      set(),
    ])).toBe(0.5)
  })

  it("ignores skipped sets, and reports nothing when none were performed", () => {
    expect(classificationCoverage([set({ completed: false, intensityTag: "top_set" }), set()])).toBe(0)
    expect(classificationCoverage([set({ completed: false })])).toBeNull()
    expect(classificationCoverage([])).toBeNull()
  })
})
