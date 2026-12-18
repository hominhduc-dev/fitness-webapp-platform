import { MIN_SAFE_DAILY_CALORIES } from "../lib/nutrition/safety"
import { addDays, average, dailyWeightsByWeek, isMonday, weekIndexOf } from "./calendar-day"

/**
 * Nutrition phases, the targets in force on a day, and the weekly Coach Review.
 * The rules are written up in docs/plans/nutrition-tracking.md.
 *
 * Pure: every day is a `YYYY-MM-DD` key in the trainee's calendar, and the first
 * day of the week comes from the caller.
 */

export type NutritionPhase = "bulking" | "cutting" | "maintenance"
export type DayType = "rest" | "training"

export type DailyTargets = {
  fatG: number
  proteinG: number
  restKcal: number
  trainingKcal: number
}

/**
 * One dated change of target. The rows are the history: a day reads the latest
 * row on or before it, so adding a later row never changes an earlier day.
 */
export type NutritionTargetRow = { effectiveDate: string } & (
  | ({
      kind: "phase_start"
      phase: NutritionPhase
      phaseLengthWeeks: number
      /** Fraction of body weight, never negative: 0.005 is 0.5%. The phase gives the direction. */
      targetWeeklyChangePct: number
    } & DailyTargets)
  | ({ kind: "adjustment" } & DailyTargets)
  /** The coach's targets stop here and the trainee's own goal applies again. */
  | { kind: "end" }
)

type PhaseStartRow = Extract<NutritionTargetRow, { kind: "phase_start" }>

export type NutritionSettings = {
  calorieStepKcal: number
  calorieTolerancePct: number
  minNutritionLogsPerWeek: number
  minWeighInsPerWeek: number
  weightTrendToleranceKg: number
}

export const DEFAULT_NUTRITION_SETTINGS: NutritionSettings = {
  calorieStepKcal: 200,
  calorieTolerancePct: 0.1,
  minNutritionLogsPerWeek: 5,
  minWeighInsPerWeek: 4,
  weightTrendToleranceKg: 0.15,
}

/** Share of days on target from which a stalled trend is blamed on the target, not on compliance. */
export const GOOD_ADHERENCE = 0.8
/** Above this a rate is a typo, such as 0.5 entered for 0.5%. */
export const MAX_WEEKLY_CHANGE_PCT = 0.02
/**
 * Weeks of data needed before the first week asked for: its suggestion reads the
 * review of the week before, whose two-week trend reads two weeks further back.
 */
export const NUTRITION_LOOKBACK_WEEKS = 3

const KCAL_PER_KG = 7700
const PHASE_DIRECTION: Record<NutritionPhase, -1 | 0 | 1> = { bulking: 1, cutting: -1, maintenance: 0 }

function latestRow<T extends NutritionTargetRow>(rows: readonly T[], day: string) {
  return rows.reduce<T | null>(
    (latest, row) => (row.effectiveDate <= day && (!latest || row.effectiveDate > latest.effectiveDate) ? row : latest),
    null,
  )
}

/** The coach's targets on a day, or null when none are in force. */
export function resolveTargets(rows: readonly NutritionTargetRow[], day: string): DailyTargets | null {
  const row = latestRow(rows, day)
  if (!row || row.kind === "end") return null
  return { fatG: row.fatG, proteinG: row.proteinG, restKcal: row.restKcal, trainingKcal: row.trainingKcal }
}

/** The phase running on a day. Changing the calories mid-phase does not restart it. */
export function resolvePhase(rows: readonly NutritionTargetRow[], day: string): PhaseStartRow | null {
  const row = latestRow(rows.filter((entry) => entry.kind !== "adjustment"), day)
  return row?.kind === "phase_start" ? row : null
}

/** Where a day stands in the phase running on it. */
export function describePhase(rows: readonly NutritionTargetRow[], day: string) {
  const running = resolvePhase(rows, day)
  return running && {
    lengthWeeks: running.phaseLengthWeeks,
    phase: running.phase,
    startDate: running.effectiveDate,
    targetChange: signedWeeklyChange(running.phase, running.targetWeeklyChangePct),
    weekInPhase: weekIndexOf(day, running.effectiveDate) + 1,
  }
}

/** The first change or end that no phase leads up to, as when its phase is removed. */
export function findOrphanedRow(rows: readonly NutritionTargetRow[]) {
  let running = false
  for (const row of [...rows].sort((left, right) => left.effectiveDate.localeCompare(right.effectiveDate))) {
    if (row.kind !== "phase_start" && !running) return row
    running = row.kind !== "end"
  }
  return null
}

/** What is left for carbs once protein and fat are covered. */
export function carbsFor(kcal: number, targets: Pick<DailyTargets, "fatG" | "proteinG">) {
  return (kcal - 4 * targets.proteinG - 9 * targets.fatG) / 4
}

/** Intended weekly change as a signed fraction: negative when cutting, 0 in maintenance. */
export function signedWeeklyChange(phase: NutritionPhase, targetWeeklyChangePct: number) {
  return phase === "maintenance" ? 0 : PHASE_DIRECTION[phase] * targetWeeklyChangePct
}

/** Daily surplus (or deficit, when negative) that moves body weight at a signed weekly rate. */
export function energyBalanceKcal(weeklyChange: number, weightKg: number) {
  return Math.round((weeklyChange * weightKg * KCAL_PER_KG) / 7)
}

/** Starting point for the coach's planning form; the coach decides the saved number. */
export function suggestDailyKcal(input: {
  maintenanceKcal: number
  phase: NutritionPhase
  targetWeeklyChangePct: number
  weightKg: number
}) {
  return Math.round(input.maintenanceKcal + energyBalanceKcal(signedWeeklyChange(input.phase, input.targetWeeklyChangePct), input.weightKg))
}

/** Past rows are history. Today's and later ones can still be replaced or removed. */
export function isTargetLocked(effectiveDate: string, today: string) {
  return effectiveDate < today
}

export type NutritionTargetIssue =
  | "backdated"
  | "invalid_number"
  | "kcal_below_minimum"
  | "macros_exceed_kcal"
  | "no_active_phase"
  | "phase_length_invalid"
  | "phase_not_monday"
  | "weekly_change_invalid"

/**
 * Everything wrong with a row before it is saved. It replaces a row already on
 * its date, so that one is not counted as existing.
 */
export function findTargetIssues(
  row: NutritionTargetRow,
  context: { existing: readonly NutritionTargetRow[]; today: string },
): NutritionTargetIssue[] {
  const issues: NutritionTargetIssue[] = []
  const others = context.existing.filter((entry) => entry.effectiveDate !== row.effectiveDate)

  // The very first row has no history to rewrite, so a running phase can be entered late.
  if (isTargetLocked(row.effectiveDate, context.today) && context.existing.length > 0) issues.push("backdated")

  if (row.kind === "phase_start") {
    // Weeks run from Monday: a phase starting on a Sunday would spend its first week on one day.
    if (!isMonday(row.effectiveDate)) issues.push("phase_not_monday")
    if (!Number.isInteger(row.phaseLengthWeeks) || row.phaseLengthWeeks < 1) issues.push("phase_length_invalid")
    if (!(row.targetWeeklyChangePct >= 0 && row.targetWeeklyChangePct <= MAX_WEEKLY_CHANGE_PCT)) issues.push("weekly_change_invalid")
  } else if (!resolvePhase(others, row.effectiveDate)) {
    issues.push("no_active_phase")
  }
  if (row.kind === "end") return issues

  if (![row.trainingKcal, row.restKcal, row.proteinG, row.fatG].every((value) => Number.isFinite(value) && value >= 0)) {
    return [...issues, "invalid_number"]
  }
  const lowestKcal = Math.min(row.trainingKcal, row.restKcal)
  if (lowestKcal < MIN_SAFE_DAILY_CALORIES) issues.push("kcal_below_minimum")
  if (carbsFor(lowestKcal, row) < 0) issues.push("macros_exceed_kcal")
  return issues
}

/** A saved day type, chosen or frozen, outlives later changes to the schedule. */
export function resolveDayType(saved: DayType | null | undefined, hasPlannedSession: boolean): DayType {
  return saved ?? (hasPlannedSession ? "training" : "rest")
}

export type DayEvaluation = {
  /** Null when the day has no log or no target to hold it to. */
  kcalDiff: number | null
  onTarget: boolean | null
  target: { carbsG: number; fatG: number; kcal: number; proteinG: number } | null
}

export function evaluateDay(
  rows: readonly NutritionTargetRow[],
  day: { day: string; dayType: DayType; kcal: number | null },
  calorieTolerancePct = DEFAULT_NUTRITION_SETTINGS.calorieTolerancePct,
): DayEvaluation {
  const targets = resolveTargets(rows, day.day)
  if (!targets) return { kcalDiff: null, onTarget: null, target: null }

  const kcal = day.dayType === "training" ? targets.trainingKcal : targets.restKcal
  const target = { carbsG: carbsFor(kcal, targets), fatG: targets.fatG, kcal, proteinG: targets.proteinG }
  if (!isLogged(day.kcal)) return { kcalDiff: null, onTarget: null, target }

  const kcalDiff = day.kcal - kcal
  return { kcalDiff, onTarget: Math.abs(kcalDiff) <= kcal * calorieTolerancePct, target }
}

function isLogged(kcal: number | null): kcal is number {
  return kcal != null && kcal > 0
}

export type CoachReviewStatus =
  | "NEED_MORE_NUTRITION_LOGS"
  | "NEED_MORE_WEIGH_INS"
  | "PHASE_ENDED"
  | "REVIEW_TREND_VS_TARGET"
  | "TREND_NEAR_TARGET"
  | "WAIT_FOR_2_WEEK_TREND"
  | "WAIT_FOR_WEIGHT_TREND"

/** The order matters: missing data is reported before any reading of the trend. */
export function reviewWeek(
  week: {
    averageWeightKg: number | null
    loggedDays: number
    phase: { lengthWeeks: number; targetChange: number; weekInPhase: number } | null
    twoWeekChange: number | null
    weighIns: number
  },
  settings: NutritionSettings = DEFAULT_NUTRITION_SETTINGS,
): CoachReviewStatus | null {
  const { averageWeightKg, phase, twoWeekChange } = week
  if (!phase) return null
  if (phase.weekInPhase > phase.lengthWeeks) return "PHASE_ENDED"
  if (week.weighIns < settings.minWeighInsPerWeek) return "NEED_MORE_WEIGH_INS"
  if (week.loggedDays < settings.minNutritionLogsPerWeek) return "NEED_MORE_NUTRITION_LOGS"
  if (averageWeightKg == null) return "WAIT_FOR_WEIGHT_TREND"
  if (phase.weekInPhase > 1 && twoWeekChange != null) {
    return Math.abs(twoWeekChange - phase.targetChange) <= settings.weightTrendToleranceKg / averageWeightKg
      ? "TREND_NEAR_TARGET"
      : "REVIEW_TREND_VS_TARGET"
  }
  return "WAIT_FOR_2_WEEK_TREND"
}

/** Advice for the coach. Nothing is ever applied on its own. */
export type WeekSuggestion = { kcal: number; type: "calorie_step" } | { type: "improve_adherence" }

export type NutritionDay = {
  cardioMinutes: number | null
  day: string
  dayType: DayType
  /** Eaten that day; null or 0 when nothing was logged. */
  kcal: number | null
  proteinG: number | null
  steps: number | null
}

export type NutritionWeek = {
  adherence: { countedDays: number; onTargetDays: number; pct: number | null }
  averageKcal: number | null
  averageProteinG: number | null
  averageSteps: number | null
  averageWeightKg: number | null
  cardioMinutes: number
  /** Days with any cardio. */
  cardioSessions: number
  /** Against the week before; the percentages here are fractions. */
  changeKg: number | null
  changePct: number | null
  energyBalanceKcal: number | null
  loggedDays: number
  phase: {
    lengthWeeks: number
    phase: NutritionPhase
    startDate: string
    targetChange: number
    weekInPhase: number
  } | null
  /** Null until the week is over, since a half week always looks short of data. */
  review: CoachReviewStatus | null
  status: "current" | "done" | "upcoming"
  suggestion: WeekSuggestion | null
  /** In force on the week's last day. */
  targets: DailyTargets | null
  trainingDays: number
  /** Mean of this week's and last week's change. */
  twoWeekChange: number | null
  weekEnd: string
  weekStart: string
  weighIns: number
}

export type NutritionWeeksInput = {
  /** Include `NUTRITION_LOOKBACK_WEEKS` before the first week; days with nothing recorded can be left out. */
  days: readonly NutritionDay[]
  firstWeekStart: string
  settings?: NutritionSettings
  targets: readonly NutritionTargetRow[]
  today: string
  weekCount: number
  /** Needs the same lookback as `days`. */
  weights: ReadonlyArray<{ day: string; weightKg: number }>
}

function present(values: ReadonlyArray<number | null>) {
  return values.filter((value): value is number => value != null)
}

function suggestFor(week: NutritionWeek, previous: NutritionWeek | undefined, settings: NutritionSettings): WeekSuggestion | null {
  // One week off the trend is noise; two in a row are worth acting on.
  if (week.review !== "REVIEW_TREND_VS_TARGET" || previous?.review !== "REVIEW_TREND_VS_TARGET") return null
  if (!week.phase || !week.targets || week.twoWeekChange == null) return null

  const counted = week.adherence.countedDays + previous.adherence.countedDays
  if (counted === 0) return null
  if ((week.adherence.onTargetDays + previous.adherence.onTargetDays) / counted < GOOD_ADHERENCE) return { type: "improve_adherence" }

  const kcal = week.twoWeekChange > week.phase.targetChange ? -settings.calorieStepKcal : settings.calorieStepKcal
  const lowestKcal = Math.min(week.targets.trainingKcal, week.targets.restKcal)
  return lowestKcal + kcal < MIN_SAFE_DAILY_CALORIES ? null : { kcal, type: "calorie_step" }
}

export function buildNutritionWeeks(input: NutritionWeeksInput): NutritionWeek[] {
  const settings = input.settings ?? DEFAULT_NUTRITION_SETTINGS
  const weightsByWeek = dailyWeightsByWeek(input.weights, input.firstWeekStart)
  const daysByWeek = new Map<number, NutritionDay[]>()
  for (const day of input.days) {
    const week = weekIndexOf(day.day, input.firstWeekStart)
    daysByWeek.set(week, [...(daysByWeek.get(week) ?? []), day])
  }

  const averageWeight = (week: number) => average(weightsByWeek.get(week) ?? [])
  const weeklyChange = (week: number) => {
    const current = averageWeight(week)
    const previous = averageWeight(week - 1)
    return current == null || previous == null ? null : current / previous - 1
  }

  const weeks: NutritionWeek[] = []
  // Starts one week early, for the suggestion of the first week returned.
  for (let index = -1; index < input.weekCount; index += 1) {
    const weekStart = addDays(input.firstWeekStart, index * 7)
    const weekEnd = addDays(weekStart, 6)
    const status = input.today < weekStart ? "upcoming" : input.today <= weekEnd ? "current" : "done"
    const days = daysByWeek.get(index) ?? []
    // Today's meals are still being logged, so they would read as a shortfall.
    const loggedDays = days.filter((day) => day.day < input.today && isLogged(day.kcal))
    const judged = loggedDays.map((day) => evaluateDay(input.targets, day, settings.calorieTolerancePct).onTarget)
    const countedDays = judged.filter((onTarget) => onTarget != null).length
    const onTargetDays = judged.filter(Boolean).length

    const averageWeightKg = averageWeight(index)
    const previousWeightKg = averageWeight(index - 1)
    const changePct = weeklyChange(index)
    const previousChangePct = weeklyChange(index - 1)
    const twoWeekChange = changePct == null || previousChangePct == null ? null : (changePct + previousChangePct) / 2

    // Read on the last day, so the week a phase starts in is its first.
    const phase = describePhase(input.targets, weekEnd)
    const weighIns = weightsByWeek.get(index)?.length ?? 0

    const week: NutritionWeek = {
      adherence: { countedDays, onTargetDays, pct: countedDays > 0 ? onTargetDays / countedDays : null },
      averageKcal: average(present(loggedDays.map((day) => day.kcal))),
      averageProteinG: average(present(loggedDays.map((day) => day.proteinG))),
      averageSteps: average(present(days.map((day) => day.steps))),
      averageWeightKg,
      cardioMinutes: days.reduce((sum, day) => sum + (day.cardioMinutes ?? 0), 0),
      cardioSessions: days.filter((day) => day.cardioMinutes).length,
      changeKg: averageWeightKg == null || previousWeightKg == null ? null : averageWeightKg - previousWeightKg,
      changePct,
      energyBalanceKcal: phase && averageWeightKg != null ? energyBalanceKcal(phase.targetChange, averageWeightKg) : null,
      loggedDays: loggedDays.length,
      phase,
      review: status === "done" ? reviewWeek({ averageWeightKg, loggedDays: loggedDays.length, phase, twoWeekChange, weighIns }, settings) : null,
      status,
      suggestion: null,
      targets: resolveTargets(input.targets, weekEnd),
      trainingDays: days.filter((day) => day.dayType === "training").length,
      twoWeekChange,
      weekEnd,
      weekStart,
      weighIns,
    }
    weeks.push({ ...week, suggestion: suggestFor(week, weeks.at(-1), settings) })
  }

  return weeks.slice(1)
}
