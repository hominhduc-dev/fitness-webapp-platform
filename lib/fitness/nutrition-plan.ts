import type { NutritionDailyTargets, NutritionPhase } from "@/lib/fitness/api"

/**
 * The sums the coach's target form shows while they type. The backend mirror is
 * `backend/src/domain/nutrition-tracking.ts`, which checks them again on save;
 * keep the two in step.
 */

export const MIN_SAFE_DAILY_CALORIES = 1200
/** Percent of body weight a week; above it the number is a typo. */
export const MAX_WEEKLY_CHANGE_PERCENT = 2

const KCAL_PER_KG = 7700
const PHASE_DIRECTION: Record<NutritionPhase, -1 | 0 | 1> = { bulking: 1, cutting: -1, maintenance: 0 }

/** Daily calories that move body weight at the chosen rate: maintenance ± weight × % × 7,700 / 7. */
export function suggestDailyKcal(input: { maintenanceKcal: number; phase: NutritionPhase; weeklyChangePercent: number; weightKg: number }) {
  const weeklyKg = (PHASE_DIRECTION[input.phase] * input.weeklyChangePercent * input.weightKg) / 100
  return Math.round(input.maintenanceKcal + (weeklyKg * KCAL_PER_KG) / 7)
}

/** Grams of carbs left once protein and fat are covered; negative when they do not fit. */
export function carbsFor(kcal: number, targets: Pick<NutritionDailyTargets, "fatG" | "proteinG">) {
  return (kcal - 4 * targets.proteinG - 9 * targets.fatG) / 4
}

const DAY_MS = 24 * 60 * 60 * 1000

export function addDaysToKey(day: string, days: number) {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

/** The Monday of the week a `YYYY-MM-DD` day is in. */
export function mondayOf(day: string) {
  return addDaysToKey(day, -((new Date(`${day}T00:00:00.000Z`).getUTCDay() + 6) % 7))
}
