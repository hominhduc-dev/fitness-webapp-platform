import { selectProgramWeekWorkouts } from "./program-week"

/**
 * One program, week by week: what was prescribed against what was trained.
 *
 * Pure, so the screen, the Excel file and the Google Sheet all show the numbers
 * computed here. Every day is a `YYYY-MM-DD` key in the viewer's calendar; the
 * caller turns instants into keys, so no time zone is involved below.
 */

export type ReportSet = {
  /** Null on a planned set; on a logged one, only `false` means it was skipped. */
  completed?: boolean | null
  intensityTag?: string | null
  targetReps?: number | null
  targetRepsMin?: number | null
  /**
   * The load the coach prescribed. Logs record it since this report exists: null
   * is a prescribed set with no load, and a missing key on a log that has the key
   * elsewhere is a set the trainee added.
   */
  targetWeight?: number | null
  setNumber?: number | null
  /** The load lifted on a logged set, the load prescribed on a planned one. */
  weight?: number | null
}

export type ReportExercise = {
  /** The program slot, which a log keeps from the workout it was trained from. */
  id?: string | null
  muscleGroup: string | null
  sets: readonly ReportSet[]
}

export type ReportWorkout = {
  exercises: readonly ReportExercise[]
  id: string
  name: string
  /** Set for a one-off session pinned to a day. */
  scheduledDate: string | null
  /** 0 Sunday … 6 Saturday. */
  scheduledDay: number | null
  weekIndex: number | null
}

export type ReportLog = {
  completed: boolean
  /** The day the session was planned for, else the day it was trained. */
  day: string
  exercises: readonly ReportExercise[]
  scheduledDay: number | null
  totalVolume: number
  workoutId: string | null
  workoutName: string | null
}

export type ProgramReportInput = {
  /** Monday of program week 1. */
  anchorWeekStart: string
  durationWeeks: number
  logs: readonly ReportLog[]
  today: string
  weights: ReadonlyArray<{ day: string; weightKg: number }>
  workouts: readonly ReportWorkout[]
}

export type ProgramReportWeekStatus = "after_program" | "current" | "done" | "upcoming"

type SessionCounts = {
  /** Planned sessions that were trained. */
  completed: number
  /** Planned sessions whose day has passed, or that are already trained. */
  due: number
  /** Trained on top of the plan. */
  extra: number
  /** Everything on the plan, including days still ahead. */
  planned: number
}

export type MuscleGroupSets = { completedSets: number; name: string; plannedSets: number }

/** Planned sets and volume cover due sessions only, so a week in progress is not read as a shortfall. */
export type ProgramReportWeek = {
  averageWeightKg: number | null
  muscleGroups: MuscleGroupSets[]
  sessions: SessionCounts
  sets: { completed: number; planned: number }
  status: ProgramReportWeekStatus
  volumeKg: { changePct: number | null; completed: number; planned: number }
  weekNumber: number
  weekStart: string
}

export type ProgramReportMetrics = {
  excluded: { beforeProgram: number; unfinished: number }
  range: { from: string; to: string }
  totals: {
    muscleGroups: MuscleGroupSets[]
    sessions: SessionCounts
    sets: { completed: number; planned: number }
    volumeKg: { completed: number; planned: number }
    weightKg: { first: number | null; last: number | null }
  }
  weeks: ProgramReportWeek[]
}

const DAY_MS = 24 * 60 * 60 * 1000

function dayNumber(key: string) {
  return Math.round(Date.parse(`${key}T00:00:00.000Z`) / DAY_MS)
}

function dayKey(value: number) {
  return new Date(value * DAY_MS).toISOString().slice(0, 10)
}

/** Zero-based program week a day falls in; negative before week 1. */
export function programWeekIndexOf(day: string, anchorWeekStart: string) {
  return Math.floor((dayNumber(day) - dayNumber(anchorWeekStart)) / 7)
}

function round1(value: number) {
  return Math.round(value * 10) / 10
}

function round2(value: number) {
  return Math.round(value * 100) / 100
}

function average(values: readonly number[]) {
  return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null
}

function isWarmup(set: ReportSet) {
  return set.intensityTag === "warmup"
}

/** The middle of the rep range: "8-12" is 10 reps. */
function targetRepsOf(set: ReportSet) {
  const max = set.targetReps ?? 0
  const min = set.targetRepsMin ?? 0
  return min > 0 && max > 0 ? (min + max) / 2 : max
}

type Tally = {
  completedSets: number
  groups: Map<string, MuscleGroupSets>
  plannedSets: number
  plannedVolume: number
}

function createTally(): Tally {
  return { completedSets: 0, groups: new Map(), plannedSets: 0, plannedVolume: 0 }
}

function groupFor(tally: Tally, label: string | null) {
  const name = label?.trim() || "Other"
  const key = name.toLowerCase()
  const group = tally.groups.get(key) ?? { completedSets: 0, name, plannedSets: 0 }
  tally.groups.set(key, group)
  return group
}

function addPlanned(tally: Tally, muscleGroup: string | null, set: ReportSet, weight: number | null | undefined) {
  tally.plannedVolume += targetRepsOf(set) * (weight ?? 0)
  if (isWarmup(set)) return
  tally.plannedSets += 1
  groupFor(tally, muscleGroup).plannedSets += 1
}

function addMissedWorkout(tally: Tally, workout: ReportWorkout) {
  for (const exercise of workout.exercises) {
    for (const set of exercise.sets) addPlanned(tally, exercise.muscleGroup, set, set.weight)
  }
}

function addCompletedSets(tally: Tally, log: ReportLog) {
  for (const exercise of log.exercises) {
    for (const set of exercise.sets) {
      if (set.completed === false || isWarmup(set)) continue
      tally.completedSets += 1
      groupFor(tally, exercise.muscleGroup).completedSets += 1
    }
  }
}

/**
 * The plan a session was trained from, read off its own log so a later edit to
 * the program does not rewrite past weeks. Logs from before the prescribed load
 * was recorded borrow it from the program slot, then from the load lifted.
 */
function addPlanFromLog(tally: Tally, log: ReportLog, workout: ReportWorkout) {
  const recordsPlan = log.exercises.some((exercise) => exercise.sets.some((set) => set.targetWeight !== undefined))

  for (const exercise of log.exercises) {
    const slot = exercise.id ? workout.exercises.find((candidate) => candidate.id === exercise.id) : undefined
    for (const set of exercise.sets) {
      if (recordsPlan) {
        if (set.targetWeight === undefined) continue
        addPlanned(tally, exercise.muscleGroup, set, set.targetWeight)
        continue
      }
      const planned = slot?.sets.find((candidate) => candidate.setNumber != null && candidate.setNumber === set.setNumber)
      addPlanned(tally, exercise.muscleGroup, set, planned ? planned.weight : set.weight)
    }
  }
}

function normalizeName(value: string | null) {
  return value?.trim().toLowerCase().replace(/\s+/g, " ") ?? ""
}

/**
 * Pairs each planned session with the log that fulfils it. Editing a program can
 * recreate its workouts under new ids, so after the id come the name and then the
 * weekday. Each rule runs over every log before the next, so a loose match never
 * takes a slot an exact one needs.
 */
function matchLogs(planned: readonly ReportWorkout[], logs: readonly ReportLog[]) {
  const logBySlot = new Map<ReportWorkout, ReportLog>()
  const used = new Set<ReportLog>()
  const rules: Array<(workout: ReportWorkout, log: ReportLog) => boolean> = [
    (workout, log) => workout.id === log.workoutId,
    (workout, log) => normalizeName(workout.name) !== "" && normalizeName(workout.name) === normalizeName(log.workoutName),
    (workout, log) => workout.scheduledDay != null && workout.scheduledDay === log.scheduledDay,
  ]

  for (const matches of rules) {
    for (const log of logs) {
      if (used.has(log)) continue
      const slot = planned.find((workout) => !logBySlot.has(workout) && matches(workout, log))
      if (!slot) continue
      logBySlot.set(slot, log)
      used.add(log)
    }
  }

  return { extra: logs.filter((log) => !used.has(log)), logBySlot }
}

function sortedGroups(groups: Iterable<MuscleGroupSets>) {
  return [...groups].sort(
    (left, right) =>
      right.completedSets - left.completedSets || right.plannedSets - left.plannedSets || left.name.localeCompare(right.name),
  )
}

function sumVolume(logs: readonly ReportLog[]) {
  return round1(logs.reduce((sum, log) => sum + log.totalVolume, 0))
}

export function buildProgramReport(input: ProgramReportInput): ProgramReportMetrics {
  const duration = Math.max(1, Math.round(input.durationWeeks))
  const anchor = dayNumber(input.anchorWeekStart)
  const today = dayNumber(input.today)
  const workouts = input.workouts.filter((workout) => workout.exercises.length > 0)

  const finished = input.logs.filter((log) => log.completed)
  const logsByWeek = new Map<number, ReportLog[]>()
  const afterProgram: ReportLog[] = []
  let beforeProgram = 0
  for (const log of finished) {
    const week = programWeekIndexOf(log.day, input.anchorWeekStart)
    if (week < 0) beforeProgram += 1
    else if (week >= duration) afterProgram.push(log)
    else logsByWeek.set(week, [...(logsByWeek.get(week) ?? []), log])
  }

  // One value a day first, so weighing in twice does not count double.
  const weightsByDay = new Map<string, number[]>()
  for (const entry of input.weights) {
    if (entry.weightKg > 0) weightsByDay.set(entry.day, [...(weightsByDay.get(entry.day) ?? []), entry.weightKg])
  }
  const weightsByWeek = new Map<number, number[]>()
  for (const [day, values] of weightsByDay) {
    const week = programWeekIndexOf(day, input.anchorWeekStart)
    weightsByWeek.set(week, [...(weightsByWeek.get(week) ?? []), average(values)!])
  }

  const weeks: ProgramReportWeek[] = []
  for (let week = 0; week < duration; week += 1) {
    const weekStart = anchor + week * 7
    const planned = [
      ...selectProgramWeekWorkouts(workouts, week),
      ...workouts.filter((workout) => workout.scheduledDate && programWeekIndexOf(workout.scheduledDate, input.anchorWeekStart) === week),
    ]
    const weekLogs = logsByWeek.get(week) ?? []
    const { extra, logBySlot } = matchLogs(planned, weekLogs)
    const tally = createTally()
    let due = 0

    for (const workout of planned) {
      const log = logBySlot.get(workout)
      if (log) {
        due += 1
        addPlanFromLog(tally, log, workout)
        continue
      }
      // A session with no weekday is only missed once its week is over.
      const plannedDay = workout.scheduledDate
        ? dayNumber(workout.scheduledDate)
        : weekStart + (workout.scheduledDay == null ? 6 : (workout.scheduledDay + 6) % 7)
      if (plannedDay < today) {
        due += 1
        addMissedWorkout(tally, workout)
      }
    }
    for (const log of weekLogs) addCompletedSets(tally, log)

    const completedVolume = sumVolume(weekLogs)
    const previousVolume = weeks.at(-1)?.volumeKg.completed ?? 0
    const averageWeight = average(weightsByWeek.get(week) ?? [])
    weeks.push({
      averageWeightKg: averageWeight == null ? null : round2(averageWeight),
      muscleGroups: sortedGroups(tally.groups.values()),
      sessions: { completed: logBySlot.size, due, extra: extra.length, planned: planned.length },
      sets: { completed: tally.completedSets, planned: tally.plannedSets },
      status: today < weekStart ? "upcoming" : today < weekStart + 7 ? "current" : "done",
      volumeKg: {
        changePct: previousVolume > 0 && completedVolume > 0 ? round1((completedVolume / previousVolume - 1) * 100) : null,
        completed: completedVolume,
        planned: round1(tally.plannedVolume),
      },
      weekNumber: week + 1,
      weekStart: dayKey(weekStart),
    })
  }

  const measuredWeights = weeks.flatMap((week) => (week.averageWeightKg == null ? [] : [week.averageWeightKg]))

  if (afterProgram.length > 0) {
    const tally = createTally()
    for (const log of afterProgram) addCompletedSets(tally, log)
    weeks.push({
      averageWeightKg: null,
      muscleGroups: sortedGroups(tally.groups.values()),
      sessions: { completed: 0, due: 0, extra: afterProgram.length, planned: 0 },
      sets: { completed: tally.completedSets, planned: 0 },
      status: "after_program",
      volumeKg: { changePct: null, completed: sumVolume(afterProgram), planned: 0 },
      weekNumber: duration + 1,
      weekStart: dayKey(anchor + duration * 7),
    })
  }

  const totalGroups = new Map<string, MuscleGroupSets>()
  for (const group of weeks.flatMap((week) => week.muscleGroups)) {
    const key = group.name.toLowerCase()
    const total = totalGroups.get(key) ?? { completedSets: 0, name: group.name, plannedSets: 0 }
    total.completedSets += group.completedSets
    total.plannedSets += group.plannedSets
    totalGroups.set(key, total)
  }
  const sum = (read: (week: ProgramReportWeek) => number) => weeks.reduce((total, week) => total + read(week), 0)

  return {
    excluded: { beforeProgram, unfinished: input.logs.length - finished.length },
    range: { from: dayKey(anchor), to: dayKey(anchor + duration * 7 - 1) },
    totals: {
      muscleGroups: sortedGroups(totalGroups.values()),
      sessions: {
        completed: sum((week) => week.sessions.completed),
        due: sum((week) => week.sessions.due),
        extra: sum((week) => week.sessions.extra),
        planned: sum((week) => week.sessions.planned),
      },
      sets: { completed: sum((week) => week.sets.completed), planned: sum((week) => week.sets.planned) },
      volumeKg: {
        completed: round1(sum((week) => week.volumeKg.completed)),
        planned: round1(sum((week) => week.volumeKg.planned)),
      },
      weightKg: { first: measuredWeights[0] ?? null, last: measuredWeights.at(-1) ?? null },
    },
    weeks,
  }
}
