import { Prisma } from "@prisma/client"

import { addUtcDays, clientCalendarDay, clientDayStart, formatUtcDateOnly, startOfUtcWeek } from "./shared/dates"
import { layoutWeek, selectAssignmentWorkouts } from "./shared/week-schedule"

const WORKOUT_SELECT = { id: true, name: true, scheduledDate: true, scheduledDay: true, weekIndex: true } satisfies Prisma.WorkoutSelect

type ScheduledWorkout = { id: string; name: string; scheduledDate: Date | null; scheduledDay: number | null }

function toLayoutWorkout(workout: ScheduledWorkout) {
  return {
    id: workout.id,
    name: workout.name,
    scheduledDate: workout.scheduledDate ? formatUtcDateOnly(workout.scheduledDate) : undefined,
    scheduledDay: workout.scheduledDay ?? undefined,
  }
}

/** A log whose workout was deleted still knows it from the snapshot taken that day. */
function loggedWorkout(log: { id: string; workout: ScheduledWorkout | null; workoutId: string | null; workoutSnapshot: Prisma.JsonValue }) {
  if (log.workout) return toLayoutWorkout(log.workout)
  const snapshot = (log.workoutSnapshot ?? {}) as { id?: string; name?: string; scheduledDate?: string; scheduledDay?: number }
  return {
    id: snapshot.id ?? log.workoutId ?? log.id,
    name: snapshot.name ?? "Workout",
    scheduledDate: snapshot.scheduledDate,
    scheduledDay: snapshot.scheduledDay,
  }
}

/**
 * The days from `from` to `to` (inclusive day keys) that hold a session on the
 * trainee's schedule, laid out week by week exactly as the dashboard does: a
 * past day counts when something was trained on it, and a session the trainee is
 * behind on counts on the day it has moved to.
 */
async function listTrainingDays(db: Prisma.TransactionClient, traineeId: string, from: string, to: string, now = new Date()) {
  const firstWeek = startOfUtcWeek(new Date(`${from}T00:00:00.000Z`))
  const afterLastWeek = addUtcDays(startOfUtcWeek(new Date(`${to}T00:00:00.000Z`)), 7)
  const todayStart = clientCalendarDay(now)

  const [assignments, logs] = await Promise.all([
    db.programAssignment.findMany({
      select: {
        assignedAt: true,
        program: { select: { createdById: true, duration: true, startDate: true, workouts: { select: WORKOUT_SELECT } } },
      },
      where: { program: { archivedAt: null }, userId: traineeId },
    }),
    db.workoutLog.findMany({
      select: { id: true, plannedDate: true, startedAt: true, workout: { select: WORKOUT_SELECT }, workoutId: true, workoutSnapshot: true },
      where: { startedAt: { gte: clientDayStart(firstWeek), lt: clientDayStart(afterLastWeek) }, userId: traineeId },
    }),
  ])

  const days = new Set<string>()
  for (let weekStart = firstWeek; weekStart < afterLastWeek; weekStart = addUtcDays(weekStart, 7)) {
    const weekEnd = addUtcDays(weekStart, 7)
    const entries = layoutWeek({
      logs: logs
        .filter((log) => log.startedAt >= clientDayStart(weekStart) && log.startedAt < clientDayStart(weekEnd))
        .map((log) => ({
          plannedDate: log.plannedDate ? formatUtcDateOnly(log.plannedDate) : undefined,
          startedAt: log.startedAt,
          workout: loggedWorkout(log),
        })),
      todayStart,
      weekStart,
      workouts: assignments.flatMap((assignment) => selectAssignmentWorkouts(assignment, traineeId, weekStart)).map(toLayoutWorkout),
    })
    for (const entry of entries) {
      if ((entry.log || entry.oneOff || entry.placed) && entry.dateKey >= from && entry.dateKey <= to) days.add(entry.dateKey)
    }
  }
  return days
}

export { listTrainingDays }
