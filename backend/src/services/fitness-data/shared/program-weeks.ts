import { programWeekIndexOf } from "../../../domain/program-report"
import { clientCalendarDay, formatClientDateKey, formatUtcDateOnly, startOfUtcWeek } from "./dates"

type DatedLog = { plannedDate?: Date | null; startedAt: Date }

/** The day a log counts for, as a `YYYY-MM-DD` key: the day it was planned for, else the day it was trained. */
function logDayKey(log: DatedLog) {
  return log.plannedDate ? formatUtcDateOnly(log.plannedDate) : formatClientDateKey(log.startedAt)
}

/**
 * The Monday program week 1 starts on, as a day key: from the coach's start
 * date, else the trainee's assignment, else their first log once the assignment
 * is gone. The report and both exports count weeks from here, so a session
 * lands on the same week everywhere.
 */
function programAnchorDay(source: { assignedAt?: Date | null; firstLog?: DatedLog | null; startDate?: Date | null }) {
  const day = source.startDate
    ?? (source.assignedAt ? clientCalendarDay(source.assignedAt) : null)
    ?? (source.firstLog ? new Date(`${logDayKey(source.firstLog)}T00:00:00.000Z`) : null)
  return day ? formatUtcDateOnly(startOfUtcWeek(day)) : null
}

/** Zero-based program week a log belongs to; negative when it was trained before week 1. */
function logProgramWeek(log: DatedLog, anchorDay: string) {
  return programWeekIndexOf(logDayKey(log), anchorDay)
}

export { logDayKey, logProgramWeek, programAnchorDay }
