import { isDeepStrictEqual } from "node:util"

import { Prisma } from "@prisma/client"

import { addDays } from "../domain/calendar-day"
import {
  DEFAULT_NUTRITION_SETTINGS,
  describePhase,
  evaluateDay,
  findOrphanedRow,
  findTargetIssues,
  isTargetLocked,
  MAX_WEEKLY_CHANGE_PCT,
  resolveDayType,
  resolveTargets,
  type DayType,
  type NutritionTargetIssue,
  type NutritionTargetRow,
} from "../domain/nutrition-tracking"
import { MIN_SAFE_DAILY_CALORIES } from "../lib/nutrition/safety"
import { retryTransaction } from "../lib/prisma"
import type { SerializedProfile } from "./auth.service"
import { ConflictError, NotFoundError, ValidationError } from "./errors"
import { formatClientDateKey, formatUtcDateOnly } from "./fitness-data/shared/dates"
import { assertCoach, assertCoachOwnsTrainee, ensurePrisma } from "./fitness-data/shared/guards"
import { listTrainingDays } from "./fitness-data/training-days"
import { notifyTraineeOfNutritionTargets } from "./notifications/nutrition-target-notifications"

/**
 * The nutrition targets a coach sets for a trainee. The rows are dated and rows
 * already in force are never edited; the rules live in `domain/nutrition-tracking`.
 */

const TARGET_SELECT = {
  createdAt: true,
  createdBy: { select: { name: true } },
  effectiveDate: true,
  fatG: true,
  id: true,
  kind: true,
  phase: true,
  phaseLengthWeeks: true,
  proteinG: true,
  reason: true,
  restKcal: true,
  targetWeeklyChangePct: true,
  trainingKcal: true,
} satisfies Prisma.NutritionTargetSelect

type TargetRecord = Prisma.NutritionTargetGetPayload<{ select: typeof TARGET_SELECT }>

type NutritionTargetInput = NutritionTargetRow & { reason?: string }

const ISSUE_MESSAGES: Record<NutritionTargetIssue, string> = {
  backdated: "Không thể thay đổi mục tiêu của ngày đã qua.",
  invalid_number: "Kcal, protein và fat phải là số không âm.",
  kcal_below_minimum: `Kcal mỗi ngày phải từ ${MIN_SAFE_DAILY_CALORIES} trở lên.`,
  macros_exceed_kcal: "Protein và fat đã vượt quá tổng kcal trong ngày.",
  no_active_phase: "Học viên chưa có giai đoạn nào đang chạy vào ngày này.",
  phase_length_invalid: "Số tuần của giai đoạn phải từ 1 trở lên.",
  phase_not_monday: "Giai đoạn mới phải bắt đầu vào thứ Hai.",
  weekly_change_invalid: `Tốc độ thay đổi cân nặng phải từ 0 đến ${MAX_WEEKLY_CHANGE_PCT * 100}% mỗi tuần.`,
}

function dateOf(key: string) {
  return new Date(`${key}T00:00:00.000Z`)
}

/** The database guarantees each kind has its numbers (`NutritionTarget_shape_check`). */
function toTargetRow(record: Omit<TargetRecord, "createdAt" | "createdBy" | "id" | "reason">): NutritionTargetRow {
  const effectiveDate = formatUtcDateOnly(record.effectiveDate)
  if (record.kind === "end") return { effectiveDate, kind: "end" }
  const daily = {
    fatG: record.fatG!,
    proteinG: record.proteinG!,
    restKcal: record.restKcal!,
    trainingKcal: record.trainingKcal!,
  }
  return record.kind === "adjustment"
    ? { ...daily, effectiveDate, kind: "adjustment" }
    : {
        ...daily,
        effectiveDate,
        kind: "phase_start",
        phase: record.phase!,
        phaseLengthWeeks: record.phaseLengthWeeks!,
        targetWeeklyChangePct: record.targetWeeklyChangePct!,
      }
}

/** Every column, so replacing a row clears what the new kind does not use. */
function toColumns(row: NutritionTargetRow) {
  return {
    fatG: row.kind === "end" ? null : row.fatG,
    kind: row.kind,
    phase: row.kind === "phase_start" ? row.phase : null,
    phaseLengthWeeks: row.kind === "phase_start" ? row.phaseLengthWeeks : null,
    proteinG: row.kind === "end" ? null : row.proteinG,
    restKcal: row.kind === "end" ? null : row.restKcal,
    targetWeeklyChangePct: row.kind === "phase_start" ? row.targetWeeklyChangePct : null,
    trainingKcal: row.kind === "end" ? null : row.trainingKcal,
  }
}

function serializeTargets(records: readonly TargetRecord[], today: string) {
  const rows = records.map(toTargetRow)
  const daily = resolveTargets(rows, today)
  return {
    current: daily && { ...daily, phase: describePhase(rows, today) },
    // Newest first, as the history reads.
    targets: records
      .map((record, index) => ({
        ...rows[index],
        createdAt: record.createdAt.toISOString(),
        createdByName: record.createdBy?.name ?? null,
        id: record.id,
        locked: isTargetLocked(rows[index].effectiveDate, today),
        reason: record.reason,
      }))
      .reverse(),
  }
}

function listTargetRecords(db: Prisma.TransactionClient, traineeId: string) {
  return db.nutritionTarget.findMany({
    orderBy: { effectiveDate: "asc" },
    select: TARGET_SELECT,
    where: { traineeId },
  })
}

/** The trainee's whole target history as the domain reads it, oldest first. */
async function loadNutritionTargetRows(db: Prisma.TransactionClient, traineeId: string) {
  return (await listTargetRecords(db, traineeId)).map(toTargetRow)
}

/** A change further on would be left without the phase it belongs to. */
function assertNothingOrphaned(rows: readonly NutritionTargetRow[]) {
  const orphan = findOrphanedRow(rows)
  if (orphan) {
    throw new ConflictError(`Thay đổi ngày ${orphan.effectiveDate} đang dựa vào giai đoạn này. Hãy xoá thay đổi đó trước.`)
  }
}

/** Serializable, so two tabs cannot each pass the checks and together break the history. */
function changeTargets(traineeId: string, today: string, change: (tx: Prisma.TransactionClient, records: TargetRecord[]) => Promise<unknown>) {
  return retryTransaction(() =>
    ensurePrisma().$transaction(
      async (tx) => {
        await change(tx, await listTargetRecords(tx, traineeId))
        return serializeTargets(await listTargetRecords(tx, traineeId), today)
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  )
}

async function getCoachNutritionTargets(coach: SerializedProfile, traineeId: string, now = new Date()) {
  assertCoach(coach)
  await assertCoachOwnsTrainee(coach.id, traineeId)
  return serializeTargets(await listTargetRecords(ensurePrisma(), traineeId), formatClientDateKey(now))
}

/** Adds a phase, a change within it, or its end. A row already on that date is replaced. */
async function saveCoachNutritionTarget(coach: SerializedProfile, traineeId: string, input: NutritionTargetInput, now = new Date()) {
  assertCoach(coach)
  await assertCoachOwnsTrainee(coach.id, traineeId)
  const today = formatClientDateKey(now)
  const { reason, ...row } = input
  let sameNumbers = false

  const saved = await changeTargets(traineeId, today, async (tx, records) => {
    const existing = records.map(toTargetRow)
    const replaced = existing.find((entry) => entry.effectiveDate === row.effectiveDate)
    sameNumbers = replaced !== undefined && isDeepStrictEqual(toColumns(replaced), toColumns(row))
    const issues = findTargetIssues(row, { existing, today })
    if (issues.length > 0) {
      throw new ValidationError(issues.map((issue) => ISSUE_MESSAGES[issue]).join(" "), { details: issues.map((code) => ({ code })) })
    }
    assertNothingOrphaned([...existing.filter((entry) => entry.effectiveDate !== row.effectiveDate), row])

    const data = { ...toColumns(row), createdById: coach.id, reason: reason || null }
    const effectiveDate = dateOf(row.effectiveDate)
    await tx.nutritionTarget.upsert({
      create: { ...data, effectiveDate, traineeId },
      update: data,
      where: { traineeId_effectiveDate: { effectiveDate, traineeId } },
    })
  })
  // Rewording the reason, which only the coach sees, is no news to the trainee.
  if (!sameNumbers) {
    await notifyTraineeOfNutritionTargets({
      effectiveDate: row.effectiveDate,
      traineeId,
      ...(row.kind === "end" ? { change: "ended" } : { change: "set", restKcal: row.restKcal, trainingKcal: row.trainingKcal }),
    })
  }
  return saved
}

async function deleteCoachNutritionTarget(coach: SerializedProfile, traineeId: string, targetId: string, now = new Date()) {
  assertCoach(coach)
  await assertCoachOwnsTrainee(coach.id, traineeId)
  const today = formatClientDateKey(now)
  let effectiveDate = today

  const saved = await changeTargets(traineeId, today, async (tx, records) => {
    const target = records.find((record) => record.id === targetId)
    if (!target) throw new NotFoundError("Không tìm thấy mục tiêu dinh dưỡng.")
    effectiveDate = formatUtcDateOnly(target.effectiveDate)
    if (isTargetLocked(effectiveDate, today)) throw new ConflictError(ISSUE_MESSAGES.backdated)
    assertNothingOrphaned(records.filter((record) => record !== target).map(toTargetRow))
    await tx.nutritionTarget.delete({ where: { id: target.id } })
  })
  await notifyTraineeOfNutritionTargets({ change: "cancelled", effectiveDate, traineeId })
  return saved
}

/**
 * Hands trainees back to their own goals from today, for every path that leaves
 * them without a coach. Targets planned from today on are dropped, past days
 * keep theirs, and running it twice changes nothing.
 *
 * Connecting a coach calls it too: an account deleted straight from the database
 * leaves the old coach's targets running, and they must not pass to the next one.
 */
async function endNutritionTargets(tx: Prisma.TransactionClient, traineeIds: readonly string[], now = new Date()) {
  if (traineeIds.length === 0) return
  const today = dateOf(formatClientDateKey(now))
  const where = { traineeId: { in: [...traineeIds] } }
  await tx.nutritionTarget.deleteMany({ where: { ...where, effectiveDate: { gte: today } } })
  const latest = await tx.nutritionTarget.findMany({
    distinct: ["traineeId"],
    orderBy: [{ traineeId: "asc" }, { effectiveDate: "desc" }],
    select: { kind: true, traineeId: true },
    where,
  })
  const running = latest.filter((row) => row.kind !== "end")
  if (running.length === 0) return
  await tx.nutritionTarget.createMany({
    data: running.map(({ traineeId }) => ({ effectiveDate: today, kind: "end" as const, traineeId })),
  })
}

/** Whose targets are being asked for: a signed-in profile, or the trainee a coach is looking at. */
type NutritionTargetOwner = Pick<
  SerializedProfile,
  "coachId" | "dailyCalorieGoal" | "dailyCarbsGoal" | "dailyFatGoal" | "dailyProteinGoal" | "id"
>

type DayNutritionTargets = {
  calories: number
  carbs: number
  /** Only known while the coach's targets apply; the profile has one goal for every day. */
  dayType: DayType | null
  fat: number
  protein: number
  source: "coach" | "profile"
}

/**
 * What each day from `from` to `to` (inclusive day keys) is held to: the coach's
 * targets where they are in force, the trainee's own goals otherwise. Everything
 * that compares intake with a goal, or plans meals towards one, reads it here.
 *
 * A trainee without a coach always gets their own goals, even if a coach's
 * targets were left running.
 */
async function getNutritionTargetsForRange(owner: NutritionTargetOwner, from: string, to: string, now = new Date()) {
  const own: DayNutritionTargets = {
    calories: owner.dailyCalorieGoal,
    carbs: owner.dailyCarbsGoal,
    dayType: null,
    fat: owner.dailyFatGoal,
    protein: owner.dailyProteinGoal,
    source: "profile",
  }
  const byDay = new Map<string, DayNutritionTargets>()
  for (let day = from; day <= to; day = addDays(day, 1)) byDay.set(day, own)
  if (!owner.coachId) return byDay

  const db = ensurePrisma()
  const rows = await loadNutritionTargetRows(db, owner.id)
  const coached = [...byDay.keys()].filter((day) => resolveTargets(rows, day))
  if (coached.length === 0) return byDay

  const [first, last] = [coached[0], coached[coached.length - 1]]
  const [saved, trainingDays] = await Promise.all([
    db.dailyTrackingEntry.findMany({
      select: { date: true, dayType: true },
      where: { date: { gte: dateOf(first), lte: dateOf(last) }, dayType: { not: null }, traineeId: owner.id },
    }),
    listTrainingDays(db, owner.id, first, last, now),
  ])
  const savedTypes = new Map(saved.map((entry) => [formatUtcDateOnly(entry.date), entry.dayType]))
  for (const day of coached) {
    const dayType = resolveDayType(savedTypes.get(day), trainingDays.has(day))
    const target = evaluateDay(rows, { day, dayType, kcal: null }).target!
    byDay.set(day, {
      calories: target.kcal,
      carbs: Math.round(target.carbsG),
      dayType,
      fat: target.fatG,
      protein: target.proteinG,
      source: "coach",
    })
  }
  return byDay
}

async function getNutritionTargetsForDay(owner: NutritionTargetOwner, day: string, now = new Date()) {
  return (await getNutritionTargetsForRange(owner, day, day, now)).get(day)!
}

/** The target an average over several days is compared with. Null for no days. */
function averageNutritionTargets(targets: readonly DayNutritionTargets[]) {
  if (targets.length === 0) return null
  const mean = (pick: (target: DayNutritionTargets) => number) =>
    Math.round(targets.reduce((sum, target) => sum + pick(target), 0) / targets.length)
  return { calories: mean((target) => target.calories), protein: mean((target) => target.protein) }
}

const SETTINGS_SELECT = {
  calorieStepKcal: true,
  calorieTolerancePct: true,
  maintenanceKcal: true,
  minNutritionLogsPerWeek: true,
  minWeighInsPerWeek: true,
  targetCardioMinutes: true,
  targetCardioSessions: true,
  targetSteps: true,
  weightTrendToleranceKg: true,
} satisfies Prisma.NutritionSettingsSelect

type CoachNutritionSettings = Prisma.NutritionSettingsGetPayload<{ select: typeof SETTINGS_SELECT }>

const DEFAULT_COACH_SETTINGS: CoachNutritionSettings = {
  ...DEFAULT_NUTRITION_SETTINGS,
  maintenanceKcal: null,
  targetCardioMinutes: 60,
  targetCardioSessions: 2,
  targetSteps: 10000,
}

async function loadNutritionSettings(db: Prisma.TransactionClient, traineeId: string): Promise<CoachNutritionSettings> {
  return (await db.nutritionSettings.findUnique({ select: SETTINGS_SELECT, where: { traineeId } })) ?? DEFAULT_COACH_SETTINGS
}

async function getCoachNutritionSettings(coach: SerializedProfile, traineeId: string) {
  assertCoach(coach)
  await assertCoachOwnsTrainee(coach.id, traineeId)
  return loadNutritionSettings(ensurePrisma(), traineeId)
}

async function saveCoachNutritionSettings(coach: SerializedProfile, traineeId: string, input: CoachNutritionSettings): Promise<CoachNutritionSettings> {
  assertCoach(coach)
  await assertCoachOwnsTrainee(coach.id, traineeId)
  return ensurePrisma().nutritionSettings.upsert({
    create: { ...input, traineeId },
    select: SETTINGS_SELECT,
    update: input,
    where: { traineeId },
  })
}

export {
  averageNutritionTargets,
  deleteCoachNutritionTarget,
  endNutritionTargets,
  getCoachNutritionSettings,
  getCoachNutritionTargets,
  getNutritionTargetsForDay,
  getNutritionTargetsForRange,
  loadNutritionSettings,
  loadNutritionTargetRows,
  saveCoachNutritionSettings,
  saveCoachNutritionTarget,
}
export type { CoachNutritionSettings, DayNutritionTargets, NutritionTargetInput, NutritionTargetOwner }
