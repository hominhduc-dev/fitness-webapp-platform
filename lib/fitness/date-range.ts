/**
 * Shared date helpers for log/program export date ranges.
 * Used by trainee + coach export flows so the windowing logic stays identical.
 */

/** Coerce an unknown value to a valid Date, or null when unparseable. */
export function parseValidDate(value: unknown): Date | null {
  if (value == null) return null
  const date = value instanceof Date ? value : new Date(value as string | number)
  return Number.isFinite(date.getTime()) ? date : null
}

/** Format a Date as a UTC `YYYY-MM-DD` string. */
export function formatDateToISO(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** Format a `YYYY-MM-DD` string (or Date) as `DD/MM/YYYY` for display. */
export function formatDisplayDate(value: string | Date): string {
  const iso = typeof value === "string" ? value : formatDateToISO(value)
  const [year, month, day] = iso.split("-")
  if (!year || !month || !day) return iso
  return `${day}/${month}/${year}`
}

/**
 * Snap a Date back to the Monday of its ISO week (computed in local time),
 * returned as UTC noon on that calendar date.
 *
 * Rationale: callers pass this Date through `formatDateToISO`, which uses
 * `toISOString().slice(0, 10)` — i.e. UTC-based. If we returned local midnight,
 * a VN user (UTC+7) would see the ISO slice shift back a day. Anchoring at UTC
 * noon means the ISO slice matches the local Monday's calendar date and the
 * Date remains unambiguously "that day" everywhere else it's read (getDate,
 * setDate arithmetic, etc.).
 */
function startOfIsoWeek(date: Date): Date {
  const local = new Date(date)
  const day = local.getDay()
  const diff = day === 0 ? -6 : 1 - day
  local.setDate(local.getDate() + diff)
  return new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate(), 12, 0, 0))
}

/**
 * Snap a Date back to Monday 00:00 UTC — a port of `startOfUtcWeek` in
 * backend/src/services/fitness-data/shared/dates.ts.
 *
 * Deliberately separate from `startOfIsoWeek` above, which anchors on the
 * *local* Monday at UTC noon so exported date labels read correctly for a
 * UTC+7 user. This one has a different job: it has to reproduce the exact
 * `startedAt >= weekStart` boundary the backend uses to cut `weekLogs`. Any
 * drift between the two and "this week" would mean different things on the
 * server and in the client that derives "last week" from the same cutoff.
 */
export function startOfUtcWeek(date: Date): Date {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const day = start.getUTCDay()
  start.setUTCDate(start.getUTCDate() + (day === 0 ? -6 : 1 - day))
  return start
}

/**
 * Read a coach-set `YYYY-MM-DD` start date as that calendar day in local time.
 * `new Date("2026-09-21")` is UTC midnight, which west of UTC is still Sunday
 * locally — and `startOfIsoWeek` would then snap it back a whole week.
 */
function parseCalendarDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)
  return Number.isFinite(date.getTime()) ? date : null
}

/**
 * Resolve a program's start date, snapped to the Monday of its first week.
 *
 * A coach-set `startDate` is the week-1 anchor when present, as it is on the
 * backend (`resolveProgramAnchorDate`); otherwise the assignment date is. Using
 * the assignment date for a program that starts later would open the export
 * window on sessions trained before week 1, which the program never counted.
 *
 * Program weeks are Monday-aligned everywhere in the app (schedule, weekly
 * report sheets). If assignment happens mid-week (e.g. Tuesday), we still want
 * the export window to include that Monday, otherwise any log/planned session
 * on that Monday is silently dropped.
 *
 * Falls back to `durationWeeks` weeks ago (also Monday-snapped) when
 * `assignedAt` is missing or invalid.
 */
export function getProgramStartDate(assignedAt: unknown, durationWeeks: number, startDate?: string | null): Date {
  const parsedStartDate = startDate ? parseCalendarDate(startDate) : null
  if (parsedStartDate) {
    return startOfIsoWeek(parsedStartDate)
  }

  const parsedAssignedAt = parseValidDate(assignedAt)

  if (parsedAssignedAt) {
    return startOfIsoWeek(parsedAssignedAt)
  }

  return startOfIsoWeek(new Date(Date.now() - durationWeeks * 7 * 24 * 60 * 60 * 1000))
}

/**
 * Dates a program export covers: week 1 up to today or the program's end,
 * whichever is first. `to` is exclusive. "Today" is the local calendar day; the
 * UTC day would drop today's sessions before 07:00 in Vietnam. Returns null
 * while the program has not started.
 */
export function getProgramExportRange(start: Date, durationWeeks: number, now = new Date()): { from: string; to: string } | null {
  const from = formatDateToISO(start)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + durationWeeks * 7)
  const programEnd = formatDateToISO(end)
  const tomorrow = formatDateToISO(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12)))
  const to = programEnd < tomorrow ? programEnd : tomorrow
  return to > from ? { from, to } : null
}
