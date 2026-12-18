/**
 * Arithmetic on `YYYY-MM-DD` day keys, for the pure domain modules. The caller
 * turns instants into keys in the viewer's time zone, so none is involved here.
 */

const DAY_MS = 24 * 60 * 60 * 1000

/** Whole days since the epoch, so days can be compared and subtracted. */
export function dayNumber(key: string) {
  return Math.round(Date.parse(`${key}T00:00:00.000Z`) / DAY_MS)
}

export function dayKey(value: number) {
  return new Date(value * DAY_MS).toISOString().slice(0, 10)
}

export function addDays(key: string, days: number) {
  return dayKey(dayNumber(key) + days)
}

export function isMonday(key: string) {
  return new Date(dayNumber(key) * DAY_MS).getUTCDay() === 1
}

/** Zero-based week a day falls in, counted from `firstWeekStart`; negative before it. */
export function weekIndexOf(day: string, firstWeekStart: string) {
  return Math.floor((dayNumber(day) - dayNumber(firstWeekStart)) / 7)
}

export function average(values: readonly number[]) {
  return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null
}

/**
 * Weigh-ins grouped by week index, one value a day, so weighing in twice does
 * not count double.
 */
export function dailyWeightsByWeek(weights: ReadonlyArray<{ day: string; weightKg: number }>, firstWeekStart: string) {
  const byDay = new Map<string, number[]>()
  for (const entry of weights) {
    if (entry.weightKg > 0) byDay.set(entry.day, [...(byDay.get(entry.day) ?? []), entry.weightKg])
  }
  const byWeek = new Map<number, number[]>()
  for (const [day, values] of byDay) {
    const week = weekIndexOf(day, firstWeekStart)
    byWeek.set(week, [...(byWeek.get(week) ?? []), average(values)!])
  }
  return byWeek
}
