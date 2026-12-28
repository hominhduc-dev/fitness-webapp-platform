import { stableStringify, type Schedule, type ScheduleSlot } from "@/components/coach/program-draft-storage"
import { resolveEffectiveWeekIndex } from "@/lib/fitness/program-week"

const DAYS_IN_WEEK = 7

/** Training days (0 = Monday) of a brand-new program: Mon, Tue, Thu, Sat. */
const DEFAULT_TRAINING_DAYS = new Set([0, 1, 3, 5])

function defaultWeek(): ScheduleSlot[] {
  return Array.from({ length: DAYS_IN_WEEK }, (_day, dayIndex) => (DEFAULT_TRAINING_DAYS.has(dayIndex) ? { routine: null } : null))
}

/** A week with the same training and rest days as `week`, and no sessions yet. */
function emptyWeekLike(week: ScheduleSlot[] | undefined): ScheduleSlot[] {
  return week ? week.map((slot) => (slot ? { routine: null } : null)) : defaultWeek()
}

function weekHasSessions(week: ScheduleSlot[] | undefined) {
  return Boolean(week?.some((slot) => slot?.routine))
}

export function makeEmptySchedule(weeks: number): Schedule {
  return Array.from({ length: weeks }, defaultWeek)
}

/**
 * The schedule at a new length. Existing weeks stay exactly as the coach
 * arranged them; each added week takes the training and rest days of the week
 * before it.
 */
export function resizeScheduleWeeks(current: Schedule, weeks: number): Schedule {
  const next = current.slice(0, weeks)
  while (next.length < weeks) {
    next.push(emptyWeekLike(next[next.length - 1]))
  }
  return next
}

/**
 * Lays out the days of a schedule loaded from the server, where only sessions
 * are stored: a rest day and an unfilled day both come back without a workout.
 *
 * In a week with sessions every other day is a rest day. A week without any
 * takes the layout of the nearest filled week before it (or the first filled
 * week), so the coach fills it in on the same days.
 */
export function layoutLoadedSchedule(schedule: Schedule): Schedule {
  const firstFilled = schedule.find(weekHasSessions)
  let previousFilled = firstFilled

  return schedule.map((week) => {
    if (!weekHasSessions(week)) return emptyWeekLike(previousFilled)
    const laidOut = week.map((slot) => (slot?.routine ? slot : null))
    previousFilled = laidOut
    return laidOut
  })
}

function weekHasAuthoredSessions(week: ScheduleSlot[] | undefined) {
  return Boolean(week?.some((slot) => slot?.routine?.exercises.length))
}

// Open slots and rest days are both absent from the saved workout list.
function weekSignature(week: Schedule[number] | undefined) {
  if (!weekHasAuthoredSessions(week)) return ""
  return stableStringify(week?.map(slot => {
    const routine = slot?.routine
    if (!routine?.exercises.length) return null
    return {
      name: routine.name.trim(),
      exercises: routine.exercises.map(({ variationId, sets, reps, weight, rir, restTime, setIntensityTags, backOff }) => ({
        variationId, sets, reps: reps.trim(), weight: weight.trim(), rir, restTime: restTime?.trim() || undefined,
        setIntensityTags: setIntensityTags?.length ? setIntensityTags : undefined, backOff,
      })),
    }
  }))
}

export function planWeekSave(original: Schedule, schedule: Schedule, active: number, current: number | null) {
  const changed = schedule.flatMap((week, i) =>
    weekSignature(week) !== weekSignature(original[i]) ? [i] : [],
  )
  if (!changed.length) return null
  const emptied = changed.filter(i => !weekHasAuthoredSessions(schedule[i]))
  const sources = changed.filter(i => !emptied.includes(i))
  const source = sources.includes(active) ? active : sources.at(-1) ?? changed[0]

  // A separately edited week must never be overwritten by a bulk copy.
  const targets = !sources.length ? [] : schedule.flatMap((_, i) =>
    !changed.includes(i) && (current === null || i > current || (i === current && !weekHasAuthoredSessions(schedule[i])))
      ? [i] : [],
  )
  return { changed, emptied, source, targets }
}

/** Build a save-only projection. A cancelled or failed save leaves the draft untouched. */
export function applyWeekScope(original: Schedule, schedule: Schedule, source: number, targets: number[]) {
  const result = schedule.map((week, i) => targets.includes(i) ? schedule[source] : week)
  const authored = original.flatMap((week, i) => weekHasAuthoredSessions(week) ? [i] : [])
  const signatures = original.map(weekSignature)
  // Empty weeks inherit the nearest preceding workout week (or the first).
  // Restore the old effective plan at the first gap after each selected range.
  let inherited = weekSignature(result.find(weekHasAuthoredSessions))
  for (const [i, week] of result.entries()) {
    if (weekHasAuthoredSessions(week)) {
      inherited = weekSignature(week)
    } else if (!signatures[i]) {
      const previous = resolveEffectiveWeekIndex(authored, i)
      if (previous !== null && signatures[previous] !== inherited) {
        result[i] = original[previous]
        inherited = signatures[previous]
      }
    }
  }
  return result
}

/** Why a copied week cannot be pasted onto the target week, or null when it can. */
export type WeekPasteBlock = "archived" | "nothing-copied" | "same-week" | "started"

/**
 * Whether the copied week may replace `targetWeekIndex`.
 *
 * Weeks the trainee has already trained are kept as they were. The week in
 * progress is one of them only once it has sessions of its own. Until then
 * the trainee is shown the nearest earlier week that has sessions (see
 * `resolveEffectiveWeekIndex`), so filling it overwrites nothing the coach
 * wrote; with the same sessions, completions this week still match by name.
 */
export function resolveWeekPasteBlock({
  copiedWeekIndex,
  currentWeekIndex,
  isArchived,
  isProgramCompleted,
  schedule,
  targetWeekIndex,
}: {
  copiedWeekIndex: number | null
  /** The trainee's week in progress, or null when none is. */
  currentWeekIndex: number | null
  isArchived: boolean
  isProgramCompleted: boolean
  schedule: Schedule
  targetWeekIndex: number
}): WeekPasteBlock | null {
  if (isArchived) return "archived"
  if (copiedWeekIndex === null) return "nothing-copied"
  if (copiedWeekIndex === targetWeekIndex) return "same-week"
  if (isProgramCompleted) return "started"
  if (currentWeekIndex === null) return null
  if (targetWeekIndex < currentWeekIndex) return "started"
  if (targetWeekIndex === currentWeekIndex && weekHasAuthoredSessions(schedule[targetWeekIndex])) return "started"
  return null
}
