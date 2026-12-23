"use client"

import type React from "react"
import { useCallback, useMemo, useState } from "react"
import { ChevronLeft, ChevronRight, X } from "lucide-react"
import { usePathname, useSearchParams } from "next/navigation"

import { useAuth } from "@/components/providers/auth-provider"
import { useLocale } from "@/components/providers/locale-provider"
import { ExerciseStatsButton } from "@/components/progress/exercise-pool"
import { ExportWorkoutDialog } from "@/components/progress/export-workout-dialog"
import { ProgressOverview } from "@/components/progress/progress-overview"
import { TrainedAreasCard } from "@/components/progress/trained-areas-card"
import { VolumeRecoveryPanel } from "@/components/progress/volume-recovery/volume-recovery-panel"
import { WorkoutLogComments } from "@/components/workout/workout-log-comments"
import { BottomSheet, BottomSheetBody, BottomSheetHeader } from "@/components/ui/bottom-sheet"
import { GlassSegmented } from "@/components/ui/glass-segmented"
import { Skeleton } from "@/components/ui/skeleton"
import type {
  fetchDashboardAnalytics,
  fetchProgressAnalytics,
  fetchRecoveryHistory,
  fetchVolumeRecovery,
  fetchWeightEntries,
} from "@/lib/fitness/api"
import { PROGRESS_OVERVIEW_RECOVERY_DAYS, PROGRESS_OVERVIEW_WEIGHT_DAYS } from "@/lib/fitness/progress-ranges"
import { TAG_DOT_COLOR } from "@/lib/fitness/routine-tag"
import type {
  ProgressCalendar,
  ProgressCalendarLogStub,
  ProgressYearView,
  TraineeProgram,
  WorkoutCollection,
} from "@/lib/fitness/types"
import {
  useDashboardAnalytics,
  useProgressAnalytics,
  useProgressCalendar,
  useProgressYearView,
  useRecoveryHistory,
  useVolumeRecovery,
  useWeightEntries,
  useWorkoutLogDetail,
} from "@/lib/queries/progress"
import { useWorkouts } from "@/lib/queries/workouts"
import type { WorkoutLog } from "@/lib/types"
import { cn } from "@/lib/utils"

// ---------------------------------------------------------------------------
// Constants & helpers
// ---------------------------------------------------------------------------

type WorkoutKind = "all" | "push" | "pull" | "legs"
type SplitKind = Exclude<WorkoutKind, "all">
const WORKOUT_FILTERS: WorkoutKind[] = ["all", "push", "pull", "legs"]
type Tab = "overview" | "history" | "volume"
type HistoryMode = "month" | "year"
const PROGRESS_TABS: Tab[] = ["overview", "history", "volume"]
const YEAR_VIEW_MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/**
 * "year" and "prs" used to be tabs of their own. They now live inside History
 * and Overview, and old links resolve to the tab that holds them.
 */
function resolveTab(value: string | null): { historyMode?: HistoryMode; tab: Tab } {
  if (value === "year") return { historyMode: "year", tab: "history" }
  if (value === "history" || value === "volume") return { tab: value }
  return { tab: "overview" }
}

function kindColor(k: string | null) {
  return (k && (TAG_DOT_COLOR as Record<string, string>)[k]) || "var(--muted-foreground)"
}

/**
 * Derive the workout split — the explicit field first (the backend fills it from
 * exercise muscle groups when the workout has none), then a name heuristic for
 * names like "Back / Biceps". Null when neither tells: shown as a neutral dot
 * rather than guessing "push" for every unlabelled day.
 */
function inferKind(kindField: string | undefined | null, name: string): SplitKind | null {
  if (kindField === "push" || kindField === "pull" || kindField === "legs") return kindField
  if (kindField === "full_body" || kindField === "cardio" || kindField === "other") return null
  const lower = name.toLowerCase()
  if (/push|chest|shoulder|tricep/.test(lower)) return "push"
  if (/pull|back|bicep|row|deadlift/.test(lower)) return "pull"
  if (/leg|squat|quad|hamstring|glute|calf/.test(lower)) return "legs"
  return null
}

function monthLabel(year: number, month: number, locale: string) {
  return new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", { month: "long", year: "numeric" }).format(
    new Date(year, month - 1, 1),
  )
}

function formatShortDate(date: Date, locale: string) {
  return new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", { day: "numeric", month: "short" }).format(date)
}

function formatDuration(mins: number, minLabel = "min") {
  if (mins <= 0) return "—"
  if (mins < 60) return `${mins} ${minLabel}`
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}

function formatVolume(v: number) {
  if (v >= 1000) return `${(v / 1000).toFixed(1)}k`
  return String(Math.round(v))
}

// ---------------------------------------------------------------------------
// Micro building blocks
// ---------------------------------------------------------------------------

function LabelMicro({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("label-micro", className)}>{children}</span>
}

function Chip({
  active,
  children,
  onClick,
}: {
  active?: boolean
  children: React.ReactNode
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      data-segment
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium transition-colors pointer-coarse:min-h-10",
        // The glass lens behind the chip row paints the active fill.
        active ? "border-transparent text-primary" : "border-border text-muted-foreground hover:bg-muted",
      )}
    >
      {children}
    </button>
  )
}

function SegmentedControl<T extends string>({
  ariaLabel,
  onChange,
  options,
  value,
}: {
  ariaLabel: string
  onChange: (value: T) => void
  options: Array<{ label: string; value: T }>
  value: T
}) {
  return (
    <GlassSegmented
      role="radiogroup"
      aria-label={ariaLabel}
      activeIndex={options.findIndex((option) => option.value === value)}
      lensClassName="rounded-full"
      onSlide={(index) => onChange(options[index].value)}
      className="inline-flex rounded-full border border-border bg-card p-0.5"
    >
      {(shownIndex) =>
        options.map((option, index) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            data-segment
            aria-checked={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded-full px-4 py-1.5 text-sm font-medium transition-colors pointer-coarse:min-h-10",
              index === shownIndex ? "text-primary" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        ))
      }
    </GlassSegmented>
  )
}

function PeriodNav({
  detail,
  label,
  nextDisabled,
  nextLabel,
  onNext,
  onPrevious,
  previousLabel,
}: {
  detail: string
  label: string
  nextDisabled: boolean
  nextLabel: string
  onNext: () => void
  onPrevious: () => void
  previousLabel: string
}) {
  const buttonClass =
    "inline-flex size-9 items-center justify-center rounded-full border border-border bg-background text-muted-foreground transition-colors pointer-coarse:size-11 hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30"

  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={onPrevious} className={buttonClass} aria-label={previousLabel}>
        <ChevronLeft className="size-4" />
      </button>
      <div className="min-w-[8.5rem] text-center">
        <p className="text-sm font-semibold capitalize text-foreground">{label}</p>
        <p className="font-mono text-micro tnum text-muted-foreground">{detail}</p>
      </div>
      <button type="button" onClick={onNext} disabled={nextDisabled} className={buttonClass} aria-label={nextLabel}>
        <ChevronRight className="size-4" />
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Month summary row
// ---------------------------------------------------------------------------

function StatsSummary({
  calendar,
  prevCalendar,
}: {
  calendar: ProgressCalendar | null
  prevCalendar: ProgressCalendar | null
}) {
  const { messages } = useLocale()
  const cur = calendar?.summary ?? { avgDurationMins: 0, totalVolume: 0, totalWorkouts: 0 }
  const prev = prevCalendar?.summary ?? { avgDurationMins: 0, totalVolume: 0, totalWorkouts: 0 }

  function delta(current: number, previous: number) {
    if (previous === 0) return null
    return Math.round(((current - previous) / previous) * 100)
  }

  const tiles = [
    { delta: delta(cur.totalWorkouts, prev.totalWorkouts), label: messages.progressPage.sessions, value: String(cur.totalWorkouts) },
    { delta: delta(cur.totalVolume, prev.totalVolume), label: messages.workoutPage.volume, unit: "kg", value: formatVolume(cur.totalVolume) },
    {
      detail: prev.avgDurationMins > 0
        ? `${messages.progressPage.previousShort} ${formatDuration(prev.avgDurationMins, messages.dashboard.min)}`
        : undefined,
      label: messages.progressPage.avgDuration,
      value: formatDuration(cur.avgDurationMins, messages.dashboard.min),
    },
  ]

  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-3">
      {tiles.map((tile) => (
        <div key={tile.label} className="min-w-0 rounded-2xl border border-border bg-card p-3 sm:p-4">
          <p className="truncate text-xs text-muted-foreground">{tile.label}</p>
          <p className="mt-1.5 flex items-baseline gap-1 whitespace-nowrap font-mono text-xl font-semibold leading-none tnum text-foreground sm:text-2xl">
            {tile.value}
            {tile.unit ? <span className="text-xs font-normal text-muted-foreground">{tile.unit}</span> : null}
          </p>
          {tile.delta != null ? (
            <p className={cn("mt-1.5 truncate font-mono text-micro tnum", tile.delta >= 0 ? "text-success-text" : "text-warning-text")}>
              {tile.delta >= 0 ? "+" : ""}
              {tile.delta}% {messages.progressPage.vsPrevious}
            </p>
          ) : tile.detail ? (
            <p className="mt-1.5 truncate font-mono text-micro tnum text-muted-foreground">{tile.detail}</p>
          ) : null}
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Workout log detail modal
// ---------------------------------------------------------------------------

function WorkoutLogModal({
  logId,
  onClose,
}: {
  logId: string
  onClose: () => void
}) {
  const { locale, messages } = useLocale()
  const { profile } = useAuth()
  const logQuery = useWorkoutLogDetail(logId)
  const log = logQuery.data ?? null
  const loading = logQuery.isPending
  const error = logQuery.error?.message
  const startDate = log ? formatShortDate(log.startedAt, locale) : ""
  const totalSets = log?.exercises.reduce((s, ex) => s + ex.sets.length, 0) ?? 0
  const completedSets = log?.exercises.reduce(
    (s, ex) => s + ex.sets.filter((set) => set.completed).length, 0,
  ) ?? 0

  return (
    <BottomSheet
      ariaLabel={messages.workoutPage.workout}
      className="sm:max-h-[82svh]"
      overlayClassName="z-[80] bg-foreground/20 backdrop-blur-[2px]"
      variant="flush"
      onClose={onClose}
    >
      <BottomSheetHeader>
        <div>
          {loading ? (
            <Skeleton className="h-6 w-40 rounded" />
          ) : (
            <>
              <LabelMicro className="mb-1 block">{startDate}</LabelMicro>
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                {log?.workout.name ?? messages.workoutPage.workout}
              </h2>
              <div className="mt-1 font-mono text-micro tnum text-muted-foreground">
                {completedSets}/{totalSets} {messages.workoutPage.setCount(totalSets)} {messages.workoutPage.completed}
                {log?.totalVolume ? ` · ${messages.workoutPage.previewTotalKg(formatVolume(log.totalVolume))}` : ""}
              </div>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="ml-4 inline-flex items-center justify-center rounded-lg border border-border p-1.5 pointer-coarse:size-11 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label={messages.common.closeNavigation}
        >
          <X className="h-4 w-4" />
        </button>
      </BottomSheetHeader>

      <BottomSheetBody>
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => <Skeleton key={i} className="h-20 rounded-lg" />)}
          </div>
        ) : error ? (
          <p className="text-sm text-destructive-text">{error}</p>
        ) : log && log.exercises.length === 0 ? (
          <p className="text-sm text-muted-foreground">{messages.workoutPage.noExerciseData}</p>
        ) : (
          <div className="space-y-4">
            {log ? <WorkoutLogComments comments={log.comments} /> : null}
            {log?.exercises.map((ex, i) => (
              <div key={ex.id ?? i}>
                <div className="mb-2 flex items-center gap-2">
                  <div
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: kindColor(inferKind(ex.exercise.muscleGroup, ex.exercise.name)) }}
                  />
                  <span className="text-sm font-medium text-foreground">{ex.exercise.name}</span>
                  <span className="label-micro ml-auto">{ex.exercise.muscleGroup}</span>
                  {ex.variation.id !== ex.exercise.id && (
                    <ExerciseStatsButton variationId={ex.variation.id} name={ex.variation.displayName ?? ex.exercise.name} unit={profile?.preferredWeightUnit === "lbs" ? "lbs" : "kg"} />
                  )}
                </div>
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="label-micro px-3 py-2">{messages.workoutPage.set}</th>
                        <th className="label-micro px-3 py-2">{messages.workoutPage.weight}</th>
                        <th className="label-micro px-3 py-2">{messages.workoutPage.reps}</th>
                        <th className="label-micro px-3 py-2">{messages.workoutPage.done}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ex.sets.map((set, si) => (
                        <tr
                          key={set.id ?? si}
                          className={cn(
                            "border-b border-border last:border-0",
                            set.completed ? "" : "opacity-40",
                          )}
                        >
                          <td className="px-3 py-2 font-mono text-xs tnum text-muted-foreground">
                            {set.setNumber}
                          </td>
                          <td className="px-3 py-2 font-mono text-xs font-medium tnum text-foreground">
                            {set.weight != null ? `${set.weight} kg` : "—"}
                          </td>
                          <td className="px-3 py-2 font-mono text-xs tnum text-foreground">
                            {set.actualReps ?? set.targetReps}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={cn(
                                "h-4 w-4 rounded-sm border",
                                set.completed
                                  ? "border-[var(--success)] bg-[var(--success)]/10"
                                  : "border-border",
                              )}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </BottomSheetBody>
    </BottomSheet>
  )
}

// ---------------------------------------------------------------------------
// Calendar section
// ---------------------------------------------------------------------------

function CalendarSection({
  year,
  month,
  filter,
  calendar,
  calendarLoading,
  onDayClick,
}: {
  year: number
  month: number
  filter: WorkoutKind
  calendar: ProgressCalendar | null
  calendarLoading: boolean
  onDayClick: (logs: ProgressCalendarLogStub[]) => void
}) {
  const { locale, messages } = useLocale()
  const [hovered, setHovered] = useState<number | null>(null)
  const weekdayLabels = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) =>
        new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", { weekday: "short" }).format(new Date(2026, 1, index + 2)).toUpperCase(),
      ),
    [locale],
  )

  const today = new Date()
  const isCurrentMonth = today.getFullYear() === year && today.getMonth() + 1 === month

  const daysInMonth = new Date(year, month, 0).getDate()
  const firstDayOfWeek = (new Date(year, month - 1, 1).getDay() + 6) % 7

  // Build a map: day → logs for that day
  const dayToLogs = useMemo(() => {
    const map = new Map<number, ProgressCalendarLogStub[]>()
    if (!calendar) return map
    for (const d of calendar.days) {
      const dayNum = parseInt(d.date.split("-")[2], 10)
      map.set(dayNum, d.logs)
    }
    return map
  }, [calendar])
  // The neutral "Other" entry only when this month has a day it applies to.
  const hasUnsplitDay = useMemo(
    () => calendar?.days.some((d) => d.logs.some((l) => inferKind(l.workoutKind, l.workoutName) === null)) ?? false,
    [calendar],
  )

  const cells: Array<number | null> = Array.from({ length: firstDayOfWeek }, () => null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)

  return (
    <div className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
      {calendarLoading ? (
        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: 35 }, (_, i) => (
            <Skeleton key={i} className="aspect-square rounded-md" />
          ))}
        </div>
      ) : (
        <>
          {/* Day-of-week headers */}
          <div className="mb-2 grid grid-cols-7 gap-1.5">
            {weekdayLabels.map((d) => (
              <div key={d} className="label-micro py-1.5 text-center">{d}</div>
            ))}
          </div>

          {/* Day cells */}
          <div className="grid grid-cols-7 gap-1.5">
            {cells.map((day, i) => {
              if (day === null) return <div key={`pad-${i}`} />

              const logs = dayToLogs.get(day) ?? []
              const hasWorkout = logs.length > 0

              // Filter: hide days that don't match selected kind
              const matchingLogs =
                filter === "all"
                  ? logs
                  : logs.filter((l) => inferKind(l.workoutKind, l.workoutName) === filter)
              const dim = hasWorkout && filter !== "all" && matchingLogs.length === 0

              const isToday = isCurrentMonth && day === today.getDate()
              const dotKind = matchingLogs.length > 0
                ? inferKind(matchingLogs[0].workoutKind, matchingLogs[0].workoutName)
                : hasWorkout
                ? inferKind(logs[0].workoutKind, logs[0].workoutName)
                : null

              return (
                <button
                  key={day}
                  type="button"
                  onMouseEnter={() => setHovered(day)}
                  onMouseLeave={() => setHovered(null)}
                  onClick={() => { if (logs.length > 0) onDayClick(logs) }}
                  className={cn(
                    "relative flex aspect-square flex-col items-start justify-between rounded-md border p-1.5 text-left transition-colors",
                    isToday
                      ? "border-primary border-[1.5px] text-primary"
                      : "border-border text-foreground hover:bg-muted",
                    hovered === day && !isToday && "bg-muted",
                    dim && "opacity-35",
                    hasWorkout && !dim && "cursor-pointer",
                  )}
                >
                  <span
                    className={cn(
                      "font-mono text-micro leading-none tnum",
                      isToday ? "font-semibold text-primary" : "text-foreground",
                    )}
                  >
                    {day}
                  </span>
                  {hasWorkout && !dim && (
                    <span
                      className="self-end rounded-full"
                      style={{ width: 6, height: 6, background: kindColor(dotKind) }}
                    />
                  )}
                </button>
              )
            })}
          </div>
        </>
      )}

      {/* Legend */}
      <div className="mt-4 flex gap-4 border-t border-border pt-3.5">
        {(["push", "pull", "legs"] as const).map((k) => (
          <div key={k} className="label-micro inline-flex items-center gap-1.5">
            <span className="rounded-full" style={{ width: 6, height: 6, background: kindColor(k), display: "inline-block" }} />
            {k === "push" ? messages.workoutPage.tagPush : k === "pull" ? messages.workoutPage.tagPull : messages.workoutPage.tagLegs}
          </div>
        ))}
        {hasUnsplitDay && (
          <div className="label-micro inline-flex items-center gap-1.5">
            <span className="rounded-full" style={{ width: 6, height: 6, background: kindColor(null), display: "inline-block" }} />
            {messages.workoutPage.tagOther}
          </div>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Recent sessions
// ---------------------------------------------------------------------------

function RecentSessions({
  calendar,
  calendarLoading,
  onLogClick,
}: {
  calendar: ProgressCalendar | null
  calendarLoading: boolean
  onLogClick: (logId: string) => void
}) {
  const { locale, messages } = useLocale()
  // Collect all logs from calendar days, sorted by startedAt desc
  const logs = useMemo(() => {
    if (!calendar) return []
    return calendar.days
      .flatMap((d) => d.logs)
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
      .slice(0, 8)
  }, [calendar])

  if (calendarLoading) {
    return (
      <div className="flex flex-col gap-2">
        {[1, 2, 3].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}
      </div>
    )
  }

  if (logs.length === 0) {
    return (
      <div className="flex min-h-[6rem] items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
        {messages.workoutPage.noSessionsThisMonth}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {logs.map((log) => {
        const date = new Date(log.startedAt)
        const dateLabel = formatShortDate(date, locale)
        const kind = inferKind(log.workoutKind, log.workoutName)

        return (
          <button
            key={log.id}
            type="button"
            onClick={() => onLogClick(log.id)}
            className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-border p-3 text-left transition-colors hover:bg-muted"
          >
            <div className="w-9 shrink-0 text-center">
              <div className="label-micro leading-tight">{dateLabel.split(" ")[0]}</div>
              <div className="font-mono text-lg font-semibold leading-tight tnum text-foreground">
                {dateLabel.split(" ")[1]}
              </div>
            </div>

            <div className="h-8 w-1 shrink-0 rounded-sm" style={{ background: kindColor(kind) }} />

            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-foreground">{log.workoutName}</div>
              <div className="mt-0.5 font-mono text-micro tnum text-muted-foreground">
                {log.totalVolume > 0 ? `${formatVolume(log.totalVolume)} kg` : "—"}
              </div>
            </div>

            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Year view (GitHub-style contribution graph)
// ---------------------------------------------------------------------------

function YearView({
  yearView,
  yearViewLoading,
  year,
  onDayClick,
}: {
  yearView: ProgressYearView | null
  yearViewLoading: boolean
  year: number
  onDayClick?: (date: string) => void
}) {
  const { messages } = useLocale()
  // Build a 53-column × 7-row grid (Mon-start weeks)
  const grid = useMemo(() => {
    const countMap = new Map<string, number>()
    if (yearView) {
      for (const d of yearView.days) {
        countMap.set(d.date, d.count)
      }
    }

    // Find start: Jan 1 of year, rolled back to Monday
    const jan1 = new Date(Date.UTC(year, 0, 1))
    const startOffset = (jan1.getUTCDay() + 6) % 7
    const gridStart = new Date(jan1.getTime() - startOffset * 86_400_000)

    const weeks: Array<Array<{ date: string; count: number } | null>> = []
    let col: Array<{ date: string; count: number } | null> = []
    const gridEnd = new Date(Date.UTC(year + 1, 0, 1))

    let cursor = new Date(gridStart)
    while (cursor < gridEnd || col.length > 0) {
      const yyyy = cursor.getUTCFullYear()
      const mm = String(cursor.getUTCMonth() + 1).padStart(2, "0")
      const dd = String(cursor.getUTCDate()).padStart(2, "0")
      const dateStr = `${yyyy}-${mm}-${dd}`
      const inYear = cursor.getUTCFullYear() === year

      col.push(inYear ? { date: dateStr, count: countMap.get(dateStr) ?? 0 } : null)

      if (col.length === 7) {
        weeks.push(col)
        col = []
      }

      cursor = new Date(cursor.getTime() + 86_400_000)
      if (cursor >= gridEnd && col.length === 0) break
    }
    if (col.length > 0) {
      while (col.length < 7) col.push(null)
      weeks.push(col)
    }

    return weeks
  }, [year, yearView])

  const maxCount = useMemo(() => {
    if (!yearView || yearView.days.length === 0) return 1
    return Math.max(...yearView.days.map((d) => d.count), 1)
  }, [yearView])

  function intensity(count: number): string {
    if (count === 0) return "var(--muted)"
    const ratio = count / maxCount
    if (ratio < 0.25) return "color-mix(in srgb, var(--primary) 30%, var(--muted))"
    if (ratio < 0.5) return "color-mix(in srgb, var(--primary) 55%, var(--muted))"
    if (ratio < 0.75) return "color-mix(in srgb, var(--primary) 78%, var(--muted))"
    return "var(--primary)"
  }

  const monthPositions = useMemo(() => {
    const positions: { month: string; colIndex: number }[] = []
    let lastMonth = -1
    grid.forEach((week, ci) => {
      for (const cell of week) {
        if (cell) {
          const m = parseInt(cell.date.split("-")[1], 10) - 1
          if (m !== lastMonth) {
            positions.push({ colIndex: ci, month: YEAR_VIEW_MONTH_LABELS[m] })
            lastMonth = m
          }
          break
        }
      }
    })
    return positions
  }, [grid])

  return (
    <div className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
      {yearViewLoading ? (
        <Skeleton className="h-28 w-full rounded-md" />
      ) : (
        <div className="w-full overflow-x-auto">
          <div className="relative min-w-[34rem] sm:min-w-[640px]">
            {/* Month labels */}
            <div className="relative mb-1 flex h-4" style={{ paddingLeft: 28 }}>
              {monthPositions.map(({ month, colIndex }) => (
                <div
                  key={month}
                  className="absolute label-micro"
                  style={{ left: 28 + colIndex * 14 }}
                >
                  {month}
                </div>
              ))}
            </div>

            {/* Grid */}
            <div className="flex gap-0.5" style={{ paddingLeft: 28 }}>
              {grid.map((week, wi) => (
                <div key={wi} className="flex flex-col gap-0.5">
                  {week.map((cell, di) => {
                    if (!cell) return <div key={di} className="h-3 w-3 rounded-sm" />
                    return (
                      <button
                        key={cell.date}
                        type="button"
                        title={cell.count > 0 ? `${cell.date}: ${messages.workoutPage.sessionCount(cell.count)}` : cell.date}
                        onClick={() => cell.count > 0 && onDayClick?.(cell.date)}
                        className="h-3 w-3 rounded-sm transition-opacity hover:opacity-80"
                        style={{ background: intensity(cell.count) }}
                      />
                    )
                  })}
                </div>
              ))}
            </div>

            {/* Day labels on left */}
            <div
              className="absolute flex flex-col gap-0.5"
              style={{ top: 0, left: 0, marginTop: 20 }}
            >
              {["M", "", "W", "", "F", "", ""].map((label, i) => (
                <div key={i} className="flex h-3 w-6 items-center justify-end pr-1">
                  <span className="label-micro text-micro">{label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Intensity legend */}
      <div className="mt-4 flex items-center gap-2 border-t border-border pt-3.5">
        <LabelMicro>{messages.progressPage.less}</LabelMicro>
        {[0, 0.25, 0.5, 0.75, 1].map((ratio, i) => (
          <div
            key={i}
            className="h-3 w-3 rounded-sm"
            style={{ background: intensity(ratio * maxCount) }}
          />
        ))}
        <LabelMicro>{messages.progressPage.more}</LabelMicro>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Skeleton
// ---------------------------------------------------------------------------

function ProgressPageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-4 pt-page md:px-6 md:pb-6">
      <div className="mb-5 space-y-2">
        <Skeleton className="h-8 w-40 rounded" />
        <Skeleton className="h-4 w-56 rounded" />
      </div>
      <Skeleton className="mb-5 h-12 rounded-2xl md:w-[26rem]" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-56 rounded-2xl" />
        <Skeleton className="h-56 rounded-2xl" />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

/** Server seeds for the tab the page was opened on; every data field is optional. */
export type ProgressClientInitialData = {
  analytics?: Awaited<ReturnType<typeof fetchProgressAnalytics>>
  analyticsRange: { end: Date; start: Date }
  calendar?: ProgressCalendar
  dashboardAnalytics?: Awaited<ReturnType<typeof fetchDashboardAnalytics>>
  historyLogs?: WorkoutLog[]
  prevCalendar?: ProgressCalendar | null
  programs?: TraineeProgram[]
  recoveryHistory?: { data: Awaited<ReturnType<typeof fetchRecoveryHistory>>; days: number }
  viewMonth: number
  viewYear: number
  volumeRecovery?: Awaited<ReturnType<typeof fetchVolumeRecovery>>
  weekLogs?: WorkoutLog[]
  weightEntries?: Awaited<ReturnType<typeof fetchWeightEntries>>
  weightUnitLabel: string
  workoutCollection?: WorkoutCollection
}

export function ProgressClient({ initialData }: { initialData: ProgressClientInitialData }) {
  const { isLoading: authLoading, session } = useAuth()
  const { locale, messages } = useLocale()
  const copy = messages.progressPage
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const now = new Date()

  const { historyMode: requestedHistoryMode, tab } = resolveTab(searchParams.get("tab"))
  const [historyMode, setHistoryMode] = useState<HistoryMode>(requestedHistoryMode ?? "month")
  const [viewYear, setViewYear] = useState(initialData.viewYear)
  const [viewMonth, setViewMonth] = useState(initialData.viewMonth) // 1-based
  const [yearViewYear, setYearViewYear] = useState(initialData.viewYear)
  const [filter, setFilter] = useState<WorkoutKind>("all")
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null)

  const selectTab = useCallback((nextTab: Tab) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set("tab", nextTab)
    // Shallow: Next keeps useSearchParams in sync with pushState, and every tab
    // reads the query cache, so a server round-trip would only refetch seeds.
    window.history.pushState(null, "", `${pathname}?${params.toString()}`)
  }, [pathname, searchParams])

  const isHistory = tab === "history"
  const isYearMode = isHistory && historyMode === "year"
  const workoutsQuery = useWorkouts(initialData.workoutCollection, { enabled: isHistory })

  // Seed-only observers: they put the server data in the cache without fetching,
  // and the tab components below read or fetch these keys themselves.
  useProgressAnalytics({ enabled: false, initialData: initialData.analytics })
  useVolumeRecovery({ enabled: false, initialData: initialData.volumeRecovery })
  useWeightEntries(PROGRESS_OVERVIEW_WEIGHT_DAYS, { enabled: false, initialData: initialData.weightEntries })
  useRecoveryHistory(initialData.recoveryHistory?.days ?? PROGRESS_OVERVIEW_RECOVERY_DAYS, {
    enabled: false,
    initialData: initialData.recoveryHistory?.data,
  })
  useDashboardAnalytics(initialData.analyticsRange.start, initialData.analyticsRange.end, {
    enabled: false,
    initialData: initialData.dashboardAnalytics,
  })

  const isSeedMonth = viewYear === initialData.viewYear && viewMonth === initialData.viewMonth
  // The month calendar also feeds Recent sessions, so it loads in both history modes.
  const calendarQuery = useProgressCalendar(viewYear, viewMonth, {
    initialData: isSeedMonth ? initialData.calendar : undefined,
    enabled: isHistory,
  })
  const previousQuery = useProgressCalendar(viewMonth === 1 ? viewYear - 1 : viewYear, viewMonth === 1 ? 12 : viewMonth - 1, {
    summaryOnly: true,
    initialData: isSeedMonth ? initialData.prevCalendar : undefined,
    enabled: isHistory && !isYearMode && calendarQuery.isSuccess,
  })
  const yearQuery = useProgressYearView(yearViewYear, { enabled: isYearMode })

  const calendar = calendarQuery.data ?? null
  const prevCalendar = previousQuery.data ?? null
  const yearView = yearQuery.data ?? null
  const calendarLoading = calendarQuery.isPending
  const error = (isYearMode ? yearQuery.error : calendarQuery.error)?.message
  const yearSessions = yearView?.days.reduce((sum, day) => sum + day.count, 0) ?? 0

  const goToPrevMonth = useCallback(() => {
    setViewMonth((m) => {
      if (m === 1) { setViewYear((y) => y - 1); return 12 }
      return m - 1
    })
  }, [])

  const goToNextMonth = useCallback(() => {
    setViewMonth((m) => {
      if (m === 12) { setViewYear((y) => y + 1); return 1 }
      return m + 1
    })
  }, [])

  const isCurrentMonth = viewYear === now.getFullYear() && viewMonth === now.getMonth() + 1

  function handleDayClick(logs: ProgressCalendarLogStub[]) {
    if (logs.length > 0) setSelectedLogId(logs[0].id)
  }

  // Year-view day click → open that month in the calendar
  const handleYearDayClick = useCallback((date: string) => {
    const [y, m] = date.split("-").map(Number)
    setViewYear(y)
    setViewMonth(m)
    setHistoryMode("month")
  }, [])

  if (authLoading) {
    return <ProgressPageSkeleton />
  }

  const tabLabels: Record<Tab, string> = {
    history: copy.historyTab,
    overview: copy.overview.tab,
    volume: copy.recoveryTab,
  }

  return (
    <>
      <div className="mx-auto w-full max-w-5xl px-4 pb-4 pt-page md:px-6 md:pb-6">
        <div data-tour="progress-tabs" className="mb-4 rounded-2xl border border-border bg-card p-1 md:mb-6 md:w-[26rem]">
          <GlassSegmented
            role="tablist"
            aria-label={copy.analytics.title}
            activeIndex={PROGRESS_TABS.indexOf(tab)}
            columns={{ count: PROGRESS_TABS.length, gapPx: 4 }}
            lensClassName="rounded-xl"
            onSlide={(index) => selectTab(PROGRESS_TABS[index])}
            className="grid grid-cols-3 gap-1"
          >
            {(shownIndex) =>
              PROGRESS_TABS.map((t, index) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  data-segment
                  data-tour-tab={t}
                  aria-selected={tab === t}
                  onClick={() => selectTab(t)}
                  className={cn(
                    "min-w-0 truncate rounded-xl px-2 py-2.5 text-sm font-medium transition-colors",
                    index === shownIndex ? "text-primary" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tabLabels[t]}
                </button>
              ))
            }
          </GlassSegmented>
        </div>

        {tab === "overview" ? (
          <ProgressOverview analyticsRange={initialData.analyticsRange} />
        ) : null}

        {tab === "history" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3" data-tour="progress-history-period">
              <SegmentedControl
                ariaLabel={copy.historyTab}
                value={historyMode}
                onChange={setHistoryMode}
                options={[
                  { label: copy.monthMode, value: "month" },
                  { label: copy.yearMode, value: "year" },
                ]}
              />
              {isYearMode ? (
                <PeriodNav
                  label={String(yearViewYear)}
                  detail={yearQuery.isPending ? "—" : messages.workoutPage.sessionCount(yearSessions)}
                  onPrevious={() => setYearViewYear((y) => y - 1)}
                  onNext={() => setYearViewYear((y) => y + 1)}
                  nextDisabled={yearViewYear >= now.getFullYear()}
                  previousLabel={copy.previousYear}
                  nextLabel={copy.nextYear}
                />
              ) : (
                <PeriodNav
                  label={monthLabel(viewYear, viewMonth, locale)}
                  detail={calendarLoading ? "—" : messages.workoutPage.sessionCount(calendar?.summary.totalWorkouts ?? 0)}
                  onPrevious={goToPrevMonth}
                  onNext={goToNextMonth}
                  nextDisabled={isCurrentMonth}
                  previousLabel={copy.previousMonth}
                  nextLabel={copy.nextMonth}
                />
              )}
            </div>

            <div className="flex min-h-10 flex-wrap items-center gap-2" data-tour="progress-history-filters">
              {isYearMode ? null : (
                <GlassSegmented
                  role="group"
                  activeIndex={WORKOUT_FILTERS.indexOf(filter)}
                  lensClassName="rounded-full"
                  onSlide={(index) => setFilter(WORKOUT_FILTERS[index])}
                  className="flex flex-wrap gap-2"
                >
                  {(shownIndex) =>
                    WORKOUT_FILTERS.map((k, index) => (
                      <Chip key={k} active={index === shownIndex} onClick={() => setFilter(k)}>
                        {k === "all"
                          ? messages.workoutPage.all
                          : k === "push"
                            ? messages.workoutPage.tagPush
                            : k === "pull"
                              ? messages.workoutPage.tagPull
                              : messages.workoutPage.tagLegs}
                      </Chip>
                    ))
                  }
                </GlassSegmented>
              )}
              <div className="ml-auto">
                <ExportWorkoutDialog programs={workoutsQuery.data?.programs ?? initialData.programs ?? []} />
              </div>
            </div>

            {error ? (
              <div className="rounded-2xl border border-destructive/20 bg-destructive-soft px-4 py-3 text-sm text-destructive-text">
                {error}
              </div>
            ) : null}

            {isYearMode ? null : (
              <div data-tour="progress-history-stats">
                <StatsSummary calendar={calendar} prevCalendar={prevCalendar} />
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6">
              {isYearMode ? (
                <YearView
                  yearView={yearView}
                  yearViewLoading={yearQuery.isPending}
                  year={yearViewYear}
                  onDayClick={handleYearDayClick}
                />
              ) : (
                <div className="min-w-0" data-tour="progress-history-calendar">
                  <CalendarSection
                    year={viewYear}
                    month={viewMonth}
                    filter={filter}
                    calendar={calendar}
                    calendarLoading={calendarLoading}
                    onDayClick={handleDayClick}
                  />
                </div>
              )}

              <div className="min-w-0 space-y-4">
                <section className="rounded-2xl border border-border bg-card p-4" data-tour="progress-history-recent">
                  <h2 className="mb-3 text-base font-semibold text-foreground">{copy.recent}</h2>
                  <RecentSessions
                    calendar={calendar}
                    calendarLoading={calendarLoading}
                    onLogClick={setSelectedLogId}
                  />
                </section>
                <div data-tour="progress-history-trained-areas">
                  <TrainedAreasCard
                    weekLogs={workoutsQuery.data?.weekLogs ?? initialData.weekLogs ?? []}
                    historyLogs={workoutsQuery.data?.historyLogs ?? initialData.historyLogs ?? []}
                  />
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {tab === "volume" ? <VolumeRecoveryPanel /> : null}
      </div>

      {selectedLogId && session?.access_token ? (
        <WorkoutLogModal logId={selectedLogId} onClose={() => setSelectedLogId(null)} />
      ) : null}
    </>
  )
}
