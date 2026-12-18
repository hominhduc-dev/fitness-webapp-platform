"use client"

import { useMutation } from "@tanstack/react-query"
import { ChevronRight, Download, Loader2 } from "lucide-react"
import { useId, useState, type ReactNode } from "react"
import { Bar, BarChart, CartesianGrid, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis, type RectangleProps } from "recharts"

import { SheetsExportNotice } from "@/components/coach/sheets-export-notice"
import { formatDateInputValue } from "@/components/coach/trainee-workout-log-dates"
import { useLocale } from "@/components/providers/locale-provider"
import { Button } from "@/components/ui/button"
import { MetricCard } from "@/components/ui/metric-card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import type { ProgramReport, ProgramReportOption, ProgramReportWeek } from "@/lib/fitness/api"
import { formatDisplayDate } from "@/lib/fitness/date-range"
import { useCoachProgramReport, useCoachProgramReports } from "@/lib/queries/coach"
import { useCoachSheetsExport, useExportQueries } from "@/lib/queries/exports"
import { cn } from "@/lib/utils"

type Copy = ReturnType<typeof useLocale>["messages"]["programReport"]

const PLANNED_FILL = "var(--muted-foreground)"
const PLANNED_OPACITY = 0.4
const TRAINED_FILL = "var(--primary)"
const MAX_BAR_PX = 20

/**
 * A bar held to the side of its slot that faces its partner. Recharts'
 * `maxBarSize` centers each bar in its slot instead, which pulls a week's
 * planned and trained bars apart when there are few weeks.
 */
function PairedBar({ align, width = 0, x = 0, ...props }: RectangleProps & { align: "left" | "right" }) {
  const barWidth = Math.min(width, MAX_BAR_PX)
  return <Rectangle {...props} width={barWidth} x={align === "right" ? x + width - barWidth : x} />
}

/** The day after `day`, both `YYYY-MM-DD`. */
function nextDay(day: string) {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function weekLabel(week: ProgramReportWeek, copy: Copy) {
  return week.status === "after_program" ? copy.afterProgram : copy.weekName(week.weekNumber)
}

/**
 * One program of one trainee, week by week: sessions, sets, volume and weight
 * against the plan. Every number is computed by the API.
 */
export function ProgramReportPanel({
  onOpenWeek,
  traineeId,
  traineeName,
}: {
  onOpenWeek: (weekStart: string) => void
  traineeId: string
  traineeName?: string
}) {
  const { messages } = useLocale()
  const copy = messages.programReport
  const [chosenId, setChosenId] = useState<string>()
  const programs = useCoachProgramReports(traineeId)
  const options = programs.data ?? []
  // The first option is the program the trainee is on now.
  const programId = (options.find((option) => option.id === chosenId) ?? options[0])?.id
  const query = useCoachProgramReport(traineeId, programId)

  if (programs.isPending) return <ReportSkeleton />
  if (programs.isError && !programs.data) return <LoadError copy={copy} onRetry={() => void programs.refetch()} />
  if (!programId) {
    return (
      <p className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
        {copy.noPrograms}
      </p>
    )
  }

  return (
    <div className="@container space-y-4">
      {/* Keyed by program: an export result belongs to the program it was run for. */}
      <ReportToolbar
        key={programId}
        onSelect={setChosenId}
        options={options}
        programId={programId}
        report={query.data}
        traineeId={traineeId}
        traineeName={traineeName}
      />
      {query.data ? <ReportBody onOpenWeek={onOpenWeek} report={query.data} />
        : query.isError ? <LoadError copy={copy} onRetry={() => void query.refetch()} />
          : <ReportSkeleton />}
    </div>
  )
}

function ReportSkeleton() {
  return (
    <div className="space-y-4" data-testid="program-report-loading">
      <div className="grid grid-cols-2 gap-3">
        {[0, 1, 2, 3].map((index) => <Skeleton key={index} className="h-28 rounded-xl" />)}
      </div>
      <Skeleton className="h-64 rounded-xl" />
    </div>
  )
}

function LoadError({ copy, onRetry }: { copy: Copy; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive-soft px-4 py-3 text-sm text-destructive-text">
      {copy.loadError}
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>{copy.retry}</Button>
    </div>
  )
}

function ReportToolbar({
  onSelect,
  options,
  programId,
  report,
  traineeId,
  traineeName,
}: {
  onSelect: (programId: string) => void
  options: ProgramReportOption[]
  programId: string
  report: ProgramReport | undefined
  traineeId: string
  traineeName?: string
}) {
  const { messages } = useLocale()
  const copy = messages.programReport
  const queries = useExportQueries()
  const sheetsExport = useCoachSheetsExport()

  const excelExport = useMutation({
    mutationFn: async ({ program, range }: ProgramReport) => {
      const tomorrow = nextDay(formatDateInputValue(new Date()))
      const programEnd = nextDay(range.to)
      // Days still ahead are not missed sessions, so the weekly sheets stop at today.
      const window = { from: range.from, to: programEnd < tomorrow ? programEnd : tomorrow }
      const [logs, bodyMetrics, plan, programReport, excel] = await Promise.all([
        queries.coachLogs(traineeId, { ...window, programId: program.id }),
        queries.coachBodyMetrics(traineeId, window),
        queries.coachProgram(program.id),
        queries.coachProgramReport(traineeId, program.id),
        import("@/components/workout-export-excel"),
      ])
      await excel.downloadWorkoutLogs(logs, {
        ...window,
        bodyMetrics,
        label: program.name,
        plannedSessions: excel.buildPlannedSessions(plan.workouts, range.from, program.durationWeeks),
        programReport,
        programStartDate: range.from,
        subjectName: traineeName,
      })
    },
    retry: false,
  })

  const exportToExcel = () => {
    if (!report) return
    sheetsExport.reset()
    excelExport.mutate(report)
  }
  const exportToSheets = () => {
    if (!report) return
    excelExport.reset()
    sheetsExport.mutate({
      options: { from: report.range.from, label: report.program.name, programId, to: nextDay(report.range.to) },
      traineeId,
    })
  }

  const exportDisabled = !report || excelExport.isPending || sheetsExport.isPending
  const error = excelExport.error ?? sheetsExport.error

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/10 px-3 py-2.5">
        <Select value={programId} onValueChange={onSelect}>
          <SelectTrigger aria-label={copy.programLabel} className="w-full min-w-0 max-w-full bg-background @lg:w-72">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => {
              const state = option.archived ? copy.archived : option.assigned ? null : copy.notAssigned
              return (
                <SelectItem key={option.id} value={option.id}>
                  {state ? `${option.name} (${state})` : option.name}
                </SelectItem>
              )
            })}
          </SelectContent>
        </Select>
        {report ? (
          <p className="text-xs text-muted-foreground">
            {copy.weeksRange(report.program.durationWeeks, formatDisplayDate(report.range.from), formatDisplayDate(report.range.to))}
          </p>
        ) : null}
        <div className="flex gap-1.5 @lg:ml-auto">
          <Button type="button" variant="outline" size="sm" disabled={exportDisabled} onClick={exportToExcel}>
            {excelExport.isPending ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            {copy.exportExcel}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={exportDisabled} onClick={exportToSheets}>
            {sheetsExport.isPending ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            {copy.exportSheets}
          </Button>
        </div>
      </div>
      {error ? (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive-soft px-4 py-3 text-sm text-destructive-text">
          {error.message}
        </p>
      ) : null}
      {sheetsExport.data ? <SheetsExportNotice result={sheetsExport.data} /> : null}
    </div>
  )
}

function ReportBody({ onOpenWeek, report }: { onOpenWeek: (weekStart: string) => void; report: ProgramReport }) {
  const { locale, messages } = useLocale()
  const copy = messages.programReport
  const dateLocale = locale === "vi" ? "vi-VN" : "en-US"
  const whole = new Intl.NumberFormat(dateLocale, { maximumFractionDigits: 0 })
  const decimal = new Intl.NumberFormat(dateLocale, { maximumFractionDigits: 1 })
  const { excluded, totals } = report
  const { completed, due, extra, planned } = totals.sessions
  const { first, last } = totals.weightKg
  const weightChange = first != null && last != null ? last - first : null

  return (
    <>
      <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        <MetricCard
          className="p-3.5"
          title={copy.sessions}
          value={`${completed}/${due}`}
          subtitle={[copy.sessionsDetail(due > 0 ? Math.round((completed / due) * 100) : null, planned), extra ? copy.extraSessions(extra) : ""].filter(Boolean).join(" · ")}
        />
        <MetricCard className="p-3.5" title={copy.sets} value={`${whole.format(totals.sets.completed)}/${whole.format(totals.sets.planned)}`} subtitle={copy.setsDetail} />
        <MetricCard className="p-3.5" title={copy.volume} value={`${whole.format(totals.volumeKg.completed)} kg`} subtitle={copy.volumeDetail(whole.format(totals.volumeKg.planned))} />
        <MetricCard
          className="p-3.5"
          title={copy.weight}
          value={weightChange == null ? "—" : `${weightChange > 0 ? "+" : ""}${decimal.format(weightChange)} kg`}
          subtitle={first != null && last != null ? copy.weightDetail(decimal.format(first), decimal.format(last)) : copy.weightEmpty}
        />
      </div>

      <VolumeChart copy={copy} dateLocale={dateLocale} weeks={report.weeks} />
      <WeekList copy={copy} decimal={decimal} onOpenWeek={onOpenWeek} weeks={report.weeks} whole={whole} />

      <div className="grid gap-4 @3xl:grid-cols-2">
        <MuscleSets copy={copy} groups={totals.muscleGroups} />
        <Lifts copy={copy} lifts={report.lifts} status={messages.coachProgress.strength.status} />
      </div>

      <div className="space-y-1 text-xs text-muted-foreground">
        <p>{copy.missedNote}</p>
        {excluded.unfinished || excluded.beforeProgram ? <p>{copy.excluded(excluded.unfinished, excluded.beforeProgram)}</p> : null}
      </div>
    </>
  )
}

function Section({ children, hint, title }: { children: ReactNode; hint?: string; title: string }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl border border-border bg-card p-4">
      <h3 id={id} className="text-sm font-semibold text-foreground">{title}</h3>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  )
}

/** Trained carries the color and planned stays gray: the question is how close they are. */
function VolumeChart({ copy, dateLocale, weeks }: { copy: Copy; dateLocale: string; weeks: ProgramReportWeek[] }) {
  const compact = new Intl.NumberFormat(dateLocale, { maximumFractionDigits: 1, notation: "compact" })
  const whole = new Intl.NumberFormat(dateLocale, { maximumFractionDigits: 0 })
  const data = weeks.map((week) => ({
    label: week.status === "after_program" ? copy.afterProgram : copy.weekShort(week.weekNumber),
    name: weekLabel(week, copy),
    planned: week.volumeKg.planned,
    trained: week.volumeKg.completed,
  }))

  return (
    <Section title={copy.chartTitle} hint={copy.chartHint}>
      <ul className="flex gap-4 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5 rounded-[2px]" style={{ background: PLANNED_FILL, opacity: PLANNED_OPACITY }} />
          {copy.planned}
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5 rounded-[2px]" style={{ background: TRAINED_FILL }} />
          {copy.trained}
        </li>
      </ul>
      <div className="mt-2 h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barGap={2} margin={{ bottom: 0, left: -8, right: 4, top: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={8} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
            <YAxis tickLine={false} axisLine={false} tickFormatter={(value: number) => compact.format(value)} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
            <Tooltip
              cursor={{ fill: "var(--muted)" }}
              formatter={(value: number, name) => [`${whole.format(value)} kg`, name]}
              labelFormatter={(_label, items) => items?.[0]?.payload?.name ?? ""}
              contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--foreground)", fontSize: 12 }}
              itemStyle={{ color: "var(--foreground)" }}
              labelStyle={{ color: "var(--muted-foreground)", fontWeight: 600 }}
            />
            <Bar dataKey="planned" name={copy.planned} fill={PLANNED_FILL} fillOpacity={PLANNED_OPACITY} radius={[4, 4, 0, 0]} shape={(props: unknown) => <PairedBar {...(props as RectangleProps)} align="right" />} isAnimationActive={false} />
            <Bar dataKey="trained" name={copy.trained} fill={TRAINED_FILL} radius={[4, 4, 0, 0]} shape={(props: unknown) => <PairedBar {...(props as RectangleProps)} align="left" />} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Section>
  )
}

function StatusChip({ copy, status }: { copy: Copy; status: ProgramReportWeek["status"] }) {
  return (
    <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium", status === "current" ? "bg-primary-soft text-primary" : "bg-muted text-muted-foreground")}>
      {copy.status[status]}
    </span>
  )
}

const WEEK_COLUMNS = "@3xl:grid-cols-[minmax(8rem,1.3fr)_0.8fr_0.8fr_1.5fr_1fr_0.9fr_6rem_1rem]"

/**
 * One grid for phone and desktop: each week is a button whose figures carry
 * their own label until the column headings take over from `@3xl`.
 */
function WeekList({
  copy,
  decimal,
  onOpenWeek,
  weeks,
  whole,
}: {
  copy: Copy
  decimal: Intl.NumberFormat
  onOpenWeek: (weekStart: string) => void
  weeks: ProgramReportWeek[]
  whole: Intl.NumberFormat
}) {
  const headings = [copy.sessions, copy.sets, `${copy.volume} (kg)`, copy.change, copy.averageWeight]

  return (
    <Section title={copy.weeksTitle} hint={copy.weeksHint}>
      <div aria-hidden="true" className={cn("hidden gap-3 border-b border-border px-2 pb-2 text-xs text-muted-foreground @3xl:grid", WEEK_COLUMNS)}>
        {[copy.week, ...headings].map((heading) => <span key={heading}>{heading}</span>)}
      </div>
      <ul className="divide-y divide-border">
        {weeks.map((week) => {
          const label = weekLabel(week, copy)
          const isUpcoming = week.status === "upcoming"
          const change = week.volumeKg.changePct
          const figures = [
            `${week.sessions.completed}/${isUpcoming ? week.sessions.planned : week.sessions.due}${week.sessions.extra ? ` +${week.sessions.extra}` : ""}`,
            isUpcoming ? "—" : `${week.sets.completed}/${week.sets.planned}`,
            isUpcoming ? "—" : `${whole.format(week.volumeKg.completed)} / ${whole.format(week.volumeKg.planned)}`,
            change == null ? "—" : `${change > 0 ? "+" : ""}${decimal.format(change)}%`,
            week.averageWeightKg == null ? "—" : `${decimal.format(week.averageWeightKg)} kg`,
          ]
          return (
            <li key={week.weekNumber}>
              <button
                type="button"
                title={isUpcoming ? undefined : copy.openWeek(label)}
                disabled={isUpcoming}
                onClick={() => onOpenWeek(week.weekStart)}
                className={cn(
                  "grid w-full grid-cols-2 items-center gap-x-3 gap-y-2 rounded-lg px-2 py-3 text-left transition-colors enabled:hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring disabled:text-muted-foreground @3xl:min-h-11 @3xl:py-2",
                  WEEK_COLUMNS,
                )}
              >
                <span className="col-span-2 flex items-center gap-2 @3xl:col-span-1">
                  <span className="text-sm font-medium">{label}</span>
                  <span className="text-xs text-muted-foreground">{formatDisplayDate(week.weekStart).slice(0, 5)}</span>
                  <span className="ml-auto flex items-center gap-1 @3xl:hidden">
                    <StatusChip copy={copy} status={week.status} />
                    <ChevronRight aria-hidden="true" className={cn("size-4 text-muted-foreground", isUpcoming && "invisible")} />
                  </span>
                </span>
                {figures.map((figure, index) => (
                  <span key={headings[index]} className="min-w-0 font-mono text-xs tnum">
                    <span className="block font-sans text-[11px] text-muted-foreground @3xl:sr-only">{headings[index]} </span>
                    {figure}
                  </span>
                ))}
                <span className="hidden @3xl:block"><StatusChip copy={copy} status={week.status} /></span>
                <ChevronRight aria-hidden="true" className={cn("hidden size-4 text-muted-foreground @3xl:block", isUpcoming && "invisible")} />
              </button>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

function MuscleSets({ copy, groups }: { copy: Copy; groups: ProgramReport["totals"]["muscleGroups"] }) {
  const most = Math.max(1, ...groups.map((group) => Math.max(group.completedSets, group.plannedSets)))
  return (
    <Section title={copy.muscleTitle} hint={copy.muscleHint}>
      {groups.length === 0 ? <p className="text-sm text-muted-foreground">{copy.muscleEmpty}</p> : (
        <ul className="space-y-2.5">
          {groups.map((group) => (
            <li key={group.name}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">{group.name}</span>
                <span className="shrink-0 font-mono text-xs tnum text-muted-foreground">{group.completedSets}/{group.plannedSets}</span>
              </div>
              <div aria-hidden="true" className="relative mt-1 h-2">
                <div className="absolute inset-y-0 left-0 rounded-r" style={{ background: PLANNED_FILL, opacity: PLANNED_OPACITY, width: `${(group.plannedSets / most) * 100}%` }} />
                <div className="absolute inset-y-0.5 left-0 rounded-r bg-primary" style={{ width: `${(group.completedSets / most) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

function Lifts({ copy, lifts, status }: { copy: Copy; lifts: ProgramReport["lifts"]; status: Record<ProgramReport["lifts"][number]["status"], string> }) {
  const judged = lifts.filter((lift) => lift.status !== "insufficient_data")
  const unknown = lifts.length - judged.length
  return (
    <Section title={copy.liftsTitle} hint={copy.liftsHint}>
      {judged.length === 0 ? <p className="text-sm text-muted-foreground">{copy.liftsEmpty}</p> : (
        <ul className="divide-y divide-border">
          {judged.map((lift) => (
            <li key={lift.name} className="flex items-center justify-between gap-3 py-2 text-sm first:pt-0">
              <span className="min-w-0 truncate">{lift.name}</span>
              <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", lift.status === "progressing" ? "bg-success-soft text-success-text" : "bg-warning-soft text-warning-text")}>
                {status[lift.status]}
              </span>
            </li>
          ))}
        </ul>
      )}
      {unknown > 0 ? <p className="mt-2 text-xs text-muted-foreground">{copy.liftsUnknown(unknown)}</p> : null}
    </Section>
  )
}
