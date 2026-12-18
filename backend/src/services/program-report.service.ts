import type { Prisma } from "@prisma/client"

import { buildProgramReport, type ProgramReportMetrics, type ReportLog } from "../domain/program-report"
import type { SerializedProfile } from "./auth.service"
import { NotFoundError } from "./errors"
import { addUtcDays, clientDayStart, formatClientDateKey, formatUtcDateOnly } from "./fitness-data/shared/dates"
import { assertCoach, assertCoachOwnsTrainee, ensurePrisma } from "./fitness-data/shared/guards"
import { logDayKey, programAnchorDay } from "./fitness-data/shared/program-weeks"
import { getSnapshotMuscleGroup, parseWorkoutLogSnapshotExercises } from "./fitness-data/shared/workout-snapshot"
import { buildLiftHistories, classifyLift, type LiftStatus } from "./notifications/coach-trainee-alerts"

/**
 * One program's report for one trainee: loads the rows, hands them to
 * `domain/program-report` as calendar days, and adds where each lift stands.
 */

type ProgramReportOption = {
  archived: boolean
  assigned: boolean
  id: string
  lastTrainedAt: string | null
  logCount: number
  name: string
}

type ProgramReport = ProgramReportMetrics & {
  lifts: Array<{ name: string; status: LiftStatus }>
  program: { archived: boolean; assigned: boolean; durationWeeks: number; goal: string | null; id: string; name: string }
}

const LIFT_ORDER: Record<LiftStatus, number> = { insufficient_data: 2, progressing: 0, stalled: 1 }

function readWorkoutSnapshot(snapshot: Prisma.JsonValue | null) {
  const value = snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) ? (snapshot as Record<string, unknown>) : {}
  return {
    name: typeof value.name === "string" ? value.name : null,
    scheduledDay: typeof value.scheduledDay === "number" ? value.scheduledDay : null,
  }
}

/**
 * The coach's programs this trainee is on or has trained, running ones first.
 * A trainee taken off a program keeps its report, since the logs are still theirs.
 */
async function listCoachProgramReports(coach: SerializedProfile, traineeId: string): Promise<ProgramReportOption[]> {
  assertCoach(coach)
  await assertCoachOwnsTrainee(coach.id, traineeId)
  const db = ensurePrisma()

  const logged = await db.workoutLog.groupBy({
    _count: { _all: true },
    _max: { startedAt: true },
    by: ["programId"],
    where: { completedAt: { not: null }, programId: { not: null }, userId: traineeId },
  })
  const logsByProgram = new Map(logged.flatMap((row) => (row.programId ? [[row.programId, row] as const] : [])))

  const programs = await db.program.findMany({
    select: {
      archivedAt: true,
      assignments: { select: { assignedAt: true }, where: { userId: traineeId } },
      id: true,
      name: true,
    },
    where: {
      createdById: coach.id,
      OR: [{ assignments: { some: { userId: traineeId } } }, { id: { in: [...logsByProgram.keys()] } }],
    },
  })

  return programs
    .map((program) => {
      const logs = logsByProgram.get(program.id)
      const assignedAt = program.assignments[0]?.assignedAt
      const lastTrainedAt = logs?._max.startedAt ?? null
      return {
        option: {
          archived: program.archivedAt != null,
          assigned: assignedAt != null,
          id: program.id,
          lastTrainedAt: lastTrainedAt?.toISOString() ?? null,
          logCount: logs?._count._all ?? 0,
          name: program.name,
        },
        recency: Math.max(assignedAt?.getTime() ?? 0, lastTrainedAt?.getTime() ?? 0),
        running: assignedAt != null && program.archivedAt == null,
      }
    })
    .sort((left, right) => Number(right.running) - Number(left.running) || right.recency - left.recency)
    .map(({ option }) => option)
}

async function getCoachProgramReport(
  coach: SerializedProfile,
  traineeId: string,
  programId: string,
  now = new Date(),
): Promise<ProgramReport> {
  assertCoach(coach)
  await assertCoachOwnsTrainee(coach.id, traineeId)
  const db = ensurePrisma()

  const [program, firstLog] = await Promise.all([
    db.program.findFirst({
      select: {
        archivedAt: true,
        assignments: { select: { assignedAt: true }, where: { userId: traineeId } },
        duration: true,
        goal: true,
        id: true,
        name: true,
        startDate: true,
        workouts: {
          orderBy: [{ weekIndex: "asc" }, { scheduledDay: "asc" }, { createdAt: "asc" }],
          select: {
            exercises: {
              orderBy: { order: "asc" },
              select: {
                id: true,
                sets: {
                  orderBy: { setNumber: "asc" },
                  select: { intensityTag: true, setNumber: true, targetReps: true, targetRepsMin: true, weight: true },
                },
                variation: { select: { exercise: { select: { muscleGroup: true } } } },
              },
            },
            id: true,
            name: true,
            scheduledDate: true,
            scheduledDay: true,
            weekIndex: true,
          },
        },
      },
      where: { createdById: coach.id, id: programId },
    }),
    db.workoutLog.findFirst({
      orderBy: { startedAt: "asc" },
      select: { plannedDate: true, startedAt: true },
      where: { programId, userId: traineeId },
    }),
  ])

  const assignedAt = program?.assignments[0]?.assignedAt
  const anchorDay = assignedAt || firstLog ? programAnchorDay({ assignedAt, firstLog, startDate: program?.startDate }) : null
  if (!program || !anchorDay) {
    throw new NotFoundError("Không tìm thấy chương trình này của học viên.")
  }

  const anchor = new Date(`${anchorDay}T00:00:00.000Z`)
  const durationWeeks = Math.max(1, Math.round(program.duration))
  const from = clientDayStart(anchor)
  const to = clientDayStart(addUtcDays(anchor, durationWeeks * 7))

  const [logs, weights] = await Promise.all([
    db.workoutLog.findMany({
      orderBy: { startedAt: "asc" },
      select: { completedAt: true, exerciseSnapshot: true, plannedDate: true, startedAt: true, totalVolume: true, workoutId: true, workoutSnapshot: true },
      // A log can lose its program when the workout behind it is deleted, so one
      // with none counts if it was trained inside the program, as in the exports.
      where: { OR: [{ programId }, { programId: null, startedAt: { gte: from, lt: to } }], userId: traineeId },
    }),
    db.bodyMetricEntry.findMany({
      select: { recordedAt: true, weightKg: true },
      where: { recordedAt: { gte: from, lt: to }, traineeId, weightKg: { not: null } },
    }),
  ])

  const metrics = buildProgramReport({
    anchorWeekStart: anchorDay,
    durationWeeks,
    logs: logs.map((log): ReportLog => {
      const workout = readWorkoutSnapshot(log.workoutSnapshot)
      return {
        completed: log.completedAt != null,
        day: logDayKey(log),
        exercises: parseWorkoutLogSnapshotExercises(log.exerciseSnapshot).map((exercise) => ({
          id: exercise.id,
          muscleGroup: getSnapshotMuscleGroup(exercise) ?? null,
          sets: (exercise.sets ?? []).filter((set) => set != null),
        })),
        scheduledDay: workout.scheduledDay,
        totalVolume: log.totalVolume ?? 0,
        workoutId: log.workoutId,
        workoutName: workout.name,
      }
    }),
    today: formatClientDateKey(now),
    weights: weights.flatMap((entry) => (entry.weightKg == null ? [] : [{ day: formatClientDateKey(entry.recordedAt), weightKg: entry.weightKg }])),
    workouts: program.workouts.map((workout) => ({
      ...workout,
      exercises: workout.exercises.map((exercise) => ({
        id: exercise.id,
        muscleGroup: exercise.variation.exercise.muscleGroup,
        sets: exercise.sets,
      })),
      scheduledDate: workout.scheduledDate ? formatUtcDateOnly(workout.scheduledDate) : null,
    })),
  })

  // A finished program is judged on its last day, not on the weeks since.
  const liftsAsOf = now < to ? now : new Date(to.getTime() - 1)
  const lifts = buildLiftHistories(logs.filter((log) => log.completedAt != null), liftsAsOf)
    .map((history) => ({ name: history.name, status: classifyLift(history, liftsAsOf) }))
    .sort((left, right) => LIFT_ORDER[left.status] - LIFT_ORDER[right.status] || left.name.localeCompare(right.name))

  return {
    ...metrics,
    lifts,
    program: {
      archived: program.archivedAt != null,
      assigned: assignedAt != null,
      durationWeeks,
      goal: program.goal,
      id: program.id,
      name: program.name,
    },
  }
}

export { getCoachProgramReport, listCoachProgramReports }
export type { ProgramReport, ProgramReportOption }
