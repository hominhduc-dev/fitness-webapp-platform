import { HealthProvider, MealStatus } from "@prisma/client"

import { addDays, average, weekIndexOf } from "../domain/calendar-day"
import {
  buildNutritionWeeks,
  evaluateDay,
  NUTRITION_LOOKBACK_WEEKS,
  resolveDayType,
  type DayType,
  type NutritionDay,
  type NutritionWeek,
} from "../domain/nutrition-tracking"
import type { SerializedProfile } from "./auth.service"
import { clientDayStart, formatClientDateKey, formatUtcDateOnly } from "./fitness-data/shared/dates"
import { assertCoach, assertCoachOwnsTrainee, ensurePrisma } from "./fitness-data/shared/guards"
import { listTrainingDays } from "./fitness-data/training-days"
import { loadNutritionSettings, loadNutritionTargetRows } from "./nutrition-targets.service"

/**
 * A trainee's weeks of food, weight and activity for their coach: loads the rows,
 * hands them to `domain/nutrition-tracking` as calendar days, and adds each day
 * and the coach's note. Trainees see neither the review nor the note.
 */

type CoachNutritionDay = {
  cardioMinutes: number | null
  day: string
  dayType: DayType
  /** Null when nothing was logged. */
  kcal: number | null
  /** Null for a day without a log or a coach target, and for today, which is not over. */
  onTarget: boolean | null
  proteinG: number | null
  steps: number | null
  targetKcal: number | null
  weightKg: number | null
}

type CoachNutritionWeek = NutritionWeek & { days: CoachNutritionDay[]; note: string | null }

function dateOf(key: string) {
  return new Date(`${key}T00:00:00.000Z`)
}

/** `from` and `to` are Mondays, the first and last week to return. */
async function getCoachNutritionWeeks(
  coach: SerializedProfile,
  traineeId: string,
  { from, to }: { from: string; to: string },
  now = new Date(),
): Promise<CoachNutritionWeek[]> {
  assertCoach(coach)
  await assertCoachOwnsTrainee(coach.id, traineeId)
  const db = ensurePrisma()
  const today = formatClientDateKey(now)
  const firstDay = addDays(from, -7 * NUTRITION_LOOKBACK_WEEKS)
  const lastDay = addDays(to, 6)
  const dates = { gte: dateOf(firstDay), lte: dateOf(lastDay) }

  const [targets, settings, meals, entries, watch, weighIns, trainingDays, notes] = await Promise.all([
    loadNutritionTargetRows(db, traineeId),
    loadNutritionSettings(db, traineeId),
    db.meal.groupBy({
      _sum: { calories: true, protein: true },
      by: ["loggedDate"],
      where: { loggedDate: dates, status: MealStatus.consumed, userId: traineeId },
    }),
    db.dailyTrackingEntry.findMany({
      select: { cardioMinutes: true, date: true, dayType: true, steps: true },
      where: { date: dates, traineeId },
    }),
    db.healthDailySummary.findMany({
      select: { date: true, steps: true },
      where: { date: dates, provider: HealthProvider.huawei, steps: { not: null }, userId: traineeId },
    }),
    db.bodyMetricEntry.findMany({
      select: { recordedAt: true, weightKg: true },
      where: {
        recordedAt: { gte: clientDayStart(dateOf(firstDay)), lt: clientDayStart(dateOf(addDays(lastDay, 1))) },
        traineeId,
        weightKg: { not: null },
      },
    }),
    listTrainingDays(db, traineeId, firstDay, lastDay, now),
    // Like the coach's other notes, one left by a previous coach stays private to them.
    db.weeklyNutritionNote.findMany({
      select: { body: true, weekStart: true },
      where: { coachId: coach.id, traineeId, weekStart: { gte: dateOf(from), lte: dateOf(to) } },
    }),
  ])

  const mealsByDay = new Map(meals.map((row) => [formatUtcDateOnly(row.loggedDate), row._sum]))
  const entriesByDay = new Map(entries.map((row) => [formatUtcDateOnly(row.date), row]))
  const watchByDay = new Map(watch.map((row) => [formatUtcDateOnly(row.date), row.steps]))
  const notesByWeek = new Map(notes.map((row) => [formatUtcDateOnly(row.weekStart), row.body]))
  const weights = weighIns.flatMap((row) =>
    row.weightKg == null ? [] : [{ day: formatClientDateKey(row.recordedAt), weightKg: row.weightKg }])

  const days = new Map<string, NutritionDay>()
  for (let day = firstDay; day <= lastDay; day = addDays(day, 1)) {
    const entry = entriesByDay.get(day)
    const eaten = mealsByDay.get(day)
    days.set(day, {
      cardioMinutes: entry?.cardioMinutes ?? null,
      day,
      dayType: resolveDayType(entry?.dayType, trainingDays.has(day)),
      kcal: eaten?.calories || null,
      proteinG: eaten?.protein ?? null,
      // As on the trainee's own screen, a number typed in wins over the watch.
      steps: entry?.steps ?? watchByDay.get(day) ?? null,
    })
  }

  const weekCount = weekIndexOf(to, from) + 1
  const weeks = buildNutritionWeeks({ days: [...days.values()], firstWeekStart: from, settings, targets, today, weekCount, weights })

  return weeks.map((week) => ({
    ...week,
    days: Array.from({ length: 7 }, (_, index) => {
      const day = days.get(addDays(week.weekStart, index))!
      const { onTarget, target } = evaluateDay(targets, day, settings.calorieTolerancePct)
      return {
        ...day,
        onTarget: day.day < today ? onTarget : null,
        targetKcal: target?.kcal ?? null,
        weightKg: average(weights.filter((entry) => entry.day === day.day).map((entry) => entry.weightKg)),
      }
    }),
    note: notesByWeek.get(week.weekStart) ?? null,
  }))
}

/** One note a week; saving it blank removes it. */
async function saveWeeklyNutritionNote(coach: SerializedProfile, traineeId: string, weekStart: string, body: string) {
  assertCoach(coach)
  await assertCoachOwnsTrainee(coach.id, traineeId)
  const db = ensurePrisma()
  const key = { traineeId, weekStart: dateOf(weekStart) }

  if (!body) {
    await db.weeklyNutritionNote.deleteMany({ where: { ...key, coachId: coach.id } })
    return { note: null, weekStart }
  }
  const data = { body, coachId: coach.id }
  await db.weeklyNutritionNote.upsert({ create: { ...data, ...key }, update: data, where: { traineeId_weekStart: key } })
  return { note: body, weekStart }
}

export { getCoachNutritionWeeks, saveWeeklyNutritionNote }
export type { CoachNutritionDay, CoachNutritionWeek }
