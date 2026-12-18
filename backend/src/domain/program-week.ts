/**
 * The workouts that make up program week `weekIndex`, matching what the trainee
 * is shown: a week the coach did not author repeats the last authored week
 * before it.
 *
 * Workouts pinned to a calendar date are left out. They are one-off entries on
 * a trainee's schedule rather than part of a repeatable program.
 */
export function selectProgramWeekWorkouts<T extends { scheduledDate: unknown; weekIndex: number | null }>(
  workouts: readonly T[],
  weekIndex: number,
): T[] {
  const recurring = workouts.filter((workout) => !workout.scheduledDate)
  if (recurring.length === 0) return []

  const authoredWeeks = [...new Set(recurring.map((workout) => Math.max(0, Math.round(workout.weekIndex ?? 0))))]
  const atOrBefore = authoredWeeks.filter((week) => week <= weekIndex)
  const effectiveWeek = atOrBefore.length > 0 ? Math.max(...atOrBefore) : Math.min(...authoredWeeks)

  return recurring.filter((workout) => Math.max(0, Math.round(workout.weekIndex ?? 0)) === effectiveWeek)
}
