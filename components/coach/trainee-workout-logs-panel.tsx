"use client"

import { useRef, useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { useCoachLogs, useCoachLogComment } from "@/lib/queries/coach-logs"
import { useExportQueries, useCoachSheetsExport } from "@/lib/queries/exports"
import { ChevronDown, ChevronLeft, ChevronRight, Clock3, Download, FileSpreadsheet, Loader2, MessageSquare, Pencil, Save, Trash2 } from "lucide-react"

import { ProgramReportPanel } from "@/components/coach/program-report-panel"
import { SheetsExportNotice } from "@/components/coach/sheets-export-notice"
import { formatDateInputValue, startOfLocalWeek } from "@/components/coach/trainee-workout-log-dates"
import type { CoachWorkoutLogsWorkbookPreview } from "@/components/coach/trainee-workout-logs-excel"
import { useAuth } from "@/components/providers/auth-provider"
import { useLocale } from "@/components/providers/locale-provider"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { GlassSegmented } from "@/components/ui/glass-segmented"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { formatExerciseVariationLabel } from "@/lib/exercise-display"
import type { SheetsExportResult } from "@/lib/fitness/api"
import type { WorkoutLog } from "@/lib/types"
import { formatRepTarget } from "@/lib/workout-reps"

type TraineeWorkoutLogsPanelProps = {
  initialLogs?: WorkoutLog[]
  traineeId: string
  traineeName?: string
}

const LOG_VIEWS = ["week", "program"] as const
type LogView = (typeof LOG_VIEWS)[number]

type WorkoutDaySection = {
  completedSets: number
  key: string
  label: string
  logs: WorkoutLog[]
  totalSets: number
  totalVolume: number
}

const DATE_INPUT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

function parseDateInputAsLocalDate(value: string) {
  const match = DATE_INPUT_PATTERN.exec(value.trim())

  if (!match) {
    return undefined
  }

  const [, yearText, monthText, dayText] = match
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const parsedDate = new Date(year, month - 1, day, 0, 0, 0, 0)

  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.getFullYear() !== year ||
    parsedDate.getMonth() !== month - 1 ||
    parsedDate.getDate() !== day
  ) {
    return undefined
  }

  return parsedDate
}

function isLogInSelectedWeek(log: WorkoutLog, weekStart: string) {
  const start = parseDateInputAsLocalDate(weekStart)

  if (!start) {
    return false
  }

  const end = new Date(start)
  end.setDate(end.getDate() + 7)

  return log.startedAt >= start && log.startedAt < end
}

function getWeekEndDateInput(weekStart: string) {
  const start = parseDateInputAsLocalDate(weekStart)
  if (!start) return weekStart

  const end = new Date(start)
  end.setDate(end.getDate() + 7)
  return formatDateInputValue(end)
}

/** The week start `weeks` weeks before (negative) or after (positive) this one. */
function shiftWeekStart(weekStart: string, weeks: number) {
  const start = parseDateInputAsLocalDate(weekStart)
  if (!start) return weekStart

  start.setDate(start.getDate() + weeks * 7)
  return formatDateInputValue(start)
}

/** "28/09 – 04/10/2026": the seven days of the week, both ends included. */
function formatWeekRangeLabel(weekStart: string) {
  const start = parseDateInputAsLocalDate(weekStart)
  if (!start) return weekStart

  const end = new Date(start)
  end.setDate(end.getDate() + 6)
  // Built by hand: Intl's vi-VN day/month separator differs between browsers ("28/09" or "28-09").
  const dayMonth = (date: Date) => `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}`
  return `${dayMonth(start)} – ${dayMonth(end)}/${end.getFullYear()}`
}

function formatDaySectionLabel(date: Date, dateLocale: string) {
  const label = new Intl.DateTimeFormat(dateLocale, {
    day: "2-digit",
    month: "2-digit",
    weekday: "long",
  }).format(date)

  return label.charAt(0).toUpperCase() + label.slice(1)
}

function buildWeekDaySections(logs: WorkoutLog[], weekStart: string, dateLocale: string): WorkoutDaySection[] {
  const logsByDay = new Map<string, WorkoutLog[]>()

  logs.forEach((log) => {
    const key = formatDateInputValue(log.startedAt)
    const dayLogs = logsByDay.get(key) ?? []
    dayLogs.push(log)
    logsByDay.set(key, dayLogs)
  })

  const startDate = parseDateInputAsLocalDate(weekStart)

  if (!startDate) {
    return []
  }

  return Array.from({ length: 7 }, (_value, index) => {
    const date = new Date(startDate)
    date.setDate(startDate.getDate() + index)

    const key = formatDateInputValue(date)
    const dayLogs = (logsByDay.get(key) ?? []).slice().sort((left, right) => right.startedAt.getTime() - left.startedAt.getTime())
    const completedSets = dayLogs.reduce((sum, log) => sum + countCompletedSets(log), 0)
    const totalSets = dayLogs.reduce((sum, log) => sum + countTotalSets(log), 0)
    const totalVolume = dayLogs.reduce((sum, log) => sum + (log.totalVolume ?? 0), 0)

    return {
      completedSets,
      key,
      label: formatDaySectionLabel(date, dateLocale),
      logs: dayLogs,
      totalSets,
      totalVolume: Number(totalVolume.toFixed(1)),
    }
  })
}

function formatSessionLength(log: WorkoutLog) {
  const endTime = log.completedAt ?? log.startedAt
  return Math.max(1, Math.round((endTime.getTime() - log.startedAt.getTime()) / 60_000))
}

function calculateSetVolume(set: WorkoutLog["exercises"][number]["sets"][number]) {
  if (!set.completed || set.weight == null) {
    return undefined
  }

  const reps = set.actualReps ?? set.targetReps
  return Number.isFinite(reps) ? Number((set.weight * reps).toFixed(1)) : undefined
}

function calculateExerciseVolume(exercise: WorkoutLog["exercises"][number]) {
  const total = exercise.sets.reduce((sum, set) => sum + (calculateSetVolume(set) ?? 0), 0)
  return total > 0 ? Number(total.toFixed(1)) : undefined
}

function countTotalSets(log: WorkoutLog) {
  return log.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0)
}

function countCompletedSets(log: WorkoutLog) {
  return log.exercises.reduce(
    (sum, exercise) => sum + exercise.sets.filter((set) => set.completed).length,
    0,
  )
}

function countCompletedExerciseSets(exercise: WorkoutLog["exercises"][number]) {
  return exercise.sets.filter((set) => set.completed).length
}

function formatMetricValue(
  value: number | string | undefined,
  options?: { suffix?: string; zeroAsValid?: boolean },
) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return "--"
    }

    if (value === 0 && !options?.zeroAsValid) {
      return "--"
    }

    return `${value}${options?.suffix ?? ""}`
  }

  if (typeof value === "string") {
    const trimmed = value.trim()
    return trimmed ? `${trimmed}${options?.suffix ?? ""}` : "--"
  }

  return "--"
}

function formatPreviousPerformance(
  set: WorkoutLog["exercises"][number]["sets"][number],
  labels: { prevMostRecent: string; prevOtherProgram: string; prevSameWeekday: string },
) {
  if (!set.previousPerformance) {
    return null
  }

  const sourceLabel =
    set.previousPerformance.source === "same_weekday_last_week"
      ? labels.prevSameWeekday
      : set.previousPerformance.source === "other_program"
        ? labels.prevOtherProgram
        : labels.prevMostRecent

  const repsLabel = formatMetricValue(set.previousPerformance.reps, { zeroAsValid: true })
  const weightLabel = formatMetricValue(set.previousPerformance.weight, { suffix: " kg", zeroAsValid: true })

  return `${sourceLabel}: ${weightLabel} × ${repsLabel}`
}

function resolveSetProgressionBadge(
  set: WorkoutLog["exercises"][number]["sets"][number],
): { label: string; tone: "up" | "down" } | null {
  if (!set.completed || !set.previousPerformance) return null
  const prevWeight = set.previousPerformance.weight
  const prevReps = set.previousPerformance.reps
  const currentWeight = set.weight
  const currentReps = set.actualReps ?? set.targetReps

  if (typeof currentWeight === "number" && typeof prevWeight === "number") {
    const diff = Math.round((currentWeight - prevWeight) * 10) / 10
    if (diff > 0) return { label: `+${diff} kg`, tone: "up" }
    if (diff < 0) return { label: `${diff} kg`, tone: "down" }
  }
  if (typeof currentReps === "number" && typeof prevReps === "number") {
    const diff = currentReps - prevReps
    if (diff > 0) return { label: `+${diff} rep`, tone: "up" }
    if (diff < 0) return { label: `${diff} rep`, tone: "down" }
  }
  return null
}

export function TraineeWorkoutLogsPanel({
  initialLogs = [],
  traineeId,
  traineeName,
}: TraineeWorkoutLogsPanelProps) {
  const { profile } = useAuth()
  const queries = useExportQueries()
  const commentMutation = useCoachLogComment()
  const sheetsExport = useCoachSheetsExport()
  const { locale, messages } = useLocale()
  const wl = messages.coach.workoutLogs
  const dateLocale = locale === "en" ? "en-US" : "vi-VN"
  const copy = {
    close: locale === "en" ? "Close" : "Đóng",
    collapseAll: locale === "en" ? "Collapse all" : "Thu gọn tất cả",
    downloadExcel: locale === "en" ? "Download Excel file" : "Tải file Excel",
    emptyDay: locale === "en" ? "No workout logs on this day." : "Không có workout log trong ngày này.",
    emptyWeek: locale === "en" ? "No workout logs in the selected week." : "Chưa có workout log nào trong tuần đã chọn.",
    expandAll: locale === "en" ? "Expand all" : "Mở rộng tất cả",
    exportWeeklyReport: locale === "en" ? "Export weekly report" : "Export báo cáo tuần",
    exportGoogleSheets: locale === "en" ? "Export to Google Sheets" : "Export to Google Sheets",
    exportingGoogleSheets: locale === "en" ? "Exporting to Google Sheets..." : "Đang export sang Google Sheets...",
    loadMore: locale === "en" ? "Load more" : "Tải thêm",
    loadingHistory: locale === "en" ? "Loading workout history..." : "Đang tải workout history...",
    noFeedback: locale === "en" ? "No feedback for this workout yet." : "Chưa có feedback nào cho buổi tập này.",
    noPreviewData: locale === "en" ? "No preview data." : "Không có dữ liệu preview.",
    previewDescription:
      locale === "en"
        ? "Preview the Excel file before downloading. The in-app preview may not match the final Excel styling exactly."
        : "Preview nhanh file Excel trước khi tải. Bản xem trong app có thể không giống Excel 100% về style.",
    previewReport: locale === "en" ? "Preview report" : "Preview report",
    previousWeek: locale === "en" ? "Previous week" : "Tuần trước",
    nextWeek: locale === "en" ? "Next week" : "Tuần sau",
    noLogsThisWeek: locale === "en" ? "No workout logs this week." : "Tuần này không có workout log nào.",
    previewWeeklyReport: locale === "en" ? "Preview weekly report" : "Preview báo cáo tuần",
    sessions: (count: number) => (locale === "en" ? `${count} sessions` : `${count} buổi`),
    sets: locale === "en" ? "sets" : "set",
    volume: locale === "en" ? "volume" : "khối lượng",
    weekStart: locale === "en" ? "Week start" : "Đầu tuần",
    excelShort: locale === "en" ? "Excel" : "Excel",
    sheetsShort: locale === "en" ? "Google Sheets" : "Google Sheets",
    sessionSummary: (count: number, completed: number, total: number, volume: number) => {
      const base =
        locale === "en"
          ? `${count} workout${count === 1 ? "" : "s"} • ${completed}/${total} sets completed`
          : `${count} buổi tập • ${completed}/${total} sets hoàn thành`
      return volume > 0
        ? `${base} • ${Math.round(volume).toLocaleString(locale === "en" ? "en-US" : "vi-VN")} kg volume`
        : base
    },
    workbookPreviewLoading: locale === "en" ? "Generating workbook preview..." : "Đang tạo preview workbook...",
  }
  const defaultWeekStart = formatDateInputValue(startOfLocalWeek(new Date()))
  const initialWeekLogs = initialLogs.filter((log) => isLogInSelectedWeek(log, defaultWeekStart))
  // null = auto-expand the latest day with logs in this week; array = explicit user toggle.
  const [manualExpandedDayKeys, setManualExpandedDayKeys] = useState<string[] | null>(null)
  const [openFeedbackLogIds, setOpenFeedbackLogIds] = useState<Record<string, boolean>>({})
  const [view, setView] = useState<LogView>("week")
  const [weekStart, setWeekStart] = useState(defaultWeekStart)
  const logsQuery = useCoachLogs(traineeId, weekStart)
  // recentLogs is only a partial server seed, with no pagination cursor.
  const [seedOwner] = useState({ profileId: profile?.id, traineeId, weekStart: defaultWeekStart })
  const seedLogs = seedOwner.profileId === profile?.id && seedOwner.traineeId === traineeId && seedOwner.weekStart === weekStart ? initialWeekLogs : []
  const logs = logsQuery.data?.pages.flatMap((page) => page.logs) ?? seedLogs
  const isLoading = logsQuery.isLoading && logs.length === 0
  const isLoadingMore = logsQuery.isFetchingNextPage
  const nextCursor = logsQuery.hasNextPage
  const [isPreviewOpen, setIsPreviewOpen] = useState(false)
  const [previewWorkbook, setPreviewWorkbook] = useState<CoachWorkoutLogsWorkbookPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sheetsResult, setSheetsResult] = useState<SheetsExportResult | null>(null)
  const [draftByLogId, setDraftByLogId] = useState<Record<string, string>>({})
  const savingLogId = commentMutation.isPending && commentMutation.variables.action !== "delete" ? commentMutation.variables.logId : null
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editingContent, setEditingContent] = useState("")
  const deletingCommentId = commentMutation.isPending && commentMutation.variables.action === "delete" ? commentMutation.variables.commentId : null
  const daySections = buildWeekDaySections(logs, weekStart, dateLocale)
  const allDayKeys = daySections.map((section) => section.key)
  const latestLoggedDayKey = [...daySections].reverse().find((section) => section.logs.length > 0)?.key
  const expandedDayKeys = manualExpandedDayKeys ?? (latestLoggedDayKey ? [latestLoggedDayKey] : [])
  const weekCompletedSets = daySections.reduce((sum, section) => sum + section.completedSets, 0)
  const weekTotalSets = daySections.reduce((sum, section) => sum + section.totalSets, 0)
  const weekTotalVolume = daySections.reduce((sum, section) => sum + section.totalVolume, 0)

  const isAtCurrentWeek = weekStart >= defaultWeekStart
  const changeWeek = (nextWeekStart: string) => {
    setWeekStart(nextWeekStart)
    setManualExpandedDayKeys(null)
    setError(null)
    setSheetsResult(null)
  }

  const toggleDaySection = (dayKey: string) => {
    setManualExpandedDayKeys((current) => {
      const base = current ?? (latestLoggedDayKey ? [latestLoggedDayKey] : [])
      return base.includes(dayKey) ? base.filter((key) => key !== dayKey) : [...base, dayKey]
    })
  }

  const expandAllDays = () => {
    setManualExpandedDayKeys(allDayKeys)
  }

  const collapseAllDays = () => {
    setManualExpandedDayKeys([])
  }

  const handleLoadMore = () => {
    if (logsQuery.hasNextPage && !logsQuery.isFetching) void logsQuery.fetchNextPage()
  }

  const excelExport = useMutation({
    mutationFn: async () => {
      const exportLogs = await queries.coachLogs(traineeId, { weekStart })

      if (exportLogs.length === 0) {
        throw new Error(wl.noLogsToExport)
      }

      const bodyMetrics = await queries.coachBodyMetrics(traineeId, {
        from: weekStart,
        to: getWeekEndDateInput(weekStart),
      })

      const { downloadCoachWorkoutLogsWorkbook } = await import("@/components/coach/trainee-workout-logs-excel")
      await downloadCoachWorkoutLogsWorkbook(exportLogs, {
        bodyMetrics,
        traineeId,
        traineeName,
        weekStart,
      })
    },
    onMutate: () => { setError(null); setSheetsResult(null) },
    onError: (error) => setError(error.message),
  })
  const isExporting = excelExport.isPending
  const handleExportExcel = () => excelExport.mutate()
  const isExportingToSheets = sheetsExport.isPending
  const handleExportGoogleSheets = () => {
    setError(null)
    setSheetsResult(null)
    sheetsExport.mutate({ traineeId, options: { label: `${traineeName ?? "Trainee"} week ${weekStart}`, weekStart } }, {
      onSuccess: setSheetsResult,
      onError: (error) => setError(error.message),
    })
  }
  // The week the preview dialog shows; its arrows move it, and the panel's week with it.
  const [previewWeekStart, setPreviewWeekStart] = useState(weekStart)
  const latestPreviewWeekRef = useRef(weekStart)
  const previewMutation = useMutation({
    // Null when the week has no logs: the dialog stays open on an empty week.
    mutationFn: async (targetWeekStart: string) => {
      const exportLogs = await queries.coachLogs(traineeId, { weekStart: targetWeekStart })

      if (exportLogs.length === 0) {
        return null
      }

      const bodyMetrics = await queries.coachBodyMetrics(traineeId, {
        from: targetWeekStart,
        to: getWeekEndDateInput(targetWeekStart),
      })

      const { createCoachWorkoutLogsWorkbookPreview } = await import("@/components/coach/trainee-workout-logs-excel")
      const preview = await createCoachWorkoutLogsWorkbookPreview(exportLogs, {
        bodyMetrics,
        traineeId,
        traineeName,
        weekStart: targetWeekStart,
      })

      return preview
    },
    onMutate: (targetWeekStart) => {
      latestPreviewWeekRef.current = targetWeekStart
      setPreviewWeekStart(targetWeekStart)
      setIsPreviewOpen(true)
      setPreviewWorkbook(null)
      setError(null)
    },
    // A quick run of arrow clicks can settle out of order; only the last week asked for counts.
    onSuccess: (preview, targetWeekStart) => {
      if (latestPreviewWeekRef.current === targetWeekStart) setPreviewWorkbook(preview)
    },
    onError: (error, targetWeekStart) => {
      if (latestPreviewWeekRef.current !== targetWeekStart) return
      setError(error.message)
      setIsPreviewOpen(false)
    },
  })
  const isPreviewLoading = previewMutation.isPending
  const handlePreviewExcel = () => previewMutation.mutate(weekStart)
  const isPreviewAtCurrentWeek = previewWeekStart >= defaultWeekStart
  const showPreviewWeek = (weeks: number) => {
    const nextWeekStart = shiftWeekStart(previewWeekStart, weeks)
    changeWeek(nextWeekStart)
    previewMutation.mutate(nextWeekStart)
  }

  const handleCreateComment = (logId: string) => {
    const content = draftByLogId[logId]?.trim()
    if (!content || commentMutation.isPending) return
    setError(null)
    commentMutation.mutate({ action: "create", logId, content }, {
      onSuccess: () => {
        setDraftByLogId((current) => ({ ...current, [logId]: "" }))
        setOpenFeedbackLogIds((current) => ({ ...current, [logId]: false }))
      },
      onError: (error) => setError(error.message),
    })
  }
  const handleSaveEdit = (logId: string, commentId: string) => {
    if (!editingContent.trim() || commentMutation.isPending) return
    setError(null)
    commentMutation.mutate({ action: "update", logId, commentId, content: editingContent }, {
      onSuccess: () => { setEditingCommentId(null); setEditingContent("") },
      onError: (error) => setError(error.message),
    })
  }
  const handleDeleteComment = (logId: string, commentId: string) => {
    if (commentMutation.isPending) return
    setError(null)
    commentMutation.mutate({ action: "delete", logId, commentId }, {
      onSuccess: () => {
        if (editingCommentId === commentId) { setEditingCommentId(null); setEditingContent("") }
      },
      onError: (error) => setError(error.message),
    })
  }

  const renderLogCard = (log: WorkoutLog) => {
    const feedbackComposerOpen = Boolean(openFeedbackLogIds[log.id] || (draftByLogId[log.id] ?? "").length > 0)
    const hasComments = log.comments.length > 0

    return (
    <div key={log.id} className="rounded-xl border border-border bg-card p-3 shadow-sm sm:rounded-2xl sm:p-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-lg font-semibold text-foreground">{log.workout.name}</p>
          <p className="mt-1 font-mono text-xs text-muted-foreground tnum">
            {log.startedAt.toLocaleString(dateLocale)} · {formatSessionLength(log)} {messages.dashboard.min}
            {log.totalVolume ? ` · ${Math.round(log.totalVolume).toLocaleString(dateLocale)} kg` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 lg:justify-end">
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${
              log.completedAt ? "bg-success-soft text-success-text" : "bg-warning-soft text-warning-text"
            }`}
          >
            {log.completedAt ? wl.completed : wl.inProgress}
          </span>
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
            {wl.exercises(log.exercises.length)}
          </span>
          <span className="rounded-full bg-muted px-2.5 py-1 font-mono text-xs font-medium tnum text-muted-foreground">
            {wl.setsDone(countCompletedSets(log), countTotalSets(log))}
          </span>
          {hasComments ? (
            <span className="rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium text-primary">
              {wl.feedbackCount(log.comments.length)}
            </span>
          ) : null}
        </div>
      </div>

      {log.notes ? (
        <div className="mt-3 rounded-xl border border-border bg-surface-subtle px-4 py-2.5 text-sm text-muted-foreground">
          {log.notes}
        </div>
      ) : null}

      <div className="mt-4 space-y-3">
        {log.exercises.map((exercise) => {
          const exerciseVolume = calculateExerciseVolume(exercise)

          return (
            <div key={exercise.id} className="rounded-xl border border-border bg-surface-subtle/50 px-3 py-3 sm:px-4 sm:py-3.5">
              <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <p className="font-medium text-foreground">
                    {formatExerciseVariationLabel({
                      displayName: exercise.variation.displayName,
                      exerciseName: exercise.exercise.name,
                      isDefault: exercise.variation.isDefault,
                      variationName: exercise.variation.name,
                    })}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {exercise.exercise.muscleGroup}
                    {exercise.restTime ? ` · ${wl.restSeconds(exercise.restTime)}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5 lg:justify-end">
                  <span className="rounded-full bg-card px-2.5 py-0.5 font-mono text-xs font-medium tnum text-muted-foreground ring-1 ring-border">
                    {wl.setsDone(countCompletedExerciseSets(exercise), exercise.sets.length)}
                  </span>
                  <span className="rounded-full bg-card px-2.5 py-0.5 font-mono text-xs font-medium tnum text-muted-foreground ring-1 ring-border">
                    {wl.targetLabel}{" "}
                    {formatRepTarget({
                      reps: exercise.sets[0]?.targetReps,
                      repsMin: exercise.sets[0]?.targetRepsMin,
                    })}
                  </span>
                  {exerciseVolume != null ? (
                    <span className="rounded-full bg-card px-2.5 py-0.5 font-mono text-xs font-medium tnum text-muted-foreground ring-1 ring-border">
                      {exerciseVolume.toLocaleString(dateLocale)} kg
                    </span>
                  ) : null}
                </div>
              </div>

              {exercise.notes ? (
                <div className="mt-2.5 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
                  {exercise.notes}
                </div>
              ) : null}

              <div className="mt-3 space-y-2 sm:hidden">
                {exercise.sets.map((set) => {
                  const previousPerformance = formatPreviousPerformance(set, wl)
                  const progressionBadge = resolveSetProgressionBadge(set)
                  const setVolume = calculateSetVolume(set)

                  return (
                    <div key={set.id} className="rounded-lg border border-border bg-card px-3 py-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-mono text-xs font-semibold text-foreground">
                            {wl.setCol} {set.setNumber}
                          </p>
                          <span className="font-mono text-xs text-muted-foreground">
                            · {wl.targetLabel} {formatRepTarget({ reps: set.targetReps, repsMin: set.targetRepsMin })}
                          </span>
                          {progressionBadge ? (
                            <span
                              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold tnum ${
                                progressionBadge.tone === "up"
                                  ? "bg-success-soft text-success-text"
                                  : "bg-warning-soft text-warning-text"
                              }`}
                            >
                              {progressionBadge.label}
                            </span>
                          ) : null}
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            set.completed ? "bg-success-soft text-success-text" : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {set.completed ? wl.done : wl.pending}
                        </span>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                        <div className="rounded-md bg-surface-subtle px-2 py-1.5">
                          <p className="font-mono text-micro uppercase text-muted-foreground">{wl.actualCol}</p>
                          <p className="font-mono font-medium tnum text-foreground">{formatMetricValue(set.actualReps, { zeroAsValid: true })}</p>
                        </div>
                        <div className="rounded-md bg-surface-subtle px-2 py-1.5">
                          <p className="font-mono text-micro uppercase text-muted-foreground">{wl.weightCol}</p>
                          <p className="font-mono font-medium tnum text-foreground">{formatMetricValue(set.weight, { suffix: " kg", zeroAsValid: true })}</p>
                        </div>
                        <div className="rounded-md bg-surface-subtle px-2 py-1.5">
                          <p className="font-mono text-micro uppercase text-muted-foreground">{wl.volumeCol}</p>
                          <p className="font-mono font-medium tnum text-foreground">{formatMetricValue(setVolume, { suffix: " kg", zeroAsValid: true })}</p>
                        </div>
                      </div>
                      {set.notes || previousPerformance ? (
                        <p className="mt-2 text-xs text-muted-foreground">
                          {set.notes ?? ""}
                          {set.notes && previousPerformance ? " · " : ""}
                          {previousPerformance ? `${wl.prevPrefix} (${previousPerformance})` : ""}
                        </p>
                      ) : null}
                    </div>
                  )
                })}
              </div>

              <div className="mt-3 hidden overflow-x-auto sm:block">
                <table className="min-w-full border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr className="text-left font-mono text-micro uppercase tracking-[0.08em] text-muted-foreground">
                      <th className="border-b border-border px-2.5 py-2">{wl.setCol}</th>
                      <th className="border-b border-border px-2.5 py-2">{wl.targetLabel}</th>
                      <th className="border-b border-border px-2.5 py-2">{wl.actualCol}</th>
                      <th className="border-b border-border px-2.5 py-2">{wl.weightCol}</th>
                      <th className="border-b border-border px-2.5 py-2">{wl.rirCol}</th>
                      <th className="border-b border-border px-2.5 py-2">{wl.volumeCol}</th>
                      <th className="border-b border-border px-2.5 py-2">{wl.statusCol}</th>
                      <th className="border-b border-border px-2.5 py-2">{wl.notesCol}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exercise.sets.map((set) => {
                      const previousPerformance = formatPreviousPerformance(set, wl)
                      const progressionBadge = resolveSetProgressionBadge(set)
                      const setVolume = calculateSetVolume(set)

                      return (
                        <tr key={set.id} className="align-top">
                          <td className="border-b border-border/60 px-2.5 py-2.5 font-mono text-xs font-semibold tnum">{set.setNumber}</td>
                          <td className="border-b border-border/60 px-2.5 py-2.5 font-mono text-xs tnum text-muted-foreground">
                            {formatRepTarget({
                              reps: set.targetReps,
                              repsMin: set.targetRepsMin,
                            })}
                          </td>
                          <td className="border-b border-border/60 px-2.5 py-2.5 font-mono text-xs font-medium tnum text-foreground">
                            {formatMetricValue(set.actualReps, { zeroAsValid: true })}
                          </td>
                          <td className="border-b border-border/60 px-2.5 py-2.5 font-mono text-xs font-medium tnum text-foreground">
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <span>{formatMetricValue(set.weight, { suffix: " kg", zeroAsValid: true })}</span>
                              {progressionBadge ? (
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                    progressionBadge.tone === "up"
                                      ? "bg-success-soft text-success-text"
                                      : "bg-warning-soft text-warning-text"
                                  }`}
                                >
                                  {progressionBadge.label}
                                </span>
                              ) : null}
                            </span>
                          </td>
                          <td className="border-b border-border/60 px-2.5 py-2.5 font-mono text-xs tnum text-muted-foreground">
                            {formatMetricValue(set.rir, { zeroAsValid: true })}
                          </td>
                          <td className="border-b border-border/60 px-2.5 py-2.5 font-mono text-xs tnum text-muted-foreground">
                            {formatMetricValue(setVolume, { suffix: " kg", zeroAsValid: true })}
                          </td>
                          <td className="border-b border-border/60 px-2.5 py-2.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                set.completed ? "bg-success-soft text-success-text" : "bg-muted text-muted-foreground"
                              }`}
                            >
                              {set.completed ? wl.done : wl.pending}
                            </span>
                          </td>
                          <td className="border-b border-border/60 px-2.5 py-2.5 text-xs text-muted-foreground">
                            <div className="space-y-0.5">
                              {set.notes ? <p className="text-foreground">{set.notes}</p> : null}
                              {previousPerformance ? <p>{wl.prevPrefix} ({previousPerformance})</p> : null}
                              {!set.notes && !previousPerformance ? <span>--</span> : null}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )
        })}
      </div>

      <div className="mt-4 rounded-xl border border-border bg-surface-subtle/50 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquare className="size-4 text-primary" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-foreground">{wl.coachFeedback}</h3>
            {hasComments ? (
              <span className="font-mono text-xs tnum text-muted-foreground">({log.comments.length})</span>
            ) : null}
          </div>
          {!feedbackComposerOpen ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-lg text-xs"
              onClick={() => setOpenFeedbackLogIds((current) => ({ ...current, [log.id]: true }))}
            >
              {wl.addFeedbackButton}
            </Button>
          ) : null}
        </div>

        {hasComments ? (
          <div className="mt-3 space-y-2.5">
            {log.comments.map((comment) => {
              const isOwner = profile?.id === comment.authorId
              const isEditing = editingCommentId === comment.id

              return (
                <div key={comment.id} className="rounded-xl border border-border bg-card px-3.5 py-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">{comment.authorName}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{comment.createdAt.toLocaleString(dateLocale)}</p>
                    </div>

                    {isOwner ? (
                      <div className="flex gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          onClick={() => {
                            setEditingCommentId(comment.id)
                            setEditingContent(comment.content)
                          }}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8 text-destructive-text hover:text-destructive-text"
                          onClick={() => void handleDeleteComment(log.id, comment.id)}
                          disabled={deletingCommentId === comment.id}
                        >
                          {deletingCommentId === comment.id ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="size-3.5" />
                          )}
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  {isEditing ? (
                    <div className="mt-3 space-y-2.5">
                      <Textarea
                        value={editingContent}
                        onChange={(event) => setEditingContent(event.target.value)}
                        className="min-h-[84px]"
                      />
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void handleSaveEdit(log.id, comment.id)}
                          disabled={savingLogId === log.id}
                        >
                          {savingLogId === log.id ? (
                            <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                          ) : (
                            <Save className="mr-1.5 size-3.5" />
                          )}
                          {wl.save}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingCommentId(null)
                            setEditingContent("")
                          }}
                        >
                          {wl.cancel}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{comment.content}</p>
                  )}
                </div>
              )
            })}
          </div>
        ) : !feedbackComposerOpen ? (
          <p className="mt-1.5 text-xs text-muted-foreground">{copy.noFeedback}</p>
        ) : null}

        {feedbackComposerOpen ? (
          <div className="mt-3 space-y-2.5">
            <Textarea
              autoFocus
              value={draftByLogId[log.id] ?? ""}
              onChange={(event) => setDraftByLogId((current) => ({ ...current, [log.id]: event.target.value }))}
              placeholder={wl.writeFeedbackPlaceholder}
              className="min-h-[88px]"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Clock3 className="size-3.5 shrink-0" aria-hidden="true" />
                {wl.feedbackVisibleHint}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setOpenFeedbackLogIds((current) => ({ ...current, [log.id]: false }))
                    setDraftByLogId((current) => ({ ...current, [log.id]: "" }))
                  }}
                >
                  {wl.cancel}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleCreateComment(log.id)}
                  disabled={savingLogId === log.id || !(draftByLogId[log.id] ?? "").trim()}
                >
                  {savingLogId === log.id ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
                  {wl.addFeedbackButton}
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
    )
  }
  const viewSwitch = (
    <GlassSegmented
      role="group"
      aria-label={messages.programReport.viewLabel}
      activeIndex={LOG_VIEWS.indexOf(view)}
      columns={{ count: LOG_VIEWS.length, gapPx: 4 }}
      lensClassName="rounded-md"
      onSlide={(index) => setView(LOG_VIEWS[index])}
      className="grid w-full grid-cols-2 gap-1 rounded-lg border border-border p-1 sm:w-72"
    >
      {(shownIndex) => LOG_VIEWS.map((option, index) => (
        <button
          key={option}
          type="button"
          data-segment
          aria-pressed={view === option}
          onClick={() => setView(option)}
          className={`min-h-8 rounded-md px-3 text-sm font-medium transition-colors pointer-coarse:min-h-11 ${
            index === shownIndex ? "text-primary" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {option === "week" ? messages.programReport.viewWeek : messages.programReport.viewProgram}
        </button>
      ))}
    </GlassSegmented>
  )

  if (view === "program") {
    return (
      <div className="space-y-4">
        {viewSwitch}
        <ProgramReportPanel
          onOpenWeek={(week) => {
            changeWeek(week)
            setView("week")
          }}
          traineeId={traineeId}
          traineeName={traineeName}
        />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {viewSwitch}
      {error || logsQuery.error ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive-soft px-4 py-3 text-sm text-destructive-text">
          {error ?? logsQuery.error?.message}
        </div>
      ) : null}
      {sheetsResult ? <SheetsExportNotice result={sheetsResult} /> : null}

      {/* One toolbar across the panel: the week, its totals and the exports sit
          above the days instead of in a side column, which stacked on top of
          the logs below xl and pushed them out of view. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-border bg-muted/10 px-3 py-2.5">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="bg-transparent"
            aria-label={copy.previousWeek}
            title={copy.previousWeek}
            onClick={() => changeWeek(shiftWeekStart(weekStart, -1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Input
            type="date"
            aria-label={copy.weekStart}
            value={weekStart}
            onChange={(event) => changeWeek(event.target.value)}
            className="h-8 w-[9.5rem] bg-background pointer-coarse:h-11"
          />
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="bg-transparent"
            aria-label={copy.nextWeek}
            title={copy.nextWeek}
            disabled={isAtCurrentWeek}
            onClick={() => changeWeek(shiftWeekStart(weekStart, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs tabular-nums">
          <span className="rounded-full bg-card px-2.5 py-1 font-semibold text-foreground ring-1 ring-border">
            {copy.sessions(logs.length)}
          </span>
          <span className="rounded-full bg-card px-2.5 py-1 ring-1 ring-border">
            <span className="font-semibold text-foreground">{weekCompletedSets}/{weekTotalSets}</span>{" "}
            <span className="text-muted-foreground">{copy.sets}</span>
          </span>
          <span className="rounded-full bg-card px-2.5 py-1 ring-1 ring-border">
            <span className="font-semibold text-foreground">
              {Math.round(weekTotalVolume).toLocaleString(locale === "en" ? "en-US" : "vi-VN")} kg
            </span>{" "}
            <span className="text-muted-foreground">{copy.volume}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 bg-transparent"
            title={copy.previewReport}
            onClick={() => void handlePreviewExcel()}
            disabled={isPreviewLoading || isLoading || logs.length === 0}
          >
            {isPreviewLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
            {copy.previewReport}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 bg-transparent"
            title={copy.exportWeeklyReport}
            onClick={() => void handleExportExcel()}
            disabled={isExporting || isExportingToSheets || isLoading || logs.length === 0}
          >
            {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {copy.excelShort}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 bg-transparent"
            title={copy.exportGoogleSheets}
            onClick={() => void handleExportGoogleSheets()}
            disabled={isExporting || isExportingToSheets || isLoading || logs.length === 0}
          >
            {isExportingToSheets ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {isExportingToSheets ? copy.exportingGoogleSheets : copy.sheetsShort}
          </Button>
        </div>
      </div>

      <section className="min-w-0">
          {isLoading ? (
            <div className="flex min-h-[240px] items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {copy.loadingHistory}
            </div>
          ) : logs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
              {copy.emptyWeek}
            </div>
          ) : (
            <>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-micro uppercase tracking-[0.08em] text-muted-foreground">
                  {formatWeekRangeLabel(weekStart)}
                </p>
                <div className="flex items-center gap-1">
                  <Button type="button" variant="ghost" size="sm" onClick={expandAllDays}>
                    {copy.expandAll}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={collapseAllDays}>
                    {copy.collapseAll}
                  </Button>
                </div>
              </div>

              <div className="max-h-[min(70dvh,760px)] space-y-2 overflow-y-auto pr-1">
                {daySections.map((section) => {
                  const isExpanded = expandedDayKeys.includes(section.key)

                  return (
                    <div key={section.key} className="overflow-hidden rounded-xl border border-border bg-card">
                      <button
                        type="button"
                        onClick={() => toggleDaySection(section.key)}
                        className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition hover:bg-muted/20"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{section.label}</p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {section.logs.length > 0
                              ? copy.sessionSummary(section.logs.length, section.completedSets, section.totalSets, section.totalVolume)
                              : copy.emptyDay}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
                            {copy.sessions(section.logs.length)}
                          </span>
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
                              isExpanded ? "rotate-180" : ""
                            }`}
                          />
                        </div>
                      </button>

                      {isExpanded ? (
                        <div className="border-t border-border bg-muted/10 px-3 py-3">
                          {section.logs.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                              {copy.emptyDay}
                            </div>
                          ) : (
                            <div className="space-y-3">{section.logs.map(renderLogCard)}</div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </>
          )}
      </section>

      {nextCursor && logs.length > 0 ? (
        <div className="flex justify-center">
          <Button
            variant="outline"
            className="bg-transparent"
            onClick={() => void handleLoadMore()}
            disabled={isLoadingMore}
          >
            {isLoadingMore ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {copy.loadMore}
          </Button>
        </div>
      ) : null}

      <Dialog open={isPreviewOpen} onOpenChange={setIsPreviewOpen}>
        {/* A column of fixed height: header and footer keep theirs and the sheet
            takes the rest, scrolling inside it. The fixed height keeps the dialog
            from resizing between sheets of different lengths. The sm: width
            overrides DialogContent's default sm:max-w-lg. */}
        <DialogContent className="flex h-[90dvh] w-[96vw] max-w-[min(96vw,1200px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(96vw,1200px)]">
          <DialogHeader className="shrink-0 border-b border-border px-6 py-4">
            <DialogTitle>{copy.previewWeeklyReport}</DialogTitle>
            <DialogDescription>
              {copy.previewDescription}
            </DialogDescription>
            <div className="mt-1 flex items-center gap-1 self-start">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                className="bg-transparent"
                aria-label={copy.previousWeek}
                title={copy.previousWeek}
                onClick={() => showPreviewWeek(-1)}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="min-w-[10.5rem] text-center font-mono text-sm font-semibold tabular-nums" aria-live="polite">
                {formatWeekRangeLabel(previewWeekStart)}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                className="bg-transparent"
                aria-label={copy.nextWeek}
                title={copy.nextWeek}
                disabled={isPreviewAtCurrentWeek}
                onClick={() => showPreviewWeek(1)}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 py-4">
            {isPreviewLoading ? (
              <div className="flex h-[60vh] items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {copy.workbookPreviewLoading}
              </div>
            ) : previewWorkbook ? (
              // Keyed by week: each week's first sheet is named after it, so a kept
              // selection would point at a sheet the new workbook does not have.
              <Tabs key={previewWeekStart} defaultValue={previewWorkbook.sheets[0]?.name} className="min-h-0 flex-1">
                <TabsList className="max-w-full flex-wrap justify-start">
                  {previewWorkbook.sheets.map((sheet) => (
                    <TabsTrigger key={sheet.name} value={sheet.name}>
                      {sheet.name}
                    </TabsTrigger>
                  ))}
                </TabsList>

                {previewWorkbook.sheets.map((sheet) => (
                  <TabsContent key={sheet.name} value={sheet.name} className="mt-2 flex min-h-0 flex-1 flex-col">
                    <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-export-border bg-export-background p-4 text-export-foreground">
                      <div
                        className="min-w-max [&_table]:border-collapse [&_table]:text-xs [&_td]:border [&_td]:border-export-border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-export-border [&_th]:bg-export-heading [&_th]:px-2 [&_th]:py-1"
                        dangerouslySetInnerHTML={{ __html: sheet.html }}
                      />
                    </div>
                  </TabsContent>
                ))}
              </Tabs>
            ) : (
              <div className="flex h-[60vh] items-center justify-center text-sm text-muted-foreground">
                {previewMutation.isSuccess ? copy.noLogsThisWeek : copy.noPreviewData}
              </div>
            )}
          </div>

          <DialogFooter className="shrink-0 border-t border-border px-6 py-4">
            <Button
              type="button"
              variant="outline"
              className="bg-transparent"
              onClick={() => setIsPreviewOpen(false)}
            >
              {copy.close}
            </Button>
            <Button
              type="button"
              className="bg-primary hover:bg-primary/90"
              onClick={() => {
                if (previewWorkbook) {
                  void import("@/components/coach/trainee-workout-logs-excel").then(({ downloadCoachWorkoutLogsWorkbookFile }) => {
                    downloadCoachWorkoutLogsWorkbookFile(previewWorkbook)
                  })
                }
              }}
              disabled={!previewWorkbook}
            >
              <Download className="mr-2 h-4 w-4" />
              {copy.downloadExcel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
