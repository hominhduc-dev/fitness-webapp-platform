import type { Workout } from "@prisma/client"

import { addUtcDays, clientCalendarDay, DAY_IN_MS, DISPLAY_WEEKDAY_ORDER, formatClientDateKey, formatUtcDateOnly, startOfUtcWeek } from "./dates"

/**
 * Which sessions a trainee has on which day: the weeks a program is visible in,
 * and how a week's sessions are laid out over its days. The schedule screens and
 * the training/rest day of the nutrition targets both read it from here.
 */

function getScheduleOccurrenceKey(workoutId: string, plannedDateKey: string) {
  return `${workoutId}:${plannedDateKey}`
}

function normalizeScheduleMatchText(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ")
}

function getWorkoutCompletionMatchKeys(workout: { id: string; name: string; scheduledDay?: number }) {
  const keys = [`id:${workout.id}`]
  const normalizedName = normalizeScheduleMatchText(workout.name)

  if (normalizedName) {
    keys.push(`name:${normalizedName}`)

    if (typeof workout.scheduledDay === "number") {
      keys.push(`day:${workout.scheduledDay}:name:${normalizedName}`)
    }
  }

  return keys
}

function getRecurringWorkoutPlannedDateKey(workout: { scheduledDate?: string; scheduledDay?: number }, weekStart: Date) {
  const scheduledDay = !workout.scheduledDate && typeof workout.scheduledDay === "number" ? workout.scheduledDay : null

  if (scheduledDay == null) {
    return null
  }

  const displayIndex = DISPLAY_WEEKDAY_ORDER.indexOf(scheduledDay)

  if (displayIndex < 0) {
    return null
  }

  return formatUtcDateOnly(addUtcDays(weekStart, displayIndex))
}

function resolveProgramAnchorDate(startDate: Date | null | undefined, assignedAt: Date) {
  return startDate ?? clientCalendarDay(assignedAt)
}

/**
 * Whether the program has reached `weekStart` yet.
 *
 * `getAssignmentWeekIndex` clamps a negative elapsed count to week 0, which is
 * right for an assignment (nobody is before their own assignment week) but wrong
 * for a coach-set start date in the future: without this the program would serve
 * its first week immediately. The client's `resolveProgramWeekForWeekStart`
 * already reports `before` for the same case, so the two would disagree.
 */
function hasAssignmentStarted(anchorDate: Date, weekStart: Date) {
  return weekStart.getTime() >= startOfUtcWeek(anchorDate).getTime()
}

function getAssignmentWeekIndex(assignedAt: Date, weekStart: Date, duration: number) {
  const assignmentWeekStart = startOfUtcWeek(assignedAt)
  const elapsedWeeks = Math.floor((weekStart.getTime() - assignmentWeekStart.getTime()) / (DAY_IN_MS * 7))
  const lastWeekIndex = Math.max(0, Math.round(duration) - 1)

  return Math.max(0, Math.min(lastWeekIndex, elapsedWeeks))
}

// A program ends once the trainee is past its final week. After that, recurring
// program workouts no longer appear (no infinite repeat of the last week) — the
// coach must extend or assign a new program.
function isAssignmentProgramFinished(assignedAt: Date, weekStart: Date, duration: number) {
  const assignmentWeekStart = startOfUtcWeek(assignedAt)
  const elapsedWeeks = Math.floor((weekStart.getTime() - assignmentWeekStart.getTime()) / (DAY_IN_MS * 7))
  const lastWeekIndex = Math.max(0, Math.round(duration) - 1)

  return elapsedWeeks > lastWeekIndex
}

// A workout with no weekIndex belongs to week 1. The AI generator authors only
// week 0 and expects it to repeat, and older rows predate the column, so NULL
// must not be read as "belongs to no week".
function normalizeWeekIndexForVisibility(weekIndex: number | null | undefined) {
  return typeof weekIndex === "number" && Number.isFinite(weekIndex) ? Math.max(0, Math.round(weekIndex)) : 0
}

/**
 * Whether a program is only the wrapper around one ad-hoc routine.
 *
 * `createPersonalWorkoutForTrainee` stores a routine as a synthetic one-week,
 * one-workout program, and that has to keep reading as a loose routine rather
 * than as a plan. Ownership alone cannot be the test, because a trainee also
 * owns an accepted AI program — a real multi-week plan that should behave
 * exactly like a coach's. Shape alone cannot be the test either: a coach's
 * one-week program is a plan with a start date, not a routine.
 */
function isStandaloneRoutineProgram(
  program: { createdById: string; duration: number; workoutCount: number },
  viewerId: string,
) {
  return (
    program.createdById === viewerId && program.workoutCount <= 1 && Math.round(program.duration) <= 1
  )
}

/**
 * Picks the workouts a trainee should see this week.
 *
 * Resolving one workout at a time is not enough: deciding whether a week is
 * missing requires knowing which weeks the program actually authored. A program
 * that stops short — the AI generator writing only week 0, or a coach filling
 * W1-W3 of an eight-week plan — repeats its last authored week rather than
 * going blank.
 */
function selectVisibleWorkoutsForAssignmentWeek<T extends Pick<Workout, "scheduledDate" | "weekIndex">>(
  workouts: T[],
  /** The program's start date when the coach set one, else the assignment date. */
  anchorDate: Date,
  programDuration: number,
  weekStart: Date,
  /** True only for the synthetic program behind a trainee's own routines. */
  isStandaloneRoutine: boolean,
): T[] {
  const duration = Math.max(1, Math.round(programDuration))

  // A trainee's own routines live in a synthetic one-week program and recur
  // forever. Reading that as "duration <= 1" also exempted every one-week coach
  // program, which then repeated past its last week and ignored its start date.
  if (isStandaloneRoutine) {
    return workouts
  }

  const datedWorkouts = workouts.filter((workout) => workout.scheduledDate)

  // Before the program starts and after it ends, only workouts pinned to a real
  // date show. Recurring sessions belong to the weeks the program actually runs.
  if (!hasAssignmentStarted(anchorDate, weekStart)) {
    return datedWorkouts
  }

  if (isAssignmentProgramFinished(anchorDate, weekStart, duration)) {
    return datedWorkouts
  }

  const recurringWorkouts = workouts.filter((workout) => !workout.scheduledDate)
  const authoredWeeks = new Set(recurringWorkouts.map((workout) => normalizeWeekIndexForVisibility(workout.weekIndex)))

  if (authoredWeeks.size === 0) {
    return datedWorkouts
  }

  const currentWeekIndex = getAssignmentWeekIndex(anchorDate, weekStart, duration)
  const weeksAtOrBefore = Array.from(authoredWeeks).filter((weekIndex) => weekIndex <= currentWeekIndex)
  const effectiveWeekIndex =
    weeksAtOrBefore.length > 0 ? Math.max(...weeksAtOrBefore) : Math.min(...Array.from(authoredWeeks))

  return workouts.filter(
    (workout) =>
      Boolean(workout.scheduledDate) || normalizeWeekIndexForVisibility(workout.weekIndex) === effectiveWeekIndex,
  )
}

/** What one assigned program puts on the trainee's schedule for a week. */
function selectAssignmentWorkouts<T extends Pick<Workout, "scheduledDate" | "weekIndex">>(
  assignment: { assignedAt: Date; program: { createdById: string; duration: number; startDate: Date | null; workouts: T[] } },
  traineeId: string,
  weekStart: Date,
) {
  const { createdById, duration, startDate, workouts } = assignment.program
  return selectVisibleWorkoutsForAssignmentWeek(
    workouts,
    resolveProgramAnchorDate(startDate, assignment.assignedAt),
    duration,
    weekStart,
    isStandaloneRoutineProgram({ createdById, duration, workoutCount: workouts.length }, traineeId),
  )
}

type LayoutWorkout = { id: string; name: string; scheduledDate?: string; scheduledDay?: number }
type LayoutLog = { plannedDate?: string; startedAt: Date; workout: LayoutWorkout }

function getLogPlannedDateKey(log: LayoutLog) {
  if (log.plannedDate) {
    return log.plannedDate
  }

  const scheduledDay =
    !log.workout.scheduledDate && typeof log.workout.scheduledDay === "number" ? log.workout.scheduledDay : null

  if (scheduledDay != null) {
    const startedDay = clientCalendarDay(log.startedAt)
    const dayOffset = (startedDay.getUTCDay() - scheduledDay + 7) % 7
    return formatUtcDateOnly(addUtcDays(startedDay, -dayOffset))
  }

  if (log.workout.scheduledDate) {
    return log.workout.scheduledDate
  }

  return formatClientDateKey(log.startedAt)
}

// Sequential weekly schedule: completed sessions show on the day they were actually
// trained; days with no session are simply empty (never "missed"). Each uncompleted
// recurring session is laid out, in program order, on the earliest free day that is at
// or after both today and its coach-assigned weekday — so an on-track week keeps the
// coach's layout (including rest days), while a behind week slides the remaining sessions
// forward onto the following days.
function layoutWeek<TWorkout extends LayoutWorkout, TLog extends LayoutLog>({
  logs,
  todayStart,
  weekStart,
  workouts,
}: {
  logs: TLog[]
  todayStart: Date
  weekStart: Date
  workouts: TWorkout[]
}) {
  const todayKey = formatUtcDateOnly(todayStart)
  const weekStartKey = formatUtcDateOnly(weekStart)
  const weekEndKey = formatUtcDateOnly(addUtcDays(weekStart, 7))

  const cells = DISPLAY_WEEKDAY_ORDER.map((weekday, displayIndex) => {
    const date = addUtcDays(weekStart, displayIndex)
    return { date, dateKey: formatUtcDateOnly(date), weekday }
  })

  const todayIndex = (() => {
    const found = cells.findIndex((cell) => cell.dateKey === todayKey)
    if (found >= 0) return found
    return todayKey < weekStartKey ? -1 : cells.length
  })()

  // First workout actually started on each day this week.
  const logByDay = new Map<string, TLog>()
  for (const log of logs) {
    const key = formatClientDateKey(log.startedAt)
    if (!logByDay.has(key)) {
      logByDay.set(key, log)
    }
  }
  const completedOccurrenceKeys = new Set<string>()
  const completedWorkoutMatchKeysForWeek = new Set<string>()

  for (const log of logs) {
    const startedKey = formatClientDateKey(log.startedAt)
    const startedInWeek = startedKey >= weekStartKey && startedKey < weekEndKey
    const plannedDateKey = getLogPlannedDateKey(log)
    const plannedInWeek = plannedDateKey >= weekStartKey && plannedDateKey < weekEndKey

    if (plannedInWeek) {
      completedOccurrenceKeys.add(getScheduleOccurrenceKey(log.workout.id, plannedDateKey))
    }
    // A workout started in this week counts as this week's completion for its
    // recurring signature, even when plannedDate spilled into a previous week
    // (catch-up sessions) — prevents the same recurring session from also being
    // rolled forward onto a later day this week.
    if (startedInWeek || plannedInWeek) {
      getWorkoutCompletionMatchKeys(log.workout).forEach((key) => completedWorkoutMatchKeysForWeek.add(key))
    }
  }

  // One-off workouts pinned to a specific date stay on that date.
  const oneOffByDay = new Map<string, TWorkout>()
  for (const workout of workouts) {
    if (workout.scheduledDate) {
      oneOffByDay.set(workout.scheduledDate, workout)
    }
  }

  // Uncompleted recurring program sessions, in coach weekday order.
  const remaining = workouts
    .filter((workout) => {
      const plannedDateKey = getRecurringWorkoutPlannedDateKey(workout, weekStart)

      return Boolean(
        plannedDateKey &&
          !completedOccurrenceKeys.has(getScheduleOccurrenceKey(workout.id, plannedDateKey)) &&
          !getWorkoutCompletionMatchKeys(workout).some((key) => completedWorkoutMatchKeysForWeek.has(key)),
      )
    })
    .sort((left, right) => DISPLAY_WEEKDAY_ORDER.indexOf(left.scheduledDay as number) - DISPLAY_WEEKDAY_ORDER.indexOf(right.scheduledDay as number))

  const occupied = cells.map((cell) => logByDay.has(cell.dateKey) || oneOffByDay.has(cell.dateKey))
  const assigned = new Array<TWorkout | null>(cells.length).fill(null)

  for (const session of remaining) {
    const schedIndex = DISPLAY_WEEKDAY_ORDER.indexOf(session.scheduledDay as number)
    const start = Math.max(0, todayIndex < 0 ? schedIndex : Math.max(todayIndex, schedIndex))
    for (let i = start; i < cells.length; i += 1) {
      if (!occupied[i]) {
        occupied[i] = true
        assigned[i] = session
        break
      }
    }
  }

  return cells.map((cell, index) => {
    const log = logByDay.get(cell.dateKey) ?? null
    const oneOff = log ? null : (oneOffByDay.get(cell.dateKey) ?? null)
    const placed = log || oneOff ? null : assigned[index]
    const schedIndex = placed ? DISPLAY_WEEKDAY_ORDER.indexOf(placed.scheduledDay as number) : -1

    return {
      dateKey: cell.dateKey,
      isCatchUp: Boolean(placed) && todayIndex >= 0 && schedIndex < todayIndex,
      isPast: cell.dateKey < todayKey,
      isToday: cell.dateKey === todayKey,
      log,
      oneOff,
      placed,
      weekday: cell.weekday,
    }
  })
}

export {
  getWorkoutCompletionMatchKeys,
  hasAssignmentStarted,
  isStandaloneRoutineProgram,
  layoutWeek,
  normalizeWeekIndexForVisibility,
  resolveProgramAnchorDate,
  selectAssignmentWorkouts,
  selectVisibleWorkoutsForAssignmentWeek,
}
