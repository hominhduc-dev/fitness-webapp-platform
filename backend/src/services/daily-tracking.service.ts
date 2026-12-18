import { HealthProvider, type CardioIntensity, type Prisma } from "@prisma/client"

import { resolveDayType, type DayType } from "../domain/nutrition-tracking"
import type { SerializedProfile } from "./auth.service"
import { ValidationError } from "./errors"
import { formatClientDateKey } from "./fitness-data/shared/dates"
import { assertCoach, assertCoachOwnsTrainee, assertTrainee, ensurePrisma } from "./fitness-data/shared/guards"
import { listTrainingDays } from "./fitness-data/training-days"
import { getNutritionTargetsForDay, type NutritionTargetOwner } from "./nutrition-targets.service"

/** What a trainee records about a day besides food: training or rest, steps and cardio. */

type DayTracking = {
  cardio: { intensity: CardioIntensity | null; minutes: number } | null
  steps: number | null
  /** Where the steps came from. A number typed in wins over the watch. */
  stepsSource: "manual" | "watch" | null
}

/** A field left out keeps its value; null clears it. */
type DayTrackingInput = {
  cardio?: { intensity?: CardioIntensity | null; minutes: number } | null
  dayType?: DayType
  steps?: number | null
}

function dateOf(key: string) {
  return new Date(`${key}T00:00:00.000Z`)
}

async function getDayTracking(traineeId: string, day: string): Promise<DayTracking> {
  const db = ensurePrisma()
  const date = dateOf(day)
  const [entry, watch] = await Promise.all([
    db.dailyTrackingEntry.findUnique({
      select: { cardioIntensity: true, cardioMinutes: true, steps: true },
      where: { traineeId_date: { date, traineeId } },
    }),
    db.healthDailySummary.findUnique({
      select: { steps: true },
      where: { userId_provider_date: { date, provider: HealthProvider.huawei, userId: traineeId } },
    }),
  ])
  const steps = entry?.steps ?? watch?.steps ?? null
  return {
    cardio: entry?.cardioMinutes ? { intensity: entry.cardioIntensity, minutes: entry.cardioMinutes } : null,
    steps,
    stepsSource: steps === null ? null : entry?.steps != null ? "manual" : "watch",
  }
}

async function saveDay(owner: NutritionTargetOwner, day: string, input: DayTrackingInput, now: Date) {
  const data: Prisma.DailyTrackingEntryUncheckedUpdateInput = {
    ...(input.dayType && { dayType: input.dayType, dayTypeSource: "manual" }),
    ...(input.steps !== undefined && { steps: input.steps }),
    ...(input.cardio !== undefined && {
      cardioIntensity: input.cardio?.intensity ?? null,
      cardioMinutes: input.cardio?.minutes ?? null,
    }),
  }
  const key = { date: dateOf(day), traineeId: owner.id }
  await ensurePrisma().dailyTrackingEntry.upsert({
    create: { ...(data as Omit<Prisma.DailyTrackingEntryUncheckedCreateInput, "date" | "traineeId">), ...key },
    update: data,
    where: { traineeId_date: key },
  })

  const [{ dayType, source: targetSource, ...targets }, tracking] = await Promise.all([
    getNutritionTargetsForDay(owner, day, now),
    getDayTracking(owner.id, day),
  ])
  return { date: day, dayType, targets, targetSource, tracking }
}

async function saveDayTrackingForUser(profile: SerializedProfile, day: string, input: DayTrackingInput, now = new Date()) {
  assertTrainee(profile)
  // The day type may be planned ahead; steps and cardio are what was done.
  if (day > formatClientDateKey(now) && (input.steps != null || input.cardio != null)) {
    throw new ValidationError("Chưa thể nhập số bước và cardio cho ngày chưa tới.")
  }
  return saveDay(profile, day, input, now)
}

async function saveCoachDayType(coach: SerializedProfile, traineeId: string, day: string, dayType: DayType, now = new Date()) {
  assertCoach(coach)
  return saveDay(await assertCoachOwnsTrainee(coach.id, traineeId), day, { dayType }, now)
}

/**
 * Called when food goes into the diary: from then on the day keeps the type its
 * schedule gave it, so editing the program later does not change what the day
 * was held to. A type already saved, by hand or by an earlier meal, stays.
 *
 * Trainees without a coach have one goal for every day, so there is nothing to keep.
 */
async function keepDayType(
  db: Prisma.TransactionClient,
  trainee: Pick<NutritionTargetOwner, "coachId" | "id">,
  day: string,
  now = new Date(),
) {
  if (!trainee.coachId) return
  const key = { date: dateOf(day), traineeId: trainee.id }
  const saved = await db.dailyTrackingEntry.findUnique({ select: { dayType: true }, where: { traineeId_date: key } })
  if (saved?.dayType) return

  const trainingDays = await listTrainingDays(db, trainee.id, day, day, now)
  const choice = { dayType: resolveDayType(null, trainingDays.has(day)), dayTypeSource: "schedule" as const }
  // Neither write can overwrite a type saved by another request in the meantime.
  await db.dailyTrackingEntry.createMany({ data: [{ ...key, ...choice }], skipDuplicates: true })
  await db.dailyTrackingEntry.updateMany({ data: choice, where: { ...key, dayType: null } })
}

export { getDayTracking, keepDayType, saveCoachDayType, saveDayTrackingForUser }
export type { DayTracking, DayTrackingInput }
