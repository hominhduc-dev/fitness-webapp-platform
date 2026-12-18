import { describe, expect, it } from "vitest"

import { addDays } from "./calendar-day"
import {
  buildNutritionWeeks,
  carbsFor,
  DEFAULT_NUTRITION_SETTINGS,
  energyBalanceKcal,
  evaluateDay,
  findOrphanedRow,
  findTargetIssues,
  isTargetLocked,
  resolveDayType,
  resolvePhase,
  resolveTargets,
  reviewWeek,
  suggestDailyKcal,
  type NutritionDay,
  type NutritionTargetRow,
  type NutritionWeeksInput,
} from "./nutrition-tracking"

// The handoff's worked example, whose weeks start on a Saturday.
const WORKBOOK_START = "2026-12-12"
const phase1: NutritionTargetRow = {
  effectiveDate: "2027-01-03", fatG: 60, kind: "phase_start", phase: "maintenance", phaseLengthWeeks: 4,
  proteinG: 190, restKcal: 2041, targetWeeklyChangePct: 0.0025, trainingKcal: 2500,
}
const midPhase: NutritionTargetRow = { effectiveDate: "2027-01-20", fatG: 60, kind: "adjustment", proteinG: 190, restKcal: 2150, trainingKcal: 2600 }
const phase2: NutritionTargetRow = {
  effectiveDate: "2027-02-07", fatG: 55, kind: "phase_start", phase: "cutting", phaseLengthWeeks: 8,
  proteinG: 200, restKcal: 1900, targetWeeklyChangePct: 0.005, trainingKcal: 2300,
}
// Out of order on purpose: the date decides, not the position.
const workbookTargets = [phase2, phase1, midPhase]

function day(key: string, overrides: Partial<NutritionDay> = {}): NutritionDay {
  return { cardioMinutes: null, day: key, dayType: "rest", kcal: null, proteinG: null, steps: null, ...overrides }
}

/** A full week: weighed and logged every day. */
function fullWeek(start: string, weightKg: number, overrides: Partial<NutritionDay> = {}) {
  const keys = Array.from({ length: 7 }, (_, index) => addDays(start, index))
  return {
    days: keys.map((key) => day(key, { kcal: 2000, proteinG: 180, ...overrides })),
    weights: keys.map((key) => ({ day: key, weightKg })),
  }
}

describe("targets in force on a day", () => {
  it("reads the latest row on or before the day, whatever the order", () => {
    expect(resolveTargets(workbookTargets, "2027-01-19")).toMatchObject({ restKcal: 2041, trainingKcal: 2500 })
    expect(resolveTargets(workbookTargets, "2027-01-20")).toMatchObject({ restKcal: 2150, trainingKcal: 2600 })
    expect(resolveTargets(workbookTargets, "2027-02-07")).toMatchObject({ restKcal: 1900, trainingKcal: 2300 })
  })

  it("has none before the first row, rather than a target of 0", () => {
    expect(resolveTargets(workbookTargets, "2027-01-02")).toBeNull()
    expect(evaluateDay(workbookTargets, { day: "2027-01-02", dayType: "rest", kcal: 2100 })).toEqual({ kcalDiff: null, onTarget: null, target: null })
  })

  it("keeps the phase running through a mid-phase change", () => {
    expect(resolvePhase(workbookTargets, "2027-01-25")).toBe(phase1)
  })

  it("stops both at an end row and leaves the days before it alone", () => {
    const ended: NutritionTargetRow[] = [...workbookTargets, { effectiveDate: "2027-02-20", kind: "end" }]
    expect(resolveTargets(ended, "2027-02-20")).toBeNull()
    expect(resolvePhase(ended, "2027-03-01")).toBeNull()
    expect(resolveTargets(ended, "2027-02-19")).toMatchObject({ trainingKcal: 2300 })
  })
})

describe("findOrphanedRow", () => {
  const end: NutritionTargetRow = { effectiveDate: "2027-01-10", kind: "end" }

  it("accepts a history where every change has its phase", () => {
    expect(findOrphanedRow([])).toBeNull()
    expect(findOrphanedRow(workbookTargets)).toBeNull()
    expect(findOrphanedRow([phase1, end, phase2])).toBeNull()
  })

  it("finds the change left behind when its phase is removed or ended", () => {
    expect(findOrphanedRow([midPhase, phase2])).toBe(midPhase)
    expect(findOrphanedRow([phase1, end, midPhase])).toBe(midPhase)
    expect(findOrphanedRow([end])).toBe(end)
  })
})

describe("evaluateDay", () => {
  it.each([
    ["2027-01-03", "rest", 2100, { kcalDiff: 59, onTarget: true, target: { carbsG: 185.25, kcal: 2041 } }],
    ["2027-01-16", "training", 2450, { kcalDiff: -50, onTarget: true, target: { carbsG: 300, kcal: 2500 } }],
    ["2027-02-07", "rest", 2100, { kcalDiff: 200, onTarget: false, target: { kcal: 1900 } }],
  ] as const)("matches the workbook on %s (%s, %i kcal)", (key, dayType, kcal, expected) => {
    expect(evaluateDay(workbookTargets, { day: key, dayType, kcal })).toMatchObject(expected)
  })

  it("accepts a day exactly at the tolerance", () => {
    expect(evaluateDay(workbookTargets, { day: "2027-02-07", dayType: "rest", kcal: 2090 }).onTarget).toBe(true)
  })

  it.each([null, 0])("shows the target but no verdict when %s kcal is logged", (kcal) => {
    expect(evaluateDay(workbookTargets, { day: "2027-01-16", dayType: "training", kcal })).toMatchObject({ kcalDiff: null, onTarget: null, target: { kcal: 2500 } })
  })
})

describe("resolveDayType", () => {
  it("follows the schedule until a day type is saved", () => {
    expect(resolveDayType(null, true)).toBe("training")
    expect(resolveDayType(undefined, false)).toBe("rest")
    expect(resolveDayType("rest", true)).toBe("rest")
    expect(resolveDayType("training", false)).toBe("training")
  })
})

describe("planning formulas", () => {
  it("derives carbs and the daily energy balance", () => {
    expect(carbsFor(2500, { fatG: 60, proteinG: 190 })).toBe(300)
    expect(energyBalanceKcal(-0.005, 83.76)).toBe(-461)
  })

  it("suggests maintenance plus or minus the balance the phase calls for", () => {
    const base = { maintenanceKcal: 2600, targetWeeklyChangePct: 0.0025, weightKg: 84 }
    expect(suggestDailyKcal({ ...base, phase: "maintenance" })).toBe(2600)
    expect(suggestDailyKcal({ ...base, phase: "cutting" })).toBe(2369)
    expect(suggestDailyKcal({ ...base, phase: "bulking" })).toBe(2831)
  })
})

describe("findTargetIssues", () => {
  // 2027-01-04 is a Monday.
  const monday: NutritionTargetRow = { ...phase1, effectiveDate: "2027-01-04" }
  const today = "2027-01-04"
  const issuesOf = (row: NutritionTargetRow, existing: NutritionTargetRow[] = [], on = today) => findTargetIssues(row, { existing, today: on })

  it("accepts a valid phase and a valid mid-phase change", () => {
    expect(issuesOf(monday)).toEqual([])
    expect(issuesOf(midPhase, [monday])).toEqual([])
  })

  it("only lets a trainee's first row be backdated", () => {
    expect(issuesOf(monday, [], "2027-01-13")).toEqual([])
    expect(issuesOf({ ...midPhase, effectiveDate: "2027-01-12" }, [monday], "2027-01-13")).toEqual(["backdated"])
    expect(issuesOf({ ...midPhase, effectiveDate: "2027-01-13" }, [monday], "2027-01-13")).toEqual([])
    // Not even by replacing the row already there.
    expect(issuesOf({ ...monday, trainingKcal: 2700 }, [monday], "2027-01-13")).toEqual(["backdated"])
  })

  it("locks rows from the day after they start", () => {
    expect(isTargetLocked("2027-01-03", today)).toBe(true)
    expect(isTargetLocked("2027-01-04", today)).toBe(false)
  })

  it("requires a phase to start on a Monday, but not a change within it", () => {
    expect(issuesOf({ ...monday, effectiveDate: "2027-01-05" })).toEqual(["phase_not_monday"])
    expect(issuesOf({ ...midPhase, effectiveDate: "2027-01-20" }, [monday])).toEqual([])
  })

  it("needs a running phase to change or end", () => {
    expect(issuesOf(midPhase)).toEqual(["no_active_phase"])
    expect(issuesOf({ effectiveDate: "2027-01-10", kind: "end" })).toEqual(["no_active_phase"])
    expect(issuesOf({ effectiveDate: "2027-01-10", kind: "end" }, [monday])).toEqual([])
    // Replacing the phase's own start with a change leaves nothing to change.
    expect(issuesOf({ ...midPhase, effectiveDate: "2027-01-04" }, [monday])).toEqual(["no_active_phase"])
  })

  it("rejects unsafe calories, impossible macros and broken numbers", () => {
    expect(issuesOf({ ...monday, fatG: 30, proteinG: 100, restKcal: 1199 })).toEqual(["kcal_below_minimum"])
    expect(issuesOf({ ...monday, fatG: 30, proteinG: 100, restKcal: 1200 })).toEqual([])
    expect(issuesOf({ ...monday, proteinG: 400 })).toEqual(["macros_exceed_kcal"])
    expect(issuesOf({ ...monday, fatG: Number.NaN })).toEqual(["invalid_number"])
  })

  it("rejects a rate or length that cannot be meant", () => {
    expect(issuesOf({ ...monday, targetWeeklyChangePct: 0.5 })).toEqual(["weekly_change_invalid"])
    expect(issuesOf({ ...monday, targetWeeklyChangePct: -0.005 })).toEqual(["weekly_change_invalid"])
    expect(issuesOf({ ...monday, phaseLengthWeeks: 0 })).toEqual(["phase_length_invalid"])
  })
})

describe("reviewWeek", () => {
  const good = {
    averageWeightKg: 80,
    loggedDays: 7,
    phase: { lengthWeeks: 8, targetChange: -0.005, weekInPhase: 3 },
    twoWeekChange: -0.005,
    weighIns: 7,
  }

  it("checks in the order the handoff gives", () => {
    // Each step fixes only the first problem left, so the next one shows.
    const worst = { averageWeightKg: null, loggedDays: 0, phase: { ...good.phase, weekInPhase: 9 }, twoWeekChange: null, weighIns: 0 }
    expect(reviewWeek({ ...worst, phase: null })).toBeNull()
    expect(reviewWeek(worst)).toBe("PHASE_ENDED")
    expect(reviewWeek({ ...worst, phase: good.phase })).toBe("NEED_MORE_WEIGH_INS")
    expect(reviewWeek({ ...worst, phase: good.phase, weighIns: 4 })).toBe("NEED_MORE_NUTRITION_LOGS")
    expect(reviewWeek({ ...worst, loggedDays: 5, phase: good.phase, weighIns: 4 })).toBe("WAIT_FOR_WEIGHT_TREND")
    expect(reviewWeek({ ...good, twoWeekChange: null })).toBe("WAIT_FOR_2_WEEK_TREND")
    expect(reviewWeek({ ...good, phase: { ...good.phase, weekInPhase: 1 } })).toBe("WAIT_FOR_2_WEEK_TREND")
  })

  it("compares the trend with the target within 0.15 kg of body weight", () => {
    expect(reviewWeek(good)).toBe("TREND_NEAR_TARGET")
    // At 80 kg the tolerance is 0.1875%.
    expect(reviewWeek({ ...good, twoWeekChange: -0.0032 })).toBe("TREND_NEAR_TARGET")
    expect(reviewWeek({ ...good, twoWeekChange: -0.0031 })).toBe("REVIEW_TREND_VS_TARGET")
    expect(reviewWeek({ ...good, twoWeekChange: -0.0069 })).toBe("REVIEW_TREND_VS_TARGET")
  })

  it("uses the coach's own thresholds", () => {
    expect(reviewWeek({ ...good, weighIns: 3 }, { ...DEFAULT_NUTRITION_SETTINGS, minWeighInsPerWeek: 3 })).toBe("TREND_NEAR_TARGET")
  })
})

describe("buildNutritionWeeks", () => {
  function workbook(overrides: Partial<NutritionWeeksInput> = {}) {
    return buildNutritionWeeks({
      days: [], firstWeekStart: WORKBOOK_START, targets: workbookTargets, today: "2027-03-01", weekCount: 10, weights: [], ...overrides,
    })
  }

  it("matches the workbook's weeks", () => {
    const week4 = fullWeek("2027-01-02", 84)
    const week9 = fullWeek("2027-02-06", 83.76)
    const weeks = workbook({ days: [...week4.days, ...week9.days], weights: [...week4.weights, ...week9.weights] })

    expect(weeks[2]).toMatchObject({ phase: null, review: null, targets: null })
    expect(weeks[3]).toMatchObject({
      // 2 January has no target, so it is logged but not judged.
      adherence: { countedDays: 6 },
      loggedDays: 7,
      phase: { phase: "maintenance", targetChange: 0, weekInPhase: 1 },
      review: "WAIT_FOR_2_WEEK_TREND",
      weekEnd: "2027-01-08",
      weekStart: "2027-01-02",
    })
    expect(weeks[5].targets).toMatchObject({ restKcal: 2150, trainingKcal: 2600 })
    expect(weeks[7]).toMatchObject({ phase: { weekInPhase: 5 }, review: "PHASE_ENDED" })
    expect(weeks[8]).toMatchObject({ energyBalanceKcal: -461, phase: { phase: "cutting", targetChange: -0.005, weekInPhase: 1 } })
    expect(weeks[9].review).toBe("NEED_MORE_WEIGH_INS")
  })

  it("leaves earlier weeks untouched when a phase is added", () => {
    const history = [fullWeek("2027-01-16", 84), fullWeek("2027-01-23", 83.9)]
    const data = { days: history.flatMap((week) => week.days), weights: history.flatMap((week) => week.weights) }
    const before = workbook({ ...data, targets: [phase1, midPhase] })
    const after = workbook({ ...data, targets: [phase1, midPhase, phase2] })
    expect(after.slice(0, 8)).toEqual(before.slice(0, 8))
    expect(after[8]).not.toEqual(before[8])
  })

  // From here on, the app's own Monday weeks.
  const MONDAY = "2027-01-04"
  const cutting: NutritionTargetRow = { ...phase2, effectiveDate: MONDAY, fatG: 50, proteinG: 180, restKcal: 2000, trainingKcal: 2000 }
  function weeksAt(weightsKg: number[], overrides: Partial<NutritionWeeksInput> = {}, dayOverrides: Partial<NutritionDay> = {}) {
    const data = weightsKg.map((weightKg, index) => fullWeek(addDays(MONDAY, index * 7), weightKg, dayOverrides))
    return buildNutritionWeeks({
      days: data.flatMap((week) => week.days), firstWeekStart: MONDAY, targets: [cutting], today: "2027-06-01",
      weekCount: weightsKg.length, weights: data.flatMap((week) => week.weights), ...overrides,
    })
  }

  it("gives a phase its full length when it starts on a Monday", () => {
    const weeks = weeksAt([80, 80], { targets: [{ ...cutting, phaseLengthWeeks: 1 }] })
    expect(weeks.map((week) => week.phase?.weekInPhase)).toEqual([1, 2])
    expect(weeks[1].review).toBe("PHASE_ENDED")
  })

  it("averages the days weighed, one value a day, and compares with the week before", () => {
    const [first, second] = weeksAt([80], {
      weekCount: 2,
      weights: [
        { day: "2027-01-04", weightKg: 80 }, { day: "2027-01-04", weightKg: 82 }, { day: "2027-01-06", weightKg: 79 },
        { day: "2027-01-12", weightKg: 79.2 },
      ],
    })
    expect(first).toMatchObject({ averageWeightKg: 80, changeKg: null, changePct: null, weighIns: 2 })
    expect(second.changeKg).toBeCloseTo(-0.8)
    expect(second.changePct).toBeCloseTo(-0.01)
    expect(second.twoWeekChange).toBeNull()
  })

  it("averages only the days with data, and sums cardio", () => {
    const [week] = weeksAt([], {
      days: [
        day("2027-01-04", { cardioMinutes: 30, dayType: "training", kcal: 2100, proteinG: 150, steps: 8000 }),
        day("2027-01-05", { cardioMinutes: 20, kcal: 1900, proteinG: 170 }),
        day("2027-01-06", { dayType: "training", steps: 12000 }),
      ],
      weekCount: 1,
    })
    expect(week).toMatchObject({ averageKcal: 2000, averageProteinG: 160, averageSteps: 10000, averageWeightKg: null, cardioMinutes: 50, cardioSessions: 2, loggedDays: 2, trainingDays: 2 })
  })

  it("holds back the review and today's meals while the week runs", () => {
    const [week, next] = weeksAt([80, 80], { today: "2027-01-06" })
    expect(week).toMatchObject({ adherence: { countedDays: 2, onTargetDays: 2, pct: 1 }, loggedDays: 2, review: null, status: "current" })
    expect(next).toMatchObject({ loggedDays: 0, review: null, status: "upcoming" })
    expect(weeksAt([80], { today: "2027-01-10" })[0].status).toBe("current")
    expect(weeksAt([80], { today: "2027-01-11" })[0]).toMatchObject({ review: "WAIT_FOR_2_WEEK_TREND", status: "done" })
  })

  it("suggests a calorie step only after two weeks off the trend", () => {
    const weeks = weeksAt([80, 80, 80, 80])
    expect(weeks.map((week) => week.review)).toEqual([
      "WAIT_FOR_2_WEEK_TREND", "WAIT_FOR_2_WEEK_TREND", "REVIEW_TREND_VS_TARGET", "REVIEW_TREND_VS_TARGET",
    ])
    // Not losing on a cut: eat less.
    expect(weeks.map((week) => week.suggestion)).toEqual([null, null, null, { kcal: -200, type: "calorie_step" }])
  })

  it("suggests eating more when weight drops faster than planned", () => {
    expect(weeksAt([80, 78.8, 77.6, 76.4]).at(-1)?.suggestion).toEqual({ kcal: 200, type: "calorie_step" })
  })

  it("puts adherence before a calorie change", () => {
    expect(weeksAt([80, 80, 80, 80], {}, { kcal: 2600 }).at(-1)?.suggestion).toEqual({ type: "improve_adherence" })
  })

  it("never suggests going below the safe minimum", () => {
    const low = { ...cutting, fatG: 40, proteinG: 120, restKcal: 1300, trainingKcal: 1300 }
    const last = weeksAt([80, 80, 80, 80], { targets: [low] }, { kcal: 1300 }).at(-1)
    expect(last).toMatchObject({ review: "REVIEW_TREND_VS_TARGET", suggestion: null })
  })

  it("reads the lookback, so a week looks the same wherever the range starts", () => {
    const full = weeksAt([80, 80, 80, 80, 80])
    const data = [0, 1, 2, 3, 4].map((index) => fullWeek(addDays(MONDAY, index * 7), 80))
    const [last] = weeksAt([], {
      days: data.flatMap((week) => week.days), firstWeekStart: addDays(MONDAY, 28), weekCount: 1, weights: data.flatMap((week) => week.weights),
    })
    expect(last).toEqual(full[4])
  })
})
